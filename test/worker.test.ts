import { describe, expect, it } from "vitest";
import worker, { WEBHOOK_PATH, type Env } from "../src/index";

const env = {
  DB: {} as Env["DB"],
  TELEGRAM_BOT_TOKEN: "t",
  WEBHOOK_SECRET: "s3cret",
  ALLOWED_USER_ID: "111",
  TIME_ZONE: "America/Tegucigalpa",
} satisfies Env;

const post = (headers: Record<string, string>, body = "{}") =>
  worker.fetch(new Request(`https://x${WEBHOOK_PATH}`, { method: "POST", headers, body }), env);

describe("webhook", () => {
  it("rechaza solicitudes sin el secreto de Telegram", async () => {
    expect((await post({})).status).toBe(401);
    expect((await post({ "X-Telegram-Bot-Api-Secret-Token": "otro" })).status).toBe(401);
  });

  it("acepta una actualización vacía con el secreto correcto", async () => {
    expect((await post({ "X-Telegram-Bot-Api-Secret-Token": "s3cret" }, '{"update_id":1}')).status).toBe(200);
  });

  it("404 fuera de la ruta del webhook", async () => {
    expect((await worker.fetch(new Request("https://x/"), env)).status).toBe(404);
  });
});
