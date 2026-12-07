import type { AiRunner } from "./ai/interpreter";
import type { DraftItem, Reminder, Repo, Task, TaskFields } from "./db";
import type { CallbackQuery, Message, TelegramClient, Update } from "./telegram";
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
import { parseDue } from "./priority";
import { activeFollowup, changeTask, dueFields, reminderView, setFollowup, snooze } from "./reminders";
import { confirmAll, confirmItem, maybeFinish, refreshHeader, saveDraft, startProcessing } from "./process";
import {
  STATUS_CODE,
  STATUS_LABEL,
  editKeyboard,
  editText,
  formatDue,
  isOverdue,
  itemKeyboard,
  itemText,
  nextMark,
  parsePriority,
  taskKeyboard,
  taskListView,
  taskText,
  formatWhen,
} from "./views";

export interface BotConfig {
  /** ID de Telegram del único usuario autorizado. 0 = modo configuración. */
  allowedUserId: number;
  timeZone: string;
  /** Minutos de anticipación del recordatorio de plazo (por defecto 15). */
  reminderLeadMin?: number;
}

export interface Deps {
  repo: Repo;
  tg: TelegramClient;
  config: BotConfig;
  now: () => Date;
  ai: AiRunner;
  model?: string;
  /** Encola un procesamiento para que lo ejecute el consumidor de la cola. */
  enqueue: (batchId: number) => Promise<void>;
}

/**
 * Procesa una actualización de Telegram.
 * Si lanza un error, el webhook responde 500 y Telegram reintenta;
 * la deduplicación y las transiciones condicionales hacen que el reintento sea seguro.
 */
export async function handleUpdate(update: Update, deps: Deps): Promise<void> {
  if (update.callback_query) return handleCallback(update.callback_query, deps);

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
    await deps.tg.sendMessage(msg.chat.id, UNSUPPORTED_MEDIA, { replyTo: msg.message_id });
    return;
  }

  // Respuesta a un pedido de edición ("respondé a este mensaje con...").
  if (msg.reply_to_message) {
    const prompt = await deps.repo.getInputPrompt(msg.chat.id, msg.reply_to_message.message_id);
    if (prompt) return applyInput(msg as Message & { text: string }, prompt, deps);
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
    await deps.tg.sendMessage(msg.chat.id, SAVED_FALLBACK, { replyTo: msg.message_id });
  }
}

async function handleEdit(msg: Message, deps: Deps): Promise<void> {
  const text = msg.text?.trim();
  if (!text || parseCommand(text)) return;
  const at = msg.edit_date ? new Date(msg.edit_date * 1000) : deps.now();
  const result = await deps.repo.editNote(msg.chat.id, msg.message_id, text, at);
  if (result === "not_inbox") await deps.tg.sendMessage(msg.chat.id, EDIT_IGNORED, { replyTo: msg.message_id });
}

async function handleCommand(command: string, msg: Message, deps: Deps): Promise<void> {
  const chatId = msg.chat.id;
  const { repo, tg, config } = deps;
  const tz = config.timeZone;

  switch (command) {
    case "start":
    case "ayuda":
    case "help":
      await tg.sendMessage(chatId, HELP);
      return;

    case "pase": {
      const open = await repo.getOpenShift(chatId);
      const pending = await repo.countInbox(chatId);
      const carry = pending ? `\nHay ${pending} nota(s) anteriores sin procesar en /bandeja.` : "";
      if (open) {
        await tg.sendMessage(
          chatId,
          `Jornada abierta desde las ${formatTime(open.opened_at, tz)}. Seguí anotando; respondo solo con 👍.${carry}`,
        );
        return;
      }
      const shift = await repo.openShift(chatId, deps.now());
      await tg.sendMessage(
        chatId,
        `Pase iniciado ${formatTime(shift.opened_at, tz)}. Anotá libremente; respondo solo con 👍.${carry}`,
      );
      return;
    }

    case "bandeja": {
      const notes = await repo.listInbox(chatId);
      const active = await repo.getActiveBatch(chatId);
      const inDraft = active ? (await repo.notesOfBatch(active.id)).length : 0;
      const draftLine = inDraft ? `\n\n🔒 ${inDraft} nota(s) más están en el procesamiento actual.` : "";
      if (!notes.length) {
        await tg.sendMessage(chatId, `📥 Bandeja vacía.${draftLine}`);
        return;
      }
      const lines = notes.map((n, i) => {
        const edited = n.edited_at ? " (editada)" : "";
        return `${i + 1}. ${formatTime(n.sent_at, tz)} — ${n.text}${edited}`;
      });
      const header = `📥 ${notes.length} nota(s) guardada(s) sin procesar:`;
      await tg.sendMessage(chatId, [header, "", ...lines].join("\n") + draftLine);
      return;
    }

    case "procesar":
      return startProcessing(chatId, deps);

    case "pendientes":
      return sendPendingList(chatId, deps);

    case "espera": {
      const tasks = await repo.listTasks(chatId, ["en_espera"]);
      const view = taskListView(`⏸ En espera: ${tasks.length}`, tasks, timeCtx(deps));
      await tg.sendMessage(chatId, view.text, { keyboard: view.keyboard });
      return;
    }

    case "cerrar": {
      const open = await repo.getOpenShift(chatId);
      if (!open) {
        await tg.sendMessage(chatId, "No hay jornada abierta.");
        return;
      }
      await repo.closeShift(open.id, deps.now());
      const pending = await repo.countInbox(chatId);
      const tail = pending
        ? ` Quedan ${pending} nota(s) sin procesar; siguen en /bandeja.`
        : " La bandeja está vacía.";
      await tg.sendMessage(chatId, `Jornada cerrada.${tail}`);
      return;
    }

    default: {
      const version = COMING_SOON[command];
      await tg.sendMessage(chatId, version ? comingSoon(command, version) : `No conozco /${command}. Mirá /ayuda.`);
    }
  }
}

function timeCtx(deps: Deps) {
  return { now: deps.now(), timeZone: deps.config.timeZone };
}

async function sendPendingList(chatId: number, deps: Deps): Promise<void> {
  const tasks = await deps.repo.listTasks(chatId, ["pendiente", "en_espera"]);
  const waiting = tasks.filter((t) => t.status === "en_espera").length;
  const late = tasks.filter((t) => isOverdue(t, deps.now())).length;
  const view = taskListView(
    `📋 Pendientes: ${tasks.length - waiting}${waiting ? ` · ⏸ En espera: ${waiting}` : ""}${late ? ` · 🔴 ${late} vencida(s)` : ""}`,
    tasks,
    { doneCount: await deps.repo.countTasks(chatId, "hecha"), ...timeCtx(deps) },
  );
  await deps.tg.sendMessage(chatId, view.text, { keyboard: view.keyboard });
}

// ───────────── Botones ─────────────

async function handleCallback(cb: CallbackQuery, deps: Deps): Promise<void> {
  if (!deps.config.allowedUserId || cb.from.id !== deps.config.allowedUserId) return;
  const chatId = cb.message?.chat.id ?? cb.from.id;
  const messageId = cb.message?.message_id;
  const [kind, op, rawId, arg] = (cb.data ?? "").split(":");
  const id = Number(rawId);
  const answer = (text?: string) => deps.tg.answerCallback(cb.id, text);

  if (kind === "l" && op === "d") {
    const tasks = await deps.repo.listTasks(chatId, ["hecha"], 20);
    const view = taskListView(`✅ Últimas hechas: ${tasks.length}`, tasks, timeCtx(deps));
    await deps.tg.sendMessage(chatId, view.text, { keyboard: view.keyboard });
    return answer();
  }

  if (kind === "l" && op === "p") {
    await sendPendingList(chatId, deps);
    return answer();
  }

  // Borrador en un solo mensaje: d:t:<item> marca, d:e|m|s:<batch> editar, volver, guardar.
  if (kind === "d") {
    if (op === "t") {
      const item = await deps.repo.getItem(id);
      if (!item || item.chat_id !== chatId) return answer("No encontrado.");
      if (item.decision !== "pending") {
        await refreshHeader(item.batch_id, deps);
        return answer("Esa tarea ya estaba decidida.");
      }
      const mark = nextMark(item.mark);
      await deps.repo.setItemMark(item.id, mark);
      await refreshHeader(item.batch_id, deps);
      return answer(mark === "in" ? "Se agrega a pendientes" : "🚫 No se agrega");
    }
    const batch = await deps.repo.getBatch(id);
    if (!batch || batch.chat_id !== chatId) return answer("No encontrado.");
    if (batch.status !== "draft") {
      await refreshHeader(id, deps);
      return answer("Este borrador ya está cerrado.");
    }
    if (op === "e" || op === "m") {
      await refreshHeader(id, deps, op === "e" ? "edit" : "main");
      return answer();
    }
    if (op === "s") {
      const r = await saveDraft(id, deps);
      if (!r.saved && !r.removed && r.review) return answer("Revisá primero las ⚠️ y tocalas para agregarlas.");
      return answer(
        [r.saved && `➕ ${r.saved} agregada(s)`, r.removed && `🚫 ${r.removed} no agregada(s)`, r.review && `quedan ${r.review} ⚠️`]
          .filter(Boolean)
          .join(" · ") || "Listo",
      );
    }
    return answer();
  }

  if (kind === "r") {
    const r = await deps.repo.getReminder(id);
    if (!r || r.chat_id !== chatId) return answer("No encontrado.");
    return handleReminderButton(r, op!, arg, cb.message, answer, deps);
  }

  if (kind === "b") {
    const batch = await deps.repo.getBatch(id);
    if (!batch || batch.chat_id !== chatId) return answer("No encontrado.");
    if (op === "a") {
      if (batch.status !== "draft") return answer("Este borrador ya está cerrado.");
      const n = await confirmAll(id, deps);
      await maybeFinish(id, deps);
      return answer(n ? `✓ ${n} confirmada(s)` : "No había tareas sin alertas por confirmar.");
    }
    return answer();
  }

  if (kind === "i") {
    const item = await deps.repo.getItem(id);
    if (!item || item.chat_id !== chatId) return answer("No encontrado.");
    return handleItemButton(item, op!, arg, messageId, answer, deps);
  }

  if (kind === "t") {
    const task = await deps.repo.getTask(id);
    if (!task || task.chat_id !== chatId) return answer("No encontrado.");
    return handleTaskButton(task, op!, arg, messageId, answer, deps);
  }

  return answer();
}

type Answer = (text?: string) => Promise<void>;

async function handleItemButton(
  item: DraftItem,
  op: string,
  arg: string | undefined,
  messageId: number | undefined,
  answer: Answer,
  deps: Deps,
): Promise<void> {
  const { repo, tg } = deps;
  const batch = await repo.getBatch(item.batch_id);
  // El borrador nuevo es un solo mensaje; los borradores viejos tenían un mensaje por tarea.
  const inDraftMessage = messageId !== undefined && messageId === batch?.header_message_id;
  const show = async (it: DraftItem, keyboardOverride?: "edit") => {
    if (!messageId) return;
    if (keyboardOverride === "edit" && it.decision === "pending") {
      await tg.editMessage(it.chat_id, messageId, editText(it, timeCtx(deps)), editKeyboard("i", it.id, it));
    } else if (inDraftMessage) {
      await refreshHeader(it.batch_id, deps, keyboardOverride === "edit" ? "edit" : "main");
    } else {
      await tg.editMessage(it.chat_id, messageId, itemText(it), itemKeyboard(it));
    }
  };

  if (item.decision !== "pending" && op !== "c" && op !== "x") {
    await show(item);
    return answer(item.decision === "confirmed" ? "Ya estaba confirmada." : "Ya estaba descartada.");
  }

  switch (op) {
    case "c": {
      const r = await confirmItem(item, deps);
      await show((await repo.getItem(item.id))!);
      await maybeFinish(item.batch_id, deps);
      return answer(r === "confirmed" ? "✓ Confirmada" : r === "already" ? "Ya estaba confirmada." : "Estaba descartada.");
    }
    case "x": {
      const changed = await repo.decideItem(item.id, "discarded", deps.now());
      const fresh = (await repo.getItem(item.id))!;
      await show(fresh);
      await maybeFinish(item.batch_id, deps);
      if (changed) return answer("🗑 Descartada");
      return answer(fresh.decision === "confirmed" ? "Ya estaba confirmada." : "Ya estaba descartada.");
    }
    case "e":
      await show(item, "edit");
      return answer();
    case "b":
      await show(item);
      if (!inDraftMessage) await refreshHeader(item.batch_id, deps);
      return answer();
    case "s":
    case "p": {
      const fields = op === "s" ? statusField(arg) : priorityField(arg);
      if (!fields) return answer("Opción inválida.");
      await repo.updateItem(item.id, fields);
      await show((await repo.getItem(item.id))!, "edit");
      return answer("Actualizada");
    }
    case "f":
      await askInput("item", item.id, arg, item, deps);
      return answer();
  }
  return answer();
}

async function handleTaskButton(
  task: Task,
  op: string,
  arg: string | undefined,
  messageId: number | undefined,
  answer: Answer,
  deps: Deps,
): Promise<void> {
  const { repo, tg } = deps;
  const render = async (mode: "view" | "edit", sendNew = false) => {
    const t = (await repo.getTask(task.id))!;
    const followupAt = await activeFollowup(t.id, deps);
    const text =
      mode === "edit"
        ? editText(t, timeCtx(deps))
        : taskText(t, t.depends_on ? await repo.getTask(t.depends_on) : null, { ...timeCtx(deps), followupAt });
    const keyboard = mode === "edit" ? editKeyboard("t", t.id, t) : taskKeyboard(t, followupAt);
    if (sendNew || !messageId) await tg.sendMessage(t.chat_id, text, { keyboard });
    else await tg.editMessage(t.chat_id, messageId, text, keyboard);
  };
  const setStatus = async (status: Task["status"]) => {
    const changed = await changeTask(task.id, { status }, deps);
    await render("view");
    return answer(changed ? STATUS_LABEL[status] : `Ya estaba: ${STATUS_LABEL[status]}`);
  };

  switch (op) {
    case "v":
      await render("view", true); // desde la lista: abrir el detalle como mensaje nuevo
      return answer();
    case "h":
      return setStatus("hecha");
    case "w":
      return setStatus("en_espera");
    case "r":
      return setStatus("pendiente");
    case "e":
      await render("edit");
      return answer();
    case "b":
      await render("view");
      return answer();
    case "s":
    case "p": {
      const fields = op === "s" ? statusField(arg) : priorityField(arg);
      if (!fields) return answer("Opción inválida.");
      await changeTask(task.id, fields, deps);
      await render("edit");
      return answer("Actualizada");
    }
    case "f":
      await askInput("task", task.id, arg, task, deps);
      return answer();
    case "n": {
      // Seguimiento de una tarea en espera: 60/120/240 min, "m" = las próximas 07:00, "0" = quitar.
      if (task.status !== "en_espera") {
        await render("view");
        return answer("El seguimiento es para tareas en espera.");
      }
      const when = arg === "m" ? "morning" : Number(arg);
      if (when !== "morning" && !(when >= 0 && when <= 24 * 60)) return answer("Opción inválida.");
      const at = await setFollowup(task, when, deps);
      await render("view");
      return answer(at ? `🔔 Te aviso el ${formatWhen(at, deps.now(), deps.config.timeZone)}` : "🔕 Seguimiento quitado");
    }
  }
  return answer();
}

/** Botones de un aviso: ✓ Hecha, ↩ Pasar a pendiente, ⏰ Posponer, 🕐 Cambiar plazo. */
async function handleReminderButton(
  r: Reminder,
  op: string,
  arg: string | undefined,
  message: Message | undefined,
  answer: Answer,
  deps: Deps,
): Promise<void> {
  const { repo, tg } = deps;
  const task = await repo.getTask(r.task_id);
  if (!task) return answer("No encontrado.");
  const tz = deps.config.timeZone;
  const now = deps.now();
  // El mensaje del aviso se actualiza en el mismo lugar y pierde los botones.
  const close = async (tail: string) => {
    if (!message) return;
    const base = message.text ?? (await reminderView(r, task, deps)).text;
    await tg.editMessage(task.chat_id, message.message_id, `${base}\n\n${tail}`).catch(() => undefined);
  };

  switch (op) {
    case "h": {
      const changed = await changeTask(task.id, { status: "hecha" }, deps);
      await close(`✓ Hecha a las ${formatTime(now, tz)}`);
      return answer(changed ? "✓ Hecha" : "Ya estaba hecha");
    }
    case "p": {
      if (task.status === "hecha") return answer("Esa tarea ya está hecha.");
      await changeTask(task.id, { status: "pendiente" }, deps);
      await close("↩ Pasó a pendiente");
      return answer("↩ Pendiente");
    }
    case "z": {
      const minutes = Number(arg);
      if (![15, 60, 240].includes(minutes)) return answer("Opción inválida.");
      const res = await snooze(r, minutes, deps);
      if (!res.ok) return answer(res.reason);
      const due = task.due_at && r.kind !== "followup" && !r.anchor.startsWith("followup:");
      const when = formatWhen(res.at, now, tz);
      // Si cae junto al aviso de vencida, se avisa una sola vez: al vencer.
      await close(
        res.merged
          ? `⏰ Te aviso al vencer, el ${when}`
          : `⏰ Te aviso de nuevo el ${when}${due ? ` — el plazo sigue siendo ${formatDue(task)}` : ""}`,
      );
      return answer(res.merged ? `⏰ Al vencer: ${formatTime(res.at, tz)}` : `⏰ ${formatTime(res.at, tz)}`);
    }
    case "e":
      if (task.status === "hecha") return answer("Esa tarea ya está hecha.");
      await askInput("task", task.id, "d", task, deps);
      return answer();
  }
  return answer();
}

function statusField(arg?: string): Partial<TaskFields> | null {
  const status = arg ? STATUS_CODE[arg] : undefined;
  return status ? { status } : null;
}

function priorityField(arg?: string): Partial<TaskFields> | null {
  const priority = arg ? parsePriority(arg) : null;
  return priority ? { priority } : null;
}

// ───────────── Edición por respuesta ─────────────

const FIELD_OF = { a: "action", p: "patient", d: "due" } as const;
const ASK: Record<(typeof FIELD_OF)[keyof typeof FIELD_OF], string> = {
  action: "la nueva acción",
  patient: 'el paciente (o "-" para quitarlo)',
  due: 'el plazo: "10", "10:30", "antes 11", "3 pm", "mañana 10" o "-" para quitarlo. Sin hora no hay aviso',
};

async function askInput(
  target: "item" | "task",
  id: number,
  arg: string | undefined,
  current: TaskFields & { chat_id: number },
  deps: Deps,
): Promise<void> {
  const field = FIELD_OF[arg as keyof typeof FIELD_OF];
  if (!field) return;
  const now = current.patient ? `${current.patient} · ${current.action}` : current.action;
  const messageId = await deps.tg.sendMessage(
    current.chat_id,
    `✏️ Respondé a ESTE mensaje con ${ASK[field]}.\nTarea: ${now}`,
    { forceReply: { placeholder: field === "due" ? "antes 11" : field === "patient" ? "B" : "nueva acción" } },
  );
  await deps.repo.saveInputPrompt(current.chat_id, messageId, { target, target_id: id, field }, deps.now());
}

async function applyInput(
  msg: Message & { text: string },
  prompt: { target: "item" | "task"; target_id: number; field: "action" | "patient" | "due" },
  deps: Deps,
): Promise<void> {
  const { repo, tg } = deps;
  const chatId = msg.chat.id;
  const value = msg.text.trim();
  let fields: Partial<TaskFields>;
  if (prompt.field === "action") {
    if (!value || value.length > 200) {
      await tg.sendMessage(chatId, "La acción no puede estar vacía ni superar 200 caracteres. Probá de nuevo respondiendo al mismo mensaje.");
      return;
    }
    fields = { action: value };
  } else if (prompt.field === "patient") {
    if (value.length > 20) {
      await tg.sendMessage(chatId, "El identificador del paciente debe ser corto (máx. 20). Probá de nuevo.");
      return;
    }
    fields = { patient: value === "-" ? null : value };
  } else {
    const due = parseDue(value);
    if (!due) {
      await tg.sendMessage(chatId, 'No entendí el plazo. Ejemplos: "10", "10:30", "antes 11", "3 pm", "mañana 10" o "-".');
      return;
    }
    fields = dueFields(due, deps.now(), deps.config.timeZone);
  }

  if (prompt.target === "item") {
    const item = await repo.getItem(prompt.target_id);
    if (!item || item.chat_id !== chatId) return;
    if (!(await repo.updateItem(item.id, fields))) {
      await tg.sendMessage(chatId, "Esa tarea ya fue confirmada o descartada; no se cambió.");
    } else {
      const fresh = (await repo.getItem(item.id))!;
      const batch = await repo.getBatch(fresh.batch_id);
      if (fresh.message_id) {
        // Borrador viejo (un mensaje por tarea).
        await tg.editMessage(chatId, fresh.message_id, itemText(fresh), itemKeyboard(fresh)).catch(() => undefined);
        await tg.sendMessage(chatId, `✓ Actualizada:\n${itemText(fresh)}`, { keyboard: itemKeyboard(fresh) });
      } else if (batch?.header_message_id) {
        // Borrador en un solo mensaje: queda en la tarea que se estaba editando y se limpia el chat.
        await tg
          .editMessage(chatId, batch.header_message_id, editText(fresh, timeCtx(deps)), editKeyboard("i", fresh.id, fresh))
          .catch(() => undefined);
        await tg.deleteMessage(chatId, msg.reply_to_message!.message_id).catch(() => undefined);
        await tg.deleteMessage(chatId, msg.message_id).catch(() => undefined);
      }
    }
  } else {
    const task = await repo.getTask(prompt.target_id);
    if (!task || task.chat_id !== chatId) return;
    await changeTask(task.id, fields, deps);
    const fresh = (await repo.getTask(task.id))!;
    const followupAt = await activeFollowup(fresh.id, deps);
    await tg.sendMessage(chatId, `✓ Actualizada:\n${taskText(fresh, null, { ...timeCtx(deps), followupAt })}`, {
      keyboard: taskKeyboard(fresh, followupAt),
    });
  }
  await repo.deleteInputPrompt(chatId, msg.reply_to_message!.message_id);
}
