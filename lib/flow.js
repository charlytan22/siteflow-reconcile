import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { audit } from "./audit.js";
import { fixtures } from "./fixtures.js";
import { requireThat } from "./http.js";

const timestamp = () => new Date().toISOString();
const scenarios = ["lost", "normal", "coding", "ledger", "outage"];
export function flows(dir, erp, key) {
  const db = new DatabaseSync(join(dir, "projects.sqlite"));
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY, data TEXT NOT NULL)",
  );
  const update = db.prepare("UPDATE batches SET data=? WHERE id=?");
  const save = (r) => update.run(JSON.stringify(r), r.id);
  const read = (id) => {
    const row = db.prepare("SELECT data FROM batches WHERE id=?").get(id);
    requireThat(row, "Batch not found", 404);
    return JSON.parse(row.data);
  };
  const list = () =>
    db
      .prepare(
        "SELECT id, json_extract(data,'$.scenario') AS scenario, json_extract(data,'$.phase') AS phase FROM batches ORDER BY id DESC",
      )
      .all();
  async function call(method, path, simulation = "", body) {
    const res = await fetch(erp + "/invoices" + path, {
      method,
      signal: AbortSignal.timeout(5000),
      headers: {
        "content-type": "application/json",
        "x-service-key": key,
        "x-simulate": simulation,
      },
      body: body && JSON.stringify(body),
    });
    return { code: res.status, data: await res.json() };
  }
  function event(r, action, detail, n, code) {
    r.log.push({ time: timestamp(), action, detail, n, code });
  }
  function stats(r) {
    r.confirmed = r.rows.filter((x) => x.status === "confirmed").length;
    r.pending = r.rows.filter((x) => x.status === "pending").length;
    save(r);
    return r;
  }
  async function inspect(r) {
    r.canCorrect = false;
    const response = await call(
      "GET",
      "?run=" + r.id,
      r.offline ? "unavailable" : "",
    ).catch(() => null);
    if (response?.code !== 200) {
      r.phase = "blocked";
      r.audit = null;
      for (const row of r.rows) {
        row.erp = null;
        row.issue = null;
      }
      event(
        r,
        "ERP read failed",
        "No new writes allowed until a fresh read succeeds.",
        null,
        response?.code || "Offline",
      );
      return stats(r);
    }
    const result = audit(
      r.rows.map((x) => x.payload),
      response.data,
    );
    const { results, ...summary } = result;
    const bySource = new Map(response.data.map((x) => [x.source, x]));
    for (const row of r.rows) {
      const issue = results.find((x) => x.source === row.source).result;
      row.issue = issue;
      row.erp = issue === "Duplicate" ? null : bySource.get(row.source) || null;
    }
    const unsafe = r.rows.some((x) =>
      x.status === "pending" ? x.issue !== "Missing" : x.issue !== "Match",
    );
    const rejected = r.rows.some((x) => x.status === "rejected");
    r.phase = rejected
      ? "rejected"
      : unsafe || summary.extra
        ? "review"
        : r.rows.some((x) => x.status !== "confirmed")
          ? "verified"
          : "complete";
    summary.pass = summary.pass && r.phase === "complete";
    const item = r.rows[79];
    r.canCorrect =
      r.scenario === "coding" &&
      summary.count === r.rows.length &&
      summary.matched === r.rows.length - 1 &&
      summary.mismatch === 1 &&
      summary.delta === 0 &&
      item.issue === "Cost code" &&
      item.erp?.id === item.receipt &&
      item.erp?.code === "03-10" &&
      item.erp?.state === "Unposted";
    r.audit = { ...summary, time: timestamp() };
    r.history.push(r.audit);
    event(
      r,
      "ERP checked",
      summary.matched +
        " matched, " +
        summary.missing +
        " missing, " +
        summary.mismatch +
        " mismatched.",
      null,
      200,
    );
    return stats(r);
  }
  async function deliver(r) {
    r.audit = null;
    for (const item of r.rows) {
      if (item.status !== "pending") continue;
      const fault = item.n === 80 && !r.repaired ? r.scenario : "";
      const payload = { ...item.payload };
      if (fault === "ledger") payload.gl = null;
      if (fault === "coding") payload.code = "03-10";
      const simulation = ["lost", "outage"].includes(fault) ? "disconnect" : "";
      // Persist intent first. A restart must never turn an uncertain write into a new one.
      item.status = "unknown";
      r.phase = "paused";
      r.attempts++;
      stats(r);
      const res = await call("POST", "", simulation, payload).catch(() => null);
      if (!res || ![200, 201, 422].includes(res.code)) {
        event(
          r,
          "No confirmation",
          "Connection closed before a write receipt was received.",
          item.n,
          res?.code || "No reply",
        );
        break;
      }
      if (res.code === 422) {
        r.phase = "rejected";
        item.status = "rejected";
        event(r, "Import rejected", res.data.error, item.n, 422);
        break;
      }
      item.receipt = res.data.id;
      item.status = "confirmed";
      event(
        r,
        "Invoice received",
        "ERP #" + res.data.id + " · Unposted",
        item.n,
        res.code,
      );
    }
    if (r.rows.every((x) => x.status === "confirmed")) return inspect(r);
    return stats(r);
  }
  async function create(scenario) {
    requireThat(scenarios.includes(scenario), "Unknown scenario", 400);
    const id = Number(
      db.prepare("INSERT INTO batches(data) VALUES ('{}')").run()
        .lastInsertRowid,
    );
    const rows = fixtures(id);
    const r = {
      id,
      scenario,
      rows,
      attempts: 0,
      total: rows.reduce((a, b) => a + b.cents, 0),
      created: timestamp(),
      offline: scenario === "outage",
      history: [],
      log: [],
    };
    event(r, "Batch opened", "100 approved invoices ready for transfer.");
    return deliver(r);
  }
  async function act(id, action) {
    const r = read(id);
    if (action === "check") return inspect(r);
    if (action === "restore") {
      requireThat(r.phase === "blocked", "No interrupted read");
      r.offline = false;
      event(r, "Read access restored", "Requesting a fresh ERP snapshot.");
      return inspect(r);
    }
    if (action === "repair") {
      requireThat(
        r.phase === "rejected" && r.rows[79].status === "rejected",
        "No rejected ledger mapping",
      );
      r.repaired = true;
      r.rows[79].status = "pending";
      event(
        r,
        "Mapping restored",
        "Accounting mapped the concrete cost class to G/L 5130.",
        80,
      );
      return inspect(r);
    }
    if (action === "correct") {
      requireThat(
        r.phase === "review" && r.scenario === "coding",
        "No editable allocation",
      );
      const x = r.rows[79];
      const expected = { id: x.erp?.id, code: x.erp?.code };
      await inspect(r);
      requireThat(r.canCorrect, "The ERP evidence changed. Review the latest check.");
      const res = await call("PATCH", "", "", { ...x.payload, expected });
      if (res.code !== 200) await inspect(r);
      requireThat(res.code === 200, "ERP declined the change");
      event(
        r,
        "Allocation corrected",
        "Applied approved " +
          x.po +
          " code " +
          x.code +
          " to ERP #" +
          x.erp.id +
          ".",
        80,
        200,
      );
      return inspect(r);
    }
    requireThat(action === "resume", "Unknown action", 400);
    if (r.phase === "complete") return inspect(r);
    requireThat(
      r.phase === "verified",
      "Check the ERP before sending any invoices.",
    );
    // Never rely solely on a previous browser snapshot.
    await inspect(r);
    if (r.phase !== "verified") return r;
    for (const x of r.rows.filter((x) => x.status === "unknown")) {
      x.status = "confirmed";
      x.receipt = x.erp.id;
      event(
        r,
        "Match confirmed",
        "Linked ERP #" + x.erp.id + " without resending.",
        x.n,
      );
    }
    event(r, "Batch resumed", r.pending + " pending invoices selected.");
    return deliver(r);
  }
  // The local operator has a single write queue across tabs.
  let tail = Promise.resolve();
  function serial(task) {
    const pending = tail.then(task);
    tail = pending.catch(() => {});
    return pending;
  }
  return { read, list, create, act, serial, close: () => db.close() };
}
