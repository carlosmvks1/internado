/**
 * Evaluación con el modelo real de Workers AI. Gasta cuota gratuita (Neurons).
 *   EVAL_SET=dev|holdout  (por defecto dev)
 *   EVAL_RUNS=3           corridas por caso
 *   EVAL_MODEL=@cf/...    modelo (por defecto el de producción)
 * Requiere CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN.
 *
 * En holdout solo se imprime el resumen (aprobado/fallos por categoría) para no
 * ajustar el prompt a esos ejemplos. El detalle completo se guarda en evals/results/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_MODEL, RestAiRunner, interpretNotes } from "../src/ai/interpreter";
import { SYSTEM_PROMPT } from "../src/ai/prompt";
import { grade, type GradeReport } from "./grade";
import { DEV, HOLDOUT } from "./sets";

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
const set = process.env.EVAL_SET === "holdout" ? "holdout" : "dev";
const cases = set === "holdout" ? HOLDOUT : DEV;
const model = process.env.EVAL_MODEL ?? DEFAULT_MODEL;
const runs = Number(process.env.EVAL_RUNS ?? 1);
const promptVersion = createHash("sha256").update(SYSTEM_PROMPT).digest("hex").slice(0, 12);
const results: { case: string; run: number; report: GradeReport; draft?: unknown }[] = [];

describe.skipIf(!account || !token || !cases.length)(`eval ${set} · ${model} · prompt ${promptVersion}`, () => {
  for (const c of cases) {
    for (let run = 1; run <= runs; run++) {
      it(`${c.name} · corrida ${run}`, async () => {
        const out = await interpretNotes(new RestAiRunner(account!, token!), c.notes, model);
        const report = grade(c, out.raw);
        results.push({ case: c.name, run, report, draft: out.draft });
        if (set === "dev") console.log(JSON.stringify({ case: c.name, run, ...report }, null, 2));
        else console.log(`${c.name} #${run}: ${report.passed ? "APROBADO" : "FALLA"} · críticos ${report.critical.length} · leves ${report.minor.length}`);
        expect(report.passed).toBe(true);
      }, 180_000);
    }
  }

  afterAll(() => {
    mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = new URL(`./results/${stamp}-${set}.json`, import.meta.url);
    const passed = results.filter((r) => r.report.passed).length;
    writeFileSync(file, JSON.stringify({ set, model, promptVersion, runs, passed, total: results.length, results }, null, 2));
    console.log(`\n${set}: ${passed}/${results.length} corridas aprobadas · detalle en evals/results/`);
  });
});
