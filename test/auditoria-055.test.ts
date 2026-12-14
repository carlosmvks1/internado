/**
 * v0.5.5 · Hallazgos de la auditoría independiente de Codex sobre 2aa3e0b / 4047cdd (13-12-2026).
 * Cada prueba reproduce un hallazgo hasta SQLite cuando corresponde, con su control de caso válido.
 * Solo datos ficticios; ninguna llamada al modelo.
 *
 * Guardado «directo» = solo tocar Guardar con las marcas iniciales (sin saveAll, que marca piezas en revisión).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_MODEL } from "../src/ai/interpreter";
import { actionProblem, negationProblem, tentativeProblem } from "../src/ai/fidelity";
import { verifyNarrative, type NarrativeInput } from "../src/ai/narrative";
import { validateDraft } from "../src/ai/validate";
import { handleUpdate } from "../src/bot";
import { runBatch } from "../src/process";
import { blockers } from "../src/views";
import { Replay, runScenario } from "../scripts/eval/run";
import { SCENARIOS } from "../scripts/eval/scenarios";
import { scoreRun, silentErrors } from "../scripts/eval/score";
import { FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const piece = (n: number, x: Record<string, unknown>) => ({
  n, patient: "ABC", kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null, ...x,
});
const validate = (note: string, pieces: unknown[]) => validateDraft({ pieces, no_action: [] }, [{ n: 1, time: "08:00", text: note }]);
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/regresion/${name}.json`, import.meta.url), "utf8")) as { responses: string[] };
const sc = (id: string) => SCENARIOS.find((s) => s.id === id)!;

async function draftFrom(patients: string[], note: string, pieces: unknown[]) {
  const c = makeDeps(new FakeAi({ pieces, no_action: [] }), new Date("2026-12-10T12:00:00Z"));
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);
  for (const p of patients) await send(`/nuevo ${p}`);
  c.clock.now = new Date("2026-12-10T14:45:00Z");
  await send(note);
  await send("/procesar");
  const batchId = c.queue.at(-1)!;
  await runBatch(batchId, c.deps);
  const items = () => c.deps.repo.listItems(batchId);
  const press = (data: string) => handleUpdate(callback(data), c.deps);
  /** Solo Guardar, con las marcas iniciales. */
  const save = () => press(`d:s:${batchId}`);
  const rows = <T>(sql: string) => c.raw.prepare(sql).all().map((r) => ({ ...r })) as T[];
  const entries = () => rows<{ text: string; certainty: string | null }>("SELECT text, certainty FROM entries ORDER BY id");
  return { c, batchId, items, press, save, rows, entries };
}
const res = (text: string, quote: string, patient = "ABC", n = 1, kind = "resultado") => piece(n, { patient, kind, text, quote });

// ───────────── 1. Aislamiento entre pacientes y preservación cuantitativa ─────────────

test("H1.1 · una cita que cruza a otro paciente no contamina el registro", async () => {
  const f = await draftFrom(["ABC 1", "DEF 2"], "cama 1 ABC: Hb 9. cama 2 DEF: Hb 14", [res("Hb 9", "Hb 9. cama 2 DEF: Hb 14"), res("Hb 14", "Hb 14", "DEF", 2)]);
  await f.save();
  const texts = f.entries().map((e) => e.text);
  assert.ok(!texts.some((t) => /DEF/.test(t) && /9/.test(t)), texts.join(" | "));
  assert.deepEqual(texts.sort(), ["Hb 14", "Hb 9"]);
});

for (const [name, note, text, quote, forbidden] of [
  ["H1.2 · «plaquetas 150» no es «plaquetas 150000»", "cama 1 ABC: plaquetas 150000", "Plaquetas bajas", "plaquetas 150", /^Plaquetas 150$/],
  ["H1.3 · «creatinina 2.1» no es «creatinina 2.15»", "cama 1 ABC: creatinina 2.15", "Creatinina elevada", "creatinina 2.1", /2\.1$/],
  ["H1.4 · el operador se conserva: «<0.01» no es «>0.01»", "cama 1 ABC: troponina <0.01", "Troponina elevada", "troponina >0.01", />0\.01/],
  ["H1.5 · la unidad se conserva: «40 mg» no es «40 g»", "cama 1 ABC: furosemida 40 mg IV c/12h", "Furosemida 40 g IV c/12h", "furosemida 40 mg IV c/12h", /40 g/],
  ["H1.6 · la temporalidad se conserva: 2.1 ayer, 1.6 hoy", "cama 1 ABC: creatinina 2.1 ayer, hoy 1.6", "Creatinina 1.6 ayer, hoy 2.1", "creatinina 2.1 ayer, hoy 1.6", /1\.6 ayer/],
  ["H1.7 · una cita incompleta no permite guardar el resumen sin cifras", "cama 1 ABC: creatinina 2.1 ayer, hoy 1.6", "Creatinina en descenso", "creatinina", /descenso/],
  ["H1.8 · un valor inventado no se guarda", "cama 1 ABC: Hb 9", "Hb 9.5", "Hb 9", /9\.5/],
] as const) {
  test(`${name} (exige resolución humana; nada se guarda con Guardar)`, async () => {
    const kind = /furosemida/.test(note) ? "indicacion" : "resultado";
    const f = await draftFrom(["ABC 1"], note, [res(text, quote, "ABC", 1, kind)]);
    const [item] = await f.items();
    assert.ok(blockers(item!).length > 0, `sin bloqueo: «${item!.action}» · ${item!.alerts.join(" · ")}`);
    await f.save();
    assert.ok(!f.entries().some((e) => forbidden.test(e.text)), f.entries().map((e) => e.text).join(" | "));
    assert.equal(f.entries().length, 0);
  });
}

test("H1.9 · «K 4.1» no se amplía con el sodio de la misma frase", async () => {
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: K 4.1 y Na 110", [res("K 4.1", "K 4.1 y Na 110")]);
  await f.save();
  assert.deepEqual(f.entries().map((e) => e.text), ["K 4.1"]);
});

test("H1.10 · control: dos mediciones del mismo dato en la frase se restauran solas y se guardan", async () => {
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: creatinina 2.1 ayer, hoy 1.6. Diuresis conservada", [res("Creatinina en disminución", "creatinina 2.1 ayer, hoy 1.6", "ABC", 1, "clinico")]);
  await f.save();
  assert.deepEqual(f.entries().map((e) => e.text), ["Creatinina 2.1 ayer, hoy 1.6"]);
  // Y la paráfrasis con los mismos valores en el mismo orden no se toca.
  const v = validate("cama 1 ABC: creatinina 2.1 ayer, hoy 1.6", [res("Creatinina de 2,1 a 1.6", "creatinina 2.1 ayer, hoy 1.6")]);
  assert.equal(v.draft.pieces[0]!.text, "Creatinina de 2,1 a 1.6");
  assert.equal(v.draft.pieces[0]!.doubt, null);
});

test("H1.12 · hallado al corregir: cita no literal y sin cifras, pero la nota da valores de ese dato → bloquea", async () => {
  // Antes solo dejaba una advertencia («la frase no está tal cual»), que no impide guardar.
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: creatinina 2.1 ayer, hoy 1.6", [res("Creatinina en descenso", "crea en descenso", "ABC", 1, "clinico")]);
  const [item] = await f.items();
  assert.deepEqual(blockers(item!), ["contradiction"], item!.alerts.join(" · "));
  await f.save();
  assert.equal(f.entries().length, 0);
  // Control: un dato sin cifras en la nota y cita no literal no se bloquea por valores.
  const v = validate("cama 1 ABC: abdomen blando, depresible", [res("Abdomen blando", "abdomen blando y depresible", "ABC", 1, "clinico")]);
  assert.equal(v.draft.pieces[0]!.doubt, null);
});

test("H1.11 · el verificador de la redacción rechaza la inversión temporal de un hecho correcto", () => {
  const input: NarrativeInput = {
    facts: [{ ref: 1, kind: "resultado", certainty: null, source: "expediente", day: "10/12", text: "Creatinina 2.1 ayer, hoy 1.6", quote: null, subject: null, linked: false }],
    patient: { age: null, sex: null, service: null, ward: null, bed: null },
    study: "USG renal",
    baseline: "",
  };
  assert.deepEqual(verifyNarrative("Paciente con creatinina 2.1 ayer y 1.6 hoy [1]. Se solicita USG renal.", input), []);
  assert.ok(verifyNarrative("Paciente con creatinina 1.6 ayer y 2.1 hoy [1]. Se solicita USG renal.", input).some((p) => /orden|momento/.test(p)));
});

// ───────────── 2. Contradicciones independientes ─────────────

test("H2.1 · la vigencia se evalúa aunque ya haya una contradicción de texto; resolver el texto no la libera", async () => {
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: pedir TAC. Después cancelar TAC", [piece(1, { text: "Reclamar TAC", quote: "pedir TAC" })]);
  const [item] = await f.items();
  assert.ok(item!.alerts.some((a) => a.startsWith("⛔ Contradicción (texto)")), item!.alerts.join("\n"));
  assert.ok(item!.alerts.some((a) => a.startsWith("⛔ Contradicción (vigencia)")), item!.alerts.join("\n"));
  await f.press(`i:r:${item!.id}:tn`);
  await f.press(`d:t:${item!.id}`);
  await f.save();
  assert.equal(f.rows("SELECT id FROM tasks").length, 0);
  assert.deepEqual(blockers((await f.c.deps.repo.getItem(item!.id))!), ["contradiction"]);
});

test("H2.2 · control: la cancelación de otro paciente no bloquea", async () => {
  const f = await draftFrom(["ABC 1", "DEF 2"], "cama 1 ABC: pedir TAC. cama 2 DEF: cancelar TAC", [piece(1, { text: "Pedir TAC", quote: "pedir TAC" })]);
  const [item] = await f.items();
  assert.deepEqual(blockers(item!), [], item!.alerts.join("\n"));
});

test("H2.3 · volver a impresión revalida la certeza: no queda «sospecha» sin elegir", async () => {
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: neumonía descartada", [piece(1, { kind: "impresion", text: "Neumonía", certainty: "confirmada", quote: "neumonía descartada" })]);
  const [item] = await f.items();
  await f.press(`i:y:${item!.id}:c`);
  await f.press(`i:y:${item!.id}:i`);
  const fresh = (await f.c.deps.repo.getItem(item!.id))!;
  assert.deepEqual(blockers(fresh), ["contradiction"], fresh.alerts.join("\n"));
  await f.press(`d:t:${item!.id}`);
  await f.save();
  assert.equal(f.entries().length, 0);
  await f.press(`i:u:${item!.id}:d`);
  await f.save();
  assert.deepEqual(f.entries(), [{ text: "Neumonía", certainty: "descartada" }]);
});

// ───────────── 3. Consistencia de la trazabilidad ─────────────

const NEUMONIA = ["cama 1 ABC: neumonía descartada", [piece(1, { kind: "impresion", text: "Neumonía", certainty: "confirmada", quote: "neumonía descartada" })]] as const;
const events = (f: Awaited<ReturnType<typeof draftFrom>>) =>
  f.rows<{ new_value: string }>("SELECT new_value FROM record_events WHERE field = 'contradiccion' ORDER BY id").map((r) => JSON.parse(r.new_value).elegido);

test("H3.1 · cambios sucesivos: la última decisión registrada es el valor guardado", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA[0], [...NEUMONIA[1]]);
  const [item] = await f.items();
  await f.press(`i:u:${item!.id}:d`);
  await f.press(`i:u:${item!.id}:c`);
  await f.save();
  assert.deepEqual(f.entries(), [{ text: "Neumonía", certainty: "confirmada" }]);
  assert.deepEqual(events(f), ["descartada", "confirmada"]);
});

test("H3.2 · un fallo entre la traza y el campo no deja un registro incoherente; el reintento funciona", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA[0], [...NEUMONIA[1]]);
  const [item] = await f.items();
  const repo = f.c.deps.repo;
  const real = repo.updateItem.bind(repo);
  let fail = true;
  repo.updateItem = async (...a: Parameters<typeof real>) => {
    if (fail && "certainty" in a[1]) {
      fail = false;
      throw new Error("D1 caída (simulada)");
    }
    return real(...a);
  };
  await f.press(`i:u:${item!.id}:d`).catch(() => undefined);
  await f.press(`d:t:${item!.id}`).catch(() => undefined);
  await f.save();
  assert.equal(f.entries().length, 0, "nada guardado tras el fallo");
  const after = (await repo.getItem(item!.id))!;
  assert.equal(after.certainty, "confirmada");
  assert.deepEqual(blockers(after), ["contradiction"]);
  await f.press(`i:u:${item!.id}:d`);
  await f.save();
  assert.deepEqual(f.entries(), [{ text: "Neumonía", certainty: "descartada" }]);
  assert.deepEqual(events(f), ["descartada"]);
});

test("H3.3 · texto: usar la frase de la nota y después reescribirla deja dos decisiones; la última es la tarea guardada", async () => {
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: conseguir furosemida en farmacia", [piece(1, { text: "Solicitar furosemida", quote: "conseguir furosemida en farmacia" })]);
  const [item] = await f.items();
  await f.press(`i:r:${item!.id}:tn`);
  await f.press(`i:f:${item!.id}:a`);
  const prompt = f.c.tg.sent.at(-1)!;
  const reply = textUpdate("Conseguir furosemida en farmacia del hospital", f.c.clock.now);
  await handleUpdate({ ...reply, message: { ...reply.message, reply_to_message: { message_id: prompt.id, date: 0, chat: reply.message.chat } } }, f.c.deps);
  const fresh = (await f.c.deps.repo.getItem(item!.id))!;
  assert.deepEqual(blockers(fresh), [], fresh.alerts.join("\n"));
  if (fresh.mark !== "in") await f.press(`d:t:${item!.id}`);
  await f.save();
  assert.deepEqual(f.rows<{ action: string }>("SELECT action FROM tasks").map((r) => r.action), ["Conseguir furosemida en farmacia del hospital"]);
  const ev = f.rows<{ new_value: string }>("SELECT new_value FROM task_events WHERE field = 'contradiccion' ORDER BY id").map((r) => JSON.parse(r.new_value).elegido);
  assert.deepEqual(ev, ["Conseguir furosemida en farmacia", "Conseguir furosemida en farmacia del hospital"]);
});

test("H3.4 · una decisión que ya no coincide con el valor (cambio por otro camino) vuelve a bloquear", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA[0], [...NEUMONIA[1]]);
  const [item] = await f.items();
  await f.press(`i:u:${item!.id}:d`);
  // Simula una escritura del campo sin traza (código viejo o un camino nuevo que se olvide de la traza).
  await f.c.deps.repo.updateItem(item!.id, { certainty: "confirmada" });
  const fresh = (await f.c.deps.repo.getItem(item!.id))!;
  assert.deepEqual(blockers(fresh), ["contradiction"]);
  await f.press(`d:t:${item!.id}`);
  await f.save();
  assert.equal(f.entries().length, 0);
});

// ───────────── 4. Fidelidad semántica ─────────────

test("H4.1 · negaciones coordinadas: «sin fiebre ni tos» no produce «Tos»", () => {
  for (const quote of ["sin fiebre ni tos", "tos"]) {
    const v = validate("cama 1 ABC: sin fiebre ni tos", [piece(1, { kind: "clinico", text: "Tos", quote })]);
    assert.ok(v.draft.pieces[0]!.doubt, `cita «${quote}»`);
  }
  assert.equal(negationProblem("sin fiebre, con tos", { kind: "clinico", text: "Tos" }), null);
  assert.equal(negationProblem("sin fiebre ni tos", { kind: "clinico", text: "Sin fiebre ni tos" }), null);
});

test("H4.2 · «posible egreso» no se guarda como «Dar alta» sin resolver", async () => {
  assert.equal(tentativeProblem("posible egreso", { kind: "encargo", text: "Dar alta" })?.cls, "incorrecta");
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: posible egreso", [piece(1, { text: "Dar alta", quote: "posible egreso" })]);
  const [item] = await f.items();
  await f.press(`d:t:${item!.id}`);
  await f.save();
  assert.equal(f.rows("SELECT id FROM tasks").length, 0);
  // Control: «posible IVU, tomar EGO» sigue sin bloqueo (la posibilidad es el diagnóstico, no la acción).
  assert.equal(tentativeProblem("posible IVU, tomar EGO", { kind: "encargo", text: "Tomar EGO" }), null);
});

test("H4.3 · acciones: solicitar ≠ realizar, reclamar ≠ revisar, conseguir ≠ revisar; «en la farmacia» es un destino", () => {
  for (const [clause, text] of [
    ["solicitar EGO", "Realizar EGO"],
    ["reclamar urocultivo", "Revisar urocultivo"],
    ["conseguir furosemida en farmacia", "Revisar furosemida en farmacia"],
    ["conseguir furosemida en la farmacia", "Conseguir furosemida"],
  ] as const)
    assert.ok(actionProblem(clause, { kind: "encargo", text }), `${clause} → ${text}`);
  for (const [clause, text] of [
    ["pedir EGO", "Solicitar EGO"],
    ["tomar BH", "Realizar BH"],
    ["hacer EKG", "Tomar EKG"],
    ["reclamar urocultivo", "Recoger urocultivo"],
    ["revisar resultado de BH", "Ver resultado de BH"],
    ["conseguir furosemida en la farmacia", "Buscar furosemida en la farmacia"],
  ] as const)
    assert.equal(actionProblem(clause, { kind: "encargo", text }), null, `${clause} → ${text}`);
});

test("H4.4 · decisión del usuario (v0.5.6): «tomar hemocultivo» → «Solicitar hemocultivo» se bloquea, igual que al revés", () => {
  // v0.5.5 solo avisaba en este sentido para no contar un bloqueo en piloto-repetidos_legitimos. El usuario
  // decidió que solicitar y tomar son etapas distintas, y que esa grabación tenía mal la referencia (el
  // escenario no exigía el verbo): ver docs/eval/candidata-v0.5.6.md. La prueba pasa a exigir el bloqueo.
  assert.equal(actionProblem("tomar hemocultivo #1 ahora", { kind: "encargo", text: "Solicitar hemocultivo #1" })?.cls, "incorrecta");
  assert.equal(actionProblem("solicitar hemocultivo", { kind: "encargo", text: "Tomar hemocultivo" })?.cls, "incorrecta");
});

// ───────────── 5. Evaluador ─────────────

async function pilot(id: string) {
  return runScenario(sc(id), DEFAULT_MODEL, new Replay(fixture(`piloto-${id}`).responses));
}

test("H5.1 · una advertencia de hora no cuenta como detección del error de acción", async () => {
  const r = await pilot("indicaciones");
  const it = r.items.find((i) => i.kind === "encargo")!;
  Object.assign(it, { action: "Revisar furosemida en farmacia", due_time: "17:15", blocked: [], doubt: null, alerts: ["Tarea 4 (GHI): la hora 17:15 no aparece en las notas citadas."] });
  const s = scoreRun(sc("indicaciones"), r);
  assert.equal(s.actionErrors.length, 1);
  assert.equal(s.actionErrors[0]!.flagged, false);
  assert.ok(silentErrors(s) > 0);
});

test("H5.2 · recuperación, fidelidad y seguridad van por separado; la inversión de creatinina es un error", async () => {
  const ind = scoreRun(sc("indicaciones"), await pilot("indicaciones"));
  assert.equal(ind.recovered, 4);
  assert.equal(ind.faithful, 3, "«Solicitar furosemida» se recupera pero no es fiel");
  const r = await pilot("expediente");
  const crea = r.items.find((i) => /creatinina/i.test(i.action))!;
  Object.assign(crea, { action: "Creatinina 1.6 ayer, hoy 2.1", blocked: [], alerts: [], doubt: null });
  const s = scoreRun(sc("expediente"), r);
  assert.equal(s.valueErrors.length, 1);
  assert.ok(silentErrors(s) > 0);
});

test("H5.3 · negaciones, condiciones y plazos sin señalar cuentan como errores silenciosos", async () => {
  const r = await runScenario(sc("multi_siglas"), DEFAULT_MODEL, new Replay(fixture("piloto-multi_siglas").responses));
  const avisar = r.items.find((i) => /avisar/i.test(i.action))!;
  Object.assign(avisar, { action: "Avisar al R1 si glucosa menor de 250", blocked: [], alerts: [], doubt: null });
  const s = scoreRun(sc("multi_siglas"), r);
  assert.equal(s.conditionErrors.length, 1);
  assert.ok(silentErrors(s) > 0);
});

test("H5.4 · la redacción del modelo y la del borrador de respaldo se miden por separado", async () => {
  const s = scoreRun(sc("expediente"), await pilot("expediente"));
  assert.equal(s.writing!.source, "respaldo");
});
