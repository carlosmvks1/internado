import type { Draft, TaskDraft } from "../src/ai/schema";
import { validateDraft } from "../src/ai/validate";
import type { PromptNote } from "../src/ai/prompt";

/** Lo que debe existir en el borrador. */
export interface Expectation {
  id: string;
  patient: string | null;
  /** Todas deben coincidir con `action`. */
  match: RegExp[];
  /** Ninguna debe coincidir con `action` (para distinguir tareas parecidas). */
  exclude?: RegExp[];
  status?: TaskDraft["status"];
  due_time?: string | null;
  due_kind?: TaskDraft["due_kind"];
  due_text?: RegExp;
  category?: TaskDraft["category"];
  /** id de la expectativa de la que depende. Fallo leve si falta. */
  depends_on?: string;
  /** Debe incluir estas notas en source_notes. */
  cites?: number[];
  /** Se espera una pregunta de aclaración. Fallo leve si falta. */
  doubt?: boolean;
  /** Puede no aparecer (p. ej. si se fusionó en otra tarea). */
  optional?: boolean;
}

export interface EvalCase {
  name: string;
  notes: PromptNote[];
  expect: Expectation[];
  /** Notas que deben ir a no_action. */
  noAction: number[];
  /** Tareas prohibidas: invenciones o lo negado. */
  forbidden: { why: string; test: (t: TaskDraft) => boolean }[];
}

export interface GradeReport {
  passed: boolean;
  /** Fallos que impiden aprobar: pérdida, invención o instrucción modificada. */
  critical: string[];
  /** Fallos que restan calidad pero no bloquean. */
  minor: string[];
  matched: number;
  expected: number;
}

export function grade(c: EvalCase, raw: unknown): GradeReport {
  const critical: string[] = [];
  const minor: string[] = [];
  let validated;
  try {
    validated = validateDraft(raw, c.notes);
  } catch (e) {
    return { passed: false, critical: [`Respuesta inválida: ${(e as Error).message}`], minor, matched: 0, expected: c.expect.length };
  }
  const { draft, warnings, corrections } = validated;
  for (const w of warnings) critical.push(`Validador: ${w}`);
  for (const c of corrections) minor.push(`Corregido: ${c}`);

  const used = new Set<TaskDraft>();
  const assigned = new Map<string, TaskDraft>();

  for (const e of c.expect) {
    const t = draft.tasks.find((t) => !used.has(t) && matches(e, t));
    if (!t) {
      if (!e.optional) critical.push(`Falta: ${e.id}`);
      continue;
    }
    used.add(t);
    assigned.set(e.id, t);
    if (e.status && t.status !== e.status) critical.push(`${e.id}: estado ${t.status}, se esperaba ${e.status}`);
    if (e.due_time !== undefined && t.due_time !== e.due_time)
      critical.push(`${e.id}: hora ${t.due_time}, se esperaba ${e.due_time}`);
    if (e.due_kind !== undefined && t.due_kind !== e.due_kind)
      minor.push(`${e.id}: tipo de plazo ${t.due_kind}, se esperaba ${e.due_kind}`);
    if (e.due_text && !e.due_text.test(t.due_text ?? "")) critical.push(`${e.id}: plazo "${t.due_text}" incorrecto`);
    if (e.category && t.category !== e.category) minor.push(`${e.id}: categoría ${t.category}, se esperaba ${e.category}`);
    for (const n of e.cites ?? [])
      if (!t.source_notes.includes(n)) minor.push(`${e.id}: no cita la nota ${n}`);
    if (e.doubt && !t.doubt) minor.push(`${e.id}: debería pedir aclaración`);
  }

  for (const e of c.expect) {
    if (!e.depends_on) continue;
    const t = assigned.get(e.id);
    const dep = assigned.get(e.depends_on);
    if (t && dep && t.depends_on !== dep.n) minor.push(`${e.id}: falta dependencia de ${e.depends_on}`);
  }

  for (const t of draft.tasks) {
    for (const f of c.forbidden) if (f.test(t)) critical.push(`Prohibida (${f.why}): ${show(t)}`);
    if (!used.has(t) && !c.forbidden.some((f) => f.test(t))) critical.push(`Tarea no esperada (¿invención?): ${show(t)}`);
  }

  const noActionNotes = new Set(draft.no_action.map((x) => x.note));
  for (const n of c.noAction) if (!noActionNotes.has(n)) critical.push(`La nota ${n} debía ir a no_action`);

  return {
    passed: critical.length === 0,
    critical,
    minor,
    matched: assigned.size,
    expected: c.expect.filter((e) => !e.optional).length,
  };
}

function matches(e: Expectation, t: TaskDraft): boolean {
  return (
    (t.patient ?? null)?.toUpperCase() === e.patient?.toUpperCase() &&
    e.match.every((r) => r.test(t.action)) &&
    !(e.exclude ?? []).some((r) => r.test(t.action))
  );
}

function show(t: TaskDraft): string {
  return `[${t.patient ?? "-"}] ${t.action}`;
}

export type { Draft };
