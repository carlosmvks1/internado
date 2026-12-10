/** Cómo se ven tareas, borradores y listas en Telegram (texto plano + botones). */
import type { Batch, DraftItem, Task, TaskFields, TaskStatus } from "./db";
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

function title(f: Pick<TaskFields, "patient" | "action">): string {
  return f.patient ? `${f.patient} · ${f.action}` : f.action;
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

/** Una propuesta con duda o alertas no entra en "Confirmar todo". */
export function needsReview(item: Pick<DraftItem, "doubt" | "alerts">): boolean {
  return Boolean(item.doubt) || item.alerts.length > 0;
}

export function itemText(item: DraftItem): string {
  const prefix =
    item.decision === "confirmed" ? "✅ Confirmada\n" : item.decision === "discarded" ? "🗑 Descartada\n" : "";
  const mark = item.decision === "pending" && needsReview(item) ? "⚠️ " : "";
  return [
    `${prefix}${mark}${title(item)}`,
    detailLine(item),
    notesLine(item.notes),
    item.decision === "pending" && item.doubt ? `❓ ${item.doubt}` : "",
    ...(item.decision === "pending" ? item.alerts.map((a) => `⚠️ ${a}`) : []),
  ]
    .filter(Boolean)
    .join("\n");
}

export function itemKeyboard(item: DraftItem): Keyboard | undefined {
  if (item.decision !== "pending") return undefined;
  return [[btn("✓ Confirmar", `i:c:${item.id}`), btn("✏️ Editar", `i:e:${item.id}`), btn("✗ Descartar", `i:x:${item.id}`)]];
}

/** Menú de edición de las propuestas del borrador (las tareas usan el de board.ts). */
export function editKeyboard(kind: "i" | "t", id: number, f: TaskFields): Keyboard {
  const mark = (on: boolean, text: string) => (on ? `• ${text}` : text);
  const cb = (op: string, arg = "") => (arg ? `${kind}:${op}:${id}:${arg}` : `${kind}:${op}:${id}`);
  return [
    [btn("✏️ Acción", cb("f", "a")), btn("👤 Paciente", cb("f", "p")), btn("🕐 Plazo", cb("f", "d"))],
    (["pendiente", "en_espera", "hecha"] as TaskStatus[]).map((s) => btn(mark(f.status === s, STATUS_LABEL[s]), cb("s", CODE_OF[s]))),
    [btn("⬅ Listo", cb("b"))],
  ];
}

export function editText(f: TaskFields & { notes: string[] }, ctx?: TimeCtx): string {
  return `✏️ Editando\n${title(f)}\n${detailLine(f, ctx)}\n${notesLine(f.notes)}\n\nTocá un campo para cambiarlo.`;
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
const stripTaskPrefix = (a: string) => a.replace(/^Tarea \d+(?: \([^)]*\))?: /, "");

function draftLine(item: DraftItem, i: number, ctx?: TimeCtx): string {
  const due = ctx ? dueLabel(item, ctx.now, ctx.timeZone) : formatDue(item);
  const extra = [
    due && `🕐 ${due}`,
    item.status !== "pendiente" && STATUS_LABEL[item.status].toLowerCase(),
    item.depends_on_n !== null && "⛓",
  ].filter(Boolean);
  const icon = item.decision === "pending" ? MARK_ICON[item.mark] : "";
  const tail = item.decision === "pending" && item.mark === "out" ? " (no se agrega)" : "";
  return ` ${icon ? `${icon} ` : ""}${i}. ${item.action}${extra.length ? ` — ${extra.join(" · ")}` : ""}${tail}`;
}

/**
 * Encabezado de un paciente en el borrador: lo escrito y a quién se vinculará.
 * «5 → ABC · cama 5» si hay un único paciente posible a la hora de la nota; si no, queda sin vincular.
 */
function groupHeader(item: DraftItem): string {
  if (!item.patient) return "Sin paciente";
  return item.patient_label ? `${item.patient} → ${item.patient_label}` : `${item.patient} → 🔗 sin vincular (después: /vincular)`;
}

/** Elementos en el orden en que se muestran, con su número visible (1..n). */
export function numbered(items: DraftItem[]): { item: DraftItem; i: number }[] {
  return sortItems(items).map((item, idx) => ({ item, i: idx + 1 }));
}

function groupedLines(list: { item: DraftItem; i: number }[], withDetails: boolean, ctx?: TimeCtx): string[] {
  const lines: string[] = [];
  let group: string | undefined;
  for (const { item, i } of list) {
    const key = `${item.patient}|${item.episode_id}`;
    if (key !== group) lines.push(groupHeader(item)), (group = key);
    lines.push(draftLine(item, i, ctx));
    if (withDetails && item.decision === "pending") {
      if (item.doubt) lines.push(`      ❓ ${item.doubt}`);
      for (const a of item.alerts) lines.push(`      ⚠️ ${stripTaskPrefix(a)}`);
    }
  }
  return lines;
}

export type DraftMode = "main" | "edit";

export function draftView(
  batch: Batch,
  items: DraftItem[],
  mode: DraftMode = "main",
  footer: { inbox?: number } & Partial<TimeCtx> = {},
): { text: string; keyboard: Keyboard } {
  const ctx = footer.now && footer.timeZone ? { now: footer.now, timeZone: footer.timeZone } : undefined;
  const list = numbered(items);
  const pending = list.filter(({ item }) => item.decision === "pending");

  // Borrador cerrado: el mismo mensaje queda como resumen.
  if (!pending.length) {
    const added = list.filter(({ item }) => item.decision === "confirmed");
    const skipped = list.length - added.length;
    const lines = added.length
      ? [
          `➕ Agregué ${added.length} tarea(s) a tus pendientes:`,
          "",
          ...groupedLines(added.map(({ item }, idx) => ({ item, i: idx + 1 })), false, ctx),
        ]
      : ["No se agregó ninguna tarea."];
    if (skipped) lines.push("", `🚫 ${skipped} no agregada(s).`);
    if (footer.inbox) lines.push("", `📥 Tenés ${footer.inbox} nota(s) nueva(s) en /bandeja.`);
    return { text: lines.join("\n"), keyboard: added.length ? [[btn("📋 Ver pendientes", "l:p")]] : [] };
  }

  const lines = [
    `📋 Entendí ${list.length} tarea(s) de tus notas.`,
    "¿Las agrego a tus pendientes?",
    "",
    ...groupedLines(list, true, ctx),
  ];
  const general = [
    ...batch.alerts.map((a) => `⚠️ ${a}`),
    ...batch.no_action.map((x) => `➖ Sin tareas: «${x.text}» (${x.reason})`),
  ];
  if (general.length) lines.push("", ...general);

  const toAdd = pending.filter(({ item }) => item.mark === "in").length;
  const review = pending.filter(({ item }) => item.mark === "review").length;
  lines.push(
    "",
    mode === "edit"
      ? "✏️ Tocá el número de la tarea que querés corregir."
      : [
          "Si alguna sobra o está mal, tocá su número y no se agrega (tocalo otra vez para volver a ponerla).",
          review ? "Las ⚠️ tienen dudas: revisalas y tocalas para agregarlas." : "",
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
  const saveLabel = toAdd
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
