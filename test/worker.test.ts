import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { SETUP_PATH, WEBHOOK_PATH, webhookSecret, type Env } from "../src/index";

const env: Env = {
  DB: {} as Env["DB"],
  AI: {} as Env["AI"],
  PROCESS_QUEUE: {} as Env["PROCESS_QUEUE"],
  TELEGRAM_BOT_TOKEN: "123:abc",
  ALLOWED_USER_ID: "111",
  TIME_ZONE: "America/Tegucigalpa",
};
const BASE = "https://ronda-md.ejemplo.workers.dev";

const post = (headers: Record<string, string>, body = "{}", e: Env = env) =>
  worker.fetch(new Request(`${BASE}${WEBHOOK_PATH}`, { method: "POST", headers, body }), e);

afterEach(() => vi.unstubAllGlobals());

describe("webhook", () => {
  it("rechaza solicitudes sin el secreto correcto", async () => {
    expect((await post({})).status).toBe(401);
    expect((await post({ "X-Telegram-Bot-Api-Secret-Token": "otro" })).status).toBe(401);
  });

  it("acepta una actualización con el secreto derivado del token", async () => {
    const secret = await webhookSecret(env.TELEGRAM_BOT_TOKEN);
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect((await post({ "X-Telegram-Bot-Api-Secret-Token": secret }, '{"update_id":1}')).status).toBe(200);
  });

  it("el secreto cambia si cambia el token", async () => {
    expect(await webhookSecret("otro:token")).not.toBe(await webhookSecret(env.TELEGRAM_BOT_TOKEN));
  });

  it("avisa si falta el token", async () => {
    const r = await post({}, "{}", { ...env, TELEGRAM_BOT_TOKEN: "" });
    expect(r.status).toBe(503);
    expect(await r.text()).toContain("TELEGRAM_BOT_TOKEN");
  });

  it("404 fuera de las rutas conocidas", async () => {
    expect((await worker.fetch(new Request(`${BASE}/`), env)).status).toBe(404);
  });
});

describe("configuración desde el navegador", () => {
  it("registra el webhook en este mismo Worker y el menú de comandos", async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) });
      return new Response('{"ok":true}');
    });
    const r = await worker.fetch(new Request(`${BASE}${SETUP_PATH}?url=https://malicioso.example`), env);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("✅");
    expect(calls.map((c) => c.url.split("/").pop())).toEqual(["setWebhook", "setMyCommands"]);
    expect(calls[0]!.body).toMatchObject({
      url: `${BASE}${WEBHOOK_PATH}`,
      secret_token: await webhookSecret(env.TELEGRAM_BOT_TOKEN),
      allowed_updates: ["message", "edited_message", "callback_query"],
    });
  });

  it("muestra el error si Telegram rechaza el token", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"ok":false,"description":"Unauthorized"}', { status: 401 }));
    const r = await worker.fetch(new Request(`${BASE}${SETUP_PATH}`), env);
    expect(r.status).toBe(502);
    expect(await r.text()).toContain("Unauthorized");
  });
});

describe("cliente de Telegram", () => {
  it("llama a fetch sin depender de `this` (regresión: Illegal invocation en Workers)", async () => {
    const { HttpTelegramClient } = await import("../src/telegram");
    vi.stubGlobal("fetch", function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(new Response('{"ok":true,"result":{"message_id":7}}'));
    });
    await expect(new HttpTelegramClient("t").sendMessage(1, "hola")).resolves.toBe(7);
  });
});
