import { condition, localEvidence, lostSafeguard, missingBeds } from "./fidelity";
import { DraftSchema, PieceSchema, type Draft, type Piece } from "./schema";
import type { PromptNote } from "./prompt";
import {
  clauseOf,
  findStudies,
  namesObject,
  negatedWords,
  normalizeOrderText,
  normalized,
  orderVerb,
  sameStudy,
  stem,
  stripCertainty,
  studyOf,
  vagueReference,
  VAGUE,
} from "./terms";
export { normalized };

export interface Issue {
  /** Tarea afectada (n). undefined = alerta general del borrador. */
  task?: number;
  /** warning: el usuario debe revisarlo. correction: se aplicó un ajuste conservador. */
  kind: "warning" | "correction";
  text: string;
  /** Ajuste de forma (p. ej. quitar «sospecha» del texto): queda en el informe, no pide revisión. */
  silent?: boolean;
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
  confirmada: /(?<![\p{L}])(confirmad[oa]s?|confirm[oó]|confirma)(?![\p{L}])/iu,
  descartada: /(?<![\p{L}])(descartad[oa]s?|descart[oó]|no\s+es)(?![\p{L}])/iu,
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

  normalizePieces(draft, notes, issues);
  taskNs.clear();
  for (const t of draft.pieces) taskNs.add(t.n);

  for (const t of draft.pieces) {
    const label = describe(t);
    const sourceText = t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

    // La frase citada debe estar en las notas: así cada pieza conserva su texto original.
    if (t.quote !== null && !normalized(sourceText).includes(normalized(t.quote))) {
      warn(`${label}: la frase «${t.quote}» no está tal cual en la nota. Revisá que no se haya cambiado el sentido.`, t.n);
    }
    // Sin frase citada se mira el texto de la pieza (no toda la nota: otra parte puede ser una sospecha).
    const local = localEvidence(sourceText, t);
    const evidence = t.quote ?? t.text;
    const hold = (reason: string) => {
      const message = reason + " · Revisá la nota original antes de guardar.";
      t.doubt ??= message;
      warn(message, t.n);
    };
    if (local && (t.kind === "clinico" || t.kind === "resultado") &&
        /\b(sin|niega|no presenta)\s+/i.test(local) && !/\b(sin|niega|no|ausencia)\b/i.test(t.text))
      hold("Posible negación clínica perdida");
    const risk = lostSafeguard(local, t);
    if (risk) hold(risk);
    // Una impresión es sospecha salvo que la nota diga otra cosa. Nunca se sube sola.
    if (t.kind === "impresion") {
      const c = t.certainty ?? "sospecha";
      const explicit = (Object.keys(CERTAINTY_EVIDENCE) as (keyof typeof CERTAINTY_EVIDENCE)[])
        .filter(k => CERTAINTY_EVIDENCE[k].test(local));
      if (/\bno (?:se )?(?:confirm|descart)/iu.test(local) || explicit.length > 1) {
        hold("Certeza ambigua o negada");
        t.certainty = "sospecha";
      } else if (c !== "sospecha" && !explicit.includes(c)) {
        hold("Certeza sin respaldo en la frase");
        issues.push({ kind: "correction", task: t.n, text: `${label}: la IA la propuso como «${c}», pero la nota no lo dice; quedó como sospecha.` });
        t.certainty = "sospecha";
      } else {
        if (explicit.length && c === "sospecha") hold("La certeza difiere de la frase");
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
    const sources = sourceText;
    const statusSource = local || (t.quote ? "" : sources);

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
    for (const part of missingBeds(note.text, citing)) {
      const message = `No encontré un encargo para «${part}». Verificá la nota completa antes de guardar.`;
      warn(message);
      for (const t of draft.pieces.filter(p => p.source_notes.includes(note.n))) {
        t.doubt ??= message;
        warn(message, t.n);
      }
    }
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

/** Paciente comparable: «cama 1» = «1»; siglas sin mayúsculas. */
function samePatient(a: string | null, b: string | null): boolean {
  const k = (x: string | null) => (x ? normalized(x).replace(/^(?:cama\s*|c)(?=\d)/, "") : "");
  if (k(a) === k(b)) return true;
  // «cama 1 ABC» y «ABC» (o «1»): comparten una parte.
  const parts = (x: string | null) => new Set(k(x).replace(/\bcama\b/g, " ").split(" ").filter(Boolean));
  const pa = parts(a);
  return !!a && !!b && [...parts(b)].some((w) => pa.has(w));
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
function normalizePieces(draft: Draft, notes: PromptNote[], issues: Issue[]): void {
  const byN = new Map(notes.map((n) => [n.n, n]));
  const silent = (task: number, text: string) => issues.push({ kind: "correction", task, text, silent: true });
  const warn = (task: number, text: string) => issues.push({ kind: "warning", task, text });
  const noteText = (t: Piece) => t.source_notes.map((s) => byN.get(s)?.text ?? "").join("\n");

  // 1. Forma.
  for (const t of draft.pieces) {
    // «Neumonía descartada», «IVU confirmada», «posible derrame» como dato clínico: es una impresión
    // con su certeza. Solo si la nota respalda esa certeza; si no, queda como estaba (y se señala abajo).
    if (t.kind === "clinico" || t.kind === "resultado") {
      const m = /^(.+?)\s+(confirmad[oa]s?|descartad[oa]s?)$/iu.exec(t.text.trim()) ?? /^(?:sospecha\s+de|posible|probable)\s+(.+)$/iu.exec(t.text.trim());
      if (m) {
        const word = normalized(m[0]).match(/confirm|descart|probable|posible|sospecha/)![0];
        const certainty = word === "confirm" ? "confirmada" : word === "descart" ? "descartada" : word === "probable" ? "probable" : "sospecha";
        const evidence = certainty === "sospecha" || CERTAINTY_EVIDENCE[certainty].test(localEvidence(noteText(t), t));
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

  // Valores de la frase original que la redacción perdió («creatinina 2.1 → 1.6» → «creatinina en descenso»).
  for (const t of draft.pieces) {
    if (!t.quote || (t.kind !== "clinico" && t.kind !== "resultado" && t.kind !== "motivo")) continue;
    const nums = (x: string) => (x.replace(/\b\d{1,2}:\d{2}\b/g, " ").match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", "."));
    const lost = nums(t.quote).filter((n) => !nums(t.text).includes(n));
    if (lost.length) warn(t.n, `${describe(t)}: la redacción perdió valores de la frase original (${lost.join(", ")}). Revisá el texto.`);
  }

  // 2. Motivo ↔ encargo del mismo estudio (mismo paciente). Solo si hay exactamente uno.
  for (const m of draft.pieces.filter((x) => x.kind === "motivo")) {
    const orders = draft.pieces.filter((x) => x.kind === "encargo" && samePatient(x.patient, m.patient));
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
      if (!a.patient || !b.patient || normalized(a.patient) !== normalized(b.patient) || condition(a.text) !== condition(b.text) ||
          condition(a.quote ?? "") !== condition(b.quote ?? "") || a.depends_on !== b.depends_on ||
          a.due_kind !== b.due_kind || timing(a) !== timing(b)) continue;
      let pair: [Piece, Piece] | null = null;
      if (a.kind === "encargo" && b.kind === "encargo") {
        const va = orderVerb(a.text);
        const vb = orderVerb(b.text);
        const sa = studyOf(a.text);
        if (va && vb && va.cls === vb.cls && va.cls !== "otro" && sa.key && sameStudy(sa, studyOf(b.text)) && timing(a) === timing(b) && a.status === b.status) pair = [a, b];
      } else if ((a.kind === "encargo" && b.kind === "indicacion") || (a.kind === "indicacion" && b.kind === "encargo")) {
        const order = a.kind === "encargo" ? a : b;
        const ind = a.kind === "encargo" ? b : a;
        const so = studyOf(order.text);
        const si = studyOf(ind.text);
        // Solo estudios del catálogo: «furosemida 40 mg» (indicación) y «conseguir furosemida» son cosas distintas.
        if (orderVerb(order.text)?.cls === "pedir" && so.key && si.key && sameStudy(so, si)) pair = [order, ind];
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

  // 5. Negaciones.
  for (const t of draft.pieces.filter((x) => x.kind === "encargo")) {
    const text = normalized(t.text);
    if (/^(no|sin|suspender|cancelar)\b/.test(text)) continue;
    for (const s of t.source_notes) {
      const neg = negatedWords(byN.get(s)?.text ?? "").find((w) => w.length >= 2 && text.split(" ").some((x) => stem(x) === stem(w)));
      if (neg) {
        t.doubt ??= "Posible negación perdida. Verificá la acción.";
        warn(t.n, `${describe(t)}: la nota dice «no … ${neg}». Revisá que esta tarea no sea lo contrario de lo anotado.`);
        break;
      }
    }
  }

  // 6. Paciente según la posición de la frase en la nota.
  for (const t of draft.pieces) {
    if (!t.patient || !t.quote) continue;
    for (const s of t.source_notes) {
      const text = byN.get(s)?.text ?? "";
      const at = text.toLowerCase().indexOf(t.quote.toLowerCase());
      if (at < 0) continue;
      const prefix = t.quote.match(/^(?:(?:cama\s*|C)\d+[a-z]?\b|[A-Z]{2,4}(?=\s*:))/u)?.[0] ?? "";
      const before = patientLabelsBefore(text.slice(0, at + prefix.length));
      const isBed = /^(cama\s*|c)?\d+[a-z]?$/i.test(t.patient.trim());
      const isBoth = /\d/.test(t.patient) && /[a-z]{2}/i.test(t.patient.replace(/cama/i, ""));
      const group = isBoth ? [...before.beds, ...before.siglas] : isBed ? before.beds : before.siglas;
      if (group.length && !group.some((g) => samePatient(g, t.patient))) {
        warn(t.n, `${describe(t)}: en la nota, la frase viene después de «${isBed ? `cama ${group.at(-1)}` : group.at(-1)}», no de «${t.patient}». Revisá el paciente.`);
        t.patient = null;
      }
      break;
    }
  }
}

/** Últimos pacientes nombrados antes de una posición: el grupo «ABC y DEF» cuenta entero. */
function patientLabelsBefore(text: string): { beds: string[]; siglas: string[] } {
  const re = /(?<![\p{L}\d])(?:(?:[Cc]ama\s*|C)(\d+[a-z]?)|([A-Z]{2,4}))(?![\p{L}\d])/gu;
  const found: { bed?: string; sigla?: string; start: number; end: number }[] = [];
  for (const m of text.matchAll(re)) {
    if (m[2] && (NOT_PATIENT.test(m[2]) || findStudies(m[2]).length || /^(VO|IV|IM|SC|PO|UCI|HB|HTA|DM|ICC|IRA|IVU|EPOC|ERC)$/.test(m[2]))) continue;
    found.push({ bed: m[1], sigla: m[2], start: m.index!, end: m.index! + m[0].length });
  }
  const group = (pick: (f: (typeof found)[number]) => string | undefined) => {
    const xs = found.filter((f) => pick(f));
    if (!xs.length) return [];
    const out = [xs.at(-1)!];
    for (let k = xs.length - 2; k >= 0; k--) {
      const gap = text.slice(xs[k]!.end, out[0]!.start);
      if (!/^\s*(?:cama\s*\d+[a-z]?)?\s*(?:,|y|e|\/)?\s*(?:cama\s*\d+[a-z]?)?\s*$/i.test(gap)) break;
      out.unshift(xs[k]!);
    }
    return out.map((f) => pick(f)!);
  };
  return { beds: group((f) => f.bed), siglas: group((f) => f.sigla) };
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
