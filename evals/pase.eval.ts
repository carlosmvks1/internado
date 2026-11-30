/**
 * Evaluación con el modelo real de Workers AI. Gasta cuota (Neurons).
 * Uso: CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... npm run eval
 * Opcional: EVAL_MODEL=@cf/... EVAL_RUNS=3
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, RestAiRunner, interpretNotes } from "../src/ai/interpreter";
import { pase01 } from "./cases/pase-01";
import { grade } from "./grade";

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
const model = process.env.EVAL_MODEL ?? DEFAULT_MODEL;
const runs = Number(process.env.EVAL_RUNS ?? 1);

describe.skipIf(!account || !token)(`eval ${model}`, () => {
  for (const c of [pase01]) {
    for (let run = 1; run <= runs; run++) {
      it(`${c.name} · corrida ${run}`, async () => {
        const ai = new RestAiRunner(account!, token!);
        const out = await interpretNotes(ai, c.notes, model);
        const report = grade(c, out.raw);
        console.log(JSON.stringify({ case: c.name, run, ...report, draft: out.draft }, null, 2));
        expect(report.critical).toEqual([]);
      }, 120_000);
    }
  }
});
