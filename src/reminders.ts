/**
 * v0.4 · Gestión temporal. Tres conceptos separados (docs/v0.4-gestion-temporal.md):
 * - Plazo: tasks.due_at. Solo lo fija la nota (hora explícita) o el usuario. Posponer NO lo cambia.
 * - Recordatorio: avisos "due" (plazo − 15 min) y "overdue" (al vencer), derivados del plazo.
 * - Seguimiento: aviso "followup" de una tarea en espera; solo si el usuario lo pide.
 * "snooze" es un aviso pospuesto; su anchor ("<kind>:<anchor>") dice de qué aviso viene.
 */
import type { Deps } from "./bot";
import type { Reminder, ReminderKind, Task, TaskFields } from "./db";
import { formatTime } from "./messages";
import { TelegramApiError, type Keyboard } from "./telegram";
import { addDays, localDate, localToUtc, resolveDue } from "./time";
import { dueLabel } from "./views";

export const DEFAULT_LEAD_MIN = 15;
/** Un aviso "enviando" por más de esto se da por perdido (el Worker se cortó) y vuelve a la cola. */
export const STUCK_MS = 5 * 60 * 1000;
export const MAX_ATTEMPTS = 10;
/** Pasado este atraso, el aviso lo dice. */
export const LATE_MS = 10 * 60 * 1000;
export const FOLLOWUP_MORNING = "07:00";

const iso = (d: Date) => d.toISOString();
const btn = (text: string, callback_data: string) => ({ text, callback_data });

// ───────────── Plazo ─────────────

/**
 * Campos de plazo a partir de lo que escribió el usuario al editar.
 * Con hora: due_at = la próxima vez que llega esa hora ("mañana 10" → mañana; "hoy 9" → hoy aunque ya pasó).
 * Sin hora ("mañana") o "-": due_at = null → sin avisos.
 */
export function dueFields(
  parsed: { due_time: string | null; due_kind: TaskFields["due_kind"]; due_text: string | null; day: "hoy" | "mañana" | null },
  now: Date,
  timeZone: string,
): Pick<TaskFields, "due_time" | "due_kind" | "due_text" | "due_at"> {
  const { due_time, due_kind, due_text, day } = parsed;
  if (!due_time) return { due_time: null, due_kind: null, due_text, due_at: null };
  const dueAt =
    day === "hoy"
      ? localToUtc(localDate(now, timeZone), due_time, timeZone)
      : resolveDue(due_time, now, timeZone, { tomorrow: day === "mañana" }).dueAt;
  return { due_time, due_kind, due_text: null, due_at: iso(dueAt) };
}

// ───────────── Programación (idempotente) ─────────────

/** "<kind>:<anchor>" → { kind, anchor } del aviso del que viene un snooze. */
function originOf(r: Pick<Reminder, "anchor">): { kind: ReminderKind; anchor: string } {
  const i = r.anchor.indexOf(":");
  return { kind: r.anchor.slice(0, i) as ReminderKind, anchor: r.anchor.slice(i + 1) };
}

/** ¿Sigue teniendo sentido este aviso para la tarea tal como está ahora? */
export function stillValid(r: Pick<Reminder, "kind" | "anchor">, task: Task): boolean {
  if (task.status === "hecha") return false;
  const kind = r.kind === "snooze" ? originOf(r).kind : r.kind;
  const anchor = r.kind === "snooze" ? originOf(r).anchor : r.anchor;
  if (kind === "followup") return task.status === "en_espera";
  return anchor === task.due_at; // due/overdue: si el plazo cambió, el aviso es del plazo viejo
}

/**
 * Deja los avisos de una tarea como deben estar según su estado y su plazo.
 * Llamarla dos veces da el mismo resultado. Se llama tras crear o cambiar una tarea.
 */
export async function syncReminders(taskId: number, deps: Deps): Promise<void> {
  const { repo } = deps;
  const task = await repo.getTask(taskId);
  if (!task) return;
  const now = deps.now();

  // 1. Cancelar lo que ya no corresponde (hecha, plazo cambiado, salió de en espera).
  //    Uno que se esté enviando justo ahora se revisa otra vez antes de mandarlo.
  for (const r of await repo.activeReminders(taskId)) {
    if (r.status === "scheduled" && !stillValid(r, task)) await repo.cancelReminder(r.id);
  }

  // 2. Programar los del plazo actual. Los índices únicos evitan duplicados y que un
  //    plazo ya avisado se avise de nuevo al reabrir la tarea.
  if (task.status === "hecha" || !task.due_at) return;
  const due = Date.parse(task.due_at);
  const lead = (deps.config.reminderLeadMin ?? DEFAULT_LEAD_MIN) * 60000;
  const base = { task_id: task.id, chat_id: task.chat_id, anchor: task.due_at };
  if (now.getTime() < due) {
    await repo.insertReminder({ ...base, kind: "due", fire_at: iso(new Date(Math.max(due - lead, now.getTime()))) }, now);
  }
  await repo.insertReminder({ ...base, kind: "overdue", fire_at: task.due_at }, now);
}

/** Cambia una tarea y ajusta sus avisos. Usar en lugar de repo.updateTask. */
export async function changeTask(taskId: number, fields: Partial<TaskFields>, deps: Deps): Promise<boolean> {
  const changed = await deps.repo.updateTask(taskId, fields, deps.now());
  await syncReminders(taskId, deps);
  return changed;
}

/** Fija (o reemplaza) el seguimiento de una tarea en espera: minutos desde ahora, o mañana 07:00. 0 lo quita. */
export async function setFollowup(task: Task, when: number | "morning", deps: Deps): Promise<Date | null> {
  const { repo } = deps;
  const now = deps.now();
  for (const r of await repo.activeReminders(task.id)) {
    const isFollowup = r.kind === "followup" || (r.kind === "snooze" && originOf(r).kind === "followup");
    if (isFollowup) await repo.cancelReminder(r.id);
  }
  if (when === 0 || task.status !== "en_espera") return null;
  const tz = deps.config.timeZone;
  const fireAt =
    when === "morning"
      ? localToUtc(addDays(localDate(now, tz), 1), FOLLOWUP_MORNING, tz)
      : new Date(now.getTime() + when * 60000);
  const ok = await repo.insertReminder(
    { task_id: task.id, chat_id: task.chat_id, kind: "followup", anchor: iso(fireAt), fire_at: iso(fireAt) },
    now,
  );
  return ok ? fireAt : null;
}

export async function activeFollowup(taskId: number, deps: Deps): Promise<Date | null> {
  const r = (await deps.repo.activeReminders(taskId)).find(
    (x) => x.kind === "followup" || (x.kind === "snooze" && originOf(x).kind === "followup"),
  );
  return r ? new Date(r.fire_at) : null;
}

/**
 * Pospone un aviso. Solo mueve el aviso: el plazo de la tarea no cambia
 * (y el aviso de vencida sigue programado para el plazo original).
 */
export async function snooze(
  r: Reminder,
  minutes: number,
  deps: Deps,
): Promise<{ ok: true; at: Date } | { ok: false; reason: string }> {
  const { repo } = deps;
  const task = await repo.getTask(r.task_id);
  if (!task) return { ok: false, reason: "No encontrado." };
  if (task.status === "hecha") return { ok: false, reason: "Esa tarea ya está hecha." };
  if (!stillValid(r, task)) return { ok: false, reason: "El plazo o el estado cambió; este aviso ya no aplica." };
  const now = deps.now();
  const origin = r.kind === "snooze" ? r.anchor : `${r.kind}:${r.anchor}`;
  for (const x of await repo.activeReminders(task.id)) if (x.kind === "snooze") await repo.cancelReminder(x.id);
  const at = new Date(now.getTime() + minutes * 60000);
  await repo.insertReminder({ task_id: task.id, chat_id: task.chat_id, kind: "snooze", anchor: origin, fire_at: iso(at) }, now);
  return { ok: true, at };
}

// ───────────── Envío (cron cada minuto) ─────────────

export interface DispatchResult {
  sent: number;
  cancelled: number;
  retried: number;
  failed: number;
  requeued: number;
}

/**
 * Envía los avisos vencidos. Seguro ante ejecuciones simultáneas (reserva condicional),
 * reinicios (todo el estado está en D1) y caídas (recoge lo atrasado).
 * Entrega "al menos una vez": si el Worker se corta entre enviar y registrar, el aviso
 * puede repetirse una vez. Es preferible a perderlo.
 */
export async function dispatchReminders(deps: Deps): Promise<DispatchResult> {
  const { repo, tg } = deps;
  const now = deps.now();
  const result: DispatchResult = { sent: 0, cancelled: 0, retried: 0, failed: 0, requeued: 0 };
  result.requeued = await repo.requeueStuckReminders(new Date(now.getTime() - STUCK_MS));

  for (const r of await repo.dueReminders(now)) {
    if (!(await repo.claimReminder(r.id, now))) continue; // otra ejecución lo tomó
    const task = await repo.getTask(r.task_id);
    // Releer la tarea: pudo completarse o cambiar de plazo después de programar el aviso.
    // Un "due" cuyo plazo ya pasó (p. ej. tras una caída) no se manda: lo cubre el de vencida.
    const expired = r.kind === "due" && task?.due_at && Date.parse(task.due_at) <= now.getTime();
    if (!task || !stillValid(r, task) || expired) {
      await repo.finishReminder(r.id, "cancelled", now);
      result.cancelled++;
      continue;
    }
    const view = await reminderView(r, task, deps);
    try {
      const messageId = await tg.sendMessage(task.chat_id, view.text, { keyboard: view.keyboard });
      await repo.finishReminder(r.id, "sent", now, { messageId });
      result.sent++;
    } catch (err) {
      const permanent = err instanceof TelegramApiError && (err.status === 400 || err.status === 403);
      if (permanent || r.attempts + 1 >= MAX_ATTEMPTS) {
        console.error("reminder failed", r.id, err);
        await repo.finishReminder(r.id, "failed", now);
        result.failed++;
      } else {
        await repo.finishReminder(r.id, "scheduled", now, { retryAt: new Date(now.getTime() + 60000) });
        result.retried++;
      }
    }
  }
  return result;
}

// ───────────── Mensajes y botones ─────────────

function title(task: Pick<Task, "patient" | "action">): string {
  return task.patient ? `${task.patient} · ${task.action}` : task.action;
}

/** Texto y botones de un aviso, según qué es y cómo está la tarea ahora. */
export async function reminderView(r: Reminder, task: Task, deps: Deps): Promise<{ text: string; keyboard: Keyboard }> {
  const tz = deps.config.timeZone;
  const now = deps.now();
  const kind = r.kind === "snooze" ? originOf(r).kind : r.kind;
  const lines: string[] = [];

  if (kind === "followup") {
    const since = await deps.repo.waitingSince(task.id);
    lines.push(`🔔 Seguimiento · ${title(task)}`, `en espera${since ? ` desde ${formatTime(since, tz)}` : ""}`);
  } else if (task.due_at && Date.parse(task.due_at) > now.getTime()) {
    const mins = Math.max(1, Math.round((Date.parse(task.due_at) - now.getTime()) / 60000));
    lines.push(`⏰ En ${mins} min · ${title(task)}`, dueLabel(task, now, tz));
  } else {
    lines.push(`🔴 Vencida · ${title(task)}`, `era ${dueLabel(task, now, tz)}`);
  }
  if (r.kind === "snooze") lines.push("(aviso pospuesto)");
  if (now.getTime() - Date.parse(r.fire_at) > LATE_MS) {
    lines.push(`(aviso atrasado, era para las ${formatTime(r.fire_at, tz)})`);
  }

  const keyboard: Keyboard =
    kind === "followup"
      ? [
          [btn("✓ Hecha", `r:h:${r.id}`), btn("↩ Pasar a pendiente", `r:p:${r.id}`)],
          [btn("⏰ +1 h", `r:z:${r.id}:60`), btn("⏰ +4 h", `r:z:${r.id}:240`)],
        ]
      : [
          [btn("✓ Hecha", `r:h:${r.id}`), btn("⏰ +15 min", `r:z:${r.id}:15`), btn("⏰ +1 h", `r:z:${r.id}:60`)],
          [btn("🕐 Cambiar plazo", `r:e:${r.id}`)],
        ];
  return { text: lines.join("\n"), keyboard };
}
