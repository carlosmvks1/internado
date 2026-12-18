import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { handleUpdate } from "../src/bot";
import { Repo } from "../src/db";
import { commands, type Env } from "../src/index";
import { HttpTelegramClient } from "../src/telegram";
import { callback, CHAT, FakeAi, makeDb, makeDeps, seedFichas, textUpdate } from "./helpers";

const AT = "2026-12-05T02:00:00.000Z";
const OTHER = CHAT + 1;
const TABLES = [
  "shifts", "notes", "batches", "draft_items", "draft_item_notes", "tasks", "task_notes", "task_events",
  "input_prompts", "reminders", "patients", "episodes", "bed_assignments", "record_events", "entries",
  "entry_notes", "patient_prompts",
];

function seed(raw: DatabaseSync, chat: number, status: "draft" | "interpreting" | "queued" = "draft") {
  seedFichas(raw, [`ABC${chat}`, `XYZ${chat}`], chat);
  const patient = Number(raw.prepare("SELECT id FROM patients WHERE chat_id = ? ORDER BY id").get(chat)!.id);
  const episode = Number(raw.prepare("SELECT id FROM episodes WHERE patient_id = ?").get(patient)!.id);
  raw.prepare("UPDATE patients SET sex = 'F', background = 'Antecedente de prueba' WHERE id = ?").run(patient);
  raw.prepare(`UPDATE episodes SET service = 'Medicina', ward = 'Sala A', age = '30 años',
    weight = '60 kg', diagnoses = 'Diagnóstico de prueba', admitted_on = '04/12/2026' WHERE id = ?`).run(episode);
  raw.prepare("UPDATE episodes SET status = 'egresado', discharged_at = ? WHERE chat_id = ? AND id <> ?")
    .run(AT, chat, episode);
  const { lastInsertRowid: shift } = raw.prepare("INSERT INTO shifts (chat_id, opened_at) VALUES (?, ?)").run(chat, AT);
  const { lastInsertRowid: batch } = raw.prepare(
    "INSERT INTO batches (chat_id, status, created_at, updated_at) VALUES (?, ?, ?, ?)",
  ).run(chat, status, AT, AT);
  const note = raw.prepare(`INSERT INTO notes (chat_id, message_id, shift_id, text, sent_at, received_at, batch_id, episode_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const { lastInsertRowid: source } = note.run(chat, 1, shift, "Nota del lote", AT, AT, batch, episode);
  note.run(chat, 2, shift, "Nota en bandeja de prueba", AT, AT, null, episode);
  const { lastInsertRowid: item } = raw.prepare(`INSERT INTO draft_items
    (batch_id, n, category, action, status, priority, episode_id) VALUES (?, 1, 'encargo', 'Propuesta', 'pendiente', 'P3', ?)`)
    .run(batch, episode);
  raw.prepare("INSERT INTO draft_item_notes VALUES (?, ?)").run(item, source);

  const { lastInsertRowid: task } = raw.prepare(`INSERT INTO tasks
    (chat_id, source_item_id, episode_id, category, action, status, priority, created_at, updated_at, due_at, completed_at)
    VALUES (?, ?, ?, 'encargo', 'Tarea del ingreso', 'hecha', 'P3', ?, ?, ?, ?)`)
    .run(chat, item, episode, AT, AT, AT, AT);
  raw.prepare(`INSERT INTO tasks
    (chat_id, category, action, status, priority, depends_on, created_at, updated_at)
    VALUES (?, 'encargo', 'Tarea general', 'en_espera', 'P3', ?, ?, ?)`).run(chat, task, AT, AT);
  raw.prepare("INSERT INTO task_notes VALUES (?, ?)").run(task, source);
  raw.prepare("INSERT INTO task_events (task_id, at, field, new_value) VALUES (?, ?, 'status', 'hecha')").run(task, AT);
  raw.prepare("INSERT INTO input_prompts VALUES (?, 100, 'task', ?, 'action', ?)").run(chat, task, AT);
  raw.prepare(`INSERT INTO reminders (task_id, chat_id, kind, anchor, fire_at, created_at)
    VALUES (?, ?, 'due', ?, ?, ?)`).run(task, chat, AT, AT, AT);
  raw.prepare("INSERT INTO record_events (patient_id, episode_id, at, field) VALUES (?, ?, ?, 'bed')").run(patient, episode, AT);
  const { lastInsertRowid: entry } = raw.prepare(`INSERT INTO entries
    (chat_id, episode_id, kind, certainty, source, text, quote, observed_at, created_at)
    VALUES (?, ?, 'impresion', 'probable', 'pase', 'Pieza clínica de prueba', 'Frase original de prueba', ?, ?)`)
    .run(chat, episode, AT, AT);
  raw.prepare(`INSERT INTO entries (chat_id, episode_id, kind, source, text, observed_at, created_at)
    VALUES (?, ?, 'clinico', 'pase', 'Pieza anterior', '2026-12-04T02:00:00.000Z', ?)`).run(chat, episode, AT);
  raw.prepare("INSERT INTO entry_notes VALUES (?, ?)").run(entry, source);
  raw.prepare("INSERT INTO patient_prompts VALUES (?, 200, ?, 'age', NULL, ?)").run(chat, episode, AT);
}

function allRows(raw: DatabaseSync) {
  return Object.fromEntries(TABLES.map(table => [table, raw.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()]));
}

function setup(status?: "interpreting" | "queued") {
  const ctx = makeDeps(new FakeAi({}), new Date(AT));
  seed(ctx.raw, CHAT, status);
  return {
    ...ctx,
    command: (cmd: string) => handleUpdate(textUpdate(cmd), ctx.deps),
    press: async (label: string) => {
      const view = ctx.tg.edits.at(-1) ?? ctx.tg.sent.at(-1)!;
      const keyboard = "opts" in view ? view.opts?.keyboard : "keyboard" in view ? view.keyboard : undefined;
      const button = keyboard?.flat().find(button => button.text === label);
      assert.ok(button, `Falta el botón ${label}`);
      await handleUpdate(callback(button.callback_data, "messageId" in view ? view.messageId : view.id, view.text), ctx.deps);
    },
  };
}

test("rotación figura en la ayuda y el menú de Telegram", async () => {
  const ctx = setup();
  await ctx.command("/ayuda");
  assert.match(ctx.tg.sent.at(-1)!.text, /\/rotacion/);
  assert.ok(commands({} as Env).some(c => c.command === "rotacion"));
});

test("exporta la ficha, el registro, las tareas y la bandeja del chat sin modificar filas", async () => {
  const ctx = setup();
  const chatRows = allRows(ctx.raw);
  seed(ctx.raw, OTHER);
  const before = allRows(ctx.raw);
  await ctx.command("/rotacion");
  assert.match(ctx.tg.sent.at(-1)!.text, /Pacientes: 2\nIngresos: 1 activos y 1 egresados\nTareas: 1 abiertas y 1 hechas\nPiezas del registro: 2 · Notas: 2/);
  await ctx.press("📦 Exportar");
  assert.deepEqual(ctx.tg.documents.map(d => [d.chatId, d.filename]), [
    [CHAT, "rotacion-2026-12-04.md"], [CHAT, "rotacion-2026-12-04.json"],
  ]);
  const markdown = await ctx.tg.documents[0]!.document.text();
  for (const part of [
    `ABC${CHAT}`, `XYZ${CHAT}`, "Cama: 90", "Servicio: Medicina", "Sala: Sala A", "Edad: 30 años",
    "Sexo: F", "Peso: 60 kg", "Diagnóstico de prueba", "Antecedente de prueba", "04/12/2026",
    "Historial de camas", "Certeza: Probable · Fuente: pase", "Pieza clínica de prueba",
    "Frase original de prueba", "Tarea del ingreso · Hecha · Plazo:", "Cierre:",
    "Tarea general · En espera", "Nota en bandeja de prueba", "20:00",
  ]) assert.ok(markdown.includes(part), part);
  assert.ok(markdown.indexOf("Pieza anterior") < markdown.indexOf("Pieza clínica de prueba"));
  assert.doesNotMatch(markdown, /Nota del lote/);
  const backup = JSON.parse(await ctx.tg.documents[1]!.document.text());
  assert.deepEqual(backup, JSON.parse(JSON.stringify(chatRows)));
  assert.deepEqual(allRows(ctx.raw), before);
});

test("mostrar la confirmación y cancelar conservan todas las filas", async () => {
  const ctx = setup();
  const before = allRows(ctx.raw);
  await ctx.command("/rotacion");
  await ctx.press("🗑 Borrar todo");
  assert.match(ctx.tg.edits.at(-1)!.text, /Pacientes: 2[\s\S]*No se puede deshacer\. ¿Exportaste\?/);
  assert.deepEqual(allRows(ctx.raw), before);
  await ctx.press("Cancelar");
  assert.deepEqual(allRows(ctx.raw), before);
});

test("borrar confirmado vacía las 17 tablas del chat y deja a /ronda y /pendientes funcionando", async () => {
  const ctx = makeDeps(new FakeAi({}));
  seed(ctx.raw, OTHER);
  const otherRows = allRows(ctx.raw);
  seed(ctx.raw, CHAT);
  await handleUpdate(textUpdate("/rotacion"), ctx.deps);
  const menu = ctx.tg.sent.at(-1)!;
  await handleUpdate(callback(menu.opts!.keyboard![0]![1]!.callback_data, menu.id, menu.text), ctx.deps);
  const confirmation = ctx.tg.edits.at(-1)!;
  await handleUpdate(callback(confirmation.keyboard![0]![0]!.callback_data, menu.id, confirmation.text), ctx.deps);
  assert.equal(ctx.tg.edits.at(-1)!.text, "🗑 Rotación cerrada: se borraron 2 pacientes, 2 tareas, 2 notas.");
  assert.deepEqual(allRows(ctx.raw), otherRows);
  const snapshot = await ctx.deps.repo.rotationSnapshot(CHAT);
  for (const table of TABLES) assert.deepEqual(snapshot[table as keyof typeof snapshot], [], table);
  await handleUpdate(textUpdate("/ronda"), ctx.deps);
  assert.match(ctx.tg.sent.at(-1)!.text, /No hay pacientes activos/);
  await handleUpdate(textUpdate("/pendientes"), ctx.deps);
  assert.match(ctx.tg.sent.at(-1)!.text, /No hay tareas pendientes/);
});

for (const status of ["interpreting", "queued"] as const) {
  test(`borrar con un lote ${status} avisa y conserva todas las filas`, async () => {
    const ctx = setup(status);
    const before = allRows(ctx.raw);
    await ctx.command("/rotacion");
    await ctx.press("🗑 Borrar todo");
    await ctx.press("Sí, borrar todo");
    assert.match(ctx.tg.sent.at(-1)!.text, /Esperá a que termine/);
    assert.deepEqual(allRows(ctx.raw), before);
  });
}

test("D1 agrupa el control de lotes y el borrado en una transacción", async () => {
  const { db, raw } = makeDb();
  let calls = 0;
  const repo = new Repo({
    ...db,
    async batch<T>(statements: Parameters<NonNullable<typeof db.batch>>[0]) {
      calls++;
      const results = [];
      raw.exec("BEGIN");
      try {
        for (const statement of statements) {
          const { results: rows } = await statement.all<T>();
          const changes = Number(raw.prepare("SELECT changes() AS n").get()!.n);
          results.push({ results: rows, meta: { changes } });
        }
        raw.exec("COMMIT");
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
      return results;
    },
  });
  seed(raw, CHAT, "interpreting");
  const before = allRows(raw);
  assert.equal(await repo.deleteRotation(CHAT), null);
  assert.deepEqual(allRows(raw), before);
  raw.prepare("UPDATE batches SET status = 'draft' WHERE chat_id = ?").run(CHAT);
  assert.deepEqual(await repo.deleteRotation(CHAT), { patients: 2, tasks: 2, notes: 2 });
  assert.equal(calls, 2);
  assert.ok(Object.values(await repo.rotationSnapshot(CHAT)).every(rows => rows.length === 0));
  assert.equal(calls, 3);
});

test("sendDocument envía un archivo multipart a Telegram", async () => {
  const tg = new HttpTelegramClient("token", async (url, init) => {
    assert.equal(url, "https://api.telegram.org/bottoken/sendDocument");
    assert.equal(init?.method, "POST");
    assert.equal(init?.headers, undefined);
    const form = init?.body;
    assert.ok(form instanceof FormData);
    assert.equal(form.get("chat_id"), String(CHAT));
    const file = form.get("document");
    assert.ok(file instanceof Blob && "name" in file);
    assert.equal(file.name, "rotacion.md");
    assert.equal(await file.text(), "# Rotación");
    return Response.json({ ok: true });
  });
  await tg.sendDocument(CHAT, "rotacion.md", new Blob(["# Rotación"]));
});

test("la ayuda: sin Mini App no muestra /ic; con Mini App sí, y nunca los respaldos anteriores", async () => {
  const ctx = setup();
  await ctx.command("/ayuda");
  const plain = ctx.tg.sent.at(-1)!.text;
  assert.ok(plain.includes("Ronda MD · v0.7.2"));
  assert.ok(!plain.includes("/ic 1") && !plain.includes("_anterior"));
  (ctx.deps.config as { miniAppUrl?: string }).miniAppUrl = "https://prueba.test/ronda";
  await ctx.command("/ayuda");
  const mini = ctx.tg.sent.at(-1)!.text;
  assert.match(mini, /\/redactar [^\n]*\n\/ic 1 — preparar una interconsulta/);
  assert.ok(mini.includes("📱 Mini App") && mini.length < 4096);
});
