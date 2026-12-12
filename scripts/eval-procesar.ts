/**
 * Evaluación de /procesar y de la solicitud redactada con el modelo real (Workers AI).
 * Solo notas ficticias (scripts/eval/scenarios.ts). No usa el bot de producción ni su base:
 * corre el mismo código del Worker sobre una base en memoria y con Telegram simulado.
 *
 *   NODE_USE_ENV_PROXY=1 CLOUDFLARE_ACCOUNT_ID=… [CLOUDFLARE_API_TOKEN=…] npx tsx scripts/eval-procesar.ts \
 *     [--runs 5] [--concurrency 4] [--only eco,ambigua] [--out docs/eval/v0.5.2] [--regressions test/fixtures/regresion]
 *     [--max-neurons 5000] [--resume] [--report-only]
 *
 * La cuota gratuita de Workers AI (10.000 neuronas por día) es de la cuenta: la comparte el bot de
 * producción. --max-neurons (por defecto 5000) deja de lanzar corridas al llegar a ese gasto, para no
 * dejar al bot sin IA. Cada corrida se guarda apenas termina en <out>/corridas.jsonl; --resume
 * retoma las que faltan (otro día) y --report-only rehace el informe sin llamar al modelo.
 *
 * Escribe:
 *   <out>/informe.md     tabla por escenario, variabilidad, ejemplos y redacciones
 *   <out>/corridas.jsonl una línea por corrida: respuesta cruda, piezas, validador, medición
 *   <regressions>/*.json las corridas con algún error, para test/regresion.test.ts
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_MODEL, RestAiRunner, type AiRunner } from "../src/ai/interpreter";
import { runScenario, type RunRecord } from "./eval/run";
import { SCENARIOS, type Scenario } from "./eval/scenarios";
import { scoreRun, silentErrors, summary, type Score } from "./eval/score";

const args = process.argv.slice(2);
const opt = (name: string, def: string) => (args.includes(name) ? args[args.indexOf(name) + 1]! : def);
const runs = Number(opt("--runs", "5"));
const concurrency = Number(opt("--concurrency", "4"));
const only = opt("--only", "").split(",").filter(Boolean);
const outDir = opt("--out", "docs/eval/v0.5.2");
const regDir = opt("--regressions", "test/fixtures/regresion");
const model = process.env.EVAL_MODEL ?? DEFAULT_MODEL;
const maxNeurons = Number(opt("--max-neurons", "5000"));
const resume = args.includes("--resume") || args.includes("--report-only");
const reportOnly = args.includes("--report-only");
const jsonl = `${outDir}/corridas.jsonl`;

/** Precio del catálogo de Workers AI (API /ai/models/search, consultado el 2026-12-12). */
const PRICE = { input: 0.35, output: 0.75 }; // USD por millón de tokens

class Retrying implements AiRunner {
  constructor(private inner: AiRunner) {}
  async run(m: string, input: Record<string, unknown>): Promise<unknown> {
    for (let k = 0; ; k++) {
      try {
        return await this.inner.run(m, input);
      } catch (e) {
        if (k >= 3) throw e;
        await new Promise((r) => setTimeout(r, 2000 * 2 ** k));
      }
    }
  }
}

function runner(): AiRunner {
  const acct = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!acct) throw new Error("Falta CLOUDFLARE_ACCOUNT_ID");
  return new Retrying(new RestAiRunner(acct, process.env.CLOUDFLARE_API_TOKEN ?? "dummy"));
}

interface Done {
  sc: Scenario;
  k: number;
  r: RunRecord;
  s: Score;
}

const scenarios = SCENARIOS.filter((s) => !only.length || only.includes(s.id));
mkdirSync(outDir, { recursive: true });
const done: Done[] = [];
// Corridas ya guardadas (de un día anterior): se vuelven a medir con el código actual.
if (resume && existsSync(jsonl)) {
  for (const line of readFileSync(jsonl, "utf8").split("\n").filter(Boolean)) {
    const x = JSON.parse(line) as { scenario: string; run: number; record: RunRecord };
    const sc = scenarios.find((s) => s.id === x.scenario);
    if (sc && x.record && !x.record.failed) done.push({ sc, k: x.run, r: x.record, s: scoreRun(sc, x.record) });
  }
} else if (!reportOnly) writeFileSync(jsonl, "");
const jobs = reportOnly
  ? []
  : scenarios.flatMap((sc) => Array.from({ length: runs }, (_, k) => ({ sc, k: k + 1 }))).filter((j) => !done.some((d) => d.sc === j.sc && d.k === j.k));
const ai = reportOnly ? null : runner();
let next = 0;
let neurons = 0;
let stopped = "";
const neuronsOf = (r: RunRecord) => ((r.usage as { neurons?: number } | null)?.neurons ?? 0) + ((r.compose?.ai?.usage as { neurons?: number } | null)?.neurons ?? 0);
async function worker() {
  while (next < jobs.length && !stopped) {
    if (neurons >= maxNeurons) {
      stopped = `se alcanzó el tope de ${maxNeurons} neuronas`;
      break;
    }
    const { sc, k } = jobs[next++]!;
    let r: RunRecord;
    try {
      r = await runScenario(sc, model, ai!);
    } catch (e) {
      r = { scenario: sc.id, attempts: 0, raw: null, ms: 0, usage: null, failed: String(e).slice(0, 300), items: [], corrections: [], warnings: [], preview: "", compose: null };
    }
    if (/daily free allocation|4006/.test(r.failed ?? "")) {
      stopped = "se agotó la cuota diaria gratuita de Workers AI";
      break;
    }
    neurons += neuronsOf(r);
    const s = scoreRun(sc, r);
    done.push({ sc, k, r, s });
    appendFileSync(jsonl, JSON.stringify({ scenario: sc.id, run: k, record: r }) + "\n");
    console.log(`${sc.id} #${k}: ${s.failed ? `FALLÓ ${s.failed}` : `${s.recovered}/${s.essential} · ${s.signature}`}${s.writing ? ` · redacción ${s.writing.score}/5 (${s.writing.redaction})` : ""} · ${r.ms} ms · ${Math.round(neuronsOf(r))} neuronas`);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
if (stopped) console.log(`\nDetenida: ${stopped}. Faltan ${jobs.length - next} corrida(s); retomar con --resume.`);
done.sort((a, b) => scenarios.indexOf(a.sc) - scenarios.indexOf(b.sc) || a.k - b.k);

// ───────────── Informe ─────────────
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const median = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) / 2)]! : 0;
};
const sd = (xs: number[]) => {
  const m = sum(xs) / xs.length;
  return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / xs.length);
};
const tokens = (d: Done) => {
  const p = (d.r.usage?.prompt_tokens ?? 0) + (d.r.compose?.ai?.usage?.prompt_tokens ?? 0);
  const c = (d.r.usage?.completion_tokens ?? 0) + (d.r.compose?.ai?.usage?.completion_tokens ?? 0);
  return { p, c, usd: (p * PRICE.input + c * PRICE.output) / 1e6 };
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const fence = (s: string) => "```\n" + s + "\n```";
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const md: string[] = [
  `# Evaluación de /procesar y de la solicitud redactada · v0.5.2`,
  "",
  `Modelo: \`${model}\` (Workers AI, temperatura 0) · ${scenarios.length} escenarios ficticios × ${runs} corridas: **${done.length} de ${scenarios.length * runs} completas** · ${new Date().toISOString().slice(0, 16)} UTC.`,
  `Neuronas de Workers AI usadas por corrida (promedio): ${done.length ? Math.round(done.reduce((a, d) => a + neuronsOf(d.r), 0) / done.length) : 0} (la cuota gratuita es de 10.000 por día y la comparte el bot).`,
  "Sin bot de producción ni base real: el código del Worker sobre una base en memoria. Precio del catálogo de Workers AI: USD 0,35 por millón de tokens de entrada y 0,75 por millón de salida.",
  "",
  "## Cómo leer la tabla",
  "",
  "- **Recuperada**: hechos esenciales encontrados (suma de las corridas / total posible).",
  "- **Omitida**: hechos o detalles (hora) que faltaron, en total.",
  "- **Inventada**: piezas con estudios, números o diagnósticos que no están en la nota, o algo negado/corregido que aparece igual.",
  "- **Duplicados**: el mismo hecho guardado dos veces para el mismo paciente.",
  "- **Paciente**: piezas en otro paciente o asignadas cuando la nota no dice de quién es. Entre paréntesis, cuántas NO quedaron señaladas (⚠️) antes de guardar.",
  "- **Certeza/estado**: sospecha guardada con otra certeza o como dato; encargo marcado hecho/en espera sin que la nota lo diga. Entre paréntesis, sin señalar.",
  "- **Ambigüedad**: referencia vaga que quedó sin duda (se podría guardar sin aclarar). Aparte, dudas puestas donde la referencia era clara.",
  "- **Redacción**: calidad del resumen de la solicitud, 0–5 (5 comprobaciones automáticas; ver abajo). Promedio.",
  "- **Tiempo**: mediana de /procesar (+ la redacción con IA). **Costo**: promedio por corrida, ambas llamadas.",
  "- **Variabilidad**: cuántos resultados distintos dieron las corridas del mismo escenario (1 = siempre igual) y desvío de la recuperación.",
  "",
  "## Resultados por escenario",
  "",
  "| Escenario | Recuperada | Omitida | Inventada | Duplicados | Paciente | Certeza/estado | Ambigüedad | Redacción | Tiempo | Costo | Variabilidad |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|",
];
const T = { rec: 0, ess: 0, om: 0, inv: 0, dup: 0, pac: 0, pacS: 0, cer: 0, cerS: 0, amb: 0, unn: 0, usd: 0, fail: 0 };
for (const sc of scenarios) {
  const ds = done.filter((d) => d.sc === sc);
  const ss = ds.map((d) => d.s);
  const c = (f: (s: Score) => number) => sum(ss.map(f));
  const row = {
    rec: c((s) => s.recovered), ess: c((s) => s.essential), om: c((s) => s.omitted.length), inv: c((s) => s.invented.length),
    dup: c((s) => s.duplicates.length), pac: c((s) => s.patientErrors.length), pacS: c((s) => s.patientErrors.filter((e) => !e.flagged).length),
    cer: c((s) => s.certaintyErrors.length), cerS: c((s) => s.certaintyErrors.filter((e) => !e.flagged).length),
    amb: c((s) => s.ambiguityMissed.length), unn: c((s) => s.unnecessaryDoubts.length), fail: ss.filter((s) => s.failed).length,
    usd: sum(ds.map((d) => tokens(d).usd)),
  };
  for (const k of Object.keys(T) as (keyof typeof T)[]) T[k] += row[k];
  const writing = ss.filter((s) => s.writing).map((s) => s.writing!.score);
  const ms = median(ds.map((d) => d.r.ms));
  const msC = median(ds.map((d) => d.r.compose?.ai?.ms ?? 0));
  const sigs = new Set(ss.map((s) => s.signature)).size;
  const recalls = ss.map((s) => s.recovered / s.essential);
  md.push(
    `| ${sc.id}${row.fail ? ` (${row.fail} fallo/s)` : ""} | ${row.rec}/${row.ess} (${pct(row.rec / row.ess)}) | ${row.om} | ${row.inv} | ${row.dup} | ${row.pac} (${row.pacS}) | ${row.cer} (${row.cerS}) | ${row.amb}${row.unn ? ` · ${row.unn} de más` : ""} | ${writing.length ? (sum(writing) / writing.length).toFixed(1) : "—"} | ${secs(ms)}${msC ? ` + ${secs(msC)}` : ""} | $${(row.usd / ds.length).toFixed(5)} | ${sigs}/${ss.length}${ss.length > 1 ? ` · σ ${pct(sd(recalls))}` : ""} |`,
  );
}
const allMs = done.map((d) => d.r.ms).filter((x) => x > 0);
const allW = done.filter((d) => d.s.writing).map((d) => d.s.writing!.score);
md.push(
  `| **Total** | **${T.rec}/${T.ess} (${pct(T.rec / T.ess)})** | **${T.om}** | **${T.inv}** | **${T.dup}** | **${T.pac} (${T.pacS})** | **${T.cer} (${T.cerS})** | **${T.amb}**${T.unn ? ` · ${T.unn} de más` : ""} | **${allW.length ? (sum(allW) / allW.length).toFixed(1) : "—"}** | mediana ${secs(median(allMs))} · máx ${secs(Math.max(...allMs))} | $${(T.usd / done.length).toFixed(5)}/corrida · $${T.usd.toFixed(4)} total | |`,
  "",
);
const perfect = done.filter((d) => !d.s.failed && !d.s.omitted.length && !silentErrors(d.s) && !d.s.duplicates.length && !d.s.patientErrors.length && !d.s.certaintyErrors.length && !d.s.unnecessaryDoubts.length).length;
md.push(
  `- Corridas sin ningún error: **${perfect}/${done.length}**.`,
  `- Corridas con algún error grave que el usuario NO vería antes de guardar (inventado, paciente o certeza sin señalar, ambigüedad sin duda): **${done.filter((d) => silentErrors(d.s) > 0).length}/${done.length}**.`,
  `- Fallos del modelo (respuesta inválida o sin respuesta, después de reintentar): **${T.fail}**. Corridas que necesitaron un segundo intento: **${done.filter((d) => d.r.attempts > 1).length}**.`,
  `- Tokens por corrida (promedio): ${Math.round(sum(done.map((d) => tokens(d).p)) / done.length)} de entrada · ${Math.round(sum(done.map((d) => tokens(d).c)) / done.length)} de salida.`,
  "",
);

md.push("## Variabilidad por hecho (en cuántas corridas se recuperó)", "", "| Escenario | Hechos |", "|---|---|");
for (const sc of scenarios) {
  const ss = done.filter((d) => d.sc === sc).map((d) => d.s);
  md.push(`| ${sc.id} | ${sc.facts.map((f) => `${f.id} ${ss.filter((s) => !s.omitted.includes(f.id)).length}/${ss.length}`).join(" · ")} |`);
}
md.push("");

md.push(
  "## Redacción de la solicitud",
  "",
  "Comprobaciones (1 punto cada una): trae lo esencial · cada afirmación respaldada y con su certeza (el mismo verificador que usa el bot) · sin frases coloquiales ni repeticiones · concisa · empieza por el paciente y termina en la solicitud.",
  "Si la redacción con IA no pasa el verificador, el bot muestra la versión sin IA: la calificación es la de lo que vería el usuario.",
  "",
);
for (const sc of scenarios.filter((x) => x.compose)) {
  const ds = done.filter((d) => d.sc === sc && d.s.writing);
  if (!ds.length) continue;
  md.push(`### ${sc.id} · solicitud de ${sc.compose!.study}`, "");
  for (const d of ds) {
    const w = d.s.writing!;
    const c = d.r.compose!;
    md.push(`- Corrida ${d.k} · **${w.score}/5** · ${w.redaction}`);
    md.push(`  - Sin IA: ${c.plainSummary}`);
    if (c.ai?.proposed) md.push(`  - IA: ${c.ai.proposed}`);
    if (c.ai?.problems.length) md.push(`  - Verificador: ${c.ai.problems.slice(0, 3).join("; ")}`);
    const bad = w.checks.filter((x) => !x.ok).map((x) => x.name);
    if (bad.length) md.push(`  - ✗ ${bad.join(" · ")}`);
  }
  md.push("");
}

md.push("## Errores por escenario (todas las corridas)", "");
for (const sc of scenarios) {
  const ds = done.filter((d) => d.sc === sc);
  const lines: string[] = [];
  for (const d of ds) {
    const s = d.s;
    const e = [
      ...(s.failed ? [`falló: ${s.failed}`] : []),
      ...s.omitted.map((x) => `omitida ${x}`),
      ...s.invented.map((x) => `inventada ${x}`),
      ...s.duplicates.map((x) => `duplicado ${x}`),
      ...s.patientErrors.map((x) => `paciente ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.certaintyErrors.map((x) => `certeza ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.ambiguityMissed.map((x) => `ambigüedad sin duda: ${x}`),
      ...s.unnecessaryDoubts.map((x) => `duda de más: ${x}`),
    ];
    if (e.length) lines.push(`- Corrida ${d.k}: ${e.join(" · ")}`);
  }
  md.push(`### ${sc.id} · ${sc.title}`, "", `Notas: ${sc.notes.map(([h, t]) => `[${h}] «${t}»`).join(" ")}`, "", ...(lines.length ? lines : ["- Sin errores en ninguna corrida."]), "");
  const first = ds.find((d) => !d.s.failed) ?? ds[0]!;
  md.push(
    `<details><summary>Corrida ${first.k}: respuesta cruda, validador y vista previa</summary>`,
    "",
    fence(typeof first.r.raw === "string" ? first.r.raw : JSON.stringify(first.r.raw, null, 1)),
    "",
    `Validador · ajustes: ${first.r.corrections.length ? first.r.corrections.join(" | ") : "ninguno"}`,
    "",
    `Validador · para revisión: ${first.r.warnings.length ? first.r.warnings.join(" | ") : "nada"}`,
    "",
    fence(first.r.preview),
    "",
    "</details>",
    "",
  );
}

writeFileSync(`${outDir}/informe.md`, md.join("\n"));
// Corridas con errores → pruebas de regresión (se reproducen con la respuesta grabada).
mkdirSync(regDir, { recursive: true });
let saved = 0;
for (const d of done) {
  const s = d.s;
  const bad = s.failed || s.omitted.length || s.invented.length || s.duplicates.length || s.patientErrors.length || s.certaintyErrors.length || s.ambiguityMissed.length || s.unnecessaryDoubts.length || (s.writing && s.writing.score < 5);
  if (!bad || d.r.raw === null || s.failed) continue;
  writeFileSync(
    `${regDir}/${d.sc.id}-r${d.k}.json`,
    JSON.stringify({ scenario: d.sc.id, run: d.k, model, recorded: new Date().toISOString().slice(0, 10), responses: [d.r.raw, ...(d.r.compose?.aiRaw ? [d.r.compose.aiRaw] : [])], score: summary(s) }, null, 1) + "\n",
  );
  saved++;
}
console.log(`\nInforme: ${outDir}/informe.md · ${saved} corrida(s) con errores guardada(s) en ${regDir}`);
