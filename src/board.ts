/**
 * UX 2.0 · Tablero y ficha (docs/ux-2.0.md §4.2–4.4). Funciones puras: texto + botones.
 *
 * Navegación sin estado guardado: cada botón lleva la vista y la página a las que volver
 * ("referencia", p. ej. "t2" = Todas, página 2), dentro del límite de 64 bytes de Telegram.
 * Botones de tarea: t:<op>:<id>:<arg>:<ref>. Botones de tablero: v:<vista>:<página>.
 */
import type { Priority, Task, TaskStatus } from "./db";
import { formatTime } from "./messages";
import type { InlineButton, Keyboard } from "./telegram";
import { dayLabel } from "./time";
import { dueLabel, formatWhen, isOverdue, type TimeCtx } from "./views";

export const PAGE_SIZE = 6;
/** Caracteres de la acción en el botón (el texto completo va en el cuerpo). */
export const SHORT_NAME = 16;

/** t = Todas (pendientes + en espera), w = En espera, d = Completadas. */
export type BoardView = "t" | "w" | "d";
export interface BoardRef {
  view: BoardView;
  page: number;
}
export const DEFAULT_REF: BoardRef = { view: "t", page: 1 };
export const refCode = (r: BoardRef) => `${r.view}${r.page}`;
export function parseRef(s: string | undefined): BoardRef | null {
  const m = /^([twd])(\d{1,3})$/.exec(s ?? "");
  return m ? { view: m[1] as BoardView, page: Math.max(1, Number(m[2])) } : null;
}
/** Qué estados muestra cada vista. */
export const VIEW_STATUSES: Record<BoardView, TaskStatus[]> = {
  t: ["pendiente", "en_espera"],
  w: ["en_espera"],
  d: ["hecha"],
};

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });
/** Botón de una tarea: t:<op>:<id>:<arg>:<ref>. */
export const taskCb = (op: string, id: number, ref: BoardRef, arg = "") => `t:${op}:${id}:${arg}:${refCode(ref)}`;
const boardCb = (view: BoardView, page: number) => `v:${view}:${page}`;

function title(t: Pick<Task, "patient" | "action">): string {
  return t.patient ? `${t.patient} · ${t.action}` : t.action;
}

/** Nombre corto para el botón: las primeras letras de la acción. */
export function shortName(action: string, n = SHORT_NAME): string {
  const chars = [...action.trim()];
  return chars.length > n ? `${chars.slice(0, n - 1).join("").trimEnd()}…` : chars.join("");
}

/** Solo las prioridades altas se muestran, en palabras. P2–P4 no se ven nunca. */
export function priorityLabel(p: Priority): string {
  return p === "P0" ? "🚨 Comunicar ya al equipo" : p === "P1" ? "❗ Urgente" : "";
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
  if (t.priority === "P0") return 1;
  if (t.priority === "P1") return 2;
  if (t.due_at) return 3;
  return t.priority === "P4" ? 5 : 4;
}

/**
 * Vencidas (la más antigua primero) → 🚨 → ❗ → con plazo (la más próxima) → resto → baja → en espera.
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
    priorityLabel(t.priority),
    t.status === "en_espera" ? `⏸ En espera · ${followupAt ? `🔔 ${formatWhen(followupAt, ctx.now, ctx.timeZone)}` : "sin seguimiento"}` : "",
    t.status === "hecha" && t.completed_at ? `✅ ${when(t.completed_at, ctx)}` : "",
    t.depends_on && t.status !== "hecha" ? "⛓ después de otra tarea" : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

export function boardView(d: BoardData, ctx: TimeCtx): { text: string; keyboard: Keyboard; ref: BoardRef } {
  const { view } = d.ref;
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
      { t: "No hay tareas pendientes.", w: "No hay tareas en espera.", d: "Todavía no hay tareas completadas." }[view],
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
    t.patient ? `🛏 ${t.patient}` : "",
    t.action,
    "",
    `Estado: ${status}`,
    dueText,
    priorityLabel(t.priority),
    t.status === "en_espera"
      ? d.followupAt
        ? `🔔 Seguimiento: ${formatWhen(d.followupAt, ctx.now, ctx.timeZone)}`
        : "🔔 Sin seguimiento"
      : "",
    d.dependsOn ? `⛓ Después de: ${title(d.dependsOn)}${d.dependsOn.status === "hecha" ? " (hecha)" : ""}` : "",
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
  if (t.notes.length) rows.push([btn("📝 Nota original", taskCb("g", t.id, ref))]);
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

/** Prioridad en palabras. Normal = P2 o P3 (P2 se asigna sola a las tareas con hora). */
export const PRIORITY_CHOICES: { label: string; arg: string; is: (p: Priority) => boolean }[] = [
  { label: "🚨 Comunicar ya", arg: "P0", is: (p) => p === "P0" },
  { label: "❗ Urgente", arg: "P1", is: (p) => p === "P1" },
  { label: "Normal", arg: "N", is: (p) => p === "P2" || p === "P3" },
  { label: "Baja", arg: "P4", is: (p) => p === "P4" },
];

export function priorityName(p: Priority): string {
  return PRIORITY_CHOICES.find((c) => c.is(p))!.label;
}

export function taskEditView(t: Task, ref: BoardRef): { text: string; keyboard: Keyboard } {
  const choices = PRIORITY_CHOICES.map((c) =>
    btn(c.is(t.priority) ? `• ${c.label}` : c.label, taskCb("p", t.id, ref, c.arg)),
  );
  return {
    text: [
      `✏️ Editar · ${title(t)}`,
      "",
      `Prioridad: ${priorityName(t.priority)}`,
      "🚨 Comunicar ya = avisar de inmediato al equipo.",
      "",
      "Tocá lo que querés cambiar.",
    ].join("\n"),
    keyboard: [
      [btn("✏️ Acción", taskCb("f", t.id, ref, "a")), btn("🛏 Cama", taskCb("f", t.id, ref, "p"))],
      choices.slice(0, 2),
      choices.slice(2),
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
