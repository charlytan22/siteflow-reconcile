import { createServer } from "node:http";
export function requireThat(ok, message, status = 409) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
export async function json(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    requireThat(raw.length < 16384, "Request too large", 413);
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400 });
  }
}
export async function listen(port, handler) {
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", "application/json");
    try {
      const value = await handler(req, res);
      if (!res.destroyed && !res.writableEnded) res.end(JSON.stringify(value));
    } catch (e) {
      if (!e.status) console.error(e);
      res.statusCode = e.status || 500;
      res.end(
        JSON.stringify({
          error: e.status
            ? e.message
            : "Request failed. Refresh before continuing.",
        }),
      );
    }
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(port, "127.0.0.1", resolve),
  );
  return {
    url: "http://127.0.0.1:" + server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
