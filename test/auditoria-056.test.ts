/**
 * v0.5.6 · Hallazgos de la auditoría independiente de Codex sobre v0.5.5 (273ed98), 14-12-2026.
 * Cada prueba reproduce un hallazgo, hasta SQLite o hasta la solicitud redactada cuando corresponde,
 * con su control de caso válido. Solo datos ficticios; ninguna llamada al modelo.
 *
 * Guardado «directo» = solo tocar Guardar con las marcas iniciales.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_MODEL } from "../src/ai/interpreter";
import { actionProblem } from "../src/ai/fidelity";
import { narrativeUserPrompt } from "../src/ai/narrative";
import { validateDraft } from "../src/ai/validate";
import { handleUpdate } from "../src/bot";
import { buildRequest } from "../src/compose";
import { runBatch } from "../src/process";
import { blockers } from "../src/views";
import { Replay, runScenario } from "../scripts/eval/run";
import { SCENARIOS } from "../scripts/eval/scenarios";
import { flaggedFor, scoreRun, silentErrors } from "../scripts/eval/score";
import { FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const piece = (n: number, x: Record<string, unknown>) => ({
  n, patient: "ABC", kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null, ...x,
});
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/regresion/${name}.json`, import.meta.url), "utf8")) as { responses: string[] };
const sc = (id: string) => SCENARIOS.find((s) => s.id === id)!;

/** Chat con pacientes, una o varias notas, /procesar con las piezas dadas y el borrador listo. */
async function draftFrom(patients: string[], notes: string | string[], pieces: unknown[]) {
  const c = makeDeps(new FakeAi({ pieces, no_action: [] }), new Date("2026-12-10T12:00:00Z"));
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);
  for (const p of patients) await send(`/nuevo ${p}`);
  c.clock.now = new Date("2026-12-10T14:45:00Z");
  for (const n of [notes].flat()) {
    await send(n);
    c.clock.now = new Date(c.clock.now.getTime() + 60_000);
  }
  await send("/procesar");
  const batchId = c.queue.at(-1)!;
  await runBatch(batchId, c.deps);
  const items = () => c.deps.repo.listItems(batchId);
  const press = (data: string) => handleUpdate(callback(data), c.deps);
  const save = () => press(`d:s:${batchId}`);
  const rows = <T>(sql: string) => c.raw.prepare(sql).all().map((r) => ({ ...r })) as T[];
  const entries = () => rows<{ text: string; quote: string | null; certainty: string | null }>("SELECT text, quote, certainty FROM entries ORDER BY id");
  const tasks = () => rows<{ action: string }>("SELECT action FROM tasks ORDER BY id").map((r) => r.action);
  return { c, batchId, items, press, save, rows, entries, tasks };
}
const res = (text: string, quote: string | null, patient = "ABC", n = 1, kind = "resultado") => piece(n, { patient, kind, text, quote });

// ───────────── 1. Aislamiento hasta la solicitud redactada ─────────────

test("A1 · la cita guardada y la solicitud redactada de ABC no llevan el dato de DEF", async () => {
  const f = await draftFrom(["ABC 1", "DEF 2"], "cama 1 ABC: Hb 9. cama 2 DEF: Hb 14", [res("Hb 9", "Hb 9. cama 2 DEF: Hb 14"), res("Hb 14", "Hb 14", "DEF", 2)]);
  await f.save();
  const abc = f.entries().find((e) => e.text === "Hb 9")!;
  assert.ok(!/14|DEF/.test(abc.quote ?? ""), `cita guardada: «${abc.quote}»`);
  // La nota original completa sigue vinculada a la pieza (trazabilidad).
  const linked = f.rows<{ text: string }>("SELECT n.text FROM entry_notes l JOIN notes n ON n.id = l.note_id JOIN entries e ON e.id = l.entry_id WHERE e.text = 'Hb 9'");
  assert.deepEqual(linked.map((r) => r.text), ["cama 1 ABC: Hb 9. cama 2 DEF: Hb 14"]);
  // Recorrido hasta la redacción: contexto que recibe la IA y verificación de lo que devuelve.
  const ep = (await f.c.deps.repo.getEpisode(1))!;
  const contaminated = "Paciente con Hb 9 y Hb 14 [1]. Se solicita USG renal.";
  const r = await buildRequest(f.c.deps.repo, ep, "USG renal", null, "America/Tegucigalpa", { runner: new FakeAi({ resumen: contaminated }) });
  assert.ok(r.narrative.facts.length > 0);
  assert.ok(!/14/.test(narrativeUserPrompt(r.narrative)), narrativeUserPrompt(r.narrative));
  assert.notEqual(r.summary, contaminated);
  // Control: una redacción fiel se acepta.
  const ok = await buildRequest(f.c.deps.repo, ep, "USG renal", null, "America/Tegucigalpa", { runner: new FakeAi({ resumen: "Paciente con Hb 9 [1]. Se solicita USG renal." }) });
  assert.equal(ok.summary, "Paciente con Hb 9 [1]. Se solicita USG renal.");
});

// ───────────── 2. Vigencia en otros segmentos y otras notas del mismo paciente ─────────────

test("A2.1 · cancelación en un mensaje posterior del mismo paciente bloquea", async () => {
  const f = await draftFrom(["ABC 1"], ["cama 1 ABC: pedir TAC", "cama 1 ABC: cancelar TAC"], [piece(1, { text: "Pedir TAC", quote: "pedir TAC", source_notes: [1, 2] })]);
  const [item] = await f.items();
  assert.ok(blockers(item!).includes("contradiction") || blockers(item!).includes("doubt"), item!.alerts.join(" · "));
  await f.save();
  assert.deepEqual(f.tasks(), []);
});

test("A2.2 · cancelación en un segmento posterior del mismo paciente, con otro paciente en medio, bloquea", async () => {
  const note = "cama 1 ABC: pedir TAC. cama 2 DEF: pedir EGO. cama 1 ABC: cancelar TAC";
  const f = await draftFrom(["ABC 1", "DEF 2"], note, [piece(1, { text: "Pedir TAC", quote: "pedir TAC" }), piece(2, { patient: "DEF", text: "Pedir EGO", quote: "pedir EGO" })]);
  await f.save();
  assert.deepEqual(f.tasks(), ["Pedir EGO"]);
});

test("A2.3 · control: la cancelación de DEF no afecta a ABC", async () => {
  const f = await draftFrom(["ABC 1", "DEF 2"], ["cama 1 ABC: pedir TAC", "cama 2 DEF: cancelar TAC"], [piece(1, { text: "Pedir TAC", quote: "pedir TAC", source_notes: [1, 2] })]);
  await f.save();
  assert.deepEqual(f.tasks(), ["Pedir TAC"]);
});

// ───────────── 3. Fidelidad cuantitativa y semántica ─────────────

for (const [name, note, text, quote, kind] of [
  ["A3.1 · K y Na intercambiados", "cama 1 ABC: K 4.1 y Na 110", "K 110 y Na 4.1", "K 4.1 y Na 110", "resultado"],
  ["A3.2 · Na cambiado por Mg", "cama 1 ABC: K 4.1 y Na 110", "K 4.1 y Mg 110", "K 4.1 y Na 110", "resultado"],
  ["A3.3 · el número de Hb asignado a glucosa", "cama 1 ABC: Hb 9", "Hb 9 y glucosa 9", "Hb 9", "resultado"],
  ["A3.4 · creatinina con la tendencia invertida", "cama 1 ABC: creatinina 2.1 ayer, hoy 1.6", "Creatinina de 1.6 a 2.1", "creatinina 2.1 ayer, hoy 1.6", "clinico"],
  ["A3.5 · vía cambiada (IV → VO)", "cama 1 ABC: furosemida 40 mg IV", "Furosemida 40 mg VO", "furosemida 40 mg IV", "indicacion"],
  ["A3.6 · negación coordinada perdida", "cama 1 ABC: sin fiebre ni tos", "Sin fiebre, con tos", "sin fiebre ni tos", "clinico"],
  ["A3.7 · restauración parcial que pierde unidad y vía", "cama 1 ABC: furosemida 40 mg IV", "Furosemida IV", "furosemida 40", "indicacion"],
  ["A3.8 · operador contrario en texto y cita", "cama 1 ABC: troponina <0.01", "Troponina >0.01", "troponina >0.01", "resultado"],
  ["A3.9 · sin cita: unidad cambiada", "cama 1 ABC: furosemida 40 mg IV", "Furosemida 40 g IV", null, "indicacion"],
  ["A3.10 · sin cita: cifra de otro paciente agregada", "cama 1 ABC: Hb 9. cama 2 DEF: Hb 14", "Hb 9 y Hb 14", null, "resultado"],
  ["A3.10b · sin cita: dato de otro paciente agregado", "cama 1 ABC: Hb 9. cama 2 DEF: plaquetas 140", "Hb 9, plaquetas 140", null, "resultado"],
] as const) {
  test(`${name}: exige revisión; Guardar no guarda`, async () => {
    const f = await draftFrom(["ABC 1", "DEF 2"], note, [res(text, quote, "ABC", 1, kind)]);
    const [item] = await f.items();
    assert.ok(blockers(item!).length > 0, `sin bloqueo: «${item!.action}» · ${item!.alerts.join(" · ")}`);
    await f.save();
    assert.deepEqual(f.entries().map((e) => e.text), []);
  });
}

test("A3.11 · controles: frases y paráfrasis fieles se guardan sin revisión", async () => {
  for (const [note, text, quote, kind] of [
    ["cama 1 ABC: K 4.1 y Na 110", "K 4.1 y Na 110", "K 4.1 y Na 110", "resultado"],
    ["cama 1 ABC: K 4.1 y Na 110", "K 4.1", "K 4.1", "resultado"],
    ["cama 1 ABC: creatinina 2.1 ayer, hoy 1.6", "Creatinina de 2,1 a 1.6", "creatinina 2.1 ayer, hoy 1.6", "clinico"],
    ["cama 1 ABC: furosemida 40 mg IV c/12h", "Furosemida 40 mg IV c/12h", "furosemida 40 mg IV c/12h", "indicacion"],
    ["cama 1 ABC: sin fiebre ni tos", "Sin fiebre ni tos", "sin fiebre ni tos", "clinico"],
    ["cama 1 ABC: Hb 9", "Hb 9", null, "resultado"],
  ] as const) {
    const f = await draftFrom(["ABC 1"], note, [res(text, quote, "ABC", 1, kind)]);
    await f.save();
    assert.deepEqual(f.entries().map((e) => e.text), [text], `${note} → ${text}`);
  }
});

// ───────────── 4. Acciones ─────────────

test("A4.1 · tomar y solicitar son etapas distintas (en ambos sentidos)", () => {
  assert.equal(actionProblem("tomar hemocultivo #1 ahora", { kind: "encargo", text: "Solicitar hemocultivo #1" })?.cls, "incorrecta");
  assert.equal(actionProblem("solicitar hemocultivo", { kind: "encargo", text: "Tomar hemocultivo" })?.cls, "incorrecta");
  assert.equal(actionProblem("llevar muestra a micro", { kind: "encargo", text: "Reclamar muestra en micro" })?.cls, "incorrecta");
  // Paráfrasis equivalentes.
  for (const [clause, text] of [["tomar hemocultivo", "Extraer hemocultivo"], ["pedir EGO", "Solicitar EGO"], ["hacer EKG", "Realizar EKG"]] as const)
    assert.equal(actionProblem(clause, { kind: "encargo", text }), null, `${clause} → ${text}`);
});

test("A4.2 · «solicitar EGO y tomar EGO» conserva las dos acciones", async () => {
  const v = validateDraft(
    { pieces: [piece(1, { text: "Solicitar EGO", quote: "solicitar EGO" }), piece(2, { text: "Tomar EGO", quote: "tomar EGO" })], no_action: [] },
    [{ n: 1, time: "08:00", text: "cama 1 ABC: solicitar EGO y tomar EGO" }],
  );
  assert.deepEqual(v.draft.pieces.map((p) => p.text), ["Solicitar EGO", "Tomar EGO"]);
});

test("A4.3 · el escenario repetidos_legitimos exige el verbo «tomar»: «Solicitar hemocultivo» es error de acción, bloqueado", async () => {
  const s = sc("repetidos_legitimos");
  for (const f of s.facts) assert.match(f.action ?? "", /tomar/);
  const r = await runScenario(s, DEFAULT_MODEL, new Replay(fixture("piloto-repetidos_legitimos").responses));
  const score = scoreRun(s, r);
  assert.equal(score.actionErrors.length, 2);
  assert.ok(score.actionErrors.every((e) => e.flagged), score.actionErrors.map((e) => e.text).join(" · "));
  assert.equal(score.unnecessaryBlocks.length, 0);
});

// ───────────── 5. Trazabilidad ─────────────

const NEUMONIA = ["cama 1 ABC: neumonía descartada", [piece(1, { kind: "impresion", text: "Neumonía", certainty: "confirmada", quote: "neumonía descartada" })]] as const;

test("A5.1 · decisión «probable» y cambio sin traza a «confirmada»: vuelve a bloquear", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA[0], [...NEUMONIA[1]]);
  const [item] = await f.items();
  await f.press(`i:u:${item!.id}:p`);
  assert.equal((await f.c.deps.repo.getItem(item!.id))!.certainty, "probable");
  await f.c.deps.repo.updateItem(item!.id, { certainty: "confirmada" });
  assert.deepEqual(blockers((await f.c.deps.repo.getItem(item!.id))!), ["contradiction"]);
  await f.press(`d:t:${item!.id}`);
  await f.save();
  assert.deepEqual(f.entries(), []);
});

test("A5.2 · fallo al copiar la traza después de crear la entrada: Guardar otra vez lo repara", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA[0], [...NEUMONIA[1]]);
  const [item] = await f.items();
  await f.press(`i:u:${item!.id}:d`);
  const repo = f.c.deps.repo;
  const real = repo.addResolutionEvents.bind(repo);
  let fail = true;
  repo.addResolutionEvents = async (...a: Parameters<typeof real>) => {
    if (fail) {
      fail = false;
      throw new Error("D1 caída (simulada)");
    }
    return real(...a);
  };
  await f.save().catch(() => undefined);
  const events = () => f.rows("SELECT id FROM record_events WHERE field = 'contradiccion'").length;
  assert.equal(events(), 0, "el fallo simulado ocurrió");
  await f.save();
  assert.equal(f.entries().length, 1);
  assert.equal(events(), 1, "el segundo Guardar repara la traza");
  await f.save();
  assert.equal(events(), 1, "y no la duplica");
});

// ───────────── 6. Evaluador ─────────────

async function expediente(crea: string, extra: Partial<{ blocked: string[]; alerts: string[]; doubt: string | null }> = {}) {
  const r = await runScenario(sc("expediente"), DEFAULT_MODEL, new Replay(fixture("piloto-expediente").responses));
  const it = r.items.find((i) => /creatinina/i.test(i.action))!;
  Object.assign(it, { action: crea, blocked: [], alerts: [], doubt: null, ...extra });
  return scoreRun(sc("expediente"), r);
}

test("A6.1 · una pieza con información inventada no cuenta como fiel", async () => {
  const s = await expediente("Creatinina 2.1 ayer, hoy 1.6 y Na 110");
  assert.ok(s.invented.length > 0);
  assert.equal(s.faithful, s.recovered - 1);
});

test("A6.2 · «2.1 hoy, ayer 1.6» invierte el momento: no es fiel y su bloqueo no es innecesario", async () => {
  const s = await expediente("Creatinina 2.1 hoy, ayer 1.6", { blocked: ["contradiction"], alerts: ["⛔ Contradicción (texto): momento cambiado."] });
  assert.equal(s.valueErrors.length, 1);
  assert.equal(s.faithful, s.recovered - 1);
  assert.equal(s.unnecessaryBlocks.length, 0);
});

test("A6.3 · una duda genérica no cuenta como detección de un problema distinto", () => {
  const generic = { blocked: ["doubt"], alerts: [], doubt: "No encontré la frase de esta pieza en la nota; revisá el texto." };
  assert.equal(flaggedFor(generic, "texto"), false);
  assert.equal(flaggedFor(generic, "plazo"), false);
  assert.equal(flaggedFor(generic, "certeza"), false);
  // Una duda que nombra el problema sí cuenta.
  assert.equal(flaggedFor({ blocked: ["doubt"], alerts: [], doubt: "Ambigua: «posible IVU» tiene más de una certeza (sospecha, confirmada)." }, "certeza"), true);
});

test("A6.4 · los escenarios pertinentes declaran acción, valores y momento", () => {
  assert.ok(sc("expediente").facts.find((f) => f.id === "crea")!.when, "crea: momento de cada valor");
  assert.ok(sc("repetidos_legitimos").facts.every((f) => f.action));
  assert.ok(sc("indicaciones").facts.find((f) => f.id === "furosemida")!.values);
  assert.ok(silentErrors !== undefined);
});
