/**
 * v0.5.7 · Hallazgos críticos de la auditoría independiente de Codex sobre v0.5.6 (e6da128), 14-12-2026.
 * Escritas ANTES de corregir: cada una reproduce un hallazgo hasta SQLite o hasta la solicitud
 * redactada cuando corresponde, con su control de caso válido. Solo datos ficticios; ninguna
 * llamada al modelo.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { narrativeUserPrompt } from "../src/ai/narrative";
import { validateDraft } from "../src/ai/validate";
import { handleUpdate } from "../src/bot";
import { buildRequest } from "../src/compose";
import { runBatch } from "../src/process";
import { blockers } from "../src/views";
import { FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const piece = (n: number, x: Record<string, unknown>) => ({
  n, patient: "ABC", kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null, ...x,
});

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
  const entries = () => rows<{ text: string; quote: string | null }>("SELECT text, quote FROM entries ORDER BY id");
  const tasks = () => rows<{ action: string }>("SELECT action FROM tasks ORDER BY id").map((r) => r.action);
  return { c, batchId, items, press, save, rows, entries, tasks };
}
const res = (text: string, quote: string | null, patient = "ABC", n = 1, kind = "resultado") => piece(n, { patient, kind, text, quote });
const one = (note: string, pieces: unknown[]) => validateDraft({ pieces, no_action: [] }, [{ n: 1, time: "08:00", text: note }]);

// ───────────── 1. Aislamiento con etiquetas sin dos puntos ─────────────

test("B1.1 · «C1 Hb 9. C2 Hb 14»: la cita guardada, el contexto de la IA y la solicitud de ABC no llevan el 14", async () => {
  const f = await draftFrom(["ABC 1", "DEF 2"], "C1 Hb 9. C2 Hb 14", [res("Hb 9", "Hb 9. C2 Hb 14", "C1"), res("Hb 14", "Hb 14", "C2", 2)]);
  const items = await f.items();
  // Las piezas «C1» y «C2» se asignan a la cama registrada; si no, se eligen a mano (no cambia lo que se prueba).
  for (const it of items) if (!it.episode_id) await f.press(`i:K:${it.id}:${it.patient === "C1" ? 1 : 2}`);
  await f.save();
  const abc = f.entries().find((e) => e.text === "Hb 9");
  assert.ok(abc, JSON.stringify(f.entries()));
  assert.ok(!/14|C2/.test(abc.quote ?? ""), `cita guardada: «${abc.quote}»`);
  const linked = f.rows<{ text: string }>("SELECT n.text FROM entry_notes l JOIN notes n ON n.id = l.note_id JOIN entries e ON e.id = l.entry_id WHERE e.text = 'Hb 9'");
  assert.deepEqual(linked.map((r) => r.text), ["C1 Hb 9. C2 Hb 14"], "la nota original completa sigue vinculada");
  const ep = (await f.c.deps.repo.getEpisode(1))!;
  const r = await buildRequest(f.c.deps.repo, ep, "USG renal", null, "America/Tegucigalpa", { runner: new FakeAi({ resumen: "Paciente con Hb 9 y Hb 14 [1]. Se solicita USG renal." }) });
  assert.ok(!/14/.test(narrativeUserPrompt(r.narrative)), narrativeUserPrompt(r.narrative));
  assert.ok(!/14/.test(r.summary), r.summary);
});

test("B1.2 · sin pacientes registrados, «C1 Hb 9. C2 Hb 14» también se separa", () => {
  const v = one("C1 Hb 9. C2 Hb 14", [res("Hb 9", "Hb 9. C2 Hb 14", "C1")]);
  assert.ok(!/14/.test(v.draft.pieces[0]!.quote ?? ""), `cita: «${v.draft.pieces[0]!.quote}»`);
});

test("B1.3 · control: «C3 bajo» (complemento) sigue sin ser un paciente", () => {
  const v = one("cama 4 JKL: C3 bajo, C4 normal", [res("C3 bajo, C4 normal", "C3 bajo, C4 normal", "JKL")]);
  assert.equal(v.draft.pieces[0]!.quote, "C3 bajo, C4 normal");
});

// ───────────── 2. Valores asociados a su concepto ─────────────

for (const [name, note, text, quote, kind] of [
  ["B2.1 · Hb 9 → Glucosa 9 (cita parcial)", "cama 1 ABC: Hb 9", "Glucosa 9", "9", "resultado"],
  ["B2.1b · Hb 9 → Glucosa 9 (sin cita)", "cama 1 ABC: Hb 9", "Glucosa 9", null, "resultado"],
  ["B2.1c · Hb 9 → Glucosa 9 (cita literal)", "cama 1 ABC: Hb 9", "Glucosa 9", "Hb 9", "resultado"],
  ["B2.2 · Na 140 → K 140 (sin cita)", "cama 1 ABC: Na 140", "K 140", null, "resultado"],
  ["B2.2b · Na 140 → K 140 (cita literal)", "cama 1 ABC: Na 140", "K 140", "Na 140", "resultado"],
  ["B2.3 · Furosemida → Omeprazol 40 mg IV (cita literal)", "cama 1 ABC: furosemida 40 mg IV", "Omeprazol 40 mg IV", "furosemida 40 mg IV", "indicacion"],
  ["B2.3b · Furosemida → Omeprazol 40 mg IV (sin cita)", "cama 1 ABC: furosemida 40 mg IV", "Omeprazol 40 mg IV", null, "indicacion"],
  ["B2.4 · Furosemida 40 mg IV → Furosemida 40 mg (sin cita)", "cama 1 ABC: furosemida 40 mg IV", "Furosemida 40 mg", null, "indicacion"],
  ["B2.4b · Furosemida 40 mg IV → Furosemida 40 mg (cita parcial)", "cama 1 ABC: furosemida 40 mg IV", "Furosemida 40 mg", "furosemida 40 mg", "indicacion"],
  ["B2.5 · Retirar → Colocar sonda vesical (indicación, cita literal)", "cama 1 ABC: retirar sonda vesical", "Colocar sonda vesical", "retirar sonda vesical", "indicacion"],
  ["B2.5b · Retirar → Colocar sonda vesical (encargo, sin cita)", "cama 1 ABC: retirar sonda vesical", "Colocar sonda vesical", null, "encargo"],
  ["B2.5c · Retirar → Colocar sonda vesical (encargo, cita parcial)", "cama 1 ABC: retirar sonda vesical", "Colocar sonda vesical", "sonda vesical", "encargo"],
] as const) {
  test(`${name}: exige revisión; Guardar no guarda`, async () => {
    const f = await draftFrom(["ABC 1"], note, [res(text, quote, "ABC", 1, kind)]);
    const [item] = await f.items();
    assert.ok(blockers(item!).length > 0, `sin bloqueo: «${item!.action}» · ${item!.alerts.join(" · ")}`);
    await f.save();
    assert.deepEqual([...f.entries().map((e) => e.text), ...f.tasks()], []);
  });
}

test("B2.6 · controles: el mismo dato con otro nombre o con más palabras se guarda sin revisión", async () => {
  for (const [note, text, quote, kind] of [
    ["cama 1 ABC: Hb 9", "Hemoglobina 9", null, "resultado"],
    ["cama 1 ABC: Hb 9", "Hb bajó a 9", "Hb 9", "resultado"],
    ["cama 1 ABC: Na 140", "Sodio 140", "Na 140", "resultado"],
    ["cama 1 ABC: furosemida 40 mg IV", "Furosemida 40 mg IV", null, "indicacion"],
    ["cama 1 ABC: furosemida 40 mg IV c/12h", "Furosemida 40 mg IV cada 12 h", "furosemida 40 mg IV c/12h", "indicacion"],
  ] as const) {
    const f = await draftFrom(["ABC 1"], note, [res(text, quote, "ABC", 1, kind)]);
    await f.save();
    assert.deepEqual(f.entries().map((e) => e.text), [text], `${note} → ${text}`);
  }
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: retirar sonda vesical", [piece(1, { text: "Retirar sonda vesical", quote: null })]);
  await f.save();
  assert.deepEqual(f.tasks(), ["Retirar sonda vesical"]);
});

// ───────────── 3. Vigencia: notas posteriores no citadas ─────────────

for (const [name, notes] of [
  ["B3.1 · «Cama 1 ABC pedir TAC» / «Cama 1 ABC cancelar TAC», el modelo cita solo la primera", ["Cama 1 ABC pedir TAC", "Cama 1 ABC cancelar TAC"]],
  ["B3.2 · cama en una nota y siglas en la otra", ["Cama 1 pedir TAC", "ABC cancelar TAC"]],
  ["B3.3 · siglas en una nota y cama sin dos puntos en la otra", ["ABC pedir TAC", "C1 cancelar TAC"]],
] as const) {
  test(`${name}: la tarea queda en revisión y no se guarda`, async () => {
    const f = await draftFrom(["ABC 1"], [...notes], [piece(1, { text: "Pedir TAC", quote: "pedir TAC", source_notes: [1] })]);
    const [item] = await f.items();
    assert.ok(blockers(item!).length > 0, item!.alerts.join(" · "));
    await f.save();
    assert.deepEqual(f.tasks(), []);
  });
}

test("B3.4 · control: la cancelación de otro paciente en una nota posterior no afecta a ABC", async () => {
  const f = await draftFrom(["ABC 1", "DEF 2"], ["Cama 1 ABC pedir TAC", "Cama 2 DEF cancelar TAC"], [piece(1, { text: "Pedir TAC", quote: "pedir TAC", source_notes: [1] })]);
  await f.save();
  assert.deepEqual(f.tasks(), ["Pedir TAC"]);
});

test("B3.5 · control: cama reutilizada; la cancelación del paciente nuevo de la cama 1 no afecta a ABC", async () => {
  const f = await draftFrom(["ABC 1", "XYZ 3"], ["Cama 1 ABC pedir TAC", "Cama 1 XYZ cancelar TAC"], [piece(1, { text: "Pedir TAC", quote: "pedir TAC", source_notes: [1] })]);
  await f.save();
  assert.deepEqual(f.tasks(), ["Pedir TAC"]);
});

test("B3.6 · control: una cancelación ANTERIOR no revoca un pedido posterior", async () => {
  const f = await draftFrom(["ABC 1"], ["Cama 1 ABC cancelar TAC", "Cama 1 ABC pedir TAC"], [piece(1, { text: "Pedir TAC", quote: "pedir TAC", source_notes: [2] })]);
  await f.save();
  assert.deepEqual(f.tasks(), ["Pedir TAC"]);
});

// ───────────── 4. «Usar la frase de la nota» con varias tareas ─────────────

const HC = "cama 1 ABC: tomar hemocultivo #1 ahora y hemocultivo #2 en 30 minutos";

test("B4.1 · dos contradicciones de la misma frase: cada tarea conserva su acción y su horario", async () => {
  const f = await draftFrom(["ABC 1"], HC, [
    piece(1, { text: "Solicitar hemocultivo #1", quote: "tomar hemocultivo #1 ahora" }),
    piece(2, { text: "Solicitar hemocultivo #2 en 30 minutos", quote: "hemocultivo #2 en 30 minutos" }),
  ]);
  const items = await f.items();
  for (const it of items) {
    assert.ok(blockers(it).includes("contradiction"), it.alerts.join(" · "));
    await f.press(`i:r:${it.id}:tn`);
  }
  await f.save();
  const t = f.tasks();
  assert.equal(t.length, 2, JSON.stringify(t));
  assert.match(t[0]!, /^Tomar hemocultivo #1 ahora$/);
  assert.match(t[1]!, /^Tomar hemocultivo #2 en 30 minutos$/);
  // La traza de cada una registra la frase elegida.
  const ev = f.rows<{ new_value: string }>("SELECT new_value FROM task_events WHERE field = 'contradiccion' ORDER BY id");
  assert.equal(ev.length, 2);
});

test("B4.2 · si la frase no se puede repartir sin ambigüedad, no se ofrece y se pide edición individual", async () => {
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: tomar hemocultivo y hemocultivo", [
    piece(1, { text: "Solicitar hemocultivo", quote: "tomar hemocultivo y hemocultivo" }),
    piece(2, { text: "Solicitar hemocultivo", quote: "tomar hemocultivo y hemocultivo", n: 2 }),
  ]);
  for (const it of await f.items()) {
    assert.ok(blockers(it).includes("contradiction"));
    await f.press(`i:r:${it.id}:tn`);
  }
  await f.save();
  assert.deepEqual(f.tasks(), [], "no se guardan dos tareas con la instrucción completa");
});
