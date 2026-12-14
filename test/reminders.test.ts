/** v0.4 · Pruebas de aceptación de gestión temporal (docs/v0.4-gestion-temporal.md §9). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleUpdate } from "../src/bot";
import type { Reminder, Task } from "../src/db";
import { runScheduled } from "../src/index";
import { runBatch } from "../src/process";
import { dispatchReminders, syncReminders } from "../src/reminders";
import { TelegramApiError } from "../src/telegram";
import { CHAT, FakeAi, callback, makeDeps, makeDepsWithFichas, task, textUpdate } from "./helpers";

// Reloj base de makeDeps: 2026-12-05T13:00Z = 07:00 en Tegucigalpa (UTC−6).
const T0 = new Date("2026-12-05T13:00:00Z");
const at = (iso: string) => new Date(iso);

type Ctx = ReturnType<typeof makeDeps>;

/** Nota → /procesar → borrador → Agregar. Devuelve la(s) tarea(s) creada(s). */
async function confirmTasks(ctx: Ctx, notes: string[], aiTasks: unknown[], noteAt = T0): Promise<Task[]> {
  (ctx.deps.ai as FakeAi).response = { tasks: aiTasks, no_action: [] };
  for (const n of notes) await handleUpdate(textUpdate(n, noteAt), ctx.deps);
  await handleUpdate(textUpdate("/procesar"), ctx.deps);
  const batchId = ctx.queue.at(-1)!;
  await runBatch(batchId, ctx.deps);
  for (const it of await ctx.deps.repo.listItems(batchId)) {
    if (it.mark === "review") await handleUpdate(callback(`d:t:${it.id}`), ctx.deps);
  }
  await handleUpdate(callback(`d:s:${batchId}`), ctx.deps);
  return ctx.deps.repo.listTasks(CHAT, ["pendiente", "en_espera", "hecha"]);
}

const rxAntes11 = task(1, { patient: "A", action: "Rx tórax", category: "imagen", due_time: "11:00", due_kind: "antes_de" });

async function setup(clock = T0) {
  const ctx = makeDepsWithFichas(new FakeAi({}), clock);
  const [t] = await confirmTasks(ctx, ["A Rx tórax antes 11"], [rxAntes11]);
  return { ...ctx, t: t! };
}

const reminders = (ctx: Ctx, taskId?: number): Reminder[] =>
  ctx.raw
    .prepare(`SELECT * FROM reminders ${taskId ? "WHERE task_id = ?" : ""} ORDER BY id`)
    .all(...(taskId ? [taskId] : [])) as unknown as Reminder[];
const active = (ctx: Ctx, taskId: number) => reminders(ctx, taskId).filter((r) => r.status === "scheduled");
const sentTexts = (ctx: Ctx) => ctx.tg.sent.map((s) => s.text);
const reminderMsgs = (ctx: Ctx) => ctx.tg.sent.filter((s) => /^(⏰|🔴|🔔)/.test(s.text));

async function tick(ctx: Ctx, iso: string) {
  ctx.clock.now = at(iso);
  return dispatchReminders(ctx.deps);
}

test("A1 · nota 07:00 'antes 11' → plazo hoy 11:00 Tegucigalpa (17:00 UTC)", async () => {
  const { t } = await setup();
  assert.equal(t.due_at, "2026-12-05T17:00:00.000Z");
  assert.equal(t.due_time, "11:00");
});

test("A2 · nota 23:30 'a las 6' → mañana 06:00 y la tarea queda ⚠️ para confirmar", async () => {
  const noteAt = at("2026-12-06T05:30:00Z"); // 23:30 local del 5
  const ctx = makeDepsWithFichas(new FakeAi({ tasks: [task(1, { action: "SV", due_time: "06:00", due_kind: "a_las" })], no_action: [] }), noteAt);
  await handleUpdate(textUpdate("A SV a las 6", noteAt), ctx.deps);
  await handleUpdate(textUpdate("/procesar"), ctx.deps);
  await runBatch(ctx.queue[0]!, ctx.deps);
  const [item] = await ctx.deps.repo.listItems(ctx.queue[0]!);
  assert.equal(item!.due_at, "2026-12-06T12:00:00.000Z");
  assert.equal(item!.mark, "review");
  assert.ok(item!.alerts.some((a) => /interpretado para mañana 06:00/.test(a)));
  assert.match(ctx.tg.sent.at(-1)!.text, /a las 06:00 · mañana/);
});

test("A3 · 'mañana' sin hora → sin plazo con hora y sin avisos (no se inventa una hora)", async () => {
  const ctx = makeDepsWithFichas(new FakeAi({}));
  const [t] = await confirmTasks(ctx, ["A IC cardio mañana"], [task(1, { action: "IC cardio", category: "interconsulta", due_text: "mañana" })]);
  assert.equal(t!.due_at, null);
  assert.equal(reminders(ctx).length, 0);
});

test("A4 · al confirmar: recordatorio a −15 min y aviso de vencida al plazo", async () => {
  const ctx = await setup();
  assert.deepEqual(
    active(ctx, ctx.t.id).map((r) => [r.kind, r.fire_at]),
    [
      ["due", "2026-12-05T16:45:00.000Z"],
      ["overdue", "2026-12-05T17:00:00.000Z"],
    ],
  );
});

test("A5 · a la hora se envía un solo aviso, aunque corran dos ejecuciones a la vez", async () => {
  const ctx = await setup();
  ctx.clock.now = at("2026-12-05T16:45:00Z");
  const [a, b] = await Promise.all([dispatchReminders(ctx.deps), dispatchReminders(ctx.deps)]);
  assert.equal(a.sent + b.sent, 1);
  const msgs = reminderMsgs(ctx);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0]!.text, /^⏰ En 15 min · A · cama 90 · Rx tórax\nantes de las 11:00$/);
  assert.deepEqual(msgs[0]!.opts!.keyboard!.flat().map((b) => b.text), ["✓ Hecha", "⏰ +15 min", "⏰ +1 h", "🕐 Cambiar plazo"]);
});

test("A6 · repetir el cron después del envío no reenvía nada", async () => {
  const ctx = await setup();
  await tick(ctx, "2026-12-05T16:45:00Z");
  await tick(ctx, "2026-12-05T16:46:00Z");
  await tick(ctx, "2026-12-05T16:47:00Z");
  assert.equal(reminderMsgs(ctx).length, 1);
});

test("A7 · tarea hecha antes del aviso → avisos cancelados, no se envía nada", async () => {
  const ctx = await setup();
  await handleUpdate(callback(`t:h:${ctx.t.id}`), ctx.deps);
  assert.equal(active(ctx, ctx.t.id).length, 0);
  await tick(ctx, "2026-12-05T16:45:00Z");
  await tick(ctx, "2026-12-05T17:00:00Z");
  assert.equal(reminderMsgs(ctx).length, 0);
});

test("A8 · cambiar el plazo cancela los avisos viejos y programa los nuevos", async () => {
  const ctx = await setup();
  await handleUpdate(callback(`t:f:${ctx.t.id}:d`), ctx.deps); // ✏️ Plazo
  const prompt = ctx.tg.sent.at(-1)!;
  const reply = textUpdate("antes 12");
  await handleUpdate({ ...reply, message: { ...reply.message, reply_to_message: { message_id: prompt.id, date: 0, chat: { id: CHAT, type: "private" as const } } } }, ctx.deps);
  const t = (await ctx.deps.repo.getTask(ctx.t.id))!;
  assert.equal(t.due_at, "2026-12-05T18:00:00.000Z");
  assert.deepEqual(active(ctx, t.id).map((r) => [r.kind, r.fire_at]), [
    ["due", "2026-12-05T17:45:00.000Z"],
    ["overdue", "2026-12-05T18:00:00.000Z"],
  ]);
  assert.equal(reminders(ctx, t.id).filter((r) => r.status === "cancelled").length, 2);
  await tick(ctx, "2026-12-05T16:45:00Z"); // hora del aviso viejo
  assert.equal(reminderMsgs(ctx).length, 0);
});

test("A9 · posponer +15 min mueve solo el aviso: el plazo y el aviso de vencida no cambian (v0.4.1: si coincide con la vencida, se une a ella)", async () => {
  const ctx = await setup();
  await tick(ctx, "2026-12-05T16:45:00Z");
  const msg = reminderMsgs(ctx)[0]!;
  const due = reminders(ctx, ctx.t.id).find((r) => r.kind === "due")!;
  await handleUpdate(callback(`r:z:${due.id}:15`, msg.id, msg.text), ctx.deps);
  const t = (await ctx.deps.repo.getTask(ctx.t.id))!;
  assert.equal(t.due_at, "2026-12-05T17:00:00.000Z", "el plazo no cambia");
  // v0.4.1: +15 a las 10:45 cae a las 11:00, igual que la vencida → un solo aviso, no dos.
  assert.deepEqual(active(ctx, t.id).map((r) => [r.kind, r.fire_at]).sort(), [["overdue", "2026-12-05T17:00:00.000Z"]]);
  const edit = ctx.tg.edits.at(-1)!;
  assert.match(edit.text, /Te aviso al vencer, el 05\/12 11:00 \(hoy\)/);
  assert.ok(!edit.keyboard?.length, "el aviso pierde los botones");
});

test("A10 · ✓ Hecha desde el aviso: tarea hecha, avisos cancelados, mensaje editado sin botones", async () => {
  const ctx = await setup();
  await tick(ctx, "2026-12-05T16:45:00Z");
  const msg = reminderMsgs(ctx)[0]!;
  const due = reminders(ctx, ctx.t.id).find((r) => r.kind === "due")!;
  await handleUpdate(callback(`r:h:${due.id}`, msg.id, msg.text), ctx.deps);
  assert.equal((await ctx.deps.repo.getTask(ctx.t.id))!.status, "hecha");
  assert.equal(active(ctx, ctx.t.id).length, 0);
  assert.match(ctx.tg.edits.at(-1)!.text, /✓ Hecha a las 10:45/);
  await tick(ctx, "2026-12-05T17:00:00Z");
  assert.equal(reminderMsgs(ctx).length, 1, "no llega la vencida");
  await handleUpdate(callback(`r:h:${due.id}`, msg.id, msg.text), ctx.deps); // toque repetido
  assert.equal(ctx.tg.answers.at(-1), "Ya estaba hecha");
});

test("A11 · /pendientes marca 🔴 las vencidas y ordena por fecha real entre días", async () => {
  const ctx = makeDepsWithFichas(new FakeAi({}));
  await confirmTasks(ctx, ["A Rx antes 11", "B USG mañana 8"], [
    task(1, { patient: "A", action: "Rx", category: "imagen", due_time: "11:00", due_kind: "antes_de" }),
    task(2, { patient: "B", action: "USG", category: "imagen", due_time: "08:00", due_kind: "a_las", due_text: "mañana", source_notes: [2] }),
  ]);
  ctx.clock.now = at("2026-12-05T17:30:00Z"); // 11:30 local: Rx vencida
  await handleUpdate(textUpdate("/pendientes"), ctx.deps);
  const list = ctx.tg.sent.at(-1)!.text;
  assert.match(list, /🔴 1 vencida/);
  // v0.4.2 (UX 2.0): la descripción y el plazo van en líneas separadas.
  assert.match(list, /1\. A · cama 90 · Rx\n   🔴 Vencida · era antes de las 11:00\n2\. B · cama 91 · USG\n   ⏰ a las 08:00 · mañana/);
});

test("A12 · seguimiento de una tarea en espera: llega a las 2 h; si sale de en espera, se cancela", async () => {
  const ctx = await setup();
  await handleUpdate(callback(`t:w:${ctx.t.id}`), ctx.deps); // ⏸ En espera
  // v0.4.2 (UX 2.0): vuelve al tablero, que ofrece el seguimiento en la franja de arriba.
  const board = ctx.tg.edits.at(-1)!;
  assert.deepEqual(board.keyboard!.slice(0, 2).flat().map((b) => b.text), ["🔔 1 h", "🔔 2 h", "🔔 4 h", "🔔 Próximas 7:00"]);
  await handleUpdate(callback(`t:n:${ctx.t.id}:120`), ctx.deps);
  assert.equal(ctx.tg.answers.at(-1), "🔔 Te aviso el 05/12 09:00 (hoy)");
  const f = active(ctx, ctx.t.id).find((r) => r.kind === "followup")!;
  assert.equal(f.fire_at, "2026-12-05T15:00:00.000Z");
  await tick(ctx, "2026-12-05T15:00:00Z");
  const msg = reminderMsgs(ctx).at(-1)!;
  assert.match(msg.text, /^🔔 Seguimiento · A · cama 90 · Rx tórax\nen espera desde 07:00/);
  assert.deepEqual(msg.opts!.keyboard!.flat().map((b) => b.text), ["✓ Hecha", "↩ Pasar a pendiente", "⏰ +1 h", "⏰ +4 h"]);

  // Otro seguimiento y luego reabrir: se cancela.
  await handleUpdate(callback(`t:n:${ctx.t.id}:60`), ctx.deps);
  await handleUpdate(callback(`t:r:${ctx.t.id}`), ctx.deps);
  assert.ok(!active(ctx, ctx.t.id).some((r) => r.kind === "followup"));
  // Próximas 07:00 (a las 09:00 → mañana)
  await handleUpdate(callback(`t:w:${ctx.t.id}`), ctx.deps);
  await handleUpdate(callback(`t:n:${ctx.t.id}:m`), ctx.deps);
  assert.equal(active(ctx, ctx.t.id).find((r) => r.kind === "followup")!.fire_at, "2026-12-06T13:00:00.000Z");
});

test("A13 · caída de 3 h que cruza el plazo: solo llega la vencida, marcada como retrasada", async () => {
  const ctx = await setup();
  const r = await tick(ctx, "2026-12-05T20:00:00Z");
  assert.equal(r.sent, 1);
  assert.equal(r.cancelled, 1);
  const msgs = reminderMsgs(ctx);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0]!.text, /^🔴 Vencida · A · cama 90 · Rx tórax\nera antes de las 11:00\n\(llega con retraso: debía llegarte el 05\/12 11:00 \(hoy\)\)$/);
});

test("A14 · Telegram falla y se recupera: un solo envío; un 403 queda 'failed' sin bucle", async () => {
  const ctx = await setup();
  ctx.tg.failNext = [new Error("red caída"), new Error("red caída")];
  assert.equal((await tick(ctx, "2026-12-05T16:45:00Z")).retried, 1);
  assert.equal((await tick(ctx, "2026-12-05T16:46:00Z")).retried, 1);
  // v0.4.1: esperas crecientes (1, 2, 5… min): tras el 2.º fallo, el siguiente intento es a las 16:48.
  assert.equal((await tick(ctx, "2026-12-05T16:47:00Z")).sent, 0);
  assert.equal((await tick(ctx, "2026-12-05T16:48:00Z")).sent, 1);
  await tick(ctx, "2026-12-05T16:49:00Z");
  assert.equal(reminderMsgs(ctx).length, 1);

  ctx.tg.failNext = [new TelegramApiError("sendMessage", 403, "Forbidden: bot was blocked by the user")];
  assert.equal((await tick(ctx, "2026-12-05T17:00:00Z")).failed, 1);
  assert.equal((await tick(ctx, "2026-12-05T17:01:00Z")).sent, 0);
  assert.equal(reminders(ctx, ctx.t.id).find((r) => r.kind === "overdue")!.status, "failed");
});

test("A15 · aviso atascado en 'enviando' (Worker cortado) vuelve a la cola a los 5 min", async () => {
  const ctx = await setup();
  const due = active(ctx, ctx.t.id).find((r) => r.kind === "due")!;
  ctx.clock.now = at("2026-12-05T16:45:00Z");
  assert.ok(await ctx.deps.repo.claimReminder(due.id, ctx.clock.now)); // se reservó y el Worker murió
  assert.equal((await tick(ctx, "2026-12-05T16:47:00Z")).sent, 0, "todavía no se da por perdido");
  const r = await tick(ctx, "2026-12-05T16:51:00Z");
  assert.equal(r.requeued, 1);
  assert.equal(r.sent, 1);
});

test("A16 · reabrir una tarea hecha con el mismo plazo no repite avisos ya enviados", async () => {
  const ctx = await setup();
  await tick(ctx, "2026-12-05T16:45:00Z"); // se envió el recordatorio
  await handleUpdate(callback(`t:h:${ctx.t.id}`), ctx.deps);
  await handleUpdate(callback(`t:r:${ctx.t.id}`), ctx.deps); // reabrir a las 10:45
  assert.deepEqual(active(ctx, ctx.t.id).map((r) => r.kind), ["overdue"], "solo vuelve la vencida (no se había enviado)");
  await tick(ctx, "2026-12-05T16:50:00Z");
  await tick(ctx, "2026-12-05T17:00:00Z");
  assert.deepEqual(reminderMsgs(ctx).map((m) => [...m.text][0]), ["⏰", "🔴"]);
});

test("A17 · syncReminders es idempotente", async () => {
  const ctx = await setup();
  const before = reminders(ctx);
  await syncReminders(ctx.t.id, ctx.deps);
  await syncReminders(ctx.t.id, ctx.deps);
  assert.deepEqual(reminders(ctx), before);
});

test("A18 · tareas anteriores a la v0.4 (hora sin fecha): sin avisos y se ven como antes", async () => {
  const ctx = makeDepsWithFichas(new FakeAi({}));
  ctx.raw
    .prepare(
      `INSERT INTO tasks (chat_id, patient, category, action, status, priority, due_time, due_kind, created_at, updated_at)
       VALUES (?, 'C', 'imagen', 'Rx', 'pendiente', 'P2', '11:00', 'antes_de', ?, ?)`,
    )
    .run(CHAT, T0.toISOString(), T0.toISOString());
  const [t] = await ctx.deps.repo.listTasks(CHAT, ["pendiente"]);
  await syncReminders(t!.id, ctx.deps);
  assert.equal(reminders(ctx).length, 0);
  ctx.clock.now = at("2026-12-05T20:00:00Z");
  await handleUpdate(textUpdate("/pendientes"), ctx.deps);
  assert.match(ctx.tg.sent.at(-1)!.text, /\n1\. ⚠️ Sin vincular «C» · Rx\n   ⏰ antes de las 11:00$/m); // v0.4.2: plazo en su línea
  assert.ok(!sentTexts(ctx).at(-1)!.includes("🔴"));
});

test("A19 · cada cron hace solo lo suyo", async () => {
  const ctx = await setup();
  // Un procesamiento colgado (lo libera el mantenimiento) y un aviso vencido (lo manda el de cada minuto).
  await handleUpdate(textUpdate("A otra nota"), ctx.deps);
  await handleUpdate(textUpdate("/procesar"), ctx.deps);
  ctx.clock.now = at("2026-12-05T16:45:00Z");
  let healed = 0;
  await runScheduled("*/15 * * * *", ctx.deps, async () => void healed++);
  assert.equal(reminderMsgs(ctx).length, 0, "el mantenimiento no envía avisos");
  assert.equal(healed, 1);
  assert.equal((ctx.raw.prepare("SELECT status FROM batches ORDER BY id DESC").get() as { status: string }).status, "failed");

  await runScheduled("* * * * *", ctx.deps, async () => void healed++);
  assert.equal(reminderMsgs(ctx).length, 1);
  assert.equal(healed, 1, "el de cada minuto no hace mantenimiento");
});

test("A20 · editar el plazo acepta 'mañana 10' y 'hoy 9' con la fecha correcta", async () => {
  const ctx = await setup();
  const edit = async (value: string) => {
    await handleUpdate(callback(`t:f:${ctx.t.id}:d`), ctx.deps);
    const prompt = ctx.tg.sent.at(-1)!;
    const reply = textUpdate(value);
    await handleUpdate({ ...reply, message: { ...reply.message, reply_to_message: { message_id: prompt.id, date: 0, chat: { id: CHAT, type: "private" as const } } } }, ctx.deps);
    return (await ctx.deps.repo.getTask(ctx.t.id))!;
  };
  assert.equal((await edit("mañana 10")).due_at, "2026-12-06T16:00:00.000Z");
  assert.match(ctx.tg.sent.at(-1)!.text, /a las 10:00 · mañana/);
  const hoy9 = await edit("hoy 6"); // ya pasó: queda vencida, no se mueve a mañana
  assert.equal(hoy9.due_at, "2026-12-05T12:00:00.000Z");
  assert.match(ctx.tg.sent.at(-1)!.text, /🔴 Vencida/);
  assert.equal((await edit("-")).due_at, null);
  assert.equal(active(ctx, ctx.t.id).length, 0);
});
