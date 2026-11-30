import { handleUpdate } from "./bot";
import { Repo } from "./db";
import { BOT_COMMANDS } from "./messages";
import { HttpTelegramClient, type Update } from "./telegram";

export interface Env {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN: string; // secreto: se carga en el panel de Cloudflare
  ALLOWED_USER_ID: string;
  TIME_ZONE: string;
}

export const WEBHOOK_PATH = "/telegram/webhook";
export const SETUP_PATH = "/telegram/setup";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!env.TELEGRAM_BOT_TOKEN) {
      return text("Falta el secreto TELEGRAM_BOT_TOKEN en Cloudflare.", 503);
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
      await handleUpdate(update, {
        repo: new Repo(env.DB),
        tg: new HttpTelegramClient(env.TELEGRAM_BOT_TOKEN),
        config: {
          allowedUserId: Number(env.ALLOWED_USER_ID) || 0,
          timeZone: env.TIME_ZONE || "America/Tegucigalpa",
        },
        now: () => new Date(),
      });
    } catch (err) {
      // 500 → Telegram reintenta la actualización más tarde.
      console.error("update failed", update.update_id, err);
      return text("Error", 500);
    }
    return text("ok");
  },
};

/**
 * Conecta Telegram con este Worker. Se abre una vez desde el navegador.
 * Es idempotente y solo puede apuntar el webhook a este mismo Worker.
 */
async function setup(url: URL, env: Env): Promise<Response> {
  const tg = new HttpTelegramClient(env.TELEGRAM_BOT_TOKEN);
  try {
    await tg.setWebhook(`${url.origin}${WEBHOOK_PATH}`, await webhookSecret(env.TELEGRAM_BOT_TOKEN));
    await tg.setMyCommands(BOT_COMMANDS);
  } catch (err) {
    return text(`❌ No se pudo conectar con Telegram: ${(err as Error).message}`, 502);
  }
  return text("✅ Ronda MD conectado con Telegram. Ya podés escribirle al bot.");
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
