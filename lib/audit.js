import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
export const sql = readFileSync(new URL("audit.sql", import.meta.url), "utf8");
const db = new DatabaseSync(":memory:");
const compare = db.prepare(sql);
const sum = (rows) => rows.reduce((s, r) => s + r.cents, 0);
export function audit(expected, actual) {
  const results = compare.all({
    "?1": JSON.stringify(expected),
    "?2": JSON.stringify(actual),
  });
  const count = (type) => results.filter((r) => r.result === type).length;
  const matched = count("Match"),
    missing = count("Missing"),
    duplicate = count("Duplicate"),
    extra = count("Unexpected");
  const mismatch = results.length - matched - missing - duplicate - extra;
  const delta = sum(actual) - sum(expected);
  return {
    matched,
    missing,
    duplicate,
    extra,
    mismatch,
    delta,
    count: actual.length,
    total: sum(actual),
    pass:
      matched === expected.length &&
      actual.length === matched &&
      results.length === matched &&
      delta === 0,
    results,
  };
}
