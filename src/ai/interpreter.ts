import { DRAFT_JSON_SCHEMA } from "./schema";
import { SYSTEM_PROMPT, buildUserPrompt, type PromptNote } from "./prompt";
import type { KnownPatients } from "./fidelity";
import { DraftParseError, validateDraft, type Validated } from "./validate";

/** Subconjunto del binding de Workers AI (env.AI). */
export interface AiRunner {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

/**
 * Elegido por evaluación (2026-12-05): fiel al texto, resuelve dependencias y dudas, ~90 neuronas
 * por /procesar. llama-3.3-70b con json_schema devolvía borradores vacíos; llama-4-scout
 * cambiaba acciones ("tomar BH" → "reclamar BH"); qwen3.8-27b es bueno pero ~5× más caro.
 */
export const DEFAULT_MODEL = "@cf/openai/gpt-oss-120b";

/** Interpreta notas con Workers AI. El proveedor es reemplazable implementando AiRunner. */
export async function interpretNotes(
  ai: AiRunner,
  notes: PromptNote[],
  model: string = DEFAULT_MODEL,
  known?: KnownPatients,
): Promise<Validated & { raw: unknown }> {
  try {
    return await interpretOnce(ai, notes, model, known);
  } catch (e) {
    // El modelo a veces devuelve JSON inválido (se queda rellenando espacios hasta el límite).
    // Un segundo intento suele salir bien; si vuelve a fallar, el error llega al usuario como siempre.
    if (!(e instanceof DraftParseError)) throw e;
    return interpretOnce(ai, notes, model, known);
  }
}

async function interpretOnce(ai: AiRunner, notes: PromptNote[], model: string, known?: KnownPatients): Promise<Validated & { raw: unknown }> {
  const out = (await ai.run(model, {
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(notes) },
    ],
    response_format: { type: "json_schema", json_schema: DRAFT_JSON_SCHEMA },
    temperature: 0,
    max_tokens: 4096, // el valor por defecto de Workers AI (256) truncaría el JSON
  })) as unknown;
  const raw = extractResponse(out);
  return { ...validateDraft(raw, notes, known), raw };
}

/** Cliente REST de Workers AI, para evaluaciones fuera del Worker. */
export class RestAiRunner implements AiRunner {
  constructor(
    private readonly accountId: string,
    private readonly apiToken: string,
  ) {}

  async run(model: string, input: Record<string, unknown>): Promise<unknown> {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${model}`, {
      method: "POST",
      signal: AbortSignal.timeout(150_000),
      headers: { authorization: `Bearer ${this.apiToken}`, "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as { success: boolean; result?: unknown; errors?: unknown };
    if (!data.success) throw new Error(`Workers AI: ${JSON.stringify(data.errors)}`);
    return data.result;
  }
}

/**
 * Workers AI responde en dos formatos según el modelo: { response } (formato propio)
 * o { choices: [{ message: { content } }] } (compatible con OpenAI, p. ej. gpt-oss).
 */
export function extractResponse(out: unknown): unknown {
  const o = out as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
  if (o?.response !== undefined && o.response !== null) return o.response;
  const content = o?.choices?.[0]?.message?.content;
  if (content !== undefined && content !== null) return content;
  return out;
}
