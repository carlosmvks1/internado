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
import { mentionsStudy, sameStudy, studyOf as studyRef, type StudyRef } from "./ai/terms";
import { polishNarrative, type Fact, type NarrativeInput } from "./ai/narrative";
import { DEFAULT_MODEL } from "./ai/interpreter";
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
  /** Solicitud redactada, con [n] y [falta: …]. */
  draft: string;
  /** Datos usados, procedencia de cada [n] y lo que falta. */
  sources: string;
  /** Ambos juntos (para pruebas y registros). */
  text: string;
  used: UsedPiece[];
  missing: string[];
  target: Task | null;
  /** Resumen clínico (con [n]). */
  summary: string;
  /** Hechos para la redacción con IA. */
  narrative: NarrativeInput;
  /** Cómo se redactó el resumen (se muestra en las fuentes). */
  redaction: string;
  /** El mismo borrador con otro resumen (p. ej. el redactado por IA y verificado). */
  withSummary(summary: string, redaction: string): RequestDraft;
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
  const ref = studyRef(study);
  if (ref.key && sameStudy(studyRef(task.action), ref)) return true;
  const a = normalized(task.action);
  const s = normalized(studyOf(task.action));
  return a.includes(q) || (s.length >= 4 && q.includes(s));
}

function mentions(text: string | null, study: string): boolean {
  if (!text) return false;
  const ref = studyRef(study);
  if (ref.key) return mentionsStudy(text, ref);
  const q = normalized(study);
  return q.length >= 3 && normalized(text).includes(q);
}

/** Lo clínico más reciente del ingreso que entra como contexto (lo viejo queda en 📚 Registro). */
const MAX_CONTEXT = 8;
const MAX_CONTEXT_IMPRESSIONS = 4;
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
  // Del resto del ingreso: lo clínico y los resultados más recientes, y las últimas impresiones.
  const clinical = context.filter((e) => e.kind !== "impresion").slice(-MAX_CONTEXT);
  const impressions = context.filter((e) => e.kind === "impresion").slice(-MAX_CONTEXT_IMPRESSIONS);
  for (const e of [...clinical, ...impressions]) picked.push({ entry: e, reason: "contexto" });
  return picked.sort((a, b) => a.entry.observed_at.localeCompare(b.entry.observed_at) || a.entry.id - b.entry.id);
}

const v = (x: string | null | undefined) => (x && x.trim() ? x.trim() : "[falta]");
const clip = (s: string, n = MAX_NOTE) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Primera letra en mayúscula y punto final: para unir piezas en una redacción. */
function sentence(text: string): string {
  const t = text.trim().replace(/[.;,\s]+$/, "");
  return t ? `${t[0]!.toLocaleUpperCase("es")}${t.slice(1)}.` : "";
}

/** «Insuficiencia mitral» → «insuficiencia mitral» dentro de una oración (no toca siglas: «ICC»). */
function inline(text: string): string {
  const t = text.trim().replace(/[.;,\s]+$/, "");
  return /^\p{Lu}\p{Ll}/u.test(t) ? `${t[0]!.toLocaleLowerCase("es")}${t.slice(1)}` : t;
}

/** Oración con su fuente antes del punto: «Congestión en mejoría [1].» */
function cited(text: string, r: string): string {
  const t = sentence(text);
  return t ? `${t.slice(0, -1)} ${r}.` : "";
}

/** «aclarar el cuadro» → «para aclarar el cuadro»; «soplo nuevo» → «por soplo nuevo». */
function purpose(text: string): string {
  const t = inline(text);
  if (/^(para|por|a fin de|con el fin de)\s/iu.test(t)) return t;
  const first = t.split(/\s+/)[0] ?? "";
  return /(ar|er|ir)$/iu.test(first) ? `para ${t}` : `por ${t}`;
}

/** Cómo se escribe cada certeza: presente (hoy) y pasado (otro día). */
const IMPRESSION_PHRASE: Record<string, [string, string]> = {
  sospecha: ["se plantea la posibilidad de", "se planteó la posibilidad de"],
  probable: ["se considera probable", "se consideró probable"],
  confirmada: ["se confirma", "se confirmó"],
  descartada: ["se descarta", "se descartó"],
};
const IMPRESSION_LABEL: Record<string, string> = {
  sospecha: "Sospecha de",
  probable: "Probable",
  confirmada: "Confirmado:",
  descartada: "Descartado:",
};
const SOURCE_OPENING: Record<string, [string, string]> = {
  pase: ["Durante el pase de visita", "durante el pase de visita"],
  expediente: ["Según el expediente", "según el expediente"],
  resultado: ["Según el resultado", "según el resultado"],
  propio: ["Según lo anotado", "según lo anotado"],
};

/** «a [1]», «a [1] y b [2]», «a [1], b [2] y c [3]». */
function list(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`;
}

/**
 * Arma dos textos:
 * - draft: la solicitud, con un resumen clínico en prosa para revisar y copiar. Cada frase lleva [n]
 *   (su fuente) y lo que no está registrado queda como [falta: …]. Solo usa el texto de las piezas
 *   confirmadas y los datos de la ficha: no agrega hallazgos, signos ni conclusiones. «por lo que»
 *   une una impresión con la solicitud solo si el Dr las relacionó (↔ o mismo estudio).
 * - sources: los datos que se usaron, de dónde salió cada [n] y lo que falta completar.
 * Este resumen se arma sin IA; buildRequest puede reemplazarlo por uno redactado con IA y verificado.
 */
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
  const f = (label: string, x: string | null | undefined) => (x && x.trim() ? x.trim() : `[falta: ${label}]`);

  const missing: string[] = [];
  const ficha: [string, string | null][] = [
    ["sexo", e.sex],
    ["edad", e.age],
    ["peso", e.weight],
    ["servicio", e.service],
    ["sala", e.ward],
  ];
  const gaps = ficha.filter(([, x]) => !x).map(([k]) => k);
  if (gaps.length) missing.push(`Ficha: ${gaps.join(", ")}.`);
  if (!e.diagnoses) missing.push("Diagnósticos de la ficha.");
  if (!motivos.length) missing.push(`Motivo del ${study}: no está anotado con este estudio. No lo deduzco.`);
  if (!clinical.length) missing.push("Datos clínicos: no hay piezas clínicas en este ingreso para el resumen.");
  if (!target) missing.push(`No encontré el encargo «${study}» en este ingreso: el borrador no está ligado a una tarea.`);
  missing.push("Lo que no se anotó en Ronda MD (signos vitales, examen físico, otros hallazgos): completalo del expediente si el formato lo pide.");
  missing.push("Nombre, firma y sello del médico, y la entrega: pasos tuyos.");

  // Cronología: lo del último día va como estado actual; lo anterior, con su fecha.
  const day = (u: UsedPiece) => formatDateTime(u.entry.observed_at, tz).split(" ")[0]!;
  const lastDay = used.length ? day(used.reduce((a, b) => (a.entry.observed_at > b.entry.observed_at ? a : b))) : "";
  const today = (u: UsedPiece) => day(u) === lastDay;
  const item = (u: UsedPiece) => `${inline(u.entry.text)} ${ref(u)}`;

  const sexWord = e.sex === "M" ? "masculino " : e.sex === "F" ? "femenina " : "";
  const hosp = e.sex === "F" ? "hospitalizada" : e.sex === "M" ? "hospitalizado" : "hospitalizado/a";
  const intro = `Paciente ${sexWord}de ${f("edad", e.age)}, ${hosp} en el servicio de ${f("servicio", e.service)}`;
  const parts: string[] = [];
  const earlier = clinical.filter((u) => !today(u));
  const current = clinical.filter(today);
  if (!earlier.length && current.length) parts.push(`${intro}, con ${list(current.map(item))}.`);
  else {
    parts.push(`${intro}.`);
    const days = [...new Set(earlier.map(day))];
    for (const d of days) parts.push(`El ${d}: ${list(earlier.filter((u) => day(u) === d).map(item))}.`);
    if (current.length) parts.push(`El ${lastDay}: ${list(current.map(item))}.`);
  }

  // Impresiones: agrupadas por día, fuente y certeza. Las que el Dr ligó al estudio van al final,
  // unidas a la solicitud con «por lo que».
  const request = motivos.length ? `se solicita ${study} ${motivos.map((u) => `${purpose(u.entry.text)} ${ref(u)}`).join(" y ")}` : `se solicita ${study}`;
  const groups = new Map<string, UsedPiece[]>();
  for (const u of impressions) {
    const k = `${u.reason === "vinculada" ? 1 : 0}|${day(u)}|${u.entry.source}|${u.entry.certainty ?? "sospecha"}`;
    groups.set(k, [...(groups.get(k) ?? []), u]);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  let requested = false;
  ordered.forEach(([k, us], i) => {
    const linked = k.startsWith("1|");
    const u0 = us[0]!;
    const past = !today(u0);
    const [phrase, phrasePast] = IMPRESSION_PHRASE[u0.entry.certainty ?? "sospecha"]!;
    const [open, openMid] = SOURCE_OPENING[u0.entry.source] ?? SOURCE_OPENING.pase!;
    const dx = list(us.map((u, j) => `${j && /posibilidad de$/.test(phrase) ? "de " : ""}${item(u)}`));
    const lead = past ? `El ${day(u0)}, ${openMid}, ${phrasePast}` : `${open} ${phrase}`;
    const last = i === ordered.length - 1;
    if (linked && last) {
      parts.push(`${lead} ${dx}, por lo que ${request}.`);
      requested = true;
    } else parts.push(`${lead} ${dx}.`);
  });
  if (orders.length) parts.push(`Se indicó ${list(orders.map(item))}.`);
  if (!requested) parts.push(`${request[0]!.toLocaleUpperCase("es")}${request.slice(1)}.`);
  const summary = parts.join(" ");

  const impressionLine = impressions.length
    ? impressions.map((u) => `${IMPRESSION_LABEL[u.entry.certainty ?? "sospecha"]} ${inline(u.entry.text)} (según el Dr.) ${ref(u)}`).join("; ")
    : "[falta: no hay impresión del Dr. registrada]";
  const motivoLine = motivos.length ? `${motivos.map((u) => `${inline(u.entry.text)} (según el Dr.) ${ref(u)}`).join("; ")}.` : "[falta: el motivo no está anotado]";
  const dxList = e.diagnoses ? e.diagnoses.split("\n").map((x, i) => `${i + 1}. ${x}`).join("; ") : "[falta: diagnósticos]";
  const fichaUsed = ficha.filter(([, x]) => x).map(([k, x]) => `${k} ${x}`);

  const narrative: NarrativeInput = {
    study,
    baseline: summary,
    patient: { age: e.age, sex: e.sex, service: e.service, ward: e.ward, bed: e.bed },
    facts: used.map(
      (u): Fact => ({
        ref: u.ref,
        kind: u.entry.kind,
        certainty: u.entry.kind === "impresion" ? (u.entry.certainty ?? "sospecha") : null,
        source: u.entry.source,
        day: day(u),
        text: u.entry.text,
        quote: u.entry.quote,
        subject: u.entry.subject,
        linked: u.reason === "vinculada",
      }),
    ),
  };

  const render = (summaryText: string, redaction: string): RequestDraft => {
    const draft = [
      `✍️ Borrador redactado · Solicitud de ${study}`,
      "Para revisar y corregir. [n] = de dónde salió (mensaje siguiente) · [falta: …] = dato que no está en Ronda MD.",
      "",
      `SOLICITUD DE ${study.toLocaleUpperCase("es")}`,
      `Servicio: ${f("servicio", e.service)} · Sala: ${f("sala", e.ward)} · Cama: ${f("cama", e.bed)}`,
      `Paciente: ${e.alias} · Sexo: ${f("sexo", e.sex)} · Edad: ${f("edad", e.age)} · Peso: ${f("peso", e.weight)}`,
      `Diagnósticos: ${dxList}`,
      "",
      `Resumen clínico: ${summaryText}`,
      "",
      `Impresión diagnóstica: ${impressionLine}`,
      `Motivo de la solicitud: ${motivoLine}`,
      `Estudio solicitado: ${sentence(study)}`,
      "",
      "Médico que solicita: [falta: nombre, firma y sello]",
    ].join("\n");
    const sources = [
      `📎 Fuentes · Solicitud de ${study} · ${episodeLabel(e)} · ingreso del ${formatDateTime(e.opened_at, tz).split(" ")[0]}`,
      "No está firmada ni enviada, y el encargo no cambió de estado.",
      `Redacción: ${redaction}`,
      "",
      `Datos de la ficha usados: ${[...fichaUsed, `cama ${e.bed ?? "—"}`, e.diagnoses ? "diagnósticos" : null].filter(Boolean).join(", ")}.`,
      ...(target
        ? [`Encargo: ${target.action} · ${target.status === "hecha" ? "hecho" : target.status === "en_espera" ? "en espera" : "pendiente (no consta como solicitado)"}`]
        : []),
      "",
      "De dónde salió cada frase:",
      ...(used.length
        ? used.flatMap((u) => {
            const x = u.entry;
            const cert = x.kind === "impresion" ? ` · ${CERTAINTY_LABEL[x.certainty ?? "sospecha"].toLowerCase()}` : "";
            return [
              `[${u.ref}] ${KIND_ICON[x.kind]} ${KIND_LABEL[x.kind]}${cert} · ${SOURCE_LABEL[x.source]} · ${formatDateTime(x.observed_at, tz)} · ${REASON_LABEL[u.reason]}`,
              `    Registrado: «${pieceText(x)}»`,
              ...(x.quote ? [`    Frase: «${clip(x.quote)}»`] : []),
              ...x.notes.map((n) => `    Nota: «${clip(n)}»`),
            ];
          })
        : [" (no hay piezas registradas en este ingreso)"]),
      "",
      "⚠️ Falta completar:",
      ...missing.map((m) => ` • ${m}`),
    ].join("\n");
    return {
      draft,
      sources,
      text: `${draft}\n\n${sources}`,
      used,
      missing,
      target,
      summary: summaryText,
      narrative,
      redaction,
      withSummary: render,
    };
  };
  return render(summary, PLAIN_REDACTION);
}

export const PLAIN_REDACTION = "armada sin IA con el texto de cada pieza.";

/** El borrador sin las marcas [n], para copiar (las [falta: …] se quedan). */
export function withoutRefs(draft: string): string {
  return draft
    .split("\n")
    .filter((l) => !l.startsWith("Para revisar y corregir."))
    .map((l) => l.replace(/ \[\d+\]/g, ""))
    .join("\n")
    .replace("✍️ Borrador redactado ·", "📋 Borrador sin referencias ·");
}

/**
 * Reúne lo necesario y arma el borrador de un ingreso. target: el encargo, si ya se conoce.
 *
 * Recupera el contexto de todo el ingreso, no solo de la nota del encargo:
 * - piezas cuyo estudio es el mismo (por nombre, sinónimo o abreviatura: «eco», «ETT»…), de cualquier día;
 * - piezas que el Dr relacionó (↔) con el encargo o con esas piezas, aunque sean de otro /procesar;
 * - piezas de la misma nota que el encargo;
 * - lo clínico más reciente del ingreso (pase, expediente o resultados) como contexto.
 * ai: si se pasa, el resumen se redacta con IA y se verifica; si no pasa, queda el armado sin IA.
 */
export async function buildRequest(
  repo: Repo,
  episode: EpisodeView,
  study: string,
  target: Task | null,
  timeZone: string,
  ai?: { runner: Deps["ai"]; model?: string },
): Promise<RequestDraft> {
  const entries = await repo.listEntries(episode.id);
  const tasks = await repo.tasksOfEpisode(episode.id);
  const task = target ?? tasks.filter((t) => taskMatches(t, study)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
  const name = task ? studyOf(task.action) : study;

  const related = new Set<number>();
  const sameNote = new Set<number>();
  const links = task ? (await repo.taskLinks(episode.id)).find((x) => x.task_id === task.id) : undefined;
  if (task) {
    const entryNotes = await repo.entryNoteIds(episode.id);
    const taskNotes = new Set(links?.noteIds ?? []);
    for (const e of entries) if ((entryNotes.get(e.id) ?? []).some((n) => taskNotes.has(n))) sameNote.add(e.id);
  }
  // Grafo de relaciones (↔) de /procesar, en todos los borradores del ingreso.
  const itemOfEntry = new Map(entries.filter((e) => e.source_item_id !== null).map((e) => [e.source_item_id!, e.id]));
  const itemIds = [...itemOfEntry.keys(), ...(links?.source_item_id ? [links.source_item_id] : [])];
  const info = await repo.batchLinks(itemIds);
  const neighbors = (itemId: number) => {
    const me = info.find((x) => x.id === itemId);
    if (!me) return [];
    return info.filter((o) => o.id !== me.id && o.batch_id === me.batch_id && (me.related.includes(o.n) || o.related.includes(me.n))).map((o) => o.id);
  };
  // Semillas: el encargo y las piezas del mismo estudio. Se sigue hasta dos pasos (motivo → impresión → dato).
  const seeds = [
    ...(links?.source_item_id ? [links.source_item_id] : []),
    ...entries.filter((e) => e.source_item_id !== null && e.subject && (mentions(e.subject, name) || mentions(name, e.subject))).map((e) => e.source_item_id!),
  ];
  let frontier = seeds;
  const seen = new Set(seeds);
  for (let depth = 0; depth < 2; depth++) {
    const next: number[] = [];
    for (const id of frontier) for (const n of neighbors(id)) if (!seen.has(n)) (seen.add(n), next.push(n));
    frontier = next;
  }
  for (const id of seen) {
    const entryId = itemOfEntry.get(id);
    if (entryId !== undefined) related.add(entryId);
  }

  const plain = composeRequest({ episode, study: name, target: task, pieces: selectPieces(entries, name, { related, sameNote }), timeZone });
  if (!ai || !plain.used.length) return plain;
  const r = await polishNarrative(ai.runner, ai.model ?? DEFAULT_MODEL, plain.narrative);
  if (r.text) return plain.withSummary(r.text, "con IA y verificada: cada oración cita sus fuentes [n], sin palabras clínicas nuevas y con la certeza tal como se registró.");
  return plain.withSummary(plain.summary, `${PLAIN_REDACTION} (La redacción con IA no pasó la verificación: ${r.problems.slice(0, 2).join("; ")}.)`);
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
  const r = await buildRequest(deps.repo, ep, study, task, deps.config.timeZone, aiOf(deps));
  const clean = r.target ? [[{ text: "📋 Sin referencias (para copiar)", callback_data: `w:l:${r.target.id}` }]] : [];
  await deps.tg.sendMessage(chatId, r.draft.slice(0, 4000), { keyboard: clean });
  await deps.tg.sendMessage(chatId, r.sources.slice(0, 4000), {
    keyboard: [[{ text: "🛏 Ficha del paciente", callback_data: patientCb("v", ep.id) }]],
  });
}

/** Botón «📋 Sin referencias»: el mismo borrador, sin las marcas [n]. */
export async function cleanFromTask(chatId: number, taskId: number, deps: Deps): Promise<string | undefined> {
  const task = await deps.repo.getTask(taskId);
  if (!task || task.chat_id !== chatId || task.episode_id === null) return "No encontrado.";
  const ep = await deps.repo.getEpisode(task.episode_id);
  if (!ep) return "No encontrado.";
  const r = await buildRequest(deps.repo, ep, studyOf(task.action), task, deps.config.timeZone, aiOf(deps));
  await deps.tg.sendMessage(chatId, withoutRefs(r.draft).slice(0, 4000));
  return undefined;
}

function aiOf(deps: Deps): { runner: Deps["ai"]; model?: string } | undefined {
  return deps.config.narrative === "ia" ? { runner: deps.ai, model: deps.model } : undefined;
}
