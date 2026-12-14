import {
  actionProblem,
  certaintyProblem,
  conditionKey,
  conditionProblem,
  contentStems,
  dayProblem,
  labelsBefore,
  negationProblem,
  patientSegments,
  pieceClause,
  revocationProblem,
  notePatientText,
  ownPatientText,
  ownQuote,
  samePatient,
  segmentAt,
  supportsCertainty,
  tentativeProblem,
  valueProblem,
  type KnownPatients,
  type Problem,
} from "./fidelity";
import { DraftSchema, PieceSchema, type Draft, type Piece } from "./schema";
import type { PromptNote } from "./prompt";
import {
  clauseOf,
  namesObject,
  negatedWords,
  normalizeOrderText,
  normalized,
  orderVerb,
  type VerbClass,
  quantities,
  sameStudy,
  stem,
  stripCertainty,
  studyOf,
  vagueReference,
  VAGUE,
} from "./terms";
export { normalized, quantities };

export interface Issue {
  /** Tarea afectada (n). undefined = alerta general del borrador. */
  task?: number;
  /** warning: el usuario debe revisarlo. correction: se aplicó un ajuste conservador. */
  kind: "warning" | "correction";
  text: string;
  /** Ajuste de forma (p. ej. quitar «sospecha» del texto): queda en el informe, no pide revisión. */
  silent?: boolean;
  /** uncovered: nota sin interpretar. block: la pieza queda bloqueada hasta que el usuario la revise.
   *  identity: conflicto de paciente; la referencia se conserva y el vínculo queda manual. */
  code?: "uncovered" | "block" | "identity";
  /** Solo en block: incorrecta (la nota dice otra cosa), ambigua o sin respaldo. */
  cls?: Problem["cls"];
  /** Solo en block incorrecta: contradicción explícita con la nota. No alcanza con «Ya está claro»:
   *  el usuario tiene que elegir el valor de ese campo (process.ts la convierte en alerta ⛔). */
  contradiction?: { field: NonNullable<Problem["field"]>; said: string | null; reason: string };
}

export const CLASS_LABEL: Record<Problem["cls"], string> = {
  incorrecta: "No coincide con la nota",
  ambigua: "Ambigua",
  sin_respaldo: "Sin respaldo en la nota",
};

/** Bloquea la pieza sin cambiar lo que propuso la IA: la duda lleva la frase de la nota. */
function blockPiece(issues: Issue[], t: Piece, pr: Problem): void {
  const text = `${CLASS_LABEL[pr.cls]}: ${pr.text}`;
  t.doubt ??= text;
  const contradiction = pr.cls === "incorrecta" ? { field: pr.field ?? "texto", said: pr.said ?? null, reason: pr.text } : undefined;
  issues.push({ kind: "warning", task: t.n, text, code: "block", cls: pr.cls, ...(contradiction ? { contradiction } : {}) });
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
// La certeza de una impresión se compara por cláusula en fidelity.ts (certaintyProblem).
/** Lenguaje de impresión: si aparece en una pieza «clínica» o «encargo», quizá era una impresión. */
const TENTATIVE = /(?<![\p{L}])(sospech\p{L}*|d\/c|descartar|posible|probable|impresi[oó]n)(?![\p{L}])/iu;
/** Piezas cuyo texto no puede perder números de su frase (valores, dosis, fechas). */
const QUANTITATIVE_KINDS = new Set<Piece["kind"]>(["clinico", "resultado", "motivo", "indicacion"]);

/** "falta firma", "falta la crea": algo que sigue pendiente. */
const MISSING = /(?<![\p{L}\d])faltan?\s+(?:(?:el|la|los|las)\s+)?([\p{L}\d]+)/giu;

/**
 * Validación determinista de lo que propone la IA. Solo aplica correcciones
 * conservadoras (volver a "pendiente"); todo lo demás se señala para revisión.
 */
export function validateDraft(raw: unknown, notes: PromptNote[], known?: KnownPatients): Validated {
  const issues: Issue[] = [];
  let input = raw;
  if (typeof raw === "string") {
    const j = safeJson(raw);
    input = j.value;
    if (j.repaired) {
      // Respuesta cortada (el modelo a veces rellena con espacios hasta el límite): se completa el JSON,
      // se descarta la última pieza si quedó a medias y las notas sin pieza vuelven a la bandeja.
      const o = input as { pieces?: unknown[] } | null;
      if (o && Array.isArray(o.pieces)) {
        const ok = o.pieces.filter((p) => PieceSchema.safeParse(p).success && typeof (p as { text?: unknown }).text === "string");
        o.pieces = ok;
      }
      issues.push({ kind: "warning", text: "La respuesta de la IA llegó cortada y se completó: revisá que no falte nada de tus notas." });
    }
  }
  const parsed = DraftSchema.safeParse(input);
  if (!parsed.success) throw new DraftParseError(parsed.error.message);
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

  normalizePieces(draft, notes, issues, known);
  taskNs.clear();
  for (const t of draft.pieces) taskNs.add(t.n);

  const clauseOf = new Map<number, string | null>();
  for (const t of draft.pieces) {
    const label = describe(t);
    const sourceText = t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

    // La frase citada debe estar en las notas: así cada pieza conserva su texto original.
    if (t.quote !== null && !normalized(sourceText).includes(normalized(t.quote))) {
      warn(`${label}: la frase «${t.quote}» no está tal cual en la nota. Revisá que no se haya cambiado el sentido.`, t.n);
    }
    // Cada comprobación mira la cláusula de la pieza, no toda la nota: otra parte puede ser una sospecha,
    // una negación o una condición de otra cosa. Nada se reemplaza: si no coincide, la pieza se bloquea.
    const located = pieceClause(sourceText, t);
    const clause = located?.text ?? null;
    clauseOf.set(t.n, clause);
    const evidence = t.quote ?? t.text;
    for (const check of [negationProblem, tentativeProblem, conditionProblem, dayProblem, actionProblem] as const) {
      const pr = check(clause, t);
      if (pr) blockPiece(issues, t, pr);
    }
    // La vigencia se evalúa siempre (v0.5.5), aunque haya otra contradicción, y solo en el tramo del
    // paciente de la pieza: la cancelación de otro paciente no revoca esta tarea.
    // v0.5.6: en TODOS los tramos de ese paciente, en todas las notas de la pieza (los de otros pacientes
    // quedan en blanco, sin mover posiciones).
    const clauseAt = clause ? sourceText.indexOf(clause) : -1;
    const own = ownPatientText(sourceText, clauseAt >= 0 ? { pos: clauseAt } : { label: t.patient }, known);
    // v0.5.7: también las notas POSTERIORES del lote que el modelo no citó, en lo que dicen de este
    // paciente (por cama o por siglas; la cama reutilizada por otro paciente no cuenta). Una nota sin
    // paciente se incluye: no se sabe de quién es, así que se revisa.
    const first = Math.min(...t.source_notes.filter((s) => byN.has(s)));
    const later = notes.filter((n) => n.n > first && !t.source_notes.includes(n.n)).map((n) => notePatientText(n.text, t.patient, known));
    const revoked = revocationProblem([own, ...later].join("\n"), clause, t);
    if (revoked) blockPiece(issues, t, revoked);
    if (!clause && !revoked && (t.kind === "encargo" || t.kind === "indicacion")) {
      // Sin cláusula ubicada: si la nota niega algo que la pieza nombra, no se puede saber a qué se refiere.
      const mine = contentStems(t.text);
      const neg = t.source_notes.flatMap((s) => negatedWords(byN.get(s)?.text ?? "")).find((w) => w.length >= 2 && mine.some((x) => x === (/^\d/.test(w) ? w : w.slice(0, 4))));
      if (neg && !/^(no|sin|suspender|cancelar)\b/.test(normalized(t.text)))
        blockPiece(issues, t, { cls: "ambigua", text: `La nota dice «no … ${neg}» y no encontré la frase de esta pieza para saber si es lo mismo.` });
    }
    // Una impresión es sospecha si la IA no dio certeza. La certeza propuesta nunca se cambia por otra:
    // si la cláusula no la respalda o dice otra cosa, la pieza queda bloqueada con la frase original.
    if (t.kind === "impresion") {
      t.certainty = t.certainty ?? "sospecha";
      const pr = certaintyProblem(clause, t.certainty, t.text);
      if (pr) blockPiece(issues, t, pr);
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
    const sources = sourceText;
    const statusSource = clause ?? (t.quote ? "" : sources);

    // Un estado distinto de "pendiente" debe estar respaldado por el texto; si no, vuelve a pendiente.
    if (t.status === "hecha" && !DONE_EVIDENCE.test(statusSource)) {
      t.status = "pendiente";
      issues.push({ kind: "correction", task: t.n, text: `${label}: la IA la marcó hecha pero las notas no lo dicen; quedó pendiente.` });
    } else if (t.status === "en_espera" && !WAITING_EVIDENCE.test(statusSource)) {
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

  // «Usar la frase de la nota» cuando una frase abarca varias piezas (v0.5.7): cada una recibe solo su
  // parte («tomar hemocultivo #1 ahora y hemocultivo #2 en 30 minutos»). Si no se puede repartir sin
  // ambigüedad, no se ofrece la frase: el usuario edita esa pieza.
  for (const i of issues) {
    const c = i.contradiction;
    if (!c || c.field !== "texto" || !c.said || i.task === undefined) continue;
    const clause = clauseOf.get(i.task);
    const siblings = draft.pieces.filter((x) => x.n !== i.task && clause && clauseOf.get(x.n) === clause);
    const t = draft.pieces.find((x) => x.n === i.task);
    if (!siblings.length || !t || !clause) continue;
    const part = ownPart(clause, t, siblings);
    c.said = part;
    if (!part) c.reason += " La frase de la nota abarca varias tareas y no se puede repartir sin ambigüedad: editá esta pieza (✏️ Texto).";
  }

  // Nota con varios pacientes: un tramo sin ninguna pieza se agrega como propuesta bloqueada
  // (con su paciente tal como está escrito), para confirmarla o descartarla. Las demás no se tocan.
  for (const note of notes) {
    for (const seg of patientSegments(note.text, known)) {
      if (!contentStems(seg.body).length) continue;
      // También las piezas que citan notas inexistentes: la IA a veces numera las oraciones como notas.
      const mine = draft.pieces.filter((t) => t.source_notes.includes(note.n) || t.source_notes.every((x) => !byN.has(x)));
      const inSegment = (t: Piece) => {
        if (samePatient(t.patient, seg.label, known)) return true;
        const q = (t.quote ?? "").trim();
        const at = q ? note.text.toLowerCase().indexOf(q.toLowerCase()) : -1;
        if (at >= 0) return at >= seg.start && at < seg.end;
        const c = pieceClause(note.text, t);
        return !!c && note.text.indexOf(c.text) >= seg.start && note.text.indexOf(c.text) < seg.end;
      };
      if (mine.some(inSegment)) continue;
      const n = Math.max(0, ...draft.pieces.map((x) => x.n)) + 1;
      const isOrder = orderVerb(seg.body) !== null;
      draft.pieces.push({
        n,
        patient: seg.label,
        kind: isOrder ? "encargo" : "clinico",
        text: seg.body[0]!.toLocaleUpperCase("es") + seg.body.slice(1),
        quote: seg.body,
        certainty: null,
        subject: null,
        related_to: [],
        source: "pase",
        category: isOrder ? "logistica" : null,
        status: "pendiente",
        due_time: null,
        due_kind: null,
        due_text: null,
        depends_on: null,
        source_notes: [note.n],
        doubt: `La IA no interpretó esta parte de la nota: «${seg.label} ${seg.body}». Revisá el texto y el tipo, o descartala.`,
      });
      issues.push({ kind: "warning", task: n, code: "block", cls: "sin_respaldo", text: `Tarea ${n}: la IA no recogió «${seg.label} ${seg.body}»; la agregué para que la revises o la descartes.` });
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
    corrections: issues.filter((i) => i.kind === "correction" || i.silent).map((i) => i.text),
    uncoveredNotes,
  };
}

/**
 * Defensas que no dependen del modelo (v0.5.2):
 * 1. Forma: la certeza va aparte del diagnóstico; un encargo es «Verbo + estudio».
 * 2. Motivo ↔ encargo por el estudio, aunque la IA no los haya relacionado.
 * 3. Duplicados semánticos: el mismo pedido dos veces (o como indicación y encargo) queda uno.
 *    Pedidos distintos del mismo estudio (otro momento, otra región, #1 y #2) no se tocan.
 * 4. Referencias vagas («lo de ayer», «lo mismo», «aquello»): duda obligatoria, aunque la IA no la ponga.
 * 5. Negaciones: un encargo de algo que la nota niega queda para revisión.
 * 6. Paciente: si la frase está después de otro paciente en la misma nota, queda para revisión.
 */
/** Para fusionar duplicados del mismo estudio, la acción tiene que ser la misma (v0.5.6: pedir ≠ tomar). */
function sameOrderFamily(a: VerbClass, b: VerbClass): boolean {
  return a === b && a !== "otro";
}

/**
 * La parte de una frase coordinada («A y B», «A, B») que corresponde a una pieza: la única que contiene
 * algo propio de esa pieza (que no dicen las otras piezas de la misma frase). Si la parte no trae verbo,
 * hereda el de la frase («tomar hemocultivo #1 ahora y hemocultivo #2…» → «Tomar hemocultivo #2…»).
 * null si no hay exactamente una.
 */
function ownPart(clause: string, t: Piece, siblings: Piece[]): string | null {
  // Con los números de un dígito («#1», «#2»), que contentStems omite.
  const stems = (x: string) => [...contentStems(x), ...(normalized(x).match(/(?<![\p{L}\d])\d(?![\p{L}\d])/gu) ?? [])];
  const others = new Set(siblings.flatMap((x) => stems(x.text)));
  const mine = stems(t.text).filter((w) => !others.has(w) && !orderVerb(w));
  if (!mine.length) return null;
  const parts = clause.split(/\s*,\s*|\s+(?:y|e)\s+/u).filter((x) => x.trim());
  if (parts.length < 2) return null;
  const hits = parts.filter((x) => stems(x).some((w) => mine.includes(w)));
  if (hits.length !== 1) return null;
  let part = hits[0]!.trim();
  if (!orderVerb(part)) {
    const verb = orderVerb(parts[0]!) ? parts[0]!.trim().split(/\s+/)[0]! : null;
    if (!verb) return null;
    part = `${verb} ${part}`;
  }
  return part.replace(/^\p{Ll}/u, (ch) => ch.toLocaleUpperCase("es"));
}

function normalizePieces(draft: Draft, notes: PromptNote[], issues: Issue[], known?: KnownPatients): void {
  const byN = new Map(notes.map((n) => [n.n, n]));
  const silent = (task: number, text: string) => issues.push({ kind: "correction", task, text, silent: true });
  const warn = (task: number, text: string) => issues.push({ kind: "warning", task, text });
  const noteText = (t: Piece) => t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

  // 0. Aislamiento (v0.5.6): la cita no puede abarcar a otro paciente. Se guarda solo la parte de este;
  // la nota completa sigue vinculada a la pieza. Así lo de otro paciente no llega al registro ni a la
  // solicitud redactada.
  for (const t of draft.pieces) {
    const own = ownQuote(noteText(t), t.quote, known);
    if (own) {
      silent(t.n, `${describe(t)}: la cita «${t.quote}» abarcaba a otro paciente; se guarda «${own}».`);
      t.quote = own;
    }
  }

  // 1. Forma.
  for (const t of draft.pieces) {
    // «Neumonía descartada», «IVU confirmada», «posible derrame» como dato clínico: es una impresión
    // con su certeza. Solo si la nota respalda esa certeza; si no, queda como estaba (y se señala abajo).
    if (t.kind === "clinico" || t.kind === "resultado") {
      const m = /^(.+?)\s+(confirmad[oa]s?|descartad[oa]s?)$/iu.exec(t.text.trim()) ?? /^(?:sospecha\s+de|posible|probable)\s+(.+)$/iu.exec(t.text.trim());
      if (m) {
        const word = normalized(m[0]).match(/confirm|descart|probable|posible|sospecha/)![0];
        const certainty = word === "confirm" ? "confirmada" : word === "descart" ? "descartada" : word === "probable" ? "probable" : "sospecha";
        const dxText = stripCertainty(m[0]).replace(/\s+(confirmad[oa]s?|descartad[oa]s?)$/iu, "");
        const evidence = supportsCertainty(pieceClause(noteText(t), t)?.text ?? null, certainty, dxText);
        if (evidence) {
          const dx = stripCertainty(m[0]).replace(/\s+(confirmad[oa]s?|descartad[oa]s?)$/iu, "");
          silent(t.n, `Pieza ${t.n}: «${t.text}» era una impresión con certeza «${certainty}»; se guarda «${dx}» como impresión ${certainty}.`);
          t.kind = "impresion";
          t.text = dx;
          t.certainty = certainty;
          t.status = "pendiente";
        }
      }
    }
    if (t.kind === "impresion") {
      const clean = stripCertainty(t.text);
      if (clean !== t.text) {
        silent(t.n, `Pieza ${t.n}: «${t.text}» → «${clean}» (la certeza se guarda aparte: ${t.certainty ?? "sospecha"}).`);
        t.text = clean;
      }
    }
    if (t.kind === "encargo") {
      const fixed = normalizeOrderText(t.text);
      if (fixed) {
        silent(t.n, `Tarea ${t.n}: «${t.text}» → «${fixed}» (acción: solicitar).`);
        t.text = fixed;
      }
      // Un estudio sin verbo («Rx de tórax», «BH») no dice si hay que pedirlo, reclamarlo o llevarlo.
      if (!orderVerb(t.text) && studyOf(t.text).key) {
        warn(t.n, `Tarea ${t.n}: «${t.text}» no dice qué hay que hacer (solicitar, reclamar, llevar…). Revisá la acción.`);
      }
      if (!t.subject) {
        const st = studyOf(t.text);
        if (st.key) t.subject = st.name;
      }
    }
  }

  // Valores de la frase original (v0.5.5, fidelity.ts valueProblem): número, operador, unidad, dato y
  // momento, dentro del tramo del paciente. Solo se restaura la frase si es inequívoco; si no, decide el usuario.
  for (const t of draft.pieces) {
    if (!QUANTITATIVE_KINDS.has(t.kind)) continue;
    const note = noteText(t);
    const r = valueProblem(note, t, known);
    if (!r) continue;
    if ("restore" in r) {
      silent(t.n, `${describe(t)}: «${t.text}» perdió valores de la nota (${r.lost.join(", ")}); se guarda la frase original «${r.restore}».`);
      t.text = r.restore;
    } else blockPiece(issues, t, r.problem);
  }

  // 2. Motivo ↔ encargo del mismo estudio (mismo paciente). Solo si hay exactamente uno.
  for (const m of draft.pieces.filter((x) => x.kind === "motivo")) {
    const orders = draft.pieces.filter((x) => x.kind === "encargo" && samePatient(x.patient, m.patient, known));
    if (!m.subject) {
      const linked = orders.filter((o) => m.related_to.includes(o.n) || o.related_to.includes(m.n));
      if (linked.length === 1) {
        m.subject = linked[0]!.subject ?? studyOf(linked[0]!.text).name;
        silent(m.n, `Pieza ${m.n}: motivo de «${m.subject}» (por su relación con la tarea ${linked[0]!.n}).`);
      }
      continue;
    }
    const target = studyOf(m.subject);
    const same = orders.filter((o) => sameStudy(studyOf(o.text), target));
    if (same.length === 1 && !m.related_to.includes(same[0]!.n)) {
      m.related_to.push(same[0]!.n);
      silent(m.n, `Pieza ${m.n}: motivo relacionado con la tarea ${same[0]!.n} (mismo estudio).`);
    }
  }

  // 3. Duplicados semánticos.
  const merge = (keep: Piece, drop: Piece) => {
    keep.source_notes = [...new Set([...keep.source_notes, ...drop.source_notes])].sort((a, b) => a - b);
    keep.related_to = [...new Set([...keep.related_to, ...drop.related_to])].filter((r) => r !== keep.n && r !== drop.n);
    keep.doubt ??= drop.doubt;
    keep.quote ??= drop.quote;
    for (const o of draft.pieces) {
      if (o === drop) continue;
      o.related_to = [...new Set(o.related_to.map((r) => (r === drop.n ? keep.n : r)))].filter((r) => r !== o.n);
      if (o.depends_on === drop.n) o.depends_on = keep.n;
    }
    draft.pieces.splice(draft.pieces.indexOf(drop), 1);
    issues.push({
      kind: "correction",
      task: keep.n,
      text: `${describe(drop)} («${drop.text}») repetía la ${keep.n} («${keep.text}»); quedó una sola.`,
    });
  };
  const timing = (t: Piece) => `${t.due_time ?? ""}|${normalized(t.due_text ?? "")}`;
  for (let i = 0; i < draft.pieces.length; i++) {
    for (let j = i + 1; j < draft.pieces.length; j++) {
      const a = draft.pieces[i]!;
      const b = draft.pieces[j]!;
      // Mismo paciente («cama 1 ABC» = «ABC»), misma condición, dependencia y plazo. Sin paciente no se
      // fusiona: dos piezas sin paciente pueden ser de personas distintas.
      if (!a.patient || !b.patient || !samePatient(a.patient, b.patient, known) || conditionKey(a.text) !== conditionKey(b.text) ||
          a.depends_on !== b.depends_on || a.due_kind !== b.due_kind || timing(a) !== timing(b)) continue;
      let pair: [Piece, Piece] | null = null;
      if (a.kind === "encargo" && b.kind === "encargo") {
        const va = orderVerb(a.text);
        const vb = orderVerb(b.text);
        const sa = studyOf(a.text);
        if (va && vb && sameOrderFamily(va.cls, vb.cls) && sa.key && sameStudy(sa, studyOf(b.text)) && timing(a) === timing(b) && a.status === b.status) pair = [a, b];
      } else if ((a.kind === "encargo" && b.kind === "indicacion") || (a.kind === "indicacion" && b.kind === "encargo")) {
        const order = a.kind === "encargo" ? a : b;
        const ind = a.kind === "encargo" ? b : a;
        const so = studyOf(order.text);
        const si = studyOf(ind.text);
        // Solo estudios del catálogo: «furosemida 40 mg» (indicación) y «conseguir furosemida» son cosas distintas.
        const oc = orderVerb(order.text)?.cls;
        if ((oc === "pedir" || oc === "realizar") && so.key && si.key && sameStudy(so, si)) pair = [order, ind];
      } else if (a.kind === b.kind && a.kind !== "encargo" && normalized(a.text) === normalized(b.text) && a.certainty === b.certainty) {
        pair = [a, b];
      }
      if (pair) {
        merge(pair[0], pair[1]);
        i = -1; // la lista cambió: volver a empezar
        break;
      }
    }
  }

  // 4. Referencias vagas.
  for (const t of draft.pieces) {
    if (t.kind !== "encargo" && t.kind !== "indicacion" && t.kind !== "motivo") continue;
    const phrase = vagueReference(t.quote) ?? vagueReference(t.text);
    if (!phrase) continue;
    const note = noteText(t);
    const clause = clauseOf(note.includes(phrase) ? note : (t.quote ?? t.text), phrase);
    if (namesObject(t.text, t.subject, clause)) continue;
    if (t.subject && !normalized(clause).includes(normalized(t.subject))) {
      warn(t.n, `${describe(t)}: la IA completó «${phrase}» con «${t.subject}», que no está escrito ahí.`);
      t.subject = null;
    }
    if (!t.doubt) {
      t.doubt = `¿A qué se refiere «${phrase}»? La nota no dice qué es. Escribilo (✏️ Texto) o descartala.`;
      warn(t.n, `${describe(t)}: «${phrase}» no dice a qué se refiere; queda para que lo aclares.`);
    }
  }
  // La IA omitió una referencia vaga: se agrega como propuesta para aclarar (o descartar).
  for (const note of notes) {
    const re = new RegExp(VAGUE.source, "giu");
    for (const m of note.text.matchAll(re)) {
      const phrase = m[0];
      const clause = clauseOf(note.text, phrase);
      const covered = draft.pieces.some(
        (t) =>
          t.source_notes.includes(note.n) &&
          (normalized(`${t.quote ?? ""} ${t.text}`).includes(normalized(phrase)) ||
            (t.doubt !== null && t.quote !== null && normalized(clause).includes(normalized(t.quote)))),
      );
      if (covered) continue;
      const n = Math.max(0, ...draft.pieces.map((x) => x.n)) + 1;
      draft.pieces.push({
        n,
        patient: null,
        kind: "encargo",
        text: clause[0]!.toLocaleUpperCase("es") + clause.slice(1),
        quote: clause,
        certainty: null,
        subject: null,
        related_to: [],
        source: "pase",
        category: "logistica",
        status: "pendiente",
        due_time: null,
        due_kind: null,
        due_text: null,
        depends_on: null,
        source_notes: [note.n],
        doubt: `¿A qué se refiere «${phrase}»? La nota no dice qué es. Escribilo (✏️ Texto) o descartala.`,
      });
      warn(n, `Tarea ${n}: la IA no recogió «${clause}»; la agregué para que aclares a qué se refiere o la descartes.`);
    }
  }

  // 5. Negaciones: se miran por cláusula en validateDraft.

  // 6. Paciente según la posición de la frase en la nota.
  for (const t of draft.pieces) {
    if (!t.patient || !t.quote) continue;
    for (const s of t.source_notes) {
      const text = byN.get(s)?.text ?? "";
      const at = text.toLowerCase().indexOf(t.quote.toLowerCase());
      if (at < 0) continue;
      const prefix = t.quote.match(/^(?:(?:cama\s*|C)\d+[a-z]?\b|[A-Z]{2,4}(?=\s*:))/u)?.[0] ?? "";
      const before = labelsBefore(text, at + prefix.length, known);
      const isBed = /^(cama\s*|c)?\d+[a-z]?$/i.test(t.patient.trim());
      const isBoth = /\d/.test(t.patient) && /[a-z]{2}/i.test(t.patient.replace(/cama/i, ""));
      const group = isBoth ? [...before.beds, ...before.siglas] : isBed ? before.beds : before.siglas;
      if (group.length && !group.some((g) => samePatient(g, t.patient, known))) {
        // Se conserva la referencia de la IA y el vínculo queda manual.
        issues.push({
          kind: "warning",
          task: t.n,
          code: "identity",
          text: `${describe(t)}: en la nota, la frase viene después de «${isBed ? `cama ${group.at(-1)}` : group.at(-1)}», no de «${t.patient}». Vinculá el paciente a mano.`,
        });
      }
      break;
    }
  }
}

function describe(t: Piece): string {
  return `${t.kind === "encargo" ? "Tarea" : "Pieza"} ${t.n}${t.patient ? ` (${t.patient})` : ""}`;
}

function unique(xs: string[]): string[] {
  return [...new Set(xs)];
}

function containsToken(text: string, token: string): boolean {
  const esc = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}([^\\p{L}\\p{N}]|$)`, "iu").test(text);
}

function safeJson(s: string): { value: unknown; repaired: boolean } {
  try {
    return { value: JSON.parse(s), repaired: false };
  } catch {
    const fixed = repairJson(s);
    if (fixed !== null) {
      try {
        const value = JSON.parse(fixed.text) as { pieces?: unknown[] };
        // Cortada a mitad de un texto: esa última pieza no es confiable.
        if (fixed.midString && Array.isArray(value?.pieces)) value.pieces.pop();
        return { value, repaired: true };
      } catch {
        /* sigue abajo */
      }
    }
    throw new DraftParseError("La respuesta de la IA no es JSON válido.");
  }
}

/**
 * Completa un JSON cortado: cierra la cadena abierta, quita la coma o los dos puntos colgantes y
 * cierra las llaves y corchetes en orden. null si no empieza como un objeto.
 */
export function repairJson(s: string): { text: string; midString: boolean } | null {
  const t = s.trim();
  if (!t.startsWith("{")) return null;
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (const ch of t) {
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = t + (inString ? '"' : "");
  out = out.replace(/\s+$/, "");
  if (/:\s*$/.test(out)) out += " null";
  out = out.replace(/,\s*$/, "");
  while (stack.length) out += stack.pop() === "{" ? "}" : "]";
  return { text: out, midString: inString };
}
