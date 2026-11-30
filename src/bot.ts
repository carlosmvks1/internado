import type { Repo } from "./db";
import type { Message, TelegramClient, Update } from "./telegram";
import {
  COMING_SOON,
  EDIT_IGNORED,
  HELP,
  SAVED_EMOJI,
  SAVED_FALLBACK,
  UNSUPPORTED_MEDIA,
  comingSoon,
  formatTime,
} from "./messages";

export interface BotConfig {
  /** ID de Telegram del único usuario autorizado. 0 = modo configuración. */
  allowedUserId: number;
  timeZone: string;
}

export interface Deps {
  repo: Repo;
  tg: TelegramClient;
  config: BotConfig;
  now: () => Date;
}

/**
 * Procesa una actualización de Telegram.
 * Si lanza un error, el webhook responde 500 y Telegram reintenta;
 * la deduplicación por (chat, mensaje) hace que el reintento sea seguro.
 */
export async function handleUpdate(update: Update, deps: Deps): Promise<void> {
  const msg = update.message ?? update.edited_message;
  if (!msg || msg.chat.type !== "private" || !msg.from) return;

  if (!deps.config.allowedUserId) {
    // Modo configuración: solo informa el ID para completar ALLOWED_USER_ID.
    if (update.message?.text?.startsWith("/start")) {
      await deps.tg.sendMessage(
        msg.chat.id,
        `Modo configuración. Tu ID de Telegram es ${msg.from.id}. Guardalo como ALLOWED_USER_ID.`,
      );
    }
    return;
  }
  if (msg.from.id !== deps.config.allowedUserId) return; // ignorar a desconocidos en silencio

  if (update.edited_message) return handleEdit(update.edited_message, deps);

  if (msg.text === undefined) {
    await deps.tg.sendMessage(msg.chat.id, UNSUPPORTED_MEDIA, msg.message_id);
    return;
  }

  const command = parseCommand(msg.text);
  if (command) return handleCommand(command, msg, deps);

  return captureNote(msg as Message & { text: string }, deps);
}

export function parseCommand(text: string): string | null {
  const m = /^\/([a-zA-Z_]+)(?:@\w+)?(?:\s|$)/.exec(text.trim());
  return m ? m[1]!.toLowerCase() : null;
}

async function captureNote(msg: Message & { text: string }, deps: Deps): Promise<void> {
  const text = msg.text.trim();
  if (!text) return;
  // Primero persistir; solo después confirmar con 👍.
  await deps.repo.insertNote({
    chatId: msg.chat.id,
    messageId: msg.message_id,
    text,
    sentAt: new Date(msg.date * 1000),
    receivedAt: deps.now(),
  });
  try {
    await deps.tg.react(msg.chat.id, msg.message_id, SAVED_EMOJI);
  } catch {
    // Si la reacción falla, confirmar por texto. Si eso también falla, el error
    // sube, Telegram reintenta y la nota no se duplica.
    await deps.tg.sendMessage(msg.chat.id, SAVED_FALLBACK, msg.message_id);
  }
}

async function handleEdit(msg: Message, deps: Deps): Promise<void> {
  const text = msg.text?.trim();
  if (!text || parseCommand(text)) return;
  const at = msg.edit_date ? new Date(msg.edit_date * 1000) : deps.now();
  const result = await deps.repo.editNote(msg.chat.id, msg.message_id, text, at);
  if (result === "not_inbox") await deps.tg.sendMessage(msg.chat.id, EDIT_IGNORED, msg.message_id);
}

async function handleCommand(command: string, msg: Message, deps: Deps): Promise<void> {
  const chatId = msg.chat.id;
  const { repo, tg, config } = deps;
  const tz = config.timeZone;

  switch (command) {
    case "start":
    case "ayuda":
    case "help":
      return tg.sendMessage(chatId, HELP);

    case "pase": {
      const open = await repo.getOpenShift(chatId);
      const pending = await repo.countInbox(chatId);
      const carry = pending ? `\nHay ${pending} nota(s) anteriores sin procesar en /bandeja.` : "";
      if (open) {
        return tg.sendMessage(
          chatId,
          `Jornada abierta desde las ${formatTime(open.opened_at, tz)}. Seguí anotando; respondo solo con 👍.${carry}`,
        );
      }
      const shift = await repo.openShift(chatId, deps.now());
      return tg.sendMessage(
        chatId,
        `Pase iniciado ${formatTime(shift.opened_at, tz)}. Anotá libremente; respondo solo con 👍.${carry}`,
      );
    }

    case "bandeja": {
      const notes = await repo.listInbox(chatId);
      if (!notes.length) return tg.sendMessage(chatId, "📥 Bandeja vacía.");
      const lines = notes.map((n, i) => {
        const edited = n.edited_at ? " (editada)" : "";
        return `${i + 1}. ${formatTime(n.sent_at, tz)} — ${n.text}${edited}`;
      });
      const header = `📥 ${notes.length} nota(s) guardada(s) sin procesar:`;
      return tg.sendMessage(chatId, [header, "", ...lines].join("\n"));
    }

    case "cerrar": {
      const open = await repo.getOpenShift(chatId);
      if (!open) return tg.sendMessage(chatId, "No hay jornada abierta.");
      await repo.closeShift(open.id, deps.now());
      const pending = await repo.countInbox(chatId);
      const tail = pending
        ? ` Quedan ${pending} nota(s) sin procesar; siguen en /bandeja.`
        : " La bandeja está vacía.";
      return tg.sendMessage(chatId, `Jornada cerrada.${tail}`);
    }

    default: {
      const version = COMING_SOON[command];
      if (version) return tg.sendMessage(chatId, comingSoon(command, version));
      return tg.sendMessage(chatId, `No conozco /${command}. Mirá /ayuda.`);
    }
  }
}
