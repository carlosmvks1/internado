/**
 * v0.5 · Pacientes, ingresos y camas (docs/v0.5-expediente.md §2). Funciones puras: campos, validación y pantallas.
 *
 * - Paciente: identidad estable (id interno). El alias/siglas se muestra pero puede repetirse.
 * - Ingreso (episodio): cada hospitalización. Notas, resultados, indicaciones y pendientes son del ingreso.
 * - Cama: dato modificable del ingreso, con historial. Nunca identifica al paciente.
 *
 * Botones de ficha: p:<op>:<id>:<arg>. Botones de vinculación: k:<op>:<id>:<arg>. Todos ≤ 64 bytes.
 */
import type { InlineButton, Keyboard } from "./telegram";

export type Sex = "M" | "F";
export type EpisodeStatus = "activo" | "egresado";

export interface Patient {
  id: number;
  chat_id: number;
  alias: string;
  sex: Sex | null;
  background: string | null;
  created_at: string;
  updated_at: string;
}

export interface Episode {
  id: number;
  chat_id: number;
  patient_id: number;
  status: EpisodeStatus;
  bed: string | null;
  service: string | null;
  ward: string | null;
  age: string | null;
  weight: string | null;
  bsa: string | null;
  admitted_on: string | null;
  diagnoses: string | null;
  opened_at: string;
  discharged_at: string | null;
  updated_at: string;
}

/** Ingreso con los datos de su paciente (lo que muestran las pantallas). */
export interface EpisodeView extends Episode {
  alias: string;
  sex: Sex | null;
  background: string | null;
}

/**
 * Piezas del registro de un ingreso (docs/v0.5-expediente.md §5):
 * clinico = dato o cambio clínico; impresion = lo que el Dr piensa (con su certeza);
 * motivo = por qué se indica un estudio o tratamiento; indicacion = lo que el Dr indica;
 * resultado = un resultado de laboratorio o estudio.
 * Los encargos para el interno no son piezas del registro: son tareas.
 */
export type EntryKind = "clinico" | "impresion" | "motivo" | "indicacion" | "resultado";
export type EntrySource = "pase" | "expediente" | "resultado" | "propio";
/** Certeza de una impresión, tal como la expresó el Dr. Nunca se sube sola. */
export type Certainty = "sospecha" | "probable" | "confirmada" | "descartada";

export const ENTRY_KINDS: EntryKind[] = ["clinico", "impresion", "motivo", "indicacion", "resultado"];

export interface Entry {
  id: number;
  chat_id: number;
  episode_id: number;
  kind: EntryKind;
  certainty: Certainty | null;
  source: EntrySource;
  text: string;
  /** Frase exacta de la nota de la que salió. */
  quote: string | null;
  /** Estudio o indicación al que se refiere («ecocardiograma»). */
  subject: string | null;
  observed_at: string;
  /** Propuesta de /procesar que la originó (null si se anotó desde la ficha). */
  source_item_id: number | null;
  created_at: string;
  /** Texto original de las notas de las que salió. */
  notes: string[];
}

export const KIND_LABEL: Record<EntryKind, string> = {
  clinico: "Dato clínico",
  impresion: "Impresión del Dr",
  motivo: "Motivo",
  indicacion: "Indicación del Dr",
  resultado: "Resultado",
};
export const KIND_ICON: Record<EntryKind, string> = { clinico: "🩺", impresion: "💭", motivo: "🎯", indicacion: "💊", resultado: "🧪" };
export const CERTAINTY_LABEL: Record<Certainty, string> = {
  sospecha: "Sospecha",
  probable: "Probable",
  confirmada: "Confirmada por el Dr",
  descartada: "Descartada",
};
export const SOURCE_LABEL: Record<EntrySource, string> = { pase: "pase", expediente: "expediente", resultado: "resultado", propio: "propio" };

/** Campos de texto que se editan respondiendo a un mensaje. scope: dónde viven. */
export type PatientField = "alias" | "background";
export type EpisodeField = "age" | "weight" | "bsa" | "service" | "ward" | "admitted_on" | "diagnoses";
export type TextField = PatientField | EpisodeField;

interface FieldSpec {
  code: string;
  label: string;
  ask: string;
  example: string;
  max: number;
  scope: "patient" | "episode";
}

export const FIELDS: Record<TextField, FieldSpec> = {
  alias: { code: "n", label: "Siglas", ask: "las siglas o el alias", example: "ABC", max: 12, scope: "patient" },
  background: { code: "h", label: "Antecedentes", ask: "los antecedentes", example: "Prematuro 34 SDG", max: 600, scope: "patient" },
  age: { code: "a", label: "Edad", ask: "la edad", example: "4 meses", max: 30, scope: "episode" },
  weight: { code: "w", label: "Peso", ask: "el peso", example: "10 kg", max: 20, scope: "episode" },
  bsa: { code: "b", label: "SC", ask: "la superficie corporal (solo si está anotada)", example: "0.49 m²", max: 20, scope: "episode" },
  service: { code: "s", label: "Servicio", ask: "el servicio", example: "Pediatría", max: 40, scope: "episode" },
  ward: { code: "r", label: "Sala", ask: "la sala", example: "Nutrición", max: 40, scope: "episode" },
  admitted_on: { code: "i", label: "F. ingreso", ask: "la fecha de ingreso", example: "29/01", max: 30, scope: "episode" },
  diagnoses: {
    code: "d",
    label: "Diagnósticos",
    ask: "la lista completa de diagnósticos, uno por línea. Para agregar uno solo, empezá con +",
    example: "Falla ventilatoria aguda",
    max: 1500,
    scope: "episode",
  },
};

export const FIELD_BY_CODE: Record<string, TextField> = Object.fromEntries(
  (Object.keys(FIELDS) as TextField[]).map((f) => [FIELDS[f].code, f]),
);

/** Lo que se anota desde la ficha: código → tipo y fuente (o un pendiente). */
export const NOTE_KINDS: Record<string, { label: string; kind: EntryKind | "pendiente"; source: EntrySource; certainty?: Certainty }> = {
  a: { label: "Anamnesis", kind: "clinico", source: "propio" },
  x: { label: "Examen físico", kind: "clinico", source: "propio" },
  c: { label: "🩺 Dato clínico del pase", kind: "clinico", source: "pase" },
  e: { label: "📁 Del expediente", kind: "clinico", source: "expediente" },
  p: { label: "💭 Lo que sospecha el Dr", kind: "impresion", source: "pase", certainty: "sospecha" },
  r: { label: "🧪 Resultado", kind: "resultado", source: "resultado" },
  i: { label: "💊 Indicación del Dr", kind: "indicacion", source: "pase" },
  t: { label: "📋 Pendiente para mí", kind: "pendiente", source: "pase" },
};

export const MAX_ALIAS = 12;
export const MAX_BED = 8;
export const MAX_DIAGNOSES = 15;
export const MAX_ENTRY = 1000;

/** "Cama 5" → "5", "cama8a" → "8a". */
export function cleanBed(s: string): string {
  return s.trim().replace(/^cama\s*/i, "").replace(/\s+/g, "");
}

/** Clave para comparar lo escrito en una nota («Cama 5», «5», «abc») con camas y siglas. */
export function labelKey(s: string): string {
  return cleanBed(s).toLocaleLowerCase("es");
}

/** Separa la lista de diagnósticos (líneas o «;») y quita la numeración escrita a mano. */
export function splitDiagnoses(s: string): string[] {
  return s
    .split(/\n|;/)
    .map((l) => l.trim().replace(/^(\d{1,2}\s*[-.)]|[-•*])\s*/, "").trim())
    .filter(Boolean);
}

export type Check<T> = { ok: true; value: T } | { ok: false; error: string };

/** Valida lo que se respondió para un campo. «-» borra el campo (salvo las siglas). */
export function parseFieldInput(field: TextField, input: string, current: string | null): Check<string | null> {
  const spec = FIELDS[field];
  const value = input.trim();
  if (value === "-" || value === "—") {
    return field === "alias" ? { ok: false, error: "Las siglas no pueden quedar vacías." } : { ok: true, value: null };
  }
  if (!value) return { ok: false, error: `Respondé con ${spec.ask}, o «-» para borrarlo.` };
  if (field === "alias") return checkAlias(value);
  if (field === "diagnoses") {
    const adding = value.startsWith("+");
    const list = [...(adding && current ? current.split("\n") : []), ...splitDiagnoses(adding ? value.slice(1) : value)];
    if (!list.length) return { ok: false, error: "No encontré ningún diagnóstico. Escribí uno por línea." };
    if (list.length > MAX_DIAGNOSES) return { ok: false, error: `Máximo ${MAX_DIAGNOSES} diagnósticos.` };
    if (list.some((d) => d.length > 150)) return { ok: false, error: "Cada diagnóstico debe tener como mucho 150 caracteres." };
    return { ok: true, value: list.join("\n") };
  }
  if (value.length > spec.max) return { ok: false, error: `Demasiado largo (máx. ${spec.max} caracteres).` };
  return { ok: true, value };
}

/** Siglas o alias: corto y sin «:» ni «|» (se usan en los botones). */
export function checkAlias(raw: string): Check<string> {
  const alias = raw.trim().replace(/\s+/g, " ");
  if (!alias) return { ok: false, error: "Escribí las siglas: /nuevo ABC 5" };
  if ([...alias].length > MAX_ALIAS) return { ok: false, error: `Las siglas deben ser cortas (máx. ${MAX_ALIAS} caracteres).` };
  if (/[:|]/.test(alias)) return { ok: false, error: "Las siglas no pueden llevar «:» ni «|»." };
  return { ok: true, value: alias };
}

/** Cama: corta; «-» = sin cama. */
export function checkBed(raw: string): Check<string | null> {
  const t = raw.trim();
  if (t === "-" || t === "—" || /^sin cama$/i.test(t)) return { ok: true, value: null };
  const bed = cleanBed(t);
  if (!bed) return { ok: false, error: "Escribí la cama (p. ej. 8) o «-» para dejarlo sin cama." };
  if ([...bed].length > MAX_BED) return { ok: false, error: `La cama debe ser corta (máx. ${MAX_BED} caracteres).` };
  if (/[:|]/.test(bed)) return { ok: false, error: "La cama no puede llevar «:» ni «|»." };
  return { ok: true, value: bed };
}

/** /nuevo ABC 5 → siglas y cama (la cama es opcional). */
export function parseNewArgs(text: string): Check<{ alias: string; bed: string | null }> {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { ok: false, error: "Uso: /nuevo ABC 5 (siglas y cama). La cama es opcional." };
  const last = parts.at(-1)!;
  const hasBed = parts.length > 1 && /^(cama)?\d/i.test(last);
  const bedPart = hasBed ? (parts.at(-2)?.toLowerCase() === "cama" ? parts.slice(-2).join(" ") : last) : null;
  const aliasParts = hasBed ? parts.slice(0, parts.length - (bedPart!.includes(" ") ? 2 : 1)) : parts;
  const alias = checkAlias(aliasParts.join(" "));
  if (!alias.ok) return alias;
  if (!bedPart) return { ok: true, value: { alias: alias.value, bed: null } };
  const bed = checkBed(bedPart);
  if (!bed.ok) return bed;
  return { ok: true, value: { alias: alias.value, bed: bed.value } };
}

// ───────────── Textos ─────────────

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });
export const patientCb = (op: string, id: number, arg = "") => `p:${op}:${id}:${arg}`;
export const linkCb = (op: string, id: number, arg = "") => `k:${op}:${id}:${arg}`;
const LIST_CB = "p:l:0:";
const v = (s: string | null) => s ?? "—";

/** "ABC · cama 8", "ABC · sin cama", "ABC · egresado". Es lo que se ve en tareas y listas. */
export function episodeLabel(e: Pick<EpisodeView, "alias" | "bed" | "status">): string {
  if (e.status === "egresado") return `${e.alias} · egresado`;
  return e.bed ? `${e.alias} · cama ${e.bed}` : `${e.alias} · sin cama`;
}

/**
 * F0 · Identificación inequívoca del paciente de una tarea, igual en todas las vistas del bot.
 *
 * - Vinculada a un ingreso: la etiqueta actual del ingreso («ABC · cama 8», «ABC · egresado»).
 * - Anotada solo con cama o siglas, sin ingreso: «⚠️ Sin vincular «Cama 1»». Nunca con el formato
 *   de un paciente vinculado, para que no parezca de quien ocupa hoy esa cama.
 * - Sin paciente: null (tarea general).
 */
export const UNLINKED_MARK = "⚠️ Sin vincular";
export interface TaskIdentity {
  episode_id: number | null;
  patient: string | null;
  patient_label?: string | null;
}
export function unlinkedLabel(written: string): string {
  return `${UNLINKED_MARK} «${written}»`;
}
export function taskWho(t: TaskIdentity): string | null {
  if (t.episode_id !== null) return t.patient_label ?? `ingreso #${t.episode_id}`;
  return t.patient ? unlinkedLabel(t.patient) : null;
}
export function taskTitle(t: TaskIdentity & { action: string }): string {
  const who = taskWho(t);
  return who ? `${who} · ${t.action}` : t.action;
}

function parts(iso: string, timeZone: string): Record<string, string> {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone, day: "numeric", month: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
  });
  return Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value.padStart(2, "0")]));
}

/** dd/mm en la zona horaria del usuario. */
export function shortDate(iso: string, timeZone: string): string {
  const p = parts(iso, timeZone);
  return `${p.day}/${p.month}`;
}
/** dd/mm hh:mm en la zona horaria del usuario. */
function dateTime(iso: string, timeZone: string): string {
  const p = parts(iso, timeZone);
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

export interface EpisodeScreen {
  episode: EpisodeView;
  /** Número de este ingreso y total de ingresos del paciente. */
  index: number;
  total: number;
  counts: Record<EntryKind, number> & { openTasks: number; doneTasks: number };
  /** Impresiones del Dr registradas en este ingreso (las más recientes al final). */
  impressions?: Pick<Entry, "text" | "certainty" | "observed_at">[];
  banner?: string;
}

export function episodeText(d: EpisodeScreen, timeZone: string): string {
  const e = d.episode;
  const dx = e.diagnoses ? e.diagnoses.split("\n").map((x, i) => `${i + 1}. ${x}`) : ["—"];
  const state =
    e.status === "activo"
      ? `${e.bed ? `cama ${e.bed}` : "sin cama"} · ingreso activo`
      : `🏁 egresado ${e.discharged_at ? shortDate(e.discharged_at, timeZone) : ""} · última cama ${v(e.bed)}`;
  const c = d.counts;
  const lines = [
    d.banner ? `${d.banner}\n` : null,
    `🛏 ${e.alias} · ${state}`,
    `Ingreso ${d.index} de ${d.total} · abierto en Ronda MD ${shortDate(e.opened_at, timeZone)}`,
    `Servicio: ${v(e.service)} · Sala: ${v(e.ward)}`,
    `Sexo: ${v(e.sex)} · Edad: ${v(e.age)}`,
    `Peso: ${v(e.weight)} · SC: ${v(e.bsa)}`,
    `Fecha de ingreso: ${v(e.admitted_on)}`,
    "",
    "Diagnósticos:",
    ...dx,
    "",
    `Antecedentes: ${v(e.background)}`,
    "",
    ...impressionLines(d.impressions ?? [], timeZone),
    `📚 Registro: ${c.clinico} clínico · ${c.impresion} impresión · ${c.motivo} motivo · ${c.indicacion} indicación · ${c.resultado} resultado`,
    `📋 ${c.openTasks} pendiente(s) abierto(s) · ${c.doneTasks} hecho(s)`,
  ];
  return lines.filter((l): l is string => l !== null).join("\n");
}

/** Lo que piensa el Dr, con la certeza con que lo dijo (no son diagnósticos de la ficha). */
function impressionLines(list: Pick<Entry, "text" | "certainty" | "observed_at">[], timeZone: string): string[] {
  if (!list.length) return [];
  const shown = list.slice(-5);
  return [
    "💭 Impresiones del Dr (no son diagnósticos confirmados salvo que diga «Confirmada»):",
    ...shown.map((x) => ` • ${CERTAINTY_LABEL[x.certainty ?? "sospecha"]}: ${x.text} (${shortDate(x.observed_at, timeZone)})`),
    "",
  ];
}

export function episodeKeyboard(d: EpisodeScreen): Keyboard {
  const e = d.episode;
  const history = d.total > 1 ? [btn(`🗂 Ingresos (${d.total})`, patientCb("h", e.id))] : [];
  if (e.status === "egresado") {
    return [
      [btn("📚 Registro", patientCb("g", e.id)), ...history],
      [btn("↩ Corregir egreso", patientCb("a", e.id)), btn("🏥 Nuevo ingreso", patientCb("i", e.id))],
      [btn("⬅ Pacientes", LIST_CB)],
    ];
  }
  const f = (field: TextField, text = FIELDS[field].label) => btn(text, patientCb("f", e.id, FIELDS[field].code));
  const sex = (s: Sex) => btn(e.sex === s ? `• ${s}` : s, patientCb("x", e.id, e.sex === s ? "-" : s));
  return [
    [btn("📝 Anotar", patientCb("n", e.id)), btn("🛏 Cambiar cama", patientCb("m", e.id))],
    [btn("Sexo:", patientCb("v", e.id)), sex("F"), sex("M")],
    [f("age"), f("weight"), f("bsa")],
    [f("service"), f("ward"), f("admitted_on")],
    [f("diagnoses", "🩺 Diagnósticos"), f("background"), f("alias")],
    [btn("📚 Registro", patientCb("g", e.id)), ...history],
    [btn("🏁 Egresar", patientCb("e", e.id)), btn("⬅ Pacientes", LIST_CB)],
  ];
}

export function noteKindView(e: EpisodeView): { text: string; keyboard: Keyboard } {
  const rows = Object.entries(NOTE_KINDS).map(([code, k]) => [btn(k.label, patientCb("w", e.id, code))]);
  return {
    text: `📝 Anotar en ${episodeLabel(e)}\n\n¿Qué querés guardar? Se guarda con fecha, fuente y tu texto tal cual.`,
    keyboard: [...rows, [btn("⬅ Volver", patientCb("v", e.id))]],
  };
}

export function askText(e: EpisodeView, what: string, example: string, extra = ""): string {
  return `✏️ Respondé a ESTE mensaje con ${what} de ${episodeLabel(e)} (ej.: ${example}).${extra}`;
}

export function askFieldText(e: EpisodeView, field: TextField): string {
  const spec = FIELDS[field];
  const cur = field === "diagnoses" ? e.diagnoses : e[field];
  const current =
    field === "diagnoses" && cur
      ? `\nActual:\n${cur.split("\n").map((x, i) => `${i + 1}. ${x}`).join("\n")}`
      : cur ? `\nActual: ${cur}` : "";
  const clear = field === "alias" ? "" : " «-» para borrarlo.";
  return askText(e, spec.ask, spec.example, `${clear}${current}`);
}

export function confirmView(text: string, yes: [string, string], backCb: string): { text: string; keyboard: Keyboard } {
  return { text, keyboard: [[btn(yes[0], yes[1]), btn("⬅ No", backCb)]] };
}

/** "c8 · ABC · F · 1 año · Falla ventilatoria aguda (+1)". */
export function episodeSummary(e: EpisodeView, timeZone: string): string {
  const dx = e.diagnoses?.split("\n") ?? [];
  const first = dx[0] ? `${dx[0]}${dx.length > 1 ? ` (+${dx.length - 1})` : ""}` : "sin diagnósticos";
  const where = e.status === "activo" ? (e.bed ? `c${e.bed}` : "sin cama") : `egresado ${e.discharged_at ? shortDate(e.discharged_at, timeZone) : ""}`.trim();
  return [where, e.alias, e.sex, e.age, first].filter(Boolean).join(" · ");
}

export function episodeListView(
  list: EpisodeView[],
  opts: { mode: "activos" | "egresados" | "busqueda" | "ingresos"; discharged?: number; unlinked?: number; heading?: string },
  timeZone: string,
): { text: string; keyboard: Keyboard } {
  const heading =
    opts.heading ??
    (opts.mode === "activos" ? `🛏 Pacientes activos · ${list.length}` : opts.mode === "egresados" ? `🗂 Egresados · ${list.length}` : `🔎 ${list.length} resultado(s)`);
  const empty =
    opts.mode === "activos" ? "Todavía no hay pacientes. Creá uno con /nuevo ABC 5 (siglas y cama)." : "No hay resultados.";
  const lines = list.map((e, i) => `${i + 1}. ${episodeSummary(e, timeZone)}`);
  const buttons = list.map((e, i) =>
    btn(`${i + 1}. ${e.status === "activo" && e.bed ? `c${e.bed} ` : ""}${e.alias}`.slice(0, 24), patientCb("v", e.id)),
  );
  const rows: Keyboard = [];
  for (let i = 0; i < buttons.length; i += 3) rows.push(buttons.slice(i, i + 3));
  if (opts.mode === "activos" && opts.discharged) rows.push([btn(`🗂 Egresados (${opts.discharged})`, "p:L:0:")]);
  if (opts.mode !== "activos") rows.push([btn("⬅ Pacientes activos", LIST_CB)]);
  const tail = opts.unlinked ? [`\n🔗 ${opts.unlinked} tarea(s) anotadas solo con cama o letra, sin vincular: /vincular`] : [];
  return { text: [heading, "", ...(lines.length ? lines : [empty]), ...tail].join("\n"), keyboard: rows };
}

export interface RecordLine {
  at: string;
  text: string;
}

/** «Sospecha (Dr): insuficiencia mitral», «Motivo (ecocardiograma): aclarar el cuadro». */
export function pieceText(x: Pick<Entry, "kind" | "certainty" | "subject" | "text">): string {
  if (x.kind === "impresion") return `${CERTAINTY_LABEL[x.certainty ?? "sospecha"]} (Dr): ${x.text}`;
  if (x.kind === "motivo") return `Motivo${x.subject ? ` (${x.subject})` : ""}: ${x.text}`;
  return x.text;
}

export function entryLine(x: Entry, timeZone: string): RecordLine {
  const icon = x.kind === "clinico" && x.source === "expediente" ? "📁" : KIND_ICON[x.kind];
  const quote = x.quote && x.quote !== x.text ? `\n   «${x.quote}»` : "";
  return { at: x.observed_at, text: `${icon} ${dateTime(x.observed_at, timeZone)} (${SOURCE_LABEL[x.source]}) ${pieceText(x)}${quote}` };
}

/** Registro del ingreso: piezas, pendientes y movimientos, en orden cronológico. */
export function recordView(e: EpisodeView, lines: RecordLine[], timeZone: string): { text: string; keyboard: Keyboard } {
  const sorted = [...lines].sort((a, b) => a.at.localeCompare(b.at));
  const shown = sorted.slice(-25);
  const more = sorted.length > shown.length ? [`… ${sorted.length - shown.length} anteriores`] : [];
  return {
    text: [
      `📚 Registro · ${episodeLabel(e)} · ingreso del ${shortDate(e.opened_at, timeZone)}`,
      "",
      ...more,
      ...(shown.length ? shown.map((l) => l.text) : ["Todavía no hay nada anotado en este ingreso."]),
    ].join("\n"),
    keyboard: [[btn("⬅ Volver a la ficha", patientCb("v", e.id))]],
  };
}

export { dateTime as formatDateTime };

// ───────────── Vincular tareas anotadas solo con cama o letra ─────────────

export interface LinkGroup {
  /** Lo que se escribió: «5», «Cama 5», «B». */
  label: string;
  /** Día local en que se crearon (dd/mm). */
  day: string;
  tasks: { id: number; action: string; status: string }[];
  /** Quién coincide con lo escrito: según el historial a la hora de la tarea («entonces») o ahora («hoy»). */
  candidates: EpisodeView[];
  basis: "entonces" | "hoy";
}

export function linkGroupView(g: LinkGroup, offset: number, total: number): { text: string; keyboard: Keyboard } {
  const rep = g.tasks[0]!.id;
  const lines = [
    `🔗 Vincular tareas · grupo ${offset + 1} de ${total}`,
    "",
    `«${g.label}» · creadas el ${g.day} · ${g.tasks.length} tarea(s):`,
    ...g.tasks.slice(0, 12).map((t) => ` • ${t.action}${t.status === "hecha" ? " (hecha)" : t.status === "en_espera" ? " (en espera)" : ""}`),
    ...(g.tasks.length > 12 ? [` … y ${g.tasks.length - 12} más`] : []),
    "",
  ];
  const rows: Keyboard = [];
  if (g.candidates.length === 1) {
    const c = g.candidates[0]!;
    lines.push(
      g.basis === "entonces"
        ? `Cuando se anotó, «${g.label}» era ${c.alias} (según el historial de camas). Confirmá: no lo asigno por mi cuenta.`
        : `Hoy «${g.label}» coincide con ${episodeLabel(c)}. Confirmá solo si es la misma persona: no lo asigno por mi cuenta.`,
    );
    rows.push([btn(`✓ Son de ${episodeLabel(c)}`.slice(0, 40), linkCb("g", rep, String(c.id)))]);
  } else if (g.candidates.length > 1) {
    lines.push(`«${g.label}» coincide con ${g.candidates.length} pacientes activos. Elegí a cuál pertenecen:`);
    for (const c of g.candidates.slice(0, 6)) rows.push([btn(episodeLabel(c).slice(0, 40), linkCb("g", rep, String(c.id)))]);
  } else {
    lines.push(`Ningún paciente activo coincide con «${g.label}». Elegí uno o dejalas sin vincular.`);
  }
  rows.push([btn("👥 Elegir otro paciente", linkCb("c", rep, String(offset)))]);
  rows.push([btn("⏭ Dejar sin vincular por ahora", linkCb("v", 0, String(offset + 1)))]);
  return { text: lines.join("\n"), keyboard: rows };
}

/** Elegir paciente activo para un grupo (op g) o una tarea (op T). */
export function chooserView(
  title: string,
  episodes: EpisodeView[],
  op: "g" | "T",
  id: number,
  back: string,
  /** Sufijo del arg (p. ej. ".w1": la vista del tablero a la que vuelve la tarea). */
  suffix = "",
): { text: string; keyboard: Keyboard } {
  const rows: Keyboard = episodes.slice(0, 24).map((e) => [btn(episodeLabel(e).slice(0, 40), linkCb(op, id, `${e.id}${suffix}`))]);
  if (op === "T") rows.push([btn("Sin paciente", linkCb("T", id, `0${suffix}`))]);
  rows.push([btn("⬅ Volver", back)]);
  return { text: episodes.length ? title : `${title}\n\nNo hay pacientes activos. Creá uno con /nuevo ABC 5.`, keyboard: rows };
}
