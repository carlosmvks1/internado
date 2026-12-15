/**
 * v0.5 · Pacientes, ingresos y camas (docs/v0.5-expediente.md §2). Solo datos ficticios.
 *
 * Escenario principal: ABC en cama 5 → ficha, notas y pendientes → ABC pasa a cama 8 →
 * DEF ingresa en cama 5 → egreso de ABC → nuevo ingreso de ABC. Se verifica que cada dato quede
 * en su paciente e ingreso, que la cama se reasigne y que no haya cruces ni borrados.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleUpdate } from "../src/bot";
import { runBatch } from "../src/process";
import { checkBed, labelKey, parseNewArgs, splitDiagnoses } from "../src/patients";
import type { Keyboard } from "../src/telegram";
import { CHAT, FakeAi, callback, makeDeps, task, textUpdate } from "./helpers";

type Ctx = ReturnType<typeof makeDeps> & { screens: { id: number; text: string; keyboard?: Keyboard }[] };

/** 05/12/2026 07:00 en Tegucigalpa (UTC-6). */
const at = (hhmm: string) => new Date(`2026-12-05T${hhmm}:00-06:00`);

/** Contexto que registra, en orden, cada pantalla mostrada (mensaje nuevo o edición). */
function make(ai: unknown = {}): Ctx {
  const base = makeDeps(new FakeAi(ai), at("07:00"));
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
  return { ...base, screens };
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

function reply(c: Ctx, text: string, toMessageId: number) {
  const u = textUpdate(text, c.clock.now);
  return handleUpdate(
    { ...u, message: { ...u.message, reply_to_message: { message_id: toMessageId, date: 0, chat: u.message.chat } } },
    c.deps,
  );
}

/** Toca un botón que pide un dato y responde al pedido. Devuelve el pedido. */
async function fill(c: Ctx, label: string | RegExp, value: string) {
  await tap(c, cbOf(c, label));
  const prompt = c.tg.sent.at(-1)!;
  assert.match(prompt.text, /^✏️ Respondé a ESTE mensaje/);
  await reply(c, value, prompt.id);
  return prompt;
}

/** Abre la ficha (por cama o siglas) y anota algo con 📝 Anotar. */
async function note(c: Ctx, who: string, kindLabel: string, text: string) {
  await send(c, `/paciente ${who}`);
  await tap(c, cbOf(c, "📝 Anotar"));
  await fill(c, kindLabel, text);
}

const count = (c: Ctx, table: string) => (c.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const TABLES = ["patients", "episodes", "bed_assignments", "entries", "notes", "tasks", "record_events", "task_events"];
const snapshot = (c: Ctx) => Object.fromEntries(TABLES.map((t) => [t, count(c, t)]));
/** Ninguna tabla pierde filas entre dos fotos. */
function assertNoDeletes(before: Record<string, number>, after: Record<string, number>, step: string) {
  for (const t of TABLES) assert.ok(after[t]! >= before[t]!, `${step}: ${t} bajó de ${before[t]} a ${after[t]}`);
}

const episodeOf = (c: Ctx, alias: string, status = "activo") =>
  c.raw
    .prepare(`SELECT e.* FROM episodes e JOIN patients p ON p.id = e.patient_id WHERE p.alias = ? AND e.status = ? ORDER BY e.id DESC`)
    .get(alias, status) as { id: number; patient_id: number; bed: string | null };
const tasksOf = (c: Ctx, episodeId: number) =>
  (c.raw.prepare(`SELECT action FROM tasks WHERE episode_id = ? ORDER BY id`).all(episodeId) as { action: string }[]).map((t) => t.action);
const entriesOf = (c: Ctx, episodeId: number) =>
  (c.raw.prepare(`SELECT kind, source, text FROM entries WHERE episode_id = ? ORDER BY id`).all(episodeId) as {
    kind: string;
    source: string;
    text: string;
  }[]);

// ───────────── Escenario principal ─────────────

test("E1 · ABC 5 → 8, DEF en 5, egreso y nuevo ingreso de ABC: cada dato en su paciente e ingreso", async () => {
  const c = make();
  const steps: Record<string, number>[] = [snapshot(c)];
  const check = (step: string) => {
    const s = snapshot(c);
    assertNoDeletes(steps.at(-1)!, s, step);
    steps.push(s);
  };

  // 07:00 · ABC ingresa en cama 5 y se completa la ficha.
  await send(c, "/nuevo ABC 5");
  assert.match(lastScreen(c).text, /^🆕 ABC ingresado en cama 5/);
  assert.match(lastScreen(c).text, /🛏 ABC · cama 5 · ingreso activo\nIngreso 1 de 1/);
  await tap(c, cbOf(c, "F"));
  await fill(c, "Edad", "1 año");
  await fill(c, "🩺 Diagnósticos", "1. Falla ventilatoria aguda\n2. Neumonía bilateral");
  await fill(c, "Antecedentes", "Prematuro 34 SDG");
  assert.match(lastScreen(c).text, /Sexo: F · Edad: 1 año/);
  check("ficha de ABC");

  // Notas y pendientes de ABC desde la ficha.
  await note(c, "5", "🩺 Dato clínico del pase", "Glasgow 15/15, llenado capilar < 2 s");
  await note(c, "5", "📁 Del expediente", "VMI 5 días en críticos");
  await note(c, "ABC", "📋 Pendiente para mí", "llevar IC a cardiología");
  assert.match(lastScreen(c).text, /^✓ Anotado en ABC: 📋 Pendiente para mí/);
  // Nota libre del pase (va a /bandeja) escrita mientras ABC está en la cama 5.
  c.clock.now = at("07:10");
  await send(c, "5 reclamar BH");
  check("notas de ABC");

  // 07:20 · ABC pasa a la cama 8.
  c.clock.now = at("07:20");
  await send(c, "/paciente 5");
  await fill(c, "🛏 Cambiar cama", "8");
  assert.match(lastScreen(c).text, /^🛏 ABC: cama 5 → cama 8\. Todo su registro sigue vinculado\./);
  const abc1 = episodeOf(c, "ABC");
  assert.equal(abc1.bed, "8");
  check("cambio de cama");

  // 07:30 · DEF ocupa la cama 5: conjunto nuevo, no recibe nada de ABC.
  c.clock.now = at("07:30");
  await send(c, "/nuevo DEF 5");
  assert.match(lastScreen(c).text, /^🆕 DEF ingresado en cama 5/);
  assert.match(lastScreen(c).text, /📚 Registro: 0 clínico · 0 impresión · 0 motivo · 0 indicación · 0 resultado\n📋 0 pendiente\(s\) abierto\(s\)/);
  assert.match(lastScreen(c).text, /Sexo: — · Edad: —/);
  await note(c, "5", "🧪 Resultado", "Hb 9.1");
  c.clock.now = at("07:40");
  await send(c, "5 Rx tórax");
  await send(c, "8 EGO");
  const def = episodeOf(c, "DEF");
  check("ingreso de DEF");

  // /paciente 5 ahora abre a DEF; /paciente 8, a ABC.
  await send(c, "/paciente 5");
  assert.match(lastScreen(c).text, /🛏 DEF · cama 5/);
  await send(c, "/paciente 8");
  assert.match(lastScreen(c).text, /🛏 ABC · cama 8/);

  // 07:45 · /procesar: «5» de las 07:10 era ABC; «5» de las 07:40 es DEF; «8» es ABC.
  c.clock.now = at("07:45");
  (c.deps.ai as FakeAi).response = {
    tasks: [
      task(1, { patient: "5", action: "reclamar BH" }),
      task(2, { patient: "5", category: "imagen", action: "Solicitar Rx tórax" }),
      task(3, { patient: "8", action: "Tomar EGO" }),
    ],
    no_action: [],
  };
  await send(c, "/procesar");
  await runBatch(c.queue.at(-1)!, c.deps);
  const draft = c.tg.sent.at(-1)!.text;
  assert.match(draft, /5 → ABC · cama 8\n +1\. reclamar BH/);
  assert.match(draft, /5 → DEF · cama 5\n +\d\. Solicitar Rx tórax/);
  assert.match(draft, /8 → ABC · cama 8\n +\d\. Tomar EGO/);
  await tap(c, cbOf(c, /^➕ Agregar/), c.tg.sent.at(-1)!.id);
  assert.deepEqual(tasksOf(c, abc1.id), ["llevar IC a cardiología", "reclamar BH", "Tomar EGO"]);
  assert.deepEqual(tasksOf(c, def.id), ["Solicitar Rx tórax"]);
  check("procesar");

  // 08:00 · Egreso de ABC: se libera la cama 8; nada se borra.
  c.clock.now = at("08:00");
  await send(c, "/paciente ABC");
  await tap(c, cbOf(c, "🏁 Egresar"));
  assert.match(lastScreen(c).text, /Tiene 3 pendiente\(s\) abierto\(s\): no se cierran solos\./);
  await tap(c, cbOf(c, "🏁 Sí, egresar"));
  assert.match(lastScreen(c).text, /^🏁 Egresado\. Cama 8 libre\. Nada se borró\./);
  await send(c, "/paciente 8");
  assert.match(c.tg.sent.at(-1)!.text, /^No hay nadie en la cama «8»/);
  // Sus tareas siguen siendo suyas y se ven como «ABC · egresado».
  await send(c, "/pendientes");
  assert.match(c.tg.sent.at(-1)!.text, /ABC · egresado · Tomar EGO/);
  assert.match(c.tg.sent.at(-1)!.text, /DEF · cama 5 · Solicitar Rx tórax/);
  check("egreso");

  // 09:00 · ABC vuelve: «Ya existe ABC» → es la misma persona → nuevo ingreso en cama 3.
  c.clock.now = at("09:00");
  await send(c, "/nuevo ABC 3");
  assert.match(lastScreen(c).text, /^Ya existe «ABC»\. ¿Es la misma persona\?\n\n• ABC · egresado 05\/12 · última cama 8/);
  await tap(c, cbOf(c, "🏥 Nuevo ingreso de ABC en cama 3"));
  const abc2 = episodeOf(c, "ABC");
  assert.notEqual(abc2.id, abc1.id);
  assert.equal(abc2.patient_id, abc1.patient_id, "mismo paciente");
  const ficha = lastScreen(c).text;
  assert.match(ficha, /^🏥 Nuevo ingreso de ABC en cama 3\./);
  assert.match(ficha, /🛏 ABC · cama 3 · ingreso activo\nIngreso 2 de 2/);
  assert.match(ficha, /Sexo: F · Edad: —/, "el sexo es del paciente; la edad, del ingreso");
  assert.match(ficha, /Diagnósticos:\n—/);
  assert.match(ficha, /Antecedentes: Prematuro 34 SDG/);
  assert.match(ficha, /📚 Registro: 0 clínico · 0 impresión · 0 motivo · 0 indicación · 0 resultado\n📋 0 pendiente\(s\) abierto\(s\) · 0 hecho\(s\)/);
  check("nuevo ingreso");

  // Nada cruzado: cada ingreso conserva lo suyo.
  assert.deepEqual(entriesOf(c, abc1.id).map((e) => [e.kind, e.source, e.text]), [
    ["clinico", "pase", "Glasgow 15/15, llenado capilar < 2 s"],
    ["clinico", "expediente", "VMI 5 días en críticos"],
  ]);
  assert.deepEqual(entriesOf(c, def.id).map((e) => [e.kind, e.text]), [["resultado", "Hb 9.1"]]);
  assert.deepEqual(entriesOf(c, abc2.id), []);
  assert.deepEqual(tasksOf(c, abc1.id), ["llevar IC a cardiología", "reclamar BH", "Tomar EGO"]);
  assert.deepEqual(tasksOf(c, abc2.id), []);
  // El texto original de lo anotado en la ficha queda como nota del ingreso.
  const linked = c.raw.prepare(`SELECT text FROM notes WHERE episode_id = ? ORDER BY id`).all(abc1.id) as { text: string }[];
  assert.deepEqual(linked.map((n) => n.text), ["Glasgow 15/15, llenado capilar < 2 s", "VMI 5 días en críticos", "llevar IC a cardiología"]);

  // Historial de la cama 5: ABC 07:00–07:20, luego DEF desde 07:30.
  const bed5 = c.raw
    .prepare(`SELECT episode_id, from_at, to_at FROM bed_assignments WHERE bed = '5' ORDER BY id`)
    .all() as { episode_id: number; from_at: string; to_at: string | null }[];
  assert.deepEqual(bed5.map((r) => ({ ...r })), [
    { episode_id: abc1.id, from_at: at("07:00").toISOString(), to_at: at("07:20").toISOString() },
    { episode_id: def.id, from_at: at("07:30").toISOString(), to_at: null },
  ]);
  assert.deepEqual(await c.deps.repo.resolveLabel(CHAT, "Cama 5", at("07:10")), [abc1.id]);
  assert.deepEqual(await c.deps.repo.resolveLabel(CHAT, "5", at("07:45")), [def.id]);
  assert.deepEqual(await c.deps.repo.resolveLabel(CHAT, "5", at("07:25")), [], "cama libre entre 07:20 y 07:30");

  // Registro del primer ingreso de ABC: movimientos, piezas y pendientes.
  await tap(c, cbOf(c, "🗂 Ingresos (2)"));
  assert.match(lastScreen(c).text, /^🗂 Ingresos de ABC · 2/);
  await tap(c, cbOf(c, "1. ABC"));
  assert.match(lastScreen(c).text, /🛏 ABC · 🏁 egresado 05\/12 · última cama 8\nIngreso 1 de 2/);
  await tap(c, cbOf(c, "📚 Registro"));
  const record = lastScreen(c).text;
  for (const line of [
    /🏥 05\/12 07:00 ingreso · cama 5/,
    /🩺 05\/12 07:00 \(pase\) Glasgow 15\/15/,
    /📁 05\/12 07:00 \(expediente\) VMI 5 días/,
    /🛏 05\/12 07:20 cama 5 → 8/,
    /📋 05\/12 07:45 reclamar BH \(pendiente\)/,
    /🏁 05\/12 08:00 egreso · liberó cama 8/,
  ]) assert.match(record, line);
  assert.doesNotMatch(record, /Hb 9\.1|Rx tórax/, "nada de DEF");
});

// ───────────── Cambiar de cama ─────────────

test("C1 · no se puede pasar a una cama ocupada; el pedido sigue abierto", async () => {
  const c = make();
  await send(c, "/nuevo ABC 5");
  await send(c, "/nuevo DEF 8");
  await send(c, "/paciente ABC");
  const prompt = await fill(c, "🛏 Cambiar cama", "cama 8");
  assert.match(c.tg.sent.at(-1)!.text, /^🛏 La cama 8 está ocupada por DEF · cama 8\./);
  assert.equal(episodeOf(c, "ABC").bed, "5");
  await reply(c, "-", prompt.id); // sin cama
  assert.equal(episodeOf(c, "ABC").bed, null);
  await send(c, "/nuevo GHI 5"); // la 5 quedó libre
  assert.match(lastScreen(c).text, /^🆕 GHI ingresado en cama 5/);
});

test("C2 · /nuevo en cama ocupada no crea nada y ofrece abrir al ocupante", async () => {
  const c = make();
  await send(c, "/nuevo ABC 5");
  const before = snapshot(c);
  await send(c, "/nuevo DEF 5");
  assert.match(lastScreen(c).text, /^🛏 La cama 5 está ocupada por ABC · cama 5\./);
  assert.deepEqual(snapshot(c), before);
});

// ───────────── Egreso y corrección ─────────────

test("G1 · corregir un egreso por error: vuelve a la misma cama, sin hueco en el historial", async () => {
  const c = make();
  await send(c, "/nuevo ABC 5");
  c.clock.now = at("08:00");
  await tap(c, cbOf(c, "🏁 Egresar"));
  await tap(c, cbOf(c, "🏁 Sí, egresar"));
  c.clock.now = at("08:05");
  await tap(c, cbOf(c, "↩ Corregir egreso"));
  assert.match(lastScreen(c).text, /^↩ ¿Corregir el egreso de ABC\?[\s\S]*Vuelve a la cama 5\./);
  await tap(c, cbOf(c, "↩ Sí, corregir"));
  assert.match(lastScreen(c).text, /^↩ Egreso corregido: vuelve a la cama 5\./);
  const e = episodeOf(c, "ABC");
  assert.equal(e.bed, "5");
  const rows = c.raw.prepare(`SELECT to_at FROM bed_assignments WHERE episode_id = ?`).all(e.id) as { to_at: string | null }[];
  assert.deepEqual(rows.map((r) => ({ ...r })), [{ to_at: null }], "la misma asignación se reabre");
  assert.deepEqual(await c.deps.repo.resolveLabel(CHAT, "5", at("08:02")), [e.id]);
  const events = (c.raw.prepare(`SELECT field FROM record_events WHERE episode_id = ? ORDER BY id`).all(e.id) as { field: string }[]).map((x) => x.field);
  assert.deepEqual(events, ["ingreso", "egreso", "egreso_corregido"]);
});

test("G2 · corregir egreso con la cama ya ocupada: vuelve sin cama y avisa", async () => {
  const c = make();
  await send(c, "/nuevo ABC 5");
  const fichaId = lastScreen(c).id;
  await tap(c, cbOf(c, "🏁 Egresar"));
  await tap(c, cbOf(c, "🏁 Sí, egresar"));
  await send(c, "/nuevo DEF 5");
  await tap(c, `p:A:${episodeOf(c, "ABC", "egresado").id}:`, fichaId);
  assert.match(lastScreen(c).text, /^↩ Egreso corregido\. La cama 5 la ocupa DEF · cama 5: asigná otra con 🛏 Cambiar cama\./);
  assert.match(lastScreen(c).text, /🛏 ABC · sin cama · ingreso activo/);
  assert.equal(episodeOf(c, "DEF").bed, "5");
});

test("G3 · solo se corrige el último ingreso; un egresado no se edita", async () => {
  const c = make();
  await send(c, "/nuevo ABC 5");
  const first = episodeOf(c, "ABC");
  await tap(c, cbOf(c, "🏁 Egresar"));
  await tap(c, cbOf(c, "🏁 Sí, egresar"));
  await tap(c, cbOf(c, "🏥 Nuevo ingreso"));
  await reply(c, "7", c.tg.sent.at(-1)!.id);
  assert.match(lastScreen(c).text, /^🏥 Nuevo ingreso de ABC en cama 7\./);
  const second = episodeOf(c, "ABC");
  await tap(c, cbOf(c, "🏁 Egresar"));
  await tap(c, cbOf(c, "🏁 Sí, egresar"));
  await tap(c, `p:A:${first.id}:`);
  assert.match(c.tg.answers.at(-1)!, /Solo se corrige el último ingreso/);
  await tap(c, `p:f:${first.id}:a`);
  assert.match(c.tg.answers.at(-1)!, /Este ingreso está cerrado/);
  await tap(c, `p:A:${second.id}:`);
  assert.equal(episodeOf(c, "ABC").id, second.id);
});

// ───────────── Siglas repetidas ─────────────

test("S1 · dos pacientes con las mismas siglas: el usuario decide; nunca se fusionan solos", async () => {
  const c = make();
  await send(c, "/nuevo AB 10");
  await send(c, "/nuevo AB 11");
  assert.match(lastScreen(c).text, /^Ya existe «AB»\. ¿Es la misma persona\?\n\n• AB · cama 10 \(ingresado ahora\)/);
  assert.equal(count(c, "patients"), 1, "no se crea nada sin decidir");
  await tap(c, cbOf(c, "🆕 Es otra persona"));
  assert.match(lastScreen(c).text, /^🆕 AB ingresado en cama 11/);
  assert.equal(count(c, "patients"), 2);
  await send(c, "/paciente AB");
  assert.match(lastScreen(c).text, /^🔎 «AB» coincide con 2\. Elegí:\n\n1\. c10 · AB · sin diagnósticos\n2\. c11 · AB · sin diagnósticos/);
  await send(c, "/paciente 11");
  assert.match(lastScreen(c).text, /🛏 AB · cama 11/);
});

// ───────────── Tareas guardadas antes (solo cama o letra) ─────────────

function legacyTask(c: Ctx, patient: string, action: string, createdAt: Date) {
  c.raw
    .prepare(
      `INSERT INTO tasks (chat_id, patient, category, action, status, priority, created_at, updated_at)
       VALUES (?, ?, 'laboratorio', ?, 'pendiente', 'P3', ?, ?)`,
    )
    .run(CHAT, patient, action, createdAt.toISOString(), createdAt.toISOString());
}

test("V1 · /vincular: nunca asigna solo; sugiere si hay un único candidato y pide elegir si hay varios", async () => {
  const c = make();
  legacyTask(c, "5", "BH de ayer", new Date("2026-12-04T15:00:00Z"));
  legacyTask(c, "Cama 5", "Rx de hoy", new Date("2026-12-05T12:00:00Z"));
  legacyTask(c, "5", "EGO de hoy", new Date("2026-12-05T12:30:00Z"));
  legacyTask(c, "B", "IC de B", new Date("2026-12-05T12:00:00Z"));
  await send(c, "/nuevo ABC 5");
  await send(c, "/nuevo B 10");
  await send(c, "/nuevo B 11");
  await tap(c, cbOf(c, "🆕 Es otra persona"));
  assert.equal(count(c, "tasks WHERE episode_id IS NOT NULL"), 0, "crear pacientes no vincula tareas viejas");

  await send(c, "/pacientes_anterior");
  assert.match(lastScreen(c).text, /🔗 4 tarea\(s\) anotadas solo con cama o letra, sin vincular: \/vincular/);

  // Grupo 1: «5» del 04/12 (otro día: se ofrece, pero no se asigna).
  await send(c, "/vincular");
  assert.match(lastScreen(c).text, /^🔗 Vincular tareas · grupo 1 de 3\n\n«5» · creadas el 04\/12 · 1 tarea\(s\):\n • BH de ayer/);
  assert.match(lastScreen(c).text, /Confirmá solo si es la misma persona: no lo asigno por mi cuenta\./);
  assert.equal(count(c, "tasks WHERE episode_id IS NOT NULL"), 0);
  await tap(c, cbOf(c, "⏭ Dejar sin vincular por ahora"));

  // Grupo 2: «Cama 5» y «5» de hoy juntos → ABC (confirmado por el usuario).
  assert.match(lastScreen(c).text, /grupo 2 de 3\n\n«Cama 5» · creadas el 05\/12 · 2 tarea\(s\):\n • Rx de hoy\n • EGO de hoy/);
  await tap(c, cbOf(c, "✓ Son de ABC · cama 5"));
  assert.match(lastScreen(c).text, /^✓ 2 tarea\(s\) «Cama 5» vinculadas a ABC · cama 5\./);
  assert.deepEqual(tasksOf(c, episodeOf(c, "ABC").id), ["Rx de hoy", "EGO de hoy"]);

  // Ahora queda «5» de ayer (grupo 1) y «B» (ambiguo: dos pacientes B).
  await tap(c, cbOf(c, "⏭ Dejar sin vincular por ahora"));
  const ambiguous = lastScreen(c).text;
  assert.match(ambiguous, /«B» coincide con 2 pacientes activos\. Elegí a cuál pertenecen:/);
  const labels = buttons(c).map((b) => b.text);
  assert.ok(labels.includes("B · cama 10") && labels.includes("B · cama 11"));
  assert.ok(!labels.some((l) => l.startsWith("✓ Son de")), "sin sugerencia cuando es ambiguo");
  await tap(c, cbOf(c, "B · cama 11"));
  const b11 = (c.raw.prepare(`SELECT id FROM episodes WHERE bed = '11'`).get() as { id: number }).id;
  assert.deepEqual(tasksOf(c, b11), ["IC de B"]);
  assert.equal(count(c, "tasks WHERE episode_id IS NULL"), 1, "la de ayer sigue sin vincular");
  // Cada vínculo queda en el historial de la tarea.
  assert.equal(count(c, "task_events WHERE field = 'episode_id'"), 3);
});

test("V2 · en /procesar, «B» con dos pacientes B queda sin vincular y se resuelve después", async () => {
  const c = make({ tasks: [task(1, { patient: "B", action: "Tomar BH control" })], no_action: [] });
  await send(c, "/nuevo B 10");
  await send(c, "/nuevo B 11");
  await tap(c, cbOf(c, "🆕 Es otra persona"));
  c.clock.now = at("07:30");
  await send(c, "B BH control");
  await send(c, "/procesar");
  await runBatch(c.queue.at(-1)!, c.deps);
  // Ambiguo: no se asigna; queda ⚠️ y se pide elegir. Tocar ⚠️ no alcanza para guardarla.
  const draft = c.tg.sent.at(-1)!;
  assert.match(draft.text, /B → 🔗 sin vincular \(después: \/vincular\)\n ⚠️ 1\. Tomar BH control\n +⚠️ ¿De qué paciente es\? «B» coincide con 2 ingresos/);
  cbOf(c, /^➕ Agregar 0 \(revisá las ⚠️\)/);
  await tap(c, cbOf(c, "1 ⚠️"), draft.id);
  assert.match(lastScreen(c).text, /^⚠️ Para poder guardarla falta: elegir el paciente/);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  await tap(c, cbOf(c, /^➕ Agregar 0/), draft.id);
  assert.equal(count(c, "tasks"), 0);
  // Si no sé de cuál B es, puedo guardarla como tarea general y vincularla después.
  await tap(c, cbOf(c, "✏️ Corregir"), draft.id);
  await tap(c, cbOf(c, "✏️ 1"), draft.id);
  await tap(c, cbOf(c, "🛏 Paciente"), draft.id);
  await tap(c, cbOf(c, "📋 Tarea general (sin paciente)"), draft.id);
  await tap(c, cbOf(c, "⬅ Listo"), draft.id);
  await tap(c, cbOf(c, /^➕ Agregar 1/), draft.id);
  assert.equal(count(c, "tasks WHERE episode_id IS NULL"), 1);
  // Desde la tarea: ✏️ Editar → 🛏 Paciente.
  const id = (c.raw.prepare(`SELECT id FROM tasks`).get() as { id: number }).id;
  await tap(c, `t:v:${id}::t1`);
  assert.match(lastScreen(c).text, /🔗 Sin vincular a un paciente/);
  await tap(c, `t:e:${id}::t1`);
  await tap(c, cbOf(c, "🛏 Paciente"));
  await tap(c, cbOf(c, "B · cama 10"));
  assert.match(lastScreen(c).text, /^✓ Vinculada a B · cama 10\n\n🛏 B · cama 10\nTomar BH control/);
});

// ───────────── Sin bloqueos ni borrados ─────────────

test("L1 · se guarda lo que el usuario escribe (sin bloqueo de números) y no se borran sus notas", async () => {
  const c = make();
  await send(c, "/nuevo ABC 5");
  await fill(c, "Antecedentes", "Historia 0000 2025 00001 · tel 9988-7766");
  assert.match(lastScreen(c).text, /Antecedentes: Historia 0000 2025 00001 · tel 9988-7766/);
  await tap(c, cbOf(c, "📝 Anotar"));
  const deletedBefore = c.tg.deleted.length;
  await fill(c, "🩺 Dato clínico del pase", "Dr: exp. 0801-1999-12345");
  const answerId = c.tg.sent.at(-1)!.id; // el pedido
  assert.ok(c.tg.deleted.length === deletedBefore + 1 && c.tg.deleted.at(-1) === answerId, "solo se quita el pedido, no tu mensaje");
  assert.equal(entriesOf(c, episodeOf(c, "ABC").id)[0]!.text, "Dr: exp. 0801-1999-12345");
});

test("L2 · todos los botones de ficha, listas y vincular miden ≤ 64 bytes", async () => {
  const c = make();
  legacyTask(c, "Cama 1234", "acción", new Date("2026-12-05T12:00:00Z"));
  await send(c, "/nuevo ÁÉÍÓÚÑáéíóú 1234567");
  await send(c, "/nuevo ÁÉÍÓÚÑáéíóú 1234568");
  for (const s of c.screens) for (const b of (s.keyboard ?? []).flat()) assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data);
  await tap(c, cbOf(c, "🆕 Es otra persona"));
  await send(c, "/vincular");
  await send(c, "/pacientes_anterior");
  await send(c, "/pacientes");
  await send(c, "/ronda");
  for (const s of c.screens) for (const b of (s.keyboard ?? []).flat()) assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data);
});

test("P · validación pura", () => {
  assert.deepEqual(parseNewArgs("ABC 5"), { ok: true, value: { alias: "ABC", bed: "5" } });
  assert.deepEqual(parseNewArgs("ABC cama 8a"), { ok: true, value: { alias: "ABC", bed: "8a" } });
  assert.deepEqual(parseNewArgs("C12"), { ok: true, value: { alias: "C12", bed: null } });
  assert.equal(parseNewArgs("").ok, false);
  assert.deepEqual(checkBed("-"), { ok: true, value: null });
  assert.deepEqual(checkBed("Cama 8"), { ok: true, value: "8" });
  assert.equal(labelKey("Cama 5"), labelKey("5"));
  assert.notEqual(labelKey("15"), labelKey("5"));
  assert.deepEqual(splitDiagnoses("1- Falla ventilatoria\n2. Neumonía; 3) DBP\n• Laringomalacia"), [
    "Falla ventilatoria",
    "Neumonía",
    "DBP",
    "Laringomalacia",
  ]);
});

// ───────────── Migración ─────────────

test("M1 · la migración 0006 sobre una base con datos v0.4.3 no toca nada y deja todo sin vincular", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { readFileSync, readdirSync } = await import("node:fs");
  const raw = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  const files = readdirSync(dir).sort();
  for (const f of files.filter((f) => f < "0006")) raw.exec(readFileSync(new URL(f, dir), "utf8"));
  const t = "2026-12-01T12:00:00Z";
  raw.prepare(`INSERT INTO notes (chat_id, message_id, text, sent_at, received_at) VALUES (1, 1, '5 BH', ?, ?)`).run(t, t);
  raw.prepare(`INSERT INTO tasks (chat_id, patient, category, action, status, priority, created_at, updated_at) VALUES (1, '5', 'laboratorio', 'BH', 'pendiente', 'P1', ?, ?)`).run(t, t);
  const before = {
    notes: raw.prepare(`SELECT id, text, status FROM notes`).all(),
    tasks: raw.prepare(`SELECT id, patient, action, status, priority FROM tasks`).all(),
  };
  raw.exec(readFileSync(new URL(files.find((f) => f.startsWith("0006"))!, dir), "utf8"));
  assert.deepEqual(raw.prepare(`SELECT id, text, status FROM notes`).all(), before.notes);
  assert.deepEqual(raw.prepare(`SELECT id, patient, action, status, priority FROM tasks`).all(), before.tasks);
  assert.deepEqual(
    raw.prepare(`SELECT episode_id FROM tasks UNION ALL SELECT episode_id FROM notes`).all().map((r) => ({ ...r })),
    [{ episode_id: null }, { episode_id: null }],
  );
  for (const table of ["patients", "episodes", "bed_assignments", "entries", "record_events"]) {
    assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n, 0);
  }
});

test("V3 · /vincular sugiere según el historial de camas a la hora de la tarea, no según quién está hoy", async () => {
  const c = make();
  await send(c, "/nuevo ABC 5");
  c.clock.now = at("07:10");
  legacyTask(c, "5", "BH", at("07:10")); // anotada mientras ABC estaba en la 5
  c.clock.now = at("07:20");
  await send(c, "/paciente ABC");
  await fill(c, "🛏 Cambiar cama", "8");
  await send(c, "/nuevo DEF 5");
  await send(c, "/vincular");
  assert.match(lastScreen(c).text, /Cuando se anotó, «5» era ABC \(según el historial de camas\)\. Confirmá: no lo asigno por mi cuenta\./);
  assert.equal(count(c, "tasks WHERE episode_id IS NOT NULL"), 0);
  await tap(c, cbOf(c, "✓ Son de ABC · cama 8"));
  assert.deepEqual(tasksOf(c, episodeOf(c, "ABC").id), ["BH"]);
});
