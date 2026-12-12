/**
 * v0.5.1 · /procesar por piezas y borrador de solicitud (docs/v0.5-expediente.md §5 y §7b).
 * Solo datos ficticios.
 *
 * Flujo completo: anotar → procesar → confirmar piezas → verlas en la ficha →
 * pedir el borrador de solicitud → revisar de dónde salió cada frase.
 * La IA se simula con la respuesta que debería dar para cada nota; lo que se prueba es
 * qué hace Ronda MD con ella (validar, guardar, relacionar, mostrar y redactar).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleUpdate } from "../src/bot";
import { parseComposeRequest, studyOf, taskMatches } from "../src/compose";
import { runBatch } from "../src/process";
import { validateDraft } from "../src/ai/validate";
import type { Keyboard } from "../src/telegram";
import { FakeAi, callback, makeDeps, textUpdate } from "./helpers";

type Ctx = ReturnType<typeof makeDeps> & { screens: { id: number; text: string; keyboard?: Keyboard }[]; ai: FakeAi };

/** 10/12/2026 en Tegucigalpa (UTC-6). */
const at = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00-06:00`);

function make(): Ctx {
  const ai = new FakeAi({});
  const base = makeDeps(ai, at("06:50"));
  const screens: Ctx["screens"] = [];
  const tg = base.tg;
  const send = tg.sendMessage.bind(tg);
  const edit = tg.editMessage.bind(tg);
  tg.sendMessage = async (chatId, text, opts) => {
    const id = await send(chatId, text, opts);
    screens.push({ id, text, keyboard: opts?.keyboard });
    return id;
  };
  tg.editMessage = async (chatId, messageId, text, keyboard) => {
    await edit(chatId, messageId, text, keyboard);
    screens.push({ id: messageId, text, keyboard });
  };
  return { ...base, screens, ai };
}

const lastScreen = (c: Ctx) => c.screens.at(-1)!;
const buttons = (c: Ctx) => (lastScreen(c).keyboard ?? []).flat();
function cbOf(c: Ctx, label: string | RegExp) {
  const b = buttons(c).find((x) => (typeof label === "string" ? x.text === label : label.test(x.text)));
  assert.ok(b, `no hay botón ${label} en:\n${lastScreen(c).text}\n${buttons(c).map((x) => x.text).join(" | ")}`);
  return b.callback_data;
}
const tap = (c: Ctx, data: string, messageId = lastScreen(c).id) => handleUpdate(callback(data, messageId), c.deps);
const send = (c: Ctx, text: string) => handleUpdate(textUpdate(text, c.clock.now), c.deps);
const rows = <T>(c: Ctx, sql: string, ...args: unknown[]) => (c.raw.prepare(sql).all(...(args as never[])) as T[]).map((r) => ({ ...r }));
const count = (c: Ctx, table: string) => (c.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

function reply(c: Ctx, text: string, toMessageId: number) {
  const u = textUpdate(text, c.clock.now);
  return handleUpdate({ ...u, message: { ...u.message, reply_to_message: { message_id: toMessageId, date: 0, chat: u.message.chat } } }, c.deps);
}

/** Pieza tal como la devuelve el modelo (todos los campos presentes). */
function piece(n: number, x: Record<string, unknown>) {
  return {
    n,
    patient: null,
    kind: "encargo",
    text: "",
    quote: null,
    certainty: null,
    subject: null,
    related_to: [],
    source: "pase",
    category: null,
    status: null,
    due_time: null,
    due_kind: null,
    due_text: null,
    depends_on: null,
    source_notes: [1],
    doubt: null,
    ...x,
  };
}

/** Procesa lo que haya en la bandeja con la respuesta simulada de la IA y devuelve el borrador. */
async function processWith(c: Ctx, pieces: unknown[], noAction: unknown[] = []) {
  c.ai.response = { pieces, no_action: noAction };
  await send(c, "/procesar");
  await runBatch(c.queue.at(-1)!, c.deps);
  return lastScreen(c);
}

const CASE =
  "Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético";

/** Lo que /procesar debería proponer para la nota del caso. */
const CASE_PIECES = [
  piece(1, { patient: "1", kind: "clinico", text: "Congestión referida por el Dr, en mejoría", quote: "estaba muy congestionado, pero ahora menos", related_to: [2] }),
  piece(2, { patient: "1", kind: "impresion", text: "insuficiencia mitral", certainty: "sospecha", quote: "Sospecha insuficiencia mitral", related_to: [3, 4] }),
  piece(3, {
    patient: "1",
    kind: "motivo",
    text: "aclarar el cuadro",
    subject: "ecocardiograma",
    quote: "quiere un ecocardiograma para aclarar el cuadro",
    related_to: [4, 2],
  }),
  piece(4, { patient: "1", kind: "encargo", text: "Solicitar ecocardiograma", category: "imagen", status: "pendiente", quote: "quiere un ecocardiograma", related_to: [3] }),
  piece(5, { patient: "1", kind: "encargo", text: "Pedir péptido natriurético", category: "laboratorio", status: "pendiente", quote: "indica pedir péptido natriurético" }),
];

async function admitCase(c: Ctx) {
  await send(c, "/nuevo ABC 1");
  await tap(c, cbOf(c, "Edad"));
  await reply(c, "67 años", c.tg.sent.at(-1)!.id);
  await tap(c, cbOf(c, "Servicio"));
  await reply(c, "Medicina interna", c.tg.sent.at(-1)!.id);
  return (c.raw.prepare(`SELECT id FROM episodes`).get() as { id: number }).id;
}

// ───────────── Flujo completo con el caso de cama 1 ─────────────

test("P1 · cama 1: anotar → procesar → 5 piezas relacionadas → confirmar → ficha → redactar → procedencia", async () => {
  const c = make();
  const ep = await admitCase(c);

  // 1. Anotar durante el pase: captura rápida, se guarda el texto tal cual.
  c.clock.now = at("07:10");
  await send(c, CASE);
  assert.equal(count(c, "notes"), 1);
  assert.equal((c.raw.prepare(`SELECT text FROM notes`).get() as { text: string }).text, CASE);

  // 2. /procesar propone las cinco piezas para revisión, cada una con su frase original.
  c.clock.now = at("07:40");
  const draft = await processWith(c, CASE_PIECES);
  assert.equal(
    draft.text,
    [
      "📋 Entendí 5 pieza(s) de tus notas: 3 para el registro del paciente y 2 encargo(s) para vos.",
      "Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?",
      "",
      "1 → ABC · cama 1",
      " 1. 🩺 Congestión referida por el Dr, en mejoría ↔ 2",
      "      «estaba muy congestionado, pero ahora menos»",
      " 2. 💭 Sospecha (Dr): insuficiencia mitral ↔ 3, 4",
      "      «Sospecha insuficiencia mitral»",
      " 3. 🎯 Motivo (ecocardiograma): aclarar el cuadro ↔ 2, 4",
      "      «quiere un ecocardiograma para aclarar el cuadro»",
      " 4. Solicitar ecocardiograma ↔ 3",
      "      «quiere un ecocardiograma»",
      " 5. Pedir péptido natriurético",
      "      «indica pedir péptido natriurético»",
      "",
      "Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir.",
    ].join("\n"),
  );
  // Todavía no se guardó nada: son propuestas.
  assert.equal(count(c, "entries"), 0);
  assert.equal(count(c, "tasks"), 0);

  // 3. Confirmar.
  await tap(c, cbOf(c, "➕ Guardar 5"), draft.id);
  assert.match(lastScreen(c).text, /^➕ Guardé 3 pieza\(s\) en el registro y 2 tarea\(s\) en tus pendientes:/);

  const entries = rows<{ kind: string; certainty: string | null; source: string; text: string; quote: string; subject: string | null; observed_at: string; episode_id: number }>(
    c,
    `SELECT kind, certainty, source, text, quote, subject, observed_at, episode_id FROM entries ORDER BY id`,
  );
  const noteTime = at("07:10").toISOString();
  assert.deepEqual(entries, [
    { kind: "clinico", certainty: null, source: "pase", text: "Congestión referida por el Dr, en mejoría", quote: "estaba muy congestionado, pero ahora menos", subject: null, observed_at: noteTime, episode_id: ep },
    { kind: "impresion", certainty: "sospecha", source: "pase", text: "insuficiencia mitral", quote: "Sospecha insuficiencia mitral", subject: null, observed_at: noteTime, episode_id: ep },
    { kind: "motivo", certainty: null, source: "pase", text: "aclarar el cuadro", quote: "quiere un ecocardiograma para aclarar el cuadro", subject: "ecocardiograma", observed_at: noteTime, episode_id: ep },
  ]);
  // Cada pieza apunta a la nota original.
  assert.equal(count(c, "entry_notes"), 3);
  // «Indicado» no pasa a «solicitado» ni a «realizado»: los encargos quedan pendientes, en el ingreso.
  assert.deepEqual(rows(c, `SELECT action, status, category, episode_id FROM tasks ORDER BY id`), [
    { action: "Solicitar ecocardiograma", status: "pendiente", category: "imagen", episode_id: ep },
    { action: "Pedir péptido natriurético", status: "pendiente", category: "laboratorio", episode_id: ep },
  ]);
  assert.equal((c.raw.prepare(`SELECT status FROM notes`).get() as { status: string }).status, "processed");

  // 4. Verlas en la ficha y en el registro.
  await send(c, "/paciente 1");
  const ficha = lastScreen(c).text;
  assert.match(ficha, /💭 Impresiones del Dr \(no son diagnósticos confirmados salvo que diga «Confirmada»\):\n • Sospecha: insuficiencia mitral \(10\/12\)/);
  assert.match(ficha, /📚 Registro: 1 clínico · 1 impresión · 1 motivo · 0 indicación · 0 resultado\n📋 2 pendiente\(s\) abierto\(s\) · 0 hecho\(s\)/);
  // Los diagnósticos de la ficha no se tocan: la sospecha no se volvió diagnóstico.
  assert.match(ficha, /Diagnósticos:\n—/);
  await tap(c, cbOf(c, "📚 Registro"));
  const record = lastScreen(c).text;
  assert.match(record, /🩺 10\/12 07:10 \(pase\) Congestión referida por el Dr, en mejoría\n   «estaba muy congestionado, pero ahora menos»/);
  assert.match(record, /💭 10\/12 07:10 \(pase\) Sospecha \(Dr\): insuficiencia mitral\n   «Sospecha insuficiencia mitral»/);
  assert.match(record, /🎯 10\/12 07:10 \(pase\) Motivo \(ecocardiograma\): aclarar el cuadro/);
  assert.match(record, /📋 10\/12 07:40 Solicitar ecocardiograma \(pendiente\)/);

  // 5. Pedir el borrador con la frase natural: no se guarda como nota. Llegan dos mensajes:
  //    la solicitud redactada y, aparte, las fuentes y lo que falta.
  const notesBefore = count(c, "notes");
  await send(c, "redactame la solicitud de ecocardiograma");
  assert.equal(count(c, "notes"), notesBefore);
  const [draftMsg, sourcesMsg] = c.screens.slice(-2);
  assert.equal(
    draftMsg!.text,
    [
      "✍️ Borrador redactado · Solicitud de ecocardiograma",
      "Para revisar y corregir. [n] = de dónde salió (mensaje siguiente) · [falta: …] = dato que no está en Ronda MD.",
      "",
      "SOLICITUD DE ECOCARDIOGRAMA",
      "Servicio: Medicina interna · Sala: [falta: sala] · Cama: 1",
      "Paciente: ABC · Sexo: [falta: sexo] · Edad: 67 años · Peso: [falta: peso]",
      "Diagnósticos: [falta: diagnósticos]",
      "",
      "Resumen clínico: Paciente de 67 años, hospitalizado/a en el servicio de Medicina interna, con congestión referida por el Dr, en mejoría [1]. Durante el pase de visita se plantea la posibilidad de insuficiencia mitral [2], por lo que se solicita ecocardiograma para aclarar el cuadro [3].",
      "",
      "Impresión diagnóstica: Sospecha de insuficiencia mitral (según el Dr.) [2]",
      "Motivo de la solicitud: aclarar el cuadro (según el Dr.) [3].",
      "Estudio solicitado: Ecocardiograma.",
      "",
      "Médico que solicita: [falta: nombre, firma y sello]",
    ].join("\n"),
  );
  // Nada inventado: cada oración del resumen cita su fuente. «por lo que» solo porque el Dr ligó la sospecha al eco (↔).
  const summary = draftMsg!.text.split("\n").find((l) => l.startsWith("Resumen clínico: "))!;
  const sentences = summary.replace("Resumen clínico: ", "").split(/(?<=\.) (?=[A-ZÁÉÍÓÚÑ])/u);
  assert.equal(sentences.length, 2);
  for (const x of sentences) assert.match(x, / \[\d\]\.$/, `sin fuente: ${x}`);
  // La sospecha no se presenta como diagnóstico: no está en «Diagnósticos» y conserva «sospecha».
  assert.doesNotMatch(draftMsg!.text, /Diagnósticos: .*mitral/);
  assert.equal(
    sourcesMsg!.text,
    [
      "📎 Fuentes · Solicitud de ecocardiograma · ABC · cama 1 · ingreso del 10/12",
      "No está firmada ni enviada, y el encargo no cambió de estado.",
      "Redacción: armada sin IA con el texto de cada pieza.",
      "",
      "Datos de la ficha usados: edad 67 años, servicio Medicina interna, cama 1.",
      "Encargo: Solicitar ecocardiograma · pendiente (no consta como solicitado)",
      "",
      "De dónde salió cada frase:",
      "[1] 🩺 Dato clínico · pase · 10/12 07:10 · vinculada al estudio",
      "    Registrado: «Congestión referida por el Dr, en mejoría»",
      "    Frase: «estaba muy congestionado, pero ahora menos»",
      `    Nota: «${CASE}»`,
      "[2] 💭 Impresión del Dr · sospecha · pase · 10/12 07:10 · vinculada al estudio",
      "    Registrado: «Sospecha (Dr): insuficiencia mitral»",
      "    Frase: «Sospecha insuficiencia mitral»",
      `    Nota: «${CASE}»`,
      "[3] 🎯 Motivo · pase · 10/12 07:10 · vinculada al estudio",
      "    Registrado: «Motivo (ecocardiograma): aclarar el cuadro»",
      "    Frase: «quiere un ecocardiograma para aclarar el cuadro»",
      `    Nota: «${CASE}»`,
      "",
      "⚠️ Falta completar:",
      " • Ficha: sexo, peso, sala.",
      " • Diagnósticos de la ficha.",
      " • Lo que no se anotó en Ronda MD (signos vitales, examen físico, otros hallazgos): completalo del expediente si el formato lo pide.",
      " • Nombre, firma y sello del médico, y la entrega: pasos tuyos.",
    ].join("\n"),
  );
  // 📋 Sin referencias: el mismo texto para copiar; los [falta: …] siguen ahí.
  const clean = draftMsg!.keyboard!.flat().find((b) => b.text === "📋 Sin referencias (para copiar)")!;
  await tap(c, clean.callback_data, draftMsg!.id);
  assert.match(lastScreen(c).text, /^📋 Borrador sin referencias · Solicitud de ecocardiograma\n\nSOLICITUD DE ECOCARDIOGRAMA/);
  assert.match(lastScreen(c).text, /con congestión referida por el Dr, en mejoría\. Durante el pase de visita se plantea la posibilidad de insuficiencia mitral, por lo que se solicita ecocardiograma para aclarar el cuadro\./);
  assert.doesNotMatch(lastScreen(c).text, /\[\d\]/);
  assert.match(lastScreen(c).text, /\[falta: sexo\]/);
  const req = `${draftMsg!.text}\n---\n${sourcesMsg!.text}`;
  const lastTwo = () => c.screens.slice(-2).map((x) => x.text).join("\n---\n");

  // Redactar no cambia nada: la sospecha sigue siendo sospecha y el encargo sigue pendiente.
  assert.equal((c.raw.prepare(`SELECT certainty FROM entries WHERE kind = 'impresion'`).get() as { certainty: string }).certainty, "sospecha");
  assert.equal((c.raw.prepare(`SELECT status FROM tasks WHERE action LIKE '%ecocardiograma%'`).get() as { status: string }).status, "pendiente");

  // 6. Lo mismo desde el encargo: ✍️ Redactar solicitud.
  const taskId = (c.raw.prepare(`SELECT id FROM tasks WHERE action LIKE '%ecocardiograma%'`).get() as { id: number }).id;
  await tap(c, `t:v:${taskId}::t1`);
  await tap(c, cbOf(c, "✍️ Redactar solicitud"));
  assert.equal(lastTwo(), req);
  // Y con el comando.
  await send(c, "/redactar 1 ecocardiograma");
  assert.equal(lastTwo(), req);
});

// ───────────── Otras notas ─────────────

test("P2 · una nota que es solo contexto se guarda en el registro sin crear tareas", async () => {
  const c = make();
  await admitCase(c);
  c.clock.now = at("07:15");
  await send(c, "cama 1: hoy tolera la vía oral y la diuresis es adecuada, según el Dr");
  const draft = await processWith(c, [
    piece(1, { patient: "1", kind: "clinico", text: "Tolera vía oral; diuresis adecuada", quote: "hoy tolera la vía oral y la diuresis es adecuada" }),
  ]);
  assert.match(draft.text, /^📋 Entendí 1 pieza\(s\) de tus notas: 1 para el registro del paciente y 0 encargo\(s\) para vos\./);
  await tap(c, cbOf(c, "➕ Guardar 1"), draft.id);
  assert.equal(count(c, "entries"), 1);
  assert.equal(count(c, "tasks"), 0);
  assert.match(lastScreen(c).text, /^➕ Guardé 1 pieza\(s\) en el registro y 0 tarea\(s\) en tus pendientes:/);
  assert.equal((c.raw.prepare(`SELECT status FROM notes WHERE text LIKE 'cama 1:%'`).get() as { status: string }).status, "processed");
});

test("P3 · una nota que mezcla contexto y encargos: cada cosa a su lugar", async () => {
  const c = make();
  await admitCase(c);
  await send(c, "/nuevo DEF 2");
  c.clock.now = at("07:20");
  await send(c, "Cama 2 DEF afebril 48 h. Llevar hemocultivos a micro y pedir BH de control");
  const draft = await processWith(c, [
    piece(1, { patient: "DEF", kind: "clinico", text: "Afebril 48 h", quote: "afebril 48 h" }),
    piece(2, { patient: "DEF", kind: "encargo", text: "Llevar hemocultivos a micro", category: "laboratorio", status: "pendiente" }),
    piece(3, { patient: "DEF", kind: "encargo", text: "Pedir BH de control", category: "laboratorio", status: "pendiente" }),
  ]);
  assert.match(draft.text, /DEF → DEF · cama 2\n 1\. 🩺 Afebril 48 h\n +«afebril 48 h»\n 2\. Llevar hemocultivos a micro\n 3\. Pedir BH de control/);
  await tap(c, cbOf(c, "➕ Guardar 3"), draft.id);
  const def = (c.raw.prepare(`SELECT e.id FROM episodes e JOIN patients p ON p.id = e.patient_id WHERE p.alias = 'DEF'`).get() as { id: number }).id;
  assert.deepEqual(rows(c, `SELECT kind, text FROM entries WHERE episode_id = ?`, def), [{ kind: "clinico", text: "Afebril 48 h" }]);
  assert.deepEqual(
    rows<{ action: string }>(c, `SELECT action FROM tasks WHERE episode_id = ? ORDER BY id`, def).map((t) => t.action),
    ["Llevar hemocultivos a micro", "Pedir BH de control"],
  );
  // Nada se fue a ABC.
  assert.equal(count(c, "entries WHERE episode_id <> " + def), 0);
});

test("P4 · «El Dr. sospecha neumonía. Lo de ayer, repetir»: nada sin ingreso identificado ni con duda se guarda, toque lo que toque", async () => {
  const c = make();
  await admitCase(c);
  c.clock.now = at("07:30");
  await send(c, "El Dr. sospecha neumonía. Lo de ayer, repetir");
  const draft = await processWith(c, [
    piece(1, { kind: "impresion", text: "neumonía", certainty: "sospecha", quote: "El Dr. sospecha neumonía" }),
    piece(2, { kind: "encargo", text: "Repetir lo de ayer", category: "logistica", status: "pendiente", doubt: "¿Qué hay que repetir? «lo de ayer» no dice qué estudio." }),
  ]);
  assert.match(
    draft.text,
    /\n❓ Sin paciente \(elegilo antes de guardar\)\n ⚠️ 1\. 💭 Sospecha \(Dr\): neumonía\n +«El Dr\. sospecha neumonía»\n +⚠️ ¿De qué paciente es\? La nota no dice de qué paciente es\. Elegilo \(🛏 Paciente\) antes de guardarla: no la asigno por mi cuenta\.\n ⚠️ 2\. Repetir lo de ayer\n +❓ ¿Qué hay que repetir\? «lo de ayer» no dice qué estudio\.\n +⚠️ ¿De qué paciente es\? La nota no dice de qué paciente es\. Elegilo \(🛏 Paciente\) o, si no es de un paciente, «📋 Tarea general»\.\n/,
  );
  const ids = rows<{ id: number }>(c, `SELECT id FROM draft_items ORDER BY n`).map((r) => r.id);
  const batchId = (c.raw.prepare(`SELECT id FROM batches`).get() as { id: number }).id;
  const nothingSaved = (step: string) => {
    assert.equal(count(c, "entries"), 0, `${step}: se guardó una pieza`);
    assert.equal(count(c, "tasks"), 0, `${step}: se guardó un encargo`);
    assert.equal(count(c, "draft_items WHERE decision <> 'pending'"), 0, `${step}: algo quedó decidido`);
  };

  // Todos los caminos para guardar, sin resolver nada:
  for (const id of ids) {
    await tap(c, `d:t:${id}`, draft.id); // tocar ⚠️ (una y otra vez)
    assert.match(lastScreen(c).text, /^⚠️ Para poder guardarla falta: elegir el paciente/);
    await tap(c, `d:t:${id}`, draft.id);
  }
  assert.match(lastScreen(c).text, /aclarar la duda/); // la 2 además tiene duda
  await tap(c, `d:s:${batchId}`, draft.id); // ➕ Guardar
  nothingSaved("Guardar");
  await tap(c, `b:a:${batchId}`, draft.id); // ✓ Confirmar todo (borradores viejos)
  nothingSaved("Confirmar todo");
  for (const id of ids) await tap(c, `i:c:${id}`, draft.id); // ✓ Confirmar de a una (borradores viejos)
  nothingSaved("Confirmar de a una");
  await tap(c, `i:K:${ids[0]}:0`, draft.id); // «sin paciente» para una pieza del registro: no existe
  nothingSaved("Sin paciente en una pieza");
  assert.deepEqual(rows(c, `SELECT mark FROM draft_items ORDER BY n`), [{ mark: "review" }, { mark: "review" }]);

  // 1: elijo el paciente → se libera y se guarda.
  await tap(c, `i:e:${ids[0]}`, draft.id);
  await tap(c, cbOf(c, "🛏 Paciente"), draft.id);
  assert.deepEqual(buttons(c).map((b) => b.text), ["ABC · cama 1", "⬅ Volver"]);
  await tap(c, cbOf(c, "ABC · cama 1"), draft.id);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  assert.match(lastScreen(c).text, /\(elegido\) → ABC · cama 1\n 1\. 💭 Sospecha \(Dr\): neumonía/);

  // 2: elijo el paciente, pero la duda sigue: todavía no se puede guardar.
  await tap(c, `i:e:${ids[1]}`, draft.id);
  await tap(c, cbOf(c, "🛏 Paciente"), draft.id);
  await tap(c, cbOf(c, "ABC · cama 1"), draft.id);
  assert.match(lastScreen(c).text, /^⚠️ Para poder guardarla falta: aclarar la duda/);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  await tap(c, `d:t:${ids[1]}`, draft.id);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  await tap(c, cbOf(c, "➕ Guardar 1"), draft.id);
  assert.deepEqual(rows(c, `SELECT kind, certainty, text FROM entries`), [{ kind: "impresion", certainty: "sospecha", text: "neumonía" }]);
  assert.equal(count(c, "tasks"), 0);

  // Aclaro qué hay que repetir reescribiendo la acción: recién ahí se guarda.
  await tap(c, `i:e:${ids[1]}`, draft.id);
  await tap(c, cbOf(c, "✏️ Texto"), draft.id);
  await reply(c, "Repetir Rx de tórax", c.tg.sent.at(-1)!.id);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  await tap(c, cbOf(c, "➕ Guardar 1"), draft.id);
  assert.deepEqual(rows(c, `SELECT action, status, episode_id IS NOT NULL AS linked FROM tasks`), [{ action: "Repetir Rx de tórax", status: "pendiente", linked: 1 }]);
});

test("P5 · la certeza nunca sube sola y lo indicado no pasa solo a hecho", () => {
  const notes = [{ n: 1, time: "07:10", text: "Cama 1 sospecha insuficiencia mitral, pedir eco" }];
  const v = validateDraft(
    {
      pieces: [
        piece(1, { patient: "1", kind: "impresion", text: "insuficiencia mitral", certainty: "confirmada", quote: "sospecha insuficiencia mitral" }),
        piece(2, { patient: "1", kind: "encargo", text: "Pedir eco", category: "imagen", status: "hecha" }),
      ],
      no_action: [],
    },
    notes,
  );
  // v0.5.3: la certeza propuesta no se reemplaza por otra; queda bloqueada con la frase de la nota.
  assert.equal(v.draft.pieces[0]!.certainty, "confirmada");
  assert.match(v.draft.pieces[0]!.doubt ?? "", /No coincide con la nota: .*sospecha insuficiencia mitral.*\(sospecha\).*«confirmada»/);
  assert.equal(v.draft.pieces[1]!.status, "pendiente");
  // Una cita que no está en la nota se señala.
  const w = validateDraft({ pieces: [piece(1, { patient: "1", kind: "clinico", text: "x", quote: "dijo algo distinto" })], no_action: [] }, notes);
  assert.ok(w.issues.some((i) => /no está tal cual en la nota/.test(i.text)));
});

test("P6 · cambiar el tipo de una pieza a mano: al pasar a impresión empieza como sospecha", async () => {
  const c = make();
  await admitCase(c);
  await send(c, "cama 1 posible derrame pleural");
  const draft = await processWith(c, [piece(1, { patient: "1", kind: "clinico", text: "Derrame pleural", quote: "posible derrame pleural" })]);
  // «posible» en un dato clínico: aviso para revisar el tipo.
  assert.match(draft.text, /⚠️ .*suena a impresión del Dr \(«posible»\)/);
  await tap(c, cbOf(c, "✏️ Corregir"), draft.id);
  await tap(c, cbOf(c, "✏️ 1"), draft.id);
  await tap(c, cbOf(c, "💭 Impresión"), draft.id);
  assert.match(lastScreen(c).text, /Tipo: Impresión del Dr · Certeza: Sospecha/);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  await tap(c, cbOf(c, "1 ⚠️"), draft.id);
  await tap(c, cbOf(c, "➕ Guardar 1"), draft.id);
  assert.deepEqual(rows(c, `SELECT kind, certainty FROM entries`), [{ kind: "impresion", certainty: "sospecha" }]);
});

test("P7 · redactar sin saber de quién: pregunta en vez de adivinar", async () => {
  const c = make();
  await admitCase(c);
  await send(c, "/nuevo DEF 2");
  await send(c, "ayudame a redactar la solicitud de ecocardiograma");
  assert.match(lastScreen(c).text, /No encontré un encargo «ecocardiograma» en los pacientes activos, así que no sé de quién es\./);
  // Dos encargos del mismo estudio en pacientes distintos: elijo yo.
  c.raw.exec(`INSERT INTO tasks (chat_id, patient, category, action, status, priority, created_at, updated_at, episode_id)
    SELECT 42, p.alias, 'imagen', 'Solicitar ecocardiograma', 'pendiente', 'P3', '2026-12-10T13:00:00Z', '2026-12-10T13:00:00Z', e.id
    FROM episodes e JOIN patients p ON p.id = e.patient_id`);
  await send(c, "ayúdame a redactar la solicitud de ecocardiograma");
  assert.match(lastScreen(c).text, /«ecocardiograma» aparece en 2 encargos\. ¿De cuál redacto la solicitud\?/);
  assert.deepEqual(buttons(c).map((b) => b.text), ["ABC · cama 1 — Solicitar ecocardiograma", "DEF · cama 2 — Solicitar ecocardiograma"]);
  await tap(c, cbOf(c, /^DEF/));
  const [d, src] = c.screens.slice(-2).map((x) => x.text);
  assert.match(src!, /^📎 Fuentes · Solicitud de ecocardiograma · DEF · cama 2/);
  // Sin piezas registradas: lo dice y no inventa un resumen ni un motivo.
  assert.match(d!, /\nResumen clínico: Paciente de \[falta: edad\], hospitalizado\/a en el servicio de \[falta: servicio\]\. Se solicita ecocardiograma\.\n/);
  assert.match(d!, /Impresión diagnóstica: \[falta: no hay impresión del Dr\. registrada\]/);
  assert.match(d!, /Motivo de la solicitud: \[falta: el motivo no está anotado\]/);
  assert.match(src!, /Motivo del ecocardiograma: no está anotado con este estudio\. No lo deduzco\./);
  assert.match(src!, /\(no hay piezas registradas en este ingreso\)/);
});

test("P8 · frases de pedido y nombres de estudio", () => {
  assert.deepEqual(parseComposeRequest("ayúdame a redactar la solicitud de ecocardiograma"), { study: "ecocardiograma", who: null });
  assert.deepEqual(parseComposeRequest("redactame la solicitud de ecocardiograma"), { study: "ecocardiograma", who: null });
  assert.deepEqual(parseComposeRequest("Redactá la solicitud del ecocardiograma de la cama 1."), { study: "ecocardiograma", who: "1" });
  assert.equal(parseComposeRequest("cama 1 eco pendiente"), null);
  assert.equal(parseComposeRequest("el Dr quiere que redacte la solicitud"), null);
  assert.equal(studyOf("Solicitar ecocardiograma"), "ecocardiograma");
  assert.equal(studyOf("Pedir el péptido natriurético"), "péptido natriurético");
  assert.ok(taskMatches({ action: "Solicitar Ecocardiograma" }, "ecocardiograma"));
  assert.ok(!taskMatches({ action: "Pedir BH" }, "ecocardiograma"));
});

test("P9 · chat sin fichas: nada se guarda solo; pide crear o elegir paciente, y «Tarea general» solo si la marco yo", async () => {
  const c = make();
  c.clock.now = at("07:10");
  await send(c, "A Rx de tórax. Preparar la exposición de las 2");
  const draft = await processWith(c, [
    piece(1, { patient: "A", kind: "encargo", text: "Solicitar Rx de tórax", category: "imagen", status: "pendiente" }),
    piece(2, { kind: "encargo", text: "Preparar la exposición de las 2", category: "academico", status: "pendiente" }),
  ]);
  assert.match(draft.text, /⚠️ ¿De qué paciente es\? «A» todavía no tiene ficha: creala con \/nuevo \(siglas y cama\)\. Elegilo \(🛏 Paciente\) o, si no es de un paciente, «📋 Tarea general»\./);
  assert.match(draft.text, /⚠️ ¿De qué paciente es\? La nota no dice de qué paciente es\./);
  const ids = rows<{ id: number }>(c, `SELECT id FROM draft_items ORDER BY n`).map((r) => r.id);
  const batchId = (c.raw.prepare(`SELECT id FROM batches`).get() as { id: number }).id;
  for (const id of ids) await tap(c, `d:t:${id}`, draft.id);
  await tap(c, `d:s:${batchId}`, draft.id);
  await tap(c, `b:a:${batchId}`, draft.id);
  for (const id of ids) await tap(c, `i:c:${id}`, draft.id);
  assert.equal(count(c, "tasks"), 0, "sin ficha ni marca explícita no se guarda nada");

  // La exposición: la marco yo como tarea general.
  await tap(c, `i:e:${ids[1]}`, draft.id);
  await tap(c, cbOf(c, "🛏 Paciente"), draft.id);
  assert.match(lastScreen(c).text, /No hay pacientes activos\. Creá uno con \/nuevo ABC 5\./);
  await tap(c, cbOf(c, "📋 Tarea general (sin paciente)"), draft.id);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  // «A»: creo la ficha y la elijo.
  await send(c, "/nuevo A 5");
  await tap(c, `i:e:${ids[0]}`, draft.id);
  await tap(c, cbOf(c, "🛏 Paciente"), draft.id);
  await tap(c, cbOf(c, "A · cama 5"), draft.id);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  await tap(c, cbOf(c, "➕ Agregar 2 a pendientes"), draft.id);
  assert.deepEqual(rows(c, `SELECT action, episode_id IS NOT NULL AS linked FROM tasks ORDER BY id`), [
    { action: "Solicitar Rx de tórax", linked: 1 },
    { action: "Preparar la exposición de las 2", linked: 0 },
  ]);
});
