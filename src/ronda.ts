/**
 * v0.6 · /ronda: el resumen de la jornada al terminar el pase de visita.
 *
 * Tres capas, para que la Mini App pueda reutilizar las dos primeras sin Telegram:
 * - loadRonda: lee de la misma base que /pendientes y /pacientes (tareas, ingresos activos,
 *   seguimientos, borrador). No crea nada ni llama a la IA.
 * - buildRonda: función pura → RondaModel (JSON serializable).
 * - rondaView: texto y botones de Telegram. Los botones abren la ficha de tarea y la ficha del
 *   paciente que ya existen; ⬅ Volver desde la ficha regresa a /ronda actualizada.
 *
 * Reglas (docs/v0.6-ronda.md):
 * - Solo los plazos que se anotaron (due_at). Nunca se calcula ni se inventa un horario.
 * - Ninguna prioridad clínica: el orden sale de los horarios registrados y de la cama.
 * - En espera ≠ hecha: una gestión aceptada o en trámite sigue abierta hasta marcarla ✓ Hecha.
 *   Las propuestas del borrador sin confirmar no son tareas.
 * - Agrupación por ingreso (episode_id), nunca por el número de cama: una cama reutilizada no
 *   hereda tareas de su ocupante anterior. Lo anotado solo con cama o siglas sin vincular queda
 *   aparte, sin atribuirlo a quien ocupa hoy esa cama.
 */
import { sortByAttention, taskCb, type BoardRef } from "./board";
import type { Repo, Task } from "./db";
import { formatTime } from "./messages";
import { patientCb, shortDate, unlinkedLabel, type EpisodeView } from "./patients";
import type { InlineButton, Keyboard } from "./telegram";
import { addDays, localDate, localToUtc } from "./time";
import { dueLabel, formatWhen, isOverdue, type TimeCtx } from "./views";

export const RONDA_REF: BoardRef = { view: "r", page: 1 };
/** Límite práctico de un mensaje de Telegram (4096), con margen. */
const MAX_TEXT = 3800;
/** Botones de tarea por página; con más tareas, ◀ ▶ recorren las páginas (F0: ninguna queda sin botón). */
export const TASK_BUTTONS_PER_PAGE = 30;

// ───────────── Datos ─────────────

export interface RondaInput {
  now: Date;
  timeZone: string;
  /** Ingresos activos, en orden de cama. */
  episodes: EpisodeView[];
  /** Tareas abiertas: pendientes y en espera. */
  tasks: Task[];
  /** Tareas marcadas hechas hoy (día local). */
  doneToday: number;
  /** Seguimiento programado de las tareas en espera. */
  followups: Map<number, Date>;
  /** Desde cuándo está en espera cada tarea. */
  waitingSince: Map<number, string>;
  /** Propuestas del borrador abierto que todavía no se confirmaron (no son tareas). */
  draftUndecided: number;
  /** Notas en la bandeja sin procesar. */
  inbox: number;
}

export interface RondaTask {
  /** Número en la pantalla (para los botones). */
  n: number;
  id: number;
  /** Ingreso vinculado (activo o egresado); null si es general o está sin vincular. */
  episodeId: number | null;
  action: string;
  status: "pendiente" | "en_espera";
  /**
   * Quién, tal como corresponde: «Cama 1 · ABC», «DEF · egresado», «⚠️ Sin vincular «5» · anotada 07/12»
   * (nunca lo escrito suelto, que se confundiría con el ocupante actual de la cama), o null.
   */
  who: string | null;
  /** F0: anotada solo con cama o siglas, sin ingreso. */
  unlinked: boolean;
  /** Lo escrito en la nota («5», «Cama 1»), si no está vinculada; null si lo está. */
  written: string | null;
  /** Cuándo se anotó (ISO). */
  createdAt: string;
  /** Plazo anotado («antes de las 11:00»), o "" si no hay. */
  due: string;
  dueAt: string | null;
  overdue: boolean;
  /** Minutos hasta el plazo (negativo si venció); null sin plazo. */
  minutes: number | null;
  followupAt: string | null;
  waitingSince: string | null;
}

export interface RondaPatient {
  episodeId: number;
  bed: string | null;
  alias: string;
  pending: RondaTask[];
  waiting: RondaTask[];
}

export interface RondaModel {
  generatedAt: string;
  timeZone: string;
  summary: {
    activePatients: number;
    patientsWithTasks: number;
    pending: number;
    waiting: number;
    overdue: number;
    dueToday: number;
    doneToday: number;
    general: number;
    unlinked: number;
    draftUndecided: number;
    inbox: number;
  };
  /** Pendientes con el plazo vencido, la más antigua primero. */
  overdue: RondaTask[];
  /** Pendientes con plazo más tarde hoy, la más próxima primero. */
  upcoming: RondaTask[];
  /** Por cama, solo ingresos activos. */
  patients: RondaPatient[];
  /** Pacientes activos sin nada abierto. */
  quiet: { episodeId: number; bed: string | null; alias: string }[];
  /** Tareas abiertas de ingresos ya egresados. */
  discharged: RondaTask[];
  waiting: RondaTask[];
  /** Tareas generales (📋 sin paciente). */
  general: RondaTask[];
  /** Anotadas con cama o siglas, sin vincular a un ingreso. */
  unlinked: RondaTask[];
}

/** Lee lo necesario de la base. Sin escrituras ni IA. */
export async function loadRonda(
  repo: Repo,
  chatId: number,
  ctx: TimeCtx,
  followupOf: (taskId: number) => Promise<Date | null>,
  /** F1: false omite el seguimiento y el «desde» de las tareas en espera (dos consultas por tarea) en las vistas que no los muestran. */
  waitDetails = true,
): Promise<RondaInput> {
  const tasks = await repo.listTasks(chatId, ["pendiente", "en_espera"], 500);
  const followups = new Map<number, Date>();
  const waitingSince = new Map<number, string>();
  for (const t of tasks) {
    if (t.status !== "en_espera" || !waitDetails) continue;
    const at = await followupOf(t.id);
    if (at) followups.set(t.id, at);
    const since = await repo.waitingSince(t.id);
    if (since) waitingSince.set(t.id, since);
  }
  const today = localDate(ctx.now, ctx.timeZone);
  const start = localToUtc(today, "00:00", ctx.timeZone).toISOString();
  const doneToday = await repo.countDoneSince(chatId, start);
  const draft = await repo.getActiveBatch(chatId);
  return {
    now: ctx.now,
    timeZone: ctx.timeZone,
    episodes: await repo.listEpisodes(chatId, "activo", 500),
    tasks,
    doneToday,
    followups,
    waitingSince,
    draftUndecided: draft && draft.status === "draft" ? await repo.countUndecided(draft.id) : 0,
    inbox: await repo.countInbox(chatId),
  };
}

export function bedLabel(e: { bed: string | null; alias: string }): string {
  return e.bed ? `Cama ${e.bed} · ${e.alias}` : `${e.alias} · sin cama`;
}

/** Arma la ronda. Pura y determinista: mismo input, mismo resultado. */
export function buildRonda(input: RondaInput): RondaModel {
  const { now, timeZone } = input;
  const active = new Map(input.episodes.map((e) => [e.id, e]));
  const endOfDay = localToUtc(addDays(localDate(now, timeZone), 1), "00:00", timeZone).getTime();
  const sorted = sortByAttention(input.tasks, now);

  // Numeración estable de la pantalla: por cama, luego egresados, generales y sin vincular.
  const bucket = (t: Task) =>
    t.episode_id !== null ? (active.has(t.episode_id) ? 0 : 1) : t.patient ? 3 : 2;
  const bedIndex = new Map(input.episodes.map((e, i) => [e.id, i]));
  const ordered = [...sorted].sort(
    (a, b) => bucket(a) - bucket(b) || (bucket(a) === 0 ? bedIndex.get(a.episode_id!)! - bedIndex.get(b.episode_id!)! : 0),
  );

  const toRonda = (t: Task, n: number): RondaTask => {
    const ep = t.episode_id !== null ? active.get(t.episode_id) : undefined;
    const unlinked = t.episode_id === null && !!t.patient;
    const who = ep
      ? bedLabel(ep)
      : t.episode_id !== null
        ? (t.patient_label ?? `ingreso #${t.episode_id}`)
        : unlinked
          ? `${unlinkedLabel(t.patient!)} · anotada ${shortDate(t.created_at, timeZone)}`
          : null;
    return {
      n,
      id: t.id,
      episodeId: t.episode_id,
      action: t.action,
      status: t.status === "en_espera" ? "en_espera" : "pendiente",
      who,
      unlinked,
      written: unlinked ? t.patient : null,
      createdAt: t.created_at,
      due: dueLabel(t, now, timeZone),
      dueAt: t.due_at,
      overdue: isOverdue(t, now),
      minutes: t.due_at ? Math.round((Date.parse(t.due_at) - now.getTime()) / 60000) : null,
      followupAt: input.followups.get(t.id)?.toISOString() ?? null,
      waitingSince: input.waitingSince.get(t.id) ?? null,
    };
  };
  const all = ordered.map((t, i) => ({ t, r: toRonda(t, i + 1) }));
  const byTask = new Map(all.map((x) => [x.t.id, x.r]));
  const open = (pred: (t: Task) => boolean) => all.filter((x) => pred(x.t)).map((x) => x.r);

  const pendingDue = sorted.filter((t) => t.status === "pendiente" && t.due_at);
  const overdue = sorted
    .filter((t) => (t.status === "pendiente" || t.status === "en_espera") && isOverdue(t, now))
    .sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!))
    .map((t) => byTask.get(t.id)!);
  const upcoming = pendingDue
    .filter((t) => !isOverdue(t, now) && Date.parse(t.due_at!) < endOfDay)
    .map((t) => byTask.get(t.id)!);

  const patients: RondaPatient[] = [];
  const quiet: RondaModel["quiet"] = [];
  for (const e of input.episodes) {
    const mine = open((t) => t.episode_id === e.id);
    if (!mine.length) quiet.push({ episodeId: e.id, bed: e.bed, alias: e.alias });
    else
      patients.push({
        episodeId: e.id,
        bed: e.bed,
        alias: e.alias,
        pending: mine.filter((r) => r.status === "pendiente"),
        waiting: mine.filter((r) => r.status === "en_espera"),
      });
  }
  const waiting = all.filter((x) => x.r.status === "en_espera").map((x) => x.r);
  const general = open((t) => t.episode_id === null && !t.patient);
  const unlinked = open((t) => t.episode_id === null && !!t.patient);
  const discharged = open((t) => t.episode_id !== null && !active.has(t.episode_id));

  return {
    generatedAt: now.toISOString(),
    timeZone,
    summary: {
      activePatients: input.episodes.length,
      patientsWithTasks: patients.length,
      pending: all.filter((x) => x.r.status === "pendiente").length,
      waiting: waiting.length,
      overdue: overdue.length,
      dueToday: upcoming.length,
      doneToday: input.doneToday,
      general: general.length,
      unlinked: unlinked.length,
      draftUndecided: input.draftUndecided,
      inbox: input.inbox,
    },
    overdue,
    upcoming,
    patients,
    quiet,
    discharged,
    waiting,
    general,
    unlinked,
  };
}

// ───────────── Telegram ─────────────

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function untilText(min: number): string {
  if (min <= 0) {
    const late = -min;
    return late < 60 ? `hace ${late} min` : `hace ${Math.floor(late / 60)} h${late % 60 ? ` ${late % 60} min` : ""}`;
  }
  return min < 60 ? `en ${min} min` : `en ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
}

/**
 * Texto de una tarea con su acción completa. Una acción anotada en varias líneas («Valorar paso a vía
 * oral / si cumple 48 horas afebril / y lo autoriza el residente») conserva todas sus líneas; las de
 * continuación van con sangría para que se lean como parte de la misma tarea.
 */
function actionLines(head: string, action: string, indent: string): string[] {
  const parts = action.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!parts.length) return [head];
  return [`${head}${parts[0]}`, ...parts.slice(1).map((l) => `${indent}${l}`)];
}

function taskLines(r: RondaTask, withWho: boolean, indent = ""): string[] {
  return actionLines(`${indent}${r.n}. ${withWho && r.who ? `${r.who} · ` : ""}`, r.action, `${indent}   `);
}

/** Agrega un sufijo corto (« · ⏸», « · 🔴 era …») a la tarea: en la misma línea si es de una línea; si no, en una línea propia. */
function withSuffix(lines: string[], suffix: string, indent: string): string[] {
  if (!suffix) return lines;
  if (lines.length === 1) return [`${lines[0]}${suffix}`];
  return [...lines, `${indent}   ${suffix.replace(/^ · /, "")}`];
}

function dueDetail(r: RondaTask): string {
  if (!r.due) return "";
  if (r.minutes === null) return `🕐 ${r.due}`;
  return r.overdue ? `🔴 vencida · era ${r.due} (${untilText(r.minutes)})` : `⏰ ${r.due} (${untilText(r.minutes)})`;
}

function waitingDetail(r: RondaTask, m: RondaModel, now: Date): string {
  const since = r.waitingSince ? `desde ${formatTime(r.waitingSince, m.timeZone)}` : "";
  const follow = r.followupAt ? `🔔 ${formatWhen(new Date(r.followupAt), now, m.timeZone)}` : "sin seguimiento";
  return [since, follow].filter(Boolean).join(" · ");
}

/**
 * Unidad indivisible del mensaje (F0): un encabezado, o una tarea completa con todas las líneas de su
 * acción, sus condiciones y su plazo. El recorte conserva o quita bloques enteros, nunca líneas sueltas.
 */
export interface RondaBlock {
  lines: string[];
  /** Número de la tarea, si el bloque es una tarea. */
  task?: number;
}

export function rondaBlocks(m: RondaModel, compact = false): RondaBlock[] {
  const now = new Date(m.generatedAt);
  const s = m.summary;
  const B: RondaBlock[] = [];
  const text = (...lines: string[]) => B.push({ lines });
  const task = (r: RondaTask, lines: string[]) => B.push({ lines, task: r.n });
  text(`🩺 Ronda · ${formatTime(m.generatedAt, m.timeZone)}`);
  text(`🛏 ${plural(s.activePatients, "paciente activo", "pacientes activos")} · ${s.patientsWithTasks} con pendientes`);
  text(
    [
      `📌 ${plural(s.pending, "pendiente", "pendientes")}`,
      s.overdue ? `🔴 ${plural(s.overdue, "vencida", "vencidas")}` : "",
      s.dueToday ? `⏰ ${s.dueToday} con hora hoy` : "",
      s.waiting ? `⏸ ${s.waiting} en espera` : "",
      s.doneToday ? `✅ ${plural(s.doneToday, "hecha hoy", "hechas hoy")}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  if (s.draftUndecided) text(`📝 ${plural(s.draftUndecided, "propuesta", "propuestas")} del borrador sin confirmar: todavía no son tareas.`);
  if (s.inbox) text(`📥 ${plural(s.inbox, "nota", "notas")} sin procesar: /procesar`);

  // 2. Por horario.
  text("", "⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS");
  if (!m.overdue.length && !m.upcoming.length) text("Ninguna tarea tiene hora límite para hoy.");
  for (const r of [...m.overdue, ...m.upcoming]) {
    task(r, [...withSuffix(taskLines(r, true), r.status === "en_espera" ? " · ⏸" : "", ""), `   ${dueDetail(r)}`]);
  }
  text("(Orden por hora anotada, no por prioridad clínica.)");

  // 3. Por paciente.
  text("", "🛏 POR PACIENTE");
  if (!m.patients.length) text(s.activePatients ? "Ningún paciente tiene pendientes." : "No hay pacientes activos: /nuevo ABC 5");
  for (const p of m.patients) {
    const counts = [p.pending.length ? `${p.pending.length} pend.` : "", p.waiting.length ? `${p.waiting.length} en espera` : ""].filter(Boolean).join(", ");
    text(`▸ ${bedLabel(p)} — ${counts}`);
    const list = compact ? p.pending.slice(0, 2) : p.pending;
    for (const r of list) task(r, withSuffix(taskLines(r, false, "   "), r.due ? ` · ${r.overdue ? "🔴" : "⏰"} ${r.due}` : "", "   "));
    const rest = p.pending.slice(list.length);
    if (rest.length) text(`   … y ${rest.length} más: ${rest.map((r) => r.n).join(", ")} (tocá su número abajo)`);
    if (p.waiting.length) text(`   ⏸ en espera: ${p.waiting.map((r) => r.n).join(", ")}`);
  }
  if (m.quiet.length) text(`Sin pendientes: ${m.quiet.map((q) => (q.bed ? `cama ${q.bed} ${q.alias}` : q.alias)).join(", ")}`);
  if (m.discharged.length) {
    text("", "🏁 De pacientes egresados (siguen abiertas)");
    for (const r of m.discharged) task(r, withSuffix(taskLines(r, true), r.status === "en_espera" ? " · ⏸" : "", ""));
  }

  // 4. En espera.
  text("", "⏸ EN ESPERA DE RESPUESTA");
  text(m.waiting.length ? "Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha." : "Nada en espera.");
  for (const r of m.waiting) task(r, [...taskLines(r, true), `   ${waitingDetail(r, m, now)}${r.due ? ` · ${dueDetail(r)}` : ""}`]);

  // 5. Generales y sin vincular.
  text("", "📋 GENERALES (sin paciente)");
  if (!m.general.length) text("Ninguna.");
  for (const r of m.general)
    task(r, withSuffix(taskLines(r, false), `${r.status === "en_espera" ? " · ⏸" : ""}${r.due ? ` · ${r.overdue ? "🔴" : "⏰"} ${r.due}` : ""}`, ""));
  if (m.unlinked.length) {
    text("", "🔗 ANOTADAS SOLO CON CAMA O SIGLAS", "No las atribuyo a quien ocupa hoy esa cama. Vinculalas con /vincular.");
    for (const r of m.unlinked)
      task(r, withSuffix(actionLines(`${r.n}. «${r.written}» · anotada ${shortDate(r.createdAt, m.timeZone)} · `, r.action, "   "), r.status === "en_espera" ? " · ⏸" : "", ""));
  }

  text("", "Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.");
  return B;
}

const joinBlocks = (blocks: RondaBlock[]) => blocks.flatMap((b) => b.lines).join("\n");

export function rondaText(m: RondaModel, compact = false): string {
  return joinBlocks(rondaBlocks(m, compact));
}

/** Todas las tareas con número, una vez cada una, en orden. */
function numbered(m: RondaModel): RondaTask[] {
  const list = [
    ...m.overdue,
    ...m.upcoming,
    ...m.patients.flatMap((p) => [...p.pending, ...p.waiting]),
    ...m.discharged,
    ...m.waiting,
    ...m.general,
    ...m.unlinked,
  ];
  const seen = new Set<number>();
  return list.filter((r) => !seen.has(r.n) && seen.add(r.n)).sort((a, b) => a.n - b.n);
}

export function taskPages(m: RondaModel): number {
  return Math.max(1, Math.ceil(numbered(m).length / TASK_BUTTONS_PER_PAGE));
}

/**
 * Botones: números de la página pedida (30 por página), ◀ ▶ si hay más, pacientes, tablero.
 * F0: toda tarea numerada tiene botón en alguna página.
 */
export function rondaKeyboard(m: RondaModel, banner?: Keyboard, page = 1): Keyboard {
  const rows: Keyboard = [...(banner ?? [])];
  const all = numbered(m);
  const pages = taskPages(m);
  const p = Math.min(Math.max(1, page), pages);
  const ref: BoardRef = { view: "r", page: p };
  const tasks = all.slice((p - 1) * TASK_BUTTONS_PER_PAGE, p * TASK_BUTTONS_PER_PAGE);
  const tb = tasks.map((r) => btn(`${r.n}`, taskCb("v", r.id, ref)));
  for (let i = 0; i < tb.length; i += 6) rows.push(tb.slice(i, i + 6));
  if (pages > 1) {
    const first = tasks[0]?.n ?? 0;
    const last = tasks.at(-1)?.n ?? 0;
    rows.push([
      p > 1 ? btn(`◀ ${all[(p - 2) * TASK_BUTTONS_PER_PAGE]!.n}–${all[(p - 1) * TASK_BUTTONS_PER_PAGE - 1]!.n}`, `v:r:${p - 1}`) : btn("·", "v:x:0"),
      btn(`${first}–${last} de ${all.length}`, "v:x:0"),
      p < pages ? btn(`${all[p * TASK_BUTTONS_PER_PAGE]!.n}–${all[Math.min(all.length, (p + 1) * TASK_BUTTONS_PER_PAGE) - 1]!.n} ▶`, `v:r:${p + 1}`) : btn("·", "v:x:0"),
    ]);
  }
  const pb = [...m.patients, ...m.quiet].map((x) => btn(`🛏 ${x.bed ? `c${x.bed} ` : ""}${x.alias}`.slice(0, 24), patientCb("v", x.episodeId)));
  for (let i = 0; i < pb.length; i += 3) rows.push(pb.slice(i, i + 3));
  rows.push([btn("📋 Tablero", "v:t:1"), btn("🔄 Actualizar", `v:r:${p}`)]);
  return rows;
}

/**
 * Recorta por bloques completos (F0): una tarea se conserva entera (todas las líneas de su acción,
 * sus condiciones y su plazo) o se omite entera, y el pie dice qué quedó afuera.
 */
export function fitBlocks(blocks: RondaBlock[], max: number, m: RondaModel): string {
  const whole = joinBlocks(blocks);
  if (whole.length <= max) return whole;
  const total = numbered(m).length;
  const footer = (omitted: RondaBlock[]) => {
    const tasks = omitted.filter((b) => b.task !== undefined);
    const first = tasks[0]?.task;
    const lines = omitted.flatMap((b) => b.lines).filter((l) => l.trim()).length;
    return [
      "",
      `✂️ No entra todo en un mensaje: faltan ${lines} ${lines === 1 ? "línea" : "líneas"}${first !== undefined ? ` desde la tarea ${first}` : ""}.`,
      `Las ${total} tareas tienen su número en los botones${total > TASK_BUTTONS_PER_PAGE ? " (◀ ▶ cambian de página)" : ""}; la lista completa está en /pendientes.`,
    ].join("\n");
  };
  for (let keep = blocks.length - 1; keep > 0; keep--) {
    const candidate = joinBlocks(blocks.slice(0, keep)).trimEnd() + "\n" + footer(blocks.slice(keep));
    if (candidate.length <= max) return candidate;
  }
  return footer(blocks).trim();
}

/** Texto y botones; si no entra en un mensaje, primero se acorta la lista por paciente y luego se recorta por bloques. */
export function rondaView(m: RondaModel, banner?: { text: string; rows?: Keyboard }, page = 1): { text: string; keyboard: Keyboard } {
  const head: RondaBlock[] = banner ? [{ lines: [banner.text, ""] }] : [];
  let blocks = [...head, ...rondaBlocks(m)];
  if (joinBlocks(blocks).length > MAX_TEXT) blocks = [...head, ...rondaBlocks(m, true)];
  return { text: fitBlocks(blocks, MAX_TEXT, m), keyboard: rondaKeyboard(m, banner?.rows, page) };
}
