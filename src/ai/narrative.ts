/**
 * Redacción del resumen clínico de una solicitud con IA, verificada sin IA (v0.5.2).
 *
 * La IA recibe solo los hechos registrados (con su número [n], su certeza y su fecha) y un
 * borrador base armado sin IA. Puede mejorar la sintaxis, ordenar la cronología y quitar
 * redundancias. El verificador rechaza la redacción si:
 * - una oración usa una palabra clínica que no está en los hechos que cita (o en la ficha);
 * - omite un hecho, cita uno que no existe, agrega números o pierde los valores de un hecho;
 * - una impresión pierde su certeza (sospecha → afirmación) o se presenta como confirmada;
 * - une con causa («debido a», «secundario») o con «por lo que» hechos que el Dr no relacionó.
 * Si no pasa, se usa el borrador base: nunca se muestra una redacción no verificada.
 */
import type { AiRunner } from "./interpreter";
import { extractResponse } from "./interpreter";
import { measures } from "./fidelity";
import { normalized, quantities, stem } from "./terms";

export interface Fact {
  ref: number;
  kind: "clinico" | "impresion" | "motivo" | "indicacion" | "resultado";
  certainty: "sospecha" | "probable" | "confirmada" | "descartada" | null;
  source: string;
  /** dd/mm */
  day: string;
  text: string;
  quote: string | null;
  subject: string | null;
  /** El Dr lo relacionó con el estudio que se solicita (↔ o mismo estudio). */
  linked: boolean;
}

export interface NarrativeInput {
  facts: Fact[];
  patient: { age: string | null; sex: "F" | "M" | null; service: string | null; ward: string | null; bed: string | null };
  study: string;
  /** Resumen armado sin IA (correcto pero mecánico). */
  baseline: string;
}

export const NARRATIVE_PROMPT = `Redactás el párrafo «Resumen clínico» de una solicitud de estudio de un hospital, a partir de HECHOS ya registrados por un médico interno. Escribís en español clínico profesional, en tercera persona, conciso (2 a 4 oraciones), listo para transcribir.

Reglas estrictas:
1. Usá SOLO la información de los hechos y de la ficha. No agregues diagnósticos, causas, hallazgos, signos, antecedentes, interpretaciones ni recomendaciones. No uses sinónimos clínicos que cambien el sentido.
2. Cada oración termina con las referencias [n] de los hechos que usa, antes del punto. Todos los hechos deben aparecer.
3. Certeza: una impresión con certeza "sospecha" se escribe como posibilidad ("se plantea la posibilidad de X", "se sospecha X"); "probable" como "se considera probable X"; "descartada" como "se descartó X"; solo "confirmada" puede escribirse como confirmada. Nunca presentes una sospecha como diagnóstico.
4. "por lo que" solo puede unir una impresión o dato marcado "ligado al estudio: sí" con la solicitud del estudio. No uses "debido a", "secundario a", "a causa de" ni otras causas.
5. Podés mejorar la sintaxis, ordenar por fecha (los hechos de otro día van con su fecha) y quitar repeticiones.
6. Si un dato de la ficha falta, escribí [falta: dato] en su lugar. No inventes edad, sexo ni servicio.
7. Formato: "Paciente [sexo] de [edad], hospitalizado/a en el servicio de [servicio], con …". Terminá con la solicitud del estudio y su motivo si está en los hechos.

Respondé solo con JSON: {"resumen": "..."}`;

const SCHEMA = {
  type: "object",
  properties: { resumen: { type: "string" } },
  required: ["resumen"],
  additionalProperties: false,
};

export function narrativeUserPrompt(input: NarrativeInput): string {
  const p = input.patient;
  const sex = p.sex === "M" ? "masculino" : p.sex === "F" ? "femenino" : "[falta: sexo]";
  return [
    `Estudio que se solicita: ${input.study}`,
    `Ficha: edad ${p.age ?? "[falta: edad]"} · sexo ${sex} · servicio ${p.service ?? "[falta: servicio]"}${p.ward ? ` · sala ${p.ward}` : ""}${p.bed ? ` · cama ${p.bed}` : ""}`,
    "",
    "Hechos:",
    ...input.facts.map(
      (f) =>
        `[${f.ref}] ${f.day} · ${f.kind}${f.certainty ? ` (${f.certainty})` : ""}${f.subject ? ` · estudio: ${f.subject}` : ""} · fuente: ${f.source} · ligado al estudio: ${f.linked ? "sí" : "no"} · ${f.text}${f.quote ? ` (frase original: «${f.quote}»)` : ""}`,
    ),
    "",
    `Borrador base (correcto pero mecánico): ${input.baseline}`,
  ].join("\n");
}

export interface NarrativeResult {
  /** Resumen verificado, o null si no pasó (se usa el borrador base). */
  text: string | null;
  /** Lo que la IA propuso, aunque no haya pasado. */
  proposed: string | null;
  problems: string[];
  ms: number;
  usage: { prompt_tokens?: number; completion_tokens?: number } | null;
}

export async function polishNarrative(ai: AiRunner, model: string, input: NarrativeInput): Promise<NarrativeResult> {
  const t0 = Date.now();
  let proposed: string | null = null;
  let usage: NarrativeResult["usage"] = null;
  try {
    const out = await ai.run(model, {
      messages: [
        { role: "system", content: NARRATIVE_PROMPT },
        { role: "user", content: narrativeUserPrompt(input) },
      ],
      response_format: { type: "json_schema", json_schema: SCHEMA },
      temperature: 0,
      max_tokens: 2048,
    });
    usage = ((out as { usage?: NarrativeResult["usage"] })?.usage ?? null) as NarrativeResult["usage"];
    const raw = extractResponse(out);
    const obj = (typeof raw === "string" ? JSON.parse(raw) : raw) as { resumen?: unknown };
    proposed = typeof obj?.resumen === "string" ? obj.resumen.trim() : null;
  } catch (e) {
    return { text: null, proposed, problems: [`la IA no respondió (${String(e).slice(0, 80)})`], ms: Date.now() - t0, usage };
  }
  if (!proposed) return { text: null, proposed, problems: ["la IA no devolvió un resumen"], ms: Date.now() - t0, usage };
  const problems = verifyNarrative(proposed, input);
  return { text: problems.length ? null : proposed, proposed, problems, ms: Date.now() - t0, usage };
}

/** Palabras de función: no aportan información clínica. */
const FUNCTION_WORDS = new Set(
  "el la los las un una unos unas de del a al y e o u en con por para que se su sus lo le les como cual mas muy ya sin sobre entre desde hasta tras este esta estos estas ese esa dicho dicha cuyo cuya donde cuando quien ha han fue fueron es son esta estan era".split(" "),
);

/** Palabras de redacción permitidas sin respaldo: no afirman nada clínico. */
const STYLE_WORDS = new Set(
  (
    "paciente masculino masculina femenino femenina hombre mujer anos ano meses mes dias dia edad sexo hospitalizado hospitalizada hospitalizado/a ingresado ingresada servicio sala cama " +
    "cuadro clinico clinica durante pase visita plantea planteo planteado posibilidad sospecha sospecho sospechan considera considero probable confirma confirmo confirmado confirmada " +
    "descarta descarto descartado descartada solicita solicito solicitar solicitud indica indico indicado indicada presenta presento refiere refirio actualmente previamente ademas asimismo " +
    "registra registro registrado segun expediente resultado resultados reporta reporto reportado medico tratante dr doctor estudio motivo fin objetivo hoy fecha mismo tambien asi " +
    "posteriormente inicialmente ingreso hospitalizacion esclarecer aclarar valorar evaluar evolucion nota falta interno equipo dato datos"
  ).split(" "),
);

const MARKER: Record<string, RegExp> = {
  sospecha: /sospech|posib|plante|descartar|d\/c/,
  probable: /probab/,
  confirmada: /confirm/,
  descartada: /descart/,
};
const CAUSAL = /\b(debido a|secundari\p{L}*|a causa de|causad\p{L}*|provocad\p{L}*|ocasionad\p{L}*|explica\p{L}*|por ello|lo cual)\b/iu;
const SO = /\bpor lo que\b/i;

function sentences(text: string): string[] {
  return text
    .split(/(?<=\.)\s+(?=[\p{Lu}¿])/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Problemas de la redacción propuesta. Vacío = pasa. */
export function verifyNarrative(text: string, input: NarrativeInput): string[] {
  const problems: string[] = [];
  const byRef = new Map(input.facts.map((f) => [f.ref, f]));
  if (text.length > 1400) problems.push("demasiado largo");
  const p = input.patient;
  const base = new Set<string>();
  const add = (set: Set<string>, s: string | null | undefined) => {
    for (const w of normalized(s ?? "").split(" ")) if (w) set.add(stem(w));
  };
  for (const x of [p.age, p.service, p.ward, p.bed, input.study]) add(base, x);

  const cited = new Set<number>();
  for (const s of sentences(text)) {
    const refs = [...s.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
    for (const r of refs) {
      if (!byRef.has(r)) problems.push(`cita [${r}], que no existe`);
      cited.add(r);
    }
    const facts = refs.map((r) => byRef.get(r)).filter((f): f is Fact => !!f);
    const support = new Set(base);
    for (const f of facts) for (const x of [f.text, f.quote, f.subject, f.day]) add(support, x);
    const plain = s.replace(/\[falta:[^\]]*\]/g, " ").replace(/\[\d+\]/g, " ");
    const unknown = normalized(plain)
      .split(" ")
      .filter((w) => w && !FUNCTION_WORDS.has(w) && !STYLE_WORDS.has(w) && !support.has(stem(w)));
    if (unknown.length) problems.push(`«${[...new Set(unknown)].slice(0, 4).join(", ")}» no está en los hechos que cita: «${s.slice(0, 90)}»`);

    const ns = normalized(s);
    for (const f of facts.filter((x) => x.kind === "impresion")) {
      const c = f.certainty ?? "sospecha";
      if (!MARKER[c]!.test(ns)) problems.push(`la impresión [${f.ref}] (${c}) no conserva su certeza: «${s.slice(0, 90)}»`);
      if (c !== "confirmada" && /confirm|diagnostic/.test(ns)) problems.push(`la impresión [${f.ref}] es ${c} pero se presenta como confirmada`);
    }
    const causal = CAUSAL.exec(s);
    if (causal && !facts.some((f) => normalized(`${f.text} ${f.quote ?? ""}`).includes(normalized(causal[0])))) {
      problems.push(`agrega una causa («${causal[0]}») que no está registrada`);
    }
    if (SO.test(s)) {
      const linked = facts.some((f) => f.linked && (f.kind === "impresion" || f.kind === "clinico" || f.kind === "resultado"));
      const request = ns.includes(normalized(input.study)) || facts.some((f) => f.kind === "motivo");
      if (!linked || !request) problems.push(`«por lo que» une hechos que el Dr no relacionó con el estudio: «${s.slice(0, 90)}»`);
    }
  }
  for (const f of input.facts) if (!cited.has(f.ref)) problems.push(`omitió el hecho [${f.ref}] (${f.text})`);
  // Un valor del hecho («creatinina 2.1 → 1.6») no se resume: cada número tiene que estar en alguna
  // oración que cite ese hecho (v0.5.4).
  for (const f of input.facts) {
    const where = sentences(text).filter((s) => [...s.matchAll(/\[(\d+)\]/g)].some((m) => Number(m[1]) === f.ref));
    const said = new Set(where.flatMap((s) => quantities(s.replace(/\[\d+\]/g, " "))));
    const lost = quantities(f.text).filter((n) => !said.has(n));
    if (lost.length && where.length) problems.push(`perdió valores del hecho [${f.ref}] (${lost.join(", ")})`);
    // Operador, unidad, momento y orden de los valores (v0.5.5): «2.1 ayer, hoy 1.6» no es «1.6 ayer y 2.1 hoy».
    const fm = measures(f.text);
    if (!fm.length || !where.length) continue;
    const wm = measures(where.join(" ").replace(/\[\d+\]/g, " "));
    for (const m of fm) {
      const w = wm.find((x) => x.num === m.num);
      if (!w) continue;
      if (w.op !== m.op || (m.unit && w.unit && w.unit !== m.unit)) problems.push(`cambió el valor ${m.op}${m.num} del hecho [${f.ref}]`);
      if (m.when && w.when && m.when !== w.when) problems.push(`cambió el momento de ${m.num} en el hecho [${f.ref}] («${m.when}» → «${w.when}»)`);
    }
    const order = (xs: { num: string }[]) => xs.map((x) => x.num).filter((n, i, a) => a.indexOf(n) === i);
    const inText = order(wm).filter((n) => fm.some((m) => m.num === n));
    const inFact = order(fm).filter((n) => inText.includes(n));
    if (inText.join() !== inFact.join()) problems.push(`cambió el orden de los valores del hecho [${f.ref}]`);
  }
  return [...new Set(problems)];
}
