import { DraftSchema, type Draft, type Piece } from "./schema";
import type { PromptNote } from "./prompt";

export interface Issue {
  /** Tarea afectada (n). undefined = alerta general del borrador. */
  task?: number;
  /** warning: el usuario debe revisarlo. correction: se aplicó un ajuste conservador. */
  kind: "warning" | "correction";
  text: string;
  code?: "uncovered";
}

export interface Validated {
  draft: Draft;
  issues: Issue[];
  /** Textos de las advertencias (útil para evaluaciones). */
  warnings: string[];
  /** Textos de las correcciones aplicadas. */
  corrections: string[];
  /** Notas que la IA no explicó: vuelven a la bandeja con su texto original. */
  uncoveredNotes: number[];
}

export class DraftParseError extends Error {}

// Límites de palabra Unicode: \b de JS es solo ASCII y falla con "salió".
/** Palabras que respaldan que una tarea ya se hizo. */
const DONE_EVIDENCE = /(?<![\p{L}\d])(ya\s+sali[oó]|ya\s+est[aá]|hech[oa]s?|list[oa]s?|realizad[oa]s?|completad[oa]s?|entregad[oa]s?|ya\s+se\s+hizo)(?![\p{L}\d])/iu;
/** Palabras que respaldan que una tarea espera a otra persona. */
const WAITING_EVIDENCE = /(?<![\p{L}\d])(ya\s+(solicitad[oa]s?|pedid[oa]s?|enviad[oa]s?|se\s+(pidi[oó]|solicit[oó]))|esperar|en\s+espera)(?![\p{L}\d])/iu;
/** Nota que empieza con un identificador de paciente: "K ...", "C12 ...", "cama 4 ...". */
const LEADING_PATIENT = /^\s*([A-Z]{1,2}\d{0,3}|cama\s*\d+)(?=[\s,:.-])/i;
/** Abreviaturas que pueden abrir una nota sin ser un paciente. */
const NOT_PATIENT = /^(IC|RX|USG|BH|EGO|SV|QS|PFH|HMG|TAC|ECG|PX|R\d|EL|LA|LO|LE|UN|DR|SE|YA|NO|SI|SÍ|HOY|Y|A|O|E)$/i;
/** Palabras que respaldan cada certeza de una impresión (por defecto: sospecha). */
const CERTAINTY_EVIDENCE = {
  probable: /(?<![\p{L}])(probable|probablemente)(?![\p{L}])/iu,
  confirmada: /(?<![\p{L}])(confirmad[oa]s?|se\s+confirm[oó]|confirma)(?![\p{L}])/iu,
  descartada: /(?<![\p{L}])(descartad[oa]s?|se\s+descart[oó]|no\s+es)(?![\p{L}])/iu,
} as const;
/** Lenguaje de impresión: si aparece en una pieza «clínica» o «encargo», quizá era una impresión. */
const TENTATIVE = /(?<![\p{L}])(sospech\p{L}*|d\/c|descartar|posible|probable|impresi[oó]n)(?![\p{L}])/iu;
/** "falta firma", "falta la crea": algo que sigue pendiente. */
const MISSING = /(?<![\p{L}\d])faltan?\s+(?:(?:el|la|los|las)\s+)?([\p{L}\d]+)/giu;

/**
 * Validación determinista de lo que propone la IA. Solo aplica correcciones
 * conservadoras (volver a "pendiente"); todo lo demás se señala para revisión.
 */
export function validateDraft(raw: unknown, notes: PromptNote[]): Validated {
  const parsed = DraftSchema.safeParse(typeof raw === "string" ? safeJson(raw) : raw);
  if (!parsed.success) throw new DraftParseError(parsed.error.message);
  const issues: Issue[] = [];
  const warn = (text: string, task?: number) => issues.push({ kind: "warning", text, task });
  const byN = new Map(notes.map((n) => [n.n, n]));

  // Normalización: texto único; estado y categoría solo tienen sentido en los encargos.
  const draft: Draft = {
    no_action: parsed.data.no_action,
    pieces: parsed.data.pieces.map((p): Piece => {
      const { action, ...rest } = p;
      const text = p.text ?? action ?? "";
      if (p.kind !== "encargo") {
        return { ...rest, text, category: null, status: "pendiente", due_time: null, due_kind: null, due_text: null, depends_on: null };
      }
      return { ...rest, text, category: p.category ?? "logistica", status: p.status ?? "pendiente", certainty: null };
    }),
  };
  for (const p of draft.pieces) {
    if (!p.text) throw new DraftParseError(`La pieza ${p.n} no tiene texto.`);
  }

  // Números repetidos: la base guarda una tarea por (borrador, n) y descartaría la segunda
  // en silencio junto con sus notas. Se renumera y queda marcada para revisión.
  const taskNs = new Set<number>();
  let nextN = Math.max(0, ...draft.pieces.map((t) => t.n)) + 1;
  for (const t of draft.pieces) {
    if (taskNs.has(t.n)) {
      const old = t.n;
      t.n = nextN++;
      warn(`Tarea ${t.n}: la IA repitió el número ${old}; se renumeró. Revisá que no esté duplicada y su dependencia.`, t.n);
    }
    taskNs.add(t.n);
  }

  for (const t of draft.pieces) {
    const label = describe(t);
    const sourceText = t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

    // La frase citada debe estar en las notas: así cada pieza conserva su texto original.
    if (t.quote !== null && !normalized(sourceText).includes(normalized(t.quote))) {
      warn(`${label}: la frase «${t.quote}» no está tal cual en la nota. Revisá que no se haya cambiado el sentido.`, t.n);
    }
    // Sin frase citada se mira el texto de la pieza (no toda la nota: otra parte puede ser una sospecha).
    const evidence = t.quote ?? t.text;
    // Una impresión es sospecha salvo que la nota diga otra cosa. Nunca se sube sola.
    if (t.kind === "impresion") {
      const c = t.certainty ?? "sospecha";
      if (c !== "sospecha" && !CERTAINTY_EVIDENCE[c].test(sourceText)) {
        issues.push({ kind: "correction", task: t.n, text: `${label}: la IA la propuso como «${c}», pero la nota no lo dice; quedó como sospecha.` });
        t.certainty = "sospecha";
      } else {
        t.certainty = c;
      }
    } else if (t.certainty !== null) {
      t.certainty = null;
    }
    if ((t.kind === "clinico" || t.kind === "encargo") && TENTATIVE.test(evidence)) {
      warn(`${label}: la frase suena a impresión del Dr («${evidence.match(TENTATIVE)![0]}»). Revisá el tipo: una sospecha no es un dato confirmado.`, t.n);
    }
    const badRel = t.related_to.filter((r) => r === t.n || !draft.pieces.some((x) => x.n === r));
    if (badRel.length) {
      t.related_to = t.related_to.filter((r) => !badRel.includes(r));
      warn(`${label}: relación con piezas inexistentes (${badRel.join(", ")}); se quitó.`, t.n);
    }
    const unknown = t.source_notes.filter((s) => !byN.has(s));
    if (unknown.length) warn(`${label}: cita notas inexistentes (${unknown.join(", ")}).`, t.n);
    const sources = t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

    // Un estado distinto de "pendiente" debe estar respaldado por el texto; si no, vuelve a pendiente.
    if (t.status === "hecha" && !DONE_EVIDENCE.test(sources)) {
      t.status = "pendiente";
      issues.push({ kind: "correction", task: t.n, text: `${label}: la IA la marcó hecha pero las notas no lo dicen; quedó pendiente.` });
    } else if (t.status === "en_espera" && !WAITING_EVIDENCE.test(sources)) {
      t.status = "pendiente";
      issues.push({ kind: "correction", task: t.n, text: `${label}: la IA la marcó en espera pero las notas no lo dicen; quedó pendiente.` });
    }

    if (t.patient && !containsToken(sources, t.patient)) {
      warn(`${label}: el paciente "${t.patient}" no aparece en las notas citadas.`, t.n);
    }
    if (!t.patient) {
      for (const s of t.source_notes) {
        const m = LEADING_PATIENT.exec(byN.get(s)?.text ?? "");
        if (m && /^[A-Z]/.test(m[1]!) && !NOT_PATIENT.test(m[1]!)) {
          warn(`${label}: quedó sin paciente, pero la nota ${s} empieza con "${m[1]}".`, t.n);
          break;
        }
      }
    }
    if (t.due_time) {
      const hour = Number(t.due_time.slice(0, 2));
      const candidates = [hour, hour > 12 ? hour - 12 : hour].map(String);
      if (!candidates.some((h) => new RegExp(`(^|\\D)0?${h}(\\D|$)`).test(sources))) {
        warn(`${label}: la hora ${t.due_time} no aparece en las notas citadas.`, t.n);
      }
    }
    if (t.depends_on !== null && (!taskNs.has(t.depends_on) || t.depends_on === t.n)) {
      warn(`${label}: dependencia inválida.`, t.n);
    }
  }

  const covered = new Set<number>([
    ...draft.pieces.flatMap((t) => t.source_notes),
    ...draft.no_action.map((x) => x.note),
  ]);
  const uncoveredNotes = notes.map((n) => n.n).filter((n) => !covered.has(n));
  // Un JSON válido pero vacío (p. ej. {"tasks":[],"no_action":[]}) es una falla de la IA,
  // no un borrador: así el usuario recibe el aviso de error en lugar de "Borrador cerrado".
  if (notes.length && uncoveredNotes.length === notes.length) {
    throw new DraftParseError("La IA no interpretó ninguna nota.");
  }
  for (const n of uncoveredNotes) {
    issues.push({ kind: "warning", code: "uncovered", text: `Nota ${n} sin interpretar: "${byN.get(n)!.text}".` });
  }

  for (const note of notes) {
    const citing = draft.pieces.filter((t) => t.kind === "encargo" && t.source_notes.includes(note.n));
    for (const m of note.text.matchAll(MISSING)) {
      const word = m[1]!.toLowerCase();
      const stem = word.slice(0, Math.max(4, Math.min(word.length, 5)));
      if (!citing.some((t) => t.status !== "hecha" && t.text.toLowerCase().includes(stem))) {
        const text = `Nota ${note.n} dice "${m[0]}" pero ninguna tarea pendiente lo recoge: "${note.text}".`;
        warn(text);
        for (const t of citing) warn(text, t.n);
      }
    }
  }

  return {
    draft,
    issues,
    warnings: unique(issues.filter((i) => i.kind === "warning").map((i) => i.text)),
    corrections: issues.filter((i) => i.kind === "correction").map((i) => i.text),
    uncoveredNotes,
  };
}

function describe(t: Piece): string {
  return `${t.kind === "encargo" ? "Tarea" : "Pieza"} ${t.n}${t.patient ? ` (${t.patient})` : ""}`;
}

/** Para comparar citas: sin tildes, mayúsculas, signos ni espacios repetidos. */
export function normalized(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function unique(xs: string[]): string[] {
  return [...new Set(xs)];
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
