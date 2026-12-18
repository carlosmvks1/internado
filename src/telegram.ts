/** Tipos mínimos de la Bot API de Telegram y un cliente HTTP. */

export interface User {
  id: number;
  is_bot: boolean;
  first_name: string;
}
export interface Chat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
}
export interface Message {
  message_id: number;
  date: number; // segundos Unix
  edit_date?: number;
  from?: User;
  chat: Chat;
  text?: string;
  caption?: string;
  reply_to_message?: Message;
}
export interface CallbackQuery {
  id: string;
  from: User;
  message?: Message;
  data?: string;
}
export interface Update {
  update_id: number;
  message?: Message;
  edited_message?: Message;
  callback_query?: CallbackQuery;
}

export interface InlineButton {
  text: string;
  callback_data: string;
  /** F1: botón que abre la Mini App en ese punto del teclado. Si está, Telegram no recibe callback_data. */
  web_app?: { url: string };
}
export type Keyboard = InlineButton[][];

export interface SendOptions {
  replyTo?: number;
  miniAppUrl?: string;
  keyboard?: Keyboard;
  /** Pide al usuario responder a este mensaje (abre el teclado en modo respuesta). */
  forceReply?: { placeholder?: string };
  /** F1: el texto viene en HTML de Telegram (solo <b>; el resto escapado con esc()). */
  html?: boolean;
}

/** Opciones de formato de una edición. */
export interface EditOptions {
  rich?: string;
  html?: boolean;
}

/** Lo que el bot necesita de Telegram. Permite reemplazarlo en tests. */
export interface TelegramClient {
  /** Devuelve el message_id del (último) mensaje enviado. */
  sendMessage(chatId: number, text: string, opts?: SendOptions): Promise<number>;
  sendDocument(chatId: number, filename: string, document: Blob): Promise<void>;
  /** Reemplaza texto y botones de un mensaje. Sin keyboard, quita los botones. */
  editMessage(chatId: number, messageId: number, text: string, keyboard?: Keyboard, miniAppUrl?: string, opts?: EditOptions): Promise<void>;
  answerCallback(callbackId: string, text?: string): Promise<void>;
  /** Borra un mensaje (en chats privados, del bot o del usuario, con menos de 48 h). */
  deleteMessage(chatId: number, messageId: number): Promise<void>;
  /** Reacciona a un mensaje. Solo admite emojis de la lista oficial (ej. 👍). */
  react(chatId: number, messageId: number, emoji: string): Promise<void>;
}

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    readonly status: number,
    readonly description: string,
    /** Segundos que Telegram pide esperar (429), si los indicó. */
    readonly retryAfter?: number,
  ) {
    super(`Telegram ${method} → ${status}: ${description}`);
  }
}

function inlineKeyboard(rows: Keyboard = [], url?: string) {
  const launch = url ? [[{ text: "Abrir Ronda MD", web_app: { url } }]] : [];
  const wire = rows.map((row) => row.map((b) => (b.web_app ? { text: b.text, web_app: b.web_app } : b)));
  return { inline_keyboard: [...launch, ...wire] };
}

/** Escapa texto para parse_mode HTML de Telegram. Todo texto escrito por el usuario pasa por aquí. */
export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const MAX_MESSAGE_LENGTH = 4096;
const MAX_RETRY_AFTER_S = 15;

export class HttpTelegramClient implements TelegramClient {
  constructor(
    private readonly token: string,
    // Envolver fetch: en Workers, llamarlo como método de otro objeto lanza "Illegal invocation".
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  private async call<T = unknown>(method: string, body: unknown): Promise<T> {
    const multipart = body instanceof FormData;
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetchFn(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: "POST",
        headers: multipart ? undefined : { "content-type": "application/json" },
        body: multipart ? body : JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: T;
        description?: string;
        parameters?: { retry_after?: number };
      };
      if (res.ok && data.ok !== false) return data.result as T;
      // Límite de frecuencia: esperar lo que Telegram indique y reintentar.
      const wait = data.parameters?.retry_after;
      if (res.status === 429 && wait !== undefined && wait <= MAX_RETRY_AFTER_S && attempt < 3) {
        await this.sleep(wait * 1000);
        continue;
      }
      throw new TelegramApiError(method, res.status, data.description ?? res.statusText, wait);
    }
  }

  async sendDocument(chatId: number, filename: string, document: Blob): Promise<void> {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("document", document, filename);
    await this.call("sendDocument", form);
  }

  async sendMessage(chatId: number, text: string, opts: SendOptions = {}): Promise<number> {
    const chunks = splitMessage(text);
    let id = 0;
    for (const [i, chunk] of chunks.entries()) {
      const last = i === chunks.length - 1;
      const markup = !last
        ? undefined
        : opts.miniAppUrl || opts.keyboard
          ? inlineKeyboard(opts.keyboard, opts.miniAppUrl)
          : opts.forceReply
            ? { force_reply: true, input_field_placeholder: opts.forceReply.placeholder }
            : undefined;
      const msg = await this.call<{ message_id: number }>("sendMessage", {
        chat_id: chatId,
        text: chunk,
        ...(opts.html ? { parse_mode: "HTML" } : {}),
        ...(opts.replyTo && i === 0
          ? { reply_parameters: { message_id: opts.replyTo, allow_sending_without_reply: true } }
          : {}),
        ...(markup ? { reply_markup: markup } : {}),
      });
      id = msg?.message_id ?? 0;
    }
    return id;
  }

  async editMessage(chatId: number, messageId: number, text: string, keyboard?: Keyboard, miniAppUrl?: string, opts: EditOptions = {}): Promise<void> {
    // F0: nunca recortar en silencio. Un texto que no entra se rechaza aquí y quien llama lo envía
    // como mensajes nuevos (sendMessage lo divide por líneas sin perder nada).
    if (opts.rich) {
      try {
        await this.call("editMessageText", {
          chat_id: chatId, message_id: messageId, rich_message: { html: opts.rich },
          reply_markup: inlineKeyboard(keyboard, miniAppUrl),
        });
        return;
      } catch (err) {
        if (!(err instanceof TelegramApiError) || err.status !== 400) throw err;
        if (/not modified/i.test(err.description)) return;
        // Clientes/versiones sin formato enriquecido: el mismo contenido en texto plano.
      }
    }
    if (text.length > MAX_MESSAGE_LENGTH) throw new TelegramApiError("editMessageText", 400, "message is too long");
    try {
      await this.call("editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text,
        ...(opts.html ? { parse_mode: "HTML" } : {}),
        reply_markup: inlineKeyboard(keyboard, miniAppUrl),
      });
    } catch (e) {
      // Tocar dos veces el mismo botón produce "message is not modified": no es un error.
      if (e instanceof TelegramApiError && /not modified/i.test(e.description)) return;
      throw e;
    }
  }

  async answerCallback(callbackId: string, text?: string): Promise<void> {
    await this.call("answerCallbackQuery", { callback_query_id: callbackId, ...(text ? { text } : {}) });
  }

  async setWebhook(url: string, secretToken: string): Promise<void> {
    await this.call("setWebhook", {
      url,
      secret_token: secretToken,
      allowed_updates: ["message", "edited_message", "callback_query"], // = ALLOWED_UPDATES en index.ts
      drop_pending_updates: false,
    });
  }

  async setMyCommands(commands: { command: string; description: string }[]): Promise<void> {
    await this.call("setMyCommands", { commands });
  }

  async deleteMessage(chatId: number, messageId: number): Promise<void> {
    await this.call("deleteMessage", { chat_id: chatId, message_id: messageId });
  }

  async getWebhookInfo(): Promise<{ url: string; allowed_updates?: string[] }> {
    return this.call("getWebhookInfo", {});
  }

  async react(chatId: number, messageId: number, emoji: string): Promise<void> {
    await this.call("setMessageReaction", {
      chat_id: chatId,
      message_id: messageId,
      reaction: [{ type: "emoji", emoji }],
    });
  }
}

/** Divide un texto largo en trozos que Telegram acepte, cortando por líneas. */
export function splitMessage(text: string, max = MAX_MESSAGE_LENGTH): string[] {
  if (text.length <= max) return [text];
  const chunks: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    let rest = line;
    while (rest.length > max) {
      if (current) chunks.push(current), (current = "");
      chunks.push(rest.slice(0, max));
      rest = rest.slice(max);
    }
    const candidate = current ? `${current}\n${rest}` : rest;
    if (candidate.length > max) {
      chunks.push(current);
      current = rest;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
