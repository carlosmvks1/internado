import { test } from "node:test";
import assert from "node:assert/strict";
import { commands, type Env } from "../src/index";

const env = (extra: Partial<Env>) => ({ TELEGRAM_BOT_TOKEN: "x", ALLOWED_USER_ID: "1", ...extra }) as unknown as Env;

test("menú: /ronda siempre; /ic solo con la Mini App activa y origen HTTPS válido", () => {
  const off = commands(env({})).map((c) => c.command);
  assert.equal(off[0], "ronda");
  assert.ok(!off.includes("ic"));
  const on = commands(env({ MINI_APP_ENABLED: "1", MINI_APP_ORIGIN: "https://ronda-md.example.workers.dev" })).map((c) => c.command);
  assert.deepEqual(on.slice(0, 2), ["ronda", "ic"]);
  assert.equal(new Set(on).size, on.length, "sin comandos repetidos");
  const bad = commands(env({ MINI_APP_ENABLED: "1", MINI_APP_ORIGIN: "http://inseguro.example" })).map((c) => c.command);
  assert.ok(!bad.includes("ic"));
  for (const c of commands(env({ MINI_APP_ENABLED: "1", MINI_APP_ORIGIN: "https://a.example" }))) assert.ok(c.description.length <= 256 && /^[a-z0-9_]{1,32}$/.test(c.command));
});
