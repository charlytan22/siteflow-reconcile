import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { json, listen, requireThat } from "./lib/http.js";
import { erpServer } from "./lib/erp.js";
import { flows } from "./lib/flow.js";
import { sql } from "./lib/audit.js";

const types = {
  "index.html": "text/html",
  "styles.css": "text/css",
  "app.js": "text/javascript",
  "mark.svg": "image/svg+xml",
};
export async function start({
  port = 4317,
  dir = fileURLToPath(new URL("./.data/", import.meta.url)),
} = {}) {
  mkdirSync(dir, { recursive: true });
  const key = randomUUID();
  const erp = await erpServer(dir, key);
  const flow = flows(dir, erp.url, key);
  const app = await listen(port, async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const host = req.headers.host;
    requireThat(
      ["127.0.0.1", "localhost"].some(
        (h) => host === h + ":" + req.socket.localPort,
      ),
      "Local access only",
      403,
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
    const file = path === "/" ? "index.html" : path.slice(1);
    if (Object.hasOwn(types, file)) {
      res.setHeader("Content-Type", types[file] + "; charset=utf-8");
      return res.end(readFileSync(new URL("public/" + file, import.meta.url)));
    }
    if (path === "/api/sql") return { sql };
    const download = path.match(/^\/api\/runs\/(\d+)\/events\.csv$/);
    if (download && req.method === "GET") {
      const r = await flow.serial(() => flow.read(Number(download[1])));
      const lines = [
        ["Timestamp", "Invoice", "Action", "HTTP", "Detail"],
        ...r.log.map((l) => [
          l.time,
          l.n ? r.rows[l.n - 1].invoice : "Batch",
          l.action,
          l.code,
          l.detail,
        ]),
      ];
      const csv = lines
        .map((line) =>
          line
            .map((c) => '"' + String(c ?? "").replaceAll('"', '""') + '"')
            .join(","),
        )
        .join("\r\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="siteflow-batch-' + r.id + '.csv"',
      );
      return res.end(csv);
    }
    const parts = path.match(/^\/api\/runs(?:\/(\d+)(?:\/([a-z]+))?)?$/);
    requireThat(parts, "Not found", 404);
    const [, id, action] = parts;
    if (req.method === "GET" && !action)
      return flow.serial(() => (id ? flow.read(Number(id)) : flow.list()));
    requireThat(
      req.method === "POST" && Boolean(id) === Boolean(action),
      "Unsupported operation",
      405,
    );
    requireThat(
      !req.headers.origin || req.headers.origin === "http://" + host,
      "Only local requests allowed",
      403,
    );
    requireThat(
      req.headers["content-type"]?.split(";")[0] === "application/json",
      "JSON required",
      415,
    );
    const data = await json(req);
    return flow.serial(() =>
      id ? flow.act(Number(id), action) : flow.create(data?.scenario),
    );
  }).catch(async (e) => {
    flow.close();
    await erp.close();
    throw e;
  });
  return {
    url: app.url,
    erp: erp.url,
    key,
    close: async () => {
      await app.close();
      flow.close();
      await erp.close();
    },
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const app = await start({ port: Number(process.env.PORT || 4317) });
  console.log("SiteFlow Reconcile running at " + app.url);
}
