/**
 * F1 · Flujo de Telegram: carga los datos (solo lecturas; sin IA), muestra las vistas de src/f1.ts
 * editando el mensaje vivo y maneja los botones f:<op>:<ingreso>:<arg>.
 *
 * Anotar desde la ficha: el pedido guarda el id del ingreso (no la cama). Al recibir la respuesta,
 * patientFlow.applyPatientInput verifica que ese ingreso siga activo antes de guardar; si no lo está,
 * no guarda nada ni lo pasa a quien ocupe la cama.
 */
import { isF1View, type BoardRef } from "./board";
import type { Deps } from "./bot";
import {
  F1_NOTE_KINDS,
  anotarF1,
  askNoteText,
  bandejaF1,
  censoF1,
  classify,
  entriesF1,
  evolucionF1,
  fichaF1,
  grupoF1,
  pendientesF1,
  rondaF1,
  type F1Banner,
  type F1Board,
  type View,
} from "./f1";
import type { EpisodeView } from "./patients";
import { activeFollowup } from "./reminders";
import { buildRonda, loadRonda } from "./ronda";
import { pase } from "./pase";
import { esc } from "./telegram";

type Answer = (text?: string) => Promise<void>;

/** Muestra una vista F1 (HTML): edita el mensaje; si no se puede, manda uno nuevo (que se divide sin perder nada). */
export async function showHtml(chatId: number, messageId: number | undefined | null, view: View, deps: Deps): Promise<void> {
  if (messageId) {
    try {
      await deps.tg.editMessage(chatId, messageId, view.text, view.keyboard, undefined, { html: true });
      return;
    } catch (err) {
      console.warn("no se pudo editar; envío un mensaje nuevo", err);
    }
  }
  await deps.tg.sendMessage(chatId, view.text, { keyboard: view.keyboard, html: true });
}

/** Lee todo lo que usan las vistas F1. Sin escrituras ni IA. */
export async function loadBoard(chatId: number, deps: Deps, waitDetails = false): Promise<F1Board> {
  const ctx = { now: deps.now(), timeZone: deps.config.timeZone };
  const input = await loadRonda(deps.repo, chatId, ctx, (id) => activeFollowup(id, deps), waitDetails);
  const model = buildRonda(input);
  const discharged = new Map<number, EpisodeView>();
  for (const r of model.discharged) {
    if (r.episodeId === null || discharged.has(r.episodeId)) continue;
    const e = await deps.repo.getEpisode(r.episodeId);
    if (e) discharged.set(e.id, e);
  }
  return classify({
    model,
    episodes: input.episodes,
    discharged,
    dischargedCount: await deps.repo.countEpisodes(chatId, "egresado"),
    miniAppUrl: deps.config.miniAppUrl,
  });
}

/** Vistas con referencia (v:<vista>:<página>): /ronda, /pacientes, vistas globales y pendientes de un ingreso. */
export async function showF1(chatId: number, messageId: number | undefined, ref: BoardRef, deps: Deps, banner?: F1Banner): Promise<void> {
  if (!isF1View(ref.view)) return;
  // El seguimiento y el «desde» de lo que está en espera solo se ven en En espera y en Pendientes del ingreso.
  const b = await loadBoard(chatId, deps, ref.view === "E" || ref.view === "P");
  if (ref.view === "a") return showHtml(chatId, messageId, rondaF1(b, banner), deps);
  if (ref.view === "c") return showHtml(chatId, messageId, censoF1(b, banner), deps);
  if (ref.view === "P") {
    const e = await deps.repo.getEpisode(ref.page);
    if (!e || e.chat_id !== chatId) return showHtml(chatId, messageId, rondaF1(b, banner), deps);
    return showHtml(chatId, messageId, pendientesF1(b, e, banner), deps);
  }
  return showHtml(chatId, messageId, grupoF1(b, ref.view, ref.page, banner), deps);
}

export async function showFicha(chatId: number, messageId: number | undefined | null, episodeId: number, deps: Deps, banner?: F1Banner): Promise<boolean> {
  const e = await deps.repo.getEpisode(episodeId);
  if (!e || e.chat_id !== chatId) return false;
  const b = await loadBoard(chatId, deps);
  await showHtml(chatId, messageId, fichaF1({ board: b, episode: e, entries: await deps.repo.listEntries(e.id) }, banner), deps);
  return true;
}

/** /ronda 1, /ronda cama 1, /ronda ABC: ficha rápida del ingreso activo (nunca de un egresado por la cama). */
export async function fichaCommand(chatId: number, query: string, deps: Deps): Promise<void> {
  const matches = (await deps.repo.searchEpisodes(chatId, query)).filter((e) => e.status === "activo");
  if (matches.length === 1) {
    await showFicha(chatId, undefined, matches[0]!.id, deps);
    return;
  }
  if (!matches.length) {
    await deps.tg.sendMessage(chatId, `No hay un ingreso activo en la cama «${query}» ni con esas siglas. Mirá /pacientes.`);
    return;
  }
  await showHtml(
    chatId,
    undefined,
    {
      text: `🔎 «${esc(query)}» coincide con ${matches.length} ingresos activos. Elegí:`,
      keyboard: matches.slice(0, 24).map((e) => [{ text: `🛏 ${e.bed ? `Cama ${e.bed} · ` : ""}${e.alias}`.slice(0, 40), callback_data: `f:f:${e.id}:` }]),
    },
    deps,
  );
}

/** Botones f:<op>:<ingreso>:<arg>. */
export async function handleF1Button(
  chatId: number,
  op: string,
  id: number,
  arg: string | undefined,
  messageId: number | undefined,
  answer: Answer,
  deps: Deps,
): Promise<void> {
  if (op === "m") return answer("La Mini App no está activa.");
  if (op === "k") {
    await showHtml(chatId, messageId, bandejaF1(await deps.repo.listInbox(chatId), deps.config.timeZone), deps);
    return answer();
  }
  const e = await deps.repo.getEpisode(id);
  if (!e || e.chat_id !== chatId) return answer("No encontrado.");
  const tz = deps.config.timeZone;
  switch (op) {
    case "s":
    case "g":
    case "z": {
      if (e.status !== "activo") return answer("Este ingreso ya no está activo.");
      if (op === "z") {
        if (!arg || !/^\d+$/.test(arg)) return answer("Volvé a abrir el pase.");
        const saved = await deps.repo.markRound(chatId, id, Number(arg), deps.now());
        await answer(saved ? "Pase registrado." : "El pase cambió o ya fue registrado. Revisá la ficha.");
        await showFicha(chatId, messageId, id, deps);
        return;
      }
      const last = await deps.repo.lastRound(id);
      const b = await loadBoard(chatId, deps, true);
      const v = pase({board:b, episode:e, entries:await deps.repo.listEntries(id)}, last, op === "g", Number(arg)||1);
      await answer();
      if (messageId) {
        try {
          await deps.tg.editMessage(chatId, messageId, v.text, v.keyboard, undefined, {rich:v.rich});
          return;
        } catch {
          // Una edición rechazada no debe dejar al interno leyendo una versión vieja.
        }
      }
      await deps.tg.sendMessage(chatId, v.text, {keyboard:v.keyboard});
      return;
    }
    case "f":
      await showFicha(chatId, messageId, id, deps);
      return answer();
    case "r":
    case "i": {
      const b = await loadBoard(chatId, deps);
      await showHtml(chatId, messageId, entriesF1(b, e, await deps.repo.listEntries(id), op === "r" ? "resultado" : "indicacion", Number(arg) || 1), deps);
      return answer();
    }
    case "e": {
      const [day, page] = (arg ?? "").split(".");
      const b = await loadBoard(chatId, deps);
      const view = evolucionF1(b, e, await deps.repo.listEntries(id), await deps.repo.tasksOfEpisode(id), Number(day) || undefined, Number(page) || 1);
      await showHtml(chatId, messageId, view, deps);
      return answer();
    }
    case "n":
      if (e.status !== "activo") {
        await showFicha(chatId, messageId, id, deps);
        return answer("Este ingreso ya no está activo: no se anota en él.");
      }
      await showHtml(chatId, messageId, anotarF1(e, tz), deps);
      return answer();
    case "w": {
      const kind = F1_NOTE_KINDS.find(([code]) => code === arg);
      if (!kind) return answer("Opción inválida.");
      if (e.status !== "activo") {
        await showFicha(chatId, messageId, id, deps);
        return answer("Este ingreso ya no está activo: no se anota en él.");
      }
      // El pedido lleva el ingreso; la respuesta se guarda solo si ese ingreso sigue activo.
      const promptId = await deps.tg.sendMessage(chatId, askNoteText(e, kind[1], tz) + (arg === "r" ? "\nPara comparar valores, anotá uno por mensaje con nombre, dos puntos, valor y unidad. Ejemplo ficticio: Sodio: 140 mmol/L." : ""), { forceReply: { placeholder: kind[0] === "t" ? "llevar IC a cardio" : "texto tal cual" } });
      await deps.repo.savePatientPrompt(chatId, promptId, { episode_id: id, field: `fnote:${kind[0]}`, view_id: messageId ?? null }, deps.now());
      await showFicha(chatId, messageId, id, deps);
      return answer();
    }
  }
  return answer();
}
