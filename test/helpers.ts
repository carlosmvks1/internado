/** Dobles de prueba: D1 sobre node:sqlite (con las migraciones reales), Telegram y la IA. */
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { AiRunner } from "../src/ai/interpreter";
import type { Deps } from "../src/bot";
import { Repo, type Database, type Statement } from "../src/db";
import type { EditOptions, Keyboard, SendOptions, TelegramClient } from "../src/telegram";

export function makeDb(): { db: Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) raw.exec(readFileSync(new URL(f, dir), "utf8"));
  const prepare = (sql: string, values: unknown[] = []): Statement => {
    const n = values.length;
    if (n > 100) throw new Error("D1: demasiados parámetros (" + n + " > 100)");
    const args = () => values.map((v) => (v === undefined ? null : v)) as never[];
    return {
      bind: (...v) => prepare(sql, v),
      first: async <T>() => (raw.prepare(sql).get(...args()) as T) ?? null,
      all: async <T>() => ({ results: raw.prepare(sql).all(...args()) as T[] }),
      run: async () => {
        const r = raw.prepare(sql).run(...args());
        return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
      },
    };
  };
  return { db: { prepare: (sql) => prepare(sql) }, raw };
}

export interface Sent {
  chatId: number;
  id: number;
  text: string;
  opts?: SendOptions;
}

export class FakeTelegram implements TelegramClient {
  sent: Sent[] = [];
  documents: { chatId: number; filename: string; document: Blob }[] = [];
  edits: { messageId: number; text: string; keyboard?: Keyboard; html?: boolean }[] = [];
  answers: (string | undefined)[] = [];
  /** Si no es null: deja pasar esa cantidad de envíos y hace fallar el siguiente (una vez). */
  failAfter: number | null = null;
  private nextId = 1000;

  /** Errores que lanzarán los próximos envíos, en orden. */
  failNext: Error[] = [];

  async sendMessage(chatId: number, text: string, opts?: SendOptions): Promise<number> {
    const next = this.failNext.shift();
    if (next) throw next;
    if (this.failAfter !== null && this.failAfter-- === 0) {
      this.failAfter = null;
      throw new Error("Telegram caído");
    }
    const id = this.nextId++;
    this.sent.push({ chatId, id, text, opts });
    return id;
  }
  async sendDocument(chatId: number, filename: string, document: Blob): Promise<void> {
    this.documents.push({ chatId, filename, document });
  }
  /** Simula mensajes que ya no se pueden editar (viejos o borrados). */
  failEdits = false;
  async editMessage(_chatId: number, messageId: number, text: string, keyboard?: Keyboard, _url?: string, opts?: EditOptions): Promise<void> {
    if (this.failEdits) throw new Error("Bad Request: message can't be edited");
    this.edits.push({ messageId, text, keyboard, html: opts?.html });
  }
  async answerCallback(_id: string, text?: string): Promise<void> {
    this.answers.push(text);
  }
  deleted: number[] = [];
  async deleteMessage(_chatId: number, messageId: number): Promise<void> {
    this.deleted.push(messageId);
  }
  async react(): Promise<void> {}
}

export class FakeAi implements AiRunner {
  calls = 0;
  constructor(public response: unknown) {}
  async run(): Promise<unknown> {
    this.calls++;
    if (this.response instanceof Error) throw this.response;
    return { response: this.response };
  }
}

export const USER = 42;
export const CHAT = 42;

export function makeDeps(ai: AiRunner, start = new Date("2026-12-05T13:00:00Z")) {
  const { db, raw } = makeDb();
  const tg = new FakeTelegram();
  const clock = { now: start };
  const queue: number[] = [];
  const deps: Deps = {
    repo: new Repo(db),
    tg,
    config: { allowedUserId: USER, timeZone: "America/Tegucigalpa" },
    now: () => clock.now,
    ai,
    enqueue: async (id) => void queue.push(id),
  };
  return { deps, tg, raw, clock, queue };
}

/**
 * Fichas de los pacientes que usan las pruebas anteriores a v0.5 («A», «B», «Cama 1»…).
 * Desde v0.5.1 ninguna propuesta se guarda sin ingreso identificado, así que esas pruebas
 * (avisos, plazos, borrador) parten de un chat con fichas, como lo usaría el interno hoy.
 * Las letras se resuelven por siglas; «Cama N», por la cama N. Abiertas antes de cualquier nota.
 */
export const LEGACY_LABELS = ["A", "B", "C", "K", "Cama 1", "Cama 2", "Cama 3", "Cama 7", "Cama 12"];

export function seedFichas(raw: DatabaseSync, labels: string[] = LEGACY_LABELS, chatId = CHAT): void {
  const at = "2026-11-01T12:00:00.000Z";
  labels.forEach((label, i) => {
    const bed = /^cama\s*(\S+)$/i.exec(label)?.[1] ?? `9${i}`;
    const alias = /^cama/i.test(label) ? `P${bed}` : label;
    const p = raw.prepare(`INSERT INTO patients (chat_id, alias, created_at, updated_at) VALUES (?, ?, ?, ?)`).run(chatId, alias, at, at);
    const e = raw
      .prepare(`INSERT INTO episodes (chat_id, patient_id, bed, opened_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
      .run(chatId, Number(p.lastInsertRowid), bed, at, at);
    raw.prepare(`INSERT INTO bed_assignments (chat_id, episode_id, bed, from_at) VALUES (?, ?, ?, ?)`).run(chatId, Number(e.lastInsertRowid), bed, at);
  });
}

/** makeDeps con las fichas de LEGACY_LABELS ya creadas. */
export function makeDepsWithFichas(ai: AiRunner, start?: Date) {
  const ctx = makeDeps(ai, start);
  seedFichas(ctx.raw);
  return ctx;
}

let messageId = 1;
export function textUpdate(text: string, date = new Date("2026-12-05T12:00:00Z")) {
  const id = messageId++;
  return {
    update_id: id,
    message: {
      message_id: id,
      date: Math.floor(date.getTime() / 1000),
      from: { id: USER, is_bot: false, first_name: "Dr" },
      chat: { id: CHAT, type: "private" as const },
      text,
    },
  };
}

export function task(n: number, extra: Record<string, unknown> = {}) {
  return {
    n,
    patient: "A",
    category: "laboratorio",
    action: `tarea ${n}`,
    status: "pendiente",
    due_time: null,
    due_kind: null,
    due_text: null,
    depends_on: null,
    source_notes: [n],
    doubt: null,
    ...extra,
  };
}

export function callback(data: string, messageId = 1, text?: string) {
  return {
    update_id: Math.floor(Math.random() * 1e9),
    callback_query: {
      id: "cb",
      from: { id: USER, is_bot: false, first_name: "Dr" },
      message: { message_id: messageId, date: 0, chat: { id: CHAT, type: "private" as const }, text },
      data,
    },
  };
}
