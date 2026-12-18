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
  batch?<T = unknown>(statements: Statement[]): Promise<{ results: T[]; meta: { changes: number } }[]>;
}

import { FIELDS, cleanBed } from "./patients";
import { ENTRY_KINDS } from "./patients";
import type { Certainty, Entry, EntryKind, EntrySource, Episode, EpisodeScreen, EpisodeStatus, EpisodeView, Patient, TextField } from "./patients";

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

/** Tipo de pieza propuesta por /procesar: una pieza del registro o un encargo (tarea). */
export type PieceKind = EntryKind | "encargo";

export interface NewDraftItem extends TaskFields {
  n: number;
  kind: PieceKind;
  /** Solo impresiones: certeza tal como la dijo el Dr. */
  certainty: Certainty | null;
  /** Frase exacta de la nota. */
  quote: string | null;
  /** Estudio o indicación al que se refiere. */
  subject: string | null;
  source: EntrySource;
  /** n de otras piezas del mismo borrador con las que se relaciona. */
  related: number[];
  /** Ingreso resuelto sin ambigüedad para «patient» a la hora de la nota; null si no se pudo. */
  episode_id: number | null;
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
  patient_label: string | null;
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
  /** Ingreso al que pertenece. null = anotada solo con cama o letra, sin vincular. */
  episode_id: number | null;
  /** Etiqueta actual del paciente vinculado ("ABC · cama 8"); null si no está vinculada. */
  patient_label: string | null;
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

// Hijas antes que padres. Los hijos sin chat_id se acotan en SQL, sin listas de IDs enlazadas.
const ROTATION_SCOPE = {
  draft_item_notes: "item_id IN (SELECT id FROM draft_items WHERE batch_id IN (SELECT id FROM batches WHERE chat_id = ?))",
  task_notes: "task_id IN (SELECT id FROM tasks WHERE chat_id = ?)",
  task_events: "task_id IN (SELECT id FROM tasks WHERE chat_id = ?)",
  entry_notes: "entry_id IN (SELECT id FROM entries WHERE chat_id = ?)",
  record_events: "patient_id IN (SELECT id FROM patients WHERE chat_id = ?)",
  reminders: "chat_id = ?",
  input_prompts: "chat_id = ?",
  patient_prompts: "chat_id = ?",
  bed_assignments: "chat_id = ?",
  tasks: "chat_id = ?",
  entries: "chat_id = ?",
  draft_items: "batch_id IN (SELECT id FROM batches WHERE chat_id = ?)",
  notes: "chat_id = ?",
  shifts: "chat_id = ?",
  batches: "chat_id = ?",
  episodes: "chat_id = ?",
  patients: "chat_id = ?",
};

interface RotationRows {
  patients: Patient;
  episodes: Episode;
  tasks: Omit<Task, "notes" | "patient_label">;
  entries: Omit<Entry, "notes">;
  notes: Note;
  bed_assignments: { episode_id: number; bed: string; from_at: string; to_at: string | null };
}

export type RotationSnapshot = {
  [T in keyof typeof ROTATION_SCOPE]: (T extends keyof RotationRows ? RotationRows[T] : Record<string, unknown>)[];
};

type RotationDeleted = { patients: number; tasks: number; notes: number };
export type RotationCounts = RotationDeleted & {
  active: number; discharged: number; open: number; done: number; entries: number;
};

const ROTATION_BUSY = "SELECT 1 FROM batches WHERE chat_id = ? AND status IN ('queued', 'interpreting')";

export class Repo {
  constructor(private readonly db: Database) {}

  async rotationCounts(chat: number): Promise<RotationCounts> {
    return (await this.db.prepare(`WITH
      admission_counts AS (
        SELECT COUNT(CASE WHEN status = 'activo' THEN 1 END) AS active,
               COUNT(CASE WHEN status = 'egresado' THEN 1 END) AS discharged
        FROM episodes WHERE chat_id = ?
      ),
      task_counts AS (
        SELECT COUNT(*) AS tasks, COUNT(CASE WHEN status = 'hecha' THEN 1 END) AS done
        FROM tasks WHERE chat_id = ?
      )
      SELECT (SELECT COUNT(*) FROM patients WHERE chat_id = ?) AS patients,
             active, discharged, tasks - done AS open, done, tasks,
             (SELECT COUNT(*) FROM entries WHERE chat_id = ?) AS entries,
             (SELECT COUNT(*) FROM notes WHERE chat_id = ?) AS notes
      FROM admission_counts, task_counts
    `).bind(chat, chat, chat, chat, chat).first<RotationCounts>())!;
  }

  async rotationSnapshot(chat: number): Promise<RotationSnapshot> {
    const tables = Object.entries(ROTATION_SCOPE);
    const statements = tables.map(([table, scope]) =>
      this.db.prepare(`SELECT * FROM ${table} WHERE ${scope} ORDER BY rowid`).bind(chat));
    const results = this.db.batch
      ? await this.db.batch(statements)
      : await Promise.all(statements.map(statement => statement.all()));
    return Object.fromEntries(tables.map(([table], i) => [table, results[i]!.results])) as RotationSnapshot;
  }

  async deleteRotation(chat: number): Promise<RotationDeleted | null> {
    const tables = Object.entries(ROTATION_SCOPE);
    const statements = tables.map(([table, scope]) => this.db.prepare(
      `DELETE FROM ${table} WHERE ${scope} AND NOT EXISTS (${ROTATION_BUSY})`,
    ).bind(chat, chat));
    const busy = this.db.prepare(`SELECT EXISTS (${ROTATION_BUSY}) AS busy`).bind(chat);
    const deleted: RotationDeleted = { patients: 0, tasks: 0, notes: 0 };
    const count = (i: number, changes: number) => {
      const table = tables[i]?.[0];
      if (table === "patients" || table === "tasks" || table === "notes") deleted[table] = changes;
    };
    if (this.db.batch) {
      const results = await this.db.batch<{ busy: number }>([busy, ...statements]);
      if (results[0]!.results[0]!.busy) return null;
      results.slice(1).forEach((result, i) => count(i, result.meta.changes));
    } else {
      if ((await busy.first<{ busy: number }>())!.busy) return null;
      for (const [i, statement] of statements.entries()) count(i, (await statement.run()).meta.changes);
      if ((await busy.first<{ busy: number }>())!.busy) return null;
    }
    return deleted;
  }

  private async queryIdChunks<T>(
    ids: readonly number[],
    query: (placeholders: string, chunk: number[]) => Promise<T[] | void>,
  ): Promise<T[]> {
    const uniqueIds = [...new Set(ids)];
    const results: T[] = [];
    for (let i = 0; i < uniqueIds.length; i += 90) {
      const chunk = uniqueIds.slice(i, i + 90);
      const rows = await query(chunk.map(() => "?").join(","), chunk);
      if (rows) results.push(...rows);
    }
    return results;
  }

  /** La Mini App nunca necesita el texto completo de una nota de varias camas. */
  async miniEntries(chat: number, episode: number) {
    return (await this.db.prepare(
      `SELECT id, kind, certainty, source, subject, text, observed_at FROM entries
       WHERE chat_id = ? AND episode_id = ? ORDER BY id DESC LIMIT 301`
    ).bind(chat, episode).all<Pick<Entry, "id"|"kind"|"certainty"|"source"|"subject"|"text"|"observed_at">>()).results;
  }

  /** Datos de seguimiento en bloque para no hacer dos consultas por tarea en cada refresco. */
  async miniWaiting(chat: number) {
    return (await this.db.prepare(
      `SELECT t.id,
        COALESCE((SELECT at FROM task_events WHERE task_id=t.id AND field='status' AND new_value='en_espera'
          ORDER BY id DESC LIMIT 1),t.created_at) AS since,
        (SELECT MIN(fire_at) FROM reminders WHERE task_id=t.id AND chat_id=t.chat_id AND status IN ('scheduled','sending')
          AND (kind='followup' OR (kind='snooze' AND anchor LIKE 'followup:%'))) AS followup
       FROM tasks t WHERE t.chat_id=? AND t.status='en_espera'
       ORDER BY t.due_at IS NULL, t.due_at, t.created_at, t.id LIMIT 100`
    ).bind(chat).all<{id:number;since:string;followup:string|null}>()).results;
  }

  async miniCounts(chat: number, startOfDay: string) {
    return this.db.prepare(
      `SELECT (SELECT COUNT(*) FROM tasks WHERE chat_id=? AND status='hecha' AND completed_at>=?) AS doneToday,
        (SELECT COUNT(*) FROM draft_items d JOIN batches b ON b.id=d.batch_id
          WHERE b.chat_id=? AND b.status='draft' AND d.decision='pending') AS draftUndecided`
    ).bind(chat,startOfDay,chat).first<{doneToday:number;draftUndecided:number}>();
  }

  async miniTasks(chat: number, done: boolean, episode?: number) {
    const scope = episode === undefined ? "" : " AND t.episode_id = ?";
    const order = done ? "t.completed_at DESC, t.id DESC" : "t.due_at IS NULL, t.due_at, t.created_at, t.id";
    return (await this.db.prepare(
      `${TASK_SELECT} WHERE t.chat_id = ? AND t.status ${done ? "=" : "<>"} 'hecha'
       AND (t.episode_id IS NULL OR (e.chat_id = t.chat_id AND p.chat_id = t.chat_id))${scope}
       ORDER BY ${order} LIMIT ${done ? 31 : 101}`
    ).bind(chat, ...(episode === undefined ? [] : [episode])).all<Omit<Task, "notes">>()).results;
  }

  // Compara y agrega en una sola sentencia. Un reintento con la misma versión no duplica.
  async addFromMini(e: EpisodeView, lastId: number, text: string, at: Date,
    item: { kind: "pendiente"; label: string } | { kind: "clinico"|"resultado"|"indicacion"|"motivo"; source: EntrySource }) {
    const now = at.toISOString();
    const task = item.kind === "pendiente";
    const insert = task
      ? `INSERT INTO tasks (chat_id, episode_id, patient, category, action, status, priority, created_at, updated_at)
         SELECT e.chat_id, e.id, ?, 'encargo', ?, 'pendiente', ?, ?, ?`
      : `INSERT INTO entries (chat_id, episode_id, kind, source, text, quote, observed_at, created_at)
         SELECT e.chat_id, e.id, ?, ?, ?, ?, ?, ?`;
    const values = task ? [item.label, text, NO_PRIORITY, now, now] : [item.kind, item.source, text, text, now, now];
    const r = await this.db.prepare(`${insert}
      FROM episodes e JOIN patients p ON e.patient_id = p.id AND p.chat_id = e.chat_id
      WHERE e.id = ? AND e.chat_id = ? AND e.status = 'activo' AND e.bed IS ? AND p.alias = ?
      AND (SELECT COALESCE(MAX(id),0) FROM ${task ? "tasks" : "entries"} WHERE episode_id=e.id AND chat_id=e.chat_id) = ?`)
      .bind(...values, e.id, e.chat_id, e.bed, e.alias, lastId).run();
    return r.meta.changes === 1;
  }

  async lastMiniTaskId(chat: number, episode: number) {
    const row = await this.db.prepare("SELECT COALESCE(MAX(id),0) AS latest FROM tasks WHERE chat_id=? AND episode_id=?")
      .bind(chat, episode).first<{latest:number}>();
    return row!.latest;
  }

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
    const sql = `UPDATE notes SET batch_id = NULL WHERE batch_id = ? AND status = 'inbox'`;
    if (!noteIds) {
      await this.db.prepare(sql).bind(batchId).run();
      return;
    }
    await this.queryIdChunks(noteIds, async (placeholders, chunk) => {
      await this.db.prepare(`${sql} AND id IN (${placeholders})`).bind(batchId, ...chunk).run();
    });
  }

  async returnBatchNotes(chatId: number, batchId: number, noteIds: readonly number[]): Promise<void> {
    await this.queryIdChunks(noteIds, async (placeholders, chunk) => {
      await this.db
        .prepare(`UPDATE notes SET status = 'inbox', batch_id = NULL
                  WHERE chat_id = ? AND batch_id = ? AND id IN (${placeholders})`)
        .bind(chatId, batchId, ...chunk)
        .run();
    });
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

  async releaseFailedBatchNotes(): Promise<void> {
    await this.db
      .prepare(`UPDATE notes SET batch_id = NULL WHERE status = 'inbox'
                AND batch_id IN (SELECT id FROM batches WHERE status IN ('failed'))`)
      .run();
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
              depends_on_n, doubt, alerts, mark, due_at, episode_id, kind, certainty, quote, subject, source, related)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          batchId, it.n, it.patient, it.category, it.action, it.status, it.priority,
          it.due_time, it.due_kind, it.due_text, it.depends_on_n, it.doubt, JSON.stringify(it.alerts),
          it.doubt || it.alerts.length ? "review" : "in",
          it.due_at,
          it.episode_id,
          it.kind, it.certainty, it.quote, it.subject, it.source, JSON.stringify(it.related),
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
      .prepare(`SELECT i.*, b.chat_id, CASE WHEN e.id IS NULL THEN NULL
             WHEN e.status = 'egresado' THEN p.alias || ' · egresado'
             WHEN e.bed IS NULL THEN p.alias || ' · sin cama'
             ELSE p.alias || ' · cama ' || e.bed END AS patient_label
           FROM draft_items i JOIN batches b ON b.id = i.batch_id
           LEFT JOIN episodes e ON e.id = i.episode_id LEFT JOIN patients p ON p.id = e.patient_id WHERE i.id = ?`)
      .bind(id)
      .first<RawItem>();
    if (!row) return null;
    const [item] = await this.attachItemNotes([row]);
    return item!;
  }

  async listItems(batchId: number): Promise<DraftItem[]> {
    const r = await this.db
      .prepare(
        `SELECT i.*, b.chat_id, CASE WHEN e.id IS NULL THEN NULL
             WHEN e.status = 'egresado' THEN p.alias || ' · egresado'
             WHEN e.bed IS NULL THEN p.alias || ' · sin cama'
             ELSE p.alias || ' · cama ' || e.bed END AS patient_label
           FROM draft_items i JOIN batches b ON b.id = i.batch_id
           LEFT JOIN episodes e ON e.id = i.episode_id LEFT JOIN patients p ON p.id = e.patient_id
         WHERE i.batch_id = ? ORDER BY i.n`,
      )
      .bind(batchId)
      .all<RawItem>();
    return this.attachItemNotes(r.results);
  }

  private async attachItemNotes(rows: RawItem[]): Promise<DraftItem[]> {
    const ids = rows.map((r) => r.id);
    const links = await this.queryIdChunks(ids, async (placeholders, chunk) => (await this.db
      .prepare(
        `SELECT l.item_id, n.id AS note_id, n.text FROM draft_item_notes l JOIN notes n ON n.id = l.note_id
         WHERE l.item_id IN (${placeholders}) ORDER BY n.sent_at, n.message_id`,
      )
      .bind(...chunk)
      .all<{ item_id: number; note_id: number; text: string }>()).results);
    return rows.map((r) => {
      const mine = links.filter((l) => l.item_id === r.id);
      return {
        ...r,
        alerts: JSON.parse(r.alerts) as string[],
        related: JSON.parse(r.related) as number[],
        noteIds: mine.map((l) => l.note_id),
        notes: mine.map((l) => l.text),
      };
    });
  }

  async setItemMessage(id: number, messageId: number): Promise<void> {
    await this.db.prepare(`UPDATE draft_items SET message_id = ? WHERE id = ?`).bind(messageId, id).run();
  }

  /** Edita una tarea propuesta mientras siga sin decidir. */
  async updateItem(
    id: number,
    fields: Partial<TaskFields & Pick<NewDraftItem, "kind" | "certainty" | "doubt" | "alerts">>,
  ): Promise<boolean> {
    // Las alertas van en la misma escritura que el campo: la traza de una decisión y el valor elegido
    // nunca quedan a medias.
    const entries = Object.entries(fields).map(([k, v]) => [k, k === "alerts" ? JSON.stringify(v) : v] as const);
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
            due_time, due_kind, due_text, due_at, created_at, updated_at, completed_at, episode_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        item.chat_id, item.id, item.patient, item.category, item.action, item.status, item.priority,
        item.due_time, item.due_kind, item.due_text, item.due_at ?? null, now, now,
        item.status === "hecha" ? now : null,
        item.episode_id ?? null,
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
    const row = await this.db.prepare(`${TASK_SELECT} WHERE t.id = ?`).bind(id).first<Task>();
    if (!row) return null;
    const [task] = await this.attachTaskNotes([row]);
    return task!;
  }

  async listTasks(chatId: number, statuses: TaskStatus[], limit = 100): Promise<Task[]> {
    const order =
      statuses.length === 1 && statuses[0] === "hecha"
        ? "t.completed_at DESC"
        : "t.due_at IS NULL, t.due_at, t.due_time IS NULL, t.due_time, t.created_at, t.id";
    const r = await this.db
      .prepare(
        `${TASK_SELECT} WHERE t.chat_id = ? AND t.status IN (${statuses.map(() => "?").join(",")})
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

  async countDoneSince(chatId: number, sinceIso: string): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM tasks WHERE chat_id = ? AND status = 'hecha' AND completed_at >= ?`)
      .bind(chatId, sinceIso)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  private async attachTaskNotes(rows: Task[]): Promise<Task[]> {
    const ids = rows.map((r) => r.id);
    const links = await this.queryIdChunks(ids, async (placeholders, chunk) => (await this.db
      .prepare(
        `SELECT l.task_id, n.text FROM task_notes l JOIN notes n ON n.id = l.note_id
         WHERE l.task_id IN (${placeholders}) ORDER BY n.sent_at, n.message_id`,
      )
      .bind(...chunk)
      .all<{ task_id: number; text: string }>()).results);
    return rows.map((r) => ({ ...r, notes: links.filter((l) => l.task_id === r.id).map((l) => l.text) }));
  }

  /** Cambia campos de una tarea y registra cada cambio en el historial. */
  async updateTask(id: number, fields: Partial<TaskFields>, at: Date, expected?: Task): Promise<boolean> {
    const current = await this.db.prepare(`SELECT * FROM tasks WHERE id = ?`).bind(id).first<Task>();
    if (!current) return false;
    const changed = Object.entries(fields).filter(
      ([k, v]) => (current as unknown as Record<string, unknown>)[k] !== (v ?? null),
    );
    if (!changed.length) return false;
    const now = at.toISOString();
    const extra =
      fields.status === undefined ? "" : fields.status === "hecha" ? ", completed_at = ?" : ", completed_at = NULL";
    // A stale Mini App view must not overwrite a newer Telegram edit.
    const guard = expected ? ` AND chat_id = ? AND updated_at = ? AND status = ? AND episode_id IS ?
      AND patient IS ? AND action = ? AND due_at IS ? AND due_text IS ? AND due_time IS ? AND due_kind IS ?
      AND (episode_id IS NULL OR EXISTS (SELECT 1 FROM episodes e JOIN patients p ON p.id = e.patient_id
        WHERE e.id = tasks.episode_id AND e.chat_id = tasks.chat_id AND p.chat_id = e.chat_id
          AND (CASE WHEN e.status = 'egresado' THEN p.alias || ' · egresado'
          WHEN e.bed IS NULL THEN p.alias || ' · sin cama' ELSE p.alias || ' · cama ' || e.bed END) = ?))` : "";
    const result = await this.db
      .prepare(`UPDATE tasks SET ${changed.map(([k]) => `${k} = ?`).join(", ")}, updated_at = ?${extra} WHERE id = ?${guard}`)
      .bind(...changed.map(([, v]) => v ?? null), now, ...(fields.status === "hecha" ? [now] : []), id,
        ...(expected ? [expected.chat_id, expected.updated_at, expected.status, expected.episode_id,
          expected.patient, expected.action, expected.due_at, expected.due_text, expected.due_time, expected.due_kind, expected.patient_label] : []))
      .run();
    if (!result.meta.changes) return false;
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
  async unreportedFailures(limit = 20): Promise<(Reminder & FailureTask)[]> {
    // F0: con el ingreso y su etiqueta, para nombrar al paciente igual que en el tablero.
    const r = await this.db
      .prepare(
        `SELECT r.*, t.patient, t.action, t.episode_id, t.status AS task_status, CASE WHEN e.id IS NULL THEN NULL
             WHEN e.status = 'egresado' THEN p.alias || ' · egresado'
             WHEN e.bed IS NULL THEN p.alias || ' · sin cama'
             ELSE p.alias || ' · cama ' || e.bed END AS patient_label
         FROM reminders r JOIN tasks t ON t.id = r.task_id
         LEFT JOIN episodes e ON e.id = t.episode_id LEFT JOIN patients p ON p.id = e.patient_id
         WHERE r.status = 'failed' AND r.reported_at IS NULL ORDER BY r.chat_id, r.fire_at LIMIT ?`,
      )
      .bind(limit)
      .all<Reminder & FailureTask>();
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

  // ───────────── Pacientes, ingresos y camas (v0.5) ─────────────
  // El paciente es la identidad (id estable); el ingreso agrupa lo clínico; la cama es un dato del
  // ingreso con historial (bed_assignments). Nada de esta sección borra filas.

  private async event(patientId: number, episodeId: number | null, field: string, oldV: unknown, newV: unknown, at: Date) {
    await this.db
      .prepare(`INSERT INTO record_events (patient_id, episode_id, at, field, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(patientId, episodeId, at.toISOString(), field, oldV ?? null, newV ?? null)
      .run();
  }

  async getEpisode(id: number): Promise<EpisodeView | null> {
    return this.db.prepare(`${EP_SELECT} WHERE e.id = ?`).bind(id).first<EpisodeView>();
  }

  async listEpisodes(chatId: number, status: EpisodeStatus, limit = 60): Promise<EpisodeView[]> {
    const order = status === "activo" ? "e.id" : "e.discharged_at DESC, e.id DESC";
    const r = await this.db
      .prepare(`${EP_SELECT} WHERE e.chat_id = ? AND e.status = ? ORDER BY ${order} LIMIT ?`)
      .bind(chatId, status, limit)
      .all<EpisodeView>();
    if (status !== "activo") return r.results;
    // Por cama en orden natural ("2" antes que "10"); sin cama al final.
    return r.results.sort((a, b) =>
      a.bed === null ? 1 : b.bed === null ? -1 : a.bed.localeCompare(b.bed, "es", { numeric: true, sensitivity: "base" }),
    );
  }

  async countEpisodes(chatId: number, status: EpisodeStatus): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM episodes WHERE chat_id = ? AND status = ?`)
      .bind(chatId, status)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  async episodesOfPatient(patientId: number): Promise<EpisodeView[]> {
    const r = await this.db.prepare(`${EP_SELECT} WHERE e.patient_id = ? ORDER BY e.opened_at, e.id`).bind(patientId).all<EpisodeView>();
    return r.results;
  }

  /** Quién ocupa ahora una cama. */
  async occupant(chatId: number, bed: string): Promise<EpisodeView | null> {
    return this.db
      .prepare(`${EP_SELECT} WHERE e.chat_id = ? AND e.status = 'activo' AND e.bed = ? COLLATE NOCASE`)
      .bind(chatId, bed)
      .first<EpisodeView>();
  }

  /**
   * /paciente <texto>: ingresos activos cuya cama actual o siglas coinciden y, para las siglas,
   * también el último ingreso de pacientes sin ingreso activo (para poder reingresarlos).
   */
  async searchEpisodes(chatId: number, q: string): Promise<EpisodeView[]> {
    const bed = cleanBed(q);
    const active = await this.db
      .prepare(
        `${EP_SELECT} WHERE e.chat_id = ? AND e.status = 'activo' AND (e.bed = ? COLLATE NOCASE OR p.alias = ? COLLATE NOCASE)
         ORDER BY e.id`,
      )
      .bind(chatId, bed, q.trim())
      .all<EpisodeView>();
    const past = await this.latestDischargedByAlias(chatId, q.trim());
    return [...active.results, ...past];
  }

  /** Último ingreso de cada paciente con esas siglas que hoy no está ingresado. */
  async latestDischargedByAlias(chatId: number, alias: string): Promise<EpisodeView[]> {
    const r = await this.db
      .prepare(
        `${EP_SELECT} WHERE e.chat_id = ? AND p.alias = ? COLLATE NOCASE AND e.id = (
           SELECT MAX(id) FROM episodes x WHERE x.patient_id = p.id)
         AND e.status = 'egresado' ORDER BY e.discharged_at DESC LIMIT 6`,
      )
      .bind(chatId, alias)
      .all<EpisodeView>();
    return r.results;
  }

  /** Ingresos activos con esas siglas. */
  async activeByAlias(chatId: number, alias: string): Promise<EpisodeView[]> {
    const r = await this.db
      .prepare(`${EP_SELECT} WHERE e.chat_id = ? AND e.status = 'activo' AND p.alias = ? COLLATE NOCASE ORDER BY e.id`)
      .bind(chatId, alias)
      .all<EpisodeView>();
    return r.results;
  }

  private async assignBed(chatId: number, episodeId: number, bed: string, at: Date): Promise<void> {
    await this.db
      .prepare(`INSERT INTO bed_assignments (chat_id, episode_id, bed, from_at) VALUES (?, ?, ?, ?)`)
      .bind(chatId, episodeId, bed, at.toISOString())
      .run();
  }

  private async releaseBed(episodeId: number, at: Date): Promise<void> {
    await this.db
      .prepare(`UPDATE bed_assignments SET to_at = ? WHERE episode_id = ? AND to_at IS NULL`)
      .bind(at.toISOString(), episodeId)
      .run();
  }

  /** Paciente nuevo (identidad nueva) con su primer ingreso. */
  async createPatient(chatId: number, alias: string, bed: string | null, at: Date): Promise<BedResult> {
    if (bed) {
      const occ = await this.occupant(chatId, bed);
      if (occ) return { ok: false, reason: "bed_taken", occupant: occ };
    }
    const now = at.toISOString();
    const p = await this.db
      .prepare(`INSERT INTO patients (chat_id, alias, created_at, updated_at) VALUES (?, ?, ?, ?)`)
      .bind(chatId, alias, now, now)
      .run();
    const patientId = p.meta.last_row_id;
    await this.event(patientId, null, "alta_en_ronda", null, alias, at);
    return this.openEpisode(chatId, patientId, bed, at);
  }

  /** Nuevo ingreso de un paciente que ya existe (reingreso). */
  async admit(patientId: number, bed: string | null, at: Date): Promise<BedResult> {
    const patient = await this.db.prepare(`SELECT * FROM patients WHERE id = ?`).bind(patientId).first<Patient>();
    if (!patient) return { ok: false, reason: "not_found" };
    const active = await this.db
      .prepare(`${EP_SELECT} WHERE e.patient_id = ? AND e.status = 'activo'`)
      .bind(patientId)
      .first<EpisodeView>();
    if (active) return { ok: false, reason: "has_active", occupant: active };
    if (bed) {
      const occ = await this.occupant(patient.chat_id, bed);
      if (occ) return { ok: false, reason: "bed_taken", occupant: occ };
    }
    return this.openEpisode(patient.chat_id, patientId, bed, at);
  }

  private async openEpisode(chatId: number, patientId: number, bed: string | null, at: Date): Promise<BedResult> {
    const now = at.toISOString();
    let id: number;
    try {
      const r = await this.db
        .prepare(`INSERT INTO episodes (chat_id, patient_id, bed, opened_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
        .bind(chatId, patientId, bed, now, now)
        .run();
      id = r.meta.last_row_id;
    } catch (err) {
      // Carrera con otro toque: el índice único protege la cama y el ingreso activo.
      if (!/UNIQUE/i.test(String(err))) throw err;
      const occ = bed ? await this.occupant(chatId, bed) : null;
      return occ ? { ok: false, reason: "bed_taken", occupant: occ } : { ok: false, reason: "has_active" };
    }
    if (bed) await this.assignBed(chatId, id, bed, at);
    await this.event(patientId, id, "ingreso", null, bed ? `cama ${bed}` : "sin cama", at);
    return { ok: true, episode: (await this.getEpisode(id))! };
  }

  /** Cambiar de cama (o dejar sin cama). Todo lo del ingreso sigue vinculado: solo cambia la cama. */
  async moveBed(episodeId: number, bed: string | null, at: Date): Promise<BedResult> {
    const e = await this.getEpisode(episodeId);
    if (!e) return { ok: false, reason: "not_found" };
    if (e.status !== "activo") return { ok: false, reason: "discharged" };
    if ((e.bed ?? "").toLowerCase() === (bed ?? "").toLowerCase()) return { ok: false, reason: "same" };
    if (bed) {
      const occ = await this.occupant(e.chat_id, bed);
      if (occ) return { ok: false, reason: "bed_taken", occupant: occ };
    }
    try {
      await this.db
        .prepare(`UPDATE episodes SET bed = ?, updated_at = ? WHERE id = ? AND status = 'activo'`)
        .bind(bed, at.toISOString(), episodeId)
        .run();
    } catch (err) {
      if (!/UNIQUE/i.test(String(err))) throw err;
      return { ok: false, reason: "bed_taken", occupant: (await this.occupant(e.chat_id, bed!))! };
    }
    await this.releaseBed(episodeId, at);
    if (bed) await this.assignBed(e.chat_id, episodeId, bed, at);
    await this.event(e.patient_id, episodeId, "cama", e.bed, bed, at);
    return { ok: true, episode: (await this.getEpisode(episodeId))! };
  }

  /** Egresar: cambia el estado del ingreso y libera la cama. No borra nada. */
  async discharge(episodeId: number, at: Date): Promise<boolean> {
    const e = await this.getEpisode(episodeId);
    if (!e || e.status !== "activo") return false;
    const r = await this.db
      .prepare(`UPDATE episodes SET status = 'egresado', discharged_at = ?, updated_at = ? WHERE id = ? AND status = 'activo'`)
      .bind(at.toISOString(), at.toISOString(), episodeId)
      .run();
    if (!r.meta.changes) return false;
    await this.releaseBed(episodeId, at);
    await this.event(e.patient_id, episodeId, "egreso", e.bed ? `cama ${e.bed}` : "sin cama", "egresado", at);
    return true;
  }

  /**
   * Corregir un egreso hecho por error: el mismo ingreso vuelve a estar activo.
   * - Si su última cama sigue libre y nadie la usó entretanto, se reabre la misma asignación (sin hueco).
   * - Si sigue libre pero otro la usó entretanto, vuelve a esa cama desde ahora.
   * - Si está ocupada, queda sin cama (bedLost) y hay que asignarle una.
   */
  async reopen(episodeId: number, at: Date): Promise<ReopenResult> {
    const e = await this.getEpisode(episodeId);
    if (!e) return { ok: false, reason: "not_found" };
    if (e.status !== "egresado") return { ok: false, reason: "not_discharged" };
    const latest = await this.db
      .prepare(`SELECT MAX(id) AS id FROM episodes WHERE patient_id = ?`)
      .bind(e.patient_id)
      .first<{ id: number }>();
    if (latest?.id !== e.id) return { ok: false, reason: "not_latest" };
    const occ = e.bed ? await this.occupant(e.chat_id, e.bed) : null;
    const bed = occ ? null : e.bed;
    const r = await this.db
      .prepare(`UPDATE episodes SET status = 'activo', discharged_at = NULL, bed = ?, updated_at = ? WHERE id = ? AND status = 'egresado'`)
      .bind(bed, at.toISOString(), episodeId)
      .run();
    if (!r.meta.changes) return { ok: false, reason: "not_discharged" };
    if (bed) {
      const last = await this.db
        .prepare(`SELECT id, to_at FROM bed_assignments WHERE episode_id = ? ORDER BY id DESC LIMIT 1`)
        .bind(episodeId)
        .first<{ id: number; to_at: string | null }>();
      const usedSince = last?.to_at
        ? await this.db
            .prepare(`SELECT 1 AS x FROM bed_assignments WHERE chat_id = ? AND bed = ? COLLATE NOCASE AND from_at >= ? AND episode_id <> ?`)
            .bind(e.chat_id, bed, last.to_at, episodeId)
            .first()
        : null;
      if (last && !usedSince) {
        await this.db.prepare(`UPDATE bed_assignments SET to_at = NULL WHERE id = ?`).bind(last.id).run();
      } else {
        await this.assignBed(e.chat_id, episodeId, bed, at);
      }
    }
    await this.event(e.patient_id, episodeId, "egreso_corregido", "egresado", bed ? `activo · cama ${bed}` : "activo · sin cama", at);
    return { ok: true, episode: (await this.getEpisode(episodeId))!, bedLost: occ ? { bed: e.bed!, occupant: occ } : undefined };
  }

  /** Cambia un dato de la ficha (del paciente o del ingreso) y lo registra. false si no cambió. */
  async setRecordField(episodeId: number, field: TextField | "sex", value: string | null, at: Date, expected?: EpisodeView): Promise<boolean> {
    const e = await this.getEpisode(episodeId);
    if (!e || e.status !== "activo") return false;
    const current = (e as unknown as Record<string, string | null>)[field] ?? null;
    if (current === value || (expected && expected[field] !== current)) return false;
    const onPatient = field === "sex" || FIELDS[field as TextField]?.scope === "patient";
    const guard = expected ? ` AND ${field} IS ? AND EXISTS (
      SELECT 1 FROM episodes e JOIN patients p ON p.id = e.patient_id
      WHERE e.id = ? AND e.patient_id = ? AND e.status = 'activo' AND e.chat_id = ? AND p.chat_id = e.chat_id
        AND p.alias = ? AND e.bed IS ?)` : "";
    const result = await this.db
      .prepare(`UPDATE ${onPatient ? "patients" : "episodes"} SET ${field} = ?, updated_at = ? WHERE id = ?${guard}`)
      .bind(value, at.toISOString(), onPatient ? e.patient_id : episodeId,
        ...(expected ? [current, expected.id, expected.patient_id, expected.chat_id, expected.alias, expected.bed] : []))
      .run();
    if (!result.meta.changes) return false;
    await this.event(e.patient_id, onPatient ? null : episodeId, field, current, value, at);
    return true;
  }

  // ───────────── Piezas clínicas y notas del ingreso ─────────────

  /** Guarda el texto original de lo anotado directamente en un ingreso (no pasa por /procesar). */
  async insertLinkedNote(n: NewNote & { episodeId: number }): Promise<number> {
    const r = await this.db
      .prepare(
        `INSERT OR IGNORE INTO notes (chat_id, message_id, text, sent_at, received_at, status, episode_id)
         VALUES (?, ?, ?, ?, ?, 'processed', ?)`,
      )
      .bind(n.chatId, n.messageId, n.text, n.sentAt.toISOString(), n.receivedAt.toISOString(), n.episodeId)
      .run();
    if (r.meta.changes) return r.meta.last_row_id;
    const row = await this.db
      .prepare(`SELECT id FROM notes WHERE chat_id = ? AND message_id = ?`)
      .bind(n.chatId, n.messageId)
      .first<{ id: number }>();
    return row!.id;
  }

  /** Corte explícito por ingreso. Las anotaciones tardías tienen un id posterior aunque la muestra sea anterior. */
  async lastRound(id: number) {
    return this.db.prepare("SELECT at, CAST(new_value AS INTEGER) AS cursor FROM record_events WHERE episode_id=? AND field='pase_presentado' ORDER BY id DESC LIMIT 1").bind(id).first<{at:string;cursor:number}>();
  }

  async markRound(chat: number, id: number, cursor: number, at: Date) {
    const result = await this.db.prepare(`INSERT INTO record_events (patient_id,episode_id,at,field,new_value)
      SELECT patient_id,id,?,'pase_presentado',? FROM episodes WHERE chat_id=? AND id=? AND status='activo'
      AND ? = (SELECT COALESCE(MAX(id),0) FROM entries WHERE episode_id=?)
      AND NOT EXISTS (SELECT 1 FROM record_events WHERE episode_id=? AND field='pase_presentado' AND CAST(new_value AS INTEGER)>=?)`)
      .bind(at.toISOString(), String(cursor), chat, id, cursor, id, id, cursor).run();
    return result.meta.changes === 1;
  }

  /** Un reintento de la misma nota no debe duplicar la pieza. */
  async insertEntry(
    x: {
      chatId: number;
      episodeId: number;
      kind: EntryKind;
      section?: "anamnesis" | "examen";
      certainty?: Certainty | null;
      source: EntrySource;
      text: string;
      observedAt: Date;
      noteId: number | null;
    },
    at: Date,
  ): Promise<number> {
    if (x.noteId !== null) {
      const dup = await this.db
        .prepare(`SELECT e.id FROM entries e JOIN entry_notes l ON l.entry_id = e.id WHERE l.note_id = ? AND e.kind = ?`)
        .bind(x.noteId, x.kind)
        .first<{ id: number }>();
      if (dup) return dup.id;
    }
    const r = await this.db
      .prepare(
        `INSERT INTO entries (chat_id, episode_id, kind, certainty, source, text, quote, subject, observed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        x.chatId, x.episodeId, x.kind, x.kind === "impresion" ? (x.certainty ?? "sospecha") : null, x.source,
        x.text, x.text, x.section ?? null, x.observedAt.toISOString(), at.toISOString(),
      )
      .run();
    const id = r.meta.last_row_id;
    if (x.noteId !== null) {
      await this.db.prepare(`INSERT OR IGNORE INTO entry_notes (entry_id, note_id) VALUES (?, ?)`).bind(id, x.noteId).run();
    }
    return id;
  }

  /**
   * Guarda en el registro una pieza confirmada de /procesar. Idempotente por source_item_id.
   * La fecha del dato es la de la nota más temprana que la originó. null si no tiene ingreso.
   */
  async createEntryFromItem(item: DraftItem, at: Date): Promise<number | null> {
    if (item.kind === "encargo" || item.episode_id === null) return null;
    const first = await this.db
      .prepare(
        `SELECT MIN(n.sent_at) AS t FROM draft_item_notes l JOIN notes n ON n.id = l.note_id WHERE l.item_id = ?`,
      )
      .bind(item.id)
      .first<{ t: string | null }>();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO entries
           (chat_id, episode_id, kind, certainty, source, text, quote, subject, observed_at, source_item_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        item.chat_id, item.episode_id, item.kind, item.kind === "impresion" ? (item.certainty ?? "sospecha") : null,
        item.source, item.action, item.quote, item.subject, first?.t ?? at.toISOString(), item.id, at.toISOString(),
      )
      .run();
    const row = await this.db.prepare(`SELECT id FROM entries WHERE source_item_id = ?`).bind(item.id).first<{ id: number }>();
    await this.db
      .prepare(`INSERT OR IGNORE INTO entry_notes (entry_id, note_id) SELECT ?, note_id FROM draft_item_notes WHERE item_id = ?`)
      .bind(row!.id, item.id)
      .run();
    return row!.id;
  }

  async listEntries(episodeId: number): Promise<Entry[]> {
    const r = await this.db
      .prepare(`SELECT * FROM entries WHERE episode_id = ? ORDER BY observed_at, id`)
      .bind(episodeId)
      .all<Omit<Entry, "notes">>();
    if (!r.results.length) return [];
    const links = await this.db
      .prepare(
        `SELECT l.entry_id, n.text FROM entry_notes l JOIN notes n ON n.id = l.note_id
         WHERE l.entry_id IN (SELECT id FROM entries WHERE episode_id=?) ORDER BY n.sent_at, n.message_id`,
      )
      .bind(episodeId)
      .all<{ entry_id: number; text: string }>();
    return r.results.map((x) => ({ ...x, notes: links.results.filter((l) => l.entry_id === x.id).map((l) => l.text) }));
  }

  /** Notas de origen de las tareas de un ingreso y la propuesta de /procesar de cada una. */
  async taskLinks(episodeId: number): Promise<{ task_id: number; source_item_id: number | null; noteIds: number[] }[]> {
    const t = await this.db
      .prepare(`SELECT id, source_item_id FROM tasks WHERE episode_id = ?`)
      .bind(episodeId)
      .all<{ id: number; source_item_id: number | null }>();
    const l = await this.db
      .prepare(`SELECT l.task_id, l.note_id FROM task_notes l JOIN tasks t ON t.id = l.task_id WHERE t.episode_id = ?`)
      .bind(episodeId)
      .all<{ task_id: number; note_id: number }>();
    return t.results.map((x) => ({
      task_id: x.id,
      source_item_id: x.source_item_id,
      noteIds: l.results.filter((y) => y.task_id === x.id).map((y) => y.note_id),
    }));
  }

  /** Notas de origen de las piezas del registro de un ingreso. */
  async entryNoteIds(episodeId: number): Promise<Map<number, number[]>> {
    const r = await this.db
      .prepare(`SELECT l.entry_id, l.note_id FROM entry_notes l JOIN entries e ON e.id = l.entry_id WHERE e.episode_id = ?`)
      .bind(episodeId)
      .all<{ entry_id: number; note_id: number }>();
    const m = new Map<number, number[]>();
    for (const x of r.results) m.set(x.entry_id, [...(m.get(x.entry_id) ?? []), x.note_id]);
    return m;
  }

  /** Piezas y encargos confirmados de un mismo borrador (para relacionarlas al redactar). */
  async batchLinks(itemIds: number[]): Promise<{ id: number; batch_id: number; n: number; related: number[]; noteIds: number[] }[]> {
    const items = await this.queryIdChunks(itemIds, async (placeholders, chunk) => (await this.db
      .prepare(`SELECT id, batch_id, n, related FROM draft_items WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<{ id: number; batch_id: number; n: number; related: string }>()).results);
    const links = await this.queryIdChunks(itemIds, async (placeholders, chunk) => (await this.db
      .prepare(`SELECT item_id, note_id FROM draft_item_notes WHERE item_id IN (${placeholders})`)
      .bind(...chunk)
      .all<{ item_id: number; note_id: number }>()).results);
    return items.sort((a, b) => a.id - b.id).map((x) => ({
      id: x.id,
      batch_id: x.batch_id,
      n: x.n,
      related: JSON.parse(x.related) as number[],
      noteIds: links.filter((l) => l.item_id === x.id).map((l) => l.note_id),
    }));
  }

  /**
   * Traza de las contradicciones con la nota que el usuario resolvió antes de guardar (v0.5.4): en el
   * historial del ingreso (pieza del registro) o de la tarea (encargo). Idempotente: confirmar dos veces
   * la misma propuesta no repite la traza.
   */
  async addResolutionEvents(
    target: { taskId: number } | { episodeId: number },
    events: { old_value: string; new_value: string }[],
    at: Date,
  ): Promise<void> {
    for (const ev of events) {
      if ("taskId" in target) {
        const dup = await this.db
          .prepare(`SELECT 1 AS x FROM task_events WHERE task_id = ? AND field = 'contradiccion' AND old_value = ?`)
          .bind(target.taskId, ev.old_value)
          .first();
        if (dup) continue;
        await this.db
          .prepare(`INSERT INTO task_events (task_id, at, field, old_value, new_value) VALUES (?, ?, 'contradiccion', ?, ?)`)
          .bind(target.taskId, at.toISOString(), ev.old_value, ev.new_value)
          .run();
      } else {
        const ep = await this.db.prepare(`SELECT patient_id FROM episodes WHERE id = ?`).bind(target.episodeId).first<{ patient_id: number }>();
        if (!ep) continue;
        const dup = await this.db
          .prepare(`SELECT 1 AS x FROM record_events WHERE episode_id = ? AND field = 'contradiccion' AND old_value = ?`)
          .bind(target.episodeId, ev.old_value)
          .first();
        if (dup) continue;
        await this.event(ep.patient_id, target.episodeId, "contradiccion", ev.old_value, ev.new_value, at);
      }
    }
  }

  async taskEvents(taskId: number): Promise<{ at: string; field: string; old_value: string | null; new_value: string | null }[]> {
    const r = await this.db
      .prepare(`SELECT at, field, old_value, new_value FROM task_events WHERE task_id = ? ORDER BY at, id`)
      .bind(taskId)
      .all<{ at: string; field: string; old_value: string | null; new_value: string | null }>();
    return r.results;
  }

  async recordEvents(episodeId: number): Promise<{ at: string; field: string; old_value: string | null; new_value: string | null }[]> {
    const r = await this.db
      .prepare(`SELECT at, field, old_value, new_value FROM record_events WHERE episode_id = ? ORDER BY at, id`)
      .bind(episodeId)
      .all<{ at: string; field: string; old_value: string | null; new_value: string | null }>();
    return r.results;
  }

  /** Pendiente anotado directamente en un ingreso (desde la ficha). Idempotente por nota. */
  async createEpisodeTask(chatId: number, episodeId: number, label: string, action: string, noteId: number, at: Date): Promise<number> {
    const dup = await this.db
      .prepare(`SELECT task_id FROM task_notes l JOIN tasks t ON t.id = l.task_id WHERE l.note_id = ? AND t.episode_id = ?`)
      .bind(noteId, episodeId)
      .first<{ task_id: number }>();
    if (dup) return dup.task_id;
    const now = at.toISOString();
    const r = await this.db
      .prepare(
        `INSERT INTO tasks (chat_id, patient, category, action, status, priority, created_at, updated_at, episode_id)
         VALUES (?, ?, 'encargo', ?, 'pendiente', ?, ?, ?, ?)`,
      )
      .bind(chatId, label, action, NO_PRIORITY, now, now, episodeId)
      .run();
    const taskId = r.meta.last_row_id;
    await this.db.prepare(`INSERT OR IGNORE INTO task_notes (task_id, note_id) VALUES (?, ?)`).bind(taskId, noteId).run();
    return taskId;
  }

  async tasksOfEpisode(episodeId: number): Promise<Task[]> {
    const r = await this.db.prepare(`${TASK_SELECT} WHERE t.episode_id = ? ORDER BY t.created_at, t.id`).bind(episodeId).all<Task>();
    return this.attachTaskNotes(r.results);
  }

  // ───────────── A quién se refiere «5» ─────────────

  /**
   * Ingresos a los que puede referirse lo escrito en una nota a cierta hora:
   * quien ocupaba esa cama a esa hora (historial de camas) y quien tenía esas siglas e
   * ingreso abierto a esa hora. Solo si hay exactamente uno se vincula solo.
   */
  async resolveLabel(chatId: number, label: string, at: Date): Promise<number[]> {
    // «cama 1 ABC» o «ABC cama 1»: cama y siglas juntas. Vale solo si las dos coinciden en un ingreso;
    // si apuntan a ingresos distintos, se devuelven ambos (queda para que el usuario elija).
    const bedFirst = /^\s*(?:cama\s*|c)?(\d+[a-z]?)\s*[,·:-]?\s*([A-Za-zÑñ]{2,4})\s*$/i.exec(label);
    const aliasFirst = /^\s*([A-Za-zÑñ]{2,4})\s*[,·:-]?\s*(?:cama\s*|c)(\d+[a-z]?)\s*$/i.exec(label);
    const pair = bedFirst ? { bed: bedFirst[1]!, alias: bedFirst[2]! } : aliasFirst ? { bed: aliasFirst[2]!, alias: aliasFirst[1]! } : null;
    if (pair && !/^cama$/i.test(pair.alias)) {
      const a = await this.resolveLabel(chatId, pair.bed, at);
      const b = await this.resolveLabel(chatId, pair.alias, at);
      if (!a.length || !b.length) return []; // Una etiqueta doble exige ambas identidades.
      const common = a.filter((x) => b.includes(x));
      return common.length ? common : [...new Set([...a, ...b])];
    }
    // «C3» = cama 3 (si no hay una cama llamada «C3»).
    const cBed = /^\s*c(\d+[a-z]?)\s*$/i.exec(label);
    if (cBed) {
      const asIs = await this.resolveExact(chatId, label, at);
      return asIs.length ? asIs : this.resolveExact(chatId, cBed[1]!, at);
    }
    return this.resolveExact(chatId, label, at);
  }

  private async resolveExact(chatId: number, label: string, at: Date): Promise<number[]> {
    const t = at.toISOString();
    const byBed = await this.db
      .prepare(
        `SELECT episode_id AS id FROM bed_assignments WHERE chat_id = ? AND bed = ? COLLATE NOCASE
         AND from_at <= ? AND (to_at IS NULL OR to_at > ?)`,
      )
      .bind(chatId, cleanBed(label), t, t)
      .all<{ id: number }>();
    const byAlias = await this.db
      .prepare(
        `SELECT e.id FROM episodes e JOIN patients p ON p.id = e.patient_id
         WHERE e.chat_id = ? AND p.alias = ? COLLATE NOCASE AND e.opened_at <= ? AND (e.discharged_at IS NULL OR e.discharged_at > ?)`,
      )
      .bind(chatId, label.trim(), t, t)
      .all<{ id: number }>();
    return [...new Set([...byBed.results, ...byAlias.results].map((x) => x.id))];
  }

  /** Hora de la nota más temprana de una propuesta (referencia para resolver «5»). */
  async itemNoteTime(itemId: number): Promise<Date | null> {
    const r = await this.db
      .prepare(`SELECT MIN(n.sent_at) AS at FROM draft_item_notes l JOIN notes n ON n.id = l.note_id WHERE l.item_id = ?`)
      .bind(itemId)
      .first<{ at: string | null }>();
    return r?.at ? new Date(r.at) : null;
  }

  /** Texto de las notas de una propuesta, en orden. */
  async itemNoteText(itemId: number): Promise<string> {
    const r = await this.db
      .prepare(`SELECT n.text FROM draft_item_notes l JOIN notes n ON n.id = l.note_id WHERE l.item_id = ? ORDER BY n.sent_at, n.id`)
      .bind(itemId)
      .all<{ text: string }>();
    return r.results.map((x) => x.text).join("\n");
  }

  async setItemAlerts(itemId: number, alerts: string[]): Promise<void> {
    await this.db
      .prepare(`UPDATE draft_items SET alerts = ? WHERE id = ? AND decision = 'pending'`)
      .bind(JSON.stringify(alerts), itemId)
      .run();
  }

  async setItemEpisode(itemId: number, episodeId: number | null): Promise<void> {
    await this.db.prepare(`UPDATE draft_items SET episode_id = ? WHERE id = ? AND decision = 'pending'`).bind(episodeId, itemId).run();
  }

  /** Tareas anotadas con cama o letra que todavía no pertenecen a ningún ingreso. */
  async unlinkedTasks(chatId: number): Promise<Task[]> {
    const r = await this.db
      .prepare(`${TASK_SELECT} WHERE t.chat_id = ? AND t.episode_id IS NULL AND t.patient IS NOT NULL ORDER BY t.created_at, t.id`)
      .bind(chatId)
      .all<Task>();
    return r.results.map((t) => ({ ...t, notes: [] }));
  }

  async countUnlinked(chatId: number): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM tasks WHERE chat_id = ? AND episode_id IS NULL AND patient IS NOT NULL`)
      .bind(chatId)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

  /** Vincula (o desvincula, con null) tareas a un ingreso. Cada cambio queda en el historial de la tarea. */
  async linkTasks(ids: number[], episodeId: number | null, at: Date): Promise<number> {
    let n = 0;
    for (const id of ids) {
      const cur = await this.db.prepare(`SELECT episode_id FROM tasks WHERE id = ?`).bind(id).first<{ episode_id: number | null }>();
      if (!cur || cur.episode_id === episodeId) continue;
      await this.db.prepare(`UPDATE tasks SET episode_id = ?, updated_at = ? WHERE id = ?`).bind(episodeId, at.toISOString(), id).run();
      await this.db
        .prepare(`INSERT INTO task_events (task_id, at, field, old_value, new_value) VALUES (?, ?, 'episode_id', ?, ?)`)
        .bind(id, at.toISOString(), cur.episode_id, episodeId)
        .run();
      n++;
    }
    return n;
  }

  async episodeCounts(episodeId: number): Promise<EpisodeScreen["counts"]> {
    const e = await this.db
      .prepare(`SELECT kind, COUNT(*) AS n FROM entries WHERE episode_id = ? GROUP BY kind`)
      .bind(episodeId)
      .all<{ kind: EntryKind; n: number }>();
    const t = await this.db
      .prepare(`SELECT status = 'hecha' AS done, COUNT(*) AS n FROM tasks WHERE episode_id = ? GROUP BY status = 'hecha'`)
      .bind(episodeId)
      .all<{ done: number; n: number }>();
    const of = (k: EntryKind) => e.results.find((x) => x.kind === k)?.n ?? 0;
    return {
      ...(Object.fromEntries(ENTRY_KINDS.map((k) => [k, of(k)])) as Record<EntryKind, number>),
      openTasks: t.results.find((x) => !x.done)?.n ?? 0,
      doneTasks: t.results.find((x) => x.done)?.n ?? 0,
    };
  }

  async savePatientPrompt(chatId: number, messageId: number, p: PatientPrompt, at: Date): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO patient_prompts (chat_id, message_id, episode_id, field, view_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(chatId, messageId, p.episode_id, p.field, p.view_id, at.toISOString())
      .run();
  }

  async getPatientPrompt(chatId: number, messageId: number): Promise<PatientPrompt | null> {
    return this.db
      .prepare(`SELECT episode_id, field, view_id FROM patient_prompts WHERE chat_id = ? AND message_id = ?`)
      .bind(chatId, messageId)
      .first<PatientPrompt>();
  }

  async deletePatientPrompt(chatId: number, messageId: number): Promise<void> {
    await this.db.prepare(`DELETE FROM patient_prompts WHERE chat_id = ? AND message_id = ?`).bind(chatId, messageId).run();
  }
}

/** Ingreso con los datos de su paciente. */
const EP_SELECT = `SELECT e.*, p.alias, p.sex, p.background FROM episodes e JOIN patients p ON p.id = e.patient_id AND p.chat_id = e.chat_id`;

/** Tareas con la etiqueta actual de su paciente ("ABC · cama 8") si están vinculadas. */
export interface FailureTask {
  patient: string | null;
  action: string;
  episode_id: number | null;
  patient_label: string | null;
  task_status: TaskStatus;
}

const TASK_SELECT = `SELECT t.*, CASE WHEN e.id IS NULL THEN NULL
    WHEN e.status = 'egresado' THEN p.alias || ' · egresado'
    WHEN e.bed IS NULL THEN p.alias || ' · sin cama'
    ELSE p.alias || ' · cama ' || e.bed END AS patient_label
  FROM tasks t LEFT JOIN episodes e ON e.id = t.episode_id LEFT JOIN patients p ON p.id = e.patient_id`;

export type BedResult =
  | { ok: true; episode: EpisodeView }
  | { ok: false; reason: "bed_taken" | "has_active"; occupant?: EpisodeView }
  | { ok: false; reason: "not_found" | "discharged" | "same"; occupant?: undefined };

export type ReopenResult =
  | { ok: true; episode: EpisodeView; bedLost?: { bed: string; occupant: EpisodeView } }
  | { ok: false; reason: "not_found" | "not_discharged" | "not_latest" };

export interface PatientPrompt {
  episode_id: number;
  /** Campo de la ficha, "bed", "readmit", "note:<código>" o "task:<id>". */
  field: string;
  view_id: number | null;
}

type RawBatch = Omit<Batch, "alerts" | "no_action"> & { alerts: string; no_action: string };
type RawItem = Omit<DraftItem, "alerts" | "noteIds" | "notes" | "related"> & { alerts: string; related: string };

function parseBatch(r: RawBatch): Batch {
  return { ...r, alerts: JSON.parse(r.alerts), no_action: JSON.parse(r.no_action) };
}
