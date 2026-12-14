import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import type { RunRecord } from "./run";
import type { Scenario } from "./scenarios";
import { scoreRun, type Score } from "./score";

export const hash = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
export function version(model: string) {
  const digest = (file: string) => hash(readFileSync(file));
  const paths = ["src", "src/ai", "scripts/eval", "migrations"].flatMap((d) =>
    readdirSync(d)
      .filter((f) => /\.(ts|sql)$/.test(f))
      .sort()
      .map((f) => d + "/" + f),
  );
  paths.push("scripts/eval-procesar.ts", "test/helpers.ts", "package-lock.json");
  let commit = "sin git";
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {}
  const code = hash(JSON.stringify(paths.map((p) => [p, digest(p)])));
  return {
    model,
    commit,
    code,
    prompt: digest("src/ai/prompt.ts"),
    evaluator: digest("scripts/eval/score.ts"),
    id: hash(JSON.stringify([model, code])),
  };
}
export type Done = { sc: Scenario; k: number; r: RunRecord; s: Score };
export function append(path: string, data: unknown) {
  appendFileSync(path, JSON.stringify(data) + "\n", { mode: 0o600, flush: true });
}
export function history(file: string, id: string, scenarios: Scenario[], runs: number) {
  const rows = new Map<string, Done>();
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, "utf8").split("\n");
  for (const line of lines.filter(Boolean)) {
    const x = JSON.parse(line);
    if (x.version?.id !== id) throw new Error("Versión incompatible o antigua. Conservá el archivo y elegí otro --out.");
    const sc = scenarios.find((s) => s.id === x.scenario);
    if (!sc || !Number.isSafeInteger(x.run) || x.run < 1 || x.run > runs) continue;
    const key = x.scenario + ":" + x.run;
    if (rows.get(key)?.r.failed === null) continue;
    rows.set(key, { sc, k: x.run, r: x.record, s: scoreRun(sc, x.record) });
  }
  return [...rows.values()];
}
export function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(p * sorted.length) - 1] ?? 0;
}
