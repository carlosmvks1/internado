import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Budget, BudgetExceeded, estimateNeurons, neuronsFromTokens, neuronsOfUsd, usdOf } from "../scripts/eval/budget";

const file = () => join(mkdtempSync(join(tmpdir(), "presupuesto-")), "presupuesto.jsonl");
const at = (iso: string) => () => new Date(iso);
const limits = { totalUsd: 1, dailyNeurons: 4000 };

test("B1 neuronas y USD: el precio por token concuerda con lo que Cloudflare contó el 2026-12-12", () => {
  // 281 140 tokens de entrada y 226 117 de salida; Cloudflare registró 24 362,4 neuronas.
  assert.equal(Math.round(neuronsFromTokens(281_140, 226_117) * 10) / 10, 24_362.4);
  assert.equal(Math.round(neuronsOfUsd(1)), 90_909);
  assert.equal(usdOf(24_362.4).toFixed(3), "0.268");
  // Peor caso de /procesar: ~10 000 caracteres de entrada y 4096 de salida.
  const worst = estimateNeurons({ messages: "x".repeat(10_000), max_tokens: 4096 });
  assert.ok(worst > 351 && worst < 400, String(worst)); // una respuesta degenerada real gastó 351
});

test("B2 el gasto se conserva entre ejecuciones y una reserva sin cargo cuenta entera", () => {
  const f = file();
  const a = new Budget(f, limits, "acct", at("2026-12-13T10:00:00Z"));
  const id = a.reserve(375, "eco#1");
  assert.equal(a.spentDay(), 375); // en curso: cuenta el peor caso
  a.settle(id, { usage: { prompt_tokens: 2300, completion_tokens: 1800, neurons: 196 }, ms: 1 });
  assert.equal(a.spentDay(), 196);
  a.reserve(375, "eco#2"); // el proceso "muere" acá
  const b = new Budget(f, limits, "acct", at("2026-12-13T11:00:00Z"));
  assert.equal(b.spentDay(), 196 + 375);
  assert.equal(b.spentTotal(), 571);
  const lines = readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.type), ["reserva", "cargo", "reserva"]);
  assert.equal(lines[0].account, "acct…");
});

test("B3 tope diario: rechaza sin llamar, recuerda el motivo y vuelve a permitir al día siguiente UTC", () => {
  const f = file();
  const a = new Budget(f, limits, "acct", at("2026-12-13T23:00:00Z"));
  for (let i = 0; i < 10; i++) a.settle(a.reserve(375, `x#${i}`), { usage: { neurons: 375 }, ms: 1 });
  assert.throws(() => a.reserve(375, "x#11"), (e: Error) => e instanceof BudgetExceeded && /Tope diario/.test(e.message));
  assert.match(a.exceeded!, /quedan 250 de 4000/);
  const b = new Budget(f, limits, "acct", at("2026-12-14T00:05:00Z"));
  assert.equal(b.spentDay(), 0);
  assert.doesNotThrow(() => b.reserve(375, "y#1"));
});

test("B4 tope total de USD 1 sumando todos los días, aunque cada día esté bajo su tope", () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ type: "conciliacion", ts: "", day: "2026-12-12", account: "acct…", neurons: 90_000, note: "" }) + "\n");
  const a = new Budget(f, limits, "acct", at("2026-12-13T10:00:00Z"));
  assert.equal(a.spentDay(), 0);
  assert.throws(() => a.reserve(1000, "z#1"), /Presupuesto total agotado: quedan 909 neuronas \(USD 0\.010\) de USD 1/);
});

test("B5 envoltorio: uso real, error de la API sin gasto y corte de red cobrado entero", async () => {
  const a = new Budget(file(), { totalUsd: 1, dailyNeurons: 1e9 }, "acct", at("2026-12-13T10:00:00Z"));
  const input = { messages: [{ role: "user", content: "hola" }], max_tokens: 4096 };
  const ok = a.runner({ run: async () => ({ usage: { prompt_tokens: 1000, completion_tokens: 1000 } }) }, "ok#1");
  await ok.run("m", input);
  assert.equal(Math.round(a.spentDay()), Math.round(neuronsFromTokens(1000, 1000)));
  const before = a.spentDay();
  const quota = a.runner({ run: async () => { throw new Error('Workers AI: [{"code":4006}]'); } }, "q#1");
  await assert.rejects(quota.run("m", input));
  assert.equal(a.spentDay(), before); // Cloudflare cuenta 0 neuronas en las rechazadas
  const net = a.runner({ run: async () => { throw new Error("fetch failed"); } }, "n#1");
  await assert.rejects(net.run("m", input));
  assert.ok(Math.abs(a.spentDay() - before - estimateNeurons(input)) < 0.1);
});

test("B6 una corrida con una llamada rechazada queda marcada", async () => {
  const a = new Budget(file(), { totalUsd: 1, dailyNeurons: 100 }, "acct", at("2026-12-13T10:00:00Z"));
  const r = a.runner({ run: async () => ({}) }, "eco#3");
  await assert.rejects(r.run("m", { messages: "x", max_tokens: 4096 }), BudgetExceeded);
  assert.ok(a.rejected.has("eco#3"));
});

test("B7 la conciliación solo agrega lo que falta y nunca resta", () => {
  const a = new Budget(file(), limits, "acct", at("2026-12-13T10:00:00Z"));
  a.settle(a.reserve(300, "e#1"), { usage: { neurons: 200 }, ms: 1 });
  assert.equal(a.reconcile("2026-12-13", 150, "atrasada"), 0);
  assert.equal(a.spentDay(), 200);
  assert.equal(a.reconcile("2026-12-13", 260, "faltaban"), 60);
  assert.equal(a.spentDay(), 260);
});

test("B8 dos evaluaciones no pueden usar el mismo registro a la vez", () => {
  const f = file();
  writeFileSync(`${f}.lock`, String(process.ppid)); // otro proceso vivo
  const a = new Budget(f, limits, "acct");
  assert.throws(() => a.lock(), /Otra evaluación/);
  writeFileSync(`${f}.lock`, "999999999"); // proceso muerto: se libera
  assert.doesNotThrow(() => a.lock());
  a.unlock();
});
