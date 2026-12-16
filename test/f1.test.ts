/**
 * F1 · Experiencia nativa de Telegram (src/f1.ts, src/f1Flow.ts). Datos ficticios.
 *
 * Escenario (lun 14/12 11:45, America/Tegucigalpa): JRM cama 1, MLC cama 2, ARP cama 3; DEF egresado
 * de la cama 4 con un pendiente abierto y GHI que hoy ocupa la cama 4; dos tareas viejas anotadas solo
 * con «Cama 1» y «Cama 4» (sin vincular) y una general. 16 abiertas.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleUpdate } from "../src/bot";
import { classify, dayOfStay, dueHtml, paginate, rondaF1 } from "../src/f1";
import { HttpTelegramClient, type Keyboard } from "../src/telegram";
import { CHAT, FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const NOW = new Date("2026-12-14T17:45:00Z");
const MINI = "https://prueba.test/ronda";

async function seed(opts: { mini?: boolean } = {}) {
  const h = makeDeps(new FakeAi({}), NOW);
  if (opts.mini !== false) h.deps.config.miniAppUrl = MINI;
  const { repo } = h.deps;
  const admitted = new Date("2026-12-11T14:00:00Z");
  const mk = async (alias: string, bed: string) => {
    const r = await repo.createPatient(CHAT, alias, bed, admitted);
    assert.ok(r.ok);
    return r.episode.id;
  };
  const jrm = await mk("JRM", "1");
  const mlc = await mk("MLC", "2");
  const arp = await mk("ARP", "3");
  const def = await mk("DEF", "4");
  await repo.setRecordField(jrm, "diagnoses", "Neumonía adquirida en la comunidad\nDiabetes mellitus tipo 2 descompensada", admitted);
  await repo.setRecordField(jrm, "service", "Medicina Interna", admitted);
  await repo.setRecordField(jrm, "ward", "Sala B", admitted);
  await repo.setRecordField(jrm, "admitted_on", "11/12", admitted);
  await repo.setRecordField(jrm, "age", "58 años", admitted);
  await repo.setRecordField(jrm, "background", "DM2 en metformina. Niega alergias medicamentosas.", admitted);

  const ids: Record<string, number> = {};
  const task = (key: string, x: { ep?: number | null; patient?: string | null; action: string; status?: string; due?: [string, "antes_de" | "a_las", string]; created?: string }) => {
    const created = x.created ?? "2026-12-14T15:00:00.000Z";
    const r = h.raw
      .prepare(
        `INSERT INTO tasks (chat_id, patient, category, action, status, priority, due_time, due_kind, due_at, created_at, updated_at, episode_id)
         VALUES (?, ?, 'encargo', ?, ?, 'P3', ?, ?, ?, ?, ?, ?)`,
      )
      .run(CHAT, x.patient ?? null, x.action, x.status ?? "pendiente", x.due?.[0] ?? null, x.due?.[1] ?? null, x.due?.[2] ?? null, created, created, x.ep ?? null);
    ids[key] = Number(r.lastInsertRowid);
  };
  task("A1", { ep: jrm, patient: "JRM", action: "Ajustar esquema de insulina\nsi la glucometría pasa de 300 mg/dL\ny lo autoriza el residente", due: ["12:00", "antes_de", "2026-12-14T18:00:00.000Z"] });
  task("A2", { ep: jrm, patient: "JRM", action: "Glucometría capilar antes del almuerzo", due: ["12:30", "a_las", "2026-12-14T18:30:00.000Z"] });
  task("A3", { ep: jrm, patient: "JRM", action: "Solicitar Rx de tórax de control", due: ["09:00", "antes_de", "2026-12-15T15:00:00.000Z"] });
  task("A4", { ep: jrm, patient: "JRM", action: "Reportar hemocultivos x2 del 12/12", status: "en_espera" });
  task("A5", { ep: jrm, patient: "JRM", action: "No iniciar metformina hasta valorar función renal" });
  task("B1", { ep: mlc, patient: "MLC", action: "ECG de control", due: ["08:00", "antes_de", "2026-12-14T14:00:00.000Z"] });
  task("B2", { ep: mlc, patient: "MLC", action: "Control de potasio sérico; si K > 5.5 mEq/L & ECG alterado, avisar <ya>", due: ["13:00", "a_las", "2026-12-14T19:00:00.000Z"] });
  task("B3", { ep: mlc, patient: "MLC", action: "Repetir gasometría arterial", due: ["10:00", "antes_de", "2026-12-14T16:00:00.000Z"] });
  task("B4", { ep: mlc, patient: "MLC", action: "Avisar a la familia del cambio de sala", due: ["11:00", "antes_de", "2026-12-14T17:00:00.000Z"] });
  task("C1", { ep: arp, patient: "ARP", action: "Hemoglobina de control", due: ["13:30", "a_las", "2026-12-14T19:30:00.000Z"] });
  task("C2", { ep: arp, patient: "ARP", action: "Reservar 2 unidades de glóbulos rojos cruzadas", due: ["13:40", "a_las", "2026-12-14T19:40:00.000Z"] });
  task("C3", { ep: arp, patient: "ARP", action: "Hemoglobina de la tarde", due: ["16:00", "a_las", "2026-12-14T22:00:00.000Z"] });
  task("D1", { ep: def, patient: "DEF", action: "Reclamar epicrisis firmada" });
  task("U1", { patient: "Cama 1", action: "reclamar hemograma", due: ["00:30", "antes_de", "2026-12-07T06:30:00.000Z"], created: "2026-12-07T06:00:00.000Z" });
  task("U2", { patient: "Cama 4", action: "revisar glucometrías", created: "2026-12-10T06:00:00.000Z" });
  task("G1", { action: "Preparar presentación del caso clínico" });
  // DEF egresa con su pendiente abierto y GHI ocupa la cama 4.
  assert.ok(await repo.discharge(def, new Date("2026-12-14T13:00:00Z")));
  const ghi = await mk("GHI", "4");

  const entry = (kind: "clinico" | "impresion" | "indicacion" | "resultado", source: "pase" | "expediente" | "resultado", text: string, at: string, certainty: "sospecha" | null = null) =>
    repo.insertEntry({ chatId: CHAT, episodeId: jrm, kind, certainty, source, text, observedAt: new Date(at), noteId: null }, NOW);
  await entry("indicacion", "pase", "Ceftriaxona 1 g IV cada 24 h", "2026-12-12T15:00:00Z");
  await entry("resultado", "resultado", "Leucocitos 14 500/µL", "2026-12-12T13:00:00Z");
  await entry("impresion", "pase", "broncoaspiración como origen de la neumonía", "2026-12-13T15:00:00Z", "sospecha");
  await entry("resultado", "resultado", "Glucometría 286 mg/dL", "2026-12-14T12:00:00Z");
  await entry("clinico", "pase", "Tos menos productiva; SatO2 94 % al aire ambiente", "2026-12-14T14:10:00Z");

  // Pantallas: estado actual de cada mensaje (enviado y luego editado).
  const screen = (id: number) => {
    const e = [...h.tg.edits].reverse().find((x) => x.messageId === id);
    if (e) return { id, text: e.text, keyboard: e.keyboard ?? [], html: e.html };
    const s = h.tg.sent.find((x) => x.id === id)!;
    return { id, text: s.text, keyboard: s.opts?.keyboard ?? [], html: s.opts?.html };
  };
  const send = async (text: string) => {
    await handleUpdate(textUpdate(text, h.clock.now), h.deps);
    return screen(h.tg.sent.at(-1)!.id);
  };
  const press = async (id: number, data: string) => {
    await handleUpdate(callback(data, id), h.deps);
    return screen(id);
  };
  const btnOf = (s: { keyboard: Keyboard; text: string }, label: string | RegExp) => {
    const b = s.keyboard.flat().find((x) => (typeof label === "string" ? x.text === label : label.test(x.text)));
    assert.ok(b, `no hay botón ${label} en:\n${s.text}\n${s.keyboard.flat().map((x) => x.text).join(" | ")}`);
    return b.callback_data;
  };
  return { h, ids, ep: { jrm, mlc, arp, def, ghi }, send, press, btnOf, screen };
}

/** Respuesta del usuario a un mensaje del bot (force_reply). */
function replyTo(messageId: number, text: string, at: Date) {
  const u = textUpdate(text, at);
  return { ...u, message: { ...u.message, reply_to_message: { message_id: messageId, date: 0, chat: { id: CHAT, type: "private" as const } } } };
}

/** HTML de Telegram válido para las vistas F1: solo <b>, abierta y cerrada en la misma línea, todo escapado. */
function checkView(s: { text: string; keyboard: Keyboard; html?: boolean }, where: string) {
  assert.ok(s.text.length <= 4096, `${where}: más de 4096`);
  assert.ok(!/undefined|NaN|\[object/.test(s.text), `${where}: valor roto\n${s.text}`);
  if (s.html) {
    const tags = [...s.text.matchAll(/<\/?([a-z]+)[^>]*>/g)].map((m) => m[1]);
    assert.deepEqual(tags.filter((t) => t !== "b"), [], `${where}: etiqueta no permitida`);
    for (const line of s.text.split("\n")) assert.equal((line.match(/<b>/g) ?? []).length, (line.match(/<\/b>/g) ?? []).length, `${where}: <b> sin cerrar en «${line}»`);
    const bare = s.text.replace(/<\/?b>/g, "");
    assert.ok(!/[<>]/.test(bare), `${where}: < o > sin escapar`);
    assert.ok(!/&(?!amp;|lt;|gt;)/.test(bare), `${where}: & sin escapar`);
  }
  for (const b of s.keyboard.flat()) {
    assert.ok(Buffer.byteLength(b.callback_data) <= 64, `${where}: callback_data > 64: ${b.callback_data}`);
    assert.ok(!/^\s*\d+\s*$/.test(b.text), `${where}: botón solo numérico «${b.text}»`);
    assert.ok(!/undefined|NaN/.test(b.text + b.callback_data), `${where}: botón roto «${b.text}»`);
  }
}

test("F1-1 · /ronda: jornada primero en HTML, horas absolutas, acciones completas y contador de próximas", async () => {
  const s = await seed();
  const r = await s.send("/ronda");
  assert.equal(r.html, true);
  checkView(r, "/ronda");
  assert.match(r.text, /^<b>🩺 Ronda 14\/12 · 11:45<\/b>\n16 abiertas · 📋 1 sin paciente$/m);
  // Vencidas: las 4 contadas; se ven 2 de pacientes (las más antiguas), el resto se cuenta; la sin vincular se rotula.
  assert.match(r.text, /<b>🔴 Vencidas · 4<\/b> · 1 sin vincular\nantes de las <b>08:00<\/b> · Cama 2 · MLC · ECG de control\nantes de las <b>10:00<\/b> · Cama 2 · MLC · Repetir gasometría arterial\ny 1 más → Vencidas/);
  // Próximas: ventana de 120 min, 3 acciones completas (la multilínea con todas sus líneas) y el contador.
  assert.match(
    r.text,
    /<b>⏰ Próximas · hasta las 13:45<\/b>\nantes de las <b>12:00<\/b> · Cama 1 · JRM · Ajustar esquema de insulina\n   si la glucometría pasa de 300 mg\/dL\n   y lo autoriza el residente\na las <b>12:30<\/b> · Cama 1 · JRM · Glucometría capilar antes del almuerzo\na las <b>13:00<\/b> · Cama 2 · MLC · Control de potasio sérico; si K &gt; 5\.5 mEq\/L &amp; ECG alterado, avisar &lt;ya&gt;\ny 2 más hasta las 13:45 → Con hora\nDespués: 1 más tarde hoy · 1 otro día/,
  );
  assert.doesNotMatch(r.text, /\bera\b|hace \d/);
  // Botones: sin números sueltos; pacientes con su total; las de «Cama 1» no suman a JRM.
  const labels = r.keyboard.flat().map((b) => b.text);
  for (const l of ["🔴 08:00 c2 MLC", "🔴 10:00 c2 MLC", "12:00 c1 JRM", "12:30 c1 JRM", "13:00 c2 MLC"]) assert.ok(labels.includes(l), l);
  for (const l of ["Vencidas 4", "Con hora 7", "Sin hora 4", "⏸ En espera 1", "⚠️ Sin vincular 2"]) assert.ok(labels.includes(l), l);
  for (const l of ["🛏 1 JRM (5)", "🛏 2 MLC (4)", "🛏 3 ARP (3)", "🛏 4 GHI (0)"]) assert.ok(labels.includes(l), l);
  assert.ok(!labels.some((l) => /DEF/.test(l)), "un egresado no tiene botón en la ronda");
  const mini = r.keyboard.flat().find((b) => b.web_app);
  assert.equal(mini?.web_app?.url, MINI);
});

test("F1-2 · la clasificación es una partición y coincide con /ronda_anterior", async () => {
  const s = await seed();
  const { loadBoard } = await import("../src/f1Flow");
  const b = await loadBoard(CHAT, s.h.deps);
  assert.deepEqual(
    { all: b.all.length, v: b.vencidas.length, hoy: b.hoy.length, prox: b.proximas.length, tarde: b.masTarde.length, otro: b.otroDia.length, sin: b.sinHora.length, esp: b.espera.length, unl: b.sinVincular.length },
    { all: 16, v: 4, hoy: 6, prox: 5, tarde: 1, otro: 1, sin: 4, esp: 1, unl: 2 },
  );
  const old = await s.send("/ronda_anterior");
  assert.match(old.text, /^📌 15 pendientes · 🔴 4 vencidas · ⏰ 6 con hora hoy · ⏸ 1 en espera$/m);
  assert.equal(old.html, undefined, "/ronda_anterior queda en texto plano, sin cambios");
});

test("F1-3 · /pacientes: censo por ingreso; el egresado va aparte, con su última cama, y no se atribuye a quien ocupa la cama", async () => {
  const s = await seed();
  const c = await s.send("/pacientes");
  checkView(c, "/pacientes");
  assert.match(c.text, /^<b>Cama 1 · JRM<\/b> · 4 pend\. · ⏸ 1\n⏰ antes de las <b>12:00<\/b> \+1 · 📅 1 · 🕐 1$/m);
  assert.match(c.text, /^<b>Cama 2 · MLC<\/b> · 4 pend\.\n🔴 3 desde 08:00 · ⏰ a las <b>13:00<\/b>$/m);
  assert.match(c.text, /^<b>Cama 4 · GHI<\/b> · sin pendientes$/m);
  assert.match(c.text, /^<b>⚠️ Sin vincular \(no se atribuyen a la cama\)<\/b> · 2 pend\.\n🔴 1 desde 07\/12 00:30 · 🕐 1$/m);
  assert.match(c.text, /^<b>🏁 DEF · egresado \(última cama 4\)<\/b> · 1 pend\.\n🕐 1$/m);
  assert.ok(c.keyboard.flat().some((b) => b.text === "🏁 Egresados 1" && b.callback_data === "p:L:0:"));
  const old = await s.send("/pacientes_anterior");
  assert.match(old.text, /^🛏 Pacientes activos · 4/);
});

test("F1-4 · /ronda 1 abre la ficha rápida: datos, diagnósticos, certeza, registros desde ayer y pendientes", async () => {
  const s = await seed();
  const f = await s.send("/ronda 1");
  checkView(f, "ficha");
  assert.match(f.text, /^<b>🛏 Cama 1 · JRM<\/b> · 58 años · día 4\nMedicina Interna · Sala B · ingreso del 11\/12$/m);
  assert.match(f.text, /<b>🩺 Diagnósticos consignados · 2<\/b>\n1\. Neumonía adquirida en la comunidad\n2\. Diabetes mellitus tipo 2 descompensada/);
  assert.match(f.text, /💭 Sospecha \(Dr, 13\/12\): broncoaspiración como origen de la neumonía/);
  assert.match(f.text, /<b>📁 Antecedentes:<\/b> DM2 en metformina\. Niega alergias medicamentosas\./);
  assert.match(f.text, /<b>🗒 Registros desde ayer 07:00 · 3<\/b>\n🩺 14\/12 08:10 \(pase\) Tos menos productiva; SatO2 94 % al aire ambiente\n🧪 14\/12 06:00 \(resultado\) Glucometría 286 mg\/dL\ny 1 más → 📈 Evolución/);
  assert.match(f.text, /<b>📋 Pendientes · 4<\/b> · ⏸ 1 en espera\n⏰ antes de las <b>12:00<\/b>: Ajustar esquema de insulina\n   si la glucometría pasa de 300 mg\/dL\n   y lo autoriza el residente\n⏰ a las <b>12:30<\/b>: Glucometría capilar antes del almuerzo/);
  // La tarea vieja «Cama 1» se menciona, pero no se atribuye a JRM ni suma a sus pendientes.
  assert.match(f.text, /⚠️ 1 tarea sin vincular anotada como «Cama 1»: no se atribuye a este ingreso \(está en ⚠️ Sin vincular\)/);
  const labels = f.keyboard.flat().map((b) => b.text);
  for (const l of ["🧪 Resultados 2", "💊 Indicaciones 1", "📈 Evolución", "📋 Pendientes 5", "📝 Anotar", "✏️ Editar ficha", "◀ 4 GHI", "🗂 Ronda", "2 MLC ▶"]) assert.ok(labels.includes(l), l);
  assert.equal(f.keyboard.flat().find((b) => b.web_app)?.web_app?.url, `${MINI}?ficha=${s.ep.jrm}`);
  // Equivalentes: por siglas y «cama 1».
  assert.match((await s.send("/ronda JRM")).text, /^<b>🛏 Cama 1 · JRM<\/b>/);
  assert.match((await s.send("/ronda cama 1")).text, /^<b>🛏 Cama 1 · JRM<\/b>/);
  // La cama 4 es de GHI: nunca abre a DEF (egresado).
  const g = await s.send("/ronda 4");
  assert.match(g.text, /^<b>🛏 Cama 4 · GHI<\/b>/);
  assert.match(g.text, /<b>📋 Pendientes · 0<\/b>/);
  assert.match(g.text, /⚠️ 1 tarea sin vincular anotada como «Cama 4»: no se atribuye a este ingreso/);
  assert.match((await s.send("/ronda 99")).text, /No hay un ingreso activo en la cama «99»/);
});

test("F1-5 · subpantallas: resultados, indicaciones, evolución por día y pendientes, con regreso a la ficha", async () => {
  const s = await seed();
  const f = await s.send("/ronda 1");
  const res = await s.press(f.id, s.btnOf(f, "🧪 Resultados 2"));
  checkView(res, "resultados");
  assert.match(res.text, /<b>🧪 Resultados · Cama 1 · JRM<\/b>\n2 registrados en este ingreso\. Tal como se anotaron: no se interpretan valores\.\n\n<b>Hoy 14\/12<\/b>\n🧪 06:00 \(resultado\) Glucometría 286 mg\/dL\n\n<b>12\/12<\/b>\n🧪 07:00 \(resultado\) Leucocitos 14 500\/µL/);
  const back = await s.press(f.id, s.btnOf(res, "⬅ Cama 1 · JRM"));
  assert.match(back.text, /^<b>🛏 Cama 1 · JRM<\/b>/);
  const ind = await s.press(f.id, s.btnOf(back, "💊 Indicaciones 1"));
  assert.match(ind.text, /💊 09:00 \(pase\) Ceftriaxona 1 g IV cada 24 h/);
  const evo = await s.press(f.id, s.btnOf(await s.press(f.id, s.btnOf(ind, "⬅ Cama 1 · JRM")), "📈 Evolución"));
  checkView(evo, "evolución");
  assert.match(evo.text, /<b>📈 Evolución · Cama 1 · JRM<\/b>\n<b>Hoy 14\/12<\/b> · día 4 de internación · 7 registros/);
  assert.match(evo.text, /🩺 08:10 \(pase\) Tos menos productiva/);
  assert.match(evo.text, /📋 09:00 pendiente anotado: Ajustar esquema de insulina\n   si la glucometría pasa de 300 mg\/dL/);
  const ayer = await s.press(f.id, s.btnOf(evo, "◀ 13/12"));
  assert.match(ayer.text, /<b>13\/12<\/b> · día 3 de internación · 1 registro\n\n💭 09:00 \(pase\) Sospecha \(Dr\): broncoaspiración/);
  const pend = await s.press(f.id, `v:P:${s.ep.jrm}`);
  checkView(pend, "pendientes");
  assert.match(pend.text, /<b>📋 Pendientes · Cama 1 · JRM<\/b>\n4 pendientes · ⏸ 1 en espera\n\n1\. antes de las <b>12:00<\/b> · Ajustar esquema de insulina/);
  assert.match(pend.text, /4\. No iniciar metformina hasta valorar función renal\n5\. ⏸ Reportar hemocultivos x2 del 12\/12 · desde 09:00 · sin seguimiento/);
  assert.match(pend.text, /⚠️ 1 tarea anotada solo como «Cama 1» o «JRM», sin vincular: no se atribuye a JRM\. Está en ⚠️ Sin vincular\./);
  const labels = pend.keyboard.flat().map((b) => b.text);
  assert.deepEqual(labels.slice(0, 5), ["1 · 12:00", "2 · 12:30", "3 · mañ. 09:00", "4 · sin hora", "5 · ⏸"]);
  assert.ok(labels.includes("➕ Pendiente"));
  // Navegación entre pacientes en el mismo mensaje.
  const next = await s.press(f.id, s.btnOf(await s.press(f.id, `f:f:${s.ep.jrm}:`), "2 MLC ▶"));
  assert.match(next.text, /^<b>🛏 Cama 2 · MLC<\/b>/);
  assert.equal(s.h.tg.sent.length, 1, "solo /ronda 1 envió un mensaje: el resto fue edición del mismo");
});

test("F1-6 · ✓ Hecha desde Próximas vuelve a /ronda con la franja y ↩ Deshacer; desde Pendientes vuelve a Pendientes", async () => {
  const s = await seed();
  const r = await s.send("/ronda");
  const card = await s.press(r.id, s.btnOf(r, "12:00 c1 JRM"));
  assert.match(card.text, /JRM · cama 1/);
  assert.ok(card.keyboard.flat().some((b) => b.text === "⬅ Volver" && b.callback_data === "v:a:1"));
  const after = await s.press(r.id, s.btnOf(card, "✓ Hecha"));
  checkView(after, "regreso");
  assert.match(after.text, /^✓ Hecha: JRM · cama 1 · Ajustar esquema de insulina\nsi la glucometría pasa de 300 mg\/dL\ny lo autoriza el residente\n\n<b>🩺 Ronda/);
  assert.match(after.text, /15 abiertas · ✅ 1 hecha hoy/);
  assert.ok(after.keyboard.flat().some((b) => b.text === "🛏 1 JRM (4)"));
  const undo = await s.press(r.id, s.btnOf(after, "↩ Deshacer"));
  assert.match(undo.text, /16 abiertas/);
  assert.equal((await s.h.deps.repo.getTask(s.ids.A1!))!.status, "pendiente");

  const p = await s.press(r.id, `v:P:${s.ep.mlc}`);
  const t = await s.press(r.id, s.btnOf(p, "1 · 08:00"));
  const done = await s.press(r.id, s.btnOf(t, "✓ Hecha"));
  assert.match(done.text, /^✓ Hecha: MLC · cama 2 · ECG de control\n\n<b>📋 Pendientes · Cama 2 · MLC<\/b>\n3 pendientes/);
});

test("F1-7 · 📝 Anotar desde la ficha guarda en ese ingreso; si el ingreso dejó de estar activo, no guarda ni reasigna", async () => {
  const s = await seed();
  const f = await s.send("/ronda 3");
  const menu = await s.press(f.id, s.btnOf(f, "📝 Anotar"));
  assert.match(menu.text, /^📝 Anotar en <b>Cama 3 · ARP<\/b> · abierto en Ronda MD el 11\/12/);
  await s.press(f.id, s.btnOf(menu, "🩺 Dato clínico del pase"));
  const ask = s.h.tg.sent.at(-1)!;
  assert.equal(ask.opts?.forceReply !== undefined, true);
  assert.match(ask.text, /^✏️ 🩺 Dato clínico del pase para Cama 3 · ARP · abierto en Ronda MD el 11\/12\.\nRespondé a ESTE mensaje/);
  await handleUpdate(replyTo(ask.id, "Melena nueva a las 11:30; avisar al residente", s.h.clock.now), s.h.deps);
  const saved = await s.h.deps.repo.listEntries(s.ep.arp);
  assert.deepEqual(saved.map((x) => [x.kind, x.source, x.text]), [["clinico", "pase", "Melena nueva a las 11:30; avisar al residente"]]);
  const fresh = s.screen(f.id);
  assert.match(fresh.text, /^✓ Anotado en ARP: 🩺 Dato clínico del pase\n\n<b>🛏 Cama 3 · ARP<\/b>/);
  assert.match(fresh.text, /🩺 14\/12 11:45 \(pase\) Melena nueva a las 11:30; avisar al residente/);

  // Pedido abierto → ARP egresa → otro paciente ocupa la cama 3 → la respuesta no se guarda en ninguno.
  await s.press(f.id, `f:n:${s.ep.arp}:`);
  await s.press(f.id, `f:w:${s.ep.arp}:r`);
  const ask2 = s.h.tg.sent.at(-1)!;
  assert.ok(await s.h.deps.repo.discharge(s.ep.arp, s.h.clock.now));
  const other = await s.h.deps.repo.createPatient(CHAT, "XYZ", "3", s.h.clock.now);
  assert.ok(other.ok);
  const late = replyTo(ask2.id, "Hb 6.8 g/dL", s.h.clock.now);
  const tasksBefore = s.h.raw.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number };
  await handleUpdate(late, s.h.deps);
  assert.match(s.h.tg.sent.at(-1)!.text, /^⚠️ No guardé tu texto: el ingreso de ARP \(última cama 3\) ya no está activo\. Tu mensaje queda en el chat; no lo asigno a quien ocupe hoy esa cama\./);
  assert.equal((await s.h.deps.repo.listEntries(s.ep.arp)).length, 1);
  assert.equal((await s.h.deps.repo.listEntries(other.episode.id)).length, 0);
  assert.equal((s.h.raw.prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number }).n, tasksBefore.n);
  // Desde una ficha vieja de un ingreso egresado, Anotar no se ofrece ni se acepta.
  const old = await s.press(f.id, `f:f:${s.ep.arp}:`);
  assert.match(old.text, /🏁 Egresado el 14\/12 · última cama 3: solo lectura\./);
  assert.ok(!old.keyboard.flat().some((b) => b.text === "📝 Anotar"));
  await s.press(f.id, `f:w:${s.ep.arp}:c`);
  assert.equal(s.h.tg.answers.at(-1), "Este ingreso ya no está activo: no se anota en él.");
});

test("F1-8 · recorrido de todos los botones: vistas válidas, toda tarea abierta alcanzable y ningún dato modificado", async () => {
  const s = await seed();
  const snapshot = () =>
    JSON.stringify(
      ["tasks", "entries", "episodes", "patients", "notes", "task_events", "reminders", "patient_prompts", "bed_assignments", "record_events"].map((t) => s.h.raw.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()),
    );
  const before = snapshot();
  const aiCalls = (s.h.deps.ai as FakeAi).calls;
  const reached = new Set<number>();
  let views = 0;
  const SAFE = /^(v:|f:[friek]:|t:v:|p:[vL]:|k:v:)/;
  for (const start of ["/ronda", "/pacientes", "/ronda 1"]) {
    const first = await s.send(start);
    const seen = new Set<string>();
    const queue = first.keyboard.flat().map((b) => b.callback_data);
    checkView(first, start);
    while (queue.length) {
      const data = queue.shift()!;
      if (seen.has(data) || !SAFE.test(data)) continue;
      seen.add(data);
      if (data.startsWith("t:v:")) reached.add(Number(data.split(":")[2]));
      const v = await s.press(first.id, data);
      checkView(v, data);
      views++;
      for (const b of v.keyboard.flat()) queue.push(b.callback_data);
    }
  }
  const open = (s.h.raw.prepare("SELECT id FROM tasks WHERE status != 'hecha' ORDER BY id").all() as { id: number }[]).map((x) => x.id);
  assert.deepEqual([...reached].sort((a, b) => a - b), open, "cada tarea abierta se abre con algún botón");
  assert.ok(views > 40, `vistas recorridas: ${views}`);
  assert.equal(snapshot(), before, "navegar no modifica ningún dato");
  assert.equal((s.h.deps.ai as FakeAi).calls, aiCalls, "F1 no usa IA");
});

test("F1-9 · RONDA_UI=anterior devuelve /ronda y /pacientes a las pantallas de v0.6.2", async () => {
  const s = await seed();
  s.h.deps.config.rondaUi = "anterior";
  const r = await s.send("/ronda");
  assert.match(r.text, /^🩺 Ronda · 11:45\n/);
  assert.equal(r.html, undefined);
  assert.match((await s.send("/pacientes")).text, /^🛏 Pacientes activos · 4/);
  const { makeDeps: workerDeps } = await import("../src/index");
  const base = { TELEGRAM_BOT_TOKEN: "x", ALLOWED_USER_ID: "1" } as unknown as Parameters<typeof workerDeps>[0];
  assert.equal(workerDeps(base).config.rondaUi, "f1");
  assert.equal(workerDeps({ ...base, RONDA_UI: "anterior" }).config.rondaUi, "anterior");
});

test("F1-10 · volumen: 12 pacientes y 70 abiertas; vistas globales paginadas sin perder ninguna", async () => {
  const s = await seed({ mini: false });
  for (let i = 5; i <= 12; i++) await s.h.deps.repo.createPatient(CHAT, `P${i}`, String(i), NOW);
  const eps = (s.h.raw.prepare("SELECT id FROM episodes WHERE status = 'activo'").all() as { id: number }[]).map((x) => x.id);
  for (let k = 0; k < 54; k++) {
    const ep = eps[k % eps.length]!;
    const due = k % 3 === 0 ? `2026-12-14T${String(18 + (k % 5)).padStart(2, "0")}:${String((k * 7) % 60).padStart(2, "0")}:00.000Z` : null;
    s.h.raw
      .prepare(`INSERT INTO tasks (chat_id, category, action, status, priority, due_time, due_kind, due_at, created_at, updated_at, episode_id) VALUES (?, 'encargo', ?, 'pendiente', 'P3', ?, 'a_las', ?, ?, ?, ?)`)
      .run(CHAT, `Tarea de volumen ${k + 1}: control y registro completo en el expediente`, due ? "12:00" : null, due, NOW.toISOString(), NOW.toISOString(), ep);
  }
  const r = await s.send("/ronda");
  checkView(r, "/ronda volumen");
  assert.match(r.text, /^70 abiertas/m);
  const patientRows = r.keyboard.filter((row) => row.every((b) => b.callback_data.startsWith("f:f:")));
  assert.equal(patientRows.length, 3, "12 pacientes en 3 filas de 4");
  assert.ok(patientRows.flat().every((b) => !b.text.startsWith("🛏")));
  assert.ok(!r.keyboard.flat().some((b) => b.web_app), "sin Mini App configurada no hay botón");
  for (const k of ["S", "H"]) {
    const ids = new Set<string>();
    let page = await s.press(r.id, `v:${k}:1`);
    const total = Number(/· (\d+)<\/b>/.exec(page.text)![1]);
    for (let guard = 0; guard < 30; guard++) {
      checkView(page, `v:${k}`);
      page.keyboard.flat().filter((b) => b.callback_data.startsWith("t:v:")).forEach((b) => ids.add(b.callback_data));
      const next = page.keyboard.flat().find((b) => b.text.endsWith("▶"));
      if (!next) break;
      page = await s.press(r.id, next.callback_data);
    }
    assert.equal(ids.size, total, `vista ${k}: todas con botón`);
  }
});

test("F1-11 · piezas puras: plazos, día de internación, páginas y serialización a Telegram", async () => {
  assert.equal(dueHtml("antes de las 12:00"), "antes de las <b>12:00</b>");
  assert.equal(dueHtml("a las 08:20 · 08/12"), "a las <b>08:20</b> del 08/12");
  assert.equal(dueHtml("antes de las 09:00 · mañana"), "mañana antes de las <b>09:00</b>");
  assert.equal(dueHtml("antes del alta"), "antes del alta");
  assert.equal(dayOfStay("11/12", NOW, "America/Tegucigalpa"), 4);
  assert.equal(dayOfStay("29/12", NOW, "America/Tegucigalpa"), 351, "una fecha futura sin año es del año anterior");
  assert.equal(dayOfStay("15/12/2026", NOW, "America/Tegucigalpa"), null, "una fecha futura con año no da día");
  assert.equal(dayOfStay("ayer", NOW, "America/Tegucigalpa"), null);
  const pages = paginate(Array.from({ length: 13 }, (_, i) => i), () => 10, 6);
  assert.deepEqual(pages.map((p) => p.length), [6, 6, 1]);
  assert.deepEqual(paginate([1, 2, 3], () => 2000, 6, 3300).map((p) => p.length), [1, 1, 1], "el presupuesto de caracteres también corta páginas");
  // Serialización: parse_mode HTML y botón web_app sin callback_data.
  const bodies: Record<string, unknown>[] = [];
  const tg = new HttpTelegramClient("t", (async (_u: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({ ok: true, result: { message_id: 1 } });
  }) as typeof fetch);
  const kb = [[{ text: "📱 Mini App", callback_data: "f:m:0:", web_app: { url: MINI } }, { text: "🗂 Ronda", callback_data: "v:a:1" }]];
  await tg.sendMessage(CHAT, "<b>x</b>", { keyboard: kb, html: true });
  await tg.editMessage(CHAT, 1, "<b>x</b>", kb, undefined, { html: true });
  await tg.editMessage(CHAT, 1, "plano", kb);
  for (const b of bodies.slice(0, 2)) {
    assert.equal(b.parse_mode, "HTML");
    assert.deepEqual((b.reply_markup as { inline_keyboard: unknown[][] }).inline_keyboard[0], [{ text: "📱 Mini App", web_app: { url: MINI } }, { text: "🗂 Ronda", callback_data: "v:a:1" }]);
  }
  assert.equal(bodies[2]!.parse_mode, undefined);
  // La vista pura no depende de la base.
  const view = rondaF1(classify({ model: { generatedAt: NOW.toISOString(), timeZone: "America/Tegucigalpa", summary: { activePatients: 0, patientsWithTasks: 0, pending: 0, waiting: 0, overdue: 0, dueToday: 0, doneToday: 0, general: 0, unlinked: 0, draftUndecided: 0, inbox: 0 }, overdue: [], upcoming: [], patients: [], quiet: [], discharged: [], waiting: [], general: [], unlinked: [] }, episodes: [], discharged: new Map(), dischargedCount: 0 }));
  assert.match(view.text, /No hay pacientes activos ni pendientes abiertos\. Ingresá uno con \/nuevo ABC 5\./);
});

// ───────────── Guardia nocturna: la ventana de próximas cruza la medianoche ─────────────

/** Un paciente y tareas con plazo en hora local de Honduras (UTC−6), a partir de `now`. */
async function guardia(now: Date, dues: [string, string | null][]) {
  const h = makeDeps(new FakeAi({}), now);
  const r = await h.deps.repo.createPatient(CHAT, "JRM", "1", now);
  assert.ok(r.ok);
  for (const [action, at] of dues) {
    h.raw
      .prepare(
        `INSERT INTO tasks (chat_id, patient, category, action, status, priority, due_time, due_kind, due_at, created_at, updated_at, episode_id)
         VALUES (?, 'JRM', 'encargo', ?, 'pendiente', 'P3', ?, ?, ?, ?, ?, ?)`,
      )
      .run(CHAT, action, at ? localHm(at) : null, at ? "a_las" : null, at, now.toISOString(), now.toISOString(), r.episode.id);
  }
  const send = async (text: string) => {
    await handleUpdate(textUpdate(text, h.clock.now), h.deps);
    const m = h.tg.sent.at(-1)!;
    return { text: m.text, keyboard: m.opts?.keyboard ?? [], html: m.opts?.html };
  };
  return { h, send, episodeId: r.episode.id };
}
const localHm = (iso: string) => new Date(Date.parse(iso) - 6 * 3600000).toISOString().slice(11, 16);
/** Hora local de Honduras → ISO UTC. */
const hn = (local: string) => new Date(`${local}:00-06:00`).toISOString();
const proximasOf = (text: string) => text.split("\n").slice(text.split("\n").findIndex((l) => l.startsWith("<b>⏰ Próximas")) + 1).join("\n").split("\n<b>")[0]!.split("\n").filter((l) => l && !l.startsWith("Después:"));

test("F1-12 · guardia 23:30: la ventana de 120 min incluye las de mañana, con su fecha, sin duplicar ni perder", async () => {
  const now = new Date(hn("2026-12-14T23:30"));
  const g = await guardia(now, [
    ["Vencida 23:00", hn("2026-12-14T23:00")],
    ["Antibiótico 23:50", hn("2026-12-14T23:50")],
    ["Glucometría 00:15", hn("2026-12-15T00:15")],
    ["Control de signos 01:30", hn("2026-12-15T01:30")],
    ["Fuera de ventana 01:31", hn("2026-12-15T01:31")],
    ["Rx de mañana 09:00", hn("2026-12-15T09:00")],
    ["Sin hora", null],
  ]);
  const r = await g.send("/ronda");
  checkView(r, "/ronda 23:30");
  assert.match(r.text, /<b>⏰ Próximas · hasta las 01:30<\/b>/);
  assert.doesNotMatch(r.text, /Nada con hora hasta las/);
  const prox = proximasOf(r.text);
  assert.equal(prox.length, 3, prox.join("\n"));
  assert.match(prox[0]!, /<b>23:50<\/b> · .*Antibiótico 23:50/);
  assert.match(prox[1]!, /^mañana a las <b>00:15<\/b> · .*Glucometría 00:15/, "conserva la fecha explícita");
  assert.match(prox[2]!, /^mañana a las <b>01:30<\/b> · .*Control de signos/, "el límite de 120 min es inclusivo");
  assert.doesNotMatch(r.text, /Fuera de ventana/);
  assert.match(r.text, /^Después: 2 otro día$/m, "01:31 y 09:00 quedan para después, sin contar las de la ventana");
  assert.doesNotMatch(r.text, /más tarde hoy/);
  const flat = r.keyboard.flat().map((b) => b.text);
  assert.ok(flat.includes("Vencidas 1") && flat.includes("Con hora 5") && flat.includes("Sin hora 1"), flat.join(" | "));
  assert.ok(flat.some((b) => /^mañ\. 00:15 /.test(b)), `botón con fecha: ${flat.join(" | ")}`);
  assert.match(r.text, /^7 abiertas/m);
  // Censo: la siguiente de mañana dentro de la ventana se ve con su hora y fecha.
  const c = await g.send("/pacientes");
  checkView(c, "/pacientes 23:30");
  assert.match(c.text, /🔴 1 desde 23:00 · ⏰ a las <b>23:50<\/b> · 📅 mañana a las <b>00:15<\/b> \+3 · 🕐 1/);
  // Ficha: la de las 00:15 aparece entre los próximos pendientes.
  const f = await g.send("/ronda 1");
  checkView(f, "ficha 23:30");
  assert.match(f.text, /🔴 a las <b>23:00<\/b>: Vencida 23:00\n⏰ a las <b>23:50<\/b>: Antibiótico 23:50\ny 2 más con hora hoy o en las próximas 2 h/);
});

test("F1-13 · guardia de fin de año y de fin de mes: la ventana cruza el cambio de año y de mes", async () => {
  const anio = await guardia(new Date(hn("2026-12-31T23:30")), [
    ["Año nuevo 00:10", hn("2027-01-01T00:10")],
    ["Año nuevo 01:29", hn("2027-01-01T01:29")],
    ["Año nuevo 02:00", hn("2027-01-01T02:00")],
  ]);
  const r = await anio.send("/ronda");
  checkView(r, "/ronda 31/12");
  const prox = proximasOf(r.text);
  assert.equal(prox.length, 2, prox.join("\n"));
  assert.match(prox[0]!, /^mañana a las <b>00:10<\/b>/);
  assert.match(prox[1]!, /^mañana a las <b>01:29<\/b>/);
  assert.match(r.text, /^Después: 1 otro día$/m);

  const mes = await guardia(new Date(hn("2026-11-30T22:45")), [["Primero de mes 00:30", hn("2026-12-01T00:30")]]);
  const m = await mes.send("/ronda");
  assert.match(proximasOf(m.text)[0]!, /^mañana a las <b>00:30<\/b> · .*Primero de mes/);
  assert.doesNotMatch(m.text, /Después:/);
});

test("F1-14 · guardia con muchas tareas: 3 completas + contador, en orden, sin repetirlas en otro grupo", async () => {
  const now = new Date(hn("2026-12-14T23:10"));
  const dues = ["23:20", "23:40", "23:59", "2026-12-15T00:00", "2026-12-15T00:30", "2026-12-15T01:10", "2026-12-15T01:11"];
  const g = await guardia(now, dues.map((d, i) => [`Tarea ${i + 1}`, hn(d.includes("T") ? d : `2026-12-14T${d}`)] as [string, string]));
  const r = await g.send("/ronda");
  checkView(r, "/ronda 23:10");
  assert.match(r.text, /<b>⏰ Próximas · hasta las 01:10<\/b>/);
  const prox = proximasOf(r.text);
  assert.deepEqual(prox.slice(0, 3).map((l) => /Tarea (\d)/.exec(l)![1]), ["1", "2", "3"]);
  assert.equal(prox[3], "y 3 más hasta las 01:10 → Con hora", "00:00, 00:30 y 01:10 cuentan en la ventana");
  assert.match(r.text, /^Después: 1 otro día$/m, "solo 01:11 queda fuera");
  // Con hora lista las 7 una sola vez.
  const tasks = (s: string) => [...s.matchAll(/Tarea (\d)/g)].map((m) => m[1]);
  const kb = r.keyboard.flat().find((b) => b.text === "Con hora 7");
  assert.ok(kb);
  const id = g.h.tg.sent.at(-1)!.id;
  const seen: string[] = [];
  let data: string | undefined = kb.callback_data;
  for (let guard = 0; data && guard < 5; guard++) {
    await handleUpdate(callback(data, id), g.h.deps);
    const e = g.h.tg.edits.at(-1)!;
    seen.push(...tasks(e.text).map(String));
    data = (e.keyboard ?? []).flat().find((b) => b.text.endsWith("▶"))?.callback_data;
  }
  assert.deepEqual(seen, ["1", "2", "3", "4", "5", "6", "7"], "Con hora: cada una una sola vez, en orden");
});

test("F1-15 · día de internación: solo fechas calendario existentes; si no, se conserva el dato sin calcular", async () => {
  const tz = "America/Tegucigalpa";
  const at = (s: string) => new Date(hn(s));
  const now = at("2026-12-15T10:00");
  for (const bad of ["31/11", "31/11/2026", "30/02", "29/02/2026", "29/02/2025", "00/12", "32/12", "15/13", "15/00", "1/1/202", "15/12/2027", "16/12/2026", "12-12", "12/12/26/1"])
    assert.equal(dayOfStay(bad, now, tz), null, `«${bad}» no da día`);
  assert.equal(dayOfStay("30/11", now, tz), 16);
  assert.equal(dayOfStay("15/12", now, tz), 1);
  assert.equal(dayOfStay("15/12/26", now, tz), 1);
  assert.equal(dayOfStay("31/12", now, tz), 350, "sin año y futura: la del año anterior");
  // Bisiestos: 2028 sí, 2100 no.
  assert.equal(dayOfStay("29/02/2028", at("2028-03-01T08:00"), tz), 2);
  assert.equal(dayOfStay("29/02", at("2028-03-01T08:00"), tz), 2);
  assert.equal(dayOfStay("29/02", at("2029-03-01T08:00"), tz), 367, "sin año: el último 29/02 que existió (2028)");
  assert.equal(dayOfStay("29/02", at("2030-03-01T08:00"), tz), null, "sin año y sin bisiesto en el año actual ni el anterior: no se calcula");
  assert.equal(dayOfStay("29/02/2100", at("2100-03-01T08:00"), tz), null);
  // Cambio de año con la hora local (00:30 del 01/01 en Honduras).
  assert.equal(dayOfStay("31/12", at("2027-01-01T00:30"), tz), 2);
  // En la ficha: dato original, sin «día N».
  const g = await guardia(now, []);
  await g.h.deps.repo.setRecordField(g.episodeId, "admitted_on", "31/11", now);
  const f = await g.send("/ronda 1");
  assert.match(f.text, /ingreso del 31\/11/);
  assert.doesNotMatch(f.text, /día \d+/);
  await g.h.deps.repo.setRecordField(g.episodeId, "admitted_on", "30/11", now);
  assert.match((await g.send("/ronda 1")).text, /día 16/);
});

test("Pase · orden oral, anotaciones separadas, corte explícito y resultado tardío", async () => {
  const s = await seed();
  const f = await s.send("/ronda 1");
  const open = s.btnOf(f, /Presentar en el pase/);
  const add = async (arg:string,text:string) => {
    await s.press(f.id, `f:w:${s.ep.jrm}:${arg}`);
    await handleUpdate(replyTo(s.h.tg.sent.at(-1)!.id,text,s.h.clock.now),s.h.deps);
  };
  await add("a","Refiere menos tos");
  await add("x","Hallazgo de examen");
  await add("r","Sodio: 139 mmol/L");
  const first = await s.press(f.id, open);
  const order = ["CAMA 1", "58 años", "Día hospitalario 4", "Diagnósticos", "I. Anamnesis", "Refiere menos tos", "II. Examen físico", "Hallazgo de examen", "III. Novedades", "IV. Pendientes"];
  let pos=-1;
  for(const word of order) {
    const next=first.text.indexOf(word);
    assert.ok(next>pos,word+" en "+first.text);
    pos=next;
  }
  assert.doesNotMatch(first.text,/reclamar hemograma/);
  const done=s.btnOf(first,/Marcar presentado/);
  const oral=await s.press(f.id,s.btnOf(first,"Guion oral"));
  assert.match(oral.text,/Refiere menos tos/);
  const repo=s.h.deps.repo;
  assert.equal(await repo.lastRound(s.ep.jrm),null);
  await add("i","Revisar con el equipo");
  await s.press(f.id,done);
  assert.equal(await repo.lastRound(s.ep.jrm),null);
  const updated=await s.press(f.id,open);
  const revised=s.btnOf(updated,/Marcar presentado/);
  await s.press(f.id,revised);
  assert.ok(await repo.lastRound(s.ep.jrm));
  await s.press(f.id,revised);
  assert.equal((await repo.recordEvents(s.ep.jrm)).filter(x=>x.field==="pase_presentado").length,1);
  s.h.clock.now=new Date("2026-12-15T14:00:00Z");
  await repo.insertEntry({chatId:CHAT,episodeId:s.ep.jrm,kind:"resultado",source:"expediente",text:"Panel <A> & B negativo",observedAt:NOW,noteId:null},s.h.clock.now);
  await add("r","Sodio: 140 mmol/L");
  const next=await s.press(f.id,open);
  assert.match(next.text,/Seguimiento/);
  assert.match(next.text,/140 mmol\/L.*Previo 139 mmol\/L/);
  assert.match(next.text,/Panel <A> & B negativo/);
  assert.doesNotMatch(next.text,/Refiere menos tos|Hallazgo de examen|Glucometría 286/);
  const {pase}=await import("../src/pase");
  const {loadBoard}=await import("../src/f1Flow");
  const v=pase({board:await loadBoard(CHAT,s.h.deps),episode:(await repo.getEpisode(s.ep.jrm))!,entries:await repo.listEntries(s.ep.jrm)},await repo.lastRound(s.ep.jrm));
  assert.match(v.rich,/<table bordered compact>/);
  assert.match(v.rich,/Panel &lt;A&gt; &amp; B negativo/);
  assert.match(v.rich,/expediente/);
});

test("Pase · un botón antiguo no salta al nuevo ocupante ni registra un egresado",async()=>{
  const s=await seed();
  const f=await s.send("/ronda 4");
  const repo=s.h.deps.repo;
  assert.equal(await repo.markRound(CHAT,s.ep.def,0,NOW),false);
  assert.equal(await repo.markRound(CHAT+1,s.ep.ghi,0,NOW),false);
  await s.press(f.id,`f:s:${s.ep.def}:`);
  assert.equal(await repo.lastRound(s.ep.ghi),null);
  assert.doesNotMatch(s.screen(f.id).text,/Primer pase/);
});

test("Pase · Telegram usa rich_message y ante rechazo conserva el texto y botones",async()=>{
  const calls:any[]=[];
  const tg=new HttpTelegramClient("fake",async(_url,init)=>{
    calls.push(JSON.parse(String(init?.body)));
    return calls.length===1 ? Response.json({ok:false,description:"bad rich format"},{status:400}):Response.json({ok:true,result:true});
  });
  await tg.editMessage(CHAT,1,"Texto íntegro",[[{text:"Ficha",callback_data:"f:f:1:"}]],undefined,{rich:"<h2>Prueba</h2>"});
  assert.equal(calls[0].rich_message.html,"<h2>Prueba</h2>");
  assert.equal(calls[0].text,undefined);
  assert.equal(calls[1].text,"Texto íntegro");
  assert.deepEqual(calls[0].reply_markup,calls[1].reply_markup);
});

test("Pase · páginas con identidad y diagnósticos, texto íntegro y corte al final", async () => {
  const s=await seed();
  const repo=s.h.deps.repo;
  for(let i=0;i<9;i++) await repo.insertEntry({
    chatId:CHAT, episodeId:s.ep.jrm, kind:"clinico",section:"examen",source:"propio",
    text:"Dato "+i+" "+ "x".repeat(920),observedAt:NOW,noteId:null
  },NOW);
  const f=await s.send("/ronda 1");
  let v=await s.press(f.id,s.btnOf(f,/Presentar en el pase/));
  const seen:string[]=[];
  for(let i=0;i<20;i++) {
    checkView(v,"pase "+i);
    assert.match(v.text,/CAMA 1 · JRM/);
    assert.match(v.text,/Día hospitalario 4/);
    assert.match(v.text,/Neumonía adquirida/);
    seen.push(v.text);
    if(!v.keyboard.flat().some(x=>x.text.includes("Siguiente"))) break;
    assert.ok(!v.keyboard.flat().some(x=>x.text.includes("Marcar presentado")));
    v=await s.press(f.id,s.btnOf(v,/Siguiente/));
  }
  assert.ok(seen.length>2 && seen.length<20);
  assert.ok(s.btnOf(v,/Marcar presentado/));
  for(let i=0;i<9;i++) assert.equal(seen.filter(x=>x.includes("Dato "+i+" "+"x".repeat(920))).length,1);
});

test("Pase · fuentes separadas, nueva unidad y resultados libres en un mismo minuto",async()=>{
  const s=await seed();
  const repo=s.h.deps.repo;
  const add=(text:string,source:"propio"|"expediente"|"resultado",at:Date)=>repo.insertEntry({
    chatId:CHAT,episodeId:s.ep.jrm,kind:"resultado",source,text,observedAt:at,noteId:null
  },at);
  const prev=await add("Ejemplo: 2 mg/L","propio",NOW);
  assert.ok(await repo.markRound(CHAT,s.ep.jrm,prev,NOW));
  const time=new Date(NOW.getTime()+60000);
  await add("Ejemplo: 3 g/L","expediente",time);
  await add("Texto A","resultado",time);
  await add("Texto B","propio",time);
  await add("Texto C","expediente",time);
  const f=await s.send("/ronda 1");
  const v=await s.press(f.id,s.btnOf(f,/Presentar en el pase/));
  assert.doesNotMatch(v.text,/2 mg\/L/);
  assert.match(v.text,/3 g\/L .*expediente/);
  assert.match(v.text,/resultado\nTexto A/);
  assert.match(v.text,/propio\nTexto B/);
  assert.match(v.text,/expediente\nTexto C/);
});
