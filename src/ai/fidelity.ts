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
  /** Ingresos activos: qué siglas ocupan qué cama (v0.5.7). Resuelve «cama 1» ↔ «ABC» y la cama reutilizada. */
  pairs?: { sigla: string; bed: string | null }[];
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

/** Términos negados de un texto: «sin fiebre ni tos» → fiebre, tos (con la frase que los niega). */
function negatedTerms(text: string): { word: string; said: string }[] {
  const out: { word: string; said: string }[] = [];
  for (const m of text.matchAll(NEG)) {
    // «sin fiebre ni tos»: la negación alcanza a lo coordinado con «ni» (v0.5.5).
    const rest = text.slice(m.index! + m[0].length).split(/(?<![\p{L}])(?:con|y|e|pero|aunque)(?![\p{L}])|[.;:]/u)[0] ?? "";
    out.push({ word: m[2]!, said: m[0].trim() });
    for (const x of rest.matchAll(/(?<![\p{L}])ni\s+(?:(?:el|la|los|las|un|una|de)\s+)?([\p{L}\d][\p{L}\d-]*)/giu))
      out.push({ word: x[1]!, said: `${m[0].trim()}${rest.slice(0, x.index! + x[0].length)}` });
  }
  return out;
}

/**
 * Palabras negadas en la cláusula que la pieza nombra sin negarlas (v0.5.6: término por término; antes,
 * una pieza con alguna negación —«Sin fiebre, con tos»— no se revisaba).
 */
export function negationProblem(clause: string | null, p: Pick<Piece, "text" | "kind">): Problem | null {
  if (clause === null) return null;
  const own = negatedTerms(p.text);
  // Negación por otra palabra («descartada», «suspender», «negativo») sin «no/sin» que se pueda comparar
  // término por término: como antes, no se revisa.
  if (!own.length && NEGATED_IN_TEXT.test(p.text)) return null;
  const same = (a: string, b: string) => {
    const x = normalized(a);
    const y = normalized(b);
    return (/^\d/.test(x) ? x === y : x.slice(0, 4) === y.slice(0, 4)) || stem(x) === stem(y);
  };
  const mine = contentStems(p.text);
  for (const n of negatedTerms(clause)) {
    const w = normalized(n.word);
    if (w.length < 2) continue;
    const named = mine.some((x) => x === (/^\d/.test(w) ? w : w.slice(0, 4)) || stem(x) === stem(w));
    if (named && !own.some((o) => same(o.word, w)))
      return { cls: "incorrecta", text: `La nota dice «${n.said}» y la pieza dice «${p.text}» sin la negación.` };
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
 * Clases de verbo compatibles, de la nota a la tarea: ir a buscar algo es conseguirlo. Solicitar,
 * tomar/realizar, llevar, reclamar y revisar son etapas distintas (v0.5.6, decisión del usuario):
 * «tomar hemocultivo» no es «Solicitar hemocultivo», en ningún sentido.
 */
function sameAction(note: VerbClass, task: VerbClass): boolean {
  if (note === task) return true;
  const pair = new Set([note, task]);
  return pair.has("conseguir") && pair.has("reclamar");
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
  if (clause === null || (p.kind !== "encargo" && p.kind !== "indicacion")) return null;
  const said = clause.trim().replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase("es"));
  const mine = orderVerb(p.text);
  // v0.5.7: el verbo con que abre la frase de la nota, aunque no esté en la tabla («retirar sonda» no es
  // «Colocar sonda»). Dos infinitivos distintos que la tabla no declara equivalentes: decide el usuario.
  const lead = orderVerb(clause.replace(/^(?:[Cc]ama\s*\d+[a-z]?\s*)?(?:C\d+[a-z]?\s+)?(?:[A-ZÑ]{2,4}(?![\p{L}])\s*)?[:,-]?\s*/u, ""));
  if (mine && lead && mine.verb !== lead.verb && !(mine.cls !== "otro" && lead.cls !== "otro" && sameAction(lead.cls, mine.cls)))
    return { cls: "incorrecta", field: "texto", said, text: `La nota dice «${lead.verb}» («${clause.trim()}») y la ${p.kind === "encargo" ? "tarea" : "pieza"} dice «${mine.verb}»: no es la misma acción.` };
  if (p.kind !== "encargo") return null;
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
      // v0.5.7: «C1 Hb 9. C2 Hb 14» sin «:». Al empezar una oración (no tras «:» ni «,», donde «C3 bajo»
      // es el complemento), «C1» es una cama si está registrada o si otra oración de la nota empieza con
      // otra «C<n>» (una lista de camas).
      const sentenceStart = /(?:^|[.;\n])\s*$/u.test(before);
      const otherBedStarts = [...note.matchAll(/(?:^|[.;\n])\s*C(\d+[a-z]?)(?![\p{L}\d])/gu)].some((x) => x[1] !== m[3]);
      if (atStart && (labelNext || actionNext || (registered && /^\s+[A-ZÑ]{2,4}(?![\p{L}])/u.test(after)))) out.push({ bed: m[3], start, end });
      else if (sentenceStart && (registered || otherBedStarts)) out.push({ bed: m[3], start, end });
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
  /** Raíces de las palabras con contenido entre el valor anterior y este (v0.5.7): cómo lo nombra el texto. */
  ctx: string[];
  /** Posición del valor en el texto. */
  at: number;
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
  // «O2» se lee «ox» (oxígeno), con la misma longitud: así su 2 no se toma por un valor ni se pierde el nombre.
  return text.replace(/\b\d{1,2}:\d{2}\b/g, blank).replace(/(?<![\p{L}])cama\s*\d+[a-z]?/giu, blank).replace(/(?<![\p{L}\d])O2(?![\p{L}\d])/giu, "ox");
}

/** Valores de un texto, en orden, con operador, unidad, dato y momento. */
export function measures(text: string): Measure[] {
  const masked = maskNonValues(text);
  type Tok = { m?: Measure; w?: string };
  const toks: Tok[] = [];
  let last = 0;
  // Las palabras, y los cortes de cláusula («,», «;», «:», «.») como marcas para el nombre del valor.
  const words = (s: string) => {
    for (const w of fold(s).match(/[\p{L}]+|[,;:.\n]/gu) ?? []) toks.push(/^[\p{L}]/u.test(w) ? { w } : {});
  };
  for (const m of masked.matchAll(MEASURE)) {
    words(masked.slice(last, m.index!));
    const opRaw = (m[1] ?? "").replace(/\s+/g, " ").trim();
    const op = opRaw ? (OP_WORDS.find(([re]) => re.test(opRaw))?.[1] ?? opRaw) : "";
    toks.push({ m: { num: m[2]!.replace(",", "."), op, unit: normalized(m[3] ?? "").replace(/^hrs?$/, "h"), analyte: null, when: null, ctx: [], at: m.index! } });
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
      const w = toks[j]!.w;
      if (w === undefined) continue;
      if (VALUE_TEMPORAL.has(w) || VALUE_SKIP.has(w) || UNIT_WORDS.has(w) || /^(?:menor|mayor|menos|mas|inferior|superior|igual|debajo|encima|arriba)$/.test(w)) continue;
      analyte = w.slice(0, 4);
      break;
    }
    analyte ??= prevAnalyte;
    prevAnalyte = analyte;
    // Cómo se nombra el valor: las palabras de su cláusula antes de él («O2 por puntas a» 2 L).
    const ctx: string[] = [];
    for (let j = i - 1; j >= from; j--) {
      const w = toks[j]!.w;
      if (w === undefined) break;
      if (!VALUE_TEMPORAL.has(w) && !VALUE_SKIP.has(w) && !UNIT_WORDS.has(w)) ctx.push(w.slice(0, 4));
    }
    toks[i]!.m!.ctx = ctx;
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

/** Camas y siglas de una etiqueta de paciente («cama 1 ABC», «C1», «ABC», «1»), completadas con los ingresos activos. */
function identity(x: string, known?: KnownPatients): { beds: Set<string>; siglas: Set<string> } {
  const beds = new Set<string>();
  const siglas = new Set<string>();
  for (const w of normalized(x).replace(/\bcama\s+/g, "cama").split(" ")) {
    const b = /^(?:cama|c)?(\d+[a-z]?)$/.exec(w);
    if (b) beds.add(b[1]!);
    else if (/^[a-zñ]{2,4}$/.test(w)) siglas.add(w);
  }
  const pairs = known?.pairs ?? [];
  // Solo la parte que falta, y solo si el ingreso activo la da sin ambigüedad.
  if (!siglas.size && beds.size === 1) {
    const occ = pairs.filter((p) => p.bed && normalized(p.bed).replace(/^(?:cama\s*|c)/, "") === [...beds][0]);
    if (occ.length === 1) siglas.add(normalized(occ[0]!.sigla));
  }
  if (siglas.size === 1 && !beds.size) {
    const occ = pairs.filter((p) => normalized(p.sigla) === [...siglas][0] && p.bed);
    if (occ.length === 1) beds.add(normalized(occ[0]!.bed!).replace(/^(?:cama\s*|c)/, ""));
  }
  return { beds, siglas };
}

/**
 * ¿Es el mismo paciente? true, false o null si no se puede saber («cama 1» frente a «ABC» sin un
 * ingreso que los una). Las siglas mandan sobre la cama (v0.5.7): «cama 1 XYZ» no es «cama 1 ABC»
 * aunque compartan la cama reutilizada.
 */
export function patientMatch(a: string | null, b: string | null, known?: KnownPatients): boolean | null {
  if (!a || !b) return null;
  const x = identity(a, known);
  const y = identity(b, known);
  const share = (p: Set<string>, q: Set<string>) => [...p].some((v) => q.has(v));
  if (x.siglas.size && y.siglas.size) return share(x.siglas, y.siglas);
  if (x.beds.size && y.beds.size) return share(x.beds, y.beds);
  if ((x.siglas.size || x.beds.size) && (y.siglas.size || y.beds.size)) return null;
  return normalized(a) === normalized(b);
}

/** Paciente comparable: «cama 1» = «1» = «C1»; siglas sin mayúsculas; las siglas distintas nunca coinciden. */
export function samePatient(a: string | null, b: string | null, known?: KnownPatients): boolean {
  if ((a ?? "") === (b ?? "")) return true;
  return patientMatch(a, b, known) === true;
}

/**
 * La nota con los tramos de OTROS pacientes en blanco, sin mover posiciones (v0.5.6): lo que se puede
 * atribuir al paciente de la pieza, en todas sus partes y en todas las notas. El paciente es el del
 * tramo que contiene la posición, o la etiqueta dada. Sin varios pacientes (o sin saber cuál), toda la nota.
 */
export function ownPatientText(note: string, who: { pos: number } | { label: string | null }, known?: KnownPatients): string {
  const segs = patientSegments(note, known);
  if (!segs.length) return note;
  const label = "pos" in who ? (segs.find((s) => who.pos >= s.start && who.pos < s.end)?.label ?? null) : who.label;
  if (!label) return note;
  let out = note.slice(0, segs[0]!.start);
  for (const s of segs) out += samePatient(s.label, label, known) ? note.slice(s.start, s.end) : " ".repeat(s.end - s.start);
  return out;
}

/**
 * Lo que una nota dice de un paciente (v0.5.7, vigencia): sus tramos si la nota nombra a varios; la
 * nota entera si lo nombra a él o no nombra a nadie (no se sabe de quién es: se revisa); "" si es de
 * otro paciente, también de otro paciente en la misma cama reutilizada.
 */
export function notePatientText(note: string, patient: string | null, known?: KnownPatients): string {
  if (patientSegments(note, known).length) return patient ? ownPatientText(note, { label: patient }, known) : note;
  const ls = patientLabels(note, known);
  if (!ls.length || !patient) return note;
  const label = note.slice(ls[0]!.start, ls.at(-1)!.end);
  return patientMatch(label, patient, known) === false ? "" : note;
}

const SENTENCE_END = /[.;!?\n](?!\d)/g;

/** Cláusula del texto (hasta «.», «;» o «,» que no sean decimales) que contiene la posición. */
function clauseAround(text: string, pos: number): string {
  let start = 0;
  let end = text.length;
  for (const m of text.matchAll(/[.;!?\n,](?!\d)/g)) {
    if (m.index! < pos) start = m.index! + 1;
    else {
      end = m.index!;
      break;
    }
  }
  return text.slice(start, end);
}

/** Nombres frecuentes del mismo dato («hemoglobina» = «Hb»). Lista corta y explícita. */
const ANALYTE_ALIAS: Record<string, string> = { hemo: "hb", hgb: "hb", pota: "k", sodi: "na", cr: "crea", plt: "plaq", glic: "gluc", gc: "gluc", oxig: "ox" };
const sameAnalyte = (a: string | null, b: string | null) => !a || !b || (ANALYTE_ALIAS[a] ?? a) === (ANALYTE_ALIAS[b] ?? b);

/** Vías de administración: un cambio de vía (IV → VO) cambia la indicación. */
const ROUTES: [string, RegExp][] = [
  ["IV", /(?<![\p{L}])(?:iv|ev|intraven\p{L}*|endoven\p{L}*)(?![\p{L}])/iu],
  ["VO", /(?<![\p{L}])(?:vo|v\.o\.?|oral|por\s+boca)(?![\p{L}])/iu],
  ["SC", /(?<![\p{L}])(?:sc|subcut\p{L}*)(?![\p{L}])/iu],
  ["IM", /(?<![\p{L}])(?:im|intramusc\p{L}*)(?![\p{L}])/iu],
  ["SL", /(?<![\p{L}])(?:sl|subling\p{L}*)(?![\p{L}])/iu],
  ["inhalada", /(?<![\p{L}])(?:inhalad\p{L}*|nebuliz\p{L}*|neb)(?![\p{L}])/iu],
];
function routesOf(s: string): Set<string> {
  return new Set(ROUTES.filter(([, re]) => re.test(s)).map(([r]) => r));
}

/**
 * Cita de una pieza recortada al tramo de su paciente (v0.5.6): «Hb 9. cama 2 DEF: Hb 14» → «Hb 9».
 * null si no hace falta (no es literal o no cruza a otro paciente). La nota completa no se toca: sigue
 * vinculada a la pieza para la trazabilidad.
 */
export function ownQuote(note: string, quote: string | null, known?: KnownPatients): string | null {
  const q = (quote ?? "").trim();
  const at = q ? literalAt(note, q) : -1;
  if (at < 0) return null;
  const seg = segmentAt(note, at, known);
  if (at + q.length <= seg.end) return null;
  const clipped = note.slice(at, seg.end).replace(/[\s.;,:]+$/u, "");
  return clipped || null;
}

export type ValueCheck = { restore: string; lost: string[] } | { problem: Problem } | null;

const show = (m: Measure) => `${m.op}${m.num}${m.unit ? ` ${m.unit}` : ""}${m.when ? ` (${m.when})` : ""}`;

/**
 * Valores de una pieza frente a la nota (v0.5.6). Invariantes, no reglas por caso:
 * 1. Cada cifra de la pieza tiene respaldo en el texto de SU paciente: mismo número, operador, unidad,
 *    dato (si ambos lo dicen) y momento (si ambos lo dicen).
 * 2. Sin momento explícito, los valores de un mismo dato van en el orden de la nota.
 * 3. La vía de administración de la pieza está en la nota; una indicación con dosis no la pierde.
 * 4. Los valores de la frase citada no se pierden. Se restaura la frase sola solo si es inequívoco
 *    (frase literal, completa, de un solo dato, sin vía ni unidad cortada, pieza sin cifras propias).
 * Cualquier otra diferencia queda en contradicción (texto): la decide el usuario.
 */
export function valueProblem(
  note: string,
  p: Pick<Piece, "text" | "quote"> & Partial<Pick<Piece, "patient" | "kind">>,
  known?: KnownPatients,
): ValueCheck {
  const mine = measures(p.text);
  const stems = valueStems(p.text);
  const q = (p.quote ?? "").trim().replace(/[.;,]+$/, "");
  const at = q ? literalAt(note, q) : -1;
  const cap = (s: string) => s.trim().replace(/[.;,:]+$/, "").replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase("es"));
  const fail = (text: string, said: string | null): ValueCheck => ({ problem: { cls: "incorrecta", field: "texto", text, ...(said ? { said } : {}) } });

  const own = ownPatientText(note, at >= 0 ? { pos: at } : { label: p.patient ?? null }, known);
  const ownM = measures(own);

  // Oración de la frase citada, dentro del tramo de su paciente.
  let fragment = "";
  let sentence = own;
  let tail = "";
  let truncated = true;
  if (at >= 0) {
    const seg = segmentAt(note, at, known);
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
    truncated = qEnd < at + q.length;
    fragment = note.slice(at, qEnd);
    sentence = note.slice(sStart, sEnd);
    tail = note.slice(at, sEnd);
  }
  const said = at >= 0 && measures(fragment).length ? cap(fragment) : null;

  // 1. Respaldo de cada cifra. El dato se compara solo cuando hay evidencia de un cruce (la nota da a ese
  // dato otro valor, o un mismo valor de la nota se reparte entre dos datos): una paráfrasis del nombre
  // («cánulas» por «puntas») no es un cruce.
  const usedBy = new Map<Measure, string | null>();
  const supports: Measure[] = [];
  const key = (a: string | null) => (a ? (ANALYTE_ALIAS[a] ?? a) : null);
  for (const m of mine) {
    const same = ownM.filter((n) => n.num === m.num);
    if (!same.length) return fail(`«${p.text}» tiene valores que no están en la nota de este paciente (${m.num}).`, said);
    const elsewhere = m.analyte ? ownM.find((n) => n.num !== m.num && key(n.analyte) === key(m.analyte) && !same.some((x) => key(x.analyte) === key(m.analyte))) : undefined;
    if (elsewhere) return fail(`En la nota, ${show(elsewhere)} es de ese dato, no ${m.num}: la pieza dice «${p.text}».`, said);
    const n = same.find((x) => x.op === m.op && x.unit === m.unit && sameAnalyte(m.analyte, x.analyte) && (!x.when || !m.when || x.when === m.when))
      ?? same.find((x) => x.op === m.op && x.unit === m.unit && (!x.when || !m.when || x.when === m.when));
    if (n) {
      if (usedBy.has(n) && key(usedBy.get(n)!) !== key(m.analyte)) return fail(`La nota da ${n.num} una sola vez y la pieza lo usa para dos datos («${p.text}»).`, said);
      // v0.5.7: el número no alcanza. La cláusula de la pieza que nombra el valor tiene que compartir al
      // menos una palabra (o un sinónimo de la lista corta) con la cláusula de la nota que lo nombra. Si
      // no, no se puede verificar que «Glucosa 9» sea el «Hb 9» de la nota: decide el usuario.
      const shared = m.ctx.length && n.ctx.length ? m.ctx.some((w) => n.ctx.some((x) => key(x) === key(w))) : sameAnalyte(m.analyte, n.analyte);
      if (!shared)
        return fail(`En la nota, ${n.num} es de «${n.analyte}» y la pieza lo atribuye a «${m.analyte}» («${p.text}»): no se puede verificar que sea el mismo dato.`, said);
      usedBy.set(n, m.analyte);
      supports.push(n);
      continue;
    }
    const x = same[0]!;
    if (x.op !== m.op) return fail(`La nota dice «${x.op}${x.num}» y la pieza «${m.op}${m.num}».`, said);
    const n2 = x;
    if (n2.unit !== m.unit) return fail(`La nota dice «${n2.num}${n2.unit ? ` ${n2.unit}` : ""}» y la pieza «${m.num}${m.unit ? ` ${m.unit}` : ""}».`, said);
    return fail(`En la nota, ${n2.num} es de «${n2.when}» y en la pieza de «${m.when}».`, said);
  }
  // 2. Orden de un mismo dato cuando la pieza no dice el momento.
  const groups = new Map<string, Measure[]>();
  for (const m of mine) {
    const k = m.analyte ? (ANALYTE_ALIAS[m.analyte] ?? m.analyte) : "";
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  for (const g of groups.values()) {
    if (g.length < 2 || g.some((m) => m.when)) continue;
    const pos = g.map((m) => ownM.findIndex((n) => n.num === m.num && sameAnalyte(m.analyte, n.analyte)));
    if (pos.some((x, i) => i > 0 && x < pos[i - 1]!))
      return fail(`«${p.text}» cambia el orden de los valores de la nota (${g.map((m) => m.num).join(" → ")}); en la nota: ${[...pos].sort((a, b) => a - b).map((i) => show(ownM[i]!)).join(", ")}.`, said);
  }
  // 3. Vía de administración.
  const tr = routesOf(p.text);
  // La vía de la frase citada; si la frase no la dice, la de su oración (o del texto del paciente).
  const fr = routesOf(fragment);
  // v0.5.7: sin cita (o con una cita parcial sin vía), la vía de la oración de la nota que respalda los valores.
  // La vía se busca en la cláusula del valor («furosemida 40 mg IV c/12h, dieta…»: IV es de la furosemida).
  const sr = new Set(supports.flatMap((n) => [...routesOf(clauseAround(own, n.at))]));
  const er = fr.size ? fr : sr.size ? sr : routesOf(at >= 0 ? sentence : own);
  const extra = [...tr].filter((r) => !er.has(r));
  if (extra.length) return fail(`La pieza dice vía ${extra.join(", ")} y la nota dice ${er.size ? [...er].join(", ") : "otra cosa"}.`, said);
  const lostRoute = fr.size ? fr : sr;
  if (p.kind === "indicacion" && mine.length && lostRoute.size && !tr.size) return fail(`«${p.text}» perdió la vía de la nota (${[...lostRoute].join(", ")}).`, said);

  // 4. Valores perdidos.
  if (at < 0) {
    const qm = measures(q);
    const lost = qm.filter((m) => !mine.some((x) => x.num === m.num));
    if (lost.length) return fail(`«${p.text}» perdió valores de la frase original (${lost.map((m) => m.op + m.num).join(", ")}); la cita «${q}» no está tal cual en la nota, así que no se puede restaurar.`, null);
    // La cita no trae cifras, pero la nota sí las da para ese dato: «Creatinina en descenso» sin 2.1 ni 1.6.
    const named = ownM.filter((m) => m.analyte !== null && stems.has(m.analyte) && !mine.some((x) => x.num === m.num));
    if (named.length)
      return fail(`«${p.text}» no trae los valores que la nota da para ese dato (${[...new Set(named.map((m) => m.op + m.num))].join(", ")}); ${q ? `la cita «${q}» no está tal cual en la nota` : "no hay cita"}, así que no se puede restaurar.`, null);
    return null;
  }
  const fm = measures(fragment);
  const cm = measures(sentence);
  const relevant = (m: Measure) => m.analyte !== null && stems.has(m.analyte);
  const lost = cm.filter((n) => relevant(n) && !mine.some((m) => m.num === n.num));
  const unattached = !mine.length && !cm.some(relevant) && fm.length > 0;
  if (!lost.length && !unattached) return null;
  // La frase citada no corta una cifra de su unidad («furosemida 40» de «furosemida 40 mg»).
  const cut = fm.some((f) => cm.some((n) => n.num === f.num && n.unit !== f.unit));
  const auto =
    !mine.length && !truncated && !cut && fm.length > 0 && fm.every(relevant) && [...tr].every((r) => routesOf(fragment).has(r)) &&
    lost.every((n) => fm.some((f) => f.num === n.num && f.analyte === n.analyte));
  if (auto) return { restore: cap(fragment), lost: lost.map((n) => n.num) };
  const tm = measures(tail);
  const offer = tm.length && tm.every(relevant) && cm.filter(relevant).every((n) => tm.some((t) => t.num === n.num)) ? cap(tail) : null;
  const which = (lost.length ? lost : fm).map(show).join(", ");
  return fail(`«${p.text}» no conserva los valores de la nota (${which}); la frase citada no permite restaurarlos sin ambigüedad.`, offer);
}
