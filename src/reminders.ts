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
import { localDate, localToUtc, resolveDue } from "./time";
import { dueLabel, formatWhen } from "./views";

export const DEFAULT_LEAD_MIN = 15;
/** Un aviso "enviando" por más de esto se da por perdido (el Worker se cortó) y vuelve a la cola. */
export const STUCK_MS = 5 * 60 * 1000;
/** Tope de intentos por aviso (además del horizonte de reintentos). */
export const MAX_ATTEMPTS = 20;
/** Pasado este atraso, el aviso lo dice. */
export const LATE_MS = 10 * 60 * 1000;
export const FOLLOWUP_MORNING = "07:00";
/** Espera entre reintentos tras un fallo transitorio de Telegram (minutos), por número de intento. */
export const RETRY_BACKOFF_MIN = [1, 2, 5, 10, 15, 30, 60];
/** Se reintenta durante este tiempo desde la hora programada original; después, el aviso queda fallido. */
export const RETRY_HORIZON_MS = 6 * 60 * 60 * 1000;
/** Dos avisos del mismo plazo a menos de esto se unen en uno. */
export const COALESCE_MS = 5 * 60 * 1000;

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

/** De qué aviso es "familia": un snooze cuenta como el aviso del que viene. */
function familyOf(r: Pick<Reminder, "kind" | "anchor">): ReminderKind {
  return r.kind === "snooze" ? originOf(r).kind : r.kind;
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
export async function syncReminders(taskId: number, deps: Deps, opts: { reopened?: boolean } = {}): Promise<void> {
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
  // Un aviso de este plazo que falló definitivamente no se reprograma en cualquier cambio
  // (se reenviaría al editar la prioridad); solo al reabrir la tarea.
  const allowed = async (kind: ReminderKind) =>
    opts.reopened || !(await repo.hasFailedReminder(task.id, kind, task.due_at!));
  if (now.getTime() < due && (await allowed("due"))) {
    await repo.insertReminder({ ...base, kind: "due", fire_at: iso(new Date(Math.max(due - lead, now.getTime()))) }, now);
  }
  if (await allowed("overdue")) await repo.insertReminder({ ...base, kind: "overdue", fire_at: task.due_at }, now);
}

/** Cambia una tarea y ajusta sus avisos. Usar en lugar de repo.updateTask. */
export async function changeTask(taskId: number, fields: Partial<TaskFields>, deps: Deps, expected?: Task): Promise<boolean> {
  const before = await deps.repo.getTask(taskId);
  const changed = await deps.repo.updateTask(taskId, fields, deps.now(), expected);
  const reopened = before?.status === "hecha" && fields.status !== undefined && fields.status !== "hecha";
  await syncReminders(taskId, deps, { reopened: changed && reopened });
  return changed;
}

/**
 * Fija (o reemplaza) el seguimiento de una tarea en espera: minutos desde ahora, o las
 * próximas 07:00 (hoy si todavía no llegaron, p. ej. a las 00:30; si no, mañana). 0 lo quita.
 */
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
      ? resolveDue(FOLLOWUP_MORNING, now, tz).dueAt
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
 * Si la nueva hora cae a menos de 5 min del aviso de vencida pendiente, no se crea otro:
 * merged = true y at = la hora del de vencida (un solo mensaje en lugar de dos).
 */
export async function snooze(
  r: Reminder,
  minutes: number,
  deps: Deps,
): Promise<{ ok: true; at: Date; merged: boolean } | { ok: false; reason: string }> {
  const { repo } = deps;
  const task = await repo.getTask(r.task_id);
  if (!task) return { ok: false, reason: "No encontrado." };
  if (task.status === "hecha") return { ok: false, reason: "Esa tarea ya está hecha." };
  if (!stillValid(r, task)) return { ok: false, reason: "El plazo o el estado cambió; este aviso ya no aplica." };
  const now = deps.now();
  const origin = r.kind === "snooze" ? r.anchor : `${r.kind}:${r.anchor}`;
  const active = await repo.activeReminders(task.id);
  for (const x of active) if (x.kind === "snooze") await repo.cancelReminder(x.id);
  const at = new Date(now.getTime() + minutes * 60000);
  if (familyOf(r) !== "followup") {
    const overdue = active.find((x) => x.kind === "overdue" && x.status === "scheduled" && x.anchor === task.due_at);
    if (overdue && Math.abs(Date.parse(overdue.fire_at) - at.getTime()) <= COALESCE_MS) {
      return { ok: true, at: new Date(overdue.fire_at), merged: true };
    }
  }
  await repo.insertReminder({ task_id: task.id, chat_id: task.chat_id, kind: "snooze", anchor: origin, fire_at: iso(at) }, now);
  return { ok: true, at, merged: false };
}

// ───────────── Envío (cron cada minuto) ─────────────

export interface DispatchResult {
  sent: number;
  cancelled: number;
  retried: number;
  failed: number;
  requeued: number;
  /** Enviados a Telegram pero no registrados en D1 (quedan "enviando"; ver dispatchReminders). */
  unrecorded: number;
  /** Avisos anteriores que no hacen falta porque el recién enviado ya los cubre. */
  merged: number;
}

/** ¿Vale la pena reintentar? Red caída, 429 y 5xx sí; 400/401/403/404 (chat bloqueado, mensaje inválido) no. */
export function isTransient(err: unknown): boolean {
  if (!(err instanceof TelegramApiError)) return true;
  return err.status === 429 || err.status >= 500;
}

/** Cuándo reintentar tras el intento número `attempt` (1 = el primero), respetando retry_after de Telegram. */
export function retryDelayMs(attempt: number, err: unknown): number {
  const backoff = (RETRY_BACKOFF_MIN[Math.min(attempt, RETRY_BACKOFF_MIN.length) - 1] ?? 60) * 60000;
  const asked = err instanceof TelegramApiError && err.retryAfter ? err.retryAfter * 1000 : 0;
  return Math.max(backoff, asked);
}

/** Aviso previo al plazo (⏰ En N min): programado antes de que venciera. */
function beforeDeadline(r: Reminder, task: Task): boolean {
  if (familyOf(r) === "followup" || r.kind === "overdue" || !task.due_at) return false;
  return Date.parse(r.original_fire_at ?? r.fire_at) < Date.parse(task.due_at);
}

async function persist(fn: () => Promise<void>, tries = 3): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= tries) throw err;
    }
  }
}

/**
 * Envía los avisos vencidos. Seguro ante ejecuciones simultáneas (reserva condicional),
 * reinicios (todo el estado está en D1) y caídas (recoge lo atrasado).
 *
 * Envío y registro se manejan por separado:
 * - Si Telegram falla, se reintenta con esperas crecientes (1, 2, 5, 10, 15, 30, 60, 60… min)
 *   durante 6 h desde la hora original; un error permanente lo da por fallido enseguida.
 *   Los fallidos se le cuentan al usuario cuando Telegram vuelve a responder (reportFailures).
 * - Si Telegram aceptó el mensaje pero D1 no lo registra (tras 3 intentos), el aviso NO se
 *   reprograma: queda "enviando". Límite de idempotencia: Telegram no permite saber si un
 *   mensaje ya se mandó, así que pasados 5 min ese aviso vuelve a la cola y puede repetirse
 *   una vez. Lo mismo si el Worker se corta entre enviar y registrar. Es preferible a perderlo.
 */
export async function dispatchReminders(deps: Deps): Promise<DispatchResult> {
  const { repo, tg } = deps;
  const now = deps.now();
  const result: DispatchResult = { sent: 0, cancelled: 0, retried: 0, failed: 0, requeued: 0, unrecorded: 0, merged: 0 };
  result.requeued = await repo.requeueStuckReminders(new Date(now.getTime() - STUCK_MS));

  for (const r of await repo.dueReminders(now)) {
    if (!(await repo.claimReminder(r.id, now))) continue; // otra ejecución lo tomó (o ya se unió a otro)
    const task = await repo.getTask(r.task_id);
    // Releer la tarea: pudo completarse o cambiar de plazo después de programar el aviso.
    // Un aviso previo cuyo plazo ya pasó (p. ej. tras una caída) no se manda: lo cubre el de vencida.
    const expired = task && beforeDeadline(r, task) && Date.parse(task.due_at!) <= now.getTime();
    if (!task || !stillValid(r, task) || expired) {
      await repo.finishReminder(r.id, "cancelled", now);
      result.cancelled++;
      continue;
    }
    const view = await reminderView(r, task, deps);

    // 1. Envío.
    let messageId: number;
    try {
      messageId = await tg.sendMessage(task.chat_id, view.text, { keyboard: view.keyboard });
    } catch (err) {
      const error = String(err instanceof Error ? err.message : err).slice(0, 300);
      const attempt = r.attempts + 1;
      const retryAt = new Date(now.getTime() + retryDelayMs(attempt, err));
      const original = Date.parse(r.original_fire_at ?? r.fire_at);
      if (!isTransient(err) || attempt >= MAX_ATTEMPTS || retryAt.getTime() - original > RETRY_HORIZON_MS) {
        console.error("reminder failed", r.id, error);
        await repo.finishReminder(r.id, "failed", now, { error });
        result.failed++;
      } else if (beforeDeadline(r, task) && retryAt.getTime() >= Date.parse(task.due_at!)) {
        // Para cuando se reintente ya habrá vencido: lo reemplaza el aviso de vencida.
        await repo.finishReminder(r.id, "cancelled", now, { error });
        result.cancelled++;
      } else {
        await repo.finishReminder(r.id, "scheduled", now, { retryAt, error });
        result.retried++;
      }
      continue;
    }
    result.sent++;

    // 2. Registro. Telegram ya lo aceptó: un fallo aquí no es motivo para reenviar.
    try {
      await persist(() => repo.finishReminder(r.id, "sent", now, { messageId }));
    } catch (err) {
      console.error("reminder sent but not recorded", r.id, err);
      result.unrecorded++;
    }

    // 3. Unir: avisos del mismo plazo y la misma fase que iban a llegar en los próximos minutos.
    try {
      result.merged += await mergeNearby(r, task, now, deps);
    } catch (err) {
      console.error("reminder merge failed", r.id, err);
    }
  }
  return result;
}

/**
 * Tras enviar un aviso de plazo, cancela los demás del mismo plazo que caerían en los próximos
 * 5 min y dirían lo mismo: antes del vencimiento, otros "⏰ En N min"; después, otros "🔴 Vencida".
 * Nunca cancela el de vencida por un aviso previo, ni toca seguimientos ni snoozes más lejanos
 * (posponer a propósito después del vencimiento sigue funcionando).
 */
async function mergeNearby(sent: Reminder, task: Task, now: Date, deps: Deps): Promise<number> {
  if (familyOf(sent) === "followup" || !task.due_at) return 0;
  const due = Date.parse(task.due_at);
  const pastDue = now.getTime() >= due;
  const limit = now.getTime() + COALESCE_MS;
  let n = 0;
  for (const x of await deps.repo.activeReminders(task.id)) {
    if (x.id === sent.id || x.status !== "scheduled" || familyOf(x) === "followup" || !stillValid(x, task)) continue;
    const at = Date.parse(x.fire_at);
    if (at > limit) continue;
    const samePhase = pastDue ? at >= due || x.kind === "overdue" : at < due && x.kind !== "overdue";
    if (samePhase && (await deps.repo.cancelReminder(x.id))) n++;
  }
  return n;
}

/**
 * Cuenta al usuario los avisos que no se pudieron entregar. Se llama cuando Telegram vuelve
 * a aceptar mensajes (tras un envío exitoso) y en el mantenimiento cada 15 min.
 * Los de tareas ya hechas se dan por vistos sin mensaje.
 */
export async function reportFailures(deps: Deps): Promise<number> {
  const { repo, tg } = deps;
  const tz = deps.config.timeZone;
  const now = deps.now();
  const rows = await repo.unreportedFailures();
  const byChat = new Map<number, typeof rows>();
  for (const r of rows) byChat.set(r.chat_id, [...(byChat.get(r.chat_id) ?? []), r]);
  let reported = 0;
  for (const [chatId, list] of byChat) {
    const open = list.filter((r) => r.task_status !== "hecha");
    if (open.length > 0) {
      const lines = open.map((r) => {
        const what = familyOf(r) === "followup" ? "seguimiento" : r.kind === "overdue" || familyOf(r) === "overdue" ? "vencida" : "aviso";
        return `• ${title(r)} (${what}, ${formatWhen(new Date(r.original_fire_at ?? r.fire_at), now, tz)})`;
      });
      const text = [`⚠️ No pude entregarte ${open.length === 1 ? "este aviso" : `estos ${open.length} avisos`}:`, ...lines].join("\n");
      try {
        await tg.sendMessage(chatId, text, { keyboard: [[btn("📋 Ver pendientes", "l:p")]] });
      } catch (err) {
        console.error("failure report not sent", chatId, err);
        continue; // se intenta de nuevo más tarde
      }
    }
    await repo.markReported(list.map((r) => r.id), now);
    reported += open.length;
  }
  return reported;
}

// ───────────── Mensajes y botones ─────────────

function title(task: Pick<Task, "patient" | "action"> & { patient_label?: string | null }): string {
  const who = task.patient_label ?? task.patient;
  return who ? `${who} · ${task.action}` : task.action;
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
  // Atraso real: desde la hora programada original o desde que se creó el aviso (un aviso
  // recién creado al reabrir una tarea vencida no llega "tarde").
  const scheduled = Math.max(Date.parse(r.original_fire_at ?? r.fire_at), Date.parse(r.created_at));
  if (now.getTime() - scheduled > LATE_MS) {
    lines.push(`(llega con retraso: debía llegarte el ${formatWhen(new Date(scheduled), now, tz)})`);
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
