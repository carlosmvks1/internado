/** v0.6 · /ronda: modelo puro, vista de Telegram y recorrido con el bot. Datos ficticios; sin IA real. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Task } from "../src/db";
import { handleUpdate } from "../src/bot";
import { runBatch } from "../src/process";
import type { EpisodeView } from "../src/patients";
import { buildRonda, loadRonda, rondaView, type RondaInput } from "../src/ronda";
import { CHAT, FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const TZ = "America/Tegucigalpa";
// 10:00 en Tegucigalpa (UTC−6).
const NOW = new Date("2027-02-15T16:00:00Z");

let nextId = 1;
const T = (x: Partial<Task>): Task => ({
  id: nextId++, episode_id: null, patient_label: null, chat_id: 42, depends_on: null, created_at: "2027-02-15T13:00:00Z",
  updated_at: "2027-02-15T13:00:00Z", completed_at: null, notes: [], patient: null, category: "logistica", action: "Tarea",
  status: "pendiente", priority: "normal" as Task["priority"], due_time: null, due_kind: null, due_text: null, due_at: null, ...x,
});
const E = (id: number, alias: string, bed: string | null): EpisodeView =>
  ({ id, alias, bed, status: "activo", chat_id: 42, patient_id: id, service: null, ward: null, age: null, weight: null, bsa: null,
     admitted_on: null, diagnoses: null, opened_at: "2027-02-15T12:00:00Z", discharged_at: null, updated_at: "", sex: null, background: null }) as EpisodeView;
const input = (x: Partial<RondaInput>): RondaInput => ({
  now: NOW, timeZone: TZ, episodes: [], tasks: [], doneToday: 0, followups: new Map(), waitingSince: new Map(), draftUndecided: 0, inbox: 0, ...x,
});

test("R1 · solo los plazos anotados: sin hora no entra en «por horario»; con texto se muestra tal cual", () => {
  const m = buildRonda(input({
    episodes: [E(1, "ABC", "1")],
    tasks: [
      T({ episode_id: 1, action: "Sin plazo" }),
      T({ episode_id: 1, action: "Con texto", due_text: "antes del alta" }),
      T({ episode_id: 1, action: "Con hora", due_time: "11:00", due_kind: "antes_de", due_at: "2027-02-15T17:00:00Z" }),
    ],
  }));
  assert.deepEqual([...m.overdue, ...m.upcoming].map((r) => r.action), ["Con hora"]);
  const text = rondaView(m).text;
  assert.match(text, /Con texto/);
  assert.match(text, /antes de las 11:00 \(en 1 h\)/);
  assert.ok(!/Sin plazo\s*\n\s*⏰/.test(text));
});

test("R2 · zona horaria de Honduras: «hoy» es el día local, no el UTC", () => {
  const late = T({ action: "23:30 local de hoy", due_time: "23:30", due_kind: "antes_de", due_at: "2027-02-16T05:30:00Z" });
  const tomorrow = T({ action: "00:30 local de mañana", due_time: "00:30", due_kind: "antes_de", due_at: "2027-02-16T06:30:00Z" });
  const m = buildRonda(input({ tasks: [late, tomorrow] }));
  assert.deepEqual(m.upcoming.map((r) => r.action), ["23:30 local de hoy"]);
  assert.equal(m.summary.dueToday, 1);
});

test("R3 · vencidas primero (la más antigua), luego próximas; sin prioridad clínica", () => {
  const m = buildRonda(input({
    tasks: [
      T({ action: "Próxima 12", due_time: "12:00", due_at: "2027-02-15T18:00:00Z" }),
      T({ action: "Vencida 9", due_time: "09:00", due_at: "2027-02-15T15:00:00Z" }),
      T({ action: "Vencida 8", due_time: "08:00", due_at: "2027-02-15T14:00:00Z" }),
      T({ action: "Próxima 11", due_time: "11:00", due_at: "2027-02-15T17:00:00Z" }),
    ],
  }));
  assert.deepEqual(m.overdue.map((r) => r.action), ["Vencida 8", "Vencida 9"]);
  assert.deepEqual(m.upcoming.map((r) => r.action), ["Próxima 11", "Próxima 12"]);
  assert.match(rondaView(m).text, /no por prioridad clínica/);
});

test("R4 · en espera ≠ hecha: sigue abierta, aparte, y no cuenta como resuelta", () => {
  const w = T({ episode_id: 1, action: "IC a nefrología", status: "en_espera" });
  const m = buildRonda(input({
    episodes: [E(1, "DEF", "2")],
    tasks: [w],
    doneToday: 0,
    waitingSince: new Map([[w.id, "2027-02-15T14:40:00Z"]]),
    followups: new Map([[w.id, new Date("2027-02-15T16:40:00Z")]]),
  }));
  assert.equal(m.summary.waiting, 1);
  assert.equal(m.summary.pending, 0);
  assert.equal(m.summary.doneToday, 0);
  assert.deepEqual(m.waiting.map((r) => r.action), ["IC a nefrología"]);
  const text = rondaView(m).text;
  assert.match(text, /desde 08:40 · 🔔 15\/02 10:40 \(hoy\)/);
  assert.match(text, /siguen abiertas hasta marcarlas ✓ Hecha/);
});

test("R5 · cama reutilizada: el nuevo ocupante no hereda; lo del egresado y lo anotado solo con cama quedan aparte", () => {
  const m = buildRonda(input({
    episodes: [E(7, "STU", "5")],
    tasks: [
      T({ episode_id: 5, patient_label: "MNO · egresado", patient: "MNO", action: "Llevar resumen de egreso" }),
      T({ episode_id: null, patient: "cama 5", action: "Pedir BH" }),
    ],
  }));
  assert.deepEqual(m.quiet.map((q) => q.alias), ["STU"]);
  assert.deepEqual(m.patients, []);
  assert.deepEqual(m.discharged.map((r) => r.who), ["MNO · egresado"]);
  assert.deepEqual(m.unlinked.map((r) => r.written), ["cama 5"]);
  assert.match(m.unlinked[0]!.who!, /^⚠️ Sin vincular «cama 5» · anotada \d\d\/\d\d$/);
  assert.match(rondaView(m).text, /No las atribuyo a quien ocupa hoy esa cama/);
});

test("R6 · generales: solo las tareas sin paciente; agrupación por cama en orden de cama", () => {
  const m = buildRonda(input({
    episodes: [E(1, "ABC", "1"), E(2, "DEF", "2")],
    tasks: [T({ action: "Caso clínico" }), T({ episode_id: 2, action: "B" }), T({ episode_id: 1, action: "A" })],
  }));
  assert.deepEqual(m.general.map((r) => r.action), ["Caso clínico"]);
  assert.deepEqual(m.patients.map((p) => p.alias), ["ABC", "DEF"]);
  // Numeración estable: por cama y después las generales.
  assert.deepEqual([...m.patients.flatMap((p) => p.pending), ...m.general].map((r) => r.n), [1, 2, 3]);
});

test("R7 · el modelo es JSON (reutilizable desde la Mini App) y determinista", () => {
  const i = input({ episodes: [E(1, "ABC", "1")], tasks: [T({ episode_id: 1, action: "A", due_time: "11:00", due_at: "2027-02-15T17:00:00Z" })] });
  const a = buildRonda(i);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  assert.deepEqual(buildRonda(i), a);
});

test("R8 · muchas tareas: el mensaje entra en Telegram (4096) y los botones no pasan de 30", () => {
  const episodes = Array.from({ length: 12 }, (_, i) => E(i + 1, `P${String.fromCharCode(65 + i)}Z`, String(i + 1)));
  const tasks = episodes.flatMap((e) => Array.from({ length: 6 }, (_, k) => T({ episode_id: e.id, action: `Encargo bastante largo número ${k + 1} del paciente` })));
  const v = rondaView(buildRonda(input({ episodes, tasks })));
  assert.ok(v.text.length <= 4096, String(v.text.length));
  assert.ok(v.keyboard.flat().filter((b) => /^\d+$/.test(b.text)).length <= 30);
});

// ───────────── Con el bot ─────────────

async function day() {
  const pieces = [
    { n: 1, patient: "ABC", kind: "encargo", text: "Tomar hemocultivo", quote: "tomar hemocultivo antes de las 10", certainty: null, subject: null, related_to: [], source: "pase",
      category: "laboratorio", status: null, due_time: "10:00", due_kind: "antes_de", due_text: null, depends_on: null, source_notes: [1], doubt: null },
    { n: 2, patient: "DEF", kind: "encargo", text: "Solicitar USG renal", quote: "pedir USG renal", certainty: null, subject: null, related_to: [], source: "pase",
      category: "imagen", status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [2], doubt: null },
  ];
  const ai = new FakeAi({ pieces, no_action: [] });
  const c = makeDeps(ai, new Date("2027-02-15T12:30:00Z"));
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);
  await send("/nuevo ABC 1");
  await send("/nuevo DEF 2");
  await send("cama 1 ABC: tomar hemocultivo antes de las 10");
  await send("cama 2 DEF: pedir USG renal");
  await send("/procesar");
  const batch = c.queue.at(-1)!;
  await runBatch(batch, c.deps);
  const last = () => [...c.tg.sent].reverse().find((m) => m.text.includes("🩺 Ronda"));
  return { c, ai, send, batch, last, press: (d: string) => handleUpdate(callback(d, 900), c.deps) };
}

test("R9 · las propuestas del borrador sin guardar no son tareas; /ronda no llama a la IA", async () => {
  const d = await day();
  const calls = d.ai.calls;
  await d.send("/ronda_anterior");
  assert.equal(d.ai.calls, calls, "/ronda no usa IA");
  assert.match(d.last()!.text, /📌 0 pendientes/);
  assert.match(d.last()!.text, /2 propuestas del borrador sin confirmar: todavía no son tareas/);
  await d.press(`d:s:${d.batch}`);
  await d.send("/ronda_anterior");
  assert.match(d.last()!.text, /📌 2 pendientes · ⏰ 1 con hora hoy/);
  assert.ok(!/propuesta/.test(d.last()!.text));
});

test("R10 · desde /ronda: abrir, ✓ Hecha y volver a /ronda actualizada; ⬅ Volver de la ficha regresa a /ronda", async () => {
  const d = await day();
  await d.press(`d:s:${d.batch}`);
  await d.send("/ronda_anterior");
  const kb = d.c.tg.sent.at(-1)!.opts!.keyboard!;
  const first = kb.flat().find((b) => b.text === "1")!;
  assert.match(first.callback_data, /^t:v:\d+::r1$/);
  await d.press(first.callback_data);
  const ficha = d.c.tg.edits.at(-1)!;
  assert.ok(ficha.keyboard!.flat().some((b) => b.callback_data === "v:r:1"), "⬅ Volver lleva a /ronda");
  const done = ficha.keyboard!.flat().find((b) => /Hecha/.test(b.text))!;
  await d.press(done.callback_data);
  const after = d.c.tg.edits.at(-1)!.text;
  assert.match(after, /^✓ Hecha: /);
  assert.match(after, /🩺 Ronda/);
  assert.match(after, /📌 1 pendiente · ✅ 1 hecha hoy/);
  await d.press("v:r:1");
  assert.match(d.c.tg.edits.at(-1)!.text, /^🩺 Ronda/);
});

test("R11 · hechas hoy cuenta el día local: lo completado ayer a las 23:00 (05:00 UTC de hoy) no cuenta", async () => {
  const d = await day();
  await d.press(`d:s:${d.batch}`);
  d.c.raw.prepare("UPDATE tasks SET status = 'hecha', completed_at = '2027-02-15T05:00:00.000Z' WHERE action = 'Solicitar USG renal'").run();
  await d.send("/ronda_anterior");
  assert.ok(!/hecha hoy/.test(d.last()!.text), d.last()!.text);
});

test("R12 · la ronda carga 120 pendientes y cuenta las hechas del día local entre 150 hechas", async () => {
  const { raw, deps } = makeDeps(new FakeAi({ pieces: [], no_action: [] }), NOW);
  const at = NOW.toISOString();
  const insert = raw.prepare(
    `INSERT INTO tasks (chat_id, category, action, status, priority, created_at, updated_at, completed_at)
     VALUES (?, 'logistica', ?, ?, 'P3', ?, ?, ?)`,
  );
  for (let i = 0; i < 150; i++) {
    const completedAt = i < 130 ? "2027-02-15T06:00:00.000Z" : "2027-02-15T05:59:59.999Z";
    insert.run(CHAT, `Hecha ${i + 1}`, "hecha", at, at, completedAt);
  }
  for (let i = 0; i < 120; i++) insert.run(CHAT, `Pendiente ${i + 1}`, "pendiente", at, at, null);

  const loaded = await loadRonda(deps.repo, CHAT, { now: NOW, timeZone: TZ }, async () => null);
  const m = buildRonda(loaded);
  assert.equal(loaded.tasks.length, 120);
  assert.equal(m.summary.pending, 120);
  assert.equal(m.summary.doneToday, 130);
});

test("R13 · una tarea vencida en espera figura por horario y en la sección de espera", () => {
  const late = T({ action: "IC vencida", status: "en_espera", due_time: "08:00", due_at: "2027-02-15T14:00:00Z" });
  const pending = T({ action: "Pendiente vencida", due_time: "09:00", due_at: "2027-02-15T15:00:00Z" });
  const future = T({ status: "en_espera", due_time: "11:00", due_at: "2027-02-15T17:00:00Z" });
  const m = buildRonda(input({ tasks: [pending, future, late] }));
  assert.equal(m.summary.overdue, 2);
  assert.deepEqual(m.overdue.map((r) => r.id), [late.id, pending.id]);
  assert.deepEqual(m.upcoming, []);
  assert.ok(m.waiting.some((r) => r.id === late.id));
  assert.match(rondaView(m).text, /IC vencida · ⏸\n\s+🔴 vencida/);
});
