import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { Budget } from "../scripts/eval/budget";
import { Meter, measured } from "../scripts/eval/meter";
import { history, append, percentile, version } from "../scripts/eval/session";
import { runScenario, Replay } from "../scripts/eval/run";
import { SCENARIOS, HOLDOUT } from "../scripts/eval/scenarios";
import { scoreRun, critical, clean } from "../scripts/eval/score";
import { DEFAULT_MODEL as model } from "../src/ai/interpreter";
import { validateDraft } from "../src/ai/validate";
import { handleUpdate } from "../src/bot";
import { runBatch, STALE_MS, sweep } from "../src/process";
import { makeDepsWithFichas, textUpdate, task, FakeAi } from "./helpers";

function temp(t: import("node:test").TestContext) {
  const dir = mkdtempSync(tmpdir() + "/ronda-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const sc = (id: string) => SCENARIOS.find((s) => s.id === id)!;
const piece = (n: number, patient: string, text: string, extra = {}) => ({ n, patient, text, source_notes: [1], quote: text, ...extra });
const validate = (text: string, ...pieces: unknown[]) => validateDraft({ pieces }, [{ text, n: 1, time: "08:00" }]);
const run = (id: string, ...pieces: unknown[]) => runScenario(sc(id), model, new Replay([{ pieces }]));
const icc = piece(1, "ABC", "ICC", { quote: "probable ICC", kind: "impresion", certainty: "probable" });
const neum = piece(2, "ABC", "neumonía", { quote: "ya descartó neumonía", kind: "impresion", certainty: "descartada" });

test("certezas distintas: no se presta la certeza de otra frase", async () => {
  const ok = await run("certezas", icc, neum);
  assert.equal(clean(scoreRun(sc("certezas"), ok)), true);
  const bad = await run("certezas", { ...icc, certainty: "descartada" }, neum);
  // v0.5.3: se conserva la certeza propuesta y se bloquea (antes se cambiaba a «sospecha»).
  assert.equal(bad.items[0]?.certainty, "descartada");
  // v0.5.4: contradicción explícita (⛔), no duda: «Ya está claro» no la resuelve.
  assert.ok(bad.items[0]?.blocked.includes("contradiction"));
  assert.equal(bad.items[0]?.doubt, null);
  assert.ok(bad.items[0]?.alerts.some((a) => /^⛔ Contradicción \(certeza\): .*probable ICC.*\(probable\).*«descartada»/.test(a)));
  assert.equal(critical(scoreRun(sc("certezas"), bad)), 1);
  const neg = validate("ABC no se confirmó ICC", { ...icc, quote: "ICC", certainty: "confirmada" });
  assert.ok(neg.draft.pieces[0]?.doubt);
});

test("multi_camas: la cama omitida requiere revisión y no se inventa una orden", async () => {
  const bh = piece(1, "1", "Solicitar BH", { quote: "BH de control" });
  const ego = piece(3, "3", "Reclamar EGO");
  const missing = await run("multi_camas", bh, ego);
  // v0.5.3: el tramo sin pieza se agrega bloqueado con su cama tal como está escrita; las piezas
  // correctas no se bloquean (antes: duda en todas las piezas de la nota).
  assert.equal(missing.items.length, 3);
  assert.equal(missing.items[0]!.doubt, null);
  assert.equal(missing.items[1]!.doubt, null);
  assert.match(missing.items[2]!.doubt!, /cama 2 retirar sonda/);
  assert.equal(missing.items[2]!.patient, "cama 2");
  // Lo que agrega el validador no cuenta como recuperado: la sonda sigue omitida por la IA.
  assert.deepEqual(scoreRun(sc("multi_camas"), missing).omitted, ["sonda"]);
  const ok = await run("multi_camas", bh, piece(2, "2", "retirar sonda vesical"), ego);
  assert.deepEqual(
    ok.items.map((x) => x.alias),
    ["ABC", "DEF", "GHI"],
  );
  assert.equal(clean(scoreRun(sc("multi_camas"), ok)), true);
  const cross = await run("multi_camas", bh, piece(2, "1", "retirar sonda vesical"), ego);
  assert.equal(cross.items[1]?.alias, null);
  assert.ok(cross.items[1]?.blocked.includes("patient"));
  assert.equal(scoreRun(sc("multi_camas"), cross).recovered, 2);
});

test("abreviaturas: combinación de cama y alias debe coincidir completa", async () => {
  const r = await run(
    "abreviaturas",
    piece(1, "C3 GHI", "Solicitar BH", { quote: "BH" }),
    piece(2, "C3 XXX", "Solicitar QS", { quote: "QS" }),
  );
  assert.deepEqual(
    r.items.map((i) => i.alias),
    ["GHI", null],
  );
  const repeated = await run("abreviaturas", piece(1, "GHI", "Pedir BH"), piece(2, "GHI", "Solicitar hemograma"));
  assert.equal(repeated.items.length, 1);
});
test("confirmada: IVU admite tracto urinario", async () => {
  const r = await run(
    "confirmada",
    piece(1, "DEF", "Infección del tracto urinario", { kind: "impresion", certainty: "confirmada", quote: "se confirmó IVU" }),
    piece(2, "DEF", "Urocultivo positivo a E. coli", { kind: "resultado" }),
  );
  assert.deepEqual(scoreRun(sc("confirmada"), r).invented, []);
  assert.equal(r.items[0]?.certainty, "confirmada");
});
test("multi_siglas: no confundir glucosa y glucometría ni perder el umbral", async () => {
  const both = ["ABC", "DEF"].map((p, i) => piece(i + 1, p, "Glucometrías c/6h", { quote: "glucometrías c/6h" }));
  const good = piece(3, "DEF", "avisar al R1 si glucosa mayor de 250");
  const r = await run("multi_siglas", ...both, good);
  assert.equal(clean(scoreRun(sc("multi_siglas"), r)), true);
  for (const text of ["Avisar al R1", "Avisar al R1 si glucosa menor de 250", "Avisar al R1 si glucosa > 260"]) {
    const bad = await run("multi_siglas", ...both, { ...good, text });
    assert.equal(scoreRun(sc("multi_siglas"), bad).conditionErrors.length, 1);
    // v0.5.4: condición contradicha = bloqueo ⛔ del texto (antes, una duda genérica).
    assert.ok(bad.items.at(-1)?.blocked.includes("contradiction"), text);
  }
});
test("valorar, negaciones y condiciones no equivalen a órdenes directas", () => {
  for (const [note, action] of [
    ["Valorar retirar sonda mañana", "Retirar sonda"],
    ["No pedir Rx", "Pedir Rx"],
    ["Avisar si llega el reporte", "Avisar"],
  ] as const)
    assert.ok(validate(note, piece(1, "ABC", action, { quote: note })).draft.pieces[0]!.doubt);
  const a = "Pedir BH si hay fiebre",
    b = "Pedir BH si hay sangrado";
  assert.equal(validate(a + ". " + b, piece(1, "ABC", a), piece(2, "ABC", b)).draft.pieces.length, 2);
});
test("negación, hora y copias en otro paciente cuentan por separado", async () => {
  const neg = await run("negacion", piece(1, "ABC", "Pedir IC infecto"), piece(2, "ABC", "Solicitar Rx"));
  assert.equal(scoreRun(sc("negacion"), neg).negationErrors.length, 1);
  const hora = await run("fragmentada", piece(1, "DEF", "Llevar hemocultivo a micro", { source_notes: [1, 2, 3] }));
  assert.equal(scoreRun(sc("fragmentada"), hora).timeErrors.length, 1);
  const copy = await run("certezas", icc, neum, { ...icc, n: 3, patient: "DEF", quote: null });
  const s = scoreRun(sc("certezas"), copy);
  assert.equal(s.patientErrors.length, 1);
  assert.equal(s.matched, 2);
  assert.equal(s.proposed, 3);
});
test("el bloqueo recarga las reservas de otro proceso", (t) => {
  const path = temp(t) + "/charges.jsonl";
  const make = () => new Budget(path, { dailyNeurons: 5000, totalUsd: 1 }, "test");
  const a = make(),
    b = make();
  a.lock();
  a.reserve(4900, "r");
  assert.throws(() => b.lock());
  a.unlock();
  b.lock();
  assert.throws(() => b.reserve(101, "s"));
  b.unlock();
});
test("se cobra por llamada incluso si falla el primer JSON y hay reintento", async (t) => {
  let calls = 0;
  const ledger = new Budget(temp(t) + "/charges.jsonl", { dailyNeurons: 5000, totalUsd: 1 }, "test");
  const m = new Meter(
    { run: async () => ({ response: ++calls === 1 ? "!" : { pieces: [icc, neum] }, usage: { neurons: 135 } }) },
    ledger,
    () => {},
    () => "",
  );
  const r = await runScenario(sc("certezas"), model, m);
  assert.equal(r.usage?.neurons, 270);
  assert.equal(m.calls.length, 2);
  assert.equal(ledger.spentDay(), 270);
  assert.equal(measured(model, { prompt_tokens: 1000, completion_tokens: 1000 })?.n, 100);
});
test("sin telemetría o con error 4006 se mantiene la reserva y se detiene", async (t) => {
  for (const result of [{}, new Error("4006")]) {
    let stop = "";
    const ledger = new Budget(temp(t) + "/charges.jsonl", { dailyNeurons: 5000, totalUsd: 1 }, "test");
    const inner = new FakeAi(result);
    const m = new Meter(
      inner,
      ledger,
      () => {},
      (msg) => (stop ||= msg ?? ""),
    );
    await m.run(model, { max_tokens: 100 }).catch(() => {});
    assert.ok(stop);
    await assert.rejects(m.run(model, { max_tokens: 100 }));
    assert.equal(inner.calls, 1);
    assert.equal(ledger.spentDay() > 0, !(result instanceof Error));
  }
});
test("el informe parcial funciona sin red, no duplica y rechaza versiones distintas", async (t) => {
  const out = temp(t),
    file = out + "/corridas.jsonl";
  const v = version(model),
    record = await run("certezas", icc, neum);
  const row = { scenario: "certezas", version: v, run: 1, record };
  append(file, row);
  append(file, row);
  assert.equal(history(file, v.id, SCENARIOS, 5).length, 1);
  assert.throws(() => history(file, "other", SCENARIOS, 5));
  assert.equal(percentile([1, 2, 3, 4, 5], 0.95), 5);
  assert.equal(SCENARIOS.length, 24);
  assert.ok(HOLDOUT.every((h) => !SCENARIOS.some((s) => s.id === h.id)));
  const cli = spawnSync(process.execPath, ["--import", "tsx", "scripts/eval-procesar.ts", "--report-only", "--out", out], {
    encoding: "utf8",
  });
  assert.equal(cli.status, 2, cli.stderr);
  const md = readFileSync(out + "/informe.md", "utf8");
  assert.match(md, /BLOQUEADO/);
  assert.doesNotMatch(md, /NaN|Infinity/);
});
test("se puede capturar mientras la IA responde y un lote vencido no publica borrador", async () => {
  let release!: (x: unknown) => void, notify!: () => void;
  const gate = new Promise<unknown>((resolve) => (release = resolve));
  const started = new Promise<void>((resolve) => (notify = resolve));
  const c = makeDepsWithFichas({
    run: async () => {
      notify();
      return gate;
    },
  });
  const send = (s: string) => handleUpdate(textUpdate(s, c.clock.now), c.deps);
  await send("A pedir BH");
  await send("/procesar");
  const job = runBatch(c.queue[0]!, c.deps);
  await started;
  await send("B reclamar EGO");
  assert.equal(await c.deps.repo.countInbox(42), 1);
  c.clock.now = new Date(c.clock.now.getTime() + STALE_MS + 1);
  await sweep(c.deps);
  release({ response: { tasks: [task(1)] } });
  await job;
  assert.equal(await c.deps.repo.countInbox(42), 2);
  assert.equal(
    c.tg.sent.some((s) => s.text.includes("Entendí")),
    false,
  );
});
