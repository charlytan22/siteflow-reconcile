import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { json, listen, requireThat } from "./http.js";

export async function erpServer(dir, key) {
  const db = new DatabaseSync(join(dir, "accounting.sqlite"));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY, run INTEGER NOT NULL, source TEXT NOT NULL, payload TEXT NOT NULL,
    UNIQUE(run,source))`);
  const lookup = db.prepare("SELECT * FROM invoices WHERE run=? AND source=?");
  const decode = (r) => ({
    ...JSON.parse(r.payload),
    id: r.id,
    state: "Unposted",
  });
  const server = await listen(0, async (req, res) => {
    requireThat(
      req.headers["x-service-key"] === key,
      "Private ERP simulation",
      403,
    );
    const u = new URL(req.url, "http://localhost");
    requireThat(u.pathname === "/invoices", "Unknown resource", 404);
    if (req.method === "GET") {
      requireThat(
        req.headers["x-simulate"] !== "unavailable",
        "ERP read unavailable",
        503,
      );
      return db
        .prepare("SELECT * FROM invoices WHERE run=? ORDER BY id")
        .all(u.searchParams.get("run"))
        .map(decode);
    }
    const { expected, ...data } = await json(req);
    const { run, source, gl } = data;
    requireThat(
      gl,
      "Missing A/P expense ledger account for this cost class",
      422,
    );
    const existing = lookup.get(run, source);
    if (req.method === "PATCH") {
      requireThat(existing, "Missing record");
      const original = JSON.parse(existing.payload);
      requireThat(
        isDeepStrictEqual({ ...original, code: data.code }, data),
        "Only the unposted cost code can change",
      );
      // Compare and update in one statement, even if another operator just edited it.
      const changed = db.prepare(
        "UPDATE invoices SET payload=? WHERE id=? AND run=? AND source=? AND json_extract(payload,'$.code')=?",
      ).run(JSON.stringify(data), expected?.id ?? null, run, source, expected?.code ?? null);
      requireThat(changed.changes === 1, "The ERP record changed. Check again.");
    } else {
      requireThat(req.method === "POST", "Unsupported method", 405);
      if (existing) {
        requireThat(
          isDeepStrictEqual(JSON.parse(existing.payload), data),
          "Source ID already used with different values",
        );
        return decode(existing);
      }
      db.prepare("INSERT INTO invoices(run,source,payload) VALUES (?,?,?)").run(
        run,
        source,
        JSON.stringify(data),
      );
      // An actual dropped HTTP reply, only after the local transaction committed.
      if (req.headers["x-simulate"] === "disconnect") {
        res.destroy();
        return;
      }
      res.statusCode = 201;
    }
    return decode(lookup.get(run, source));
  });
  return {
    ...server,
    close: async () => {
      await server.close();
      db.close();
    },
  };
}
