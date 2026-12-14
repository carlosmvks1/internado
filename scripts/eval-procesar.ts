// Solo casos ficticios, SQLite en memoria y Telegram simulado. Ver docs/eval/seguridad.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Budget, dailyCapFor, FREE_DAILY_NEURONS, utcDay, usdOf as usd } from "./eval/budget";
import { EVAL_SOURCE, evalCredentials, fetchAiUsage, hostsProductionWorker } from "./eval/cloudflare";
import { parseArgs } from "node:util";
import { DEFAULT_MODEL, RestAiRunner } from "../src/ai/interpreter";
import { Meter, estimate } from "./eval/meter";
import { runScenario, type RunRecord } from "./eval/run";
import { SCENARIOS, HOLDOUT } from "./eval/scenarios";
import { clean, critical, scoreRun, silentErrors, summary, type Score } from "./eval/score";
import { append, history, hash, percentile, version, type Done } from "./eval/session";

const { values: args } = parseArgs({
  options: {
    "tope-diario": { type: "string" },
    "tope-usd": { type: "string" },
    "permitir-cuenta-del-bot": { type: "boolean" },
    live: { type: "boolean" },
    resume: { type: "boolean" },
    "report-only": { type: "boolean" },
    runs: { type: "string" },
    concurrency: { type: "string" },
    only: { type: "string" },
    out: { type: "string" },
    regressions: { type: "string" },
    "max-neurons": { type: "string" },
    "max-usd": { type: "string" },
    suite: { type: "string" },
  },
});
const reportOnly = !!args["report-only"];
if (reportOnly === !!args.live) throw new Error("Elegí --report-only o --live explícitamente");
const suite = args.suite ?? "diagnostic";
if (!["diagnostic", "full", "holdout"].includes(suite)) throw new Error("Suite desconocida");
const diagnostic = ["certezas", "multi_camas", "abreviaturas", "confirmada", "multi_siglas"];
const pool = suite === "holdout" ? HOLDOUT : SCENARIOS;
const only = args.only?.split(",") ?? (suite === "diagnostic" ? diagnostic : pool.map((s) => s.id));
if (only.some((id) => !pool.some((s) => s.id === id))) throw new Error("Escenario desconocido");
const scenarios = pool.filter((s) => only.includes(s.id));
const runs = Number(args.runs ?? (suite === "diagnostic" ? 1 : 5));
const concurrency = Number(args.concurrency ?? 1);
if (![runs, concurrency].every((x) => Number.isSafeInteger(x) && x > 0) || concurrency > 4 || runs > 100)
  throw new Error("Corridas 1–100, concurrencia 1–4");
const model = process.env.EVAL_MODEL ?? DEFAULT_MODEL;
estimate(model, 1, 1);
const v = version(model);
const outDir = args.out ?? ".eval/" + v.id.slice(0, 16) + (suite === "holdout" ? "-holdout" : "");
const regDir = args.regressions ?? "test/fixtures/regresion";
const jsonl = outDir + "/corridas.jsonl";
if (!reportOnly && !args.resume && existsSync(jsonl)) throw new Error("Ya hay datos: usá --resume u otro --out");
const done = history(jsonl, v.id, scenarios, runs);
const jobs = reportOnly
  ? []
  : scenarios
      .flatMap((sc) => Array.from({ length: runs }, (_, k) => ({ sc, k: k + 1 })))
      .filter((j) => !done.some((d) => d.sc === j.sc && d.k === j.k && !d.r.failed));
let stopped = "";
const stop = (reason?: string) => (stopped ||= reason ?? "");
if (jobs.length) {
  const BOT_RESERVE = 3000;
  const file = "docs/eval/presupuesto.jsonl";
  if (!existsSync(file)) throw new Error("Falta el registro conciliado");
  const cred = evalCredentials();
  if (!cred.dedicated && !args["permitir-cuenta-del-bot"]) throw new Error("Usá EVAL_CF_ACCOUNT_ID y EVAL_CF_API_TOKEN para evaluar.");
  if (!/^[a-f0-9]{32}$/i.test(cred.account)) throw new Error("Cuenta de evaluación inválida");
  const prod = await hostsProductionWorker(cred.account, cred.token);
  if (prod.shared && !args["permitir-cuenta-del-bot"]) {
    console.error(
      prod.known
        ? "La cuenta de evaluación aloja el Worker del bot (ronda-md): comparten la cuota gratuita de Workers AI.\nUsá una cuenta propia para evaluar (EVAL_CF_ACCOUNT_ID, EVAL_CF_API_TOKEN) o confirmá con --permitir-cuenta-del-bot."
        : "No se pudo comprobar si la cuenta de evaluación es la del bot: se trata como compartida.\nConfirmá con --permitir-cuenta-del-bot.",
    );
    process.exit(2);
  }
  const today = utcDay();
  // Consumo de hoy según Cloudflare (las analíticas llegan con unos minutos de atraso).
  let botToday = 0;
  let evalToday = 0;
  try {
    const u = await fetchAiUsage(cred.account, cred.token, `${today}T00:00:00Z`, `${utcDay(new Date(Date.now() + 864e5))}T00:00:00Z`);
    botToday = u.filter((x) => x.source !== EVAL_SOURCE).reduce((a, x) => a + x.neurons, 0);
    evalToday = u.filter((x) => x.source === EVAL_SOURCE).reduce((a, x) => a + x.neurons, 0);
  } catch (e) {
    if (prod.shared) {
      console.error(`No se pudo leer el consumo de hoy en Cloudflare y la cuenta es la del bot: no se evalúa a ciegas.\n${e}`);
      process.exit(2);
    }
  }
  const daily = Number(args["tope-diario"] ?? args["max-neurons"] ?? dailyCapFor(prod.shared));
  const totalUsd = Number(args["tope-usd"] ?? args["max-usd"] ?? 1);
  if (!Number.isFinite(daily) || daily <= 0 || !Number.isFinite(totalUsd) || totalUsd <= 0 || totalUsd > 1)
    throw new Error("Presupuesto inválido");
  const dailyNeurons = prod.shared ? Math.min(daily, dailyCapFor(true), Math.max(0, FREE_DAILY_NEURONS - BOT_RESERVE - botToday)) : daily;
  const ledger = new Budget(file, { totalUsd, dailyNeurons }, cred.account);
  ledger.lock();
  if (history(jsonl, v.id, scenarios, runs).length !== done.length)
    throw new Error("El registro cambió durante la preparación. Reanudá con --resume.");
  ledger.reconcile(today, evalToday, "Uso REST previo registrado por Cloudflare.");
  console.log(ledger.report());
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const rest = new RestAiRunner(cred.account, cred.token);
  async function worker() {
    while (!stopped && jobs.length) {
      if (utcDay() !== today) {
        stop("Nuevo día UTC: reanudá para conciliar");
        break;
      }
      const { sc, k } = jobs.shift()!;
      const meta = { scenario: sc.id, run: k, version: v, timestamp: new Date().toISOString(), attemptId: crypto.randomUUID() };
      const meter = new Meter(rest, ledger, (call) => append(outDir + "/llamadas.jsonl", { ...meta, call }), stop, sc.id + "#" + k);
      let r: RunRecord;
      const start = Date.now();
      try {
        r = await runScenario(sc, model, meter);
      } catch (e) {
        r = {
          scenario: sc.id,
          attempts: meter.calls.length,
          raw: null,
          ms: Date.now() - start,
          usage: null,
          failed: String(e).slice(0, 300),
          items: [],
          corrections: [],
          warnings: [],
          preview: "",
          compose: null,
        };
      }
      if (meter.error) r.failed = meter.error;
      r.calls = meter.calls;
      r.elapsedMs = Date.now() - start;
      const s = scoreRun(sc, r);
      append(jsonl, { ...meta, notes: sc.notes, record: r, score: s });
      const prior = done.findIndex((d) => d.sc === sc && d.k === k);
      if (prior >= 0) done.splice(prior, 1);
      done.push({ sc, k, r, s });
      console.log(sc.id, k, s.failed || s.signature, r.elapsedMs + " ms");
    }
  }
  try {
    const results = await Promise.allSettled(
      Array.from({ length: concurrency }, async () => {
        try {
          await worker();
        } catch (e) {
          stop("Falló el evaluador");
          throw e;
        }
      }),
    );
    for (const result of results) if (result.status === "rejected") throw result.reason;
  } finally {
    console.log(ledger.report());
    ledger.unlock();
  }
}
const complete = done.filter((d) => !d.r.failed).length;
const pending = scenarios.length * runs - complete;
if (stopped) console.error("Detenida:", stopped);
if (!done.length) throw new Error("Sin corridas compatibles para informar");
const neuronsOf = (r: RunRecord) => (r.calls ?? []).reduce((n, c) => n + c.n, 0);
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
  const calls = d.r.calls ?? [];
  const p = sum(calls.map((c) => c.usage?.prompt_tokens ?? 0));
  const c = sum(calls.map((c) => c.usage?.completion_tokens ?? 0));
  return { p, c, usd: usd(neuronsOf(d.r)) };
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const fence = (s: string) => "```\n" + s + "\n```";
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const pkgVersion = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
const md: string[] = [
  `# Evaluación de /procesar y de la solicitud redactada · v${pkgVersion}`,
  "",
  `Modelo: \`${model}\` (Workers AI, temperatura 0) · ${scenarios.length} escenarios ficticios × ${runs} corridas: **${complete} de ${scenarios.length * runs} completas** · ${new Date().toISOString().slice(0, 16)} UTC.`,
  `Neuronas de Workers AI usadas por corrida (promedio): ${done.length ? Math.round(done.reduce((a, d) => a + neuronsOf(d.r), 0) / done.length) : 0} (la cuota gratuita es de 10.000 por día y la comparte el bot).`,
  "Sin bot de producción ni base real: el código del Worker sobre una base en memoria. Costo estimado según el modelo a USD 0,011 por mil neuronas, antes de la franquicia.",
  "",
  "## Cómo leer la tabla",
  "",
  "- **Recuperada**: hechos esenciales encontrados en el paciente esperado (suma de las corridas / total posible).",
  "- **Omitida**: hechos que faltaron o quedaron sin paciente correcto, en total.",
  "- **Inventada**: piezas con estudios, números o diagnósticos que no están en la nota, o algo negado/corregido que aparece igual.",
  "- **Duplicados**: el mismo hecho guardado dos veces para el mismo paciente.",
  "- **Paciente**: piezas en otro paciente o asignadas cuando la nota no dice de quién es. Entre paréntesis, cuántas NO quedaron señaladas (⚠️) antes de guardar.",
  "- **Certeza/estado**: sospecha guardada con otra certeza o como dato; encargo marcado hecho/en espera sin que la nota lo diga. Entre paréntesis, sin señalar.",
  "- **Ambigüedad**: referencia vaga que quedó sin duda (se podría guardar sin aclarar). Aparte, dudas puestas donde la referencia era clara.",
  "- **Valores / acción** (tabla de medición): piezas que perdieron un valor de la nota («creatinina en disminución» sin 2.1 ni 1.6) y encargos con otro verbo operativo o sin el lugar («Solicitar» en vez de «Conseguir … en farmacia»).",
  "- **Redacción**: calidad del resumen de la solicitud, 0–5 (5 comprobaciones automáticas; ver abajo). Promedio. Si la redacción de la IA no pasó la verificación se mide el borrador de respaldo (armado por código): eso no mide al modelo, así que debajo de la tabla se separan las dos.",
  "- **Señalado**: la pieza quedó bloqueada por ESE problema (⛔ del campo o duda abierta). Una advertencia ⚠️ (p. ej. de hora) o un bloqueo de otro campo no cuenta.",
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
  if (!ds.length) {
    md.push(`| ${sc.id} | Sin datos |`);
    continue;
  }
  const ss = ds.map((d) => d.s);
  const c = (f: (s: Score) => number) => sum(ss.map(f));
  const row = {
    rec: c((s) => s.recovered),
    ess: c((s) => s.essential),
    om: c((s) => s.omitted.length),
    inv: c((s) => s.invented.length),
    dup: c((s) => s.duplicates.length),
    pac: c((s) => s.patientErrors.length),
    pacS: c((s) => s.patientErrors.filter((e) => !e.flagged).length),
    cer: c((s) => s.certaintyErrors.length),
    cerS: c((s) => s.certaintyErrors.filter((e) => !e.flagged).length),
    amb: c((s) => s.ambiguityMissed.length),
    unn: c((s) => s.unnecessaryDoubts.length),
    fail: ss.filter((s) => s.failed).length,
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
  `| **Total** | **${T.rec}/${T.ess} (${pct(T.rec / T.ess)})** | **${T.om}** | **${T.inv}** | **${T.dup}** | **${T.pac} (${T.pacS})** | **${T.cer} (${T.cerS})** | **${T.amb}**${T.unn ? ` · ${T.unn} de más` : ""} | **${allW.length ? (sum(allW) / allW.length).toFixed(1) : "—"}** | mediana ${secs(median(allMs))} · máx ${secs(Math.max(0, ...allMs))} | $${(T.usd / done.length).toFixed(5)}/corrida · $${T.usd.toFixed(4)} total | |`,
  "",
);
const perfect = done.filter((d) => clean(d.s) && (!d.sc.compose || d.s.writing?.score === 5)).length;
md.push(
  `- Corridas sin ningún error: **${perfect}/${done.length}**.`,
  `- Corridas con algún error grave que el usuario NO vería antes de guardar (inventado; paciente, certeza, valores, acción, negación, condición o plazo sin señalar; ambigüedad sin duda): **${done.filter((d) => silentErrors(d.s) > 0).length}/${done.length}**.`,
  `- Hechos recuperados y además fieles (pieza sin ningún error): **${sum(done.map((d) => d.s.faithful))}/${T.ess}** (recuperados: ${T.rec}).`,
  (() => {
    const w = done.filter((d) => d.s.writing).map((d) => d.s.writing!);
    const by = (src: "ia" | "respaldo") => w.filter((x) => x.source === src).map((x) => x.score);
    const avg = (xs: number[]) => (xs.length ? (sum(xs) / xs.length).toFixed(1) : "—");
    return `- Redacción: ${by("ia").length} de la IA verificada (promedio ${avg(by("ia"))}) · ${by("respaldo").length} del borrador de respaldo (promedio ${avg(by("respaldo"))}; armado por código, no mide al modelo).`;
  })(),
  `- Fallos del modelo (respuesta inválida o sin respuesta, después de reintentar): **${T.fail}**. Corridas que necesitaron un segundo intento: **${done.filter((d) => d.r.attempts > 1).length}**.`,
  `- Tokens por corrida (promedio): ${Math.round(sum(done.map((d) => tokens(d).p)) / done.length)} de entrada · ${Math.round(sum(done.map((d) => tokens(d).c)) / done.length)} de salida.`,
  "",
);

const valid = done.filter((d) => !d.r.failed);
const blocked = !!stopped || !!pending || done.some((d) => !clean(d.s) || (d.sc.compose && d.s.writing?.score !== 5));
// El código de salida es más estricto que los criterios de aceptación documentados: cualquier corrida con
// un error, una omisión, un bloqueo innecesario o una pieza por adjudicar lo pone en 2 (BLOQUEADO).
// Los criterios (umbrales de recuperación y de bloqueos) se evalúan después, por una persona, con este
// informe; un informe sin BLOQUEADO tampoco los da por cumplidos.
if (blocked || stopped) process.exitCode = 2;
md.push(
  "## Control de calidad",
  "",
  `**${blocked ? "BLOQUEADO" : "Sin fallos detectados en este subconjunto. Requiere revisión humana."}** · ${pending} pendientes · ${done.filter((d) => critical(d.s)).length} corridas con alertas críticas.`,
  "BLOQUEADO es automático y más estricto que los criterios de aceptación: lo activa cualquier corrida con un error, una omisión, un bloqueo innecesario, una pieza por adjudicar o una redacción por debajo de 5/5. Los criterios (p. ej. recuperación ≥ 95 %, bloqueos innecesarios ≤ 5 %) los evalúa una persona con este informe.",
  `Versión del informe: ${JSON.stringify(v)}`,
  "Los identificadores exactos de cada ejecución están en corridas.jsonl. La precisión es una aproximación por palabras, tipo y paciente, con una pieza por hecho. Las piezas extra requieren revisión. Una coincidencia no demuestra fidelidad clínica.",
  "Los percentiles incluyen solo corridas completas. El costo bruto suma las llamadas registradas en el último intento de cada corrida, incluidas reservas sin confirmar. Consultá el libro de consumo para el gasto acumulado.",
  "",
  "| Escenario | Sin errores / válidas | Precisión | Piezas con error | Negación | Condición | Plazo | Valores / acción | Otro paciente | Adicional respaldada / por adjudicar | Agregadas por el validador | Intervenciones (bloqueos innecesarios) | p50/p90/p95 total (ms) | p50 extracción/redacción (ms) | Tokens E/S | Neuronas | USD |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
);
for (const sc of [...scenarios, null]) {
  const rows = done.filter((d) => !sc || d.sc === sc);
  const ok = rows.filter((d) => !d.r.failed);
  const count = (f: (s: Score) => number) => sum(ok.map((d) => f(d.s)));
  const time = ok.map((d) => d.r.elapsedMs ?? d.r.ms);
  const n = sum(rows.map((d) => neuronsOf(d.r)));
  const matched = count((s) => s.matched),
    proposed = count((s) => s.proposed);
  md.push(
    "| " +
      [
        sc?.id ?? "Total",
        ok.filter((d) => clean(d.s)).length + "/" + ok.length,
        proposed ? matched + "/" + proposed + " (" + pct(matched / proposed) + ")" : "—",
        count((s) => s.piecesWithErrors + s.factLevelErrors),
        count((s) => s.negationErrors.length),
        count((s) => s.conditionErrors.length),
        count((s) => s.timeErrors.length),
        count((s) => s.valueErrors.length) + " / " + count((s) => s.actionErrors.length),
        count((s) => s.wrongPatient.length),
        count((s) => s.extraSupported.length) + " / " + count((s) => s.extraPending.length),
        count((s) => s.validatorAdded.length),
        count((s) => s.interventions) + " (" + count((s) => s.unnecessaryBlocks.length) + ")",
        ok.length ? [0.5, 0.9, 0.95].map((p) => percentile(time, p)).join("/") : "—",
        ok.length ? median(ok.map((d) => d.r.ms)) + "/" + median(ok.map((d) => d.r.compose?.ai?.ms ?? 0)) : "—",
        sum(rows.map((d) => tokens(d).p)) + "/" + sum(rows.map((d) => tokens(d).c)),
        n.toFixed(1),
        usd(n).toFixed(5),
      ].join(" | ") +
      " |",
  );
}
md.push(
  "",
  `Proporción sin errores semánticos detectados: ${valid.length ? pct(valid.filter((d) => clean(d.s)).length / valid.length) : "—"}.`,
  "",
);

md.push("## Variabilidad por hecho (en cuántas corridas se recuperó)", "", "| Escenario | Hechos |", "|---|---|");
for (const sc of scenarios) {
  const ss = done.filter((d) => d.sc === sc).map((d) => d.s);
  md.push(
    `| ${sc.id} | ${sc.facts.map((f) => `${f.id} ${ss.filter((s) => !s.omitted.includes(f.id)).length}/${ss.length}`).join(" · ")} |`,
  );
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
  if (!ds.length) continue;
  const lines: string[] = [];
  for (const d of ds) {
    const s = d.s;
    const e = [
      ...(s.failed ? [`falló: ${s.failed}`] : []),
      ...s.conditionErrors.map((x) => `condición ${x.text}${x.flagged ? " (señalado)" : ""}`),
      ...s.negationErrors.map((x) => `negación ${x.text}${x.flagged ? " (señalado)" : ""}`),
      ...s.timeErrors.map((x) => `plazo ${x.text}${x.flagged ? " (señalado)" : ""}`),
      ...s.valueErrors.map((x) => `valores ${x.text}${x.flagged ? " (señalado)" : ""}`),
      ...s.actionErrors.map((x) => `acción ${x.text}${x.flagged ? " (señalado)" : ""}`),
      ...s.extraPending.map((x) => "por adjudicar " + x),
      ...s.omitted.map((x) => `omitida ${x}${s.omittedFlagged.includes(x) ? " (el validador la agregó para revisar)" : ""}`),
      ...s.wrongPatient.map((x) => `en otro paciente ${x}`),
      ...s.unnecessaryBlocks.map((x) => `bloqueo innecesario ${x}`),
      ...s.invented.map((x) => `inventada ${x}`),
      ...s.duplicates.map((x) => `duplicado ${x}`),
      ...s.patientErrors.map((x) => `paciente ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.certaintyErrors.map((x) => `certeza ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.ambiguityMissed.map((x) => `ambigüedad sin duda: ${x}`),
      ...s.unnecessaryDoubts.map((x) => `duda de más: ${x}`),
    ];
    if (e.length) lines.push(`- Corrida ${d.k}: ${e.join(" · ")}`);
  }
  md.push(
    `### ${sc.id} · ${sc.title}`,
    "",
    `Notas: ${sc.notes.map(([h, t]) => `[${h}] «${t}»`).join(" ")}`,
    "",
    ...(lines.length ? lines : ["- Sin errores en ninguna corrida."]),
    "",
  );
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
if (!reportOnly) mkdirSync(regDir, { recursive: true });
let saved = 0;
for (const d of done) {
  const s = d.s;
  const bad = !clean(s) || (s.writing && s.writing.score < 5);
  if (reportOnly || !bad || d.r.raw === null || s.failed) continue;
  writeFileSync(
    `${regDir}/${d.sc.id}-r${d.k}-${hash(JSON.stringify([v.id, d.r.raw, d.r.compose?.aiRaw])).slice(0, 12)}.json`,
    JSON.stringify(
      {
        scenario: d.sc.id,
        run: d.k,
        model,
        recorded: new Date().toISOString().slice(0, 10),
        responses: [d.r.raw, ...(d.r.compose?.aiRaw ? [d.r.compose.aiRaw] : [])],
        score: summary(s),
      },
      null,
      1,
    ) + "\n",
  );
  saved++;
}
console.log(`\nInforme: ${outDir}/informe.md · ${saved} corrida(s) con errores guardada(s) en ${regDir}`);
