/**
 * Ejecuta un escenario con el mismo código del Worker, sobre una base en memoria y Telegram simulado.
 * Lo único externo es el modelo (real, o una respuesta grabada para las pruebas de regresión).
 */
import { handleUpdate } from "../../src/bot";
import { buildRequest, type RequestDraft } from "../../src/compose";
import { extractResponse, type AiRunner } from "../../src/ai/interpreter";
import { polishNarrative, type NarrativeResult } from "../../src/ai/narrative";
import { validateDraft } from "../../src/ai/validate";
import type { DraftItem } from "../../src/db";
import { runBatch } from "../../src/process";
import { blockers } from "../../src/views";
import { FakeAi, callback, makeDeps, textUpdate } from "../../test/helpers";
import type { Scenario } from "./scenarios";

export const DAY = "2026-12-10";
export const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00-06:00`);

import type { Trace } from "./meter";
import type { Usage } from "./budget";
export type { Usage };

/** Guarda la última respuesta del modelo y su uso. */
export class Recorder implements AiRunner {
  calls: { raw: unknown; usage: Usage | null; ms: number }[] = [];
  constructor(private inner: AiRunner) {}
  async run(m: string, input: Record<string, unknown>): Promise<unknown> {
    const t0 = Date.now();
    const out = await this.inner.run(m, input);
    this.calls.push({ raw: extractResponse(out), usage: ((out as { usage?: Usage })?.usage ?? null) as Usage | null, ms: Date.now() - t0 });
    return out;
  }
}

/** Devuelve respuestas grabadas en orden (regresión). */
export class Replay implements AiRunner {
  private i = 0;
  constructor(private responses: unknown[]) {}
  async run(): Promise<unknown> {
    const r = this.responses[this.i++];
    if (r === undefined) throw new Error("sin respuesta grabada");
    return { response: r };
  }
}

export interface EvalItem extends DraftItem {
  /** Siglas del ingreso asignado (null = sin ingreso). */
  alias: string | null;
  blocked: string[];
}

export interface RunRecord {
  scenario: string;
  /** Llamadas a /procesar (2 = el primer intento devolvió JSON inválido). */
  attempts: number;
  calls?: Trace[];
  validated?: ReturnType<typeof validateDraft>["draft"];
  elapsedMs?: number;
  /** Respuesta del modelo tal cual (texto o JSON). */
  raw: unknown;
  ms: number;
  usage: Usage | null;
  failed: string | null;
  items: EvalItem[];
  corrections: string[];
  warnings: string[];
  preview: string;
  compose: null | {
    plain: string;
    plainSummary: string;
    narrative: RequestDraft["narrative"];
    ai: NarrativeResult | null;
    /** Respuesta cruda de la IA de redacción (para regresión). */
    aiRaw: unknown;
    /** Lo que vería el usuario. */
    finalSummary: string;
    redaction: string;
  };
}

export async function runScenario(
  sc: Scenario,
  model: string,
  ai: AiRunner,
  opts: { narrative: boolean } = { narrative: true },
): Promise<RunRecord> {
  const rec = new Recorder(ai);
  const c = makeDeps(rec, at("06:30"));
  try {
  c.deps.model = model;
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);

  for (const f of sc.fixtures) {
    await send(`/nuevo ${f.alias} ${f.bed}`);
    c.raw.prepare(`UPDATE episodes SET age = ?, service = ? WHERE patient_id = (SELECT id FROM patients WHERE alias = ?)`).run(f.age ?? null, f.service ?? null, f.alias);
    c.raw.prepare(`UPDATE patients SET sex = ? WHERE alias = ?`).run(f.sex ?? null, f.alias);
  }
  // Ingresos abiertos antes de las notas de días anteriores.
  c.raw.prepare(`UPDATE episodes SET opened_at = '2026-12-01T12:00:00.000Z'`).run();
  c.raw.prepare(`UPDATE bed_assignments SET from_at = '2026-12-01T12:00:00.000Z'`).run();
  const episodes = Object.fromEntries(
    (c.raw.prepare(`SELECT p.alias, e.id FROM episodes e JOIN patients p ON p.id = e.patient_id`).all() as { alias: string; id: number }[]).map((r) => [r.alias, r.id]),
  );
  const aliasOf = (id: number | null) => (id === null ? null : (Object.entries(episodes).find(([, v]) => v === id)?.[0] ?? `#${id}`));

  const saveAll = async (batchId: number) => {
    const header = (c.raw.prepare(`SELECT header_message_id FROM batches WHERE id = ?`).get(batchId) as { header_message_id: number }).header_message_id;
    for (const i of await c.deps.repo.listItems(batchId)) {
      if (i.decision === "pending" && i.mark === "review" && !blockers(i).length) await handleUpdate(callback(`d:t:${i.id}`, header), c.deps);
    }
    await handleUpdate(callback(`d:s:${batchId}`, header), c.deps);
  };

  // Días anteriores: respuesta fija (no se evalúa), se guarda todo.
  for (const p of sc.prior ?? []) {
    c.clock.now = new Date(p.at);
    for (const n of p.notes) await send(n);
    c.deps.ai = new FakeAi({ pieces: p.pieces, no_action: [] });
    await send("/procesar");
    await runBatch(c.queue.at(-1)!, c.deps);
    await saveAll(c.queue.at(-1)!);
    c.deps.ai = rec;
  }

  for (const [hhmm, text] of sc.notes) {
    c.clock.now = at(hhmm);
    await send(text);
  }
  c.clock.now = new Date(at(sc.notes.at(-1)![0]).getTime() + 10 * 60_000);
  await send("/procesar");
  const batchId = c.queue.at(-1)!;
  await runBatch(batchId, c.deps);
  // Llamadas de /procesar (dos si el primer intento devolvió JSON inválido).
  const calls = [...rec.calls];
  const call = calls.at(-1);
  const batch = c.raw.prepare(`SELECT status, error FROM batches WHERE id = ?`).get(batchId) as { status: string; error: string | null };
  const add = (k: keyof Usage) => calls.reduce((a, x) => a + (x.usage?.[k] ?? 0), 0);
  const base = {
    scenario: sc.id,
    raw: call?.raw ?? null,
    ms: calls.reduce((a, x) => a + x.ms, 0),
    usage: calls.length ? { prompt_tokens: add("prompt_tokens"), completion_tokens: add("completion_tokens"), neurons: add("neurons") } : null,
    attempts: calls.length,
  };
  if (batch.status === "failed") {
    return { ...base, failed: batch.error ?? "falló", items: [], corrections: [], warnings: [], preview: "", compose: null };
  }
  const notes = sc.notes.map(([hhmm, text], i) => ({ n: i + 1, time: hhmm, text }));
  const v = validateDraft(call!.raw, notes);
  const items: EvalItem[] = (await c.deps.repo.listItems(batchId)).map((i) => ({ ...i, alias: aliasOf(i.episode_id), blocked: blockers(i) }));
  const preview = [...c.tg.sent].reverse().find((s) => s.text.startsWith("📋 Entendí"))?.text ?? "(sin borrador)";

  let compose: RunRecord["compose"] = null;
  if (sc.compose) {
    await saveAll(batchId);
    const ep = await c.deps.repo.getEpisode(episodes[sc.compose.who]!);
    const plain: RequestDraft = await buildRequest(c.deps.repo, ep!, sc.compose.study, null, c.deps.config.timeZone);
    let aiRes: NarrativeResult | null = null;
    let aiRaw: unknown = null;
    if (opts.narrative && plain.used.length) {
      const before = rec.calls.length;
      aiRes = await polishNarrative(rec, model, plain.narrative);
      aiRaw = rec.calls[before]?.raw ?? null;
      if (aiRes && rec.calls[before]) aiRes.usage ??= rec.calls[before]!.usage;
    }
    compose = {
      plain: plain.draft,
      plainSummary: plain.summary,
      narrative: plain.narrative,
      ai: aiRes,
      aiRaw,
      finalSummary: aiRes?.text ?? plain.summary,
      redaction: aiRes?.text ? "IA verificada" : aiRes ? "sin IA (la IA no pasó la verificación)" : "sin IA",
    };
  }
  return { ...base, failed: null, validated: v.draft, items, corrections: v.corrections, warnings: v.warnings, preview, compose };
  } finally { c.raw.close(); }
}
