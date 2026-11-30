import { DRAFT_JSON_SCHEMA } from "./schema";
import { SYSTEM_PROMPT, buildUserPrompt, type PromptNote } from "./prompt";
import { validateDraft, type Validated } from "./validate";

/** Subconjunto del binding de Workers AI (env.AI). */
export interface AiRunner {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export const DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** Interpreta notas con Workers AI. El proveedor es reemplazable implementando AiRunner. */
export async function interpretNotes(
  ai: AiRunner,
  notes: PromptNote[],
  model: string = DEFAULT_MODEL,
): Promise<Validated & { raw: unknown }> {
  const out = (await ai.run(model, {
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(notes) },
    ],
    response_format: { type: "json_schema", json_schema: DRAFT_JSON_SCHEMA },
    temperature: 0,
    max_tokens: 4096, // el valor por defecto de Workers AI (256) truncaría el JSON
  })) as { response?: unknown };
  const raw = out?.response ?? out;
  return { ...validateDraft(raw, notes), raw };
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
      headers: { authorization: `Bearer ${this.apiToken}`, "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as { success: boolean; result?: unknown; errors?: unknown };
    if (!data.success) throw new Error(`Workers AI: ${JSON.stringify(data.errors)}`);
    return data.result;
  }
}
