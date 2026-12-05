import assert from "node:assert/strict";
import { test } from "node:test";
import { validateDraft } from "../src/ai/validate";
import { handleUpdate } from "../src/bot";
import { STALE_MS, runBatch, sweep } from "../src/process";
import { CHAT, FakeAi, makeDeps, task, textUpdate } from "./helpers";

const notes = (...texts: string[]) => texts.map((text, i) => ({ n: i + 1, time: "06:00", text }));

test("flujo completo: notas → /procesar → borrador → confirmar todo → tareas", async () => {
  const ai = new FakeAi({ tasks: [task(1, { action: "reclamar BH" }), task(2, { action: "Rx tórax" })], no_action: [] });
  const { deps, tg, raw, queue } = makeDeps(ai);
  await handleUpdate(textUpdate("A reclamar BH"), deps);
  await handleUpdate(textUpdate("A Rx tórax"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  assert.equal(queue.length, 1);
  await runBatch(queue[0]!, deps);

  assert.match(tg.sent.find((s) => s.text.startsWith("📋 Borrador"))!.text, /2 tarea/);
  const cb = { update_id: 99, callback_query: { id: "c", from: { id: 42, is_bot: false, first_name: "Dr" }, message: { message_id: 1, date: 0, chat: { id: CHAT, type: "private" as const } }, data: `b:a:${queue[0]}` } };
  await handleUpdate(cb, deps);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM tasks").get() as { n: number }).n, 2);
  assert.equal((raw.prepare("SELECT status FROM batches").get() as { status: string }).status, "finished");
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM notes WHERE status = 'processed'").get() as { n: number }).n, 2);
});

test("número de tarea repetido: se renumera y queda para revisión", () => {
  const draft = { tasks: [task(1), task(1, { source_notes: [2], action: "otra" })], no_action: [] };
  const v = validateDraft(draft, notes("A uno", "A dos"));
  assert.deepEqual(v.draft.tasks.map((t) => t.n), [1, 2]);
  assert.ok(v.issues.some((i) => i.task === 2 && /repitió el número 1/.test(i.text)));
});

test("número repetido: ninguna nota se pierde ni queda procesada sin tarea", async () => {
  const ai = new FakeAi({ tasks: [task(1), task(1, { source_notes: [2], action: "otra" })], no_action: [] });
  const { deps, raw, queue } = makeDeps(ai);
  await handleUpdate(textUpdate("A uno"), deps);
  await handleUpdate(textUpdate("A dos"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await runBatch(queue[0]!, deps);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM draft_items").get() as { n: number }).n, 2);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM draft_item_notes").get() as { n: number }).n, 2);
  // La renumerada tiene alerta: no entra en "Confirmar todo".
  const alerts = raw.prepare("SELECT alerts FROM draft_items WHERE n = 2").get() as { alerts: string };
  assert.ok(JSON.parse(alerts.alerts).length > 0);
});

test("si Telegram falla al enviar el borrador, el reintento lo completa sin duplicar", async () => {
  const ai = new FakeAi({ tasks: [task(1), task(2)], no_action: [] });
  const { deps, tg, queue } = makeDeps(ai);
  await handleUpdate(textUpdate("A uno"), deps);
  await handleUpdate(textUpdate("A dos"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  const before = tg.sent.length;
  tg.failAfter = 2; // encabezado y 1.ª propuesta salen; la 2.ª falla
  await assert.rejects(runBatch(queue[0]!, deps));
  const afterFail = tg.sent.slice(before).map((s) => s.text);
  assert.equal(afterFail.length, 2);

  await runBatch(queue[0]!, deps); // reintento de la cola
  const all = tg.sent.slice(before).map((s) => s.text);
  assert.equal(all.filter((t) => t.startsWith("📋 Borrador")).length, 1, "el encabezado no se repite");
  assert.equal(all.filter((t) => t.includes("tarea 1")).length, 1);
  assert.equal(all.filter((t) => t.includes("tarea 2")).length, 1);
  assert.equal(ai.calls, 1, "no se vuelve a llamar a la IA");

  await runBatch(queue[0]!, deps); // entrega duplicada: nada nuevo
  assert.equal(tg.sent.length - before, 3);
});

test("sweep libera un procesamiento colgado, devuelve las notas y avisa", async () => {
  const ai = new FakeAi({ tasks: [task(1)], no_action: [] });
  const { deps, tg, raw, clock, queue } = makeDeps(ai);
  await handleUpdate(textUpdate("A uno"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  assert.equal(queue.length, 1); // nunca se consume: el Worker "se cortó"

  assert.deepEqual(await sweep(deps), { expired: 0, prompts: 0 }, "todavía no está vencido");
  clock.now = new Date(clock.now.getTime() + STALE_MS + 1000);
  assert.deepEqual(await sweep(deps), { expired: 1, prompts: 0 });
  assert.equal((raw.prepare("SELECT status FROM batches").get() as { status: string }).status, "failed");
  assert.equal(await deps.repo.countInbox(CHAT), 1);
  assert.match(tg.sent.at(-1)!.text, /tardó demasiado/);

  // Una entrega tardía de la cola ya no procesa nada.
  await runBatch(queue[0]!, deps);
  assert.equal(ai.calls, 0);
  // Y se puede volver a procesar.
  await handleUpdate(textUpdate("/procesar"), deps);
  assert.equal(queue.length, 2);
});

test("sweep borra pedidos de edición viejos", async () => {
  const { deps, clock } = makeDeps(new FakeAi({}));
  await deps.repo.saveInputPrompt(CHAT, 1, { target: "task", target_id: 1, field: "action" }, clock.now);
  clock.now = new Date(clock.now.getTime() + 8 * 24 * 3600 * 1000);
  assert.equal((await sweep(deps)).prompts, 1);
});

test("si la IA falla, las notas vuelven a la bandeja", async () => {
  const { deps, tg, queue } = makeDeps(new FakeAi(new Error("límite diario")));
  await handleUpdate(textUpdate("A uno"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await runBatch(queue[0]!, deps);
  assert.equal(await deps.repo.countInbox(CHAT), 1);
  assert.match(tg.sent.at(-1)!.text, /No pude procesar/);
});

test("respuesta vacía de la IA: es una falla, no un borrador cerrado", async () => {
  const { deps, tg, raw, queue } = makeDeps(new FakeAi({ tasks: [], no_action: [] }));
  await handleUpdate(textUpdate("Cama 1: hemograma"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await runBatch(queue[0]!, deps);
  assert.equal((raw.prepare("SELECT status FROM batches").get() as { status: string }).status, "failed");
  assert.equal(await deps.repo.countInbox(CHAT), 1);
  assert.match(tg.sent.at(-1)!.text, /No pude procesar/);
  assert.ok(!tg.sent.some((s) => s.text.includes("Borrador cerrado")));
});

test("lee la respuesta de la IA en formato propio y en formato OpenAI (gpt-oss)", async () => {
  const { extractResponse } = await import("../src/ai/interpreter");
  const draft = { tasks: [], no_action: [] };
  assert.deepEqual(extractResponse({ response: draft }), draft);
  assert.equal(extractResponse({ choices: [{ message: { content: '{"tasks":[]}' } }] }), '{"tasks":[]}');
});

test("flujo completo con respuesta en formato OpenAI", async () => {
  const content = JSON.stringify({ tasks: [task(1, { patient: "Cama 1", action: "hemograma" })], no_action: [] });
  const ai = { run: async () => ({ choices: [{ message: { role: "assistant", content } }] }) };
  const { deps, tg, queue } = makeDeps(ai);
  await handleUpdate(textUpdate("Cama 1: hemograma"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await runBatch(queue[0]!, deps);
  assert.match(tg.sent.find((s) => s.text.startsWith("📋 Borrador"))!.text, /1 tarea/);
});
