import { DraftSchema, type Draft, type TaskDraft } from "./schema";
import type { PromptNote } from "./prompt";

export interface Validated {
  draft: Draft;
  /** Problemas que el usuario debe ver antes de confirmar. */
  warnings: string[];
  /** Notas que la IA no explicó: se muestran con su texto original. */
  uncoveredNotes: number[];
}

export class DraftParseError extends Error {}

/**
 * Validación determinista de lo que propone la IA. No corrige: solo señala.
 * Lo que no pasa estas comprobaciones se muestra como advertencia junto al texto original.
 */
export function validateDraft(raw: unknown, notes: PromptNote[]): Validated {
  const parsed = DraftSchema.safeParse(typeof raw === "string" ? safeJson(raw) : raw);
  if (!parsed.success) throw new DraftParseError(parsed.error.message);
  const draft = parsed.data;
  const warnings: string[] = [];
  const byN = new Map(notes.map((n) => [n.n, n]));
  const taskNs = new Set(draft.tasks.map((t) => t.n));

  if (taskNs.size !== draft.tasks.length) warnings.push("La IA numeró dos tareas igual.");

  for (const t of draft.tasks) {
    const label = describe(t);
    const unknown = t.source_notes.filter((s) => !byN.has(s));
    if (unknown.length) warnings.push(`${label}: cita notas inexistentes (${unknown.join(", ")}).`);
    const sources = t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

    if (t.patient && !containsToken(sources, t.patient)) {
      warnings.push(`${label}: el paciente "${t.patient}" no aparece en las notas citadas.`);
    }
    if (t.due_time) {
      const hour = Number(t.due_time.slice(0, 2));
      const candidates = [hour, hour > 12 ? hour - 12 : hour].map(String);
      if (!candidates.some((h) => new RegExp(`(^|\\D)0?${h}(\\D|$)`).test(sources))) {
        warnings.push(`${label}: la hora ${t.due_time} no aparece en las notas citadas.`);
      }
    }
    if (t.depends_on !== null && (!taskNs.has(t.depends_on) || t.depends_on === t.n)) {
      warnings.push(`${label}: dependencia inválida.`);
    }
  }

  const covered = new Set<number>([
    ...draft.tasks.flatMap((t) => t.source_notes),
    ...draft.no_action.map((x) => x.note),
  ]);
  const uncoveredNotes = notes.map((n) => n.n).filter((n) => !covered.has(n));
  for (const n of uncoveredNotes) warnings.push(`Nota ${n} sin interpretar: "${byN.get(n)!.text}".`);

  return { draft, warnings, uncoveredNotes };
}

function describe(t: TaskDraft): string {
  return `Tarea ${t.n}${t.patient ? ` (${t.patient})` : ""}`;
}

function containsToken(text: string, token: string): boolean {
  const esc = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}([^\\p{L}\\p{N}]|$)`, "iu").test(text);
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    throw new DraftParseError("La respuesta de la IA no es JSON válido.");
  }
}
