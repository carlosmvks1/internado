/**
 * Presupuesto de las evaluaciones con el modelo real (Workers AI).
 *
 * El registro es un archivo JSONL que solo crece (docs/eval/presupuesto.jsonl). Se versiona en el
 * repositorio para que el gasto se conserve entre ejecuciones, reanudaciones y contenedores. Antes de
 * cada llamada se anota una "reserva" con el peor caso: entrada estimada más max_tokens de salida.
 * Después se anota el "cargo" con el uso real que devuelve Cloudflare. Si el proceso muere entre los
 * dos, la reserva sin cargo cuenta como gastada por completo.
 *
 * Hay dos topes. Los dos cuentan cada neurona como si se pagara, aunque caiga en la cuota gratuita:
 *   - total: USD 1 (unas 90 909 neuronas) para todas las evaluaciones, sumando los días;
 *   - diario: por día UTC, porque la cuota gratuita de Cloudflare se reinicia a las 00:00 UTC.
 * Si la cuenta de evaluación es la misma del bot de producción, el tope diario baja (ver
 * dailyCapFor). Cloudflare corta la cuota gratuita con atraso: el 2026-12-12 cortó recién con 21 875
 * neuronas gastadas en el día. Por eso su bloqueo no protege al bot; lo protege este tope.
 */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import type { AiRunner } from "../../src/ai/interpreter";

/** Precio del catálogo de Workers AI para gpt-oss-120b (API /ai/models/search, consultado el 2026-12-12). */
export const PRICE = { input: 0.35, output: 0.75 }; // USD por millón de tokens
/** Precio de la neurona en el plan pago. Concuerda con el precio por token: el 2026-12-12 se usaron
 *  281 140 tokens de entrada y 226 117 de salida, que son USD 0,26799, y Cloudflare contó 24 362,4 neuronas. */
export const USD_PER_NEURON = 0.011 / 1000;
export const FREE_DAILY_NEURONS = 10_000;

export const neuronsFromTokens = (input: number, output: number) => (input * PRICE.input + output * PRICE.output) / 1e6 / USD_PER_NEURON;
export const usdOf = (neurons: number) => neurons * USD_PER_NEURON;
export const neuronsOfUsd = (usd: number) => usd / USD_PER_NEURON;

/** Día UTC (la cuota gratuita de Workers AI se reinicia a las 00:00 UTC, 18:00 en Honduras). */
export const utcDay = (d: Date = new Date()) => d.toISOString().slice(0, 10);

export interface Limits {
  /** Tope de todas las evaluaciones juntas, en USD. */
  totalUsd: number;
  /** Tope de un día UTC, en neuronas. */
  dailyNeurons: number;
}

/** Valores por defecto: USD 1 en total. Por día, la mitad de la cuota gratuita si la cuenta es la del bot. */
export function dailyCapFor(sharedWithProduction: boolean): number {
  // Cuenta compartida: el bot usa entre 30 y 600 neuronas en un día normal; con 4000 para
  // evaluar quedan 6000 para el bot. Cuenta propia: quedarse bajo la cuota gratuita, con margen.
  return sharedWithProduction ? 4_000 : 9_000;
}

export type Entry =
  | { type: "reserva"; id: string; ts: string; day: string; account: string; session: string; label: string; neurons: number }
  | {
      type: "cargo";
      id: string;
      ts: string;
      day: string;
      neurons: number;
      prompt_tokens: number | null;
      completion_tokens: number | null;
      /** ok: uso informado por Cloudflare. sin_uso: la llamada falló sin uso (p. ej. 4006, 0 neuronas).
       *  incierto: se cortó (red, tiempo) y no se sabe si gastó: se cobra la reserva entera. */
      outcome: "ok" | "sin_uso" | "incierto";
      ms: number;
      error?: string;
    }
  /** Consumo registrado en Cloudflare que el registro no tenía (ver scripts/eval/conciliar.ts). */
  | { type: "conciliacion"; ts: string; day: string; account: string; neurons: number; note: string };

export class BudgetExceeded extends Error {}

/** Cuenta abreviada: el registro se versiona y no hace falta el identificador entero. */
export const shortAccount = (id: string) => (id ? `${id.slice(0, 6)}…` : "?");

export class Budget {
  private entries: Entry[] = [];
  private readonly session = crypto.randomUUID();
  private seq = 0;
  private locked = false;
  /** Motivo de la primera reserva rechazada; la evaluación se detiene al verlo. */
  exceeded: string | null = null;
  /** Etiquetas (corridas) con alguna llamada rechazada por el presupuesto: sus resultados quedan incompletos. */
  readonly rejected = new Set<string>();

  constructor(
    readonly file: string,
    readonly limits: Limits,
    readonly account: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    if (existsSync(file)) {
      for (const line of readFileSync(file, "utf8").split("\n")) if (line.trim()) this.entries.push(JSON.parse(line) as Entry);
    }
  }

  /** Impide que dos evaluaciones usen el mismo registro a la vez (sumarían reservas sin verse). */
  lock(): void {
    const lockFile = `${this.file}.lock`;
    mkdirSync(dirname(lockFile), { recursive: true });
    if (existsSync(lockFile)) {
      const pid = Number(readFileSync(lockFile, "utf8"));
      if (!Number.isSafeInteger(pid) || pid<=0) throw new BudgetExceeded("Registro bloqueado. Verificá el proceso.");
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch (e) {
        alive = (e as NodeJS.ErrnoException).code !== "ESRCH";
      }
      if (alive) throw new BudgetExceeded(`Otra evaluación (proceso ${pid}) está usando ${this.file}.`);
      unlinkSync(lockFile);
    }
    const fd = openSync(lockFile, "wx");
    writeSync(fd, String(process.pid));
    closeSync(fd);
    this.locked = true;
    const release = () => this.unlock();
    process.once("exit", release);
    // Una evaluación anterior pudo terminar entre el constructor y el bloqueo.
    if (existsSync(this.file)) this.entries = readFileSync(this.file,"utf8").split("\n").filter(Boolean).map(line=>JSON.parse(line));
  }

  unlock(): void {
    if (!this.locked) return;
    this.locked = false;
    try {
      unlinkSync(`${this.file}.lock`);
    } catch {
      /* ya no estaba */
    }
  }

  private append(e: Entry): void {
    mkdirSync(dirname(this.file), { recursive: true });
    appendFileSync(this.file, JSON.stringify(e) + "\n", {flush:true});
    this.entries.push(e);
  }

  /** Gasto que cuenta: cargos, conciliaciones y reservas sin cargo (en curso o de un proceso que murió). */
  private charged(filter: (day: string) => boolean): number {
    const settled = new Set(this.entries.filter((e) => e.type === "cargo").map((e) => (e as { id: string }).id));
    let n = 0;
    for (const e of this.entries) {
      if (!filter(e.day)) continue;
      if (e.type === "cargo" || e.type === "conciliacion") n += e.neurons;
      else if (e.type === "reserva" && !settled.has(e.id)) n += e.neurons;
    }
    return n;
  }

  spentTotal(): number {
    return this.charged(() => true);
  }

  spentDay(day = utcDay(this.now())): number {
    return this.charged((d) => d === day);
  }

  remaining(): { total: number; day: number } {
    return {
      total: neuronsOfUsd(this.limits.totalUsd) - this.spentTotal(),
      day: this.limits.dailyNeurons - this.spentDay(),
    };
  }

  /** Reserva el peor caso de una llamada o lanza BudgetExceeded sin llamar. */
  reserve(neurons: number, label: string): string {
    try {
      return this.tryReserve(neurons, label);
    } catch (e) {
      if (e instanceof BudgetExceeded) this.exceeded ??= e.message;
      throw e;
    }
  }

  private tryReserve(neurons: number, label: string): string {
    if (!Number.isFinite(neurons) || neurons<=0) throw new BudgetExceeded("Reserva inválida");
    if (this.exceeded) throw new BudgetExceeded(this.exceeded);
    const left = this.remaining();
    if (neurons > left.total)
      throw new BudgetExceeded(
        `Presupuesto total agotado: quedan ${Math.max(0, Math.floor(left.total))} neuronas (USD ${usdOf(Math.max(0, left.total)).toFixed(3)}) de USD ${this.limits.totalUsd} y la llamada puede gastar ${Math.ceil(neurons)}.`,
      );
    if (neurons > left.day)
      throw new BudgetExceeded(
        `Tope diario alcanzado: quedan ${Math.max(0, Math.floor(left.day))} de ${this.limits.dailyNeurons} neuronas hoy (${utcDay(this.now())} UTC) y la llamada puede gastar ${Math.ceil(neurons)}. Se reinicia a las 00:00 UTC (18:00 en Honduras).`,
      );
    const id = `${this.session}#${++this.seq}`;
    const now = this.now();
    this.append({ type: "reserva", id, ts: now.toISOString(), day: utcDay(now), account: shortAccount(this.account), session: this.session, label, neurons: round(neurons) });
    return id;
  }

  settle(id: string, r: { usage: Usage | null; ms: number; error?: string; uncertain?: boolean }): number {
    const res = this.entries.find((e) => e.type === "reserva" && e.id === id) as Extract<Entry, { type: "reserva" }>;
    const u = r.usage;
    let neurons: number;
    let outcome: "ok" | "sin_uso" | "incierto";
    if (u && (u.neurons != null || u.prompt_tokens != null)) {
      neurons = u.neurons ?? neuronsFromTokens(u.prompt_tokens ?? 0, u.completion_tokens ?? 0);
      outcome = "ok";
    } else if (r.uncertain) {
      neurons = res.neurons;
      outcome = "incierto";
    } else {
      neurons = 0;
      outcome = "sin_uso";
    }
    // El cargo va en el día de la reserva, que es cuando Cloudflare empezó a contar la llamada.
    this.append({
      type: "cargo",
      id,
      ts: this.now().toISOString(),
      day: res.day,
      neurons: round(neurons),
      prompt_tokens: u?.prompt_tokens ?? null,
      completion_tokens: u?.completion_tokens ?? null,
      outcome,
      ms: r.ms,
      ...(r.error ? { error: r.error.slice(0, 200) } : {}),
    });
    return neurons;
  }

  /** Agrega lo que Cloudflare registró y el registro no tenía (nunca resta). */
  reconcile(day: string, cloudflareNeurons: number, note: string): number {
    const account=shortAccount(this.account);
    const ids=new Set(this.entries.flatMap(e=>e.type==="reserva" && e.account===account ? [e.id]:[]));
    const settled=new Set(this.entries.flatMap(e=>e.type==="cargo" ? [e.id]:[]));
    const recorded=this.entries.filter(e=>e.day===day && (e.type==="cargo" ? ids.has(e.id) :
      e.account===account && (e.type==="conciliacion" || !settled.has(e.id)))).reduce((sum,e)=>sum+e.neurons,0);
    const missing = cloudflareNeurons - recorded;
    if (missing <= 1) return 0;
    this.append({ type: "conciliacion", ts: this.now().toISOString(), day, account: shortAccount(this.account), neurons: round(missing), note });
    return missing;
  }

  /** Envuelve un AiRunner: reserva, llama y carga lo usado. */
  runner(inner: AiRunner, label: string): AiRunner {
    return {
      run: async (model, input) => {
        let id: string;
        try {
          id = this.reserve(estimateNeurons(input), label);
        } catch (e) {
          this.rejected.add(label);
          throw e;
        }
        const t0 = Date.now();
        try {
          const out = await inner.run(model, input);
          this.settle(id, { usage: ((out as { usage?: Usage })?.usage ?? null) as Usage | null, ms: Date.now() - t0 });
          return out;
        } catch (e) {
          // Un error de la API (JSON con success:false) no gastó; un corte de red o un tiempo agotado puede que sí.
          const apiError = /^Error: Workers AI: /.test(String(e));
          this.settle(id, { usage: null, ms: Date.now() - t0, error: String(e), uncertain: !apiError });
          throw e;
        }
      },
    };
  }

  report(): string {
    const left = this.remaining();
    const day = utcDay(this.now());
    return [
      `Presupuesto de evaluación (${this.file}, cuenta ${shortAccount(this.account)}):`,
      `  total: ${fmt(this.spentTotal())} de ${fmt(neuronsOfUsd(this.limits.totalUsd))} neuronas · USD ${usdOf(this.spentTotal()).toFixed(3)} de ${this.limits.totalUsd.toFixed(2)} · quedan USD ${usdOf(Math.max(0, left.total)).toFixed(3)}`,
      `  hoy (${day} UTC): ${fmt(this.spentDay())} de ${fmt(this.limits.dailyNeurons)} neuronas · quedan ${fmt(Math.max(0, left.day))}`,
    ].join("\n");
  }
}

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  neurons?: number;
}

/** Peor caso de una llamada: entrada a 3 caracteres por token (el español da ~4) y salida completa hasta max_tokens. */
export function estimateNeurons(input: Record<string, unknown>): number {
  const chars = JSON.stringify(input.messages ?? input).length;
  const maxOut = Number(input.max_tokens ?? 4096);
  return neuronsFromTokens(Math.ceil(chars / 3), maxOut);
}

const round = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => Math.round(n).toLocaleString("es");
