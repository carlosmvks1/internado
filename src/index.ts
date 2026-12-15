import { miniApp } from "./miniApp";
import { handleUpdate, type Deps } from "./bot";
import { Repo } from "./db";
import { runBatch, sweep } from "./process";
import { dispatchReminders, reportFailures } from "./reminders";
import { BOT_COMMANDS } from "./messages";
import { HttpTelegramClient, type Update } from "./telegram";

export interface Env {
  MINI_APP_ENABLED?: string;
  MINI_APP_ORIGIN?: string;
  DB: D1Database;
  AI: Ai;
  PROCESS_QUEUE: Queue<{ batchId: number }>;
  AI_MODEL?: string;
  TELEGRAM_BOT_TOKEN: string; // secreto: se carga en el panel de Cloudflare
  ALLOWED_USER_ID: string;
  TIME_ZONE: string;
  REMINDER_LEAD_MIN?: string;
  /** «plain»: la solicitud se arma sin IA. Por defecto se redacta con IA y se verifica. */
  NARRATIVE?: string;
  /** «anterior»: /ronda y /pacientes vuelven a las pantallas de v0.6.2 (respaldo de F1). Sin valor: F1. */
  RONDA_UI?: string;
}

const WEBHOOK_PATH = "/telegram/webhook";
const SETUP_PATH = "/telegram/setup";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!env.TELEGRAM_BOT_TOKEN) {
      return text("Falta el secreto TELEGRAM_BOT_TOKEN en Cloudflare.", 503);
    }
    if (env.MINI_APP_ENABLED === "1" && url.pathname === "/ronda") {
      return miniApp(request, env.TELEGRAM_BOT_TOKEN, makeDeps(env));
    }
    if (url.pathname === SETUP_PATH && request.method === "GET") return setup(url, env);
    if (url.pathname !== WEBHOOK_PATH) return text("Not found", 404);
    if (request.method !== "POST") return text("Method not allowed", 405);

    const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
    if (!safeEqual(secret, await webhookSecret(env.TELEGRAM_BOT_TOKEN))) return text("Unauthorized", 401);

    let update: Update;
    try {
      update = (await request.json()) as Update;
    } catch {
      return text("Bad request", 400);
    }

    try {
      await handleUpdate(update, makeDeps(env));
    } catch (err) {
      // 500 → Telegram reintenta la actualización más tarde.
      console.error("update failed", update.update_id, err);
      return text("Error", 500);
    }
    return text("ok");
  },

  /**
   * Dos crons (wrangler.toml):
   * - REMINDERS_CRON, cada minuto: envía los avisos que vencieron (puntualidad ≤ ~1 min).
   * - MAINTENANCE_CRON, cada 15 min: libera procesamientos colgados, limpia, informa avisos fallidos y repara el webhook.
   */
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    if (!env.TELEGRAM_BOT_TOKEN) return;
    await runScheduled(controller.cron, makeDeps(env), () => healWebhook(env));
  },

  /** Consumidor de la cola: interpreta notas con la IA (puede tardar ~1 min). */
  async queue(batch: MessageBatch<{ batchId: number }>, env: Env): Promise<void> {
    const deps = makeDeps(env);
    for (const message of batch.messages) {
      // runBatch captura los fallos de la IA y devuelve las notas a la bandeja;
      // un error aquí sería de infraestructura: se reintenta.
      try {
        await runBatch(message.body.batchId, deps);
        message.ack();
      } catch (err) {
        console.error("queue message failed", message.body, err);
        message.retry();
      }
    }
  },
};

const REMINDERS_CRON = "* * * * *";
const MAINTENANCE_CRON = "*/15 * * * *";

/** Despacha cada cron a su tarea. Separado del handler para poder probarlo. */
export async function runScheduled(cron: string, deps: Deps, heal: () => Promise<void> = async () => {}): Promise<void> {
  if (cron === REMINDERS_CRON) {
    const r = await dispatchReminders(deps);
    if (r.sent || r.failed || r.retried || r.requeued || r.unrecorded) console.log("reminders", r);
    // Telegram vuelve a aceptar mensajes: contar los avisos que se perdieron mientras no.
    if (r.sent) await reportFailures(deps).catch((e) => console.warn("failure report", e));
    return;
  }
  if (cron === MAINTENANCE_CRON) {
    const r = await sweep(deps);
    if (r.expired || r.prompts) console.log("sweep", r);
    await reportFailures(deps).catch((e) => console.warn("failure report", e));
    await heal().catch((e) => console.warn("webhook check failed", e));
    return;
  }
  console.warn("cron desconocido", cron);
}

function miniUrl(env: Env) {
  const origin = env.MINI_APP_ORIGIN;
  if (env.MINI_APP_ENABLED !== "1" || !origin) return undefined;
  try {
    const url = new URL(origin);
    if (url.protocol === "https:" && (origin === url.origin || origin === url.origin + "/")) {
      return url.origin + "/ronda";
    }
  } catch { /* Invalid configuration keeps the launch button hidden. */ }
  return undefined;
}

/** /ronda va siempre en el menú (v0.6); /ic solo si la Mini App está activa. */
export function commands(env: Env) {
  return miniUrl(env) ? [
    { command: "ronda", description: "Mi jornada · ficha: /ronda 1" },
    { command: "ic", description: "Preparar interconsulta · /ic 1" },
    ...BOT_COMMANDS,
  ] : [{ command: "ronda", description: "Mi jornada · ficha: /ronda 1" }, ...BOT_COMMANDS];
}

export function makeDeps(env: Env): Deps {
  return {
    repo: new Repo(env.DB),
    tg: new HttpTelegramClient(env.TELEGRAM_BOT_TOKEN),
    config: {
      allowedUserId: Number(env.ALLOWED_USER_ID) || 0,
      miniAppUrl: miniUrl(env),
      timeZone: env.TIME_ZONE || "America/Tegucigalpa",
      reminderLeadMin: Number(env.REMINDER_LEAD_MIN) || undefined,
      narrative: env.NARRATIVE === "plain" ? "plain" : "ia",
      rondaUi: env.RONDA_UI === "anterior" ? "anterior" : "f1",
    },
    now: () => new Date(),
    ai: env.AI as unknown as Deps["ai"],
    model: env.AI_MODEL || undefined,
    enqueue: async (batchId) => {
      await env.PROCESS_QUEUE.send({ batchId });
    },
  };
}

/**
 * Conecta Telegram con este Worker. Se abre una vez desde el navegador.
 * Es idempotente y solo puede apuntar el webhook a este mismo Worker.
 */
async function setup(url: URL, env: Env): Promise<Response> {
  const tg = new HttpTelegramClient(env.TELEGRAM_BOT_TOKEN);
  try {
    await tg.setWebhook(`${url.origin}${WEBHOOK_PATH}`, await webhookSecret(env.TELEGRAM_BOT_TOKEN));
    await tg.setMyCommands(commands(env));
  } catch (err) {
    return text(`❌ No se pudo conectar con Telegram: ${(err as Error).message}`, 502);
  }
  return text("✅ Ronda MD conectado con Telegram. Ya podés escribirle al bot.");
}

/** Tipos de actualización que el bot necesita recibir. */
const ALLOWED_UPDATES = ["message", "edited_message", "callback_query"];

/**
 * Si Telegram quedó configurado sin alguno de los tipos que el bot usa (p. ej. sin
 * callback_query, y entonces los botones "no hacen nada"), lo vuelve a configurar.
 * Solo reconfigura un webhook que ya apunta a este Worker.
 */
async function healWebhook(env: Env): Promise<void> {
  const tg = new HttpTelegramClient(env.TELEGRAM_BOT_TOKEN);
  const info = await tg.getWebhookInfo();
  if (!info.url.endsWith(WEBHOOK_PATH)) return;
  const allowed = info.allowed_updates ?? [];
  // Lista vacía = Telegram manda los tipos por defecto, que incluyen todos los que usamos.
  if (!allowed.length || ALLOWED_UPDATES.every((u) => allowed.includes(u))) return;
  console.log("webhook sin", ALLOWED_UPDATES.filter((u) => !allowed.includes(u)), "→ reconfigurando");
  await tg.setWebhook(info.url, await webhookSecret(env.TELEGRAM_BOT_TOKEN));
  await tg.setMyCommands(commands(env));
}

/** Secreto del webhook derivado del token: no hace falta guardar otro secreto. */
export async function webhookSecret(token: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`ronda-md-webhook:${token}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
