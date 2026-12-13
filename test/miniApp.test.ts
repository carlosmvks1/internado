import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handleUpdate } from "../src/bot";
import { runBatch } from "../src/process";
import { miniApp } from "../src/miniApp";
import { changeTask } from "../src/reminders";
import { callback, CHAT, FakeAi, makeDepsWithFichas, task, textUpdate } from "./helpers";

const token = "demo-test";
function setup() {
  const h = makeDepsWithFichas(new FakeAi({ tasks: [task(1, { action: "reclamar BH" })], no_action: [] }));
  const date = h.deps.now().getTime() / 1000;
  function sign(id = CHAT, timestamp = date) {
    const user = JSON.stringify({ id });
    const key = createHmac("sha256", "WebAppData").update(token).digest();
    const hash = createHmac("sha256", key).update("auth_date=" + timestamp + "\nuser=" + user).digest("hex");
    return new URLSearchParams({user, hash, auth_date: String(timestamp)}).toString();
  }
  const post = (body: unknown, auth = sign()) => miniApp(new Request("https://demo.test/ronda", {
    method: "POST", headers: { "X-Telegram-Init-Data": auth }, body: JSON.stringify(body)
  }), token, h.deps);
  async function list() {
    const res = await post({ op: "list" });
    assert.equal(res.status, 200);
    return (await res.json<{tasks: Array<{id:number; action:string; label:string}>}>()).tasks;
  }
  async function draft() {
    await handleUpdate(textUpdate("A reclamar BH"), h.deps);
    await handleUpdate(textUpdate("/procesar"), h.deps);
    await runBatch(h.queue[0]!, h.deps);
  }
  const confirm = () => handleUpdate(callback("b:a:" + h.queue[0]), h.deps);
  return { ...h, post, sign, date, list, draft, confirm };
}

test("Telegram → borrador privado → confirmación → Mini App → hecha → Telegram", async () => {
  const h = setup();
  await h.draft();
  assert.deepEqual(await h.list(), []);
  await h.confirm();
  const [t] = await h.list();
  assert.ok(t?.label);
  assert.match(t.action, /BH/i);
  assert.ok(!("notes" in t));
  const fire = new Date(h.deps.now().getTime() + 3600000).toISOString();
  await h.deps.repo.insertReminder({task_id:t.id,chat_id:CHAT,kind:"snooze",anchor:"manual",fire_at:fire},h.deps.now());
  assert.equal((await h.deps.repo.activeReminders(t.id)).length, 1);
  const done = () => h.post({...t, op:"done"});
  assert.deepEqual((await Promise.all([done(), done()])).map(r=>r.status).sort(), [200,409]);
  assert.deepEqual(await h.list(), []);
  assert.equal((await h.deps.repo.activeReminders(t.id)).length, 0);
  await handleUpdate(callback("v:d:1"), h.deps);
  assert.match(h.tg.edits.at(-1)!.text, /BH/i);
  assert.equal(h.raw.prepare("SELECT count(*) n FROM task_events WHERE field='status' AND new_value='hecha'").get()!.n,1);
});

test("rechaza otra cuenta, firma incorrecta, datos repetidos y vencidos", async () => {
  const h = setup();
  for(const auth of ["", h.sign(99), h.sign()+"&user=x", h.sign().replace("hash=","hash=f"), h.sign(CHAT,h.date-901)]) {
    assert.equal((await h.post({op:"list"},auth)).status,401);
  }
});

test("una vista anterior no pisa cambios del bot ni tareas de otro chat", async () => {
  const h = setup();
  await h.draft(); await h.confirm();
  const [t] = await h.list();
  assert.ok(t);
  await changeTask(t.id,{status:"en_espera"},h.deps);
  assert.equal((await h.post({...t,op:"done"})).status,409);
  h.raw.prepare("UPDATE tasks SET chat_id=99").run();
  assert.equal((await h.post({...t,op:"done"})).status,404);
  assert.deepEqual(await h.list(),[]);
});

test("la página pública no incluye tareas, datos firmados ni credenciales", async () => {
  const h = setup();
  await h.draft(); await h.confirm();
  const res = await miniApp(new Request("https://demo.test/ronda"), token, h.deps);
  assert.match(res.headers.get("cache-control")!, /no-store/);
  const html = await res.text();
  assert.ok(!html.includes(token) && !html.includes("reclamar BH"));
  assert.match(html, /X-Telegram-Init-Data/);
  assert.doesNotThrow(() => new Function(html.split('<script nonce="')[1]!.split('">')[1]!.split("</script>")[0]!));
});
