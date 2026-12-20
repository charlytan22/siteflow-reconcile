import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { start } from "../server.js";

const dir = mkdtempSync(join(tmpdir(), "siteflow-test-"));
let app;
before(async () => {
  app = await start({ dir, port: 0 });
});
after(async () => {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
});
async function request(path, body, expected = 200) {
  let r = await fetch(
    app.url + "/api/runs" + path,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  let o = await r.json();
  assert.equal(r.status, expected, JSON.stringify(o.error));
  return o;
}
const run = (scenario) => request("", { scenario });
const act = (r, a, status = 200) => request("/" + r.id + "/" + a, {}, status);
test("response lost after commit, verification does not replay an existing invoice", async () => {
  let r = await run("lost");
  assert.deepEqual(
    [r.confirmed, r.pending, r.attempts, r.rows[79].status],
    [79, 20, 80, "unknown"],
  );
  assert.equal(r.audit, null);
  await act(r, "resume", 409);
  let c = await act(r, "check");
  assert.deepEqual(
    [c.audit.count, c.audit.missing, c.audit.pass, c.rows[79].erp.state],
    [80, 20, false, "Unposted"],
  );
  const f = await act(c, "resume");
  assert.deepEqual(
    [f.confirmed, f.audit.count, f.audit.pass, f.attempts],
    [100, 100, true, 100],
  );
  assert.equal(f.rows[79].erp.id, c.rows[79].erp.id);
  assert.equal((await act(f, "resume")).attempts, 100);
  assert.equal(f.history[0].count, 80);
});
test("read outage never authorizes a retry", async () => {
  let r = await run("outage");
  let c = await act(r, "check");
  assert.equal(c.audit, null);
  assert.equal(c.phase, "blocked");
  await act(c, "resume", 409);
  let v = await act(c, "restore");
  assert.equal(v.audit.count, 80);
  assert.equal((await act(v, "resume")).attempts, 100);
});
test("missing ledger mapping must be fixed before retrying a rejected write", async () => {
  let r = await run("ledger");
  assert.equal(r.rows[79].status, "rejected");
  await act(r, "resume", 409);
  let c = await act(r, "repair");
  assert.equal(c.audit.count, 79);
  const end = await act(c, "resume");
  assert.equal(end.audit.pass, true);
  assert.equal(end.attempts, 101);
});
test("all 100 acknowledged and identical totals still fail a cost code mismatch", async () => {
  let r = await run("coding");
  assert.equal(r.confirmed, 100);
  assert.equal(r.audit.delta, 0);
  assert.equal(r.audit.pass, false);
  assert.equal(r.audit.mismatch, 1);
  assert.equal(r.rows[79].issue, "Cost code");
  await act(r, "resume", 409);
  let c = await act(r, "correct");
  assert.equal(c.audit.pass, true);
  assert.equal(c.attempts, 100);
  assert.equal(c.history[0].mismatch, 1);
});
test("normal runs stay independent", async () => {
  const a = await run("normal"),
    b = await run("lost");
  assert.notEqual(a.id, b.id);
  assert.equal((await request("/" + a.id)).audit.pass, true);
  assert.equal(a.attempts, 100);
  assert.equal(a.rows.length, 100);
  assert.equal(a.rows[79].cents, 250000);
});
test("simultaneous resume requests cannot race", async () => {
  const r = await act(await run("lost"), "check");
  await Promise.all([act(r, "resume"), act(r, "resume")]);
  assert.equal((await request("/" + r.id)).attempts, 100);
});
test("invalid scenarios never silently trigger a new batch", async () => {
  await request("", { scenario: "invalid" }, 400);
});
test("simulated ERP replays the same payload but refuses changed data", async () => {
  let r = await run("normal"),
    item = r.rows[0];
  const post = (cents) =>
    fetch(app.erp + "/invoices", {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-key": app.key },
      body: JSON.stringify({ ...item.payload, cents }),
    });
  const result = await post(item.cents);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).id, item.erp.id);
  assert.equal((await post(1)).status, 409);
  assert.equal((await act(r, "check")).audit.count, 100);
});
test("reconciliation catches offsetting amounts, missing identities and duplicate sources", async () => {
  const { audit } = await import("../lib/audit.js");
  const r = await run("normal");
  const invoices = r.rows.map((x) => x.payload),
    target = r.rows.map((x) => ({ ...x.erp }));
  target[0].cents += 100;
  target[1].cents -= 100;
  let d = audit(invoices, target);
  assert.deepEqual([d.delta, d.mismatch, d.pass], [0, 2, false]);
  target[1] = { ...target[0], id: 9999 };
  d = audit(invoices, target);
  assert.deepEqual([d.duplicate, d.missing, d.pass], [1, 1, false]);
  target[1].source = "orphan";
  assert.equal(audit(invoices, target).extra, 1);
});
test("workbench and local assets load without third-party services", async () => {
  for (const path of ["/", "/styles.css", "/mark.svg", "/app.js", "/api/sql"]) {
    const res = await fetch(app.url + path);
    assert.equal(res.status, 200, path);
    assert.ok((await res.text()).length > 50);
  }
  assert.equal((await fetch(app.url + "/projects.sqlite")).status, 404);
});
test("CSV contains the actual recovery decision and sends a download header", async () => {
  const a = await run("lost");
  const b = await act(await act(a, "check"), "resume");
  const csv = await fetch(app.url + "/api/runs/" + b.id + "/events.csv");
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-disposition"), /attachment/);
  const lines = (await csv.text()).trim().split(/\r?\n/);
  assert.equal(lines.length, b.log.length + 1);
  assert.equal(
    lines.filter((l) => l.includes("Match confirmed") && l.includes("INV-4100"))
      .length,
    1,
  );
  assert.equal(lines.filter((l) => l.includes("Invoice received")).length, 99);
});

async function changeDestination(method, body) {
  return fetch(app.erp + "/invoices", {
    method,
    headers: { "content-type": "application/json", "x-service-key": app.key },
    body: JSON.stringify(body),
  });
}

test("stale cost code approval cannot replace a newer edit", async () => {
  const r = await run("coding");
  const row = r.rows[79];
  const expected = { id: row.erp.id, code: row.erp.code };
  const edit = { ...row.payload, code: "03-20", expected };
  assert.equal((await changeDestination("PATCH", edit)).status, 200);
  await act(r, "correct", 409);
  const after = await request("/" + r.id);
  assert.equal(after.rows[79].erp.code, "03-20");
  assert.equal(after.phase, "review");
  assert.equal(after.canCorrect, false);
  // Simulate a second writer between the final read and the PATCH.
  const stale = await changeDestination("PATCH", { ...row.payload, expected });
  assert.equal(stale.status, 409);
  assert.equal((await act(r, "check")).rows[79].erp.code, "03-20");
});
test("mixed issues block even a valid unposted correction", async () => {
  const r = await run("coding");
  const extra = { ...r.rows[0].payload, source: "AP-extra" };
  assert.equal((await changeDestination("POST", extra)).status, 201);
  await act(r, "correct", 409);
  const after = await request("/" + r.id);
  assert.equal(after.audit.extra, 1);
  assert.equal(after.canCorrect, false);
  assert.equal(after.rows[79].erp.code, "03-10");
});
test("repeating resume requires a fresh pass and never resends", async () => {
  const r = await run("normal");
  const extra = { ...r.rows[0].payload, source: "AP-extra" };
  assert.equal((await changeDestination("POST", extra)).status, 201);
  const after = await act(r, "resume");
  assert.deepEqual([after.attempts, after.phase, after.audit.pass, after.audit.extra],
    [100, "review", false, 1]);
});

