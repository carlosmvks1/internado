import type { Deps } from "./bot";
import { changeTask } from "./reminders";
import { page } from "./miniPage";

const encoder = new TextEncoder();
const algo = { name: "HMAC", hash: "SHA-256" };
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const reply = (body: unknown, status = 200) => Response.json(body, { headers, status });

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
async function authorized(raw: string, token: string, deps: Deps): Promise<boolean> {
  if (!token || !raw || raw.length > 8192) return false;
  const params = new URLSearchParams(raw);
  const keys = Array.from(params.keys());
  if (new Set(keys).size !== keys.length) return false;
  const hash = params.get("hash") ?? "";
  const age = deps.now().getTime() / 1000 - Number(params.get("auth_date"));
  if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isFinite(age) || age < -30 || age > 900) return false;
  const data = keys.filter(k => k !== "hash").sort().map(k => k + "=" + params.get(k)).join("\n");
  const seed = await crypto.subtle.importKey("raw", encoder.encode("WebAppData"), algo, false, ["sign"]);
  const secret = await crypto.subtle.sign("HMAC", seed, encoder.encode(token));
  const key = await crypto.subtle.importKey("raw", secret, algo, false, ["verify"]);
  const signature = Uint8Array.from(hash.match(/../g)!, b => parseInt(b, 16));
  if (!await crypto.subtle.verify("HMAC", key, signature, encoder.encode(data))) return false;
  const allowed = deps.config.allowedUserId;
  try {
    return allowed > 0 && JSON.parse(params.get("user") ?? "null")?.id === allowed;
  } catch { return false; }
}

export async function miniApp(req: Request, token: string, deps: Deps): Promise<Response> {
  if (req.method === "GET") {
    const nonce = crypto.randomUUID();
    return new Response(page(nonce), { headers: { ...headers,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}' https://telegram.org; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'`
    } });
  }
  if (req.method !== "POST") return reply(null, 405);
  if (!await authorized(req.headers.get("X-Telegram-Init-Data") ?? "", token, deps)) return reply(null, 401);
  const chat = deps.config.allowedUserId;
  try {
    const input = await req.json<Record<string, unknown>>().catch(() => null);
    if (input?.op === "list") {
      const tasks = await deps.repo.listTasks(chat, ["pendiente", "en_espera"], 101);
      return reply({ more: tasks.length > 100, tasks: tasks.slice(0, 100).map(t => ({
        id: t.id, episode: t.episode_id, label: t.patient_label, action: t.action,
        status: t.status, due: t.due_text ?? t.due_time, version: t.updated_at
      })) });
    }
    if (input?.op !== "done" || typeof input.id !== "number" || !Number.isSafeInteger(input.id)) return reply(null, 400);
    const task = await deps.repo.getTask(input.id);
    if (!task || task.chat_id !== chat) return reply(null, 404);
    if (task.status === "hecha" || task.updated_at !== input.version || task.status !== input.status ||
        task.episode_id !== input.episode || task.patient_label !== input.label || task.action !== input.action) return reply(null, 409);
    return await changeTask(task.id, { status: "hecha" }, deps, task) ? reply({ ok: true }) : reply(null, 409);
  } catch { return reply(null, 500); }
}
