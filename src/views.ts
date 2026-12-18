/** Cómo se ven tareas, borradores y listas en Telegram (texto plano + botones). */
import type { Batch, DraftItem, PieceKind, Task, TaskFields, TaskStatus } from "./db";
import { CERTAINTY_LABEL, KIND_ICON, KIND_LABEL, SOURCE_LABEL, pieceText, unlinkedLabel, type Certainty } from "./patients";
import type { InlineButton, Keyboard } from "./telegram";
import { dayLabel, localDate } from "./time";

export const STATUS_LABEL: Record<TaskStatus, string> = {
  pendiente: "Pendiente",
  en_espera: "En espera",
  hecha: "Hecha",
};
export const STATUS_CODE: Record<string, TaskStatus> = { p: "pendiente", w: "en_espera", d: "hecha" };
const CODE_OF: Record<TaskStatus, string> = { pendiente: "p", en_espera: "w", hecha: "d" };

const CATEGORY_LABEL: Record<string, string> = {
  laboratorio: "Laboratorio",
  imagen: "Imagen",
  interconsulta: "Interconsulta",
  procedimiento: "Procedimiento",
  evaluacion: "Evaluación",
  comunicacion: "Comunicación",
  documentacion: "Documentación",
  egreso: "Egreso",
  academico: "Académico",
  encargo: "Encargo",
  logistica: "Logística",
};

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });

export function formatDue(f: Pick<TaskFields, "due_time" | "due_kind" | "due_text">): string {
  if (f.due_time) return `${f.due_kind === "antes_de" ? "antes de las" : "a las"} ${f.due_time}`;
  return f.due_text ?? "";
}

/** Contexto para mostrar plazos relativos a "ahora" (día, vencida). Opcional: sin él se ve como antes. */
export interface TimeCtx {
  now: Date;
  timeZone: string;
}

/** "antes de las 11:00", con el día si no es hoy: "antes de las 11:00 · mañana". */
export function dueLabel(
  f: Pick<TaskFields, "due_time" | "due_kind" | "due_text" | "due_at">,
  now: Date,
  timeZone: string,
): string {
  const base = formatDue(f);
  if (!f.due_at || !base) return base;
  const day = dayLabel(new Date(f.due_at), now, timeZone);
  return day ? `${base} · ${day}` : base;
}

export function isOverdue(task: Pick<Task, "status" | "due_at">, now: Date): boolean {
  return task.status !== "hecha" && !!task.due_at && Date.parse(task.due_at) <= now.getTime();
}

/**
 * F0: lo vinculado con la etiqueta del ingreso; lo escrito sin ingreso, entre comillas y marcado,
 * para que «5» no se lea como el paciente que hoy ocupa la cama 5.
 */
function title(f: Pick<TaskFields, "patient" | "action"> & { patient_label?: string | null }): string {
  if (f.patient_label) return `${f.patient_label} · ${f.action}`;
  return f.patient ? `${unlinkedLabel(f.patient)} · ${f.action}` : f.action;
}

function detailLine(f: TaskFields, ctx?: TimeCtx): string {
  const due = ctx ? dueLabel(f, ctx.now, ctx.timeZone) : formatDue(f);
  return [CATEGORY_LABEL[f.category] ?? f.category, STATUS_LABEL[f.status], due && `🕐 ${due}`]
    .filter(Boolean)
    .join(" · ");
}

function notesLine(notes: string[]): string {
  return notes.length ? `📝 ${notes.map((n) => `«${n}»`).join(" · ")}` : "";
}

// ───────────── Borrador ─────────────

/** Una propuesta con duda o alertas abiertas no entra en "Confirmar todo". La traza de una contradicción
 *  ya resuelta (✔) no es una alerta: queda para el registro. */
export function needsReview(item: Pick<DraftItem, "doubt" | "alerts">): boolean {
  return Boolean(item.doubt) || openAlerts(item).length > 0;
}

/** Comienzo de la alerta «¿De qué paciente es?» (process.ts la agrega y la quita). */
export const PATIENT_ALERT = "¿De qué paciente es?";

// ───────────── Contradicciones explícitas (v0.5.4) ─────────────
// Una pieza que contradice su frase de la nota (certeza, negación, condición, plazo, acción, revocación)
// lleva una alerta ⛔ por campo. Se resuelve solo eligiendo ese campo: la certeza en su fila, el texto
// (corregido, «Usar la nota» o «Mantener»), el plazo, o «Mantener» la vigencia. «✓ Ya está claro» no
// alcanza. Al resolverla, la alerta se convierte en una traza ✔ que se guarda con la pieza.

export const CONTRADICTION_ALERT = "⛔ Contradicción";
export const RESOLVED_ALERT = "✔ Resuelto";
export type ContradictionField = "certeza" | "texto" | "plazo" | "vigencia";
export const CONTRADICTION_FIELDS: ContradictionField[] = ["certeza", "texto", "plazo", "vigencia"];
export interface Contradiction {
  field: ContradictionField;
  reason: string;
  /** Lo que dice la nota para ese campo, si se puede usar tal cual. */
  said: string | null;
}
export interface ResolvedContradiction extends Contradiction {
  proposed: string;
  chosen: string;
  how: string;
}

export function contradictionAlert(c: Contradiction): string {
  return `${CONTRADICTION_ALERT} (${c.field}): ${c.reason}${c.said ? ` Según la nota: «${c.said}».` : ""}`;
}

export function parseContradiction(a: string): Contradiction | null {
  const m = /^⛔ Contradicción \((certeza|texto|plazo|vigencia)\): ([\s\S]*?)(?: Según la nota: «([\s\S]*)»\.)?$/u.exec(a);
  return m ? { field: m[1] as ContradictionField, reason: m[2]!, said: m[3] ?? null } : null;
}

export function resolvedAlert(r: ResolvedContradiction): string {
  return `${RESOLVED_ALERT} (${r.field}): ${r.reason}${r.said ? ` Según la nota: «${r.said}».` : ""} · Propuesta de la IA: «${r.proposed}» · Elegido: «${r.chosen}» (${r.how}).`;
}

export function parseResolved(a: string): ResolvedContradiction | null {
  const m = /^✔ Resuelto \((certeza|texto|plazo|vigencia)\): ([\s\S]*?)(?: Según la nota: «([\s\S]*?)»\.)? · Propuesta de la IA: «([\s\S]*)» · Elegido: «([\s\S]*)» \(([^()]*)\)\.$/u.exec(a);
  return m ? { field: m[1] as ContradictionField, reason: m[2]!, said: m[3] ?? null, proposed: m[4]!, chosen: m[5]!, how: m[6]! } : null;
}

/** Alertas que todavía piden algo (las trazas ✔ no). */
export function openAlerts(item: Pick<DraftItem, "alerts">): string[] {
  return item.alerts.filter((a) => !a.startsWith(RESOLVED_ALERT));
}

/** Contradicciones sin resolver de una propuesta. */
export function openContradictions(item: Pick<DraftItem, "alerts">): Contradiction[] {
  return item.alerts.map(parseContradiction).filter((c): c is Contradiction => c !== null);
}

export function hasContradiction(item: Pick<DraftItem, "alerts">, field?: ContradictionField): boolean {
  return openContradictions(item).some((c) => !field || c.field === field);
}

function alertLine(a: string): string {
  return a.startsWith(CONTRADICTION_ALERT) || a.startsWith(RESOLVED_ALERT) ? a : `⚠️ ${a}`;
}

/** Valor actual de un campo en contradicción (lo que propuso la IA, si nadie lo cambió). */
export function fieldValue(item: Pick<DraftItem, "certainty" | "due_text" | "due_time" | "action">, field: ContradictionField): string {
  if (field === "certeza") return item.certainty ?? "sospecha";
  if (field === "plazo") return item.due_text ?? item.due_time ?? "sin plazo";
  return item.action;
}

/**
 * La última decisión registrada de un campo no coincide con el valor actual (p. ej. un cambio
 * hecho por otro camino). Se trata como contradicción abierta: no se guarda hasta volver a elegir.
 */
export function staleDecision(item: Pick<DraftItem, "alerts" | "kind" | "certainty" | "action" | "due_text" | "due_time">): ContradictionField | null {
  for (const field of ["certeza", "texto", "plazo"] as const) {
    const last = item.alerts.map(parseResolved).filter((r) => r?.field === field).at(-1);
    if (!last) continue;
    if (field === "certeza" && (item.kind !== "impresion" || !/^(sospecha|probable|confirmada|descartada)$/.test(last.chosen))) continue;
    if (last.chosen !== fieldValue(item, field)) return field;
  }
  return null;
}

export type Blocker = "patient" | "doubt" | "contradiction";

/**
 * Lo que impide guardar una propuesta aunque se marque: tocar ⚠️ no alcanza.
 * - patient: una pieza del registro sin ingreso, o un encargo cuyo paciente no está claro
 *   (se resuelve eligiendo el ingreso o, solo en encargos, «📋 Tarea general»).
 * - doubt: la IA no entendió qué hay que hacer (se resuelve corrigiendo el texto o con «✓ Ya está claro»).
 */
export function blockers(
  item: Pick<DraftItem, "kind" | "episode_id" | "alerts" | "doubt"> & Partial<Pick<DraftItem, "certainty" | "action" | "due_text" | "due_time">>,
): Blocker[] {
  const out: Blocker[] = [];
  if ((item.kind !== "encargo" && item.episode_id === null) || item.alerts.some((a) => a.startsWith(PATIENT_ALERT))) out.push("patient");
  if (item.doubt) out.push("doubt");
  const stale =
    item.action !== undefined &&
    staleDecision({ ...item, certainty: item.certainty ?? null, action: item.action, due_text: item.due_text ?? null, due_time: item.due_time ?? null }) !== null;
  if (hasContradiction(item) || stale) out.push("contradiction");
  return out;
}

export const BLOCKER_TEXT: Record<Blocker, string> = {
  patient: "elegir el paciente (🛏 Paciente)",
  doubt: "aclarar la duda (✏️ Texto o ✓ Ya está claro)",
  contradiction: "resolver la contradicción con la nota (⛔: elegí el valor de ese campo; «Ya está claro» no alcanza)",
};

export function itemText(item: DraftItem): string {
  const prefix =
    item.decision === "confirmed" ? "✅ Confirmada\n" : item.decision === "discarded" ? "🗑 Descartada\n" : "";
  const mark = item.decision === "pending" && needsReview(item) ? "⚠️ " : "";
  return [
    `${prefix}${mark}${title(item)}`,
    detailLine(item),
    notesLine(item.notes),
    item.decision === "pending" && item.doubt ? `❓ ${item.doubt}` : "",
    ...(item.decision === "pending" ? item.alerts.map(alertLine) : []),
  ]
    .filter(Boolean)
    .join("\n");
}

export function itemKeyboard(item: DraftItem): Keyboard | undefined {
  if (item.decision !== "pending") return undefined;
  return [[btn("✓ Confirmar", `i:c:${item.id}`), btn("✏️ Editar", `i:e:${item.id}`), btn("✗ Descartar", `i:x:${item.id}`)]];
}

export function editText(
  f: TaskFields & { notes: string[] } & Partial<Pick<DraftItem, "kind" | "certainty" | "subject" | "quote" | "source" | "patient_label" | "episode_id" | "alerts" | "doubt">>,
  ctx?: TimeCtx,
): string {
  const missing =
    f.kind && f.alerts && f.episode_id !== undefined
      ? blockers({ ...f, kind: f.kind, episode_id: f.episode_id, alerts: f.alerts, doubt: f.doubt ?? null })
      : [];
  const top = missing.length ? `⚠️ Para poder guardarla falta: ${missing.map((b) => BLOCKER_TEXT[b]).join(" · ")}.\n` : "";
  const doubt = (f.doubt ? `\n❓ ${f.doubt}` : "") + contradictionLines(f.alerts ?? []);
  if (!f.kind || f.kind === "encargo") {
    const who = f.patient_label ? `\n🛏 ${f.patient_label}` : f.kind ? `\n🛏 ${f.patient ? `${f.patient} → sin ingreso` : "sin paciente"}` : "";
    return `${top}✏️ Editando\n${title(f)}\n${detailLine(f, ctx)}${who}${doubt}\n${notesLine(f.notes)}\n\nTocá un campo para cambiarlo.`;
  }
  const piece = { kind: f.kind, certainty: f.certainty ?? null, subject: f.subject ?? null, action: f.action };
  return [
    `${top}✏️ Editando pieza`,
    pieceLabel(piece),
    `Tipo: ${KIND_LABEL[f.kind]}${f.kind === "impresion" ? ` · Certeza: ${CERTAINTY_LABEL[f.certainty ?? "sospecha"]}` : ""} · Fuente: ${SOURCE_LABEL[f.source ?? "pase"]}`,
    `🛏 ${f.patient_label ?? (f.patient ? `${f.patient} → sin ingreso` : "sin paciente")}`,
    f.quote ? `Frase: «${f.quote}»` : "",
    doubt.trim(),
    notesLine(f.notes),
    "",
    "Tocá un campo para cambiarlo. La certeza solo cambia si la tocás vos.",
  ]
    .filter((l, idx, a) => l !== "" || (idx > 0 && a[idx - 1] !== ""))
    .join("\n");
}

const CONTRADICTION_HINT: Record<ContradictionField, string> = {
  certeza: "Elegí la certeza en su fila (la de la nota o la propuesta): no se guarda hasta que la elijas.",
  texto: "Corregí el texto (✏️ Texto), usá la frase de la nota o mantené la propuesta.",
  plazo: "Corregí el plazo (🕐 Plazo) o mantené el propuesto.",
  vigencia: "Si ya no va, 🚫 No guardar; si sigue vigente, «Sigue vigente».",
};

/** Contradicciones abiertas (con qué hacer) y resueltas (traza), para la vista de edición. */
function contradictionLines(alerts: string[]): string {
  const lines: string[] = [];
  for (const a of alerts) {
    const c = parseContradiction(a);
    if (c) lines.push(`${a}\n   → ${CONTRADICTION_HINT[c.field]}`);
    else if (a.startsWith(RESOLVED_ALERT)) lines.push(a);
  }
  return lines.length ? `\n${lines.join("\n")}` : "";
}

/** Botones de resolución por campo: i:r:<id>:<campo><elección> (t/p/v + k mantener, n usar la nota). */
export const RESOLVE_FIELD: Record<string, ContradictionField> = { t: "texto", p: "plazo", v: "vigencia" };

export const KIND_CODE: Record<string, PieceKind> = { c: "clinico", i: "impresion", m: "motivo", n: "indicacion", r: "resultado", e: "encargo" };
const KIND_BUTTON: Record<PieceKind, string> = {
  clinico: "🩺 Clínico",
  impresion: "💭 Impresión",
  motivo: "🎯 Motivo",
  indicacion: "💊 Indicación",
  resultado: "🧪 Resultado",
  encargo: "📋 Encargo",
};
export const CERTAINTY_CODE: Record<string, Certainty> = { s: "sospecha", p: "probable", c: "confirmada", d: "descartada" };

/** Menú de edición de una propuesta de /procesar: texto, paciente, tipo y (según el tipo) certeza o estado. */
export function itemEditKeyboard(item: DraftItem): Keyboard {
  const mark = (on: boolean, text: string) => (on ? `• ${text}` : text);
  const cb = (op: string, arg = "") => (arg ? `i:${op}:${item.id}:${arg}` : `i:${op}:${item.id}`);
  const kinds = Object.entries(KIND_CODE).map(([code, k]) => btn(mark(item.kind === k, KIND_BUTTON[k]), cb("y", code)));
  const rows: Keyboard = [
    [btn("✏️ Texto", cb("f", "a")), btn("🛏 Paciente", cb("k")), ...(item.kind === "encargo" ? [btn("🕐 Plazo", cb("f", "d"))] : [])],
    kinds.slice(0, 3),
    kinds.slice(3),
  ];
  if (item.kind === "impresion") {
    // Con la certeza en contradicción no se marca ninguna: hay que elegirla.
    const open = hasContradiction(item, "certeza");
    rows.push(Object.entries(CERTAINTY_CODE).map(([code, c]) => btn(mark(!open && (item.certainty ?? "sospecha") === c, CERTAINTY_LABEL[c].replace(" por el Dr", "")), cb("u", code))));
  }
  const open = openContradictions(item);
  const texto = open.find((c) => c.field === "texto");
  if (texto) rows.push([...(texto.said ? [btn("📄 Usar la frase de la nota", cb("r", "tn"))] : []), btn("Mantener el texto propuesto", cb("r", "tk"))]);
  if (open.some((c) => c.field === "plazo")) rows.push([btn("Mantener el plazo propuesto", cb("r", "pk"))]);
  if (open.some((c) => c.field === "vigencia")) rows.push([btn("Sigue vigente", cb("r", "vk"))]);
  if (item.kind === "encargo") {
    rows.push((["pendiente", "en_espera", "hecha"] as TaskStatus[]).map((s) => btn(mark(item.status === s, STATUS_LABEL[s]), cb("s", CODE_OF[s]))));
  }
  if (item.doubt) rows.push([btn("✓ Ya está claro", cb("q"))]);
  rows.push([btn("🚫 No guardar", cb("o")), btn("⬅ Listo", cb("b"))]);
  return rows;
}

export function headerText(batch: Batch, items: DraftItem[]): string {
  const pending = items.filter((i) => i.decision === "pending");
  const review = pending.filter(needsReview).length;
  const confirmed = items.filter((i) => i.decision === "confirmed").length;
  const discarded = items.filter((i) => i.decision === "discarded").length;
  const lines = [
    `📋 Borrador: ${items.length} tarea(s) propuesta(s)`,
    confirmed || discarded ? `✅ ${confirmed} confirmada(s) · 🗑 ${discarded} descartada(s) · ${pending.length} por decidir` : "",
    review ? `⚠️ ${review} requieren revisión individual (no entran en "Confirmar todo").` : "",
    ...batch.alerts.map((a) => `⚠️ ${a}`),
    ...batch.no_action.map((x) => `➖ Sin tareas: «${x.text}» (${x.reason})`),
    pending.length ? "" : "Borrador cerrado.",
  ];
  return lines.filter(Boolean).join("\n");
}

export function headerKeyboard(batch: Batch, items: DraftItem[]): Keyboard | undefined {
  const bulk = items.filter((i) => i.decision === "pending" && !needsReview(i)).length;
  return bulk ? [[btn(`✓ Confirmar todo sin alertas (${bulk})`, `b:a:${batch.id}`)]] : undefined;
}

/** Orden de presentación: por paciente (sin paciente al final) y luego como los propuso la IA. */
export function sortItems<T extends { patient: string | null; n: number; episode_id?: number | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    // Mismo texto («5») pero distinto paciente vinculado: grupos separados.
    if (a.patient === b.patient) return (a.episode_id ?? Infinity) - (b.episode_id ?? Infinity) || a.n - b.n;
    if (a.patient === null) return 1;
    if (b.patient === null) return -1;
    return a.patient.localeCompare(b.patient, "es", { numeric: true }) || a.n - b.n;
  });
}

// ───────────── Tareas (tablero y ficha: board.ts) ─────────────

/** Fecha y hora siempre explícitas: "07/12 07:00 (mañana)". Para confirmar a qué hora se avisa. */
export function formatWhen(at: Date, now: Date, timeZone: string): string {
  const d = localDate(at, timeZone);
  const date = `${String(d.d).padStart(2, "0")}/${String(d.m).padStart(2, "0")}`;
  const hhmm = new Intl.DateTimeFormat("es-HN", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  const rel = dayLabel(at, now, timeZone);
  const word = rel === "" ? "hoy" : rel === "mañana" || rel === "ayer" ? rel : "";
  return `${date} ${hhmm}${word ? ` (${word})` : ""}`;
}

// ───────────── Borrador en un solo mensaje ─────────────
//
// El borrador NO marca tareas como hechas: solo decide cuáles se agregan a /pendientes.
// Por eso evita ✓/✗ (se leen como "hecho"): las que se agregan van sin marca,
// las que no, con 🚫, y las dudosas con ⚠️.

const MARK_ICON: Record<DraftItem["mark"], string> = { in: "", out: "🚫", review: "⚠️" };

/** Las alertas traen "Tarea 3 (A): ..." con el número interno de la IA; bajo su tarea sobra. */
const stripTaskPrefix = (a: string) => a.replace(/^(?:Tarea|Pieza) \d+(?: \([^)]*\))?: /, "");

/** Texto de una propuesta: los encargos como antes; las piezas con su ícono y certeza. */
export function pieceLabel(item: Pick<DraftItem, "kind" | "certainty" | "subject" | "action">): string {
  const kind = item.kind;
  if (kind === "encargo") return item.action;
  return `${KIND_ICON[kind]} ${pieceText({ kind, certainty: item.certainty, subject: item.subject, text: item.action })}`;
}

const isPiece = (i: Pick<DraftItem, "kind">) => i.kind !== "encargo";

function draftLine(item: DraftItem, i: number, ctx?: TimeCtx, numberOf?: Map<number, number>): string {
  const due = ctx ? dueLabel(item, ctx.now, ctx.timeZone) : formatDue(item);
  const extra = [
    due && `🕐 ${due}`,
    item.status !== "pendiente" && STATUS_LABEL[item.status].toLowerCase(),
    item.depends_on_n !== null && "⛓",
  ].filter(Boolean);
  const icon = item.decision === "pending" ? MARK_ICON[item.mark] : "";
  const tail = item.decision === "pending" && item.mark === "out" ? (isPiece(item) ? " (no se guarda)" : " (no se agrega)") : "";
  const relText = item.related.length && numberOf ? relatedLabel(item, numberOf) : "";
  const rel = relText ? ` ${relText}` : "";
  return ` ${icon ? `${icon} ` : ""}${i}. ${pieceLabel(item)}${rel}${extra.length ? ` — ${extra.join(" · ")}` : ""}${tail}`;
}

/** «↔ 4»: números visibles de las piezas relacionadas. */
function relatedLabel(item: DraftItem, numberOf: Map<number, number>): string {
  const shown = item.related.map((n) => numberOf.get(n)).filter((x): x is number => x !== undefined).sort((a, b) => a - b);
  return shown.length ? `↔ ${shown.join(", ")}` : "";
}

/**
 * Encabezado de un paciente en el borrador: lo escrito y a quién se vinculará.
 * «5 → ABC · cama 5» si hay un único paciente posible a la hora de la nota; si no, queda sin vincular.
 */
function groupHeader(item: DraftItem): string {
  if (item.patient_label) return `${item.patient ?? "(elegido)"} → ${item.patient_label}`;
  if (!item.patient) return isPiece(item) ? "❓ Sin paciente (elegilo antes de guardar)" : "Sin paciente";
  return isPiece(item)
    ? `${item.patient} → ❓ sin ingreso (elegilo antes de guardar)`
    : `${item.patient} → 🔗 sin vincular (después: /vincular)`;
}

/** Elementos en el orden en que se muestran, con su número visible (1..n). */
export function numbered(items: DraftItem[]): { item: DraftItem; i: number }[] {
  return sortItems(items).map((item, idx) => ({ item, i: idx + 1 }));
}

function groupedLines(list: { item: DraftItem; i: number }[], withDetails: boolean, ctx?: TimeCtx): string[] {
  const lines: string[] = [];
  let group: string | undefined;
  const numberOf = new Map(list.map(({ item, i }) => [item.n, i]));
  for (const { item, i } of list) {
    const key = `${item.patient}|${item.episode_id}`;
    if (key !== group) lines.push(groupHeader(item)), (group = key);
    lines.push(draftLine(item, i, ctx, numberOf));
    if (withDetails && item.decision === "pending" && item.quote) lines.push(`      «${item.quote}»`);
    if (withDetails && item.decision === "pending") {
      if (item.doubt) lines.push(`      ❓ ${item.doubt}`);
      for (const a of item.alerts) lines.push(`      ${alertLine(stripTaskPrefix(a))}`);
    }
  }
  return lines;
}

export type DraftMode = "main" | "edit";

export function draftView(
  batch: Batch,
  items: DraftItem[],
  mode: DraftMode = "main",
  footer: { inbox?: number; returned?: number } & Partial<TimeCtx> = {},
): { text: string; keyboard: Keyboard } {
  const ctx = footer.now && footer.timeZone ? { now: footer.now, timeZone: footer.timeZone } : undefined;
  const list = numbered(items);
  const pending = list.filter(({ item }) => item.decision === "pending");
  const noActionLines = batch.no_action.map((x) => `➖ Sin tareas: «${x.text}» (${x.reason})`);

  // Borrador cerrado: el mismo mensaje queda como resumen.
  const anyPiece = items.some(isPiece);
  if (!pending.length) {
    const added = list.filter(({ item }) => item.decision === "confirmed");
    const skipped = list.length - added.length;
    const renumber = (xs: typeof list) => xs.map(({ item }, idx) => ({ item, i: idx + 1 }));
    const lines: string[] = [];
    if (!anyPiece) {
      lines.push(
        ...(added.length
          ? [`➕ Agregué ${added.length} tarea(s) a tus pendientes:`, "", ...groupedLines(renumber(added), false, ctx)]
          : ["No se agregó ninguna tarea."]),
      );
    } else if (!added.length) {
      lines.push("No se guardó nada de este borrador.");
    } else {
      const pieces = added.filter(({ item }) => isPiece(item));
      const tasks = added.filter(({ item }) => !isPiece(item));
      lines.push(`➕ Guardé ${pieces.length} pieza(s) en el registro y ${tasks.length} tarea(s) en tus pendientes:`, "");
      lines.push(...groupedLines(renumber(added), false, ctx));
    }
    if (skipped) lines.push("", anyPiece ? `🚫 ${skipped} no guardada(s).` : `🚫 ${skipped} no agregada(s).`);
    const keyboard: Keyboard = added.length ? [[btn("📋 Ver pendientes", "l:p")]] : [];
    if (noActionLines.length) {
      lines.push("", ...noActionLines);
      const returned = footer.returned ?? 0;
      const remaining = new Set(batch.no_action.map((note) => note.noteId)).size - returned;
      if (returned) lines.push("", `↩ ${returned} nota(s) devueltas a /bandeja`);
      if (remaining) keyboard.push([btn(`↩ Devolver a /bandeja (${remaining})`, `d:r:${batch.id}`)]);
    }
    if (footer.inbox) lines.push("", `📥 Tenés ${footer.inbox} nota(s) nueva(s) en /bandeja.`);
    return { text: lines.join("\n"), keyboard };
  }

  const nPieces = items.filter(isPiece).length;
  const lines = [
    anyPiece
      ? `📋 Entendí ${list.length} pieza(s) de tus notas: ${nPieces} para el registro del paciente y ${list.length - nPieces} encargo(s) para vos.`
      : `📋 Entendí ${list.length} tarea(s) de tus notas.`,
    anyPiece
      ? "Las piezas se guardan tal como se dijeron (una sospecha sigue siendo sospecha). ¿Las guardo?"
      : "¿Las agrego a tus pendientes?",
    "",
    ...groupedLines(list, true, ctx),
  ];
  const general = [
    ...batch.alerts.map((a) => `⚠️ ${a}`),
    ...noActionLines,
  ];
  if (general.length) lines.push("", ...general);

  const toAdd = pending.filter(({ item }) => item.mark === "in").length;
  const review = pending.filter(({ item }) => item.mark === "review").length;
  lines.push(
    "",
    mode === "edit"
      ? `✏️ Tocá el número de la ${anyPiece ? "pieza" : "tarea"} que querés corregir.`
      : [
          anyPiece
            ? "Si alguna sobra o está mal, tocá su número y no se guarda (tocalo otra vez para volver a ponerla). Para cambiar texto, tipo o paciente: ✏️ Corregir."
            : "Si alguna sobra o está mal, tocá su número y no se agrega (tocalo otra vez para volver a ponerla).",
          review
            ? `Las ⚠️ necesitan revisión: tocalas para ver qué falta. Sin paciente identificado o con una duda abierta no se ${anyPiece ? "guardan" : "agregan"}.`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
  );

  const numberButtons = pending.map(({ item, i }) =>
    mode === "edit"
      ? btn(`✏️ ${i}`, `i:e:${item.id}`)
      : btn(MARK_ICON[item.mark] ? `${i} ${MARK_ICON[item.mark]}` : `${i}`, `d:t:${item.id}`),
  );
  const keyboard: Keyboard = [];
  for (let k = 0; k < numberButtons.length; k += 5) keyboard.push(numberButtons.slice(k, k + 5));
  const saveLabel = anyPiece
    ? toAdd
      ? `➕ Guardar ${toAdd}`
      : review
        ? "➕ Guardar 0 (revisá las ⚠️)"
        : "🗑 No guardar ninguna"
    : toAdd
      ? `➕ Agregar ${toAdd} a pendientes`
      : review
        ? "➕ Agregar 0 (revisá las ⚠️)"
        : "🗑 No agregar ninguna";
  keyboard.push(
    mode === "edit"
      ? [btn("⬅ Volver", `d:m:${batch.id}`)]
      : [btn("✏️ Corregir", `d:e:${batch.id}`), btn(saveLabel, `d:s:${batch.id}`)],
  );
  return { text: lines.join("\n"), keyboard };
}

/** Siguiente marca al tocar el número: revisar → agregar ↔ no agregar. */
export function nextMark(mark: DraftItem["mark"]): DraftItem["mark"] {
  return mark === "in" ? "out" : "in";
}
