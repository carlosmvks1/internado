import assert from "node:assert/strict";
import { test } from "node:test";
import { validateDraft } from "../src/ai/validate";
import { handleUpdate } from "../src/bot";
import { STALE_MS, runBatch, sweep } from "../src/process";
import { CHAT, FakeAi, callback, makeDeps, makeDepsWithFichas, task, textUpdate } from "./helpers";

const notes = (...texts: string[]) => texts.map((text, i) => ({ n: i + 1, time: "06:00", text }));

test("flujo completo: notas → /procesar → borrador → confirmar todo → tareas", async () => {
  const ai = new FakeAi({ tasks: [task(1, { action: "reclamar BH" }), task(2, { action: "solicitar Rx tórax" })], no_action: [] });
  const { deps, tg, raw, queue } = makeDepsWithFichas(ai);
  await handleUpdate(textUpdate("A reclamar BH"), deps);
  await handleUpdate(textUpdate("A Rx tórax"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  assert.equal(queue.length, 1);
  await runBatch(queue[0]!, deps);

  assert.match(tg.sent.find((s) => s.text.startsWith("📋 Entendí"))!.text, /Entendí 2 tarea/);
  const cb = { update_id: 99, callback_query: { id: "c", from: { id: 42, is_bot: false, first_name: "Dr" }, message: { message_id: 1, date: 0, chat: { id: CHAT, type: "private" as const } }, data: `b:a:${queue[0]}` } };
  await handleUpdate(cb, deps);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM tasks").get() as { n: number }).n, 2);
  assert.equal((raw.prepare("SELECT status FROM batches").get() as { status: string }).status, "finished");
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM notes WHERE status = 'processed'").get() as { n: number }).n, 2);
});

test("un lote sin tareas muestra la nota y permite devolverla una sola vez", async () => {
  const ai = new FakeAi({ tasks: [], no_action: [{ note: 1, reason: "Informativa" }] });
  const { deps, tg, queue } = makeDeps(ai);
  await handleUpdate(textUpdate("Nota informativa"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await runBatch(queue[0]!, deps);

  assert.equal((await deps.repo.getBatch(queue[0]!))?.status, "finished");
  assert.deepEqual(await deps.repo.listInbox(CHAT), []);
  const summary = tg.edits.at(-1)!;
  assert.ok(summary.text.includes("➖ Sin tareas: «Nota informativa» (Informativa)"));
  const button = summary.keyboard?.flat().find((b) => b.text === "↩ Devolver a /bandeja (1)");
  assert.ok(button?.callback_data);
  await handleUpdate(callback(button.callback_data, summary.messageId), deps);
  assert.deepEqual((await deps.repo.listInbox(CHAT)).map((note) => note.text), ["Nota informativa"]);
  const returned = tg.edits.at(-1)!;
  assert.ok(returned.text.includes("↩ 1 nota(s) devueltas a /bandeja"));
  assert.deepEqual(returned.keyboard, []);

  await handleUpdate(callback(button.callback_data, summary.messageId), deps);
  assert.deepEqual(tg.edits.at(-1), returned);
  assert.equal((await deps.repo.listInbox(CHAT)).length, 1);
});

test("al guardar un lote mixto, el resumen permite devolver solo la nota sin tareas", async () => {
  const ai = new FakeAi({ tasks: [task(1)], no_action: [{ note: 2, reason: "Informativa" }] });
  const { deps, tg, queue } = makeDepsWithFichas(ai);
  await handleUpdate(textUpdate("A uno"), deps);
  await handleUpdate(textUpdate("Nota informativa"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  const batchId = queue[0]!;
  await runBatch(batchId, deps);
  await handleUpdate(callback(`d:s:${batchId}`), deps);

  assert.equal((await deps.repo.getBatch(batchId))?.status, "finished");
  const summary = tg.edits.at(-1)!;
  assert.match(summary.text, /Agregué 1 tarea/);
  assert.ok(summary.text.includes("➖ Sin tareas: «Nota informativa» (Informativa)"));
  const button = summary.keyboard?.flat().find((b) => b.text === "↩ Devolver a /bandeja (1)");
  assert.ok(button?.callback_data);
  await handleUpdate(callback(button.callback_data, summary.messageId), deps);
  assert.deepEqual((await deps.repo.listInbox(CHAT)).map((note) => note.text), ["Nota informativa"]);
  assert.deepEqual((await deps.repo.notesOfBatch(batchId)).map((note) => note.status), ["processed"]);
});

test("número de tarea repetido: se renumera y queda para revisión", () => {
  const draft = { tasks: [task(1), task(1, { source_notes: [2], action: "otra" })], no_action: [] };
  const v = validateDraft(draft, notes("A uno", "A dos"));
  assert.deepEqual(v.draft.pieces.map((t) => t.n), [1, 2]);
  assert.ok(v.issues.some((i) => i.task === 2 && /repitió el número 1/.test(i.text)));
});

test("número repetido: ninguna nota se pierde ni queda procesada sin tarea", async () => {
  const ai = new FakeAi({ tasks: [task(1), task(1, { source_notes: [2], action: "otra" })], no_action: [] });
  const { deps, raw, queue } = makeDepsWithFichas(ai);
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

test("si Telegram falla al enviar el borrador, el reintento lo manda una sola vez", async () => {
  const ai = new FakeAi({ tasks: [task(1), task(2)], no_action: [] });
  const { deps, tg, queue } = makeDepsWithFichas(ai);
  await handleUpdate(textUpdate("A uno"), deps);
  await handleUpdate(textUpdate("A dos"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  const before = tg.sent.length;
  tg.failAfter = 0; // el envío del borrador falla
  await assert.rejects(runBatch(queue[0]!, deps));
  assert.equal(tg.sent.length, before);

  await runBatch(queue[0]!, deps); // reintento de la cola
  await runBatch(queue[0]!, deps); // entrega duplicada
  const drafts = tg.sent.slice(before).filter((s) => s.text.startsWith("📋 Entendí"));
  assert.equal(drafts.length, 1, "un solo mensaje de borrador");
  assert.match(drafts[0]!.text, /tarea 1[\s\S]*tarea 2/);
  assert.equal(ai.calls, 1, "no se vuelve a llamar a la IA");
});

test("sweep libera un procesamiento colgado, devuelve las notas y avisa", async () => {
  const ai = new FakeAi({ tasks: [task(1)], no_action: [] });
  const { deps, tg, raw, clock, queue } = makeDepsWithFichas(ai);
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

test("sweep devuelve las notas que quedaron reservadas en un lote fallido", async () => {
  const { deps, clock, queue } = makeDeps(new FakeAi({}));
  await handleUpdate(textUpdate("Nota reservada"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await deps.repo.transitionBatch(queue[0]!, ["queued"], "failed", clock.now);
  assert.deepEqual(await deps.repo.listInbox(CHAT), []);

  await sweep(deps);

  assert.deepEqual((await deps.repo.listInbox(CHAT)).map((note) => note.text), ["Nota reservada"]);
});

test("sweep borra pedidos de edición viejos", async () => {
  const { deps, clock } = makeDepsWithFichas(new FakeAi({}));
  await deps.repo.saveInputPrompt(CHAT, 1, { target: "task", target_id: 1, field: "action" }, clock.now);
  clock.now = new Date(clock.now.getTime() + 8 * 24 * 3600 * 1000);
  assert.equal((await sweep(deps)).prompts, 1);
});

test("si la IA falla, las notas vuelven a la bandeja", async () => {
  const { deps, tg, queue } = makeDepsWithFichas(new FakeAi(new Error("límite diario")));
  await handleUpdate(textUpdate("A uno"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await runBatch(queue[0]!, deps);
  assert.equal(await deps.repo.countInbox(CHAT), 1);
  assert.match(tg.sent.at(-1)!.text, /No pude procesar/);
});

test("respuesta vacía de la IA: es una falla, no un borrador cerrado", async () => {
  const { deps, tg, raw, queue } = makeDepsWithFichas(new FakeAi({ tasks: [], no_action: [] }));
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
  const { deps, tg, queue } = makeDepsWithFichas(ai);
  await handleUpdate(textUpdate("Cama 1: hemograma"), deps);
  await handleUpdate(textUpdate("/procesar"), deps);
  await runBatch(queue[0]!, deps);
  assert.match(tg.sent.find((s) => s.text.startsWith("📋 Entendí"))!.text, /Entendí 1 tarea/);
});

// ───────────── Borrador en un solo mensaje ─────────────

const cbUpdate = (data: string, messageId: number) => ({
  update_id: Math.floor(Math.random() * 1e9),
  callback_query: {
    id: "cb",
    from: { id: 42, is_bot: false, first_name: "Dr" },
    message: { message_id: messageId, date: 0, chat: { id: CHAT, type: "private" as const } },
    data,
  },
});

async function draftWith(tasks: unknown[], texts: string[]) {
  const ctx = makeDepsWithFichas(new FakeAi({ tasks, no_action: [] }));
  for (const t of texts) await handleUpdate(textUpdate(t), ctx.deps);
  await handleUpdate(textUpdate("/procesar"), ctx.deps);
  await runBatch(ctx.queue[0]!, ctx.deps);
  const draft = ctx.tg.sent.at(-1)!;
  const items = await ctx.deps.repo.listItems(ctx.queue[0]!);
  const lastEdit = () => ctx.tg.edits.filter((e) => e.messageId === draft.id).at(-1)!;
  return { ...ctx, draft, items, lastEdit, batchId: ctx.queue[0]! };
}

test("el borrador es un solo mensaje agrupado por paciente, sin repetir las notas", async () => {
  const { tg, draft } = await draftWith(
    [task(1, { patient: "Cama 1", action: "tomar hemograma", source_notes: [1] }), task(2, { patient: "Cama 1", action: "CD4", source_notes: [1] }), task(3, { patient: "Cama 2", action: "pedir IC cardio", source_notes: [2] })],
    ["Cama 1: hemograma, CD4", "Cama 2: IC cardio"],
  );
  assert.equal(tg.sent.filter((s) => s.text.startsWith("📋 Entendí")).length, 1);
  assert.equal(draft.text.match(/Cama 1/g)!.length, 1, "el paciente aparece una vez como grupo");
  assert.ok(!draft.text.includes("«"), "no repite el texto de las notas");
  const kb = draft.opts!.keyboard!;
  assert.deepEqual(kb[0]!.map((b) => b.text), ["1", "2", "3"]);
  assert.deepEqual(kb.at(-1)!.map((b) => b.text), ["✏️ Corregir", "➕ Agregar 3 a pendientes"]);
});

test("tocar un número hace que no se agregue; Agregar suma el resto y el mensaje queda como resumen", async () => {
  const { deps, tg, raw, draft, items, lastEdit } = await draftWith(
    [task(1, { action: "tomar hemograma" }), task(2, { action: "CD4", source_notes: [1] })],
    ["A hemograma CD4"],
  );
  const sentBefore = tg.sent.length;
  await handleUpdate(cbUpdate(`d:t:${items[1]!.id}`, draft.id), deps);
  assert.deepEqual(lastEdit().keyboard!.at(-1)!.map((b) => b.text), ["✏️ Corregir", "➕ Agregar 1 a pendientes"]);
  assert.equal(lastEdit().keyboard![0]![1]!.text, "2 🚫");
  assert.match(lastEdit().text, /🚫 2\. CD4 \(no se agrega\)/);

  await handleUpdate(cbUpdate(`d:s:${items[0]!.batch_id}`, draft.id), deps);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM tasks").get() as { n: number }).n, 1);
  assert.equal((raw.prepare("SELECT status FROM batches").get() as { status: string }).status, "finished");
  assert.match(lastEdit().text, /Agregué 1 tarea\(s\) a tus pendientes[\s\S]*🚫 1 no agregada/);
  assert.deepEqual(lastEdit().keyboard, [[{ text: "📋 Ver pendientes", callback_data: "l:p" }]]);
  assert.equal(tg.sent.length, sentBefore, "no manda mensajes nuevos");
  assert.equal(tg.answers.at(-1), "➕ 1 agregada(s) · 🚫 1 no agregada(s)");
});

test("las tareas con duda quedan ⚠️: tocarlas no alcanza; se guardan solo al aclarar la duda", async () => {
  const { deps, raw, draft, items, lastEdit, batchId } = await draftWith(
    [task(1, { action: "tomar hemograma" }), task(2, { action: "reclamar EGO", doubt: "¿Ya salió?", source_notes: [1] })],
    ["A hemograma, pendiente EGO"],
  );
  assert.match(draft.text, /⚠️ 2\. reclamar EGO/);
  assert.match(draft.text, /❓ ¿Ya salió\?/);
  assert.equal(draft.opts!.keyboard!.at(-1)![1]!.text, "➕ Agregar 1 a pendientes");

  await handleUpdate(cbUpdate(`d:s:${batchId}`, draft.id), deps);
  assert.equal((raw.prepare("SELECT status FROM batches").get() as { status: string }).status, "draft");
  assert.match(lastEdit().text, /Entendí 2[\s\S]* 1\. tomar hemograma/);
  assert.equal(lastEdit().keyboard![0]!.length, 1, "solo queda el botón de la ⚠️");

  // Tocar ⚠️ abre la corrección: con la duda abierta no se puede marcar para guardar.
  await handleUpdate(cbUpdate(`d:t:${items[1]!.id}`, draft.id), deps);
  assert.match(lastEdit().text, /^⚠️ Para poder guardarla falta: aclarar la duda/);
  await handleUpdate(cbUpdate(`d:s:${batchId}`, draft.id), deps);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM tasks").get() as { n: number }).n, 1);
  // ✓ Ya está claro (o reescribir la acción) la libera.
  await handleUpdate(cbUpdate(`i:q:${items[1]!.id}`, draft.id), deps);
  await handleUpdate(cbUpdate(`d:s:${batchId}`, draft.id), deps);
  assert.equal((raw.prepare("SELECT COUNT(*) n FROM tasks").get() as { n: number }).n, 2);
  assert.equal((raw.prepare("SELECT status FROM batches").get() as { status: string }).status, "finished");
});

test("editar desde el borrador: todo en el mismo mensaje y el chat queda limpio", async () => {
  const { deps, tg, draft, items, lastEdit, batchId } = await draftWith([task(1, { action: "hemograma" })], ["A hemograma"]);
  await handleUpdate(cbUpdate(`d:e:${batchId}`, draft.id), deps);
  assert.equal(lastEdit().keyboard![0]![0]!.text, "✏️ 1");
  await handleUpdate(cbUpdate(`i:e:${items[0]!.id}`, draft.id), deps);
  assert.match(lastEdit().text, /✏️ Editando/);

  await handleUpdate(cbUpdate(`i:f:${items[0]!.id}:d`, draft.id), deps); // pedir plazo
  const prompt = tg.sent.at(-1)!;
  const reply = textUpdate("antes 11");
  await handleUpdate({ ...reply, message: { ...reply.message, reply_to_message: { message_id: prompt.id, date: 0, chat: { id: CHAT, type: "private" as const } } } }, deps);
  assert.match(lastEdit().text, /antes de las 11:00/);
  assert.deepEqual(tg.deleted, [prompt.id, reply.message.message_id]);

  await handleUpdate(cbUpdate(`i:b:${items[0]!.id}`, draft.id), deps); // ⬅ Listo
  assert.match(lastEdit().text, /📋 Entendí[\s\S]*hemograma — 🕐 antes de las 11:00/);
});

test("pedir /procesar con un borrador abierto lo reenvía y deja una sola copia con botones", async () => {
  const { deps, tg, draft } = await draftWith([task(1)], ["A uno"]);
  await handleUpdate(textUpdate("/procesar"), deps);
  const old = tg.edits.filter((e) => e.messageId === draft.id).at(-1)!;
  assert.match(old.text, /sigue más abajo/);
  assert.ok(!old.keyboard?.length);
  assert.match(tg.sent.at(-1)!.text, /📋 Entendí/);
});
