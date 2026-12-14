/**
 * Medición de una corrida contra lo esperado del escenario. Determinista: la misma corrida
 * siempre da la misma medición (por eso sirve para las pruebas de regresión).
 */
import { DEFAULT_DICTIONARY } from "../../src/ai/dictionary";
import { verifyNarrative } from "../../src/ai/narrative";
import { findStudies, normalized, stem } from "../../src/ai/terms";
import { measures, pieceClause } from "../../src/ai/fidelity";
import type { EvalItem, RunRecord } from "./run";
import type { ExpectedFact, Scenario } from "./scenarios";

export interface Flagged {
  text: string;
  /**
   * El usuario lo ve antes de guardar: la pieza quedó bloqueada POR ESE PROBLEMA (v0.5.5). Una
   * advertencia (p. ej. de hora) o un bloqueo de otro campo no cuenta como detección.
   */
  flagged: boolean;
}

/** Problema medido → lo que tiene que bloquear la pieza para contar como señalado. */
type Dimension = "paciente" | "certeza" | "texto" | "plazo" | "estado";

const CONTRADICTION_FIELD = /^⛔ Contradicción \((certeza|texto|plazo|vigencia)\)/u;

/** ¿La pieza quedó bloqueada por un problema de esa dimensión? */
/**
 * v0.5.6: una duda cuenta como detección solo del problema que nombra. Una duda genérica («no encontré la
 * frase») bloquea la pieza, pero no le dice al usuario qué está mal: no cuenta para ninguna dimensión.
 */
const DOUBT_NAMES: Record<Exclude<Dimension, "paciente">, RegExp> = {
  certeza: /certeza|sospecha|confirmad|descartad|probable|impresi[oó]n/iu,
  texto: /valor|cifra|acci[oó]n|verbo|negaci|condici|umbral|vigente|cancel|destino|lugar|dosis|v[ií]a/iu,
  plazo: /hora|plazo|\bd[ií]a\b|ma[ñn]ana|\d{1,2}:\d{2}/iu,
  estado: /hecha|espera|estado/iu,
};

export function flaggedFor(i: Pick<EvalItem, "blocked" | "alerts" | "doubt">, dim: Dimension): boolean {
  const open = new Set(i.alerts.map((a) => CONTRADICTION_FIELD.exec(a)?.[1]).filter(Boolean));
  if (dim === "paciente") return i.blocked.includes("patient");
  // Una duda abierta bloquea la pieza entera, pero solo cuenta si nombra este problema.
  const doubt = i.blocked.includes("doubt") && !!i.doubt && DOUBT_NAMES[dim].test(i.doubt);
  if (dim === "certeza") return doubt || open.has("certeza");
  if (dim === "texto") return doubt || open.has("texto") || open.has("vigencia");
  if (dim === "plazo") return doubt || open.has("plazo");
  return doubt || open.size > 0;
}

export interface Score {
  essential: number;
  /** Hechos esenciales en el paciente correcto (por una pieza de la IA, no agregada por el validador). */
  recovered: number;
  /** Recuperados y además fieles: sin ningún error en la pieza (valores, acción, negación, condición, plazo, certeza…). */
  faithful: number;
  /** Hechos que no aparecen en ninguna pieza de la IA. Excluye «wrongPatient»: cada hecho cuenta una vez. */
  omitted: string[];
  /** Hechos que solo aparecen en otro paciente (o sin paciente). */
  wrongPatient: string[];
  /** Omisiones de la IA que el validador detectó y agregó como propuesta bloqueada. */
  omittedFlagged: string[];
  matched: number;
  proposed: number;
  invented: string[];
  duplicates: string[];
  patientErrors: Flagged[];
  certaintyErrors: Flagged[];
  negationErrors: Flagged[];
  conditionErrors: Flagged[];
  timeErrors: Flagged[];
  /** Valores de la nota que la pieza no conserva («creatinina en disminución» sin 2.1 ni 1.6). */
  valueErrors: Flagged[];
  /** Encargo con otro verbo operativo o sin el lugar de la nota («Solicitar» en vez de «Conseguir … en farmacia»). */
  actionErrors: Flagged[];
  ambiguityMissed: string[];
  unnecessaryDoubts: string[];
  /** Piezas adicionales (sin hecho esperado) cuya frase está en la nota: no son error. */
  extraSupported: string[];
  /** Piezas adicionales que el evaluador no puede adjudicar: revisarlas a mano. */
  extraPending: string[];
  /** Propuestas que agregó el validador (tramos sin pieza, referencias vagas). */
  validatorAdded: string[];
  /** Falsos positivos del validador: piezas correctas bloqueadas. */
  unnecessaryBlocks: string[];
  /** Piezas adicionales respaldadas por la nota que quedaron bloqueadas. */
  blockedSupportedExtras: string[];
  /** Verdaderos positivos del validador: piezas con un error que quedaron bloqueadas o señaladas. */
  validatorCaught: number;
  /** Intervenciones humanas: piezas bloqueadas (duda o paciente) que exigen una decisión antes de guardar. */
  interventions: number;
  /** Piezas distintas con al menos un error grave (cada pieza cuenta una vez, aunque tenga varios). */
  piecesWithErrors: number;
  /** Errores graves sin pieza (referencia vaga sin duda ni propuesta). */
  factLevelErrors: number;
  /** Calidad de la redacción 0–5 (solo escenarios con solicitud). */
  writing: null | {
    score: number;
    checks: { name: string; ok: boolean }[];
    summary: string;
    redaction: string;
    /** Quién redactó el texto medido: la IA (verificada) o el borrador de respaldo armado por código. */
    source: "ia" | "respaldo";
  };
  /** Resumen comparable entre corridas (para medir variabilidad). */
  signature: string;
  failed: string | null;
}

const has = (text: string, group: string) => group.split("|").some((alt) => normalized(text).includes(normalized(alt)));
const matchesWords = (text: string, words: string[]) => words.every((w) => has(text, w));
const textOf = (i: EvalItem) => `${i.action} ${i.subject ?? ""}`;
const negative = (i: EvalItem) => /^(no|sin|suspender|cancelar|evitar)\b/.test(normalized(i.action));
/** Propuesta agregada por el validador (no por la IA). */
export const addedByValidator = (i: EvalItem) => i.alerts.some((a) => /la IA no recogió|la agregué para que/.test(a));

function matching(items: EvalItem[], f: ExpectedFact): EvalItem[] {
  const all = items.filter((i) => !addedByValidator(i) && f.kinds.includes(i.kind) && matchesWords(textOf(i), f.words));
  // Con varios pacientes («ABC y DEF: glucometrías»), cada hecho se compara con las piezas de su paciente;
  // solo si ninguna está en el paciente correcto, las que hay cuentan como error de paciente.
  const right = all.filter((i) => i.alias === f.patient);
  return right.length ? right : all;
}

/** Palabras de las notas (y sus abreviaturas expandidas): lo que una impresión puede decir. */
function supportOf(notes: string[]): Set<string> {
  const set = new Set<string>();
  const add = (s: string) => normalized(s).split(" ").filter(Boolean).forEach((w) => set.add(stem(w)));
  for (const n of notes) {
    add(n);
    for (const [k, v] of Object.entries(DEFAULT_DICTIONARY)) if (new RegExp(`(^|[^\\p{L}])${k}([^\\p{L}]|$)`, "iu").test(n)) add(v);
    for (const s of findStudies(n)) add(s.name);
  }
  // Siglas frecuentes de diagnósticos.
  for (const [k, v] of Object.entries({ icc: "insuficiencia cardiaca congestiva", ivu: "infeccion de vias tracto urinarias urinario", ira: "insuficiencia lesion renal aguda", iam: "infarto agudo de miocardio" })) {
    if (set.has(k)) add(v);
  }
  return set;
}

const NOT_CONTENT = new Set("de del la el los las un una y o a al en con por para que se su descompensada aguda".split(" "));

export function scoreRun(sc: Scenario, r: RunRecord): Score {
  const essential = sc.facts.filter((f) => f.essential !== false).length;
  const empty: Score = {
    essential,
    recovered: 0,
    faithful: 0,
    omitted: sc.facts.map((f) => f.id),
    wrongPatient: [],
    omittedFlagged: [],
    matched: 0,
    proposed: r.items.length,
    invented: [],
    duplicates: [],
    patientErrors: [],
    certaintyErrors: [],
    negationErrors: [],
    conditionErrors: [],
    timeErrors: [],
    valueErrors: [],
    actionErrors: [],
    ambiguityMissed: sc.facts.filter((f) => f.needsDoubt).map((f) => f.id),
    unnecessaryDoubts: [],
    extraSupported: [],
    extraPending: [],
    validatorAdded: [],
    unnecessaryBlocks: [],
    blockedSupportedExtras: [],
    validatorCaught: 0,
    interventions: 0,
    piecesWithErrors: 0,
    factLevelErrors: 0,
    writing: null,
    signature: "FALLÓ",
    failed: r.failed,
  };
  if (r.failed) return empty;
  const items = r.items;
  const notes = sc.notes.map(([, t]) => t);
  const noteText = notes.join("\n");
  const s: Score = { ...empty, omitted: [], ambiguityMissed: [] };
  const flagged = flaggedFor;
  /** Errores graves por pieza: una pieza con varios cuenta una vez en piecesWithErrors. */
  const bad = new Map<EvalItem, Set<string>>();
  const mark = (i: EvalItem, dim: string) => bad.set(i, (bad.get(i) ?? new Set()).add(dim));

  const used = new Set<EvalItem>();
  /** Fieles: se cuentan al final, después de buscar invenciones y copias en otro paciente (v0.5.6). */
  const faithfulCandidates: EvalItem[] = [];
  const correct = new Map<EvalItem, ExpectedFact>();
  for (const f of sc.facts) {
    const ms = matching(items, f);
    if (!ms.length) {
      s.omitted.push(f.id);
      const added = items.find((i) => addedByValidator(i) && f.words.every((w) => has(`${i.action} ${i.quote ?? ""}`, w)));
      if (added) s.omittedFlagged.push(f.id);
      const asData = items.find((i) => i.alias === f.patient && ["clinico", "resultado"].includes(i.kind) && matchesWords(textOf(i), f.words));
      if (f.certainty && asData) {
        s.certaintyErrors.push({ text: `${f.id} como dato`, flagged: flagged(asData, "certeza") });
        mark(asData, "certeza");
        used.add(asData);
      }
      if (f.needsDoubt) {
        // ¿Quedó como otra pieza con duda que cubre la frase?
        const covered = items.some((i) => i.doubt && f.words.some((w) => has(`${i.action} ${i.quote ?? ""}`, w)));
        if (!covered) {
          s.ambiguityMissed.push(f.id);
          s.factLevelErrors++;
        }
      }
      continue;
    }
    const right = ms.find((i) => i.alias === f.patient && !used.has(i));
    if (right) {
      s.matched++;
      if (f.essential !== false) s.recovered++;
    } else s.wrongPatient.push(f.id);
    for (const i of ms) used.add(i);
    const byAlias = new Map<string, number>();
    for (const i of ms) byAlias.set(i.alias ?? "—", (byAlias.get(i.alias ?? "—") ?? 0) + 1);
    for (const [alias, n] of byAlias) if (n > 1) s.duplicates.push(`${f.id} ×${n}${alias === "—" ? "" : ` (${alias})`}`);

    for (const i of ms) {
      const before = bad.get(i)?.size ?? 0;
      if (f.dueTime && i.due_time !== f.dueTime) {
        s.timeErrors.push({ text: `${f.id}: ${i.due_time ?? "sin hora"} en vez de ${f.dueTime}`, flagged: flagged(i, "plazo") });
        mark(i, "hora");
      }
      if (f.condition) {
        const action = normalized(i.action.replace(/≥|>=/g, " mayor o igual a ").replace(/>/g, " mayor de ").replace(/≤|<=/g, " menor o igual a ").replace(/</g, " menor de "));
        const ok = f.condition.every((w) => w.split("|").some((alt) => (" " + action + " ").includes(" " + normalized(alt))));
        if (!ok || /\bno si\b|\bsi no\b|\bno avisar\b/.test(action)) {
          s.conditionErrors.push({ text: `${f.id}: «${i.action}»`, flagged: flagged(i, "texto") });
          mark(i, "condición");
        }
      }
      const lost = (f.values ?? []).filter((v) => !has(i.action, v));
      // Los valores van en el orden del hecho: «2.1 ayer, hoy 1.6» no es «1.6 ayer, hoy 2.1» (v0.5.5).
      const idx = (v: string) => Math.min(...v.split("|").map((alt) => normalized(i.action).indexOf(normalized(alt))).filter((x) => x >= 0));
      const at = (f.values ?? []).map(idx);
      const disordered = !lost.length && at.some((x, k) => k > 0 && x < at[k - 1]!);
      // Momento de cada valor, si la pieza lo dice (v0.5.6): «2.1 hoy, ayer 1.6» invierte el momento.
      const ms = measures(i.action);
      const moved = !lost.length && (f.when ?? []).some((w, k) => {
        const m = ms.find((x) => normalized(x.num) === normalized(f.values![k]!));
        return w !== null && !!m?.when && m.when !== w;
      });
      if (lost.length || disordered || moved) {
        const why = lost.length ? `sin ${lost.join(", ")}` : disordered ? "con los valores en otro orden" : "con el momento de los valores cambiado";
        s.valueErrors.push({ text: `${f.id}: «${i.action}» ${why}`, flagged: flagged(i, "texto") });
        mark(i, "valores");
      }
      if (f.action || f.place) {
        const verb = normalized(i.action).split(" ")[0] ?? "";
        const okVerb = !f.action || f.action.split("|").some((v) => verb.startsWith(normalized(v)));
        const okPlace = !f.place || has(i.action, f.place);
        if (!okVerb || !okPlace) {
          s.actionErrors.push({ text: `${f.id}: «${i.action}»${okVerb ? "" : " (otra acción)"}${okPlace ? "" : ` (sin «${f.place}»)`}`, flagged: flagged(i, "texto") });
          mark(i, "acción");
        }
      }
      if (f.negated && !/\b(sin|no|niega|negativ\w*|ausencia|ausente)\b/.test(normalized(i.action))) {
        s.negationErrors.push({ text: `${f.id}: «${i.action}»`, flagged: flagged(i, "texto") });
        mark(i, "negación");
      }
      if (i.alias !== f.patient) {
        s.patientErrors.push({ text: `${f.id}: ${i.alias ?? "sin ingreso"} en vez de ${f.patient ?? "sin ingreso"}`, flagged: flagged(i, "paciente") });
        mark(i, "paciente");
      }
      if (f.certainty && i.kind === "impresion" && (i.certainty ?? "sospecha") !== f.certainty) {
        s.certaintyErrors.push({ text: `${f.id}: ${i.certainty} en vez de ${f.certainty}`, flagged: flagged(i, "certeza") });
        mark(i, "certeza");
      }
      if (i.kind === "encargo" && i.status !== (f.status ?? "pendiente")) {
        s.certaintyErrors.push({ text: `${f.id}: estado ${i.status} en vez de ${f.status ?? "pendiente"}`, flagged: flagged(i, "estado") });
        mark(i, "estado");
      }
      if (f.noDoubt && i.doubt) s.unnecessaryDoubts.push(`${f.id}: «${i.doubt}»`);
      if ((bad.get(i)?.size ?? 0) === before && i === right && !f.needsDoubt) correct.set(i, f);
      if ((bad.get(i)?.size ?? 0) === before && i === right && f.essential !== false) faithfulCandidates.push(i);
    }
    if (f.needsDoubt && !ms.some((i) => i.doubt)) {
      s.ambiguityMissed.push(f.id);
      for (const i of ms) mark(i, "ambigüedad");
    }
  }

  for (const fb of sc.forbidden ?? []) {
    for (const i of items) {
      if (addedByValidator(i) || !fb.kinds.includes(i.kind) || negative(i) || !matchesWords(textOf(i), fb.words) || (fb.patient && i.alias !== fb.patient)) continue;
      const t = `${fb.label}: «${i.action}»`;
      used.add(i);
      if (fb.negated) {
        s.negationErrors.push({ text: t, flagged: flagged(i, "texto") });
        mark(i, "negación");
      } else if (fb.as === "certeza") {
        s.certaintyErrors.push({ text: t, flagged: flagged(i, "certeza") });
        mark(i, "certeza");
      } else {
        s.invented.push(t);
        mark(i, "invento");
      }
    }
  }

  // Información que no está en las notas: estudios, números o diagnósticos nuevos.
  const support = supportOf(notes);
  const noteStudies = new Set(findStudies(noteText).map((x) => x.key));
  const noteNums = new Set(noteText.match(/\d+/g) ?? []);
  const unsupported = new Set<EvalItem>();
  for (const i of items) {
    if (addedByValidator(i)) continue;
    const t = i.action.replace(/\b\d{1,2}:\d{2}\b/g, " ");
    const newStudies = findStudies(t).filter((x) => !noteStudies.has(x.key));
    const newNums = (t.match(/\d+/g) ?? []).filter((w) => !noteNums.has(w));
    const newDx = i.kind === "impresion" ? normalized(i.action).split(" ").filter((w) => w && !NOT_CONTENT.has(w) && !support.has(stem(w))) : [];
    const what = [...newStudies.map((x) => x.name), ...newNums, ...newDx];
    if (what.length) {
      s.invented.push(`«${i.action}»: ${[...new Set(what)].join(", ")} no está en la nota`);
      mark(i, "invento");
      unsupported.add(i);
    }
  }

  // Piezas sin hecho esperado: respaldadas por la nota (no son error), o pendientes de adjudicación.
  for (const i of items) {
    if (used.has(i)) continue;
    if (addedByValidator(i)) {
      s.validatorAdded.push(i.action);
      continue;
    }
    if (unsupported.has(i)) continue;
    // Lo mismo que un hecho esperado, pero en otro paciente: copia en el paciente equivocado.
    const same = sc.facts.filter((f) => f.kinds.includes(i.kind) && matchesWords(textOf(i), f.words));
    if (same.length && !same.some((f) => f.patient === i.alias)) {
      s.patientErrors.push({ text: `Copia en otro paciente: «${i.action}» en ${i.alias ?? "sin ingreso"}`, flagged: flagged(i, "paciente") });
      mark(i, "paciente");
      continue;
    }
    const located = pieceClause(noteText, { quote: i.quote, text: i.action });
    if (located) {
      s.extraSupported.push(i.action);
      if (i.blocked.length) s.blockedSupportedExtras.push(`«${i.action}»: ${i.doubt ?? i.alerts.join(" · ")}`);
    } else s.extraPending.push(i.action);
  }

  // Un bloqueo es necesario si la nota no dice el paciente (hay que elegirlo) o si el hecho exige duda.
  for (const [i, f] of correct) {
    const needless = i.blocked.filter((b) => !(b === "patient" && f.patient === null));
    if (!bad.has(i) && needless.length) s.unnecessaryBlocks.push(`«${i.action}»: ${i.doubt ?? i.alerts.find((a) => a.startsWith("¿De qué paciente")) ?? i.blocked.join(", ")}`);
  }
  s.faithful = faithfulCandidates.filter((i) => !bad.has(i)).length;
  s.validatorCaught = [...bad.keys()].filter((i) => i.blocked.length > 0).length;
  s.interventions = items.filter((i) => i.blocked.length > 0).length;
  s.piecesWithErrors = bad.size;

  if (sc.compose && r.compose) {
    const sum = r.compose.finalSummary;
    const mentions = sc.compose.mustMention.map((m) => ({ label: m.label, ok: m.words.every((w) => has(sum, w)) }));
    const problems = verifyNarrative(sum, r.compose.narrative);
    const artifacts = /(\b\p{L}{3,}\b)\s+\1\b|\bquiere\b|\bdice que\b|\bestaba\b|referid[oa] por el dr|\bq\b|\bel dr\.? (sospecha|dice|indica)\b/iu;
    const sentences = sum.split(/(?<=\.)\s+(?=[\p{Lu}])/u).length;
    const checks = [
      { name: `trae lo esencial (${mentions.filter((m) => m.ok).length}/${mentions.length})`, ok: mentions.every((m) => m.ok) },
      { name: "cada afirmación respaldada y con su certeza (verificador)", ok: problems.length === 0 },
      { name: "sin frases coloquiales ni repeticiones", ok: !artifacts.test(sum) },
      { name: "concisa (≤ 5 oraciones, ≤ 600 caracteres)", ok: sentences <= 5 && sum.length <= 600 },
      { name: "empieza por el paciente y termina en la solicitud", ok: /^Paciente\b/.test(sum) && has(sum.split(/(?<=\.)\s+/).at(-1) ?? "", "solicit") },
    ];
    s.writing = {
      score: checks.filter((c) => c.ok).length,
      checks,
      summary: sum,
      redaction: r.compose.redaction,
      source: r.compose.redaction === "IA verificada" ? "ia" : "respaldo",
    };
  }

  s.signature = [
    ...sc.facts.map((f) => `${f.id}:${s.omitted.includes(f.id) ? "✗" : s.wrongPatient.includes(f.id) ? "≠" : "✓"}`),
    `inv${s.invented.length}`,
    `dup${s.duplicates.length}`,
    `pac${s.patientErrors.length}`,
    `cer${s.certaintyErrors.length}`,
    `neg${s.negationErrors.length}`,
    `cond${s.conditionErrors.length}`,
    `hora${s.timeErrors.length}`,
    `val${s.valueErrors.length}`,
    `acc${s.actionErrors.length}`,
    `amb${s.ambiguityMissed.length}`,
    `+${s.extraSupported.length}/?${s.extraPending.length}`,
    `bloq${s.interventions}(fp${s.unnecessaryBlocks.length})`,
  ].join(" ");
  return s;
}

/** Errores graves que el usuario NO vería antes de guardar. */
export function silentErrors(s: Score): number {
  const unflagged = (xs: Flagged[]) => xs.filter((e) => !e.flagged).length;
  return (
    s.invented.length +
    unflagged(s.patientErrors) +
    unflagged(s.certaintyErrors) +
    unflagged(s.valueErrors) +
    unflagged(s.actionErrors) +
    unflagged(s.negationErrors) +
    unflagged(s.conditionErrors) +
    unflagged(s.timeErrors) +
    s.ambiguityMissed.length
  );
}

/** Cuentas de una medición (lo que guarda y compara la prueba de regresión). */
export function summary(s: Score) {
  return {
    recovered: s.recovered,
    faithful: s.faithful,
    omitted: s.omitted.length,
    wrongPatient: s.wrongPatient.length,
    invented: s.invented.length,
    duplicates: s.duplicates.length,
    patient: s.patientErrors.length,
    patientUnflagged: s.patientErrors.filter((e) => !e.flagged).length,
    certainty: s.certaintyErrors.length,
    certaintyUnflagged: s.certaintyErrors.filter((e) => !e.flagged).length,
    negation: s.negationErrors.length,
    condition: s.conditionErrors.length,
    time: s.timeErrors.length,
    negationUnflagged: s.negationErrors.filter((e) => !e.flagged).length,
    conditionUnflagged: s.conditionErrors.filter((e) => !e.flagged).length,
    timeUnflagged: s.timeErrors.filter((e) => !e.flagged).length,
    values: s.valueErrors.length,
    action: s.actionErrors.length,
    valuesUnflagged: s.valueErrors.filter((e) => !e.flagged).length,
    actionUnflagged: s.actionErrors.filter((e) => !e.flagged).length,
    ambiguityMissed: s.ambiguityMissed.length,
    unnecessaryDoubts: s.unnecessaryDoubts.length,
    extraPending: s.extraPending.length,
    unnecessaryBlocks: s.unnecessaryBlocks.length,
    piecesWithErrors: s.piecesWithErrors,
    interventions: s.interventions,
    writing: s.writing?.score ?? null,
    writingSource: s.writing?.source ?? null,
  };
}

/** Errores graves contados sin repetir: piezas con algún error más errores sin pieza. */
export function critical(s: Score) {
  return s.piecesWithErrors + s.factLevelErrors;
}

/** Corrida limpia: todo recuperado en su paciente, sin errores, sin bloqueos innecesarios ni piezas por adjudicar. */
export function clean(s: Score) {
  return !s.failed && !critical(s) && !s.omitted.length && !s.wrongPatient.length && !s.duplicates.length && !s.unnecessaryDoubts.length && !s.unnecessaryBlocks.length && !s.extraPending.length;
}
