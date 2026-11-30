import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Database, Statement } from "../src/db";

/** Adaptador de node:sqlite con la forma de D1, para probar el SQL real. */
export function createTestDb(): Database & { raw: DatabaseSync; failNext: () => void } {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON"); // como D1
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    raw.exec(readFileSync(new URL(f, dir), "utf8"));
  }
  let fail = false;

  const prepare = (sql: string, values: unknown[] = []): Statement => {
    const check = () => {
      if (fail) {
        fail = false;
        throw new Error("simulated D1 failure");
      }
    };
    const stmt = () => raw.prepare(sql);
    const params = values as (string | number | null)[];
    return {
      bind: (...v) => prepare(sql, v),
      first: async <T>() => (check(), (stmt().get(...params) as T | undefined) ?? null),
      all: async <T>() => (check(), { results: stmt().all(...params) as T[] }),
      run: async () => {
        check();
        const r = stmt().run(...params);
        return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
      },
    };
  };
  return { prepare: (sql) => prepare(sql), raw, failNext: () => (fail = true) };
}
