/**
 * Borrador de solicitud de un estudio (p. ej. ecocardiograma) a partir de lo ya registrado.
 *
 * Determinista: no usa IA. Toma las piezas del registro del ingreso tal como se confirmaron
 * (con su certeza y su frase original), las ordena y muestra de dónde salió cada frase.
 * No inventa datos: lo que falta se señala como [falta] y se lista al final.
 * No marca nada como solicitado ni enviado: redactar no cambia el estado del encargo.
 */
import type { Deps } from "./bot";
import type { Repo, Task } from "./db";
import { normalized } from "./ai/validate";
import {
  CERTAINTY_LABEL,
  KIND_ICON,
  KIND_LABEL,
  SOURCE_LABEL,
  episodeLabel,
  formatDateTime,
  patientCb,
  pieceText,
  type Entry,
  type EpisodeView,
} from "./patients";

/** Por qué una pieza entra en el borrador. */
export type Reason = "vinculada" | "misma_nota" | "menciona" | "contexto";
const REASON_LABEL: Record<Reason, string> = {
  vinculada: "vinculada al estudio",
  misma_nota: "de la misma nota que el encargo",
  menciona: "menciona el estudio",
  contexto: "contexto del ingreso",
};

export interface UsedPiece {
  ref: number;
  entry: Entry;
  reason: Reason;
}

export interface RequestDraft {
  text: string;
  used: UsedPiece[];
  missing: string[];
  target: Task | null;
}

const VERBS = /^(?:solicitar|pedir|mandar|enviar|tramitar|llevar|hacer|realizar|programar|sacar|agendar|tomar)\s+(?:(?:el|la|los|las|un|una|de|del)\s+)*/i;

/** «Solicitar ecocardiograma» → «ecocardiograma». */
export function studyOf(action: string): string {
  return action.trim().replace(VERBS, "").replace(/[.;,]+$/, "").trim() || action.trim();
}

/** ¿El encargo es de ese estudio? Compara sin tildes ni mayúsculas. */
export function taskMatches(task: Pick<Task, "action">, study: string): boolean {
  const q = normalized(study);
  if (!q) return false;
  const a = normalized(task.action);
  const s = normalized(studyOf(task.action));
  return a.includes(q) || (s.length >= 4 && q.includes(s));
}

function mentions(text: string | null, study: string): boolean {
  if (!text) return false;
  const q = normalized(study);
  return q.length >= 3 && normalized(text).includes(q);
}

const MAX_CONTEXT = 6;
const MAX_NOTE = 220;

/** Elige las piezas pertinentes y su motivo, sin repetir. */
export function selectPieces(
  entries: Entry[],
  study: string,
  link: {
    /** Piezas relacionadas con el encargo en el borrador de /procesar (↔). */
    related: Set<number>;
    /** Piezas que salieron de la misma nota que el encargo. */
    sameNote: Set<number>;
  },
): { entry: Entry; reason: Reason }[] {
  const picked: { entry: Entry; reason: Reason }[] = [];
  const context: Entry[] = [];
  for (const e of entries) {
    const subject = e.subject && (mentions(e.subject, study) || mentions(study, e.subject));
    if (link.related.has(e.id) || subject) picked.push({ entry: e, reason: "vinculada" });
    else if (link.sameNote.has(e.id)) picked.push({ entry: e, reason: "misma_nota" });
    else if (mentions(e.text, study) || mentions(e.quote, study)) picked.push({ entry: e, reason: "menciona" });
    else if (e.kind === "clinico" || e.kind === "impresion" || e.kind === "resultado") context.push(e);
  }
  // Del resto del ingreso, lo clínico más reciente (lo viejo puede no ser pertinente: queda en 📚 Registro).
  for (const e of context.slice(-MAX_CONTEXT)) picked.push({ entry: e, reason: "contexto" });
  return picked.sort((a, b) => a.entry.observed_at.localeCompare(b.entry.observed_at) || a.entry.id - b.entry.id);
}

const v = (x: string | null | undefined) => (x && x.trim() ? x.trim() : "[falta]");
const clip = (s: string, n = MAX_NOTE) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function composeRequest(input: {
  episode: EpisodeView;
  study: string;
  target: Task | null;
  pieces: { entry: Entry; reason: Reason }[];
  timeZone: string;
}): RequestDraft {
  const { episode: e, target, timeZone: tz } = input;
  const study = input.study.trim();
  const used: UsedPiece[] = input.pieces.map((p, i) => ({ ref: i + 1, ...p }));
  const ref = (u: UsedPiece) => `[${u.ref}]`;
  const motivos = used.filter((u) => u.entry.kind === "motivo" && u.reason !== "contexto");
  const clinical = used.filter((u) => u.entry.kind === "clinico" || u.entry.kind === "resultado");
  const impressions = used.filter((u) => u.entry.kind === "impresion");
  const orders = used.filter((u) => u.entry.kind === "indicacion");

  const missing: string[] = [];
  const ficha: [string, string | null][] = [
    ["Sexo", e.sex],
    ["Edad", e.age],
    ["Peso", e.weight],
    ["Servicio", e.service],
    ["Sala", e.ward],
  ];
  const gaps = ficha.filter(([, x]) => !x).map(([k]) => k.toLowerCase());
  if (gaps.length) missing.push(`Ficha: ${gaps.join(", ")}.`);
  if (!e.diagnoses) missing.push("Diagnósticos de la ficha.");
  if (!motivos.length) missing.push(`Motivo del ${study}: no está anotado con este estudio. No lo deduzco.`);
  if (!clinical.length) missing.push("Datos clínicos recientes (no hay piezas clínicas en este ingreso).");
  if (!target) missing.push(`No encontré el encargo «${study}» en este ingreso: el borrador no está ligado a una tarea.`);
  missing.push("Datos que no se anotaron en Ronda MD (signos vitales, examen físico, hallazgos): completalos del expediente si el formato los pide.");
  missing.push("Firma, sello y entrega: pasos tuyos.");

  const dx = e.diagnoses ? e.diagnoses.split("\n").map((x, i) => `${i + 1}. ${x}`) : ["[falta]"];
  const line = (u: UsedPiece) => ` • ${pieceText(u.entry)} ${ref(u)}`;
  const lines = [
    `✍️ Borrador · Solicitud de ${study}`,
    `${episodeLabel(e)} · ingreso del ${formatDateTime(e.opened_at, tz).split(" ")[0]}`,
    "Revisalo y corregilo antes de usarlo. No está firmado ni enviado, y el encargo no cambia de estado.",
    "",
    `Paciente: ${e.alias} · Sexo: ${v(e.sex)} · Edad: ${v(e.age)} · Peso: ${v(e.weight)}`,
    `Servicio: ${v(e.service)} · Sala: ${v(e.ward)} · Cama: ${v(e.bed)}`,
    "Diagnósticos (ficha):",
    ...dx,
    "",
    `Estudio solicitado: ${study}`,
    motivos.length ? `Motivo (según el Dr): ${motivos.map((u) => `${u.entry.text} ${ref(u)}`).join("; ")}` : "Motivo: [falta]",
    "",
    "Resumen clínico:",
    ...(clinical.length ? clinical.map(line) : [" • [falta]"]),
    ...(impressions.length
      ? ["", "Impresión del Dr (tal como la expresó; no es un diagnóstico confirmado salvo que diga «Confirmada»):", ...impressions.map(line)]
      : []),
    ...(orders.length ? ["", "Indicaciones relacionadas:", ...orders.map(line)] : []),
    ...(target ? ["", `Encargo: ${target.action} · estado: ${target.status === "hecha" ? "hecha" : target.status === "en_espera" ? "en espera" : "pendiente (no consta como solicitado)"}`] : []),
    "",
    "📎 De dónde salió cada frase:",
    ...(used.length
      ? used.flatMap((u) => {
          const x = u.entry;
          const cert = x.kind === "impresion" ? ` · ${CERTAINTY_LABEL[x.certainty ?? "sospecha"].toLowerCase()}` : "";
          return [
            `[${u.ref}] ${KIND_ICON[x.kind]} ${KIND_LABEL[x.kind]}${cert} · ${SOURCE_LABEL[x.source]} · ${formatDateTime(x.observed_at, tz)} · ${REASON_LABEL[u.reason]}`,
            ...(x.quote ? [`    Frase: «${clip(x.quote)}»`] : []),
            ...x.notes.map((n) => `    Nota: «${clip(n)}»`),
          ];
        })
      : [" (no hay piezas registradas en este ingreso)"]),
    "",
    "⚠️ Falta completar:",
    ...missing.map((m) => ` • ${m}`),
  ];
  return { text: lines.join("\n"), used, missing, target };
}

/** Reúne lo necesario y arma el borrador de un ingreso. target: el encargo, si ya se conoce. */
export async function buildRequest(
  repo: Repo,
  episode: EpisodeView,
  study: string,
  target: Task | null,
  timeZone: string,
): Promise<RequestDraft> {
  const entries = await repo.listEntries(episode.id);
  const tasks = await repo.tasksOfEpisode(episode.id);
  const task = target ?? tasks.filter((t) => taskMatches(t, study)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;

  const related = new Set<number>();
  const sameNote = new Set<number>();
  if (task) {
    const links = (await repo.taskLinks(episode.id)).find((x) => x.task_id === task.id);
    const entryNotes = await repo.entryNoteIds(episode.id);
    const taskNotes = new Set(links?.noteIds ?? []);
    for (const e of entries) if ((entryNotes.get(e.id) ?? []).some((n) => taskNotes.has(n))) sameNote.add(e.id);
    if (links?.source_item_id) {
      // Relaciones (↔) que propuso /procesar y el usuario confirmó, en ambos sentidos.
      const itemIds = [links.source_item_id, ...entries.map((e) => e.source_item_id).filter((x): x is number => x !== null)];
      const info = await repo.batchLinks(itemIds);
      const me = info.find((x) => x.id === links.source_item_id);
      if (me) {
        for (const e of entries) {
          const other = info.find((x) => x.id === e.source_item_id);
          if (other && other.batch_id === me.batch_id && (me.related.includes(other.n) || other.related.includes(me.n))) related.add(e.id);
        }
      }
    }
  }
  const name = task ? studyOf(task.action) : study;
  return composeRequest({ episode, study: name, target: task, pieces: selectPieces(entries, name, { related, sameNote }), timeZone });
}

/**
 * «ayúdame a redactar la solicitud de ecocardiograma (de la cama 1)» → { study, who }.
 * null si no es un pedido de redacción: entonces el mensaje se guarda como nota, como siempre.
 */
export function parseComposeRequest(text: string): { study: string; who: string | null } | null {
  const m =
    /^\s*(?:(?:por\s+favor\s*,?\s*)?ay[uú]dame\s+a\s+)?redact(?:a|á|ar|ame|áme)\s+(?:la\s+|una\s+)?solicitud\s+(?:de(?:l)?|para)\s+(?:(?:el|la|un|una)\s+)?(.{2,80}?)\s*[.!?]*\s*$/iu.exec(
      text,
    );
  if (!m) return null;
  const body = m[1]!.trim();
  const bed = /^(.+?)\s+(?:de|para|del)\s+(?:la\s+)?cama\s+(\S+)$/iu.exec(body);
  return bed ? { study: bed[1]!.trim(), who: bed[2]! } : { study: body, who: null };
}

/**
 * /redactar [cama|siglas] <estudio>, o la frase natural.
 * Sin paciente: busca el encargo de ese estudio en los ingresos activos. Si hay más de uno, pregunta.
 */
export async function composeCommand(chatId: number, study: string, who: string | null, deps: Deps): Promise<void> {
  const { repo, tg } = deps;
  if (!study.trim()) {
    await tg.sendMessage(chatId, "Decime qué solicitud: /redactar 1 ecocardiograma (cama o siglas, y el estudio).");
    return;
  }
  if (who) {
    const ids = await repo.resolveLabel(chatId, who, deps.now());
    const eps = (await Promise.all(ids.map((id) => repo.getEpisode(id)))).filter((x): x is EpisodeView => !!x && x.status === "activo");
    if (eps.length !== 1) {
      await tg.sendMessage(
        chatId,
        eps.length ? `«${who}» coincide con ${eps.length} pacientes activos. Usá las siglas: /redactar ABC ${study}.` : `No hay un paciente activo «${who}». Mirá /pacientes.`,
      );
      return;
    }
    return sendRequest(chatId, eps[0]!, study, null, deps);
  }
  const active = await repo.listEpisodes(chatId, "activo");
  const matches: { ep: EpisodeView; task: Task }[] = [];
  for (const ep of active) {
    for (const t of await repo.tasksOfEpisode(ep.id)) if (taskMatches(t, study)) matches.push({ ep, task: t });
  }
  if (matches.length === 1) return sendRequest(chatId, matches[0]!.ep, study, matches[0]!.task, deps);
  if (!matches.length) {
    await tg.sendMessage(
      chatId,
      `No encontré un encargo «${study}» en los pacientes activos, así que no sé de quién es. Decime la cama o las siglas: /redactar 1 ${study}.`,
    );
    return;
  }
  await tg.sendMessage(chatId, `«${study}» aparece en ${matches.length} encargos. ¿De cuál redacto la solicitud?`, {
    keyboard: matches.slice(0, 8).map(({ ep, task }) => [{ text: `${episodeLabel(ep)} — ${task.action}`.slice(0, 60), callback_data: `w:t:${task.id}` }]),
  });
}

/** Botón «✍️ Redactar solicitud» de un encargo (w:t:<tarea>). */
export async function composeFromTask(chatId: number, taskId: number, deps: Deps): Promise<string | undefined> {
  const task = await deps.repo.getTask(taskId);
  if (!task || task.chat_id !== chatId) return "No encontrado.";
  if (task.episode_id === null) return "Vinculá primero la tarea a un paciente (🛏 Paciente).";
  const ep = await deps.repo.getEpisode(task.episode_id);
  if (!ep) return "No encontrado.";
  await sendRequest(chatId, ep, studyOf(task.action), task, deps);
  return undefined;
}

async function sendRequest(chatId: number, ep: EpisodeView, study: string, task: Task | null, deps: Deps): Promise<void> {
  const draft = await buildRequest(deps.repo, ep, study, task, deps.config.timeZone);
  await deps.tg.sendMessage(chatId, draft.text.slice(0, 4000), {
    keyboard: [[{ text: "🛏 Ficha del paciente", callback_data: patientCb("v", ep.id) }]],
  });
}
