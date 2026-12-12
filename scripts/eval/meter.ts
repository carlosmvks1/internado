import type { Budget, Usage } from "./budget";
import type { AiRunner } from "../../src/ai/interpreter";

export const prices = {
  "@cf/openai/gpt-oss-120b": [31818, 68182],
  "@cf/openai/gpt-oss-20b": [18182, 27273],
} as const;
export function estimate(model: string, input: number, output: number) {
  const rate = prices[model as keyof typeof prices];
  if (!Array.isArray(rate)) throw new Error("Modelo sin tarifa registrada");
  return (rate[0] * input + rate[1] * output) / 1e6;
}
export function measured(model: string, u?: Usage) {
  if (u && Number.isFinite(u.neurons) && u.neurons! > 0) return { n: u.neurons!, basis: "provider" };
  if (
    u &&
    Number.isSafeInteger(u.prompt_tokens) &&
    u.prompt_tokens! > 0 &&
    Number.isSafeInteger(u.completion_tokens) &&
    u.completion_tokens! >= 0
  )
    return { n: estimate(model, u.prompt_tokens!, u.completion_tokens!), basis: "tokens" };
  return null;
}

export interface Trace {
  input: Record<string, unknown>;
  output?: unknown;
  error?: string;
  ms: number;
  usage?: Usage;
  n: number;
  basis: string;
}
export class Meter implements AiRunner {
  calls: Trace[] = [];
  error = "";
  constructor(
    private inner: AiRunner,
    private ledger: Budget,
    private save: (t: Trace) => void,
    private stop: (reason?: string) => string,
    private label = "test",
  ) {}
  async run(model: string, input: Record<string, unknown>) {
    const start = Date.now();
    const t: Trace = { input, ms: 0, n: 0, basis: "not_sent" };
    let id: string | undefined;
    try {
      if (this.stop()) throw new Error(this.stop());
      if (!Number.isSafeInteger(input.max_tokens) || Number(input.max_tokens) <= 0) throw new Error("Falta límite de tokens");
      // Conservative estimate for serialized input, template overhead and maximum output.
      const reserve = Math.ceil(estimate(model, Buffer.byteLength(JSON.stringify(input)) + 1024, Number(input.max_tokens)));
      id = this.ledger.reserve(reserve, this.label);
      t.n = reserve;
      t.basis = "reserved";
      const result = await this.inner.run(model, input);
      t.output = result;
      t.usage = (result as { usage?: Usage })?.usage;
      const amount = measured(model, t.usage);
      this.ledger.settle(id, { usage: amount ? { ...t.usage, neurons: amount.n } : null, ms: Date.now() - start, uncertain: !amount });
      if (!amount) this.stop("Sin medición de consumo. Se conserva la reserva.");
      else {
        Object.assign(t, amount);
        if (amount.n > reserve) this.stop("El consumo superó la reserva estimada");
      }
      return result;
    } catch (e) {
      this.error = t.error = String(e).slice(0, 300);
      this.stop(this.error);
      if (id && t.output === undefined) {
        const quota = /4006|daily free allocation/.test(this.error);
        this.ledger.settle(id, { usage: null, ms: Date.now() - start, error: this.error, uncertain: !quota });
        if (quota) {
          t.n = 0;
          t.basis = "quota";
        }
      }
      throw e;
    } finally {
      t.ms = Date.now() - start;
      this.calls.push(t);
      try {
        this.save(t);
      } catch (e) {
        this.error = this.stop("No se pudo guardar la traza");
        throw e;
      }
    }
  }
}
