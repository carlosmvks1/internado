/**
 * v0.4.1 · Casos de borde de la gestión temporal (investigación de la v0.4, ahora permanentes).
 * Cada prueba fija el comportamiento esperado; las que documentan un riesgo aceptado lo dicen.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleUpdate } from "../src/bot";
import type { Reminder, Task } from "../src/db";
import { runScheduled } from "../src/index";
import { runBatch } from "../src/process";
import { dispatchReminders, reportFailures, syncReminders } from "../src/reminders";
import { TelegramApiError } from "../src/telegram";
import { CHAT, FakeAi, callback, makeDeps, makeDepsWithFichas, task, textUpdate } from "./helpers";

const T0 = new Date("2026-12-05T13:00:00Z"); // 07:00 en Tegucigalpa (UTC−6)
type Ctx = ReturnType<typeof makeDeps>;
const rows = (c: Ctx, id: number) =>
  c.raw.prepare("SELECT * FROM reminders WHERE task_id = ? ORDER BY id").all(id) as unknown as Reminder[];
const states = (c: Ctx, id: number) => rows(c, id).map((x) => `${x.kind}:${x.status}`);
const msgs = (c: Ctx) => c.tg.sent.filter((s) => /^(⏰|🔴|🔔)/.test(s.text));
const reports = (c: Ctx) => c.tg.sent.filter((s) => s.text.startsWith("⚠️ No pude entregarte"));
async function tick(c: Ctx, iso: string) {
  c.clock.now = new Date(iso);
  return dispatchReminders(c.deps);
}

/** Nota → /procesar → Agregar. Devuelve la tarea y el ítem del borrador. */
async function withTask(aiTask: Record<string, unknown>, noteText: string, noteAt = T0) {
  const c = makeDepsWithFichas(new FakeAi({ tasks: [task(1, aiTask)], no_action: [] }), noteAt);
  await handleUpdate(textUpdate(noteText, noteAt), c.deps);
  await handleUpdate(textUpdate("/procesar"), c.deps);
  const b = c.queue.at(-1)!;
  await runBatch(b, c.deps);
  const items = await c.deps.repo.listItems(b);
  for (const it of items) if (it.mark === "review") await handleUpdate(callback(`d:t:${it.id}`), c.deps);
  await handleUpdate(callback(`d:s:${b}`), c.deps);
  const [t] = await c.deps.repo.listTasks(CHAT, ["pendiente", "en_espera", "hecha"]);
  return { c, t: t as Task, item: items[0]! };
}
const rx = { patient: "A", action: "Rx", category: "imagen", due_time: "11:00", due_kind: "antes_de" };

/** Inserta un aviso a mano (p. ej. uno creado por la v0.4 antes de desplegar la v0.4.1). */
function rawReminder(c: Ctx, t: Task, kind: string, anchor: string, fireAt: string) {
  c.raw
    .prepare(`INSERT INTO reminders (task_id, chat_id, kind, anchor, fire_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(t.id, t.chat_id, kind, anchor, fireAt, T0.toISOString());
}

/** Telegram que se puede "apagar". */
function switchableTelegram(c: Ctx, err: () => Error = () => new Error("fetch failed")) {
  const state = { down: false };
  const orig = c.tg.sendMessage.bind(c.tg);
  c.tg.sendMessage = async (chat, text, opts) => {
    if (state.down) throw err();
    return orig(chat, text, opts);
  };
  return state;
}

// ───────────── 1. Pospuestos y vencimiento ─────────────

test("E1a · +15 min a las 10:45 cae justo al vencer: un solo mensaje a las 11:00", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  await tick(c, "2026-12-05T16:45:00Z");
  const due = rows(c, t.id).find((r) => r.kind === "due")!;
  await handleUpdate(callback(`r:z:${due.id}:15`, 99, "x"), c.deps);
  assert.equal(c.tg.answers.at(-1), "⏰ Al vencer: 11:00");
  assert.match(c.tg.edits.at(-1)!.text, /⏰ Te aviso al vencer, el 05\/12 11:00 \(hoy\)/);
  assert.equal((await tick(c, "2026-12-05T17:00:00Z")).sent, 1);
  await tick(c, "2026-12-05T17:05:00Z");
  assert.deepEqual(msgs(c).map((m) => m.text.split(" · ")[0]), ["⏰ En 15 min", "🔴 Vencida"]);
  assert.equal((await c.deps.repo.getTask(t.id))!.due_at, "2026-12-05T17:00:00.000Z", "el plazo no cambia");
});

test("E1b · +15 min a las 10:50 (11:05, 5 min tras vencer): se une a la vencida", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  await tick(c, "2026-12-05T16:45:00Z");
  const due = rows(c, t.id).find((r) => r.kind === "due")!;
  c.clock.now = new Date("2026-12-05T16:50:00Z");
  await handleUpdate(callback(`r:z:${due.id}:15`, 99, "x"), c.deps);
  await tick(c, "2026-12-05T17:00:00Z");
  await tick(c, "2026-12-05T17:05:00Z");
  assert.equal(msgs(c).length, 2, "aviso previo + vencida, sin un tercero a las 11:05");
});

test("E1c · posponer a propósito después del vencimiento se respeta", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  await tick(c, "2026-12-05T16:45:00Z");
  // +1 h desde el aviso previo: 11:45, lejos de la vencida → llegan las dos.
  const due = rows(c, t.id).find((r) => r.kind === "due")!;
  await handleUpdate(callback(`r:z:${due.id}:60`, 99, "x"), c.deps);
  await tick(c, "2026-12-05T17:00:00Z");
  assert.equal((await tick(c, "2026-12-05T17:45:00Z")).sent, 1);
  // +15 min desde el mensaje de vencida: llega a las 12:00.
  const last = rows(c, t.id).filter((r) => r.kind === "snooze").at(-1)!;
  await handleUpdate(callback(`r:z:${last.id}:15`, 99, "x"), c.deps);
  assert.equal((await tick(c, "2026-12-05T18:00:00Z")).sent, 1);
  assert.deepEqual(
    msgs(c).map((m) => m.text.split("\n")[0]),
    ["⏰ En 15 min · A · cama 90 · Rx", "🔴 Vencida · A · cama 90 · Rx", "🔴 Vencida · A · cama 90 · Rx", "🔴 Vencida · A · cama 90 · Rx"],
  );
  assert.match(msgs(c).at(-1)!.text, /\(aviso pospuesto\)/);
});

test("E1d · avisos de la v0.4 ya programados juntos (vencida 11:00 + pospuesto 11:01): llega uno", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  rawReminder(c, t, "snooze", `due:${t.due_at}`, "2026-12-05T17:01:00.000Z");
  const r = await tick(c, "2026-12-05T17:02:00Z");
  assert.equal(r.sent, 1);
  assert.equal(r.merged, 1);
  assert.deepEqual(states(c, t.id), ["due:cancelled", "overdue:sent", "snooze:cancelled"]);
});

test("E1e · un aviso previo une otros previos cercanos, pero nunca cancela el de vencida", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  rawReminder(c, t, "snooze", `due:${t.due_at}`, "2026-12-05T16:56:00.000Z");
  c.raw.prepare("UPDATE reminders SET fire_at = '2026-12-05T16:56:00.000Z' WHERE kind = 'due'").run();
  const r = await tick(c, "2026-12-05T16:56:00Z");
  assert.equal(r.sent, 1);
  assert.equal(r.merged, 1);
  assert.deepEqual(states(c, t.id), ["due:sent", "overdue:scheduled", "snooze:cancelled"]);
  assert.equal((await tick(c, "2026-12-05T17:00:00Z")).sent, 1, "la vencida llega igual");
});

// ───────────── 2. Completar mientras se envía (riesgo aceptado) ─────────────

test("E2 · Hecha entre la reserva y el envío: ese aviso llega igual; los demás se cancelan (aceptado)", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  c.clock.now = new Date("2026-12-05T16:45:00Z");
  const orig = c.tg.sendMessage.bind(c.tg);
  let raced = false;
  c.tg.sendMessage = async (chat, text, opts) => {
    if (!raced && /^⏰/.test(text)) {
      raced = true;
      await handleUpdate(callback(`t:h:${t.id}`), c.deps);
    }
    return orig(chat, text, opts);
  };
  assert.equal((await dispatchReminders(c.deps)).sent, 1);
  assert.deepEqual(states(c, t.id), ["due:sent", "overdue:cancelled"]);
  await tick(c, "2026-12-05T17:00:00Z");
  assert.equal(msgs(c).length, 1);
});

// ───────────── 3. Envío y registro separados ─────────────

test("E3a · Telegram acepta pero D1 no registra: no se reenvía al minuto; queda 'enviando'", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  const repo = c.deps.repo;
  const orig = repo.finishReminder.bind(repo);
  repo.finishReminder = async (...a) => {
    if (a[1] === "sent") throw new Error("D1 no disponible");
    return orig(...a);
  };
  const r = await tick(c, "2026-12-05T16:45:00Z");
  assert.deepEqual([r.sent, r.retried, r.unrecorded], [1, 0, 1]);
  assert.equal(rows(c, t.id).find((x) => x.kind === "due")!.status, "sending");
  await tick(c, "2026-12-05T16:46:00Z");
  await tick(c, "2026-12-05T16:49:00Z");
  assert.equal(msgs(c).length, 1, "sin reintento prematuro");
  // Límite documentado: pasados 5 min se da por perdido y puede repetirse una vez.
  repo.finishReminder = orig;
  const late = await tick(c, "2026-12-05T16:51:00Z");
  assert.equal(late.requeued, 1);
  assert.equal(msgs(c).length, 2);
});

test("E3b · un fallo pasajero de D1 al registrar se reintenta en el momento", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  const repo = c.deps.repo;
  const orig = repo.finishReminder.bind(repo);
  let failures = 1;
  repo.finishReminder = async (...a) => {
    if (a[1] === "sent" && failures-- > 0) throw new Error("D1 ocupado");
    return orig(...a);
  };
  const r = await tick(c, "2026-12-05T16:45:00Z");
  assert.deepEqual([r.sent, r.unrecorded], [1, 0]);
  assert.equal(rows(c, t.id).find((x) => x.kind === "due")!.status, "sent");
});

test("E3c · Worker cortado tras enviar: reenvío a los 5 min (riesgo F5 aceptado)", async () => {
  const { c, t } = await withTask({ ...rx, due_time: "11:30" }, "A Rx antes 11:30");
  c.clock.now = new Date("2026-12-05T17:15:00Z");
  const due = rows(c, t.id).find((r) => r.kind === "due")!;
  await c.deps.repo.claimReminder(due.id, c.clock.now);
  await c.tg.sendMessage(CHAT, "⏰ En 15 min · (enviado antes de cortarse)");
  await tick(c, "2026-12-05T17:21:00Z");
  assert.equal(msgs(c).length, 2);
});

test("E3d · si el plazo venció antes del rescate, el aviso previo no se duplica", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  c.clock.now = new Date("2026-12-05T16:58:00Z");
  const due = rows(c, t.id).find((r) => r.kind === "due")!;
  await c.deps.repo.claimReminder(due.id, c.clock.now);
  const r = await tick(c, "2026-12-05T17:04:00Z");
  assert.deepEqual([r.requeued, r.cancelled, r.sent], [1, 1, 1]);
  assert.deepEqual(msgs(c).map((m) => m.text.split(" · ")[0]), ["🔴 Vencida"]);
});

// ───────────── 4. Caídas de Telegram ─────────────

test("E4a · Telegram caído: reintentos espaciados durante horas; luego 'failed' y aviso al volver", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  const tg = switchableTelegram(c, () => new TelegramApiError("sendMessage", 502, "Bad Gateway"));
  tg.down = true;
  const attempts: string[] = [];
  for (let m = 0; m <= 6 * 60; m++) {
    const now = new Date(Date.parse("2026-12-05T16:45:00Z") + m * 60000);
    const r = await tick(c, now.toISOString());
    if (r.retried || r.failed || r.cancelled) attempts.push(now.toISOString().slice(11, 16));
  }
  // Aviso previo: 10:45, 10:46, 10:48, 10:53; el siguiente sería tras vencer → se descarta.
  // Vencida: 11:00, 11:01, 11:03, 11:08, 11:18, 11:33, 12:03 y luego cada hora hasta ~6 h.
  assert.deepEqual(attempts, [
    "16:45", "16:46", "16:48", "16:53",
    "17:00", "17:01", "17:03", "17:08", "17:18", "17:33", "18:03", "19:03", "20:03", "21:03", "22:03",
  ]);
  const [due, overdue] = rows(c, t.id);
  assert.equal(due!.status, "cancelled", "el previo perdió su utilidad al vencer");
  assert.equal(overdue!.status, "failed");
  assert.equal(overdue!.attempts, 11);
  assert.equal(overdue!.original_fire_at, "2026-12-05T17:00:00.000Z");
  assert.match(overdue!.last_error!, /502/);

  // Telegram vuelve: el mantenimiento (o el próximo envío) cuenta lo que se perdió, una sola vez.
  tg.down = false;
  c.clock.now = new Date("2026-12-05T22:15:00Z");
  await runScheduled("*/15 * * * *", c.deps);
  assert.equal(reports(c).length, 1);
  assert.match(reports(c)[0]!.text, /^⚠️ No pude entregarte este aviso:\n• A · cama 90 · Rx \(vencida, 05\/12 11:00 \(hoy\)\)$/);
  assert.deepEqual(reports(c)[0]!.opts!.keyboard!.flat().map((b) => b.text), ["📋 Ver pendientes"]);
  await runScheduled("*/15 * * * *", c.deps);
  assert.equal(reports(c).length, 1, "no se repite");
});

test("E4b · recuperación a los 10 min: llega con el texto de retraso y la hora original", async () => {
  const { c } = await withTask(rx, "A Rx antes 11");
  const tg = switchableTelegram(c);
  tg.down = true;
  for (const m of ["17:00", "17:01", "17:03", "17:08"]) await tick(c, `2026-12-05T${m}:00Z`);
  tg.down = false;
  assert.equal((await tick(c, "2026-12-05T17:18:00Z")).sent, 1);
  assert.match(msgs(c).at(-1)!.text, /\(llega con retraso: debía llegarte el 05\/12 11:00 \(hoy\)\)$/);
});

test("E4c · un 429 respeta el retry_after de Telegram", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  c.tg.failNext = [new TelegramApiError("sendMessage", 429, "Too Many Requests: retry after 600", 600)];
  assert.equal((await tick(c, "2026-12-05T17:00:00Z")).retried, 1);
  assert.equal(rows(c, t.id).find((r) => r.kind === "overdue")!.fire_at, "2026-12-05T17:10:00.000Z");
});

test("E4d · errores permanentes (400/403) fallan enseguida; 5xx y red se reintentan", async () => {
  for (const [err, expected] of [
    [new TelegramApiError("sendMessage", 403, "Forbidden: bot was blocked by the user"), "failed"],
    [new TelegramApiError("sendMessage", 400, "Bad Request: chat not found"), "failed"],
    [new TelegramApiError("sendMessage", 500, "Internal Server Error"), "scheduled"],
    [new Error("fetch failed"), "scheduled"],
  ] as const) {
    const { c, t } = await withTask(rx, "A Rx antes 11");
    c.tg.failNext = [err];
    await tick(c, "2026-12-05T17:00:00Z");
    assert.equal(rows(c, t.id).find((r) => r.kind === "overdue")!.status, expected, err.message);
  }
});

test("E4e · fallidos de tareas ya hechas no se informan; el informe se reintenta si falla", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  c.tg.failNext = [new TelegramApiError("sendMessage", 403, "Forbidden")];
  await tick(c, "2026-12-05T17:00:00Z");
  c.tg.failNext = [new Error("fetch failed")];
  assert.equal(await reportFailures(c.deps), 0, "Telegram sigue caído: queda para después");
  assert.equal(rows(c, t.id).find((r) => r.kind === "overdue")!.reported_at, null);
  await handleUpdate(callback(`t:h:${t.id}`), c.deps);
  assert.equal(await reportFailures(c.deps), 0);
  assert.equal(reports(c).length, 0, "ya está hecha: no hace falta avisar");
  assert.ok(rows(c, t.id).find((r) => r.kind === "overdue")!.reported_at);
});

test("E4f · caída de 3 h con varias tareas: al volver, vencidas y seguimiento, sin previos inútiles", async () => {
  const c = makeDepsWithFichas(
    new FakeAi({
      tasks: [
        task(1, { ...rx, action: "Solicitar Rx" }),
        task(2, { patient: "B", action: "Tomar BH", category: "laboratorio", due_time: "09:00", due_kind: "antes_de", source_notes: [2] }),
        task(3, { patient: "C", action: "Llevar hemocultivo", category: "laboratorio", status: "en_espera", source_notes: [3] }),
      ],
      no_action: [],
    }),
    T0,
  );
  for (const n of ["A Rx antes 11", "B BH antes 9", "C hemocultivo ya solicitado esperar"]) await handleUpdate(textUpdate(n, T0), c.deps);
  await handleUpdate(textUpdate("/procesar"), c.deps);
  await runBatch(c.queue[0]!, c.deps);
  await handleUpdate(callback(`d:s:${c.queue[0]}`), c.deps);
  const wait = (await c.deps.repo.listTasks(CHAT, ["en_espera"]))[0]!;
  await handleUpdate(callback(`t:n:${wait.id}:60`), c.deps);
  const r = await tick(c, "2026-12-05T20:00:00Z");
  assert.deepEqual([r.sent, r.cancelled], [3, 2]);
  assert.ok(msgs(c).every((m) => /llega con retraso/.test(m.text)));
});

test("E4g · más de 50 avisos vencidos: se reparten entre minutos sin perder ninguno", async () => {
  const c = makeDepsWithFichas(new FakeAi({}), T0);
  for (let i = 0; i < 60; i++) {
    c.raw
      .prepare(
        `INSERT INTO tasks (chat_id, category, action, status, priority, due_time, due_kind, due_at, created_at, updated_at)
         VALUES (?, 'laboratorio', ?, 'pendiente', 'P2', '11:00', 'antes_de', '2026-12-05T17:00:00.000Z', ?, ?)`,
      )
      .run(CHAT, `t${i}`, T0.toISOString(), T0.toISOString());
  }
  for (const { id } of c.raw.prepare("SELECT id FROM tasks").all() as { id: number }[]) await syncReminders(id, c.deps);
  for (const m of ["00", "01", "02"]) await tick(c, `2026-12-05T20:${m}:00Z`);
  const left = c.raw.prepare("SELECT COUNT(*) AS n FROM reminders WHERE status = 'scheduled'").get() as { n: number };
  assert.equal(left.n, 0);
  assert.equal(msgs(c).length, 60, "una vencida por tarea");
});

// ───────────── 5. Medianoche ─────────────

test("E5a · nota 23:50 'antes 00:30' → mañana 00:30, con ⚠️ para confirmar (se conserva)", async () => {
  const at = new Date("2026-12-06T05:50:00Z");
  const { item } = await withTask({ action: "SV", category: "evaluacion", due_time: "00:30", due_kind: "antes_de" }, "A SV antes 00:30", at);
  assert.equal(item.due_at, "2026-12-06T06:30:00.000Z");
  assert.equal(item.mark, "review");
  assert.ok(item.alerts.some((a) => /Plazo interpretado para mañana 00:30/.test(a)));
});

test("E5b · nota 11:20 'antes 11' (hora ya pasada) → mañana con ⚠️", async () => {
  const at = new Date("2026-12-05T17:20:00Z");
  const { item } = await withTask(rx, "A Rx antes 11", at);
  assert.equal(item.due_at, "2026-12-06T17:00:00.000Z");
  assert.equal(item.mark, "review");
});

test("E5c · plazo 00:10 anotado a las 23:00 → aviso previo 23:55 del día anterior", async () => {
  const at = new Date("2026-12-06T05:00:00Z");
  const { c, t } = await withTask({ action: "SV", category: "evaluacion", due_time: "00:10", due_kind: "antes_de" }, "A SV antes 00:10", at);
  assert.deepEqual(rows(c, t.id).map((r) => `${r.kind}@${r.fire_at}`), [
    "due@2026-12-06T05:55:00.000Z",
    "overdue@2026-12-06T06:10:00.000Z",
  ]);
  await tick(c, "2026-12-06T05:55:00Z");
  assert.match(msgs(c)[0]!.text, /^⏰ En 15 min · A · cama 90 · SV\nantes de las 00:10 · mañana$/);
});

test("E5d · 'Próximas 7:00' a las 00:30 → hoy 07:00 (no pasado mañana), con fecha en la confirmación", async () => {
  const at = new Date("2026-12-06T06:30:00Z"); // 00:30 del 6
  const { c, t } = await withTask({ action: "hemocultivo", category: "laboratorio", status: "en_espera" }, "A hemocultivo esperar", at);
  await handleUpdate(callback(`t:n:${t.id}:m`), c.deps);
  assert.equal(rows(c, t.id).find((r) => r.kind === "followup")!.fire_at, "2026-12-06T13:00:00.000Z");
  assert.equal(c.tg.answers.at(-1), "🔔 Te aviso el 06/12 07:00 (hoy)");
  // v0.4.2 (UX 2.0): vuelve al tablero; la fecha se ve en la franja y en la línea de la tarea.
  assert.match(c.tg.edits.at(-1)!.text, /^🔔 Te aviso el 06\/12 07:00 \(hoy\): A · cama 90 · hemocultivo\n[\s\S]*⏸ En espera · 🔔 06\/12 07:00 \(hoy\)/);
  // A las 08:00 ya pasaron: las próximas son mañana.
  c.clock.now = new Date("2026-12-06T14:00:00Z");
  await handleUpdate(callback(`t:n:${t.id}:m`), c.deps);
  assert.equal(c.tg.answers.at(-1), "🔔 Te aviso el 07/12 07:00 (mañana)");
});

// ───────────── 6. Tareas antiguas y reapertura ─────────────

test("E6a · tarea anterior a la v0.4 (hora sin fecha): editarla no inventa avisos", async () => {
  const c = makeDepsWithFichas(new FakeAi({}), new Date("2026-12-07T20:00:00Z"));
  c.raw
    .prepare(
      `INSERT INTO tasks (chat_id, category, action, status, priority, due_time, due_kind, created_at, updated_at)
       VALUES (?, 'imagen', 'Rx', 'pendiente', 'P2', '11:00', 'antes_de', '2026-12-05T13:00:00Z', '2026-12-05T13:00:00Z')`,
    )
    .run(CHAT);
  const id = (c.raw.prepare("SELECT id FROM tasks").get() as { id: number }).id;
  await handleUpdate(callback(`t:p:${id}:P1`), c.deps);
  await handleUpdate(callback(`t:w:${id}`), c.deps);
  await handleUpdate(callback(`t:r:${id}`), c.deps);
  await tick(c, "2026-12-07T20:05:00Z");
  assert.equal(rows(c, id).length, 0);
});

test("E6b · reabrir después del plazo: una vencida sin el confuso 'atrasado'", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  await handleUpdate(callback(`t:h:${t.id}`), c.deps);
  c.clock.now = new Date("2026-12-06T15:00:00Z");
  await handleUpdate(callback(`t:r:${t.id}`), c.deps);
  await tick(c, "2026-12-06T15:01:00Z");
  assert.equal(msgs(c).length, 1);
  assert.equal(msgs(c)[0]!.text, "🔴 Vencida · A · cama 90 · Rx\nera antes de las 11:00 · ayer");
});

test("E6c · vencida fallida: no se reenvía al editar, sí al reabrir (una vez)", async () => {
  const { c, t } = await withTask(rx, "A Rx antes 11");
  c.tg.failNext = [new TelegramApiError("sendMessage", 403, "Forbidden")];
  await tick(c, "2026-12-05T17:00:00Z");
  assert.deepEqual(states(c, t.id), ["due:cancelled", "overdue:failed"]);
  await handleUpdate(callback(`t:p:${t.id}:P1`), c.deps); // cambiar prioridad
  await tick(c, "2026-12-05T17:02:00Z");
  assert.equal(msgs(c).length, 0, "editar no lo reprograma");
  await handleUpdate(callback(`t:h:${t.id}`), c.deps);
  c.clock.now = new Date("2026-12-05T17:05:00Z");
  await handleUpdate(callback(`t:r:${t.id}`), c.deps);
  await handleUpdate(callback(`t:r:${t.id}`), c.deps); // toque repetido
  await tick(c, "2026-12-05T17:06:00Z");
  assert.deepEqual(states(c, t.id), ["due:cancelled", "overdue:failed", "overdue:sent"]);
  assert.equal(msgs(c).length, 1);
  assert.doesNotMatch(msgs(c)[0]!.text, /retraso/);
  await handleUpdate(callback(`t:h:${t.id}`), c.deps);
  await handleUpdate(callback(`t:r:${t.id}`), c.deps);
  await tick(c, "2026-12-05T17:10:00Z");
  assert.equal(msgs(c).length, 1, "ya enviada: reabrir otra vez no la repite");
});
