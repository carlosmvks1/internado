/**
 * Fidelidad de cada pieza respecto de la nota, mirada en su cláusula (v0.5.3).
 *
 * Principios (docs/v0.5-expediente.md §5e):
 * - Nada se sustituye: si la certeza, la negación, la condición o el plazo de una pieza no coinciden
 *   con su cláusula, la pieza conserva lo que propuso la IA y queda bloqueada con la frase original.
 * - Tres clases de problema: «incorrecta» (la cláusula dice otra cosa), «ambigua» (la cláusula admite
 *   más de una lectura) y «sin respaldo» (no se encontró la frase que la sostiene).
 * - Las comparaciones admiten paráfrasis: raíces de palabras, sinónimos de dirección (">", «mayor de»,
 *   «superior a») y números; no se exige el mismo texto.
 */
import type { Piece } from "./schema";
import { normalized, orderVerb, stem, studyOf, verbClassOf, type VerbClass } from "./terms";

export type ProblemClass = "incorrecta" | "ambigua" | "sin_respaldo";
/** Campo de la pieza al que se refiere una contradicción explícita (se resuelve eligiendo ese campo). */
export type ProblemField = "certeza" | "texto" | "plazo" | "vigencia";
export interface Problem {
  cls: ProblemClass;
  text: string;
  /** Solo en «incorrecta»: el campo que contradice la nota (por defecto, el texto). */
  field?: ProblemField;
  /** Solo en «incorrecta»: lo que dice la nota para ese campo, si se puede usar tal cual. */
  said?: string;
}

/** Pacientes registrados (siglas y camas de los ingresos activos), para no confundirlos con abreviaturas. */
export interface KnownPatients {
  siglas: string[];
  beds: string[];
}

// ───────────── Cláusulas ─────────────

export interface Clause {
  text: string;
  start: number;
  end: number;
}

/** Minúsculas y sin tildes, conservando la longitud (para ubicar una frase en la nota). */
function fold(s: string): string {
  let out = "";
  for (const ch of s) out += (ch.normalize("NFD")[0] ?? ch).toLowerCase();
  return out;
}

const CONDITION_START = /^(?:solo\s+)?(?:si|cuando|en\s+caso\s+de|salvo\s+que|siempre\s+que|seg[uú]n)\b/iu;

/**
 * Cláusulas de una nota: oraciones, separadas además por comas, «:» de etiqueta y «y/e/pero» seguidos
 * de un infinitivo («tomar BH y avisar si…»). Una subordinada condicional que abre con «si …,» queda
 * unida a la cláusula que gobierna.
 */
export function clauses(note: string): Clause[] {
  const cuts: number[] = [0];
  const re = /[.;!?\n](?!\d)|,\s*|:(?!\d)|\s+(?:y|e|pero|luego)\s+(?=[\p{L}]+(?:ar|er|ir)(?:lo|la|los|las|le|les|se)?\b)/giu;
  for (const m of note.matchAll(re)) {
    // «Dr.», «c/6h», decimales: el punto pegado a una abreviatura corta no corta la oración.
    if (m[0] === "." && /(?:^|\s)(?:dr|dra|lic|sr|sra|no)$/i.test(note.slice(Math.max(0, m.index! - 4), m.index!))) continue;
    cuts.push(m.index!, m.index! + m[0].length);
  }
  cuts.push(note.length);
  const raw: Clause[] = [];
  for (let i = 0; i + 1 < cuts.length; i += 2) {
    const start = cuts[i]!;
    const end = cuts[i + 1]!;
    const text = note.slice(start, end);
    const lead = text.length - text.trimStart().length;
    if (text.trim()) raw.push({ text: text.trim(), start: start + lead, end: start + lead + text.trim().length });
  }
  const out: Clause[] = [];
  for (const c of raw) {
    const prev = out.at(-1);
    if (prev && CONDITION_START.test(prev.text) && !/[.;!?\n]/.test(note.slice(prev.end, c.start))) {
      out[out.length - 1] = { text: note.slice(prev.start, c.end), start: prev.start, end: c.end };
    } else out.push(c);
  }
  return out;
}

const STOP = new Set(
  "de del la el los las un una unos unas y o a al en con por para que se le lo su sus es esta este ya hoy dr dra paciente pte".split(" "),
);
/** Raíces de las palabras con contenido. */
export function contentStems(s: string): string[] {
  return normalized(s)
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (/^\d/.test(w) ? w : w.slice(0, 4)));
}

/**
 * Cláusula (o cláusulas contiguas) de la nota que contiene la frase de la pieza. Si la frase no está
 * tal cual, la cláusula con más raíces en común (al menos 60 %), solo si es una. null = sin ubicar.
 */
export function pieceClause(note: string, p: Pick<Piece, "quote" | "text">): { text: string; how: "literal" | "aproximada" } | null {
  const cs = clauses(note);
  if (!cs.length) return null;
  const q = (p.quote ?? "").trim().replace(/[.;,]+$/, "");
  if (q) {
    const at = fold(note).indexOf(fold(q));
    if (at >= 0) {
      const end = at + q.length;
      const hit = cs.filter((c) => c.start < end && c.end > at);
      if (hit.length) return { text: note.slice(hit[0]!.start, hit.at(-1)!.end), how: "literal" };
    }
  }
  const want = [...new Set(contentStems(q || p.text))];
  if (!want.length) return null;
  const scored = cs.map((c) => {
    const have = new Set(contentStems(c.text));
    return { c, n: want.filter((w) => have.has(w)).length };
  });
  const best = Math.max(...scored.map((x) => x.n));
  const top = scored.filter((x) => x.n === best);
  if (best === 0 || best / want.length < 0.6 || top.length > 1) return null;
  return { text: top[0]!.c.text, how: "aproximada" };
}

// ───────────── Certeza ─────────────

export type Certainty = "sospecha" | "probable" | "confirmada" | "descartada";
type Marker = Certainty | "no_confirmada";

const CERTAINTY_MARKERS: [Marker, RegExp][] = [
  // Primero las negadas: «no se descarta» mantiene la sospecha; «no se confirma» no dice qué es.
  ["sospecha", /\b(?:no\s+(?:se\s+)?(?:descarta|descartad[oa]s?|puede\s+descartar)|sin\s+descartar)\b/giu],
  ["no_confirmada", /\b(?:no\s+(?:se\s+)?(?:confirma|confirmad[oa]s?|confirm[oó])|sin\s+confirmar)\b/giu],
  ["descartada", /\b(?:descartad[oa]s?|(?:se\s+)?descart[oó])\b/giu],
  ["confirmada", /\b(?:confirmad[oa]s?|(?:se\s+)?confirm[oó]|confirma)\b/giu],
  ["probable", /\b(?:probable|probablemente)\b/giu],
  ["sospecha", /\b(?:sospech\p{L}*|posible|posiblemente|d\/c|descartar|impresi[oó]n\s+de|se\s+plantea|plantea)\b/giu],
];

/** Marcadores de certeza de una cláusula con su posición (en palabras). */
function certaintyMarkers(clause: string): { m: Marker; at: number }[] {
  const found: { m: Marker; start: number; end: number }[] = [];
  const f = fold(clause);
  for (const [m, re] of CERTAINTY_MARKERS) {
    for (const x of f.matchAll(new RegExp(re.source, re.flags))) {
      const start = x.index!;
      const end = start + x[0].length;
      if (found.some((y) => start < y.end && end > y.start)) continue; // ya cubierto por una negada
      found.push({ m, start, end });
    }
  }
  const words = (i: number) => f.slice(0, i).split(/\s+/).filter(Boolean).length;
  return found.map((x) => ({ m: x.m, at: words(x.start) }));
}

/**
 * Certeza de una impresión frente a su cláusula. No cambia nada: devuelve el problema, si lo hay.
 * Con varios marcadores en la cláusula vale el más cercano al diagnóstico (a 3 palabras o menos).
 */
export function certaintyProblem(clause: string | null, proposed: Certainty, dx: string): Problem | null {
  if (clause === null) {
    if (proposed === "sospecha") return null;
    return { cls: "sin_respaldo", text: `La IA la propuso como «${proposed}» y no encontré la frase de la nota que lo diga.` };
  }
  const ms = certaintyMarkers(clause);
  if (!ms.length) {
    if (proposed === "sospecha") return null;
    return { cls: "sin_respaldo", text: `La IA la propuso como «${proposed}», pero «${clause}» no dice esa certeza.` };
  }
  let relevant = [...new Set(ms.map((x) => x.m))];
  if (relevant.length > 1) {
    const dxStems = new Set(contentStems(dx));
    const ws = fold(clause).split(/\s+/).filter(Boolean);
    const dxAt = ws.map((w, i) => (dxStems.has(normalized(w).slice(0, 4)) ? i : -1)).filter((i) => i >= 0);
    if (dxAt.length) {
      const dist = (at: number) => Math.min(...dxAt.map((d) => (at >= d ? at - d - 1 : d - at - 1)));
      const best = Math.min(...ms.map((x) => dist(x.at)));
      const near = [...new Set(ms.filter((x) => dist(x.at) === best).map((x) => x.m))];
      if (best <= 3 && near.length === 1) relevant = near;
    }
  }
  if (relevant.length > 1)
    return { cls: "ambigua", text: `«${clause}» tiene más de una certeza (${relevant.join(", ")}); la IA la propuso como «${proposed}».` };
  const said = relevant[0]!;
  if (said === proposed) return null;
  if (said === "no_confirmada")
    return proposed === "confirmada"
      ? { cls: "incorrecta", field: "certeza", said: "no confirmada", text: `La nota dice «${clause}» (no confirmada) y la IA la propuso como «confirmada».` }
      : { cls: "ambigua", text: `«${clause}» dice que no se confirmó, sin decir si sigue en sospecha o se descartó; la IA la propuso como «${proposed}».` };
  return { cls: "incorrecta", field: "certeza", said, text: `La nota dice «${clause}» (${said}) y la IA la propuso como «${proposed}».` };
}

/** Certeza de un dato clínico escrito como «X confirmada»: solo si la cláusula la respalda sin ambigüedad. */
export function supportsCertainty(clause: string | null, c: Certainty, dx: string): boolean {
  return clause !== null && certaintyProblem(clause, c, dx) === null;
}

// ───────────── Negación ─────────────

const NEG = /(?<![\p{L}])(?:no|sin|niega|ausencia\s+de|ya\s+no|cancelar|suspender|cancelad[oa]|negativ[oa]\s+para)\s+((?:(?:es|era|hay|presenta|pedir|solicitar|hacer|mandar|tomar|repetir|hace\s+falta|el|la|los|las|un|una|a|al|de|por\s+ahora|datos\s+de|signos\s+de)\s+){0,3})([\p{L}\d][\p{L}\d-]*)/giu;
const NEGATED_IN_TEXT = /(?<![\p{L}])(?:no|sin|niega|negad[oa]|ausencia|ausente|negativ[oa]|descart\p{L}*|suspend\p{L}*|cancel\p{L}*|retirar|retiro)(?![\p{L}])/iu;

/** Palabras negadas en la cláusula que la pieza afirma sin negación. */
export function negationProblem(clause: string | null, p: Pick<Piece, "text" | "kind">): Problem | null {
  if (clause === null || NEGATED_IN_TEXT.test(p.text)) return null;
  const mine = new Set(contentStems(p.text));
  for (const m of clause.matchAll(NEG)) {
    // «sin fiebre ni tos»: la negación alcanza a lo coordinado con «ni» (v0.5.5).
    const rest = clause.slice(m.index! + m[0].length).split(/(?<![\p{L}])(?:con|y|e|pero|aunque)(?![\p{L}])|[.;:]/u)[0] ?? "";
    const coordinated = [...rest.matchAll(/(?<![\p{L}])ni\s+(?:(?:el|la|los|las|un|una|de)\s+)?([\p{L}\d][\p{L}\d-]*)/giu)].map((x) => x[1]!);
    for (const raw of [m[2]!, ...coordinated]) {
      const w = normalized(raw);
      if (w.length < 2) continue;
      if (mine.has(/^\d/.test(w) ? w : w.slice(0, 4)) || [...mine].some((x) => stem(x) === stem(w))) {
        const said = raw === m[2] ? m[0].trim() : `${m[0].trim()}${rest.slice(0, rest.indexOf(raw) + raw.length)}`;
        return { cls: "incorrecta", text: `La nota dice «${said}» y la pieza dice «${p.text}» sin la negación.` };
      }
    }
  }
  return null;
}

/** Revocaciones: «no es Rx», «ya no», «no pedir», «cancelar», «suspender», «en vez de». Valen para toda la nota. */
const REVOKE = /(?<![\p{L}])(?:no\s+(?:es|era|pedir|solicitar|hacer|mandar|tomar|repetir|hace\s+falta|va)|ya\s+no|cancelar|suspender|cancelad[oa]|suspendid[oa]|en\s+vez\s+de|en\s+lugar\s+de)\s+((?:(?:el|la|los|las|un|una|a|al|de|por\s+ahora)\s+){0,3})([\p{L}\d][\p{L}\d-]*)/giu;

/**
 * Una tarea que otra parte de la nota revoca o corrige («corrección: no es Rx, es USG»).
 * incorrecta si la revocación viene después de la frase de la pieza; ambigua si no se sabe el orden.
 */
export function revocationProblem(note: string, clause: string | null, p: Pick<Piece, "text" | "kind">): Problem | null {
  if ((p.kind !== "encargo" && p.kind !== "indicacion") || NEGATED_IN_TEXT.test(p.text)) return null;
  const mine = contentStems(p.text).filter((w) => !orderVerb(w));
  const clauseAt = clause ? note.indexOf(clause) : -1;
  for (const m of note.matchAll(REVOKE)) {
    if (clause && clauseAt >= 0 && m.index! >= clauseAt && m.index! < clauseAt + clause.length) continue; // la propia cláusula: negationProblem
    const w = normalized(m[2]!);
    if (w.length < 2 || !mine.some((x) => x === (/^\d/.test(w) ? w : w.slice(0, 4)) || stem(x) === stem(w))) continue;
    if (clauseAt >= 0 && m.index! > clauseAt)
      return { cls: "incorrecta", field: "vigencia", text: `Después, la nota dice «${m[0].trim()}»: revisá si esta tarea sigue vigente.` };
    return { cls: "ambigua", text: `La nota también dice «${m[0].trim()}»: revisá si esta tarea sigue vigente.` };
  }
  return null;
}

// ───────────── Carácter tentativo ─────────────

const TENTATIVE_VERB = /(?<![\p{L}])(?<!para\s)(valorar|considerar|evaluar\s+(?:si|la\s+posibilidad)|plantear|pensar\s+en)(?![\p{L}])/iu;
const TENTATIVE_IN_TEXT = /(?<![\p{L}])(valorar|considerar|evaluar|plantear|posible|posiblemente|eventual|de\s+ser\s+necesario|si\s+es\s+necesario|seg[uú]n)(?![\p{L}])/iu;

/** Una posibilidad («valorar alta», «posible cambio de antibiótico») convertida en orden directa. */
export function tentativeProblem(clause: string | null, p: Pick<Piece, "text" | "kind">): Problem | null {
  if (clause === null || (p.kind !== "encargo" && p.kind !== "indicacion") || TENTATIVE_IN_TEXT.test(p.text)) return null;
  const verb = TENTATIVE_VERB.exec(clause);
  if (verb) return { cls: "incorrecta", text: `La nota dice «${clause}»: es una posibilidad («${verb[1]}»), no una orden.` };
  // «posible X»: solo si X es el objeto de la acción (no el diagnóstico que la motiva).
  // «posible egreso» y «dar alta» son la misma decisión (v0.5.5).
  const same = (w: string) => (w === "egre" ? "alta" : w);
  const mine = new Set(contentStems(p.text).filter((w) => !orderVerb(w)).map(same));
  for (const m of clause.matchAll(/(?<![\p{L}])posibl(?:e|emente)\s+((?:[\p{L}\d]+\s+){0,2}[\p{L}\d]+)/giu)) {
    if (contentStems(m[1]!).some((w) => mine.has(same(w))))
      return { cls: "incorrecta", text: `La nota dice «${m[0]}»: es una posibilidad, no una orden.` };
  }
  return null;
}

// ───────────── Acción: verbo operativo y destino ─────────────

/** Lugares a los que va o de donde sale un encargo: «en farmacia», «a micro», «al laboratorio». */
const DESTINATION =
  /(?<![\p{L}])(?:en\s+(?:la|el)|en|a\s+la|al|a|del|de\s+la|desde)\s+(farmacia|laboratorio|lab|micro(?:biolog[ií]a)?|patolog[ií]a|banco\s+de\s+sangre|rayos\s*x|radiolog[ií]a|imagenolog[ií]a|imagen(?:es)?|archivo|admisi[oó]n|trabajo\s+social|emergencia|quir[oó]fano|uci|bodega|caja|almac[eé]n|central\s+de\s+equipos)(?![\p{L}])/iu;

/**
 * Clases de verbo compatibles, de la nota a la tarea: ir a buscar algo es conseguirlo; y «tomar
 * hemocultivo» incluye pedirlo, así que «Solicitar hemocultivo» no cambia la acción, solo la acorta
 * (queda un aviso, actionNarrowing). Al revés no: «solicitar EGO» no es «Realizar EGO» (v0.5.5).
 */
function sameAction(note: VerbClass, task: VerbClass): boolean {
  if (note === task) return true;
  const pair = new Set([note, task]);
  if (pair.has("conseguir") && pair.has("reclamar")) return true;
  return note === "realizar" && task === "pedir";
}

/** Aviso (no bloqueo) cuando la nota dice «tomar/hacer» y la tarea solo «solicitar». */
export function actionNarrowing(clause: string | null, p: Pick<Piece, "text" | "kind">): string | null {
  if (clause === null || p.kind !== "encargo") return null;
  const mine = orderVerb(p.text);
  const verbs = clauseVerbs(clause);
  if (mine?.cls !== "pedir" || !verbs.length || verbs.some((v) => v.cls === "pedir") || !verbs.some((v) => v.cls === "realizar")) return null;
  return `la nota dice «${verbs.find((v) => v.cls === "realizar")!.verb}» y la tarea dice «${mine.verb}»: revisá si hay que hacerlo o solo pedirlo.`;
}

/** Verbos de la tabla que aparecen como infinitivo en la cláusula, sin los tentativos («valorar»). */
function clauseVerbs(clause: string): { verb: string; cls: VerbClass }[] {
  return fold(clause)
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .flatMap((w) => {
      const cls = verbClassOf(w);
      return cls && cls !== "otro" ? [{ verb: w, cls }] : [];
    });
}

/**
 * Un encargo debe hacer lo que dice su frase: «Conseguir furosemida en farmacia» no es «Solicitar
 * furosemida». Se compara la clase del verbo (pedir, reclamar, llevar, avisar, conseguir), así que
 * las paráfrasis («pedir» = «solicitar», «buscar» = «recoger») no cuentan; y si la frase dice adónde
 * o de dónde, la tarea tiene que decirlo.
 */
export function actionProblem(clause: string | null, p: Pick<Piece, "text" | "kind">): Problem | null {
  if (clause === null || p.kind !== "encargo") return null;
  const said = clause.trim().replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase("es"));
  const mine = orderVerb(p.text);
  if (mine && mine.cls !== "otro") {
    const verbs = clauseVerbs(clause);
    if (verbs.length && !verbs.some((v) => sameAction(v.cls, mine.cls))) {
      const v = verbs[0]!;
      return { cls: "incorrecta", field: "texto", said, text: `La nota dice «${v.verb}» («${clause.trim()}») y la tarea dice «${mine.verb}»: no es la misma acción.` };
    }
  }
  // El destino importa al ir a buscar, conseguir o llevar algo; en «pedir X al laboratorio» va implícito.
  const dest = DESTINATION.exec(clause);
  const moves = [mine?.cls, ...clauseVerbs(clause).map((v) => v.cls)].some((c) => c === "conseguir" || c === "llevar" || c === "reclamar");
  if (dest && moves) {
    const place = contentStems(dest[1]!);
    const text = new Set(contentStems(p.text));
    if (place.length && !place.some((w) => text.has(w)))
      return { cls: "incorrecta", field: "texto", said, text: `La nota dice «${dest[0].trim()}» y la tarea no dice dónde («${p.text}»).` };
  }
  return null;
}

// ───────────── Condiciones ─────────────

type Direction = "mayor" | "mayor_igual" | "menor" | "menor_igual";
export interface ConditionSig {
  numbers: string[];
  directions: Direction[];
  stems: string[];
}

const COND = /(?<![\p{L}])(?:solo\s+)?(?:si|cuando|en\s+caso\s+de(?:\s+que)?|salvo\s+que|siempre\s+que|seg[uú]n|ante)(?![\p{L}])([^.;\n]*)/iu;
const DIRECTIONS: [Direction, RegExp][] = [
  ["mayor_igual", /≥|>=|mayor\s+o\s+igual|igual\s+o\s+mayor|al\s+menos/giu],
  ["menor_igual", /≤|<=|menor\s+o\s+igual|igual\s+o\s+menor|como\s+m[aá]ximo/giu],
  ["mayor", />|mayor(?:es)?\s+(?:de|a|que)|superior(?:es)?\s+a|m[aá]s\s+de|arriba\s+de|por\s+encima\s+de|sube\s+de|pasa\s+de/giu],
  ["menor", /<|menor(?:es)?\s+(?:de|a|que)|inferior(?:es)?\s+a|menos\s+de|debajo\s+de|por\s+debajo\s+de|baja\s+de/giu],
];

/** Condición de un texto: números, dirección de la comparación y raíces de lo que se compara. */
export function conditionOf(text: string): ConditionSig | null {
  const m = COND.exec(text);
  if (!m) return null;
  let rest = m[1] ?? "";
  const directions: Direction[] = [];
  for (const [d, re] of DIRECTIONS) {
    if (new RegExp(re.source, re.flags).test(rest)) directions.push(d);
    rest = rest.replace(new RegExp(re.source, re.flags), " ");
  }
  // Solo números sueltos: «R1», «C4» no son umbrales.
  const numbers = [...(m[1] ?? "").matchAll(/(?<![\p{L}\d.,])\d+(?:[.,]\d+)?(?![\p{L}\d])/gu)].map((x) => x[0].replace(",", ".")).sort();
  return { numbers, directions: directions.sort(), stems: contentStems(rest).filter((w) => !/^\d/.test(w)) };
}

export function conditionKey(text: string): string {
  const c = conditionOf(text);
  return c ? `${c.numbers.join(",")}|${c.directions.join(",")}` : "";
}

/** Condición perdida, agregada o distinta (número o dirección) entre la cláusula y la pieza. */
export function conditionProblem(clause: string | null, p: Pick<Piece, "text" | "kind">): Problem | null {
  if (clause === null || (p.kind !== "encargo" && p.kind !== "indicacion")) return null;
  const a = conditionOf(clause);
  const b = conditionOf(p.text);
  if (!a && !b) return null;
  if (a && !b) return { cls: "incorrecta", text: `La nota pone una condición («${clause}») que la pieza no tiene.` };
  if (!a && b) return { cls: "incorrecta", text: `La pieza agrega una condición que no está en la nota («${clause}»).` };
  if (a!.numbers.join() !== b!.numbers.join() || a!.directions.join() !== b!.directions.join())
    return { cls: "incorrecta", text: `La condición de la pieza no coincide con la nota («${clause}»): revisá el umbral y si es mayor o menor.` };
  if (a!.stems.length && b!.stems.length && !a!.stems.some((w) => b!.stems.includes(w)) && !a!.numbers.length)
    return { cls: "ambigua", text: `La condición de la pieza está redactada distinto de la nota («${clause}»); confirmá que es la misma.` };
  return null;
}

// ───────────── Plazo de día ─────────────

/** «mañana» como día (no «esta mañana», «por la mañana»). */
const TOMORROW = /(?<![\p{L}])(?<!(?:la|esta|cada|en\s+la|por\s+la|de\s+la)\s)(pasado\s+)?mañana(?![\p{L}])/iu;

const DAY_WORD = /(?<![\p{L}])(?:hoy|mañana|pasado\s+mañana|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)(?![\p{L}])/iu;

/**
 * Parte de una enumeración («TAC mañana y BH hoy») a la que se aplica un «mañana». En la parte de la
 * pieza, sí; al principio o al final de la cláusula, a todas las partes que no tengan su propio día.
 */
function dayScope(clause: string, p: Pick<Piece, "text" | "quote">): string {
  const parts = clause.split(/\s+(?:y|e)\s+/iu);
  if (parts.length < 2) return clause;
  const q = fold((p.quote ?? "").trim());
  let mine = q ? parts.findIndex((x) => fold(x).includes(q) || q.includes(fold(x).trim())) : -1;
  if (mine < 0) {
    const want = new Set(contentStems(p.quote ?? p.text));
    const score = parts.map((x) => contentStems(x).filter((w) => want.has(w)).length);
    const best = Math.max(...score);
    mine = best > 0 && score.filter((x) => x === best).length === 1 ? score.indexOf(best) : -1;
  }
  if (mine < 0) return clause; // no se sabe: se mira toda la cláusula (conservador)
  if (DAY_WORD.test(parts[mine]!)) return parts[mine]!;
  const first = TOMORROW.exec(parts[0]!);
  const last = TOMORROW.exec(parts.at(-1)!);
  if (first && first.index === parts[0]!.search(/\S/)) return `${first[0]} ${parts[mine]}`;
  if (last && parts.at(-1)!.trimEnd().endsWith(last[0])) return `${parts[mine]} ${last[0]}`;
  return parts[mine]!;
}

export function dayProblem(clause: string | null, p: Pick<Piece, "text" | "kind" | "due_text" | "quote">): Problem | null {
  if (clause === null || p.kind !== "encargo") return null;
  clause = dayScope(clause, p);
  const inClause = TOMORROW.exec(clause);
  const inPiece = TOMORROW.test(`${p.text} ${p.due_text ?? ""}`);
  if (inClause && !inPiece) return { cls: "incorrecta", field: "plazo", text: `La nota dice «${inClause[0]}» y la tarea quedó sin ese plazo.` };
  if (!inClause && inPiece) return { cls: "incorrecta", field: "plazo", text: `La tarea dice «mañana», pero su frase en la nota no («${clause}»).` };
  return null;
}

// ───────────── Pacientes en la nota ─────────────

/** Abreviaturas clínicas que nunca son un paciente, salvo que esas siglas estén registradas. */
const CLINICAL_ABBREV =
  /^(?:IC|RX|USG|BH|EGO|SV|QS|PFH|HMG|TAC|ECG|PX|EL|LA|LO|LE|UN|DR|SE|YA|NO|SI|HOY|VO|IV|IM|SC|PO|UCI|HB|HTA|DM|ICC|IRA|IVU|EPOC|ERC|TEP|TVP|ACV|IAM|NAC|SDRA|IRC|ERGE|HDA|HDB|FA|SCA|ITU|BNP|PCR|VIH|TB|LES|AR|CA|CX|PO2|SO2|FC|FR|TA|PA|GCS|NPO|IOT|VM|SNG|PVC|CVC|DX|TX|HX|RN|AB|OK)$/i;

export interface Label {
  bed?: string;
  sigla?: string;
  start: number;
  end: number;
}

/**
 * Identificadores de paciente de una nota. «cama N» siempre. «C5» y siglas («ABC») cuando están
 * registrados o cuando están en posición de etiqueta: al empezar una oración y seguidos de «:», de
 * otro identificador o de una acción («C5 reclamar…»), o en una lista «ABC y DEF:». Así un paciente
 * nuevo («JKL: …») se reconoce aunque no tenga ficha, y «TEP», «C3 bajo» no se toman por pacientes.
 */
export function patientLabels(note: string, known?: KnownPatients): Label[] {
  const re = /(?<![\p{L}\d])(?:(cama)\s*(\d+[a-z]?)|C(\d+[a-z]?)|([A-ZÑ]{2,4}))(?![\p{L}\d])/giu;
  const knownSiglas = new Set((known?.siglas ?? []).map((s) => s.toUpperCase()));
  const knownBeds = new Set((known?.beds ?? []).map((b) => b.toLowerCase()));
  const out: Label[] = [];
  for (const m of note.matchAll(re)) {
    const start = m.index!;
    const end = start + m[0].length;
    const before = note.slice(0, start);
    const after = note.slice(end);
    const atStart = /(?:^|[.;\n]|:\s|,\s*|\s(?:y|e)\s|cama\s*\d+[a-z]?\s|(?<![\p{L}\d])C\d+[a-z]?\s)\s*(?:(?:solo|sólo|para|en)\s+)?$/iu.test(before);
    const listNext = /^\s*(?:,|y|e|\/)\s*(?:cama\s*\d|C\d|[A-ZÑ]{2,4}(?![\p{L}]))/u.test(after);
    const labelNext = /^\s*(?::|cama\s*\d|[A-ZÑ]{2,4}\s*:|\(|-\s)/u.test(after) || listNext;
    const actionNext = orderVerb(normalized(after).split(" ")[0] ?? "") !== null;
    if (m[1]) {
      out.push({ bed: m[2]!, start, end });
    } else if (m[3] !== undefined) {
      if (!/^C/.test(m[0])) continue; // «c6h» (cada 6 h) no es una cama
      const registered = knownBeds.has(m[3].toLowerCase()) || knownBeds.has(`c${m[3]}`.toLowerCase());
      if (atStart && (labelNext || actionNext || (registered && /^\s+[A-ZÑ]{2,4}(?![\p{L}])/u.test(after)))) out.push({ bed: m[3], start, end });
    } else {
      const s = m[4]!;
      if (s !== s.toUpperCase()) continue;
      const registered = knownSiglas.has(s);
      if (registered || (!CLINICAL_ABBREV.test(s) && !studyOf(s).key && atStart && labelNext)) out.push({ sigla: s, start, end });
    }
  }
  return out;
}

/** Últimos pacientes nombrados antes de una posición: el grupo «ABC y DEF» o «cama 1 ABC» cuenta entero. */
export function labelsBefore(note: string, pos: number, known?: KnownPatients): { beds: string[]; siglas: string[] } {
  const found = patientLabels(note, known).filter((l) => l.end <= pos);
  if (!found.length) return { beds: [], siglas: [] };
  const group = [found.at(-1)!];
  for (let k = found.length - 2; k >= 0; k--) {
    const gap = note.slice(found[k]!.end, group[0]!.start);
    if (!/^\s*(?:,|y|e|\/|·|-)?\s*$/i.test(gap)) break;
    group.unshift(found[k]!);
  }
  return { beds: group.flatMap((l) => (l.bed ? [l.bed] : [])), siglas: group.flatMap((l) => (l.sigla ? [l.sigla] : [])) };
}

/**
 * Tramos de una nota con varios pacientes: cada uno desde su identificador hasta el siguiente.
 * Solo si la nota nombra al menos dos pacientes (camas o siglas) en posición de etiqueta.
 */
export function patientSegments(note: string, known?: KnownPatients): { label: string; body: string; start: number; end: number }[] {
  const ls = patientLabels(note, known);
  // Etiquetas contiguas («cama 1 ABC», «ABC y DEF») forman un solo grupo.
  const groups: Label[][] = [];
  for (const l of ls) {
    const last = groups.at(-1)?.at(-1);
    if (last && /^\s*(?:,|y|e|\/|·|-)?\s*$/i.test(note.slice(last.end, l.start))) groups.at(-1)!.push(l);
    else groups.push([l]);
  }
  if (groups.length < 2) return [];
  return groups.map((g, i) => {
    const start = g[0]!.start;
    const end = groups[i + 1]?.[0]!.start ?? note.length;
    const label = note.slice(start, g.at(-1)!.end);
    const body = note.slice(g.at(-1)!.end, end).replace(/^\s*[:,-]?\s*/, "").replace(/[\s.;,]+$/, "");
    return { label, body, start, end };
  });
}

// ───────────── Valores (v0.5.5) ─────────────
// Un valor es un número con su operador («<0.01», «mayor de 250»), su unidad («40 mg»), el dato al que
// pertenece («creatinina») y su momento («ayer», «hoy»). Se compara todo eso, no solo el número.

export interface Measure {
  num: string;
  op: string;
  unit: string;
  /** Raíz del dato al que pertenece (la palabra anterior que no es momento, unidad ni enlace). */
  analyte: string | null;
  /** Momento más cercano sin cruzar otro valor («ayer», «hoy», «ingreso»…). */
  when: string | null;
}

const OP_WORDS: [RegExp, string][] = [
  [/^(?:<=|≤|menor\s+o\s+igual\s+(?:a|de|que))$/iu, "≤"],
  [/^(?:>=|≥|mayor\s+o\s+igual\s+(?:a|de|que))$/iu, "≥"],
  [/^(?:<|menor(?:es)?\s+(?:de|a|que)|menos\s+de|inferior(?:es)?\s+a|por\s+debajo\s+de|debajo\s+de)$/iu, "<"],
  [/^(?:>|mayor(?:es)?\s+(?:de|a|que)|m[aá]s\s+de|superior(?:es)?\s+a|por\s+encima\s+de|arriba\s+de)$/iu, ">"],
];
const MEASURE = new RegExp(
  String.raw`(<=|>=|≤|≥|<|>|menor\s+o\s+igual\s+(?:a|de|que)|mayor\s+o\s+igual\s+(?:a|de|que)|menor(?:es)?\s+(?:de|a|que)|mayor(?:es)?\s+(?:de|a|que)|menos\s+de|m[aá]s\s+de|inferior(?:es)?\s+a|superior(?:es)?\s+a|por\s+debajo\s+de|debajo\s+de|por\s+encima\s+de|arriba\s+de)?\s*` +
    String.raw`(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)(?![\d])(?:\s*(mg\/dl|mmol\/l|meq\/l|mg|mcg|µg|ug|g|kg|ml|dl|l|mmol|meq|%|ui|u|mm3|mmhg|mm|cm|lpm|rpm|hrs?|h|min|x)(?![\p{L}]))?`,
  "giu",
);
const VALUE_TEMPORAL = new Set("ayer anteayer antier hoy manana previo previa actual inicial ingreso control basal anterior reciente ultimo ultima admision".split(" "));
const VALUE_SKIP = new Set("de del el la los las y e o a en con por para que se su sus es fue esta era un una al c cada".split(" "));
const UNIT_WORDS = new Set("mg mcg ug g kg ml dl l mmol meq ui u mm3 mmhg mm cm lpm rpm h hr hrs min x iv vo im sc".split(" "));

/** Oculta lo que no es un valor del paciente (horas, «cama 2», números pegados a letras) sin mover posiciones. */
function maskNonValues(text: string): string {
  const blank = (m: string) => " ".repeat(m.length);
  return text.replace(/\b\d{1,2}:\d{2}\b/g, blank).replace(/(?<![\p{L}])cama\s*\d+[a-z]?/giu, blank);
}

/** Valores de un texto, en orden, con operador, unidad, dato y momento. */
export function measures(text: string): Measure[] {
  const masked = maskNonValues(text);
  type Tok = { m?: Measure; w?: string };
  const toks: Tok[] = [];
  let last = 0;
  const words = (s: string) => {
    for (const w of fold(s).match(/[\p{L}]+/gu) ?? []) toks.push({ w });
  };
  for (const m of masked.matchAll(MEASURE)) {
    words(masked.slice(last, m.index!));
    const opRaw = (m[1] ?? "").replace(/\s+/g, " ").trim();
    const op = opRaw ? (OP_WORDS.find(([re]) => re.test(opRaw))?.[1] ?? opRaw) : "";
    toks.push({ m: { num: m[2]!.replace(",", "."), op, unit: normalized(m[3] ?? "").replace(/^hrs?$/, "h"), analyte: null, when: null } });
    last = m.index! + m[0].length;
  }
  words(masked.slice(last));
  const idx = toks.flatMap((t, i) => (t.m ? [i] : []));
  let prevAnalyte: string | null = null;
  idx.forEach((i, k) => {
    const from = k ? idx[k - 1]! + 1 : 0;
    const to = idx[k + 1] ?? toks.length;
    let analyte: string | null = null;
    for (let j = i - 1; j >= from; j--) {
      const w = toks[j]!.w!;
      if (VALUE_TEMPORAL.has(w) || VALUE_SKIP.has(w) || UNIT_WORDS.has(w) || /^(?:menor|mayor|menos|mas|inferior|superior|igual|debajo|encima|arriba)$/.test(w)) continue;
      analyte = w.slice(0, 4);
      break;
    }
    analyte ??= prevAnalyte;
    prevAnalyte = analyte;
    let when: string | null = null;
    let best = Infinity;
    for (let j = from; j < to; j++) {
      const w = toks[j]?.w;
      if (w && VALUE_TEMPORAL.has(w) && Math.abs(j - i) < best) {
        best = Math.abs(j - i);
        when = w;
      }
    }
    toks[i]!.m!.analyte = analyte;
    toks[i]!.m!.when = when;
  });
  return idx.map((i) => toks[i]!.m!);
}

/** Raíces de un texto, también de una letra («K», «Na»), para asociar valores con su dato. */
function valueStems(s: string): Set<string> {
  return new Set((fold(s).match(/[\p{L}]+/gu) ?? []).filter((w) => !VALUE_SKIP.has(w)).map((w) => w.slice(0, 4)));
}

/** Posición de la frase en la nota: literal (sin mayúsculas ni tildes, con signos), sin cortar un número. */
function literalAt(note: string, q: string): number {
  const fn = fold(note);
  const fq = fold(q);
  if (!fq) return -1;
  for (let at = fn.indexOf(fq); at >= 0; at = fn.indexOf(fq, at + 1)) {
    const before = fn.slice(Math.max(0, at - 2), at);
    const after = fn.slice(at + fq.length, at + fq.length + 2);
    if (/\d$|\d[.,]$/.test(before) && /^\d/.test(fq)) continue;
    if (/\d$/.test(fq) && /^(?:\d|[.,]\d)/.test(after)) continue;
    return at;
  }
  return -1;
}

/** Tramo del paciente que contiene la posición (toda la nota si nombra a uno solo). */
export function segmentAt(note: string, pos: number, known?: KnownPatients): { start: number; end: number } {
  const seg = patientSegments(note, known).find((s) => pos >= s.start && pos < s.end);
  return seg ? { start: seg.start, end: seg.end } : { start: 0, end: note.length };
}

const SENTENCE_END = /[.;!?\n](?!\d)/g;

export type ValueCheck = { restore: string; lost: string[] } | { problem: Problem } | null;

/**
 * Valores de una pieza frente a su frase en la nota.
 * - Solo se restaura sola si es inequívoco: la frase está tal cual en la nota, dentro del tramo de su
 *   paciente y de una oración, trae todos los valores de ese dato, no trae otros datos, y la pieza no
 *   tiene ningún número propio («Creatinina en disminución»).
 * - En cualquier otro caso con valores perdidos, cambiados (operador, unidad, momento) o inventados,
 *   la pieza queda en contradicción (texto): la decide el usuario.
 */
export function valueProblem(note: string, p: Pick<Piece, "text" | "quote">, known?: KnownPatients): ValueCheck {
  const mine = measures(p.text);
  const stems = valueStems(p.text);
  const q = (p.quote ?? "").trim().replace(/[.;,]+$/, "");
  const at = q ? literalAt(note, q) : -1;
  const cap = (s: string) => s.trim().replace(/[.;,:]+$/, "").replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase("es"));
  const fail = (text: string, said: string | null): ValueCheck => ({ problem: { cls: "incorrecta", field: "texto", text, ...(said ? { said } : {}) } });

  if (at < 0) {
    // Sin frase literal no se puede verificar ni restaurar: cifras de la cita o de la pieza que no coinciden piden decisión.
    const qm = measures(q);
    const all = measures(note).map((m) => m.num);
    const invented = mine.filter((m) => !all.includes(m.num));
    if (invented.length) return fail(`«${p.text}» tiene valores que no están en la nota (${invented.map((m) => m.num).join(", ")}).`, null);
    const lost = qm.filter((m) => !mine.some((x) => x.num === m.num));
    if (lost.length) return fail(`«${p.text}» perdió valores de la frase original (${lost.map((m) => m.op + m.num).join(", ")}); la cita «${q}» no está tal cual en la nota, así que no se puede restaurar.`, null);
    // La cita no trae cifras, pero la nota sí las da para ese dato: «Creatinina en descenso» sin 2.1 ni 1.6.
    const named = measures(note).filter((m) => m.analyte !== null && stems.has(m.analyte) && !mine.some((x) => x.num === m.num));
    if (named.length)
      return fail(`«${p.text}» no trae los valores que la nota da para ese dato (${[...new Set(named.map((m) => m.op + m.num))].join(", ")}); ${q ? `la cita «${q}» no está tal cual en la nota` : "no hay cita"}, así que no se puede restaurar.`, null);
    return null;
  }
  const seg = segmentAt(note, at, known);
  // Oración de la frase, dentro del tramo de su paciente.
  let sStart = seg.start;
  let sEnd = seg.end;
  for (const m of note.slice(seg.start, seg.end).matchAll(SENTENCE_END)) {
    const pos = seg.start + m.index!;
    if (pos < at) sStart = pos + 1;
    else {
      sEnd = pos;
      break;
    }
  }
  const qEnd = Math.min(at + q.length, sEnd);
  const truncated = qEnd < at + q.length;
  const fragment = note.slice(at, qEnd);
  const fm = measures(fragment);
  const cm = measures(note.slice(sStart, sEnd));
  // Desde la frase citada hasta el fin de la oración: lo que se ofrece como «Usar la frase de la nota».
  const tail = note.slice(at, sEnd);
  const segNums = measures(note.slice(seg.start, seg.end)).map((m) => m.num);
  const relevant = (m: Measure) => m.analyte !== null && stems.has(m.analyte);

  const invented = mine.filter((m) => !segNums.includes(m.num));
  if (invented.length) return fail(`«${p.text}» tiene valores que no están en la nota de este paciente (${invented.map((m) => m.num).join(", ")}).`, fm.length ? cap(fragment) : null);
  for (const m of mine) {
    const n = cm.find((x) => x.num === m.num && (!m.analyte || !x.analyte || x.analyte === m.analyte)) ?? cm.find((x) => x.num === m.num);
    if (!n) continue;
    if (n.op !== m.op) return fail(`La nota dice «${n.op}${n.num}» y la pieza «${m.op}${m.num}».`, cap(fragment));
    if (n.unit && n.unit !== m.unit) return fail(`La nota dice «${n.num} ${n.unit}» y la pieza «${m.num}${m.unit ? ` ${m.unit}` : ""}».`, cap(fragment));
    if (n.when && m.when && n.when !== m.when) return fail(`En la nota, ${n.num} es de «${n.when}» y en la pieza de «${m.when}».`, cap(fragment));
  }
  const lost = cm.filter((n) => relevant(n) && !mine.some((m) => m.num === n.num));
  const unattached = !mine.length && !cm.some(relevant) && fm.length > 0;
  if (!lost.length && !unattached) return null;
  const auto = !mine.length && !truncated && fm.length > 0 && fm.every(relevant) && lost.every((n) => fm.some((f) => f.num === n.num && f.analyte === n.analyte));
  if (auto) return { restore: cap(fragment), lost: lost.map((n) => n.num) };
  const tm = measures(tail);
  const said = tm.length && tm.every(relevant) && cm.filter(relevant).every((n) => tm.some((t) => t.num === n.num)) ? cap(tail) : null;
  const which = (lost.length ? lost : fm).map((m) => `${m.op}${m.num}${m.unit ? ` ${m.unit}` : ""}`).join(", ");
  return fail(`«${p.text}» no conserva los valores de la nota (${which}); la frase citada no permite restaurarlos sin ambigüedad.`, said);
}
