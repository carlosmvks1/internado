/**
 * v0.5 · Ficha del paciente (docs/v0.5-expediente.md §2). Funciones puras: campos, validación y pantallas.
 *
 * Anonimizado: no existen campos para nombre, historia clínica, identidad, fecha de nacimiento,
 * teléfono ni dirección, y los valores que parecen esos números se rechazan.
 * Botones: p:<op>:<id>:<arg> (≤ 64 bytes).
 */
import type { InlineButton, Keyboard } from "./telegram";

export type Sex = "M" | "F";
export type PatientStatus = "activo" | "egresado";

/** Campos de texto editables respondiendo a un mensaje. */
export type PatientField =
  | "age"
  | "weight"
  | "bsa"
  | "service"
  | "ward"
  | "bed"
  | "admitted_on"
  | "diagnoses"
  | "background";

export interface Patient {
  id: number;
  chat_id: number;
  alias: string;
  service: string | null;
  ward: string | null;
  bed: string | null;
  sex: Sex | null;
  age: string | null;
  weight: string | null;
  bsa: string | null;
  admitted_on: string | null;
  diagnoses: string | null;
  background: string | null;
  status: PatientStatus;
  discharged_at: string | null;
  created_at: string;
  updated_at: string;
}

interface FieldSpec {
  code: string;
  label: string;
  /** Qué pedir: "la edad". */
  ask: string;
  example: string;
  max: number;
}

export const FIELDS: Record<PatientField, FieldSpec> = {
  age: { code: "a", label: "Edad", ask: "la edad", example: "4 meses", max: 30 },
  weight: { code: "w", label: "Peso", ask: "el peso", example: "10 kg", max: 20 },
  bsa: { code: "b", label: "SC", ask: "la superficie corporal (solo si está anotada)", example: "0.49 m²", max: 20 },
  service: { code: "s", label: "Servicio", ask: "el servicio", example: "Pediatría", max: 40 },
  ward: { code: "r", label: "Sala", ask: "la sala", example: "Nutrición", max: 40 },
  bed: { code: "c", label: "Cama", ask: "la cama", example: "5", max: 20 },
  admitted_on: { code: "i", label: "Ingreso", ask: "la fecha de ingreso", example: "29/01", max: 30 },
  diagnoses: {
    code: "d",
    label: "Diagnósticos",
    ask: "la lista completa de diagnósticos, uno por línea. Para agregar uno solo, empezá con +",
    example: "Falla ventilatoria aguda",
    max: 1500,
  },
  background: { code: "h", label: "Antecedentes", ask: "los antecedentes", example: "Prematuro 34 SDG", max: 600 },
};

export const FIELD_BY_CODE: Record<string, PatientField> = Object.fromEntries(
  (Object.keys(FIELDS) as PatientField[]).map((f) => [FIELDS[f].code, f]),
);

export const MAX_ALIAS = 20;
export const MAX_DIAGNOSES = 15;

/** "Cama 5" → "5"; quita espacios de más. Así se escribe el alias de la ficha. */
export function cleanAlias(s: string): string {
  return s.trim().replace(/^cama\s+/i, "").replace(/\s+/g, " ");
}

/** Clave para comparar un alias con el paciente de una tarea ("Cama 5" = "5" = "cama5"). */
export function aliasKey(s: string): string {
  return cleanAlias(s).replace(/^cama(?=\d)/i, "").replace(/\s+/g, "").toLocaleLowerCase("es");
}

/**
 * Busca datos que identifican a la persona. Devuelve el motivo o null.
 * - Número de historia clínica / identidad hondureña: 0000 0000 00000 (con o sin separadores).
 * - Teléfono de 8 dígitos.
 * Los nombres no se pueden detectar: la ayuda y los pedidos recuerdan no escribirlos.
 */
export function findIdentifier(text: string): string | null {
  if (/(?<!\d)\d{4}[\s.\-/]?\d{4}[\s.\-/]?\d{4,5}(?!\d)/.test(text)) return "parece un número de historia clínica o de identidad";
  if (/(?<!\d)\d{4}[\s-]?\d{4}(?!\d)/.test(text)) return "parece un número de teléfono";
  return null;
}

/** Separa la lista de diagnósticos (líneas o «;») y quita la numeración escrita a mano. */
export function splitDiagnoses(s: string): string[] {
  return s
    .split(/\n|;/)
    .map((l) => l.trim().replace(/^(\d{1,2}\s*[-.)]|[-•*])\s*/, "").trim())
    .filter(Boolean);
}

export type FieldResult = { ok: true; value: string | null } | { ok: false; error: string };

/** Valida lo que se respondió para un campo. «-» borra el campo. */
export function parseFieldInput(field: PatientField, input: string, current: string | null): FieldResult {
  const spec = FIELDS[field];
  const value = input.trim();
  if (value === "-" || value === "—") return { ok: true, value: null };
  if (!value) return { ok: false, error: `Respondé con ${spec.ask}, o «-» para borrarlo.` };
  const id = findIdentifier(value);
  if (id) return { ok: false, error: `🔒 No lo guardé: ${id}. La ficha es anónima; ese dato va a mano en la hoja.` };
  if (field === "age" && /\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(value)) {
    return { ok: false, error: "🔒 Escribí la edad (p. ej. «4 meses»), no la fecha de nacimiento." };
  }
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

/** Valida el alias de /paciente <alias>. */
export function checkAlias(raw: string): { ok: true; alias: string } | { ok: false; error: string } {
  const alias = cleanAlias(raw);
  if (!alias) return { ok: false, error: "Escribí el alias o la cama: /paciente 5" };
  if ([...alias].length > MAX_ALIAS) {
    return { ok: false, error: `El alias debe ser corto (máx. ${MAX_ALIAS}): la cama o una letra. Nunca el nombre.` };
  }
  const id = findIdentifier(alias);
  if (id) return { ok: false, error: `🔒 No lo guardé: ${id}. Usá la cama o una letra.` };
  return { ok: true, alias };
}

// ───────────── Pantallas ─────────────

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });
export const patientCb = (op: string, id: number, arg = "") => `p:${op}:${id}:${arg}`;
const LIST_CB = "p:l:0:";
const DISCHARGED_CB = "p:L:0:";

const v = (s: string | null) => s ?? "—";

export const PRIVACY_LINE = "🔒 Sin nombre ni N° de historia: esos van a mano en la hoja.";

export function patientText(p: Patient, openTasks: number, banner?: string): string {
  const dx = p.diagnoses ? p.diagnoses.split("\n").map((d, i) => `${i + 1}. ${d}`) : ["—"];
  const lines = [
    banner ? `${banner}\n` : "",
    `🛏 Paciente ${p.alias}${p.status === "egresado" ? " · 🏁 egresado" : ""}`,
    `Servicio: ${v(p.service)} · Sala: ${v(p.ward)} · Cama: ${v(p.bed)}`,
    `Sexo: ${v(p.sex)} · Edad: ${v(p.age)}`,
    `Peso: ${v(p.weight)} · SC: ${v(p.bsa)}`,
    `Ingreso: ${v(p.admitted_on)}`,
    "",
    "Diagnósticos:",
    ...dx,
    "",
    `Antecedentes: ${v(p.background)}`,
    "",
    openTasks ? `📋 ${openTasks} pendiente(s) abierto(s) de este paciente` : "📋 Sin pendientes abiertos",
    PRIVACY_LINE,
  ];
  return lines.filter((l, i) => !(i === 0 && l === "")).join("\n");
}

export function patientKeyboard(p: Patient): Keyboard {
  if (p.status === "egresado") {
    return [[btn("↩ Reactivar", patientCb("a", p.id))], [btn("⬅ Pacientes", LIST_CB)]];
  }
  const f = (field: PatientField, text = FIELDS[field].label) => btn(text, patientCb("f", p.id, FIELDS[field].code));
  const sex = (s: Sex) => btn(p.sex === s ? `• ${s}` : s, patientCb("x", p.id, p.sex === s ? "-" : s));
  return [
    [btn("Sexo:", patientCb("v", p.id)), sex("F"), sex("M")],
    [f("age"), f("weight"), f("bsa")],
    [f("service"), f("ward"), f("bed")],
    [f("diagnoses", "🩺 Diagnósticos"), f("background")],
    [f("admitted_on"), btn("🏁 Egreso", patientCb("e", p.id))],
    [btn("⬅ Pacientes", LIST_CB)],
  ];
}

export function dischargeConfirmView(p: Patient): { text: string; keyboard: Keyboard } {
  return {
    text: [
      `🏁 ¿Egresar al paciente ${p.alias}?`,
      "",
      "La ficha queda guardada como egresada y el alias queda libre para otro paciente.",
      "Sus pendientes no se cierran solos.",
    ].join("\n"),
    keyboard: [[btn("🏁 Sí, egresar", patientCb("E", p.id)), btn("⬅ No", patientCb("v", p.id))]],
  };
}

/** Una línea por paciente: "5 · F · 1 año · Falla ventilatoria aguda (+1)". */
export function patientSummary(p: Patient): string {
  const dx = p.diagnoses?.split("\n") ?? [];
  const first = dx[0] ? `${dx[0]}${dx.length > 1 ? ` (+${dx.length - 1})` : ""}` : "sin diagnósticos";
  return [p.alias, p.sex, p.age, first].filter(Boolean).join(" · ");
}

export function patientListView(
  patients: Patient[],
  discharged: number,
  mode: "activos" | "egresados" = "activos",
): { text: string; keyboard: Keyboard } {
  const heading = mode === "activos" ? `🛏 Pacientes activos · ${patients.length}` : `🗂 Egresados · ${patients.length}`;
  const lines = patients.map((p, i) => `${i + 1}. ${patientSummary(p)}`);
  const empty =
    mode === "activos" ? "Todavía no hay fichas. Creá una con /paciente 5 (cama o letra, nunca el nombre)." : "No hay egresados.";
  const buttons = patients.map((p, i) => btn(`${i + 1}. ${p.alias}`.slice(0, 20), patientCb("v", p.id)));
  const rows: Keyboard = [];
  for (let i = 0; i < buttons.length; i += 3) rows.push(buttons.slice(i, i + 3));
  if (mode === "activos" && discharged) rows.push([btn(`🗂 Egresados (${discharged})`, DISCHARGED_CB)]);
  if (mode === "egresados") rows.push([btn("⬅ Activos", LIST_CB)]);
  return { text: [heading, "", ...(lines.length ? lines : [empty])].join("\n"), keyboard: rows };
}

export function askFieldText(p: Patient, field: PatientField): string {
  const spec = FIELDS[field];
  const current = field === "diagnoses" && p.diagnoses
    ? `\nActual:\n${p.diagnoses.split("\n").map((d, i) => `${i + 1}. ${d}`).join("\n")}`
    : p[field] ? `\nActual: ${p[field]}` : "";
  return `✏️ Respondé a ESTE mensaje con ${spec.ask} de ${p.alias} (ej.: ${spec.example}). «-» para borrarlo.${current}\n${PRIVACY_LINE}`;
}
