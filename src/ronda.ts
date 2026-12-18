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
import { patientCb, type EpisodeView } from "./patients";
import type { InlineButton, Keyboard } from "./telegram";
import { addDays, localDate, localToUtc } from "./time";
import { dueLabel, formatWhen, isOverdue, type TimeCtx } from "./views";

export const RONDA_REF: BoardRef = { view: "r", page: 1 };
/** Límite práctico de un mensaje de Telegram (4096), con margen. */
const MAX_TEXT = 3800;
/** Botones de tarea como máximo (el resto se abre desde el paciente o /pendientes). */
const MAX_TASK_BUTTONS = 30;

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
  action: string;
  status: "pendiente" | "en_espera";
  /** Quién, tal como corresponde: «cama 1 · ABC», «DEF (egresado)», lo escrito sin vincular, o null. */
  who: string | null;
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
): Promise<RondaInput> {
  const tasks = await repo.listTasks(chatId, ["pendiente", "en_espera"], 500);
  const followups = new Map<number, Date>();
  const waitingSince = new Map<number, string>();
  for (const t of tasks) {
    if (t.status !== "en_espera") continue;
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
    const who = ep ? bedLabel(ep) : t.episode_id !== null ? (t.patient_label ?? t.patient) : t.patient;
    return {
      n,
      id: t.id,
      action: t.action,
      status: t.status === "en_espera" ? "en_espera" : "pendiente",
      who,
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

function taskLine(r: RondaTask, withWho: boolean): string {
  const head = `${r.n}. ${withWho && r.who ? `${r.who} · ` : ""}${r.action}`;
  return head;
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

export function rondaText(m: RondaModel, compact = false): string {
  const now = new Date(m.generatedAt);
  const s = m.summary;
  const L: string[] = [];
  L.push(`🩺 Ronda · ${formatTime(m.generatedAt, m.timeZone)}`);
  L.push(
    `🛏 ${plural(s.activePatients, "paciente activo", "pacientes activos")} · ${s.patientsWithTasks} con pendientes`,
  );
  L.push(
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
  if (s.draftUndecided) L.push(`📝 ${plural(s.draftUndecided, "propuesta", "propuestas")} del borrador sin confirmar: todavía no son tareas.`);
  if (s.inbox) L.push(`📥 ${plural(s.inbox, "nota", "notas")} sin procesar: /procesar`);

  // 2. Por horario.
  L.push("", "⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS");
  if (!m.overdue.length && !m.upcoming.length) L.push("Ninguna tarea tiene hora límite para hoy.");
  for (const r of [...m.overdue, ...m.upcoming]) {
    L.push(`${taskLine(r, true)}${r.status === "en_espera" ? " · ⏸" : ""}`, `   ${dueDetail(r)}`);
  }
  L.push("(Orden por hora anotada, no por prioridad clínica.)");

  // 3. Por paciente.
  L.push("", "🛏 POR PACIENTE");
  if (!m.patients.length) L.push(s.activePatients ? "Ningún paciente tiene pendientes." : "No hay pacientes activos: /nuevo ABC 5");
  for (const p of m.patients) {
    const counts = [p.pending.length ? `${p.pending.length} pend.` : "", p.waiting.length ? `${p.waiting.length} en espera` : ""].filter(Boolean).join(", ");
    L.push(`▸ ${bedLabel(p)} — ${counts}`);
    const list = compact ? p.pending.slice(0, 2) : p.pending;
    for (const r of list) {
      const d = r.due ? ` · ${r.overdue ? "🔴" : "⏰"} ${r.due}` : "";
      L.push(`   ${taskLine(r, false)}${d}`);
    }
    if (list.length < p.pending.length) L.push(`   … y ${p.pending.length - list.length} más`);
    if (p.waiting.length) L.push(`   ⏸ en espera: ${p.waiting.map((r) => r.n).join(", ")}`);
  }
  if (m.quiet.length) L.push(`Sin pendientes: ${m.quiet.map((q) => (q.bed ? `cama ${q.bed} ${q.alias}` : q.alias)).join(", ")}`);
  if (m.discharged.length) {
    L.push("", "🏁 De pacientes egresados (siguen abiertas)");
    for (const r of m.discharged) L.push(`${taskLine(r, true)}${r.status === "en_espera" ? " · ⏸" : ""}`);
  }

  // 4. En espera.
  L.push("", "⏸ EN ESPERA DE RESPUESTA");
  if (!m.waiting.length) L.push("Nada en espera.");
  else L.push("Aceptadas o en trámite, sin resolver: siguen abiertas hasta marcarlas ✓ Hecha.");
  for (const r of m.waiting) L.push(`${taskLine(r, true)}`, `   ${waitingDetail(r, m, now)}${r.due ? ` · ${dueDetail(r)}` : ""}`);

  // 5. Generales y sin vincular.
  L.push("", "📋 GENERALES (sin paciente)");
  if (!m.general.length) L.push("Ninguna.");
  for (const r of m.general) L.push(`${taskLine(r, false)}${r.status === "en_espera" ? " · ⏸" : ""}${r.due ? ` · ${r.overdue ? "🔴" : "⏰"} ${r.due}` : ""}`);
  if (m.unlinked.length) {
    L.push("", "🔗 ANOTADAS SOLO CON CAMA O SIGLAS");
    L.push("No las atribuyo a quien ocupa hoy esa cama. Vinculalas con /vincular.");
    for (const r of m.unlinked) L.push(`${r.n}. «${r.who}» · ${r.action}`);
  }

  L.push("", "Tocá un número para abrir la tarea (✓ Hecha, ⏸ En espera…) o un paciente para su ficha.");
  return L.join("\n");
}

export function rondaKeyboard(m: RondaModel, banner?: Keyboard): Keyboard {
  const rows: Keyboard = [...(banner ?? [])];
  const numbered = [
    ...m.overdue,
    ...m.upcoming,
    ...m.patients.flatMap((p) => [...p.pending, ...p.waiting]),
    ...m.discharged,
    ...m.general,
    ...m.unlinked,
  ];
  const seen = new Set<number>();
  const tasks = numbered.filter((r) => !seen.has(r.n) && seen.add(r.n)).sort((a, b) => a.n - b.n).slice(0, MAX_TASK_BUTTONS);
  const tb = tasks.map((r) => btn(`${r.n}`, taskCb("v", r.id, RONDA_REF)));
  for (let i = 0; i < tb.length; i += 6) rows.push(tb.slice(i, i + 6));
  const pb = [...m.patients, ...m.quiet].map((p) => btn(`🛏 ${p.bed ? `c${p.bed} ` : ""}${p.alias}`.slice(0, 24), patientCb("v", p.episodeId)));
  for (let i = 0; i < pb.length; i += 3) rows.push(pb.slice(i, i + 3));
  rows.push([btn("📋 Tablero", "v:t:1"), btn("🔄 Actualizar", "v:r:1")]);
  return rows;
}

/** Texto y botones; si no entra en un mensaje, la lista por paciente se acorta. */
export function rondaView(m: RondaModel, banner?: { text: string; rows?: Keyboard }): { text: string; keyboard: Keyboard } {
  const head = banner ? `${banner.text}\n\n` : "";
  let text = head + rondaText(m);
  if (text.length > MAX_TEXT) text = head + rondaText(m, true);
  if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT - 40)}\n…\n(Lista recortada: abrí /pendientes.)`;
  return { text, keyboard: rondaKeyboard(m, banner?.rows) };
}
