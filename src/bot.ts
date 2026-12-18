import {
  DEFAULT_REF,
  VIEW_STATUSES,
  isF1View,
  type BoardView,
  boardView,
  fichaKeyboard,
  fichaText,
  followupBannerRows,
  originalNoteView,
  taskEditView,
  undoRow,
  UNDO_MS,
  parseRef,
  sortByAttention,
  taskTitle,
  type Banner,
  type BoardRef,
} from "./board";
import type { AiRunner } from "./ai/interpreter";
import type { DraftItem, Reminder, Repo, Task, TaskFields } from "./db";
import type { CallbackQuery, Keyboard, Message, TelegramClient, Update } from "./telegram";
import {
  COMING_SOON,
  EDIT_IGNORED,
  HELP,
  HELP_IC,
  SAVED_EMOJI,
  SAVED_FALLBACK,
  UNSUPPORTED_MEDIA,
  comingSoon,
  formatTime,
} from "./messages";
import { cleanFromTask, composeCommand, composeFromTask, parseComposeRequest } from "./compose";
import { episodeLabel, unlinkedLabel } from "./patients";
import { applyPatientInput, handleLinkButton, handlePatientButton, patientCommand, showList } from "./patientFlow";
import { fichaCommand, handleF1Button, showF1 } from "./f1Flow";
import { parseDue } from "./priority";
import { activeFollowup, changeTask, dueFields, reminderView, setFollowup, snooze } from "./reminders";
import { buildRonda, loadRonda, rondaView } from "./ronda";
import { exportRotation, rotationView } from "./rotation";
import {
  confirmAll,
  confirmItem,
  maybeFinish,
  refreshHeader,
  refreshPatientAlert,
  releaseIfResolved,
  updateItemTraced,
  revalidateCertainty,
  saveDraft,
  startProcessing,
} from "./process";
import {
  STATUS_CODE,
  STATUS_LABEL,
  BLOCKER_TEXT,
  CERTAINTY_CODE,
  KIND_CODE,
  RESOLVE_FIELD,
  openContradictions,
  blockers,
  editText,
  itemEditKeyboard,
  formatDue,
  isOverdue,
  itemKeyboard,
  itemText,
  nextMark,
  formatWhen,
} from "./views";

export interface BotConfig {
  /** ID de Telegram del único usuario autorizado. 0 = modo configuración. */
  allowedUserId: number;
  miniAppUrl?: string;
  timeZone: string;
  /** Minutos de anticipación del recordatorio de plazo (por defecto 15). */
  reminderLeadMin?: number;
  /** Redacción de solicitudes: «ia» (verificada, con respaldo sin IA) o «plain». Sin valor: plain. */
  narrative?: "ia" | "plain";
  /**
   * Interfaz de /ronda y /pacientes. «f1» (por defecto): experiencia nativa F1 (src/f1.ts).
   * «anterior»: vuelve a las pantallas de v0.6.2 sin tocar datos (variable RONDA_UI del Worker).
   * /ronda_anterior y /pacientes_anterior muestran siempre las pantallas anteriores.
   */
  rondaUi?: "f1" | "anterior";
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
    const patientPrompt = await deps.repo.getPatientPrompt(msg.chat.id, msg.reply_to_message.message_id);
    if (patientPrompt) return applyPatientInput(msg as Message & { text: string }, patientPrompt, deps);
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
  // «Ayúdame a redactar la solicitud de X» es un pedido, no una nota del pase.
  const compose = parseComposeRequest(text);
  if (compose) return composeCommand(msg.chat.id, compose.study, compose.who, deps);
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
      await tg.sendMessage(chatId, config.miniAppUrl
        ? HELP.replace(/^(\/redactar .*)$/m, `$1\n${HELP_IC}`) +
          "\n\n📱 Mini App: botón al pie de /ronda, /pacientes y de cada ficha."
        : HELP);
      return;

    case "ronda_anterior":
      // Respaldo temporal de F1: el resumen de v0.6.2, sin cambios.
      return showRonda(chatId, undefined, deps);

    case "pacientes_anterior":
      await showList(chatId, undefined, "activos", deps);
      return;

    case "pacientes":
      if (config.rondaUi === "anterior") {
        await showList(chatId, undefined, "activos", deps);
        return;
      }
      return showF1(chatId, undefined, { view: "c", page: 1 }, deps);

    case "ic":
    case "ronda": {
      const query = (msg.text ?? "").trim().replace(/^\/\S+\s*/, "");
      if (command === "ronda" && config.rondaUi !== "anterior") {
        // F1: /ronda = jornada primero; /ronda 1, /ronda cama 1, /ronda ABC = ficha rápida en Telegram.
        if (!query) return showF1(chatId, undefined, { view: "a", page: 1 }, deps);
        return fichaCommand(chatId, query, deps);
      }
      if (command === "ronda" && (!query || !config.miniAppUrl)) return showRonda(chatId, undefined, deps);
      if (!config.miniAppUrl || !query) {
        await tg.sendMessage(chatId, config.miniAppUrl
          ? "Indicá cama o siglas. Ejemplo · /ic 1"
          : comingSoon(command, COMING_SOON[command]!));
        return;
      }
      const matches = (await repo.searchEpisodes(chatId, query)).filter(e => e.status === "activo");
      const e = matches[0];
      if (!e || matches.length !== 1) {
        await tg.sendMessage(chatId, e ? "Hay varias coincidencias. Elegí la ficha en /pacientes." :
          "No encontré un ingreso activo. Revisá /pacientes.");
        return;
      }
      // The link stays with this admission if the bed is reused.
      const ic = command === "ic";
      await tg.sendMessage(chatId, (ic ? "Preparar IC" : "Ficha") + " · " + episodeLabel(e) + " · #" + e.id,
        { miniAppUrl: config.miniAppUrl + (ic ? "?ic=" : "?ficha=") + e.id });
      return;
    }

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

    case "rotacion":
      return show(chatId, undefined, rotationView(await repo.rotationCounts(chatId)), deps);

    case "redactar": {
      // /redactar [cama|siglas] <estudio>: el primer término es el paciente si coincide con uno activo.
      const args = (msg.text ?? "").trim().replace(/^\/\S+\s*/, "");
      const [first, ...rest] = args.split(/\s+/);
      const who = first && rest.length && (await repo.resolveLabel(chatId, first, deps.now())).length ? first : null;
      return composeCommand(chatId, who ? rest.join(" ") : args, who, deps);
    }

    case "pendientes":
      return showBoard(chatId, undefined, DEFAULT_REF, deps);

    case "espera":
      return showBoard(chatId, undefined, { view: "w", page: 1 }, deps);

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
      if (await patientCommand(command, msg, deps)) return;
      const version = COMING_SOON[command];
      await tg.sendMessage(chatId, version ? comingSoon(command, version) : `No conozco /${command}. Mirá /ayuda.`);
    }
  }
}

function timeCtx(deps: Deps) {
  return { now: deps.now(), timeZone: deps.config.timeZone };
}

/** Muestra una pantalla: edita el mensaje vivo; si no se puede (viejo o borrado), manda uno nuevo. */
async function show(chatId: number, messageId: number | undefined, view: { text: string; keyboard: Keyboard }, deps: Deps, miniAppUrl?: string) {
  if (messageId) {
    try {
      await deps.tg.editMessage(chatId, messageId, view.text, view.keyboard, miniAppUrl);
      return;
    } catch (err) {
      console.warn("no se pudo editar; envío un mensaje nuevo", err);
    }
  }
  await deps.tg.sendMessage(chatId, view.text, { keyboard: view.keyboard, ...(miniAppUrl ? { miniAppUrl } : {}) });
}

/** /ronda (v0.6): resumen de la jornada con los mismos datos del tablero. Sin IA. */
async function showRonda(chatId: number, messageId: number | undefined, deps: Deps, banner?: Banner, page = 1) {
  const input = await loadRonda(deps.repo, chatId, timeCtx(deps), (id) => activeFollowup(id, deps));
  await show(chatId, messageId, rondaView(buildRonda(input), banner, page), deps, deps.config.miniAppUrl);
}

/** Tablero (UX 2.0): vista + página, 6 tareas, ordenado por atención. Sin messageId, mensaje nuevo. */
async function showBoard(chatId: number, messageId: number | undefined, ref: BoardRef, deps: Deps, banner?: Banner) {
  if (ref.view === "r") return showRonda(chatId, messageId, deps, banner, ref.page);
  if (isF1View(ref.view)) return showF1(chatId, messageId, ref, deps, banner);
  const view = ref.view as BoardView;
  const { repo } = deps;
  const ctx = timeCtx(deps);
  const raw = await repo.listTasks(chatId, VIEW_STATUSES[view], view === "d" ? 20 : 100);
  const tasks = view === "d" ? raw : sortByAttention(raw, ctx.now);
  const followups = new Map<number, Date>();
  for (const t of tasks) {
    if (t.status !== "en_espera") continue;
    const at = await activeFollowup(t.id, deps);
    if (at) followups.set(t.id, at);
  }
  const counts = {
    pending: await repo.countTasks(chatId, "pendiente"),
    waiting: await repo.countTasks(chatId, "en_espera"),
    done: await repo.countTasks(chatId, "hecha"),
  };
  await show(chatId, messageId, boardView({ ref, tasks, followups, counts, banner }, ctx), deps);
}

// ───────────── Botones ─────────────

async function handleCallback(cb: CallbackQuery, deps: Deps): Promise<void> {
  if (!deps.config.allowedUserId || cb.from.id !== deps.config.allowedUserId) return;
  const chatId = cb.message?.chat.id ?? cb.from.id;
  const messageId = cb.message?.message_id;
  const [kind, op, rawId, rawArg, rawRef] = (cb.data ?? "").split(":");
  const arg = rawArg || undefined;
  // Botones de tarea nuevos: t:<op>:<id>:<arg>:<ref>. Los viejos (sin ref) vuelven a "Todas".
  const ref = parseRef(rawRef);
  const id = Number(rawId);
  const answer = (text?: string) => deps.tg.answerCallback(cb.id, text);

  if (kind === "rot") {
    if (cb.message?.chat.type !== "private") return answer();
    await answer();
    if (op === "export") return exportRotation(chatId, deps);
    if (op === "delete" || op === "cancel") {
      return show(chatId, messageId, rotationView(await deps.repo.rotationCounts(chatId), op === "delete"), deps);
    }
    if (op === "confirm") {
      const deleted = await deps.repo.deleteRotation(chatId);
      if (!deleted) {
        await deps.tg.sendMessage(chatId, "Hay un lote en proceso. Esperá a que termine y volvé a intentar.");
        return;
      }
      return show(chatId, messageId, {
        text: `🗑 Rotación cerrada: se borraron ${deleted.patients} pacientes, ${deleted.tasks} tareas, ${deleted.notes} notas.`,
        keyboard: [],
      }, deps);
    }
    return;
  }

  // Botones de mensajes anteriores (resumen del borrador, informe de fallos): tablero en un mensaje nuevo.
  if (kind === "l" && (op === "d" || op === "p")) {
    await showBoard(chatId, undefined, { view: op === "d" ? "d" : "t", page: 1 }, deps);
    return answer();
  }

  // Tablero: v:<vista>:<página>; v:x es el indicador de página (no hace nada).
  if (kind === "v") {
    const ref = parseRef(`${op}${rawId}`);
    if (ref) await showBoard(chatId, messageId, ref, deps);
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
      const missing = blockers(item);
      if (missing.length) {
        // Tocar ⚠️ no alcanza: sin paciente identificado o con duda no se puede marcar para guardar.
        await deps.repo.setItemMark(item.id, "review");
        const batch = await deps.repo.getBatch(item.batch_id);
        if (batch?.header_message_id) {
          await deps.tg.editMessage(chatId, batch.header_message_id, editText(item, timeCtx(deps)), itemEditKeyboard(item)).catch(() => undefined);
        }
        return answer(`Falta: ${missing.map((b) => BLOCKER_TEXT[b]).join(" · ")}`);
      }
      const mark = nextMark(item.mark);
      await deps.repo.setItemMark(item.id, mark);
      await refreshHeader(item.batch_id, deps);
      if (item.kind !== "encargo") return answer(mark === "in" ? "Se guarda en el registro" : "🚫 No se guarda");
      return answer(mark === "in" ? "Se agrega a pendientes" : "🚫 No se agrega");
    }
    const batch = await deps.repo.getBatch(id);
    if (!batch || batch.chat_id !== chatId) return answer("No encontrado.");
    if (op === "r" && batch.status === "finished") {
      await deps.repo.returnBatchNotes(chatId, id, batch.no_action.map((note) => note.noteId));
      await refreshHeader(id, deps);
      return answer();
    }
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
      if (!r.saved && !r.removed && r.review) return answer("Revisá primero las ⚠️: tocalas para ver qué falta (paciente o duda).");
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

  if (kind === "w" && (op === "t" || op === "l")) {
    const problem = op === "t" ? await composeFromTask(chatId, id, deps) : await cleanFromTask(chatId, id, deps);
    return answer(problem);
  }

  if (kind === "p") return handlePatientButton(chatId, op!, id, arg, messageId, answer, deps);
  if (kind === "f") return handleF1Button(chatId, op!, id, arg, messageId, answer, deps);
  if (kind === "k") {
    const showTask = async (task: Task, banner: string | undefined, ref: string) => {
      const data = {
        task,
        ref: parseRef(ref) ?? DEFAULT_REF,
        dependsOn: task.depends_on ? await deps.repo.getTask(task.depends_on) : null,
        followupAt: await activeFollowup(task.id, deps),
        waitingSince: task.status === "en_espera" ? await deps.repo.waitingSince(task.id) : null,
        banner,
      };
      await show(chatId, messageId, { text: fichaText(data, timeCtx(deps)), keyboard: fichaKeyboard(data) }, deps);
    };
    return handleLinkButton(chatId, op!, id, arg, messageId, answer, deps, showTask);
  }

  if (kind === "t") {
    const task = await deps.repo.getTask(id);
    if (!task || task.chat_id !== chatId) return answer("No encontrado.");
    return handleTaskButton(task, op!, arg, ref, messageId, answer, deps);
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
      await tg.editMessage(it.chat_id, messageId, editText(it, timeCtx(deps)), itemEditKeyboard(it));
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
      if (r === "blocked") {
        await show(item, "edit");
        return answer(`Falta: ${blockers(item).map((b) => BLOCKER_TEXT[b]).join(" · ")}`);
      }
      await show((await repo.getItem(item.id))!);
      await maybeFinish(item.batch_id, deps);
      return answer(r === "confirmed" ? "✓ Confirmada" : r === "already" ? "Ya estaba confirmada." : "Estaba descartada.");
    }
    case "y": {
      // Tipo de pieza: lo decide el usuario. Al pasar a impresión empieza como sospecha.
      const kind = KIND_CODE[arg ?? ""];
      if (!kind) return answer("Opción inválida.");
      const wasPiece = item.kind !== "encargo";
      // Si deja de ser impresión, la certeza en contradicción deja de existir: queda la traza de la decisión,
      // escrita junto con el cambio de tipo.
      const leaving = kind !== "impresion" && item.kind === "impresion";
      await updateItemTraced(
        item,
        {
          kind,
          certainty: kind === "impresion" ? (item.certainty ?? "sospecha") : null,
          category: kind === "encargo" ? (wasPiece ? "encargo" : item.category) : kind,
          ...(kind !== "encargo" ? { status: "pendiente" as const } : {}),
        },
        leaving ? [{ field: "certeza", chosen: `sin certeza (tipo: ${kind})`, how: "el usuario cambió el tipo de pieza" }] : [],
        deps,
      );
      // Al volver a impresión, la certeza se revisa otra vez contra la nota (v0.5.5).
      if (kind === "impresion" && item.kind !== "impresion") await revalidateCertainty(item.id, deps);
      await refreshPatientAlert(item.id, deps);
      await show((await repo.getItem(item.id))!, "edit");
      return answer("Tipo actualizado");
    }
    case "u": {
      const certainty = CERTAINTY_CODE[arg ?? ""];
      if (!certainty || item.kind !== "impresion") return answer("Opción inválida.");
      // Elegir la certeza es la única forma de resolver una contradicción de certeza (con traza).
      const { resolved } = await updateItemTraced(item, { certainty }, [{ field: "certeza", how: "certeza elegida por el usuario" }], deps);
      await releaseIfResolved(item.id, deps);
      await show((await repo.getItem(item.id))!, "edit");
      return answer(resolved ? "Contradicción resuelta: certeza elegida" : "Certeza actualizada");
    }
    case "r": {
      // Resolución explícita de una contradicción de texto, plazo o vigencia: t/p/v + k (mantener) o n (usar la nota).
      const field = RESOLVE_FIELD[arg?.[0] ?? ""];
      const choice = arg?.[1];
      const c = field ? openContradictions(item).find((x) => x.field === field) : undefined;
      if (!field || !c || (choice !== "k" && choice !== "n") || (choice === "n" && (field !== "texto" || !c.said))) {
        await show(item, "edit");
        return answer("Esa contradicción ya no está abierta.");
      }
      if (choice === "n") await updateItemTraced(item, { action: c.said! }, [{ field, how: "el usuario usó la frase de la nota" }], deps);
      else
        await updateItemTraced(item, {}, [{ field, how: "el usuario mantuvo la propuesta" }], deps);
      await releaseIfResolved(item.id, deps);
      await show((await repo.getItem(item.id))!, "edit");
      return answer("Contradicción resuelta");
    }
    case "k": {
      if (!messageId) return answer();
      const list = await repo.listEpisodes(item.chat_id, "activo");
      const rows: Keyboard = list.slice(0, 24).map((e) => [{ text: episodeLabel(e).slice(0, 40), callback_data: `i:K:${item.id}:${e.id}` }]);
      // Solo un encargo puede no ser de un paciente (p. ej. preparar una exposición); una pieza del registro, nunca.
      if (item.kind === "encargo") rows.push([{ text: "📋 Tarea general (sin paciente)", callback_data: `i:K:${item.id}:0` }]);
      rows.push([{ text: "⬅ Volver", callback_data: `i:e:${item.id}` }]);
      const head = `🛏 ¿De qué paciente es?\n${item.patient ? `En la nota dice «${item.patient}». ` : ""}Elegí el ingreso; no lo asigno por mi cuenta.`;
      await tg.editMessage(item.chat_id, messageId, list.length ? head : `${head}\n\nNo hay pacientes activos. Creá uno con /nuevo ABC 5.`, rows);
      return answer();
    }
    case "K": {
      const epId = Number(arg);
      if (!Number.isInteger(epId) || epId < 0 || (epId === 0 && item.kind !== "encargo")) return answer("Opción inválida.");
      if (epId) {
        const ep = await repo.getEpisode(epId);
        if (!ep || ep.chat_id !== item.chat_id) return answer("No encontrado.");
      }
      await repo.setItemEpisode(item.id, epId || null);
      await refreshPatientAlert(item.id, deps, true);
      await show((await repo.getItem(item.id))!, "edit");
      return answer(epId ? "Paciente elegido" : "Tarea general");
    }
    case "o": {
      // Quitar del borrador (se descarta al tocar Guardar), también si tiene ⚠️ sin resolver.
      await repo.setItemMark(item.id, "out");
      await show((await repo.getItem(item.id))!);
      return answer("🚫 No se guarda");
    }
    case "q": {
      // El usuario declara que la duda está resuelta (sin cambiar el texto). No alcanza para una
      // contradicción explícita con la nota (⛔): esa se resuelve eligiendo el valor de su campo.
      await repo.updateItem(item.id, { doubt: null });
      await releaseIfResolved(item.id, deps);
      const fresh = (await repo.getItem(item.id))!;
      await show(fresh, "edit");
      return answer(openContradictions(fresh).length ? "Falta resolver la contradicción ⛔: elegí el valor de ese campo" : "Duda resuelta");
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
    case "p":
      return answer(PRIORITIES_REMOVED);
    case "s": {
      const fields = statusField(arg);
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
  rawRef: BoardRef | null,
  messageId: number | undefined,
  answer: Answer,
  deps: Deps,
): Promise<void> {
  const { repo } = deps;
  const ref = rawRef ?? DEFAULT_REF;
  const name = taskTitle(task);
  const ficha = async (mode: "main" | "followup" | "edit", sendNew = false) => {
    const target = sendNew ? undefined : messageId;
    const t = (await repo.getTask(task.id))!;
    if (mode === "edit") {
      return show(t.chat_id, target, taskEditView(t, ref), deps);
    }
    const data = {
      task: t,
      ref,
      dependsOn: t.depends_on ? await repo.getTask(t.depends_on) : null,
      followupAt: await activeFollowup(t.id, deps),
      waitingSince: t.status === "en_espera" ? await repo.waitingSince(t.id) : null,
    };
    return show(t.chat_id, target, { text: fichaText(data, timeCtx(deps)), keyboard: fichaKeyboard(data, mode) }, deps);
  };
  // Tras una acción: de vuelta al tablero actualizado, con una franja que dice qué pasó.
  const board = (banner?: Banner) => showBoard(task.chat_id, messageId, ref, deps, banner);
  /** Franja tras cambiar el estado. withUndo: agrega "↩ Deshacer" (no después de deshacer). */
  const statusBanner = async (status: Task["status"], text: string, withUndo: boolean): Promise<Banner> => {
    const ev = withUndo ? await repo.lastStatusEvent(task.id) : null;
    return {
      text: status === "en_espera" ? `${text}\n¿Te recuerdo revisarla?` : text,
      rows: [
        ...(status === "en_espera" ? followupBannerRows(task.id, ref) : []),
        ...(ev ? undoRow(task.id, ev.id, ref) : []),
      ],
    };
  };
  const setStatus = async (status: Task["status"]) => {
    const changed = await changeTask(task.id, { status }, deps);
    if (!changed) {
      await board();
      return answer(`Ya estaba: ${STATUS_LABEL[status]}`);
    }
    const text = { hecha: `✓ Hecha: ${name}`, en_espera: `⏸ En espera: ${name}`, pendiente: `↩ De vuelta en pendientes: ${name}` }[status];
    await board(await statusBanner(status, text, true));
    return answer(status === "hecha" ? "✓ Hecha" : status === "en_espera" ? "⏸ En espera" : "↩ Pendiente");
  };

  switch (op) {
    case "v":
      // Desde un tablero: la ficha reemplaza al tablero. Desde una lista vieja: mensaje nuevo.
      await ficha("main", !rawRef);
      return answer();
    case "h":
      return setStatus("hecha");
    case "w":
      return setStatus("en_espera");
    case "r":
      return setStatus("pendiente");
    case "o":
      await ficha(task.status === "en_espera" ? "followup" : "main");
      return answer();
    case "g": {
      const view = originalNoteView(task, await repo.taskNotes(task.id), ref, timeCtx(deps));
      await show(task.chat_id, messageId, view, deps);
      return answer();
    }
    case "u": {
      // Deshacer solo si el último cambio de estado sigue siendo este y fue hace ≤ 15 min.
      const ev = await repo.lastStatusEvent(task.id);
      const safe =
        ev !== null &&
        ev.id === Number(arg) &&
        ev.new_value === task.status &&
        deps.now().getTime() - Date.parse(ev.at) <= UNDO_MS;
      if (!safe) {
        await board();
        return answer("Ya no se puede deshacer; abrí la tarea para cambiarla.");
      }
      await changeTask(task.id, { status: ev.old_value }, deps);
      const back = { pendiente: "pendientes", en_espera: "en espera", hecha: "hechas" }[ev.old_value];
      await board(await statusBanner(ev.old_value, `↩ Deshecho: ${name} vuelve a ${back}`, false));
      return answer("↩ Deshecho");
    }
    case "e":
      await ficha("edit");
      return answer();
    case "b":
      await ficha("main");
      return answer();
    case "p":
      // Botón de prioridad de un mensaje viejo.
      await ficha("edit");
      return answer(PRIORITIES_REMOVED);
    case "s": {
      const fields = statusField(arg);
      if (!fields) return answer("Opción inválida.");
      await changeTask(task.id, fields, deps);
      await ficha("edit");
      return answer("Actualizada");
    }
    case "f":
      await askInput("task", task.id, arg, task, deps);
      return answer();
    case "n": {
      // Seguimiento de una tarea en espera: 60/120/240 min, "m" = las próximas 07:00, "0" = quitar.
      if (task.status !== "en_espera") {
        await board();
        return answer("El seguimiento es para tareas en espera.");
      }
      const when = arg === "m" ? "morning" : Number(arg);
      if (when !== "morning" && !(when >= 0 && when <= 24 * 60)) return answer("Opción inválida.");
      const at = await setFollowup(task, when, deps);
      const text = at ? `🔔 Te aviso el ${formatWhen(at, deps.now(), deps.config.timeZone)}` : "🔕 Seguimiento quitado";
      await board({ text: `${text}: ${name}` });
      return answer(text);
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

const PRIORITIES_REMOVED = "Las prioridades se quitaron: el orden sale de los plazos.";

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
  // F0: el paciente con su etiqueta; lo escrito sin ingreso, marcado como no vinculado.
  const label = (current as { patient_label?: string | null }).patient_label;
  const now = label ? `${label} · ${current.action}` : current.patient ? `${unlinkedLabel(current.patient)} · ${current.action}` : current.action;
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
    // Reescribir la acción es aclarar qué hay que hacer: la duda de la IA queda resuelta, y también una
    // contradicción del texto (o del plazo, si se corrigió el plazo), con su traza.
    // Campo y traza en una sola escritura.
    const decisions =
      prompt.field === "action"
        ? [{ field: "texto" as const, how: "el usuario corrigió el texto" }]
        : prompt.field === "due"
          ? [{ field: "plazo" as const, how: "el usuario corrigió el plazo" }]
          : [];
    if (!(await updateItemTraced(item, prompt.field === "action" ? { ...fields, doubt: null } : fields, decisions, deps)).ok) {
      await tg.sendMessage(chatId, "Esa tarea ya fue confirmada o descartada; no se cambió.");
    } else {
      if ("patient" in fields) {
        // Otro paciente escrito: se vuelve a resolver con la hora de la nota; si es ambiguo, queda sin vincular.
        const at = (await repo.itemNoteTime(item.id)) ?? deps.now();
        const ids = fields.patient ? await repo.resolveLabel(chatId, fields.patient, at) : [];
        await repo.setItemEpisode(item.id, ids.length === 1 ? ids[0]! : null);
        await refreshPatientAlert(item.id, deps);
      }
      await releaseIfResolved(item.id, deps);
      const fresh = (await repo.getItem(item.id))!;
      const batch = await repo.getBatch(fresh.batch_id);
      if (fresh.message_id) {
        // Borrador viejo (un mensaje por tarea).
        await tg.editMessage(chatId, fresh.message_id, itemText(fresh), itemKeyboard(fresh)).catch(() => undefined);
        await tg.sendMessage(chatId, `✓ Actualizada:\n${itemText(fresh)}`, { keyboard: itemKeyboard(fresh) });
      } else if (batch?.header_message_id) {
        // Borrador en un solo mensaje: queda en la tarea que se estaba editando y se limpia el chat.
        await tg
          .editMessage(chatId, batch.header_message_id, editText(fresh, timeCtx(deps)), itemEditKeyboard(fresh))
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
    const data = {
      task: fresh,
      ref: DEFAULT_REF,
      dependsOn: fresh.depends_on ? await repo.getTask(fresh.depends_on) : null,
      followupAt: await activeFollowup(fresh.id, deps),
      waitingSince: fresh.status === "en_espera" ? await repo.waitingSince(fresh.id) : null,
      banner: "✓ Actualizada",
    };
    await tg.sendMessage(chatId, fichaText(data, timeCtx(deps)), { keyboard: fichaKeyboard(data) });
  }
  await repo.deleteInputPrompt(chatId, msg.reply_to_message!.message_id);
}
