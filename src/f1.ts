/**
 * F1 · Experiencia nativa de Telegram (docs/investigacion-ux/D3.md, iteración 2). Funciones puras.
 *
 * - /ronda → D3-A «Jornada primero»: vencidas, próximas 2 h (hasta 3 completas + contador), después,
 *   vistas globales y un botón por paciente con su total abierto.
 * - /pacientes → D3-B «Censo primero»: una línea por ingreso con sus horarios.
 * - Ficha rápida del ingreso y sus subpantallas (resultados, indicaciones, evolución, pendientes).
 * - Vistas globales: vencidas, con hora, sin hora, en espera, sin vincular.
 *
 * Todo sale del mismo RondaModel que /ronda_anterior y la Mini App (src/ronda.ts): mismos conteos y
 * mismas reglas de F0. Texto en HTML de Telegram: solo <b>, siempre abierta y cerrada en la misma
 * línea; todo texto escrito por el usuario pasa por esc(). Ninguna acción clínica se acorta: lo que
 * no cabe se cuenta y se enlaza, nunca se trunca. Ningún botón es solo un número.
 *
 * Navegación: v:<vista>:<página> (ver board.ts F1View) y f:<op>:<ingreso>:<arg> para la ficha.
 * Las tareas se abren con la tarjeta de tarea existente (t:v:<id>::<ref>), que vuelve a la vista.
 */
import { taskCb, type BoardRef, type F1View } from "./board";
import { formatTime } from "./messages";
import {
  CERTAINTY_LABEL,
  KIND_ICON,
  SOURCE_LABEL,
  pieceText,
  shortDate,
  type Entry,
  type EpisodeView,
} from "./patients";
import type { RondaModel, RondaTask } from "./ronda";
import { esc, type InlineButton, type Keyboard } from "./telegram";
import { addDays, localDate, localToUtc, type LocalDate } from "./time";

export interface View {
  text: string;
  keyboard: Keyboard;
}
export interface F1Banner {
  /** Texto plano (se escapa aquí). */
  text: string;
  rows?: Keyboard;
}

/** Ventana de «Próximas»: un rango de horas rotulado, no una prioridad clínica. */
export const WINDOW_MIN = 120;
export const MAX_VENCIDAS = 2;
export const MAX_PROXIMAS = 3;
export const MAX_RECORDS = 2;
/** Tareas por página en las vistas globales. */
export const GROUP_PAGE = 6;
/** Presupuesto de caracteres de una página (Telegram admite 4096; margen para encabezado y franja). */
export const PAGE_BUDGET = 3300;

export interface F1Data {
  model: RondaModel;
  /** Ingresos activos, en orden de cama (como /ronda). */
  episodes: EpisodeView[];
  /** Ingresos egresados que todavía tienen tareas abiertas. */
  discharged: Map<number, EpisodeView>;
  /** Cantidad de ingresos egresados (para el botón de la lista de egresados). */
  dischargedCount: number;
  miniAppUrl?: string;
}

// ───────────── Clasificación ─────────────

export interface F1Board {
  data: F1Data;
  now: Date;
  timeZone: string;
  all: RondaTask[];
  vencidas: RondaTask[];
  /** Pendientes con hora más tarde hoy, día calendario local (incluye las próximas de hoy). */
  hoy: RondaTask[];
  /** Pendientes no vencidas con plazo dentro de los próximos WINDOW_MIN minutos, crucen o no la medianoche. */
  proximas: RondaTask[];
  /** Hoy, fuera de la ventana. */
  masTarde: RondaTask[];
  /** Pendientes con plazo desde mañana en adelante (incluye las próximas de mañana). */
  otroDia: RondaTask[];
  /** Otro día, fuera de la ventana. */
  otroDiaDespues: RondaTask[];
  sinHora: RondaTask[];
  espera: RondaTask[];
  sinVincular: RondaTask[];
  general: RondaTask[];
  /** Todos los ingresos activos, en orden de cama, con sus tareas abiertas. */
  perEpisode: { e: EpisodeView; pending: RondaTask[]; waiting: RondaTask[] }[];
  /** Tareas abiertas de ingresos egresados, agrupadas por ingreso. */
  egresados: { e: EpisodeView | null; episodeId: number; tasks: RondaTask[] }[];
}

const byDue = (a: RondaTask, b: RondaTask) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!) || a.n - b.n;

export function classify(data: F1Data): F1Board {
  const m = data.model;
  const now = new Date(m.generatedAt);
  const tz = m.timeZone;
  const endOfDay = localToUtc(addDays(localDate(now, tz), 1), "00:00", tz).getTime();
  const byEp = new Map(m.patients.map((p) => [p.episodeId, p]));
  const perEpisode = data.episodes.map((e) => ({ e, pending: byEp.get(e.id)?.pending ?? [], waiting: byEp.get(e.id)?.waiting ?? [] }));
  const all = [...perEpisode.flatMap((p) => [...p.pending, ...p.waiting]), ...m.discharged, ...m.general, ...m.unlinked];
  const pend = all.filter((r) => r.status === "pendiente");
  const hoy = [...m.upcoming];
  const otroDia = pend.filter((r) => r.dueAt && !r.overdue && Date.parse(r.dueAt) >= endOfDay).sort(byDue);
  // La ventana se mide en tiempo absoluto, no en día calendario: a las 23:30 incluye las 00:15 de mañana.
  const limit = now.getTime() + WINDOW_MIN * 60000;
  const inWindow = (r: RondaTask) => !!r.dueAt && Date.parse(r.dueAt) <= limit;
  const proximas = [...hoy, ...otroDia].filter(inWindow).sort(byDue);
  const egr = new Map<number, RondaTask[]>();
  for (const r of m.discharged) egr.set(r.episodeId!, [...(egr.get(r.episodeId!) ?? []), r]);
  const b: F1Board = {
    data,
    now,
    timeZone: tz,
    all,
    vencidas: [...m.overdue],
    hoy,
    proximas,
    masTarde: hoy.filter((r) => !inWindow(r)),
    otroDia,
    otroDiaDespues: otroDia.filter((r) => !inWindow(r)),
    sinHora: pend.filter((r) => !r.dueAt),
    espera: all.filter((r) => r.status === "en_espera"),
    sinVincular: [...m.unlinked],
    general: [...m.general],
    perEpisode,
    egresados: [...egr].map(([episodeId, tasks]) => ({ e: data.discharged.get(episodeId) ?? null, episodeId, tasks })),
  };
  // Invariante (F0): las categorías temporales forman una partición de las abiertas.
  const sum = b.vencidas.length + b.hoy.length + b.otroDia.length + b.sinHora.length + b.espera.length;
  if (sum !== all.length) throw new Error(`F1: partición temporal ${sum} ≠ ${all.length}`);
  // Y la ventana parte hoy ∪ otro día sin duplicar: próximas + después = con hora.
  if (b.proximas.length + b.masTarde.length + b.otroDiaDespues.length !== b.hoy.length + b.otroDia.length)
    throw new Error("F1: ventana de próximas inconsistente");
  return b;
}

// ───────────── Piezas de texto ─────────────

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });
const bold = (html: string) => `<b>${html}</b>`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const viewCb = (view: F1View, page = 1) => `v:${view}:${page}`;
export const fichaCb = (op: string, episodeId: number, arg = "") => `f:${op}:${episodeId}:${arg}`;
const RONDA = () => btn("🗂 Ronda", viewCb("a"));

/** Acción completa; las líneas siguientes de una acción multilínea, con sangría. */
export function actionHtml(action: string, indent = "   "): string {
  const parts = action.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return (parts.length ? parts : [action]).map((l, i) => (i ? indent : "") + esc(l)).join("\n");
}

/**
 * Plazo con la hora absoluta en negrita, sin «era» ni «hace…» (el encabezado ya lo dice):
 * «antes de las <b>12:00</b>», «a las <b>08:20</b> del 08/12», «mañana antes de las <b>09:00</b>».
 * Conserva siempre «antes de las» / «a las» y el texto anotado si no hay hora («antes del alta»).
 */
export function dueHtml(due: string): string {
  if (!due) return "";
  const [base, day] = due.split(" · ");
  const b = esc(base!).replace(/\b(\d{1,2}:\d{2})\b/, "<b>$1</b>");
  if (!day) return b;
  if (day === "mañana") return `mañana ${b}`;
  if (day === "ayer") return `${b} de ayer`;
  return `${b} del ${esc(day)}`;
}

/** Hora corta para un botón: «12:00», «08/12 08:20», «mañana 09:00», o "" sin hora. */
function dueShort(r: RondaTask, now: Date, tz: string): string {
  if (!r.dueAt) return "";
  const hhmm = formatTime(r.dueAt, tz);
  const [, day] = r.due.split(" · ");
  return day ? `${day === "mañana" ? "mañ." : day} ${hhmm}` : hhmm;
}

function whoOf(r: RondaTask): string {
  return r.who ?? "📋 Sin paciente";
}

/** Quién, corto, para botones: «c1 JRM», «JRM egr.», «⚠️«Cama 1»», «📋 general». */
function shortWho(r: RondaTask, b: F1Board): string {
  if (r.unlinked) return `⚠️«${r.written}»`;
  if (r.episodeId === null) return "📋 general";
  const e = b.perEpisode.find((p) => p.e.id === r.episodeId)?.e;
  if (e) return e.bed ? `c${e.bed} ${e.alias}` : e.alias;
  const d = b.data.discharged.get(r.episodeId);
  return d ? `${d.alias} egr.` : `#${r.episodeId}`;
}

/** Botón de una tarea: [n · ]hora + quién. Nunca solo un número ni un pedazo de la acción. */
function taskBtn(r: RondaTask, b: F1Board, ref: BoardRef, n?: number, icon = ""): InlineButton {
  const due = dueShort(r, b.now, b.timeZone);
  const label = [n !== undefined ? `${n} ·` : "", icon, r.status === "en_espera" ? "⏸" : due, shortWho(r, b)].filter(Boolean).join(" ");
  return btn(label, taskCb("v", r.id, ref));
}

function taskLine(r: RondaTask, withWho = true): string {
  return `${r.due ? `${dueHtml(r.due)} · ` : ""}${withWho ? `${esc(whoOf(r))} · ` : ""}${actionHtml(r.action)}`;
}

function waitDetail(r: RondaTask, b: F1Board): string {
  const since = r.waitingSince ? `desde ${formatTime(r.waitingSince, b.timeZone)}${dayWord(r.waitingSince, b)}` : "";
  const follow = r.followupAt ? `🔔 ${formatTime(r.followupAt, b.timeZone)}${dayWord(r.followupAt, b)}` : "sin seguimiento";
  return [since, follow].filter(Boolean).join(" · ");
}

function dayWord(iso: string, b: F1Board): string {
  const a = localDate(new Date(iso), b.timeZone);
  const n = localDate(b.now, b.timeZone);
  if (a.y === n.y && a.m === n.m && a.d === n.d) return "";
  return ` del ${shortDate(iso, b.timeZone)}`;
}

function bannerText(banner?: F1Banner): string[] {
  return banner ? [esc(banner.text), ""] : [];
}

function rows<T>(list: T[], per: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
  return out;
}

function bedTitle(e: Pick<EpisodeView, "bed" | "alias">): string {
  return e.bed ? `Cama ${e.bed} · ${e.alias}` : `${e.alias} · sin cama`;
}

function miniBtn(url: string | undefined, query = ""): InlineButton[] {
  return url ? [{ text: "📱 Mini App", callback_data: "f:m:0:", web_app: { url: `${url}${query}` } }] : [];
}

function header(b: F1Board, title: string): string[] {
  const s = b.data.model.summary;
  const L = [bold(`${esc(title)} ${shortDate(b.data.model.generatedAt, b.timeZone)} · ${formatTime(b.data.model.generatedAt, b.timeZone)}`)];
  L.push(
    [
      plural(b.all.length, "abierta", "abiertas"),
      s.doneToday ? `✅ ${plural(s.doneToday, "hecha hoy", "hechas hoy")}` : "",
      b.general.length ? `📋 ${b.general.length} sin paciente` : "",
      s.inbox ? `📥 ${plural(s.inbox, "nota sin procesar", "notas sin procesar")}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  if (s.draftUndecided) L.push(`📝 ${plural(s.draftUndecided, "propuesta", "propuestas")} del borrador sin confirmar: todavía no son tareas.`);
  return L;
}

function groupRows(b: F1Board): Keyboard {
  return [
    [btn(`Vencidas ${b.vencidas.length}`, viewCb("V")), btn(`Con hora ${b.hoy.length + b.otroDia.length}`, viewCb("H")), btn(`Sin hora ${b.sinHora.length}`, viewCb("S"))],
    [btn(`⏸ En espera ${b.espera.length}`, viewCb("E")), btn(`⚠️ Sin vincular ${b.sinVincular.length}`, viewCb("U"))],
  ];
}

/** Un botón por ingreso activo con su total abierto (pendientes + en espera). Desde 10, cuatro por fila. */
function patientRows(b: F1Board): Keyboard {
  const per = b.perEpisode.length > 9 ? 4 : 3;
  const list = b.perEpisode.map((p) =>
    btn(`${per === 3 ? "🛏 " : ""}${p.e.bed ? `${p.e.bed} ` : ""}${p.e.alias} (${p.pending.length + p.waiting.length})`, fichaCb("f", p.e.id)),
  );
  return rows(list, per);
}

// ───────────── /ronda · D3-A ─────────────

export function rondaF1(b: F1Board, banner?: F1Banner): View {
  const ref: BoardRef = { view: "a", page: 1 };
  const L = [...bannerText(banner), ...header(b, "🩺 Ronda")];
  if (!b.perEpisode.length && !b.all.length) L.push("", "No hay pacientes activos ni pendientes abiertos. Ingresá uno con /nuevo ABC 5.");
  const vLinked = b.vencidas.filter((r) => !r.unlinked);
  const vShown = vLinked.slice(0, MAX_VENCIDAS);
  const vUnl = b.vencidas.length - vLinked.length;
  const vRest = vLinked.length - vShown.length;
  L.push(`${bold(`🔴 Vencidas · ${b.vencidas.length}`)}${vUnl ? ` · ${vUnl} sin vincular` : ""}`);
  if (!b.vencidas.length) L.push("Ninguna.");
  for (const r of vShown) L.push(taskLine(r));
  if (vRest) L.push(`y ${vRest} más → Vencidas`);
  const until = formatTime(new Date(b.now.getTime() + WINDOW_MIN * 60000), b.timeZone);
  L.push(bold(`⏰ Próximas · hasta las ${until}`));
  const pShown = b.proximas.slice(0, MAX_PROXIMAS);
  if (!pShown.length) L.push(`Nada con hora hasta las ${until}.`);
  for (const r of pShown) L.push(taskLine(r));
  if (b.proximas.length > pShown.length) L.push(`y ${b.proximas.length - pShown.length} más hasta las ${until} → Con hora`);
  const later = [b.masTarde.length ? `${b.masTarde.length} más tarde hoy` : "", b.otroDiaDespues.length ? `${b.otroDiaDespues.length} otro día` : ""].filter(Boolean);
  if (later.length) L.push(`Después: ${later.join(" · ")}`);

  const kb: Keyboard = [...(banner?.rows ?? [])];
  if (vShown.length) kb.push(vShown.map((r) => taskBtn(r, b, ref, undefined, "🔴")));
  if (pShown.length) kb.push(pShown.map((r) => taskBtn(r, b, ref)));
  kb.push(...groupRows(b), ...patientRows(b));
  const s = b.data.model.summary;
  kb.push([
    ...(s.inbox ? [btn(`📥 ${s.inbox}`, fichaCb("k", 0))] : []),
    btn(`🔄 ${formatTime(b.data.model.generatedAt, b.timeZone)}`, viewCb("a")),
    btn("🛏 Censo", viewCb("c")),
    ...miniBtn(b.data.miniAppUrl),
  ]);
  return { text: L.join("\n"), keyboard: kb };
}

// ───────────── /pacientes · D3-B ─────────────

export function censoF1(b: F1Board, banner?: F1Banner): View {
  const L = [...bannerText(banner), ...header(b, "🛏 Pacientes")];
  L.push("🔴 vencidas · ⏰ hoy · 📅 otro día · 🕐 sin hora");
  if (!b.perEpisode.length) L.push("No hay pacientes activos. Ingresá uno con /nuevo ABC 5.");
  /** Conteos de un dueño: de cada grupo, el horario más relevante. */
  const timesOf = (ts: RondaTask[]) => {
    const pend = ts.filter((r) => r.status === "pendiente");
    const v = pend.filter((r) => r.overdue).sort(byDue);
    const h = pend.filter((r) => b.hoy.includes(r)).sort(byDue);
    const od = pend.filter((r) => b.otroDia.includes(r)).sort(byDue);
    const o = od.length;
    const s = pend.filter((r) => !r.dueAt).length;
    // Tras la medianoche de guardia: la siguiente de otro día, si cae dentro de la ventana, va con su hora y fecha.
    const soon = od[0] && b.proximas.includes(od[0]) ? od[0] : null;
    const since = (r: RondaTask) => {
      const [, day] = r.due.split(" · ");
      return day ? `${day} ${formatTime(r.dueAt!, b.timeZone)}` : formatTime(r.dueAt!, b.timeZone);
    };
    return [
      v.length ? `🔴 ${v.length} desde ${esc(since(v[0]!))}` : "",
      h.length ? `⏰ ${dueHtml(h[0]!.due)}${h.length > 1 ? ` +${h.length - 1}` : ""}` : "",
      o ? (soon ? `📅 ${dueHtml(soon.due)}${o > 1 ? ` +${o - 1}` : ""}` : `📅 ${o}`) : "",
      s ? `🕐 ${s}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const counts = (ts: RondaTask[]) => {
    const p = ts.filter((r) => r.status === "pendiente").length;
    const w = ts.length - p;
    return ts.length ? [`${p} pend.`, w ? `⏸ ${w}` : ""].filter(Boolean).join(" · ") : "sin pendientes";
  };
  for (const p of b.perEpisode) {
    const ts = [...p.pending, ...p.waiting];
    L.push(`${bold(esc(bedTitle(p.e)))} · ${counts(ts)}`);
    const tl = timesOf(ts);
    if (tl) L.push(tl);
  }
  const extra: [string, RondaTask[]][] = [
    ["⚠️ Sin vincular (no se atribuyen a la cama)", b.sinVincular],
    ["📋 Sin paciente", b.general],
    // Egresados: uno por ingreso, con la última cama; nunca a nombre de la cama.
    ...b.egresados.map(
      (g): [string, RondaTask[]] => [`🏁 ${g.e ? `${g.e.alias} · egresado${g.e.bed ? ` (última cama ${g.e.bed})` : ""}` : `ingreso #${g.episodeId} · egresado`}`, g.tasks],
    ),
  ];
  for (const [title, ts] of extra) {
    if (!ts.length) continue;
    L.push(`${bold(esc(title))} · ${counts(ts)}`);
    const tl = timesOf(ts);
    if (tl) L.push(tl);
  }
  const kb: Keyboard = [...(banner?.rows ?? []), ...patientRows(b), ...groupRows(b)];
  kb.push([
    btn("🗂 Ronda", viewCb("a")),
    ...(b.data.dischargedCount ? [btn(`🏁 Egresados ${b.data.dischargedCount}`, "p:L:0:")] : []),
    ...miniBtn(b.data.miniAppUrl),
  ]);
  return { text: L.join("\n"), keyboard: kb };
}

// ───────────── Vistas globales ─────────────

type GroupKey = "V" | "H" | "S" | "E" | "U";
const GROUPS: Record<GroupKey, { title: string; note: string; list: (b: F1Board) => RondaTask[]; byOwner: boolean }> = {
  V: { title: "🔴 Vencidas", note: "Pendientes con el plazo ya pasado, de cualquier antigüedad. Las más antiguas primero.", list: (b) => b.vencidas, byOwner: false },
  H: { title: "⏰ Con hora", note: "Pendientes con plazo más tarde hoy o en otro día, por hora.", list: (b) => [...b.hoy, ...b.otroDia], byOwner: false },
  S: { title: "🕐 Sin hora", note: "Pendientes sin hora anotada, por cama. Las sin vincular, por lo escrito.", list: (b) => b.sinHora, byOwner: true },
  E: { title: "⏸ En espera", note: "Aceptadas o en trámite: siguen abiertas hasta marcarlas ✓ Hecha.", list: (b) => b.espera, byOwner: true },
  U: { title: "⚠️ Sin vincular", note: "Anotadas solo con cama o siglas. No se atribuyen a quien ocupa hoy esa cama: vinculalas vos con 🔗 Vincular.", list: (b) => b.sinVincular, byOwner: true },
};

/** Orden por dueño: camas (en su orden), egresados, sin paciente, sin vincular por lo escrito. */
function ownerKey(r: RondaTask, b: F1Board): string {
  const i = b.perEpisode.findIndex((p) => p.e.id === r.episodeId);
  if (i >= 0) return `0${String(i).padStart(4, "0")}`;
  if (r.episodeId !== null) return `1${String(r.episodeId).padStart(9, "0")}`;
  if (!r.unlinked) return "2";
  return `3${(r.written ?? "").toLocaleLowerCase("es")}`;
}
function ownerTitle(r: RondaTask): string {
  if (r.unlinked) return `⚠️ Sin vincular «${r.written}»`;
  return r.who ?? "📋 Sin paciente";
}

/** Reparte en páginas de hasta `max` elementos y `budget` caracteres: ningún elemento queda sin página. */
export function paginate<T>(items: T[], size: (x: T) => number, max: number, budget = PAGE_BUDGET): T[][] {
  const pages: T[][] = [];
  let cur: T[] = [];
  let used = 0;
  for (const x of items) {
    const s = size(x);
    if (cur.length && (cur.length >= max || used + s > budget)) pages.push(cur), (cur = []), (used = 0);
    cur.push(x);
    used += s;
  }
  if (cur.length || !pages.length) pages.push(cur);
  return pages;
}

function itemLines(r: RondaTask, k: GroupKey, b: F1Board, n: number): string[] {
  if (!GROUPS[k].byOwner) return ["", `${n}. ${dueHtml(r.due)}`, `${esc(whoOf(r))} · ${actionHtml(r.action)}`];
  const tail =
    k === "E" ? ` · ${waitDetail(r, b)}${r.due ? ` · ${dueHtml(r.due)}` : ""}` : k === "U" ? ` · anotada ${shortDate(r.createdAt, b.timeZone)}${r.status === "en_espera" ? " · ⏸" : ""}${r.due ? ` · ${dueHtml(r.due)}` : ""}` : r.due ? ` · ${dueHtml(r.due)}` : "";
  return [`${n}. ${actionHtml(r.action)}${tail}`];
}

export function grupoF1(b: F1Board, k: GroupKey, page = 1, banner?: F1Banner): View {
  const g = GROUPS[k];
  let list = g.list(b);
  if (g.byOwner) list = [...list].sort((x, y) => ownerKey(x, b).localeCompare(ownerKey(y, b), "es", { numeric: true }) || (x.dueAt ? Date.parse(x.dueAt) : Infinity) - (y.dueAt ? Date.parse(y.dueAt) : Infinity) || x.n - y.n);
  const numbered = list.map((r, i) => ({ r, n: i + 1 }));
  const pages = paginate(numbered, ({ r, n }) => itemLines(r, k, b, n).join("\n").length + 60, GROUP_PAGE);
  const p = Math.min(Math.max(1, page), pages.length);
  const slice = pages[p - 1]!;
  const ref: BoardRef = { view: k, page: p };
  const L = [...bannerText(banner), `${bold(`${g.title} · ${list.length}`)}${pages.length > 1 ? ` · página ${p} de ${pages.length}` : ""}`, g.note];
  let owner: string | null = null;
  for (const { r, n } of slice) {
    if (g.byOwner && ownerTitle(r) !== owner) L.push("", bold(esc(ownerTitle(r)))), (owner = ownerTitle(r));
    L.push(...itemLines(r, k, b, n));
  }
  if (!list.length) L.push("", "Nada en este grupo.");
  const kb: Keyboard = [...(banner?.rows ?? []), ...rows(slice.map(({ r, n }) => taskBtn(r, b, ref, n)), 2)];
  if (pages.length > 1) {
    const first = slice[0]?.n ?? 0;
    const last = slice.at(-1)?.n ?? 0;
    kb.push([
      p > 1 ? btn(`◀ ${pages[p - 2]![0]!.n}–${pages[p - 2]!.at(-1)!.n}`, viewCb(k, p - 1)) : btn("·", "v:x:0"),
      btn(`${first}–${last} de ${list.length}`, "v:x:0"),
      p < pages.length ? btn(`${pages[p]![0]!.n}–${pages[p]!.at(-1)!.n} ▶`, viewCb(k, p + 1)) : btn("·", "v:x:0"),
    ]);
  }
  kb.push([RONDA(), ...(k === "U" && list.length ? [btn("🔗 Vincular", "k:v:0:0")] : [])]);
  return { text: L.join("\n"), keyboard: kb };
}

// ───────────── Ficha rápida del ingreso ─────────────

export interface FichaInput {
  board: F1Board;
  episode: EpisodeView;
  entries: Entry[];
}

const sameBed = (b: F1Board, e: EpisodeView) =>
  b.sinVincular.filter((r) => {
    const w = (r.written ?? "").trim().replace(/^cama\s*/i, "").toLocaleLowerCase("es");
    return (e.bed && w === e.bed.toLocaleLowerCase("es")) || w === e.alias.toLocaleLowerCase("es");
  });

/** ¿Existe esa fecha en el calendario gregoriano? (meses de 28–31 días, 29/02 solo en bisiestos). */
export function isCalendarDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Día de internación desde la fecha de ingreso escrita («29/01», «29/01/26», «29/01/2026»).
 * null —y la pantalla muestra solo el dato original— si la fecha no existe (31/11, 29/02 de un año
 * no bisiesto, mes 13), si el año no es de 2 o 4 cifras, si es futura o si la estancia pasa de 400 días.
 * Sin año se toma la última vez que esa fecha existió y no es futura (este año o el anterior).
 */
export function dayOfStay(admitted: string | null, now: Date, tz: string): number | null {
  const m = /^\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\s*$/.exec(admitted ?? "");
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const today = localDate(now, tz);
  const t = Date.UTC(today.y, today.m - 1, today.d);
  let start: number | null = null;
  if (m[3]) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (isCalendarDate(y, mo, d)) start = Date.UTC(y, mo - 1, d);
  } else {
    for (const y of [today.y, today.y - 1]) {
      if (!isCalendarDate(y, mo, d)) continue;
      const c = Date.UTC(y, mo - 1, d);
      if (c <= t) {
        start = c;
        break;
      }
    }
  }
  if (start === null || start > t) return null;
  const days = Math.round((t - start) / 86400000) + 1;
  return days >= 1 && days <= 400 ? days : null;
}

/** Fecha del ingreso tal como se identifica en pantallas y pedidos. */
export function admittedLabel(e: EpisodeView, tz: string): string {
  return e.admitted_on ? `ingreso del ${e.admitted_on}` : `abierto en Ronda MD el ${shortDate(e.opened_at, tz)}`;
}

function entryLine(x: Entry, tz: string, withDay: boolean): string {
  const icon = x.kind === "clinico" && x.source === "expediente" ? "📁" : KIND_ICON[x.kind];
  const when = `${withDay ? `${shortDate(x.observed_at, tz)} ` : ""}${formatTime(x.observed_at, tz)}`;
  const quote = x.quote && x.quote !== x.text ? `\n   «${esc(x.quote)}»` : "";
  return `${icon} ${when} (${SOURCE_LABEL[x.source]}) ${actionHtml(pieceText(x))}${quote}`;
}

export function fichaF1(f: FichaInput, banner?: F1Banner): View {
  const { board: b, episode: e, entries } = f;
  const tz = b.timeZone;
  const active = e.status === "activo";
  const p = b.perEpisode.find((x) => x.e.id === e.id);
  const open = p ? [...p.pending, ...p.waiting] : b.egresados.find((g) => g.episodeId === e.id)?.tasks ?? [];
  const pending = open.filter((r) => r.status === "pendiente");
  const waiting = open.length - pending.length;
  const L = [...bannerText(banner)];
  const day = active ? dayOfStay(e.admitted_on, b.now, tz) : null;
  L.push([bold(`🛏 ${esc(bedTitle(e))}`), e.sex, e.age ? esc(e.age) : "", day ? `día ${day}` : ""].filter(Boolean).join(" · "));
  if (!active) L.push(`🏁 Egresado${e.discharged_at ? ` el ${shortDate(e.discharged_at, tz)}` : ""}${e.bed ? ` · última cama ${esc(e.bed)}` : ""}: solo lectura.`);
  L.push([e.service, e.ward].filter(Boolean).map((x) => esc(x!)).concat(esc(admittedLabel(e, tz))).join(" · "));
  if (e.weight || e.bsa) L.push([e.weight ? `Peso ${esc(e.weight)}` : "", e.bsa ? `SC ${esc(e.bsa)}` : ""].filter(Boolean).join(" · "));
  const dx = e.diagnoses ? e.diagnoses.split("\n").filter(Boolean) : [];
  L.push(bold(`🩺 Diagnósticos consignados · ${dx.length}`));
  if (dx.length) dx.forEach((d, i) => L.push(`${i + 1}. ${esc(d)}`));
  else L.push("Sin diagnósticos anotados.");
  const imp = entries.filter((x) => x.kind === "impresion");
  const shownImp = imp.slice(-5);
  for (const x of shownImp) L.push(`💭 ${CERTAINTY_LABEL[x.certainty ?? "sospecha"]} (Dr, ${shortDate(x.observed_at, tz)}): ${actionHtml(x.text)}`);
  if (imp.length > shownImp.length) L.push(`y ${imp.length - shownImp.length} impresiones anteriores → 📈 Evolución`);
  if (e.background) L.push(`${bold("📁 Antecedentes:")} ${actionHtml(e.background)}`);

  // Registros desde ayer a las 07:00 (hora local), los más recientes primero.
  const since = localToUtc(addDays(localDate(b.now, tz), -1), "07:00", tz).getTime();
  const recs = entries.filter((x) => Date.parse(x.observed_at) >= since).reverse();
  L.push(bold(`🗒 Registros desde ayer 07:00 · ${recs.length}`));
  for (const x of recs.slice(0, MAX_RECORDS)) L.push(entryLine(x, tz, true));
  if (recs.length > MAX_RECORDS) L.push(`y ${recs.length - MAX_RECORDS} más → 📈 Evolución`);

  L.push(`${bold(`📋 Pendientes · ${pending.length}`)}${waiting ? ` · ⏸ ${waiting} en espera` : ""}`);
  const next = pending.filter((r) => r.overdue || b.hoy.includes(r) || b.proximas.includes(r)).sort(byDue);
  for (const r of next.slice(0, 2)) L.push(`${r.overdue ? "🔴" : "⏰"} ${dueHtml(r.due)}: ${actionHtml(r.action)}`);
  if (next.length > 2) L.push(`y ${next.length - 2} más con hora hoy o en las próximas 2 h → 📋 Pendientes`);
  const sb = active ? sameBed(b, e) : [];
  if (sb.length) {
    const labels = [...new Set(sb.map((r) => `«${esc(r.written ?? "")}»`))].join(" o ");
    const one = sb.length === 1;
    L.push(`⚠️ ${plural(sb.length, "tarea sin vincular anotada", "tareas sin vincular anotadas")} como ${labels}: no ${one ? "se atribuye" : "se atribuyen"} a este ingreso (${one ? "está" : "están"} en ⚠️ Sin vincular).`);
  }

  const n = (k: Entry["kind"]) => entries.filter((x) => x.kind === k).length;
  const kb: Keyboard = [
    ...(banner?.rows ?? []),
    [btn(`🧪 Resultados ${n("resultado")}`, fichaCb("r", e.id)), btn(`💊 Indicaciones ${n("indicacion")}`, fichaCb("i", e.id))],
    [btn("📈 Evolución", fichaCb("e", e.id)), btn(`📋 Pendientes ${open.length}`, viewCb("P", e.id))],
  ];
  if (active) {
    kb.unshift([btn("🗣 Presentar en el pase", fichaCb("s", e.id))]);
    kb.push([btn("📝 Anotar", fichaCb("n", e.id)), btn("✏️ Editar ficha", `p:v:${e.id}:`), ...miniBtn(b.data.miniAppUrl, `?ficha=${e.id}`)]);
    const i = b.perEpisode.findIndex((x) => x.e.id === e.id);
    const N = b.perEpisode.length;
    if (i >= 0 && N > 1) {
      const prev = b.perEpisode[(i + N - 1) % N]!.e;
      const nxt = b.perEpisode[(i + 1) % N]!.e;
      const short = (x: EpisodeView) => `${x.bed ? `${x.bed} ` : ""}${x.alias}`;
      kb.push([btn(`◀ ${short(prev)}`, fichaCb("f", prev.id)), RONDA(), btn(`${short(nxt)} ▶`, fichaCb("f", nxt.id))]);
    } else kb.push([RONDA()]);
  } else {
    kb.push([btn("✏️ Ficha completa", `p:v:${e.id}:`), RONDA()]);
  }
  return { text: L.join("\n"), keyboard: kb };
}

const backToFicha = (e: EpisodeView) => btn(`⬅ ${bedTitle(e)}`.slice(0, 40), fichaCb("f", e.id));

/** Pendientes del ingreso: todos los abiertos, con hora primero, luego sin hora y en espera. */
export function pendientesF1(b: F1Board, e: EpisodeView, banner?: F1Banner): View {
  const ref: BoardRef = { view: "P", page: e.id };
  const p = b.perEpisode.find((x) => x.e.id === e.id);
  const own = p ? [...p.pending, ...p.waiting] : b.egresados.find((g) => g.episodeId === e.id)?.tasks ?? [];
  const pend = own.filter((r) => r.status === "pendiente").sort((x, y) => (x.dueAt ? Date.parse(x.dueAt) : Infinity) - (y.dueAt ? Date.parse(y.dueAt) : Infinity) || x.n - y.n);
  const list = [...pend, ...own.filter((r) => r.status === "en_espera")];
  const L = [...bannerText(banner), bold(`📋 Pendientes · ${esc(bedTitle(e))}`), `${pend.length} ${pend.length === 1 ? "pendiente" : "pendientes"} · ⏸ ${list.length - pend.length} en espera`, ""];
  list.forEach((r, i) => {
    const mark = r.status === "en_espera" ? "⏸ " : r.overdue ? "🔴 " : "";
    const tail = r.status === "en_espera" ? ` · ${waitDetail(r, b)}` : "";
    L.push(`${i + 1}. ${mark}${r.due ? `${dueHtml(r.due)} · ` : ""}${actionHtml(r.action)}${tail}`);
  });
  if (!list.length) L.push("Nada abierto.");
  const sb = e.status === "activo" ? sameBed(b, e) : [];
  if (sb.length) {
    const one = sb.length === 1;
    L.push("", `⚠️ ${plural(sb.length, "tarea anotada", "tareas anotadas")} solo como «${e.bed ? `Cama ${esc(e.bed)}` : ""}» o «${esc(e.alias)}», sin vincular: no ${one ? "se atribuye" : "se atribuyen"} a ${esc(e.alias)}. ${one ? "Está" : "Están"} en ⚠️ Sin vincular.`);
  }
  const tb = list.map((r, i) => btn(`${i + 1} · ${r.status === "en_espera" ? "⏸" : r.dueAt ? dueShort(r, b.now, b.timeZone) : "sin hora"}`, taskCb("v", r.id, ref)));
  const kb: Keyboard = [...(banner?.rows ?? []), ...rows(tb, 3)];
  kb.push([...(e.status === "activo" ? [btn("➕ Pendiente", fichaCb("w", e.id, "t"))] : []), backToFicha(e)], [RONDA()]);
  return { text: L.join("\n"), keyboard: kb };
}

// ───────────── Resultados, indicaciones y evolución ─────────────

const dayKey = (iso: string, tz: string) => {
  const d = localDate(new Date(iso), tz);
  return d.y * 10000 + d.m * 100 + d.d;
};
const keyDate = (k: number): LocalDate => ({ y: Math.floor(k / 10000), m: Math.floor(k / 100) % 100, d: k % 100 });
const keyLabel = (k: number) => `${String(k % 100).padStart(2, "0")}/${String(Math.floor(k / 100) % 100).padStart(2, "0")}`;

/** Resultados o indicaciones del ingreso, por día, lo más reciente primero, en páginas sin cortar ninguno. */
export function entriesF1(b: F1Board, e: EpisodeView, entries: Entry[], kind: "resultado" | "indicacion", page = 1): View {
  const tz = b.timeZone;
  const title = kind === "resultado" ? "🧪 Resultados" : "💊 Indicaciones";
  const note = kind === "resultado" ? "Tal como se anotaron: no se interpretan valores." : "La vigencia se confirma en el expediente.";
  const list = entries.filter((x) => x.kind === kind).reverse();
  const pages = paginate(list, (x) => entryLine(x, tz, false).length + 12, 60);
  const p = Math.min(Math.max(1, page), pages.length);
  const today = dayKey(b.now.toISOString(), tz);
  const L = [bold(`${title} · ${esc(bedTitle(e))}`), `${plural(list.length, "registrado", "registrados")} en este ingreso${pages.length > 1 ? ` · página ${p} de ${pages.length}` : ""}. ${note}`];
  let day: number | null = null;
  for (const x of pages[p - 1]!) {
    const k = dayKey(x.observed_at, tz);
    if (k !== day) L.push("", bold(k === today ? `Hoy ${keyLabel(k)}` : keyLabel(k))), (day = k);
    L.push(entryLine(x, tz, false));
  }
  if (!list.length) L.push("", "Nada registrado todavía en este ingreso.");
  L.push("", "(pase) dicho en el pase · (expediente) copiado del expediente · (resultado) informe · (propio) tuyo");
  const op = kind === "resultado" ? "r" : "i";
  const kb: Keyboard = [];
  if (pages.length > 1)
    kb.push([
      p > 1 ? btn("◀ Más recientes", fichaCb(op, e.id, String(p - 1))) : btn("·", "v:x:0"),
      btn(`${p} / ${pages.length}`, "v:x:0"),
      p < pages.length ? btn("Anteriores ▶", fichaCb(op, e.id, String(p + 1))) : btn("·", "v:x:0"),
    ]);
  kb.push([backToFicha(e), RONDA()]);
  return { text: L.join("\n"), keyboard: kb };
}

/** Evolución de un día: todo lo registrado y los pendientes anotados ese día. Navegación ◀ ▶ entre días con registros. */
export function evolucionF1(b: F1Board, e: EpisodeView, entries: Entry[], tasks: { action: string; status: string; created_at: string }[], dayArg?: number, page = 1): View {
  const tz = b.timeZone;
  type Line = { at: string; text: string };
  const lines: Line[] = [
    ...entries.map((x) => ({ at: x.observed_at, text: entryLine(x, tz, false) })),
    ...tasks.map((t) => ({
      at: t.created_at,
      text: `📋 ${formatTime(t.created_at, tz)} pendiente anotado: ${actionHtml(t.action)} (${t.status === "hecha" ? "✅ hecha" : t.status === "en_espera" ? "⏸ en espera" : "abierto"})`,
    })),
  ];
  const days = [...new Set(lines.map((l) => dayKey(l.at, tz)))].sort((x, y) => x - y);
  const today = dayKey(b.now.toISOString(), tz);
  const d = dayArg && days.includes(dayArg) ? dayArg : days.at(-1) ?? today;
  const ofDay = lines.filter((l) => dayKey(l.at, tz) === d).sort((x, y) => y.at.localeCompare(x.at));
  const pages = paginate(ofDay, (l) => l.text.length + 1, 80);
  const p = Math.min(Math.max(1, page), pages.length);
  const stay = dayOfStay(e.admitted_on, localToUtc(keyDate(d), "12:00", tz), tz);
  const L = [
    bold(`📈 Evolución · ${esc(bedTitle(e))}`),
    `${bold(d === today ? `Hoy ${keyLabel(d)}` : keyLabel(d))}${stay ? ` · día ${stay} de internación` : ""} · ${plural(ofDay.length, "registro", "registros")}${pages.length > 1 ? ` · página ${p} de ${pages.length}` : ""}`,
    "",
    ...pages[p - 1]!.map((l) => l.text),
  ];
  if (!ofDay.length) L.push("Nada registrado en este ingreso todavía.");
  const i = days.indexOf(d);
  const kb: Keyboard = [
    [
      i > 0 ? btn(`◀ ${keyLabel(days[i - 1]!)}`, fichaCb("e", e.id, `${days[i - 1]}.1`)) : btn("·", "v:x:0"),
      btn(keyLabel(d), "v:x:0"),
      i >= 0 && i < days.length - 1 ? btn(`${keyLabel(days[i + 1]!)} ▶`, fichaCb("e", e.id, `${days[i + 1]}.1`)) : btn("·", "v:x:0"),
    ],
  ];
  if (pages.length > 1)
    kb.push([
      p > 1 ? btn("◀ Más tarde", fichaCb("e", e.id, `${d}.${p - 1}`)) : btn("·", "v:x:0"),
      btn(`${p} / ${pages.length}`, "v:x:0"),
      p < pages.length ? btn("Más temprano ▶", fichaCb("e", e.id, `${d}.${p + 1}`)) : btn("·", "v:x:0"),
    ]);
  if (e.status === "activo") kb.push([btn("📝 Anotar", fichaCb("n", e.id)), ...miniBtn(b.data.miniAppUrl, `?ficha=${e.id}`)]);
  kb.push([backToFicha(e), RONDA()]);
  return { text: L.join("\n"), keyboard: kb };
}

// ───────────── Anotar desde la ficha ─────────────

export const F1_NOTE_KINDS: [string, string][] = [
  ["a", "Anamnesis"],
  ["x", "Examen físico"],
  ["c", "🩺 Dato clínico del pase"],
  ["e", "📁 Del expediente"],
  ["p", "💭 Lo que sospecha el Dr"],
  ["r", "🧪 Resultado"],
  ["i", "💊 Indicación del Dr"],
  ["t", "📋 Pendiente para mí"],
];

export function anotarF1(e: EpisodeView, tz: string): View {
  return {
    text: [
      `📝 Anotar en ${bold(esc(bedTitle(e)))} · ${esc(admittedLabel(e, tz))}`,
      "",
      "¿Qué querés guardar? Se guarda en este ingreso con fecha, fuente y tu texto tal cual. Antes de guardarlo verifico que el ingreso siga activo.",
    ].join("\n"),
    keyboard: [...rows(F1_NOTE_KINDS.map(([code, label]) => btn(label, fichaCb("w", e.id, code))), 2), [backToFicha(e)]],
  };
}

/** Pedido de texto (force_reply): identifica el ingreso, no solo la cama. Texto plano. */
export function askNoteText(e: EpisodeView, label: string, tz: string): string {
  return `✏️ ${label} para ${bedTitle(e)} · ${admittedLabel(e, tz)}.\nRespondé a ESTE mensaje con el texto. Antes de guardarlo verifico que este ingreso siga activo; si ya no lo está, no lo guardo ni lo paso a quien ocupe la cama.`;
}

// ───────────── Bandeja ─────────────

export function bandejaF1(notes: { text: string; sent_at: string; edited_at: string | null }[], tz: string): View {
  const L = [bold(`📥 Notas sin procesar · ${notes.length}`), "Todavía no son tareas ni registros. /procesar las separa en propuestas para que las confirmes.", ""];
  notes.forEach((n, i) => L.push(`${i + 1}. ${formatTime(n.sent_at, tz)} — ${actionHtml(n.text)}${n.edited_at ? " (editada)" : ""}`));
  if (!notes.length) L.push("La bandeja está vacía.");
  return { text: L.join("\n"), keyboard: [[RONDA()]] };
}

