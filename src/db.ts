/**
 * Acceso a datos. Usa solo el subconjunto de la API de D1 que necesitamos,
 * para poder probarlo con node:sqlite en los tests.
 * Todas las transiciones de estado son condicionales (WHERE estado = ...) para que
 * reintentos y toques repetidos de botones sean idempotentes.
 */
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number; last_row_id: number } }>;
}
export interface Database {
  prepare(sql: string): Statement;
}

import type { Patient, PatientField, Sex } from "./patients";

export type TaskStatus = "pendiente" | "en_espera" | "hecha";
export type Priority = "P0" | "P1" | "P2" | "P3" | "P4";
/** Las prioridades se quitaron (v0.5); la columna queda en la base con este valor. */
export const NO_PRIORITY: Priority = "P3";
export type DueKind = "antes_de" | "a_las";

export interface Note {
  id: number;
  message_id: number;
  text: string;
  sent_at: string;
  received_at: string;
  edited_at: string | null;
  status: "inbox" | "processed" | "discarded";
  batch_id: number | null;
}

export interface Shift {
  id: number;
  opened_at: string;
  closed_at: string | null;
}

export interface NewNote {
  chatId: number;
  messageId: number;
  text: string;
  sentAt: Date;
  receivedAt: Date;
}

export type EditResult = "updated" | "not_found" | "not_inbox";

/** Campos editables comunes a tareas propuestas y confirmadas. */
export interface TaskFields {
  patient: string | null;
  category: string;
  action: string;
  status: TaskStatus;
  priority: Priority;
  due_time: string | null;
  due_kind: DueKind | null;
  due_text: string | null;
  /** Instante UTC (ISO) del plazo. Solo existe si se escribió una hora. Lo usan los avisos. */
  due_at: string | null;
}

export type BatchStatus = "queued" | "interpreting" | "draft" | "finished" | "failed";

export interface Batch {
  id: number;
  chat_id: number;
  status: BatchStatus;
  created_at: string;
  updated_at: string;
  model: string | null;
  error: string | null;
  alerts: string[];
  no_action: { noteId: number; text: string; reason: string }[];
  header_message_id: number | null;
}

export interface NewDraftItem extends TaskFields {
  n: number;
  depends_on_n: number | null;
  doubt: string | null;
  alerts: string[];
  noteIds: number[];
}

export type Decision = "pending" | "confirmed" | "discarded";
/** Marca de una propuesta pendiente en el borrador: guardar, quitar o revisar. */
export type Mark = "in" | "out" | "review";

export interface DraftItem extends NewDraftItem {
  id: number;
  batch_id: number;
  chat_id: number;
  decision: Decision;
  mark: Mark;
  message_id: number | null;
  /** Texto original de las notas que lo originaron. */
  notes: string[];
}

export interface Task extends TaskFields {
  id: number;
  chat_id: number;
  depends_on: number | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  notes: string[];
}

export type ReminderKind = "due" | "overdue" | "followup" | "snooze";
export type ReminderStatus = "scheduled" | "sending" | "sent" | "cancelled" | "failed";

export interface Reminder {
  id: number;
  task_id: number;
  chat_id: number;
  kind: ReminderKind;
  anchor: string;
  fire_at: string;
  status: ReminderStatus;
  attempts: number;
  claimed_at: string | null;
  sent_at: string | null;
  message_id: number | null;
  created_at: string;
  /** Hora programada antes del primer reintento (null si nunca se reintentó). */
  original_fire_at: string | null;
  last_error: string | null;
  /** Cuándo se le contó al usuario que este aviso falló. */
  reported_at: string | null;
}

export interface InputPrompt {
  target: "item" | "task";
  target_id: number;
  field: "action" | "patient" | "due";
}

const ACTIVE = "('queued', 'interpreting', 'draft')";

export class Repo {
  constructor(private readonly db: Database) {}

  // ───────────── Notas ─────────────

  /** Guarda una nota. Devuelve false si ya existía (reintento de Telegram). */
  async insertNote(n: NewNote): Promise<boolean> {
    const r = await this.db
      .prepare(
        `INSERT OR IGNORE INTO notes (chat_id, message_id, shift_id, text, sent_at, received_at)
         VALUES (?1, ?2,
                 (SELECT id FROM shifts WHERE chat_id = ?1 AND closed_at IS NULL),
                 ?3, ?4, ?5)`,
      )
      .bind(n.chatId, n.messageId, n.text, n.sentAt.toISOString(), n.receivedAt.toISOString())
      .run();
    return r.meta.changes > 0;
  }

  async editNote(chatId: number, messageId: number, text: string, at: Date): Promise<EditResult> {
    const existing = await this.db
      .prepare(`SELECT status, batch_id FROM notes WHERE chat_id = ? AND message_id = ?`)
      .bind(chatId, messageId)
      .first<{ status: string; batch_id: number | null }>();
    if (!existing) return "not_found";
    if (existing.status !== "inbox" || existing.batch_id !== null) return "not_inbox";
    const r = await this.db
      .prepare(
        `UPDATE notes SET text = ?, edited_at = ?
         WHERE chat_id = ? AND message_id = ? AND status = 'inbox' AND batch_id IS NULL`,
      )
      .bind(text, at.toISOString(), chatId, messageId)
      .run();
    return r.meta.changes ? "updated" : "not_inbox";
  }

  /** Notas disponibles: sin procesar y no reservadas por un borrador. */
  async listInbox(chatId: number): Promise<Note[]> {
    const r = await this.db
      .prepare(
        `SELECT * FROM notes WHERE chat_id = ? AND status = 'inbox' AND batch_id IS NULL
         ORDER BY sent_at, message_id`,
      )
      .bind(chatId)
      .all<Note>();
    return r.results;
  }

  async countInbox(chatId: number): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM notes WHERE chat_id = ? AND status = 'inbox' AND batch_id IS NULL`)
      .bind(chatId)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  /** Reserva todas las notas disponibles para un procesamiento. Las que lleguen después quedan libres. */
  async claimInbox(chatId: number, batchId: number): Promise<Note[]> {
    await this.db
      .prepare(`UPDATE notes SET batch_id = ? WHERE chat_id = ? AND status = 'inbox' AND batch_id IS NULL`)
      .bind(batchId, chatId)
      .run();
    return this.notesOfBatch(batchId);
  }

  async notesOfBatch(batchId: number): Promise<Note[]> {
    const r = await this.db
      .prepare(`SELECT * FROM notes WHERE batch_id = ? ORDER BY sent_at, message_id`)
      .bind(batchId)
      .all<Note>();
    return r.results;
  }

  /** Devuelve notas a la bandeja (todas las del lote, o solo las indicadas). */
  async releaseNotes(batchId: number, noteIds?: number[]): Promise<void> {
    if (noteIds && !noteIds.length) return;
    const filter = noteIds ? ` AND id IN (${noteIds.map(() => "?").join(",")})` : "";
    await this.db
      .prepare(`UPDATE notes SET batch_id = NULL WHERE batch_id = ? AND status = 'inbox'${filter}`)
      .bind(batchId, ...(noteIds ?? []))
      .run();
  }

  // ───────────── Jornadas ─────────────

  async getOpenShift(chatId: number): Promise<Shift | null> {
    return this.db
      .prepare(`SELECT id, opened_at, closed_at FROM shifts WHERE chat_id = ? AND closed_at IS NULL`)
      .bind(chatId)
      .first<Shift>();
  }

  async openShift(chatId: number, at: Date): Promise<Shift> {
    const r = await this.db
      .prepare(`INSERT INTO shifts (chat_id, opened_at) VALUES (?, ?)`)
      .bind(chatId, at.toISOString())
      .run();
    return { id: r.meta.last_row_id, opened_at: at.toISOString(), closed_at: null };
  }

  async closeShift(id: number, at: Date): Promise<void> {
    await this.db
      .prepare(`UPDATE shifts SET closed_at = ? WHERE id = ? AND closed_at IS NULL`)
      .bind(at.toISOString(), id)
      .run();
  }

  // ───────────── Procesamientos ─────────────

  /** Crea un procesamiento en cola. null si ya hay uno activo. */
  async createBatch(chatId: number, at: Date): Promise<number | null> {
    const r = await this.db
      .prepare(
        `INSERT OR IGNORE INTO batches (chat_id, status, created_at, updated_at) VALUES (?, 'queued', ?, ?)`,
      )
      .bind(chatId, at.toISOString(), at.toISOString())
      .run();
    return r.meta.changes ? r.meta.last_row_id : null;
  }

  async getActiveBatch(chatId: number): Promise<Batch | null> {
    const row = await this.db
      .prepare(`SELECT * FROM batches WHERE chat_id = ? AND status IN ${ACTIVE}`)
      .bind(chatId)
      .first<RawBatch>();
    return row && parseBatch(row);
  }

  async getBatch(id: number): Promise<Batch | null> {
    const row = await this.db.prepare(`SELECT * FROM batches WHERE id = ?`).bind(id).first<RawBatch>();
    return row && parseBatch(row);
  }

  /** Transición condicional de estado. Devuelve false si otro proceso ya la hizo. */
  async transitionBatch(id: number, from: BatchStatus[], to: BatchStatus, at: Date, error?: string): Promise<boolean> {
    const r = await this.db
      .prepare(
        `UPDATE batches SET status = ?, updated_at = ?, error = COALESCE(?, error)
         WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`,
      )
      .bind(to, at.toISOString(), error ?? null, id, ...from)
      .run();
    return r.meta.changes > 0;
  }

  async saveDraftMeta(
    id: number,
    meta: { model: string; alerts: string[]; no_action: Batch["no_action"] },
  ): Promise<void> {
    await this.db
      .prepare(`UPDATE batches SET model = ?, alerts = ?, no_action = ? WHERE id = ?`)
      .bind(meta.model, JSON.stringify(meta.alerts), JSON.stringify(meta.no_action), id)
      .run();
  }

  /** Procesamientos en cola o interpretando sin avances desde antes de `before`. */
  async listStaleBatches(before: Date): Promise<Batch[]> {
    const r = await this.db
      .prepare(`SELECT * FROM batches WHERE status IN ('queued', 'interpreting') AND updated_at < ?`)
      .bind(before.toISOString())
      .all<RawBatch>();
    return r.results.map(parseBatch);
  }

  async setBatchHeader(id: number, messageId: number): Promise<void> {
    await this.db.prepare(`UPDATE batches SET header_message_id = ? WHERE id = ?`).bind(messageId, id).run();
  }

  /** Al cerrar el borrador, las notas reservadas pasan a procesadas (el texto se conserva). */
  async markBatchNotesProcessed(batchId: number): Promise<void> {
    await this.db
      .prepare(`UPDATE notes SET status = 'processed' WHERE batch_id = ? AND status = 'inbox'`)
      .bind(batchId)
      .run();
  }

  // ───────────── Borrador ─────────────

  async insertItems(batchId: number, items: NewDraftItem[]): Promise<void> {
    for (const it of items) {
      const r = await this.db
        .prepare(
          `INSERT OR IGNORE INTO draft_items
             (batch_id, n, patient, category, action, status, priority, due_time, due_kind, due_text,
              depends_on_n, doubt, alerts, mark, due_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          batchId, it.n, it.patient, it.category, it.action, it.status, it.priority,
          it.due_time, it.due_kind, it.due_text, it.depends_on_n, it.doubt, JSON.stringify(it.alerts),
          it.doubt || it.alerts.length ? "review" : "in",
          it.due_at,
        )
        .run();
      if (!r.meta.changes) continue;
      for (const noteId of it.noteIds) {
        await this.db
          .prepare(`INSERT OR IGNORE INTO draft_item_notes (item_id, note_id) VALUES (?, ?)`)
          .bind(r.meta.last_row_id, noteId)
          .run();
      }
    }
  }

  async getItem(id: number): Promise<DraftItem | null> {
    const row = await this.db
      .prepare(`SELECT i.*, b.chat_id FROM draft_items i JOIN batches b ON b.id = i.batch_id WHERE i.id = ?`)
      .bind(id)
      .first<RawItem>();
    if (!row) return null;
    const [item] = await this.attachItemNotes([row]);
    return item!;
  }

  async listItems(batchId: number): Promise<DraftItem[]> {
    const r = await this.db
      .prepare(
        `SELECT i.*, b.chat_id FROM draft_items i JOIN batches b ON b.id = i.batch_id
         WHERE i.batch_id = ? ORDER BY i.n`,
      )
      .bind(batchId)
      .all<RawItem>();
    return this.attachItemNotes(r.results);
  }

  private async attachItemNotes(rows: RawItem[]): Promise<DraftItem[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const links = await this.db
      .prepare(
        `SELECT l.item_id, n.id AS note_id, n.text FROM draft_item_notes l JOIN notes n ON n.id = l.note_id
         WHERE l.item_id IN (${ids.map(() => "?").join(",")}) ORDER BY n.sent_at, n.message_id`,
      )
      .bind(...ids)
      .all<{ item_id: number; note_id: number; text: string }>();
    return rows.map((r) => {
      const mine = links.results.filter((l) => l.item_id === r.id);
      return {
        ...r,
        alerts: JSON.parse(r.alerts) as string[],
        noteIds: mine.map((l) => l.note_id),
        notes: mine.map((l) => l.text),
      };
    });
  }

  async setItemMessage(id: number, messageId: number): Promise<void> {
    await this.db.prepare(`UPDATE draft_items SET message_id = ? WHERE id = ?`).bind(messageId, id).run();
  }

  /** Edita una tarea propuesta mientras siga sin decidir. */
  async updateItem(id: number, fields: Partial<TaskFields>): Promise<boolean> {
    const entries = Object.entries(fields);
    if (!entries.length) return false;
    const r = await this.db
      .prepare(
        `UPDATE draft_items SET ${entries.map(([k]) => `${k} = ?`).join(", ")}
         WHERE id = ? AND decision = 'pending'`,
      )
      .bind(...entries.map(([, v]) => v ?? null), id)
      .run();
    return r.meta.changes > 0;
  }

  /** Cambia la marca de una propuesta pendiente. false si ya estaba decidida. */
  async setItemMark(id: number, mark: Mark): Promise<boolean> {
    const r = await this.db
      .prepare(`UPDATE draft_items SET mark = ? WHERE id = ? AND decision = 'pending'`)
      .bind(mark, id)
      .run();
    return r.meta.changes > 0;
  }

  /** Decide una tarea propuesta. false si ya estaba decidida (toque repetido). */
  async decideItem(id: number, decision: Exclude<Decision, "pending">, at: Date): Promise<boolean> {
    const r = await this.db
      .prepare(`UPDATE draft_items SET decision = ?, decided_at = ? WHERE id = ? AND decision = 'pending'`)
      .bind(decision, at.toISOString(), id)
      .run();
    return r.meta.changes > 0;
  }

  async countUndecided(batchId: number): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM draft_items WHERE batch_id = ? AND decision = 'pending'`)
      .bind(batchId)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  // ───────────── Tareas ─────────────

  /** Crea la tarea de una propuesta confirmada. Idempotente por source_item_id. */
  async createTaskFromItem(item: DraftItem, at: Date): Promise<number> {
    const now = at.toISOString();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO tasks
           (chat_id, source_item_id, patient, category, action, status, priority,
            due_time, due_kind, due_text, due_at, created_at, updated_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        item.chat_id, item.id, item.patient, item.category, item.action, item.status, item.priority,
        item.due_time, item.due_kind, item.due_text, item.due_at ?? null, now, now,
        item.status === "hecha" ? now : null,
      )
      .run();
    const task = await this.db
      .prepare(`SELECT id FROM tasks WHERE source_item_id = ?`)
      .bind(item.id)
      .first<{ id: number }>();
    const taskId = task!.id;
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO task_notes (task_id, note_id)
         SELECT ?, note_id FROM draft_item_notes WHERE item_id = ?`,
      )
      .bind(taskId, item.id)
      .run();
    // Dependencias en ambos sentidos, según qué propuesta se confirmó primero.
    await this.db
      .prepare(
        `UPDATE tasks SET depends_on = (
           SELECT t.id FROM draft_items d JOIN tasks t ON t.source_item_id = d.id
           WHERE d.batch_id = ? AND d.n = ?)
         WHERE id = ? AND depends_on IS NULL`,
      )
      .bind(item.batch_id, item.depends_on_n, taskId)
      .run();
    await this.db
      .prepare(
        `UPDATE tasks SET depends_on = ? WHERE depends_on IS NULL AND source_item_id IN (
           SELECT id FROM draft_items WHERE batch_id = ? AND depends_on_n = ?)`,
      )
      .bind(taskId, item.batch_id, item.n)
      .run();
    return taskId;
  }

  async getTask(id: number): Promise<Task | null> {
    const row = await this.db.prepare(`SELECT * FROM tasks WHERE id = ?`).bind(id).first<Task>();
    if (!row) return null;
    const [task] = await this.attachTaskNotes([row]);
    return task!;
  }

  async listTasks(chatId: number, statuses: TaskStatus[], limit = 100): Promise<Task[]> {
    const order =
      statuses.length === 1 && statuses[0] === "hecha"
        ? "completed_at DESC"
        : "due_at IS NULL, due_at, due_time IS NULL, due_time, created_at, id";
    const r = await this.db
      .prepare(
        `SELECT * FROM tasks WHERE chat_id = ? AND status IN (${statuses.map(() => "?").join(",")})
         ORDER BY ${order} LIMIT ?`,
      )
      .bind(chatId, ...statuses, limit)
      .all<Task>();
    return this.attachTaskNotes(r.results);
  }

  async countTasks(chatId: number, status: TaskStatus): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM tasks WHERE chat_id = ? AND status = ?`)
      .bind(chatId, status)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  private async attachTaskNotes(rows: Task[]): Promise<Task[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const links = await this.db
      .prepare(
        `SELECT l.task_id, n.text FROM task_notes l JOIN notes n ON n.id = l.note_id
         WHERE l.task_id IN (${ids.map(() => "?").join(",")}) ORDER BY n.sent_at, n.message_id`,
      )
      .bind(...ids)
      .all<{ task_id: number; text: string }>();
    return rows.map((r) => ({ ...r, notes: links.results.filter((l) => l.task_id === r.id).map((l) => l.text) }));
  }

  /** Cambia campos de una tarea y registra cada cambio en el historial. */
  async updateTask(id: number, fields: Partial<TaskFields>, at: Date): Promise<boolean> {
    const current = await this.db.prepare(`SELECT * FROM tasks WHERE id = ?`).bind(id).first<Task>();
    if (!current) return false;
    const changed = Object.entries(fields).filter(
      ([k, v]) => (current as unknown as Record<string, unknown>)[k] !== (v ?? null),
    );
    if (!changed.length) return false;
    const now = at.toISOString();
    const extra =
      fields.status === undefined ? "" : fields.status === "hecha" ? ", completed_at = ?" : ", completed_at = NULL";
    await this.db
      .prepare(`UPDATE tasks SET ${changed.map(([k]) => `${k} = ?`).join(", ")}, updated_at = ?${extra} WHERE id = ?`)
      .bind(...changed.map(([, v]) => v ?? null), now, ...(fields.status === "hecha" ? [now] : []), id)
      .run();
    for (const [k, v] of changed) {
      await this.db
        .prepare(`INSERT INTO task_events (task_id, at, field, old_value, new_value) VALUES (?, ?, ?, ?, ?)`)
        .bind(id, now, k, (current as unknown as Record<string, unknown>)[k] ?? null, v ?? null)
        .run();
    }
    return true;
  }

  // ───────────── Avisos ─────────────
  // Todas las transiciones son condicionales (WHERE status = ...) para que dos ejecuciones
  // del cron, o un toque repetido, no produzcan efectos dobles.

  /** Programa un aviso. false si los índices únicos lo impiden (ya hay uno activo, o ya se avisó ese plazo). */
  async insertReminder(r: Pick<Reminder, "task_id" | "chat_id" | "kind" | "anchor" | "fire_at">, at: Date): Promise<boolean> {
    const res = await this.db
      .prepare(
        `INSERT OR IGNORE INTO reminders (task_id, chat_id, kind, anchor, fire_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(r.task_id, r.chat_id, r.kind, r.anchor, r.fire_at, at.toISOString())
      .run();
    return res.meta.changes > 0;
  }

  async getReminder(id: number): Promise<Reminder | null> {
    return this.db.prepare(`SELECT * FROM reminders WHERE id = ?`).bind(id).first<Reminder>();
  }

  /** Avisos programados o en envío de una tarea. */
  async activeReminders(taskId: number): Promise<Reminder[]> {
    const r = await this.db
      .prepare(`SELECT * FROM reminders WHERE task_id = ? AND status IN ('scheduled', 'sending') ORDER BY fire_at`)
      .bind(taskId)
      .all<Reminder>();
    return r.results;
  }

  /** Cancela un aviso que todavía no se empezó a enviar. */
  async cancelReminder(id: number): Promise<boolean> {
    const r = await this.db
      .prepare(`UPDATE reminders SET status = 'cancelled' WHERE id = ? AND status = 'scheduled'`)
      .bind(id)
      .run();
    return r.meta.changes > 0;
  }

  /** Vuelve a la cola los avisos que quedaron "enviando" (el Worker se cortó a mitad). */
  async requeueStuckReminders(before: Date): Promise<number> {
    const r = await this.db
      .prepare(`UPDATE reminders SET status = 'scheduled' WHERE status = 'sending' AND claimed_at < ?`)
      .bind(before.toISOString())
      .run();
    return r.meta.changes;
  }

  async dueReminders(now: Date, limit = 50): Promise<Reminder[]> {
    const r = await this.db
      .prepare(`SELECT * FROM reminders WHERE status = 'scheduled' AND fire_at <= ? ORDER BY fire_at, id LIMIT ?`)
      .bind(now.toISOString(), limit)
      .all<Reminder>();
    return r.results;
  }

  /** Reserva un aviso para enviarlo. false si otra ejecución ya lo tomó. */
  async claimReminder(id: number, at: Date): Promise<boolean> {
    const r = await this.db
      .prepare(
        `UPDATE reminders SET status = 'sending', claimed_at = ?, attempts = attempts + 1
         WHERE id = ? AND status = 'scheduled'`,
      )
      .bind(at.toISOString(), id)
      .run();
    return r.meta.changes > 0;
  }

  /** Cierra un aviso reservado: enviado, cancelado, fallido o de vuelta a la cola. */
  async finishReminder(
    id: number,
    to: "sent" | "cancelled" | "failed" | "scheduled",
    at: Date,
    extra: { messageId?: number; retryAt?: Date; error?: string } = {},
  ): Promise<void> {
    // En un UPDATE de SQLite todas las expresiones leen la fila vieja: original_fire_at
    // guarda la hora programada original antes de que fire_at pase a la del reintento.
    await this.db
      .prepare(
        `UPDATE reminders SET status = ?,
           sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END,
           message_id = COALESCE(?, message_id),
           original_fire_at = CASE WHEN ? IS NULL THEN original_fire_at ELSE COALESCE(original_fire_at, fire_at) END,
           fire_at = COALESCE(?, fire_at),
           last_error = COALESCE(?, last_error)
         WHERE id = ? AND status = 'sending'`,
      )
      .bind(
        to,
        to,
        at.toISOString(),
        extra.messageId ?? null,
        extra.retryAt?.toISOString() ?? null,
        extra.retryAt?.toISOString() ?? null,
        extra.error ?? null,
        id,
      )
      .run();
  }

  /** ¿Ya falló definitivamente el aviso de este plazo? (No se reprograma solo; sí al reabrir la tarea.) */
  async hasFailedReminder(taskId: number, kind: ReminderKind, anchor: string): Promise<boolean> {
    const r = await this.db
      .prepare(`SELECT 1 AS x FROM reminders WHERE task_id = ? AND kind = ? AND anchor = ? AND status = 'failed' LIMIT 1`)
      .bind(taskId, kind, anchor)
      .first();
    return r !== null;
  }

  /** Avisos fallidos de los que el usuario todavía no se enteró, con la tarea. */
  async unreportedFailures(limit = 20): Promise<(Reminder & { patient: string | null; action: string; task_status: TaskStatus })[]> {
    const r = await this.db
      .prepare(
        `SELECT r.*, t.patient, t.action, t.status AS task_status FROM reminders r JOIN tasks t ON t.id = r.task_id
         WHERE r.status = 'failed' AND r.reported_at IS NULL ORDER BY r.chat_id, r.fire_at LIMIT ?`,
      )
      .bind(limit)
      .all<Reminder & { patient: string | null; action: string; task_status: TaskStatus }>();
    return r.results;
  }

  async markReported(ids: number[], at: Date): Promise<void> {
    for (const id of ids) {
      await this.db.prepare(`UPDATE reminders SET reported_at = ? WHERE id = ? AND reported_at IS NULL`).bind(at.toISOString(), id).run();
    }
  }

  /** Último cambio de estado de una tarea (para "Deshacer"). */
  async lastStatusEvent(taskId: number): Promise<{ id: number; at: string; old_value: TaskStatus; new_value: TaskStatus } | null> {
    return this.db
      .prepare(
        `SELECT id, at, old_value, new_value FROM task_events WHERE task_id = ? AND field = 'status' ORDER BY id DESC LIMIT 1`,
      )
      .bind(taskId)
      .first();
  }

  /** Notas de las que salió una tarea, con su hora. */
  async taskNotes(taskId: number): Promise<{ text: string; sent_at: string }[]> {
    const r = await this.db
      .prepare(
        `SELECT n.text, n.sent_at FROM task_notes l JOIN notes n ON n.id = l.note_id
         WHERE l.task_id = ? ORDER BY n.sent_at, n.message_id`,
      )
      .bind(taskId)
      .all<{ text: string; sent_at: string }>();
    return r.results;
  }

  /** Cuándo pasó la tarea a "en espera" por última vez (o cuándo se creó, si nació así). */
  async waitingSince(taskId: number): Promise<string | null> {
    const ev = await this.db
      .prepare(
        `SELECT at FROM task_events WHERE task_id = ? AND field = 'status' AND new_value = 'en_espera'
         ORDER BY id DESC LIMIT 1`,
      )
      .bind(taskId)
      .first<{ at: string }>();
    if (ev) return ev.at;
    const t = await this.db.prepare(`SELECT created_at FROM tasks WHERE id = ?`).bind(taskId).first<{ created_at: string }>();
    return t?.created_at ?? null;
  }

  // ───────────── Respuestas pendientes ─────────────

  async saveInputPrompt(chatId: number, messageId: number, p: InputPrompt, at: Date): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO input_prompts (chat_id, message_id, target, target_id, field, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(chatId, messageId, p.target, p.target_id, p.field, at.toISOString())
      .run();
  }

  async getInputPrompt(chatId: number, messageId: number): Promise<InputPrompt | null> {
    return this.db
      .prepare(`SELECT target, target_id, field FROM input_prompts WHERE chat_id = ? AND message_id = ?`)
      .bind(chatId, messageId)
      .first<InputPrompt>();
  }

  /** Borra pedidos de edición (de tareas y de fichas) que nunca se respondieron. Devuelve cuántos. */
  async deleteInputPromptsBefore(before: Date): Promise<number> {
    const r = await this.db
      .prepare(`DELETE FROM input_prompts WHERE created_at < ?`)
      .bind(before.toISOString())
      .run();
    const p = await this.db
      .prepare(`DELETE FROM patient_prompts WHERE created_at < ?`)
      .bind(before.toISOString())
      .run();
    return r.meta.changes + p.meta.changes;
  }

  async deleteInputPrompt(chatId: number, messageId: number): Promise<void> {
    await this.db
      .prepare(`DELETE FROM input_prompts WHERE chat_id = ? AND message_id = ?`)
      .bind(chatId, messageId)
      .run();
  }

  // ───────────── Pacientes (v0.5) ─────────────

  async findActivePatient(chatId: number, alias: string): Promise<Patient | null> {
    return this.db
      .prepare(`SELECT * FROM patients WHERE chat_id = ? AND alias = ? COLLATE NOCASE AND status = 'activo'`)
      .bind(chatId, alias)
      .first<Patient>();
  }

  /** Crea la ficha. Si ya existe un activo con ese alias (doble toque, reintento), devuelve ese. */
  async createPatient(chatId: number, alias: string, at: Date): Promise<{ patient: Patient; created: boolean }> {
    const r = await this.db
      .prepare(
        `INSERT OR IGNORE INTO patients (chat_id, alias, bed, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(chatId, alias, /^\d{1,3}[a-z]?$/i.test(alias) ? alias : null, at.toISOString(), at.toISOString())
      .run();
    const patient = (await this.findActivePatient(chatId, alias))!;
    return { patient, created: r.meta.changes > 0 };
  }

  async getPatient(id: number): Promise<Patient | null> {
    return this.db.prepare(`SELECT * FROM patients WHERE id = ?`).bind(id).first<Patient>();
  }

  async listPatients(chatId: number, status: Patient["status"]): Promise<Patient[]> {
    const order = status === "activo" ? "alias COLLATE NOCASE, id" : "discharged_at DESC, id DESC";
    const r = await this.db
      .prepare(`SELECT * FROM patients WHERE chat_id = ? AND status = ? ORDER BY ${order} LIMIT 60`)
      .bind(chatId, status)
      .all<Patient>();
    // Orden natural del alias: "2" antes que "10".
    return status === "activo"
      ? r.results.sort((a, b) => a.alias.localeCompare(b.alias, "es", { numeric: true, sensitivity: "base" }))
      : r.results;
  }

  async countPatients(chatId: number, status: Patient["status"]): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM patients WHERE chat_id = ? AND status = ?`)
      .bind(chatId, status)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  /** Cambia un campo y lo registra en el historial. Devuelve false si no cambió nada. */
  async setPatientField(id: number, field: PatientField | "sex", value: string | Sex | null, at: Date): Promise<boolean> {
    const current = await this.getPatient(id);
    if (!current || current.status !== "activo" || current[field] === value) return false;
    await this.db
      .prepare(`UPDATE patients SET ${field} = ?, updated_at = ? WHERE id = ? AND status = 'activo'`)
      .bind(value, at.toISOString(), id)
      .run();
    await this.db
      .prepare(`INSERT INTO patient_events (patient_id, at, field, old_value, new_value) VALUES (?, ?, ?, ?, ?)`)
      .bind(id, at.toISOString(), field, current[field], value)
      .run();
    return true;
  }

  async setPatientStatus(id: number, status: Patient["status"], at: Date): Promise<boolean> {
    const from = status === "activo" ? "egresado" : "activo";
    const r = await this.db
      .prepare(
        `UPDATE patients SET status = ?, discharged_at = ?, updated_at = ? WHERE id = ? AND status = ?`,
      )
      .bind(status, status === "egresado" ? at.toISOString() : null, at.toISOString(), id, from)
      .run();
    if (!r.meta.changes) return false;
    await this.db
      .prepare(`INSERT INTO patient_events (patient_id, at, field, old_value, new_value) VALUES (?, ?, 'status', ?, ?)`)
      .bind(id, at.toISOString(), from, status)
      .run();
    return true;
  }

  /** Pacientes de las tareas abiertas (para contar las de una ficha por alias). */
  async openTaskPatients(chatId: number): Promise<string[]> {
    const r = await this.db
      .prepare(`SELECT patient FROM tasks WHERE chat_id = ? AND status IN ('pendiente', 'en_espera') AND patient IS NOT NULL`)
      .bind(chatId)
      .all<{ patient: string }>();
    return r.results.map((x) => x.patient);
  }

  async savePatientPrompt(
    chatId: number,
    messageId: number,
    p: { patient_id: number; field: PatientField; view_id: number | null },
    at: Date,
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO patient_prompts (chat_id, message_id, patient_id, field, view_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(chatId, messageId, p.patient_id, p.field, p.view_id, at.toISOString())
      .run();
  }

  async getPatientPrompt(
    chatId: number,
    messageId: number,
  ): Promise<{ patient_id: number; field: PatientField; view_id: number | null } | null> {
    return this.db
      .prepare(`SELECT patient_id, field, view_id FROM patient_prompts WHERE chat_id = ? AND message_id = ?`)
      .bind(chatId, messageId)
      .first();
  }

  async deletePatientPrompt(chatId: number, messageId: number): Promise<void> {
    await this.db
      .prepare(`DELETE FROM patient_prompts WHERE chat_id = ? AND message_id = ?`)
      .bind(chatId, messageId)
      .run();
  }
}

type RawBatch = Omit<Batch, "alerts" | "no_action"> & { alerts: string; no_action: string };
type RawItem = Omit<DraftItem, "alerts" | "noteIds" | "notes"> & { alerts: string };

function parseBatch(r: RawBatch): Batch {
  return { ...r, alerts: JSON.parse(r.alerts), no_action: JSON.parse(r.no_action) };
}
