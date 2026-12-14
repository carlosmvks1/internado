/**
 * Regresión: corridas reales del modelo que tuvieron algún error (scripts/eval-procesar.ts las guarda
 * en test/fixtures/regresion). Se reproducen con la respuesta grabada, por el mismo código del Worker,
 * y se miden igual que en la evaluación. Ninguna medición puede empeorar respecto de la grabada:
 * si un cambio en el validador, el prompt o el redactor hace que un error vuelva o aparezca otro, falla.
 * (Las respuestas son del modelo; lo que se prueba es lo que Ronda MD hace con ellas.)
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_MODEL } from "../src/ai/interpreter";
import { Replay, runScenario } from "../scripts/eval/run";
import { SCENARIOS, HOLDOUT } from "../scripts/eval/scenarios";
import { scoreRun, summary } from "../scripts/eval/score";

const dir = new URL("./fixtures/regresion/", import.meta.url);
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];

interface Fixture {
  scenario: string;
  run: number;
  responses: unknown[];
  score: ReturnType<typeof summary>;
  /** Re-medición explícita cuando cambió el evaluador (no la respuesta): la medición anterior y por qué. */
  remediciones?: { version: string; antes: Partial<ReturnType<typeof summary>>; motivo: string }[];
}

/** Más es peor. */
const WORSE_IF_HIGHER = [
  "omitted", "wrongPatient", "invented", "duplicates", "patient", "patientUnflagged", "certainty", "certaintyUnflagged",
  "negation", "condition", "time", "values", "action", "valuesUnflagged", "actionUnflagged", "negationUnflagged", "conditionUnflagged", "timeUnflagged", "ambiguityMissed", "unnecessaryDoubts", "extraPending", "unnecessaryBlocks", "piecesWithErrors",
] as const;

for (const f of files) {
  test(`regresión · ${f}`, async () => {
    const fx = JSON.parse(readFileSync(new URL(f, dir), "utf8")) as Fixture;
    const sc = [...SCENARIOS, ...HOLDOUT].find((s) => s.id === fx.scenario);
    assert.ok(sc, `escenario ${fx.scenario} inexistente`);
    const r = await runScenario(sc, DEFAULT_MODEL, new Replay(fx.responses), { narrative: fx.responses.length > 1 });
    const now = summary(scoreRun(sc, r));
    for (const k of WORSE_IF_HIGHER) if (fx.score[k] !== undefined) assert.ok(now[k] <= fx.score[k], `${k}: ${now[k]} (grabado: ${fx.score[k]})`);
    assert.ok(now.recovered >= fx.score.recovered, `recuperadas: ${now.recovered} (grabado: ${fx.score.recovered})`);
    if (fx.score.faithful !== undefined) assert.ok(now.faithful >= fx.score.faithful, `fieles: ${now.faithful} (grabado: ${fx.score.faithful})`);
    // Un error que el evaluador más estricto descubrió solo es aceptable si el usuario lo ve antes de guardar.
    for (const r of fx.remediciones ?? []) assert.ok(r.motivo.length > 20, `re-medición sin motivo (${r.version})`);
    if (fx.score.writing !== null) assert.ok((now.writing ?? 0) >= fx.score.writing, `redacción: ${now.writing} (grabado: ${fx.score.writing})`);
  });
}
