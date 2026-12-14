/** Entorno de prueba: base SQLite real con el esquema de D1, Telegram e IA simulados. */
import { handleUpdate, type Deps } from "../src/bot";
import type { AiRunner } from "../src/ai/interpreter";
import { Repo } from "../src/db";
import { runBatch } from "../src/process";
import type { Keyboard, Message, SendOptions, TelegramClient } from "../src/telegram";
import { createTestDb } from "./sqlite-d1";

export const ME = 111;
export const STRANGER = 999;
export const TZ = "America/Tegucigalpa"; // UTC-6

export interface Sent {
  id: number;
  chatId: number;
  text: string;
  keyboard?: Keyboard;
  forceReply?: boolean;
  replyTo?: number;
}

export class FakeTelegram implements TelegramClient {
  sent: Sent[] = [];
  /** Estado actual de cada mensaje del bot (después de ediciones). */
  messages = new Map<number, Sent>();
  edits: { messageId: number; text: string }[] = [];
  answers: { id: string; text?: string }[] = [];
  reactions: { chatId: number; messageId: number; emoji: string }[] = [];
  failReactions = false;
  failSends = false;
  private nextId = 100_000;

  async sendMessage(chatId: number, text: string, opts: SendOptions = {}) {
    if (this.failSends) throw new Error("network");
    const m: Sent = { id: this.nextId++, chatId, text, keyboard: opts.keyboard, forceReply: !!opts.forceReply, replyTo: opts.replyTo };
    this.sent.push(m);
    this.messages.set(m.id, m);
    return m.id;
  }
  async editMessage(chatId: number, messageId: number, text: string, keyboard?: Keyboard) {
    this.edits.push({ messageId, text });
    this.messages.set(messageId, { id: messageId, chatId, text, keyboard });
  }
  async answerCallback(id: string, text?: string) {
    this.answers.push({ id, text });
  }
  async react(chatId: number, messageId: number, emoji: string) {
    if (this.failReactions) throw new Error("reaction failed");
    this.reactions.push({ chatId, messageId, emoji });
  }
  get lastText() {
    return this.sent.at(-1)?.text ?? "";
  }
  get lastAnswer() {
    return this.answers.at(-1)?.text;
  }
  /** Busca, en el estado actual de los mensajes, el botón cuyo texto contiene `label` dentro de un mensaje que contiene `where`. */
  findButton(label: string | RegExp, where?: string | RegExp): { messageId: number; data: string } {
    const match = (s: string, p: string | RegExp) => (typeof p === "string" ? s.includes(p) : p.test(s));
    for (const m of [...this.messages.values()].reverse()) {
      if (where && !match(m.text, where)) continue;
      for (const row of m.keyboard ?? []) {
        for (const b of row) if (match(b.text, label)) return { messageId: m.id, data: b.callback_data };
      }
    }
    throw new Error(`Botón no encontrado: ${label} en ${where ?? "cualquier mensaje"}`);
  }
}

export class FakeAi implements AiRunner {
  calls = 0;
  /** Respuesta a devolver; una función permite inspeccionar el prompt. */
  constructor(public respond: (input: Record<string, unknown>) => unknown = () => ({ tasks: [], no_action: [] })) {}
  async run(_model: string, input: Record<string, unknown>) {
    this.calls++;
    return { response: await this.respond(input) };
  }
}

export function setup() {
  const db = createTestDb();
  const tg = new FakeTelegram();
  const ai = new FakeAi();
  const queue: number[] = [];
  let clock = new Date("2027-02-01T13:00:00Z"); // 07:00 en Honduras
  let nextUpdate = 1;
  let nextMessage = 1;
  let nextCallback = 1;

  const deps: Deps = {
    repo: new Repo(db),
    tg,
    config: { allowedUserId: ME, timeZone: TZ },
    now: () => clock,
    ai,
    model: "test-model",
    enqueue: async (id) => {
      queue.push(id);
    },
  };

  const msg = (text: string | undefined, opts: { from?: number; at?: Date; id?: number; replyTo?: number } = {}): Message => {
    const from = opts.from ?? ME;
    return {
      message_id: opts.id ?? nextMessage++,
      date: Math.floor((opts.at ?? clock).getTime() / 1000),
      from: { id: from, is_bot: false, first_name: "x" },
      chat: { id: from, type: "private" },
      ...(text !== undefined ? { text } : {}),
      ...(opts.replyTo ? { reply_to_message: { message_id: opts.replyTo, date: 0, chat: { id: from, type: "private" } } } : {}),
    };
  };
  const send = (m: Message) => handleUpdate({ update_id: nextUpdate++, message: m }, deps);
  const say = (text: string, opts?: Parameters<typeof msg>[1]) => send(msg(text, opts));
  const press = (data: string, opts: { messageId?: number; from?: number } = {}) => {
    const from = opts.from ?? ME;
    return handleUpdate(
      {
        update_id: nextUpdate++,
        callback_query: {
          id: String(nextCallback++),
          from: { id: from, is_bot: false, first_name: "x" },
          data,
          ...(opts.messageId ? { message: { message_id: opts.messageId, date: 0, chat: { id: from, type: "private" } } } : {}),
        },
      },
      deps,
    );
  };
  /** Toca un botón visible por su texto. */
  const tap = async (label: string | RegExp, where?: string | RegExp) => {
    const b = tg.findButton(label, where);
    await press(b.data, { messageId: b.messageId });
  };
  /** Ejecuta los procesamientos encolados, como lo haría el consumidor de la cola. */
  const drainQueue = async () => {
    while (queue.length) await runBatch(queue.shift()!, deps);
  };

  return {
    db, tg, ai, deps, queue, msg, send, say, press, tap, drainQueue,
    setClock: (d: Date) => void (clock = d),
    get clock() {
      return clock;
    },
  };
}
