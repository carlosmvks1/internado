import { handleUpdate } from "./bot";
import { Repo } from "./db";
import { HttpTelegramClient, type Update } from "./telegram";

export interface Env {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN: string; // secreto
  WEBHOOK_SECRET: string; // secreto
  ALLOWED_USER_ID: string;
  TIME_ZONE: string;
}

export const WEBHOOK_PATH = "/telegram/webhook";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== WEBHOOK_PATH) return new Response("Not found", { status: 404 });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

    const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
    if (!env.WEBHOOK_SECRET || !safeEqual(secret, env.WEBHOOK_SECRET)) {
      return new Response("Unauthorized", { status: 401 });
    }

    let update: Update;
    try {
      update = (await request.json()) as Update;
    } catch {
      return new Response("Bad request", { status: 400 });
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
      return new Response("Error", { status: 500 });
    }
    return new Response("ok");
  },
};

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
