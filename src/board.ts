/**
 * UX 2.0 · Tablero y ficha (docs/ux-2.0.md §4.2–4.4). Funciones puras: texto + botones.
 *
 * Navegación sin estado guardado: cada botón lleva la vista y la página a las que volver
 * ("referencia", p. ej. "t2" = Todas, página 2), dentro del límite de 64 bytes de Telegram.
 * Botones de tarea: t:<op>:<id>:<arg>:<ref>. Botones de tablero: v:<vista>:<página>.
 */
import type { Task, TaskStatus } from "./db";
import { formatTime } from "./messages";
import type { InlineButton, Keyboard } from "./telegram";
import { taskTitle, taskWho } from "./patients";
import { dayLabel } from "./time";
import { dueLabel, formatWhen, isOverdue, type TimeCtx } from "./views";

export const PAGE_SIZE = 6;
/** Caracteres de la acción en el botón (el texto completo va en el cuerpo). */
export const SHORT_NAME = 16;

/** t = Todas (pendientes + en espera), w = En espera, d = Completadas, r = /ronda anterior (v0.6: la ficha vuelve ahí). */
export type BoardView = "t" | "w" | "d" | "r";
/**
 * F1 (src/f1.ts): a = /ronda (jornada primero), c = /pacientes (censo), V/H/S/E/U = vistas globales
 * (vencidas, con hora, sin hora, en espera, sin vincular; page = página), P = pendientes de un ingreso
 * (page = id del ingreso). Una tarea abierta desde cualquiera de ellas vuelve ahí al tocar ⬅ Volver.
 */
export type F1View = "a" | "c" | "V" | "H" | "S" | "E" | "U" | "P";
export type RefView = BoardView | F1View;
export interface BoardRef {
  view: RefView;
  page: number;
}
export const F1_VIEWS: readonly F1View[] = ["a", "c", "V", "H", "S", "E", "U", "P"];
export const isF1View = (v: RefView): v is F1View => (F1_VIEWS as readonly string[]).includes(v);
export const DEFAULT_REF: BoardRef = { view: "t", page: 1 };
export const refCode = (r: BoardRef) => `${r.view}${r.page}`;
export function parseRef(s: string | undefined): BoardRef | null {
  const m = /^([twdracVHSEUP])(\d{1,9})$/.exec(s ?? "");
  return m ? { view: m[1] as RefView, page: Math.max(1, Number(m[2])) } : null;
}
/** Qué estados muestra cada vista. */
export const VIEW_STATUSES: Record<BoardView, TaskStatus[]> = {
  t: ["pendiente", "en_espera"],
  w: ["en_espera"],
  d: ["hecha"],
  r: ["pendiente", "en_espera"],
};

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });
/** Botón de una tarea: t:<op>:<id>:<arg>:<ref>. */
export const taskCb = (op: string, id: number, ref: BoardRef, arg = "") => `t:${op}:${id}:${arg}:${refCode(ref)}`;
const boardCb = (view: RefView, page: number) => `v:${view}:${page}`;

/** Quién (F0): la etiqueta del ingreso vinculado o «⚠️ Sin vincular «5»»; nunca lo escrito suelto. */
const who = taskWho;
const title = taskTitle;

/** Nombre corto para el botón: las primeras letras de la acción. */
export function shortName(action: string, n = SHORT_NAME): string {
  const chars = [...action.trim()];
  return chars.length > n ? `${chars.slice(0, n - 1).join("").trimEnd()}…` : chars.join("");
}

/** "en 25 min" / "en 1 h 40 min", solo si faltan menos de 3 h. */
function untilLabel(dueAt: string, now: Date): string {
  const min = Math.round((Date.parse(dueAt) - now.getTime()) / 60000);
  if (min <= 0 || min >= 180) return "";
  return min < 60 ? `en ${min} min` : `en ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
}

/** Plazo explícito: "🔴 Vencida · era antes de las 11:00" o "⏰ antes de las 11:00 (en 25 min)". */
export function dueLine(task: Task, ctx: TimeCtx): string {
  const label = dueLabel(task, ctx.now, ctx.timeZone);
  if (!label || task.status === "hecha") return "";
  if (isOverdue(task, ctx.now)) return `🔴 Vencida · era ${label}`;
  const until = task.due_at ? untilLabel(task.due_at, ctx.now) : "";
  return `⏰ ${label}${until ? ` (${until})` : ""}`;
}

/** "14:30" o "14:30 · ayer". */
function when(iso: string, ctx: TimeCtx): string {
  const day = dayLabel(new Date(iso), ctx.now, ctx.timeZone);
  return `${formatTime(iso, ctx.timeZone)}${day ? ` · ${day}` : ""}`;
}

// ───────────── Orden por atención ─────────────

function rank(t: Task, now: Date): number {
  if (t.status === "en_espera") return 6;
  if (isOverdue(t, now)) return 0;
  if (t.due_at) return 3;
  return 4;
}

/**
 * Vencidas (la más antigua primero) → con plazo (la más próxima) → resto → en espera.
 * Sin prioridades (docs/v0.5-expediente.md §8): el orden sale solo de los plazos anotados.
 * Estable: dentro de cada grupo se respeta el orden de la base (creación).
 */
export function sortByAttention(tasks: Task[], now: Date): Task[] {
  const due = (t: Task) => (t.due_at ? Date.parse(t.due_at) : Infinity);
  return tasks
    .map((t, i) => ({ t, i, r: rank(t, now) }))
    .sort((a, b) => a.r - b.r || (a.r <= 3 ? due(a.t) - due(b.t) : 0) || a.i - b.i)
    .map((x) => x.t);
}

// ───────────── Tablero ─────────────

export interface Banner {
  text: string;
  rows?: Keyboard;
}

export interface BoardData {
  ref: BoardRef;
  /** Todas las tareas de la vista, ya ordenadas. */
  tasks: Task[];
  /** Seguimiento activo de las tareas en espera. */
  followups: Map<number, Date>;
  counts: { pending: number; waiting: number; done: number };
  banner?: Banner;
}

function boardDetail(t: Task, followupAt: Date | undefined, ctx: TimeCtx): string {
  const parts = [
    dueLine(t, ctx),
    t.status === "en_espera" ? `⏸ En espera · ${followupAt ? `🔔 ${formatWhen(followupAt, ctx.now, ctx.timeZone)}` : "sin seguimiento"}` : "",
    t.status === "hecha" && t.completed_at ? `✅ ${when(t.completed_at, ctx)}` : "",
    t.depends_on && t.status !== "hecha" ? "⛓ después de otra tarea" : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

export function boardView(d: BoardData, ctx: TimeCtx): { text: string; keyboard: Keyboard; ref: BoardRef } {
  const view = d.ref.view as BoardView;
  const pages = Math.max(1, Math.ceil(d.tasks.length / PAGE_SIZE));
  const page = Math.min(d.ref.page, pages);
  const ref = { view, page };
  const first = (page - 1) * PAGE_SIZE;
  const shown = d.tasks.slice(first, first + PAGE_SIZE);
  const all = d.counts.pending + d.counts.waiting;

  const heading = {
    t: `📋 Todas las tareas · ${d.tasks.length}`,
    w: `⏸ En espera · ${d.tasks.length}`,
    d: `✅ Completadas · últimas ${d.tasks.length}`,
    r: `📋 Todas las tareas · ${d.tasks.length}`,
  }[view];
  const lines: string[] = [];
  if (d.banner) lines.push(d.banner.text, "");
  lines.push(pages > 1 ? `${heading} (página ${page} de ${pages})` : heading);
  if (view === "t") {
    const late = d.tasks.filter((t) => isOverdue(t, ctx.now)).length;
    const summary = [
      late ? `🔴 ${late} vencida${late === 1 ? "" : "s"}` : "",
      d.counts.waiting ? `⏸ ${d.counts.waiting} en espera` : "",
    ].filter(Boolean);
    if (summary.length) lines.push(summary.join(" · "));
  }
  lines.push("");

  if (!shown.length) {
    lines.push(
      { t: "No hay tareas pendientes.", w: "No hay tareas en espera.", d: "Todavía no hay tareas completadas.", r: "No hay tareas pendientes." }[view],
    );
  } else {
    shown.forEach((t, k) => {
      lines.push(`${first + k + 1}. ${title(t)}`);
      const detail = boardDetail(t, d.followups.get(t.id), ctx);
      if (detail) lines.push(`   ${detail}`);
    });
    lines.push("", "Tocá un número para ver la tarea.");
  }

  const keyboard: Keyboard = [...(d.banner?.rows ?? [])];
  const buttons = shown.map((t, k) => btn(`${first + k + 1} · ${shortName(t.action)}`, taskCb("v", t.id, ref)));
  for (let k = 0; k < buttons.length; k += 2) keyboard.push(buttons.slice(k, k + 2));
  if (pages > 1) {
    keyboard.push([
      ...(page > 1 ? [btn("◀", boardCb(view, page - 1))] : []),
      btn(`${page} / ${pages}`, "v:x"),
      ...(page < pages ? [btn("▶", boardCb(view, page + 1))] : []),
    ]);
  }
  const other =
    view === "t"
      ? d.counts.done
        ? [btn(`✅ Completadas (${d.counts.done})`, boardCb("d", 1))]
        : []
      : [btn(`📋 Ver todas (${all})`, boardCb("t", 1))];
  keyboard.push([...other, btn("🔄 Actualizar", boardCb(view, page))]);
  return { text: lines.join("\n"), keyboard, ref };
}

// ───────────── Ficha ─────────────

export interface FichaData {
  task: Task;
  ref: BoardRef;
  dependsOn?: Task | null;
  followupAt?: Date | null;
  /** Desde cuándo está en espera. */
  waitingSince?: string | null;
  banner?: string;
}

export const FOLLOWUP_OPTIONS: [string, string][] = [
  ["🔔 1 h", "60"],
  ["🔔 2 h", "120"],
  ["🔔 4 h", "240"],
  ["🔔 Próximas 7:00", "m"],
];

export function fichaText(d: FichaData, ctx: TimeCtx): string {
  const t = d.task;
  const status =
    t.status === "hecha"
      ? `✅ Hecha${t.completed_at ? ` a las ${when(t.completed_at, ctx)}` : ""}`
      : t.status === "en_espera"
        ? `En espera${d.waitingSince ? ` desde ${when(d.waitingSince, ctx)}` : ""}`
        : "Pendiente";
  const due = dueLabel(t, ctx.now, ctx.timeZone);
  const dueText = !due ? "" : isOverdue(t, ctx.now) ? `🔴 Vencida · era ${due}` : `Plazo: ${due}${t.due_at && t.status !== "hecha" && untilLabel(t.due_at, ctx.now) ? ` (${untilLabel(t.due_at, ctx.now)})` : ""}`;
  const lines = [
    d.banner ? `${d.banner}\n` : "",
    who(t) ? `🛏 ${who(t)}` : "",
    t.action,
    "",
    `Estado: ${status}`,
    dueText,
    t.status === "en_espera"
      ? d.followupAt
        ? `🔔 Seguimiento: ${formatWhen(d.followupAt, ctx.now, ctx.timeZone)}`
        : "🔔 Sin seguimiento"
      : "",
    d.dependsOn ? `⛓ Después de: ${title(d.dependsOn)}${d.dependsOn.status === "hecha" ? " (hecha)" : ""}` : "",
    t.patient && !t.patient_label ? "🔗 Sin vincular a un paciente (✏️ Editar → 🛏 Paciente o /vincular)" : "",
  ];
  return lines.filter((l, i) => l !== "" || i === 3).join("\n");
}

/**
 * Acciones secundarias. Aquí irá, más adelante, "Ayudarme con esta tarea" según la categoría
 * (docs/ux-2.0.md §4.3); por ahora no se agrega nada.
 */
function secondaryRows(t: Task, ref: BoardRef): Keyboard {
  const rows: Keyboard = [];
  if (t.status !== "hecha") {
    rows.push([btn("🕐 Cambiar plazo", taskCb("f", t.id, ref, "d")), btn("✏️ Editar tarea", taskCb("e", t.id, ref))]);
  }
  const extra = [
    ...(t.notes.length ? [btn("📝 Nota original", taskCb("g", t.id, ref))] : []),
    // Redactar la solicitud con el contexto registrado del paciente (no cambia el estado del encargo).
    ...(t.episode_id !== null ? [btn("✍️ Redactar solicitud", `w:t:${t.id}`)] : []),
  ];
  if (extra.length) rows.push(extra);
  return rows;
}

export function fichaKeyboard(d: FichaData, mode: "main" | "followup" = "main"): Keyboard {
  const { task: t, ref } = d;
  const back = btn("⬅ Volver", boardCb(ref.view, ref.page));
  if (mode === "followup") {
    const opts = FOLLOWUP_OPTIONS.map(([label, arg]) => btn(label, taskCb("n", t.id, ref, arg)));
    return [
      opts.slice(0, 2),
      opts.slice(2),
      ...(d.followupAt ? [[btn("🔕 Quitar seguimiento", taskCb("n", t.id, ref, "0"))]] : []),
      [btn("⬅ Volver a la tarea", taskCb("b", t.id, ref))],
    ];
  }
  const main: Record<TaskStatus, Keyboard> = {
    pendiente: [[btn("✓ Hecha", taskCb("h", t.id, ref)), btn("⏸ En espera", taskCb("w", t.id, ref))]],
    en_espera: [
      [btn("✓ Hecha", taskCb("h", t.id, ref)), btn("↩ Volver a pendiente", taskCb("r", t.id, ref))],
      [btn("🔔 Seguimiento…", taskCb("o", t.id, ref))],
    ],
    hecha: [[btn("↩ Reabrir", taskCb("r", t.id, ref))]],
  };
  return [...main[t.status], ...secondaryRows(t, ref), [back]];
}

/** Franja tras pasar una tarea a "en espera": ofrecer el seguimiento ahí mismo. */
export function followupBannerRows(taskId: number, ref: BoardRef): Keyboard {
  const opts = FOLLOWUP_OPTIONS.map(([label, arg]) => btn(label, taskCb("n", taskId, ref, arg)));
  return [opts.slice(0, 2), opts.slice(2)];
}

export { title as taskTitle };

// ───────────── Nota original ─────────────

export function originalNoteView(
  t: Task,
  notes: { text: string; sent_at: string }[],
  ref: BoardRef,
  ctx: TimeCtx,
): { text: string; keyboard: Keyboard } {
  const lines = [`📝 Nota original de: ${title(t)}`, ""];
  if (!notes.length) lines.push("Esta tarea no tiene nota de origen.");
  for (const n of notes) lines.push(`${when(n.sent_at, ctx)} — «${n.text}»`);
  return { text: lines.join("\n"), keyboard: [[btn("⬅ Volver a la tarea", taskCb("b", t.id, ref))]] };
}

// ───────────── Editar tarea ─────────────

export function taskEditView(t: Task, ref: BoardRef): { text: string; keyboard: Keyboard } {
  return {
    text: [`✏️ Editar · ${title(t)}`, "", "Tocá lo que querés cambiar."].join("\n"),
    keyboard: [
      [btn("✏️ Acción", taskCb("f", t.id, ref, "a")), btn("🛏 Paciente", `k:t:${t.id}:${refCode(ref)}`)],
      [btn("⬅ Listo", taskCb("b", t.id, ref))],
    ],
  };
}

// ───────────── Deshacer ─────────────

/** Deshacer es seguro solo si nadie cambió la tarea después y no pasó demasiado tiempo. */
export const UNDO_MS = 15 * 60 * 1000;

export function undoRow(taskId: number, eventId: number, ref: BoardRef): Keyboard {
  return [[btn("↩ Deshacer", taskCb("u", taskId, ref, String(eventId)))]];
}
