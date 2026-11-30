import { DraftSchema, type Draft, type TaskDraft } from "./schema";
import type { PromptNote } from "./prompt";

export interface Validated {
  draft: Draft;
  /** Problemas que el usuario debe ver antes de confirmar. */
  warnings: string[];
  /** Notas que la IA no explicó: se muestran con su texto original. */
  uncoveredNotes: number[];
  /** Ajustes conservadores aplicados automáticamente (se informan al usuario). */
  corrections: string[];
}

// Límites de palabra Unicode: \b de JS es solo ASCII y falla con "salió".
/** Palabras que respaldan que una tarea ya se hizo. */
const DONE_EVIDENCE = /(?<![\p{L}\d])(ya\s+sali[oó]|ya\s+est[aá]|hech[oa]s?|list[oa]s?|realizad[oa]s?|completad[oa]s?|entregad[oa]s?|ya\s+se\s+hizo)(?![\p{L}\d])/iu;
/** Palabras que respaldan que una tarea espera a otra persona. */
const WAITING_EVIDENCE = /(?<![\p{L}\d])(ya\s+(solicitad[oa]s?|pedid[oa]s?|enviad[oa]s?|se\s+(pidi[oó]|solicit[oó]))|esperar|en\s+espera)(?![\p{L}\d])/iu;
/** Nota que empieza con un identificador de paciente: "K ...", "C12 ...", "cama 4 ...". */
const LEADING_PATIENT = /^\s*([A-Z]{1,2}\d{0,3}|cama\s*\d+)(?=[\s,:.-])/i;
/** Abreviaturas que pueden abrir una nota sin ser un paciente. */
const NOT_PATIENT = /^(IC|RX|USG|BH|EGO|SV|QS|PFH|HMG|TAC|ECG|PX|R\d)$/i;
/** "falta firma", "falta la crea": algo que sigue pendiente. */
const MISSING = /(?<![\p{L}\d])faltan?\s+(?:(?:el|la|los|las)\s+)?([\p{L}\d]+)/giu;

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
  const corrections: string[] = [];
  const byN = new Map(notes.map((n) => [n.n, n]));
  const taskNs = new Set(draft.tasks.map((t) => t.n));

  if (taskNs.size !== draft.tasks.length) warnings.push("La IA numeró dos tareas igual.");

  for (const t of draft.tasks) {
    const label = describe(t);
    const unknown = t.source_notes.filter((s) => !byN.has(s));
    if (unknown.length) warnings.push(`${label}: cita notas inexistentes (${unknown.join(", ")}).`);
    const sources = t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

    // Un estado distinto de "pendiente" debe estar respaldado por el texto; si no, se vuelve a pendiente.
    if (t.status === "hecha" && !DONE_EVIDENCE.test(sources)) {
      t.status = "pendiente";
      corrections.push(`${label}: la IA la marcó hecha pero las notas no lo dicen; quedó pendiente.`);
    } else if (t.status === "en_espera" && !WAITING_EVIDENCE.test(sources)) {
      t.status = "pendiente";
      corrections.push(`${label}: la IA la marcó en espera pero las notas no lo dicen; quedó pendiente.`);
    }

    if (t.patient && !containsToken(sources, t.patient)) {
      warnings.push(`${label}: el paciente "${t.patient}" no aparece en las notas citadas.`);
    }
    if (!t.patient) {
      for (const s of t.source_notes) {
        const m = LEADING_PATIENT.exec(byN.get(s)?.text ?? "");
        if (m && /^[A-Z]/.test(m[1]!) && !NOT_PATIENT.test(m[1]!)) {
          warnings.push(`${label}: quedó sin paciente, pero la nota ${s} empieza con "${m[1]}".`);
          break;
        }
      }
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

  for (const note of notes) {
    const citing = draft.tasks.filter((t) => t.source_notes.includes(note.n));
    for (const m of note.text.matchAll(MISSING)) {
      const word = m[1]!.toLowerCase();
      const stem = word.slice(0, Math.max(4, Math.min(word.length, 5)));
      if (!citing.some((t) => t.status !== "hecha" && t.action.toLowerCase().includes(stem))) {
        warnings.push(`Nota ${note.n} dice "${m[0]}" pero ninguna tarea pendiente lo recoge: "${note.text}".`);
      }
    }
  }

  return { draft, warnings, uncoveredNotes, corrections };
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
