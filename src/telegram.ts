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
}
export interface Update {
  update_id: number;
  message?: Message;
  edited_message?: Message;
}

/** Lo que el bot necesita de Telegram. Permite reemplazarlo en tests. */
export interface TelegramClient {
  sendMessage(chatId: number, text: string, replyTo?: number): Promise<void>;
  /** Reacciona a un mensaje. Solo admite emojis de la lista oficial (ej. 👍). */
  react(chatId: number, messageId: number, emoji: string): Promise<void>;
}

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    readonly status: number,
    description: string,
  ) {
    super(`Telegram ${method} → ${status}: ${description}`);
  }
}

const MAX_MESSAGE_LENGTH = 4096;

export class HttpTelegramClient implements TelegramClient {
  constructor(
    private readonly token: string,
    // Envolver fetch: en Workers, llamarlo como método de otro objeto lanza "Illegal invocation".
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  private async call(method: string, body: unknown): Promise<void> {
    const res = await this.fetchFn(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { description?: string };
      throw new TelegramApiError(method, res.status, data.description ?? res.statusText);
    }
  }

  async sendMessage(chatId: number, text: string, replyTo?: number): Promise<void> {
    for (const chunk of splitMessage(text)) {
      await this.call("sendMessage", {
        chat_id: chatId,
        text: chunk,
        ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      });
    }
  }

  async setWebhook(url: string, secretToken: string): Promise<void> {
    await this.call("setWebhook", {
      url,
      secret_token: secretToken,
      allowed_updates: ["message", "edited_message"],
      drop_pending_updates: false,
    });
  }

  async setMyCommands(commands: { command: string; description: string }[]): Promise<void> {
    await this.call("setMyCommands", { commands });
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
