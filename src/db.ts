/**
 * Acceso a datos. Usa solo el subconjunto de la API de D1 que necesitamos,
 * para poder probarlo con node:sqlite en los tests.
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

export interface Note {
  id: number;
  message_id: number;
  text: string;
  sent_at: string;
  received_at: string;
  edited_at: string | null;
  status: "inbox" | "processed" | "discarded";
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

export class Repo {
  constructor(private readonly db: Database) {}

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
      .prepare(`SELECT status FROM notes WHERE chat_id = ? AND message_id = ?`)
      .bind(chatId, messageId)
      .first<{ status: string }>();
    if (!existing) return "not_found";
    if (existing.status !== "inbox") return "not_inbox";
    await this.db
      .prepare(`UPDATE notes SET text = ?, edited_at = ? WHERE chat_id = ? AND message_id = ?`)
      .bind(text, at.toISOString(), chatId, messageId)
      .run();
    return "updated";
  }

  async listInbox(chatId: number): Promise<Note[]> {
    const r = await this.db
      .prepare(
        `SELECT id, message_id, text, sent_at, received_at, edited_at, status
         FROM notes WHERE chat_id = ? AND status = 'inbox'
         ORDER BY sent_at, message_id`,
      )
      .bind(chatId)
      .all<Note>();
    return r.results;
  }

  async countInbox(chatId: number): Promise<number> {
    const r = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM notes WHERE chat_id = ? AND status = 'inbox'`)
      .bind(chatId)
      .first<{ n: number }>();
    return r?.n ?? 0;
  }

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
}
