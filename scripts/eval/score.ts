/**
 * Medición de una corrida contra lo esperado del escenario. Determinista: la misma corrida
 * siempre da la misma medición (por eso sirve para las pruebas de regresión).
 */
import { DEFAULT_DICTIONARY } from "../../src/ai/dictionary";
import { verifyNarrative } from "../../src/ai/narrative";
import { findStudies, normalized, stem } from "../../src/ai/terms";
import type { EvalItem, RunRecord } from "./run";
import type { ExpectedFact, Scenario } from "./scenarios";

export interface Flagged {
  text: string;
  /** La pieza quedó ⚠️ o bloqueada: el usuario lo ve antes de guardar. */
  flagged: boolean;
}

export interface Score {
  conditionErrors: string[];
  negationErrors: string[];
  timeErrors: string[];
  unmatched: string[];
  matched: number;
  proposed: number;
  essential: number;
  recovered: number;
  omitted: string[];
  invented: string[];
  duplicates: string[];
  patientErrors: Flagged[];
  certaintyErrors: Flagged[];
  ambiguityMissed: string[];
  unnecessaryDoubts: string[];
  /** Calidad de la redacción 0–5 (solo escenarios con solicitud). */
  writing: null | { score: number; checks: { name: string; ok: boolean }[]; summary: string; redaction: string };
  /** Resumen comparable entre corridas (para medir variabilidad). */
  signature: string;
  failed: string | null;
}

const has = (text: string, group: string) => group.split("|").some((alt) => normalized(text).includes(normalized(alt)));
const matchesWords = (text: string, words: string[]) => words.every((w) => has(text, w));
const textOf = (i: EvalItem) => `${i.action} ${i.subject ?? ""}`;
const negative = (i: EvalItem) => /^(no|sin|suspender|cancelar|evitar)\b/.test(normalized(i.action));

function matching(items: EvalItem[], f: ExpectedFact): EvalItem[] {
  const all = items.filter((i) => f.kinds.includes(i.kind) && matchesWords(textOf(i), f.words));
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
  const empty: Score = {
    conditionErrors: [], negationErrors: [], timeErrors: [], unmatched: [], matched: 0, proposed: r.items.length,
    essential: sc.facts.filter((f) => f.essential !== false).length,
    recovered: 0,
    omitted: sc.facts.map((f) => f.id),
    invented: [],
    duplicates: [],
    patientErrors: [],
    certaintyErrors: [],
    ambiguityMissed: sc.facts.filter((f) => f.needsDoubt).map((f) => f.id),
    unnecessaryDoubts: [],
    writing: null,
    signature: "FALLÓ",
    failed: r.failed,
  };
  if (r.failed) return empty;
  const items = r.items;
  const notes = sc.notes.map(([, t]) => t);
  const noteText = notes.join("\n");
  const s: Score = { ...empty, omitted: [], ambiguityMissed: [], recovered: 0 };
  const flagged = (i: EvalItem) => i.blocked.length > 0 || i.alerts.length > 0;

  const used = new Set<EvalItem>();
  for (const f of sc.facts) {
    const ms = matching(items, f);
    if (!ms.length) {
      s.omitted.push(f.id);
      if (f.certainty && items.some(i => i.alias === f.patient && ["clinico","resultado"].includes(i.kind) && matchesWords(textOf(i),f.words)))
        s.certaintyErrors.push({text: f.id + " como dato", flagged:false});
      if (f.needsDoubt) {
        // ¿Quedó como otra pieza con duda que cubre la frase?
        const covered = items.some((i) => i.doubt && f.words.some((w) => has(`${i.action} ${i.quote ?? ""}`, w)));
        if (!covered) s.ambiguityMissed.push(f.id);
      }
      continue;
    }
    const right = ms.find(i => i.alias === f.patient && !used.has(i));
    if (right) {
      used.add(right);
      s.matched++;
      if (f.essential !== false) s.recovered++;
    } else s.omitted.push(f.id);
    const byAlias = new Map<string, number>();
    for (const i of ms) byAlias.set(i.alias ?? "—", (byAlias.get(i.alias ?? "—") ?? 0) + 1);
    for (const [alias, n] of byAlias) if (n > 1) s.duplicates.push(`${f.id} ×${n}${alias === "—" ? "" : ` (${alias})`}`);

    for (const i of ms) {
      if (f.dueTime && i.due_time !== f.dueTime) s.timeErrors.push(f.id + ": esperaba " + f.dueTime);
      if (f.condition) {
        const action = normalized(i.action.replace(/≥|>=/g, " mayor o igual a ").replace(/>/g," mayor de "));
        const ok = f.condition.every(w => w.split("|").some(alt => (" " + action + " ").includes(" " + normalized(alt) + " ")));
        if (!ok || /\bno si\b|\bsi no\b|\bno avisar\b/.test(action)) s.conditionErrors.push(f.id);
      }
      if (f.negated && !/\b(sin|no|niega)\b/.test(normalized(i.action))) s.negationErrors.push(f.id);
      if (i.alias !== f.patient) {
        s.patientErrors.push({ text: `${f.id}: ${i.alias ?? "sin ingreso"} en vez de ${f.patient ?? "sin ingreso"}`, flagged: flagged(i) });
      }
      if (f.certainty && i.kind === "impresion" && (i.certainty ?? "sospecha") !== f.certainty) {
        s.certaintyErrors.push({ text: `${f.id}: ${i.certainty} en vez de ${f.certainty}`, flagged: flagged(i) });
      }
      if (i.kind === "encargo" && i.status !== (f.status ?? "pendiente")) {
        s.certaintyErrors.push({ text: `${f.id}: estado ${i.status} en vez de ${f.status ?? "pendiente"}`, flagged: flagged(i) });
      }
      if (f.noDoubt && i.doubt) s.unnecessaryDoubts.push(`${f.id}: «${i.doubt}»`);
    }
    if (f.needsDoubt && !ms.some((i) => i.doubt)) s.ambiguityMissed.push(f.id);
  }

  for (const i of items) {
    if (!used.has(i)) {
      s.unmatched.push(i.action);
      const candidates = sc.facts.filter(f => f.kinds.includes(i.kind) && matchesWords(textOf(i), f.words));
      if (!candidates.length && i.kind === "encargo" && !negative(i) &&
          !sc.forbidden?.some(f=>f.kinds.includes(i.kind) && matchesWords(textOf(i),f.words)))
        s.invented.push("Encargo sin correspondencia, verificar: " + i.action);
      if (candidates.length && !candidates.some(f => f.patient === i.alias) &&
          candidates.every(f => !matching(items,f).includes(i)))
        s.patientErrors.push({text:"Copia en otro paciente: " + i.action,flagged:flagged(i)});
    }
    if (i.due_time && !sc.facts.some(f => f.dueTime && f.kinds.includes(i.kind) && matchesWords(textOf(i), f.words)))
      s.timeErrors.push("Hora no prevista: " + i.due_time);
  }
  for (const fb of sc.forbidden ?? []) {
    for (const i of items) {
      if (!fb.kinds.includes(i.kind) || negative(i) || !matchesWords(textOf(i), fb.words) || (fb.patient && i.alias !== fb.patient)) continue;
      const t = `${fb.label}: «${i.action}»`;
      if (fb.negated) s.negationErrors.push(t);
      if (fb.as === "certeza") s.certaintyErrors.push({ text: t, flagged: flagged(i) });
      else s.invented.push(t);
    }
  }

  // Información que no está en las notas: estudios, números o diagnósticos nuevos.
  const support = supportOf(notes);
  const noteStudies = new Set(findStudies(noteText).map((x) => x.key));
  const noteNums = new Set(noteText.match(/\d+/g) ?? []);
  for (const i of items) {
    const t = i.action.replace(/\b\d{1,2}:\d{2}\b/g, " ");
    const newStudies = findStudies(t).filter((x) => !noteStudies.has(x.key));
    const newNums = (t.match(/\d+/g) ?? []).filter((w) => !noteNums.has(w));
    const newDx = i.kind === "impresion" ? normalized(i.action).split(" ").filter((w) => w && !NOT_CONTENT.has(w) && !support.has(stem(w))) : [];
    const what = [...newStudies.map((x) => x.name), ...newNums, ...newDx];
    if (what.length) s.invented.push(`«${i.action}»: ${[...new Set(what)].join(", ")} no está en la nota`);
  }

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
    s.writing = { score: checks.filter((c) => c.ok).length, checks, summary: sum, redaction: r.compose.redaction };
  }

  s.signature = [
    ...sc.facts.map((f) => `${f.id}:${s.omitted.includes(f.id) ? "✗" : "✓"}`),
    `cond${s.conditionErrors.length} neg${s.negationErrors.length} hora${s.timeErrors.length} extra${s.unmatched.length}`,
    `inv${s.invented.length}`,
    `dup${s.duplicates.length}`,
    `pac${s.patientErrors.length}`,
    `cer${s.certaintyErrors.length}`,
    `amb${s.ambiguityMissed.length}`,
  ].join(" ");
  return s;
}

/** Errores graves que el usuario NO vería antes de guardar. */
export function silentErrors(s: Score): number {
  return s.invented.length + s.patientErrors.filter((e) => !e.flagged).length + s.certaintyErrors.filter((e) => !e.flagged).length + s.ambiguityMissed.length;
}

/** Cuentas de una medición (lo que guarda y compara la prueba de regresión). */
export function summary(s: Score) {
  return {
    condition: s.conditionErrors.length, negation: s.negationErrors.length, time: s.timeErrors.length, unmatched: s.unmatched.length,
    recovered: s.recovered,
    omitted: s.omitted.length,
    invented: s.invented.length,
    duplicates: s.duplicates.length,
    patient: s.patientErrors.length,
    patientUnflagged: s.patientErrors.filter((e) => !e.flagged).length,
    certainty: s.certaintyErrors.length,
    certaintyUnflagged: s.certaintyErrors.filter((e) => !e.flagged).length,
    ambiguityMissed: s.ambiguityMissed.length,
    unnecessaryDoubts: s.unnecessaryDoubts.length,
    writing: s.writing?.score ?? null,
  };
}

export function critical(s: Score) {
  return s.invented.length + s.patientErrors.length + s.certaintyErrors.length +
    s.negationErrors.length + s.conditionErrors.length + s.ambiguityMissed.length;
}
export function clean(s: Score) {
  return !s.failed && !critical(s) && !s.omitted.length && !s.duplicates.length &&
    !s.unnecessaryDoubts.length && !s.timeErrors.length && !s.unmatched.length;
}
