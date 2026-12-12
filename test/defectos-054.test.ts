/**
 * v0.5.4 · Tres defectos reproducidos por la auditoría de Codex sobre 8d98bb0, con pruebas permanentes
 * hasta la persistencia en la base de datos. Solo datos ficticios; ninguna llamada al modelo (las
 * respuestas son las grabadas del piloto o escritas a mano).
 *
 * 1. Preservación cuantitativa: «creatinina 2.1 ayer, hoy 1.6» no puede quedar como «creatinina en
 *    disminución» ni en la pieza guardada ni en la redacción; el evaluador exige ambos valores.
 * 2. Fidelidad de acciones: «Conseguir furosemida en farmacia» no es «Solicitar furosemida». Se respeta
 *    el verbo operativo y el destino, sin falsos positivos por paráfrasis equivalentes.
 * 3. Contradicciones explícitas: una neumonía descartada propuesta como confirmada no se guarda con
 *    «Ya está claro»; hay que elegir la certeza, y la decisión queda trazada en el historial.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_MODEL } from "../src/ai/interpreter";
import { actionProblem } from "../src/ai/fidelity";
import { verifyNarrative } from "../src/ai/narrative";
import { quantities, validateDraft } from "../src/ai/validate";
import { handleUpdate } from "../src/bot";
import { runBatch } from "../src/process";
import { blockers, itemEditKeyboard } from "../src/views";
import { Replay, runScenario } from "../scripts/eval/run";
import { SCENARIOS } from "../scripts/eval/scenarios";
import { scoreRun } from "../scripts/eval/score";
import { FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const piece = (n: number, x: Record<string, unknown>) => ({
  n, patient: "ABC", kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null, ...x,
});
const validate = (note: string, pieces: unknown[]) => validateDraft({ pieces, no_action: [] }, [{ n: 1, time: "08:00", text: note }]);
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/regresion/${name}.json`, import.meta.url), "utf8")) as { responses: string[] };
const sc = (id: string) => SCENARIOS.find((s) => s.id === id)!;

/** Chat con pacientes, una nota, /procesar con la respuesta dada y el borrador listo. */
async function draftFrom(patients: string[], note: string, response: unknown) {
  const ai = new FakeAi(typeof response === "string" ? JSON.parse(response) : response);
  const c = makeDeps(ai, new Date("2026-12-10T12:00:00Z"));
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);
  for (const p of patients) await send(`/nuevo ${p}`);
  c.clock.now = new Date("2026-12-10T14:45:00Z");
  await send(note);
  await send("/procesar");
  const batchId = c.queue.at(-1)!;
  await runBatch(batchId, c.deps);
  const items = () => c.deps.repo.listItems(batchId);
  const press = (data: string) => handleUpdate(callback(data), c.deps);
  /** Marca para guardar todo lo que el borrador deja marcar y toca «Guardar». */
  const saveAll = async () => {
    for (const i of await items()) if (i.decision === "pending" && i.mark !== "in") await press(`d:t:${i.id}`);
    await press(`d:s:${batchId}`);
  };
  const rows = <T>(sql: string) => c.raw.prepare(sql).all().map((r) => ({ ...r })) as T[];
  return { c, batchId, items, press, saveAll, rows };
}

// ───────────── 1. Preservación cuantitativa ─────────────

test("1 · valores: la pieza guarda la frase con sus valores en vez del resumen «en disminución»", () => {
  const note = "Del expediente cama 2 DEF: creatinina 2.1 ayer, hoy 1.6. El Dr sospecha IRA prerrenal";
  const v = validate(note, [piece(1, { patient: "DEF", kind: "clinico", text: "Creatinina en disminución", quote: "creatinina 2.1 ayer, hoy 1.6" })]);
  assert.equal(v.draft.pieces[0]!.text, "Creatinina 2.1 ayer, hoy 1.6");
  assert.ok(v.corrections.some((x) => /perdió valores de la nota \(2\.1, 1\.6\)/.test(x)));
  // Una dosis también es un valor.
  const d = validate("cama 3 GHI: furosemida 40 mg IV c/12h", [piece(1, { patient: "GHI", kind: "indicacion", text: "Furosemida IV", quote: "furosemida 40 mg IV c/12h" })]);
  assert.equal(d.draft.pieces[0]!.text, "Furosemida 40 mg IV c/12h");
});

test("1 · valores: sin falsos positivos (paráfrasis con los mismos valores, cama, O2, horas)", () => {
  const same = validate("cama 2 DEF: creatinina 2.1 ayer, hoy 1.6", [piece(1, { patient: "DEF", kind: "resultado", text: "Creatinina de 2,1 a 1.6", quote: "creatinina 2.1 ayer, hoy 1.6" })]);
  assert.equal(same.draft.pieces[0]!.text, "Creatinina de 2,1 a 1.6");
  assert.equal(same.corrections.length + same.warnings.length, 0);
  const o2 = validate("cama 3 GHI: O2 por puntas a 2 L", [piece(1, { patient: "GHI", kind: "indicacion", text: "Oxígeno por cánulas nasales a 2 L", quote: "O2 por puntas a 2 L" })]);
  assert.equal(o2.draft.pieces[0]!.text, "Oxígeno por cánulas nasales a 2 L");
  assert.deepEqual(quantities("cama 2 DEF 08:45: O2 a 2 L, R1, Hb 9,8, furosemida 40mg c/12h"), ["2", "9.8", "40", "12"]);
});

test("1 · valores: si la frase no está tal cual en la nota, no se reemplaza y queda para revisar", () => {
  const v = validate("cama 2 DEF: creatinina 2.1 ayer, hoy 1.6", [piece(1, { patient: "DEF", kind: "clinico", text: "Creatinina en descenso", quote: "crea bajó de 2.1 a 1.6" })]);
  assert.equal(v.draft.pieces[0]!.text, "Creatinina en descenso");
  assert.ok(v.warnings.some((w) => /perdió valores de la frase original \(2\.1, 1\.6\)/.test(w)));
});

test("1 · valores: el evaluador exige ambos valores (pieza y redacción), no solo la palabra «creatinina»", async () => {
  const s = sc("expediente");
  assert.deepEqual(s.facts.find((f) => f.id === "crea")!.values, ["2 1", "1 6"]);
  assert.deepEqual(s.compose!.mustMention[0]!.words, ["creatinina|crea", "2 1", "1 6"]);
  // Una pieza que perdió valores (frase no literal: el validador no puede restaurarla) es un error de valores, señalado.
  const lost = await runScenario(s, DEFAULT_MODEL, new Replay([{ pieces: [piece(1, { patient: "DEF", kind: "clinico", text: "Creatinina en descenso", quote: "crea en descenso" })], no_action: [] }]));
  const score = scoreRun(s, lost);
  assert.equal(score.valueErrors.length, 1);
  assert.match(score.valueErrors[0]!.text, /sin 2 1, 1 6/);
  assert.equal(score.valueErrors[0]!.flagged, true);
  // La respuesta real del piloto: la pieza conserva los valores y la redacción los trae.
  const pilot = await runScenario(s, DEFAULT_MODEL, new Replay(fixture("piloto-expediente").responses));
  const ok = scoreRun(s, pilot);
  assert.equal(ok.valueErrors.length, 0);
  assert.deepEqual(ok.omitted, []);
  assert.match(pilot.compose!.finalSummary, /2\.1[^.]*1\.6/);
  assert.equal(ok.writing!.checks[0]!.ok, true, ok.writing!.checks[0]!.name);
});

test("1 · valores: el verificador rechaza una redacción con IA que resume los valores", async () => {
  const pilot = await runScenario(sc("expediente"), DEFAULT_MODEL, new Replay(fixture("piloto-expediente").responses));
  const input = pilot.compose!.narrative;
  const crea = input.facts.find((f) => /creatinina/i.test(f.text))!;
  assert.equal(crea.text, "Creatinina 2.1 ayer, hoy 1.6");
  const others = input.facts.filter((f) => f !== crea);
  const refs = (fs: typeof input.facts) => fs.map((f) => `[${f.ref}]`).join("");
  const summarized = `Paciente de [falta: edad], hospitalizado/a en el servicio de [falta: servicio], con creatinina en descenso [${crea.ref}]. Se plantea la posibilidad de IRA prerrenal y se solicita USG renal para descartar obstrucción ${refs(others)}.`;
  assert.ok(verifyNarrative(summarized, input).some((p) => /perdió valores del hecho \[\d+\] \(2\.1, 1\.6\)/.test(p)));
  assert.equal(verifyNarrative(input.baseline, input).filter((p) => /perdió valores/.test(p)).length, 0);
});

test("1 · valores: flujo completo — el registro del ingreso guarda 2.1 y 1.6", async () => {
  const f = await draftFrom(
    ["DEF 2"],
    "Del expediente cama 2 DEF: creatinina 2.1 ayer, hoy 1.6. El Dr sospecha IRA prerrenal, quiere USG renal para descartar obstrucción",
    fixture("piloto-expediente").responses[0],
  );
  await f.saveAll();
  const texts = f.rows<{ text: string }>("SELECT text FROM entries ORDER BY id").map((r) => r.text);
  assert.ok(texts.includes("Creatinina 2.1 ayer, hoy 1.6"), texts.join(" | "));
  assert.ok(!texts.some((t) => /disminuci/i.test(t)));
});

// ───────────── 2. Fidelidad de acciones ─────────────

test("2 · acción: «Conseguir furosemida en farmacia» → «Solicitar furosemida» queda bloqueada con la frase de la nota", () => {
  const note = "cama 3 GHI: furosemida 40 mg IV c/12h, dieta hiposódica. Conseguir furosemida en farmacia";
  const v = validate(note, [piece(1, { patient: "GHI", text: "Solicitar furosemida", quote: "Conseguir furosemida en farmacia" })]);
  const issue = v.issues.find((i) => i.contradiction)!;
  assert.equal(issue.cls, "incorrecta");
  assert.deepEqual(issue.contradiction, {
    field: "texto",
    said: "Conseguir furosemida en farmacia",
    reason: "La nota dice «conseguir» («Conseguir furosemida en farmacia») y la tarea dice «solicitar»: no es la misma acción.",
  });
  assert.equal(v.draft.pieces[0]!.text, "Solicitar furosemida", "nada se sustituye");
  // El mismo verbo sin el destino también es otra tarea.
  const noPlace = validate(note, [piece(1, { patient: "GHI", text: "Conseguir furosemida", quote: "Conseguir furosemida en farmacia" })]);
  assert.match(noPlace.issues.find((i) => i.contradiction)!.text, /«en farmacia» y la tarea no dice dónde/);
  // Llevar no es pedir.
  assert.equal(actionProblem("Llevar EGO al laboratorio", { kind: "encargo", text: "Solicitar EGO" })?.field, "texto");
});

test("2 · acción: paráfrasis equivalentes no bloquean", () => {
  const cases: [string, string][] = [
    ["Pedir BH de control", "Solicitar BH de control"],
    ["pedir hemocultivos al laboratorio", "Solicitar hemocultivos"],
    ["Conseguir furosemida en farmacia", "Buscar furosemida en farmacia"],
    ["Conseguir furosemida en farmacia", "Obtener furosemida en la farmacia"],
    ["Conseguir furosemida en farmacia", "Ir a farmacia por furosemida"],
    ["Recoger resultado de EGO en laboratorio", "Retirar resultado de EGO del laboratorio"],
    ["Llevar muestra a micro", "Llevar muestra a microbiología"],
    ["quiere USG renal para descartar obstrucción", "Solicitar USG renal"],
    ["Avisar al R1 si glucosa mayor de 250", "Comunicar al R1 si glucosa mayor de 250"],
  ];
  for (const [clause, text] of cases) assert.equal(actionProblem(clause, { kind: "encargo", text }), null, `${clause} → ${text}`);
  // Las piezas que no son encargos no se miran.
  assert.equal(actionProblem("Conseguir furosemida en farmacia", { kind: "indicacion", text: "Furosemida" }), null);
});

test("2 · acción: el evaluador mide la acción (antes contaba «Solicitar furosemida» como pieza adicional respaldada)", async () => {
  const s = sc("indicaciones");
  const pilot = await runScenario(s, DEFAULT_MODEL, new Replay(fixture("piloto-indicaciones").responses));
  const score = scoreRun(s, pilot);
  assert.deepEqual(score.actionErrors, [{ text: "conseguir: «Solicitar furosemida» (otra acción) (sin «farmacia»)", flagged: true }]);
  assert.deepEqual(score.extraSupported, []);
  const item = pilot.items.find((i) => i.action === "Solicitar furosemida")!;
  assert.deepEqual(item.blocked, ["contradiction"]);
  assert.equal(item.mark, "review");
});

test("2 · acción: flujo completo — no se guarda «Solicitar furosemida»; «Usar la frase de la nota» guarda la acción con traza", async () => {
  const f = await draftFrom(
    ["GHI 3"],
    "cama 3 GHI: furosemida 40 mg IV c/12h, dieta hiposódica, O2 por puntas a 2 L. Conseguir furosemida en farmacia",
    fixture("piloto-indicaciones").responses[0],
  );
  const order = (await f.items()).find((i) => i.kind === "encargo")!;
  assert.equal(order.doubt, null);
  assert.deepEqual(blockers(order), ["contradiction"]);
  // Marcar y guardar sin resolver: no pasa a pendientes.
  await f.saveAll();
  assert.equal(f.rows("SELECT id FROM tasks").length, 0);
  assert.equal((await f.c.deps.repo.getItem(order.id))!.mark, "review");
  // Botones: la frase de la nota o mantener; «Ya está claro» no aparece.
  const kb = itemEditKeyboard((await f.c.deps.repo.getItem(order.id))!).flat().map((b) => b.text);
  assert.ok(kb.includes("📄 Usar la frase de la nota") && kb.includes("Mantener el texto propuesto"));
  assert.ok(!kb.includes("✓ Ya está claro"));
  await f.press(`i:r:${order.id}:tn`);
  await f.saveAll();
  assert.deepEqual(f.rows<{ action: string }>("SELECT action FROM tasks").map((r) => r.action), ["Conseguir furosemida en farmacia"]);
  const ev = f.rows<{ old_value: string; new_value: string }>("SELECT old_value, new_value FROM task_events WHERE field = 'contradiccion'");
  assert.equal(ev.length, 1);
  assert.deepEqual(JSON.parse(ev[0]!.new_value), { elegido: "Conseguir furosemida en farmacia", como: "el usuario usó la frase de la nota" });
  const old = JSON.parse(ev[0]!.old_value);
  assert.equal(old.campo, "texto");
  assert.equal(old.propuesta, "Solicitar furosemida");
  assert.equal(old.nota, "Conseguir furosemida en farmacia");
  // Confirmar de nuevo no repite la traza.
  await f.press(`i:c:${order.id}`);
  assert.equal(f.rows("SELECT id FROM task_events WHERE field = 'contradiccion'").length, 1);
});

test("2 · acción: «Mantener el texto propuesto» también es una elección explícita, y queda trazada", async () => {
  const f = await draftFrom(
    ["GHI 3"],
    "cama 3 GHI: furosemida 40 mg IV c/12h, dieta hiposódica, O2 por puntas a 2 L. Conseguir furosemida en farmacia",
    fixture("piloto-indicaciones").responses[0],
  );
  const order = (await f.items()).find((i) => i.kind === "encargo")!;
  await f.press(`i:r:${order.id}:tk`);
  await f.saveAll();
  assert.deepEqual(f.rows<{ action: string }>("SELECT action FROM tasks").map((r) => r.action), ["Solicitar furosemida"]);
  const ev = f.rows<{ new_value: string }>("SELECT new_value FROM task_events WHERE field = 'contradiccion'");
  assert.deepEqual(JSON.parse(ev[0]!.new_value), { elegido: "Solicitar furosemida", como: "el usuario mantuvo la propuesta" });
});

// ───────────── 3. Contradicciones explícitas ─────────────

const NEUMONIA = "cama 1 ABC: neumonía descartada, Rx sin infiltrados";
const confirmed = { pieces: [piece(1, { kind: "impresion", text: "Neumonía", certainty: "confirmada", quote: "neumonía descartada" })], no_action: [] };

test("3 · contradicción: «Ya está claro», seleccionar y guardar NO registra la neumonía descartada como confirmada", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA, confirmed);
  const [item] = await f.items();
  assert.equal(item!.certainty, "confirmada", "la certeza propuesta se conserva, no se sustituye");
  assert.equal(item!.doubt, null, "no es una duda genérica");
  assert.deepEqual(blockers(item!), ["contradiction"]);
  assert.match(item!.alerts[0]!, /^⛔ Contradicción \(certeza\): La nota dice «neumonía descartada» \(descartada\) y la IA la propuso como «confirmada»\. Según la nota: «descartada»\.$/);
  const kb = itemEditKeyboard(item!).flat().map((b) => b.text);
  assert.ok(!kb.includes("✓ Ya está claro"));
  const certaintyRow = itemEditKeyboard(item!).find((row) => row.some((b) => b.callback_data === `i:u:${item!.id}:d`))!;
  assert.ok(!certaintyRow.some((b) => b.text.startsWith("•")), "ninguna certeza preseleccionada");
  // El recorrido de la auditoría: botón genérico, seleccionar, guardar.
  await f.press(`i:q:${item!.id}`);
  assert.match(f.c.tg.answers.at(-1) ?? "", /Falta resolver la contradicción/);
  await f.press(`d:t:${item!.id}`);
  assert.match(f.c.tg.answers.at(-1) ?? "", /resolver la contradicción con la nota/);
  await f.press(`d:s:${f.batchId}`);
  await f.press(`i:c:${item!.id}`);
  assert.equal(f.rows("SELECT id FROM entries").length, 0, "nada guardado");
  assert.equal((await f.c.deps.repo.getItem(item!.id))!.decision, "pending");
});

test("3 · contradicción: elegir la certeza la resuelve y la decisión queda en el historial del ingreso", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA, confirmed);
  const [item] = await f.items();
  await f.press(`i:u:${item!.id}:d`);
  const fresh = (await f.c.deps.repo.getItem(item!.id))!;
  assert.deepEqual(blockers(fresh), []);
  assert.equal(fresh.mark, "in");
  assert.match(fresh.alerts[0]!, /^✔ Resuelto \(certeza\): .* · Propuesta de la IA: «confirmada» · Elegido: «descartada» \(certeza elegida por el usuario\)\.$/);
  await f.press(`d:s:${f.batchId}`);
  assert.deepEqual(f.rows<{ text: string; certainty: string }>("SELECT text, certainty FROM entries"), [{ text: "Neumonía", certainty: "descartada" }]);
  const ev = f.rows<{ field: string; old_value: string; new_value: string }>("SELECT field, old_value, new_value FROM record_events WHERE field = 'contradiccion'");
  assert.equal(ev.length, 1);
  const old = JSON.parse(ev[0]!.old_value);
  assert.deepEqual([old.campo, old.propuesta, old.nota], ["certeza", "confirmada", "descartada"]);
  assert.match(old.motivo, /neumonía descartada/);
  assert.deepEqual(JSON.parse(ev[0]!.new_value), { elegido: "descartada", como: "certeza elegida por el usuario" });
  // El historial del ingreso lo muestra.
  const ep = f.rows<{ id: number }>("SELECT id FROM episodes")[0]!.id;
  await f.press(`p:g:${ep}:`);
  const shown = f.c.tg.edits.at(-1)?.text ?? f.c.tg.sent.at(-1)!.text;
  assert.match(shown, /⛔ .* contradicción con la nota resuelta \(certeza\): la IA propuso «confirmada», la nota dice «descartada»; elegido «descartada» \(certeza elegida por el usuario\)/);
});

test("3 · contradicción: mantener la certeza propuesta exige tocarla, y también queda trazado", async () => {
  const f = await draftFrom(["ABC 1"], NEUMONIA, confirmed);
  const [item] = await f.items();
  await f.press(`i:u:${item!.id}:c`);
  await f.press(`d:s:${f.batchId}`);
  assert.deepEqual(f.rows<{ certainty: string }>("SELECT certainty FROM entries"), [{ certainty: "confirmada" }]);
  const ev = f.rows<{ new_value: string }>("SELECT new_value FROM record_events WHERE field = 'contradiccion'");
  assert.deepEqual(JSON.parse(ev[0]!.new_value), { elegido: "confirmada", como: "certeza elegida por el usuario" });
});

test("3 · ambigüedad ordinaria: sigue siendo una duda que se aclara con «Ya está claro»", async () => {
  // «no se confirmó» no dice si sigue en sospecha o se descartó: ambigua, no contradicción.
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: no se confirmó TEP", {
    pieces: [piece(1, { kind: "impresion", text: "TEP", certainty: "sospecha", quote: "no se confirmó TEP" })],
    no_action: [],
  });
  const [item] = await f.items();
  assert.match(item!.doubt ?? "", /^Ambigua: /);
  assert.ok(!item!.alerts.some((a) => a.startsWith("⛔")));
  assert.deepEqual(blockers(item!), ["doubt"]);
  await f.press(`i:q:${item!.id}`);
  assert.deepEqual(blockers((await f.c.deps.repo.getItem(item!.id))!), []);
  await f.saveAll();
  assert.deepEqual(f.rows<{ certainty: string }>("SELECT certainty FROM entries"), [{ certainty: "sospecha" }]);
  assert.equal(f.rows("SELECT id FROM record_events WHERE field = 'contradiccion'").length, 0);
});

test("3 · contradicción de texto: corregir el texto la resuelve (con traza); otras contradicciones son por campo", async () => {
  const f = await draftFrom(["ABC 1"], "cama 1 ABC: no pedir Rx de tórax", {
    pieces: [piece(1, { text: "Solicitar Rx de tórax", quote: "no pedir Rx de tórax" })],
    no_action: [],
  });
  const [item] = await f.items();
  assert.deepEqual(blockers(item!), ["contradiction"]);
  assert.match(item!.alerts.join("\n"), /⛔ Contradicción \(texto\): La nota dice «no pedir Rx» y la pieza dice «Solicitar Rx de tórax» sin la negación\./);
  // ✏️ Texto: respuesta al pedido de edición.
  await f.press(`i:f:${item!.id}:a`);
  const prompt = f.c.tg.sent.at(-1)!;
  const reply = textUpdate("Avisar al R1 que no se pidió Rx de tórax", f.c.clock.now);
  await handleUpdate({ ...reply, message: { ...reply.message, reply_to_message: { message_id: prompt.id, date: 0, chat: reply.message.chat } } }, f.c.deps);
  const fresh = (await f.c.deps.repo.getItem(item!.id))!;
  assert.deepEqual(blockers(fresh), []);
  await f.saveAll();
  assert.deepEqual(f.rows<{ action: string }>("SELECT action FROM tasks").map((r) => r.action), ["Avisar al R1 que no se pidió Rx de tórax"]);
  const ev = f.rows<{ new_value: string }>("SELECT new_value FROM task_events WHERE field = 'contradiccion'");
  assert.deepEqual(JSON.parse(ev[0]!.new_value), { elegido: "Avisar al R1 que no se pidió Rx de tórax", como: "el usuario corrigió el texto" });
});
