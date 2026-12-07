/**
 * UX 2.0 · Pruebas de interfaz (docs/ux-2.0.md §6). v0.4.2: tablero y ficha.
 * Se manejan como el usuario: comandos y toques de botones, mirando lo que muestra Telegram.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGE_SIZE, shortName, sortByAttention } from "../src/board";
import { handleUpdate } from "../src/bot";
import type { Task } from "../src/db";
import type { Keyboard } from "../src/telegram";
import { CHAT, FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const T0 = new Date("2026-12-05T13:00:00Z"); // 07:00 en Tegucigalpa
type Ctx = ReturnType<typeof makeDeps>;
const BOARD_MSG = 500; // id del mensaje "vivo" en los toques

interface Seed {
  action: string;
  patient?: string | null;
  priority?: string;
  status?: string;
  due_at?: string | null;
  due_time?: string | null;
}
/** Crea tareas directamente en la base, en orden de creación. */
function seed(c: Ctx, tasks: Seed[]): number[] {
  return tasks.map((t, i) => {
    const created = new Date(T0.getTime() + i * 1000).toISOString();
    const r = c.raw
      .prepare(
        `INSERT INTO tasks (chat_id, patient, category, action, status, priority, due_time, due_kind, due_at, created_at, updated_at, completed_at)
         VALUES (?, ?, 'laboratorio', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        CHAT,
        t.patient === undefined ? "Cama 1" : t.patient,
        t.action,
        t.status ?? "pendiente",
        t.priority ?? "P3",
        t.due_time ?? null,
        t.due_time ? "antes_de" : null,
        t.due_at ?? null,
        created,
        created,
        t.status === "hecha" ? created : null,
      );
    return Number(r.lastInsertRowid);
  });
}
const many = (n: number): Seed[] => Array.from({ length: n }, (_, i) => ({ action: `tarea número ${i + 1}` }));

const lastScreen = (c: Ctx) => {
  const e = c.tg.edits.at(-1);
  const s = c.tg.sent.at(-1);
  return e ?? { text: s!.text, keyboard: s!.opts?.keyboard };
};
const taskButtons = (kb: Keyboard | undefined) => (kb ?? []).flat().filter((b) => b.callback_data.startsWith("t:v:"));
const tap = (c: Ctx, data: string) => handleUpdate(callback(data, BOARD_MSG), c.deps);
const allCallbacks = (kb: Keyboard | undefined) => (kb ?? []).flat().map((b) => b.callback_data);

test("U1 · 14 tareas: 6 por página, 3 páginas, numeración continua y ◀ ▶", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  seed(c, many(14));
  await handleUpdate(textUpdate("/pendientes"), c.deps);
  const p1 = c.tg.sent.at(-1)!;
  assert.match(p1.text, /^📋 Todas las tareas · 14 \(página 1 de 3\)/);
  assert.deepEqual(taskButtons(p1.opts!.keyboard).map((b) => b.text.split(" · ")[0]), ["1", "2", "3", "4", "5", "6"]);
  const nav = p1.opts!.keyboard!.find((row) => row.some((b) => b.text === "1 / 3"))!;
  assert.deepEqual(nav.map((b) => b.text), ["1 / 3", "▶"], "sin ◀ en la primera página");

  await tap(c, nav[1]!.callback_data);
  let screen = lastScreen(c);
  assert.equal(c.tg.sent.length, 1, "la página 2 edita el mismo mensaje");
  assert.match(screen.text, /\(página 2 de 3\)/);
  assert.deepEqual(taskButtons(screen.keyboard).map((b) => b.text.split(" · ")[0]), ["7", "8", "9", "10", "11", "12"]);
  await tap(c, "v:t:3");
  screen = lastScreen(c);
  assert.deepEqual(taskButtons(screen.keyboard).map((b) => b.text.split(" · ")[0]), ["13", "14"]);
  assert.deepEqual(screen.keyboard!.find((r) => r.some((b) => b.text === "3 / 3"))!.map((b) => b.text), ["◀", "3 / 3"]);
  await tap(c, "v:t:9"); // página que no existe → la última
  assert.match(lastScreen(c).text, /\(página 3 de 3\)/);
});

test("U2 · botones en 2 columnas con número y nombre corto; descripción completa en el cuerpo", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  seed(c, [
    { action: "reclamar resultado de hemocultivos del día", patient: "Cama 12" },
    { action: "ECG", patient: "Cama 2" },
    { action: "interconsulta a Cardiología por soplo nuevo", patient: null },
  ]);
  await handleUpdate(textUpdate("/pendientes"), c.deps);
  const { text, opts } = c.tg.sent.at(-1)!;
  const rows = opts!.keyboard!.filter((r) => r.some((b) => b.callback_data.startsWith("t:v:")));
  assert.deepEqual(rows.map((r) => r.length), [2, 1]);
  for (const b of rows.flat()) {
    const name = b.text.split(" · ")[1]!;
    assert.ok([...name].length <= 16, `nombre corto: ${b.text}`);
  }
  assert.equal(rows[0]![0]!.text, "1 · reclamar result…");
  assert.match(text, /1\. Cama 12 · reclamar resultado de hemocultivos del día/);
  assert.match(text, /3\. interconsulta a Cardiología por soplo nuevo/);
  assert.equal(shortName("ECG"), "ECG");
});

test("U3 · tablero y ficha sin códigos P; las prioridades altas en palabras", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  const [p0, , , p3] = seed(c, [
    { action: "avisar al residente", priority: "P0" },
    { action: "TAC", priority: "P1" },
    { action: "BH", priority: "P2", due_time: "11:00", due_at: "2026-12-05T17:00:00.000Z" },
    { action: "evolución", priority: "P3" },
    { action: "leer artículo", priority: "P4" },
  ]);
  await handleUpdate(textUpdate("/pendientes"), c.deps);
  const board = c.tg.sent.at(-1)!.text;
  assert.doesNotMatch(board, /\bP[0-4]\b/);
  assert.match(board, /avisar al residente\n   🚨 Comunicar ya al equipo/);
  assert.match(board, /TAC\n   ❗ Urgente/);
  for (const id of [p0!, p3!]) {
    await tap(c, `t:v:${id}::t1`);
    assert.doesNotMatch(lastScreen(c).text, /\bP[0-4]\b/);
  }
  assert.match(c.tg.edits.at(-2)!.text, /🚨 Comunicar ya al equipo/);
});

test("U4 · orden por atención: vencidas primero, luego urgentes, plazo próximo, resto y en espera", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  seed(c, [
    { action: "en espera", status: "en_espera" },
    { action: "sin plazo" },
    { action: "plazo 10:00", due_time: "10:00", due_at: "2026-12-05T16:00:00.000Z" },
    { action: "plazo 07:30", due_time: "07:30", due_at: "2026-12-05T13:30:00.000Z" },
    { action: "urgente", priority: "P1" },
    { action: "baja", priority: "P4" },
    { action: "vencida 06:00", due_time: "06:00", due_at: "2026-12-05T12:00:00.000Z" },
  ]);
  await handleUpdate(textUpdate("/pendientes"), c.deps);
  const { text } = c.tg.sent.at(-1)!;
  const onPage = (t: string) => [...t.matchAll(/^\d+\. Cama 1 · (.+)$/gm)].map((m) => m[1]);
  await tap(c, "v:t:2");
  assert.deepEqual([...onPage(text), ...onPage(lastScreen(c).text)], [
    "vencida 06:00", "urgente", "plazo 07:30", "plazo 10:00", "sin plazo", "baja", "en espera",
  ]);
  const tasks = (await c.deps.repo.listTasks(CHAT, ["pendiente", "en_espera"])) as Task[];
  assert.deepEqual(sortByAttention(tasks, T0).map((t) => t.action), [...onPage(text), ...onPage(lastScreen(c).text)]);
  assert.match(text, /vencida 06:00\n   🔴 Vencida · era antes de las 06:00/);
  assert.match(text, /🔴 1 vencida · ⏸ 1 en espera/);
  await tap(c, "v:t:1");
  assert.match(lastScreen(c).text, /plazo 07:30\n   ⏰ antes de las 07:30 \(en 30 min\)/);
});

test("U5 · «Todas» incluye todas las pendientes y en espera; el total coincide con la base", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  seed(c, [...many(9), { action: "esperando", status: "en_espera" }, { action: "lista", status: "hecha" }]);
  await handleUpdate(textUpdate("/pendientes"), c.deps);
  const n = (c.raw.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status IN ('pendiente','en_espera')").get() as { n: number }).n;
  assert.match(c.tg.sent.at(-1)!.text, new RegExp(`^📋 Todas las tareas · ${n} `));
  const seen: string[] = [];
  for (const p of [1, 2]) {
    await tap(c, `v:t:${p}`);
    seen.push(...taskButtons(lastScreen(c).keyboard).map((b) => b.callback_data));
  }
  assert.equal(new Set(seen).size, n, "cada tarea aparece una vez entre las páginas");
  assert.ok(lastScreen(c).keyboard!.flat().some((b) => b.text === "✅ Completadas (1)"));
});

test("U7 · todos los callback_data miden ≤ 64 bytes, aun con ids de 7 dígitos", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  c.raw.exec("INSERT INTO sqlite_sequence (name, seq) VALUES ('tasks', 9999990)");
  const [id] = seed(c, [{ action: "x".repeat(200), status: "en_espera" }, ...many(8)]);
  assert.ok(id! > 9_999_990);
  await handleUpdate(textUpdate("/pendientes"), c.deps);
  const screens: Keyboard[] = [c.tg.sent.at(-1)!.opts!.keyboard!];
  for (const data of [`t:v:${id}::t2`, `t:o:${id}::t2`, `t:e:${id}::t2`]) {
    await tap(c, data);
    screens.push(lastScreen(c).keyboard!);
  }
  await tap(c, `t:w:${id! + 1}::t2`);
  screens.push(lastScreen(c).keyboard!);
  for (const kb of screens) for (const d of allCallbacks(kb)) assert.ok(Buffer.byteLength(d) <= 64, d);
});

test("U8 · dos toques: número → ✓ Hecha deja el tablero actualizado en el mismo mensaje", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  const [a] = seed(c, [{ action: "reclamar hemograma" }, { action: "ECG", patient: "Cama 2" }]);
  await handleUpdate(textUpdate("/pendientes"), c.deps);
  const board = c.tg.sent.at(-1)!;
  const sentBefore = c.tg.sent.length;
  await tap(c, taskButtons(board.opts!.keyboard)[0]!.callback_data); // toque 1
  const ficha = lastScreen(c);
  assert.match(ficha.text, /^🛏 Cama 1\nreclamar hemograma\n\nEstado: Pendiente/);
  const hecha = ficha.keyboard!.flat().find((b) => b.text === "✓ Hecha")!;
  await tap(c, hecha.callback_data); // toque 2
  assert.equal((await c.deps.repo.getTask(a!))!.status, "hecha");
  assert.equal(c.tg.sent.length, sentBefore, "no se envían mensajes nuevos");
  assert.ok(c.tg.edits.every((e) => e.messageId === BOARD_MSG));
  const after = lastScreen(c);
  assert.match(after.text, /^✓ Hecha: Cama 1 · reclamar hemograma\n\n📋 Todas las tareas · 1\n/);
  assert.deepEqual(taskButtons(after.keyboard).map((b) => b.text), ["1 · ECG"]);
  assert.equal(c.tg.answers.at(-1), "✓ Hecha");
});

test("U9 · ⏸ En espera vuelve al tablero y ofrece el seguimiento; 🔔 1 h confirma fecha y hora", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  const [a] = seed(c, [{ action: "verificar ultrasonido", patient: "Cama 7" }]);
  await tap(c, `t:w:${a}::t1`);
  const board = lastScreen(c);
  assert.match(board.text, /^⏸ En espera: Cama 7 · verificar ultrasonido\n¿Te recuerdo revisarla\?/);
  assert.deepEqual(board.keyboard!.slice(0, 2).map((r) => r.map((b) => b.text)), [
    ["🔔 1 h", "🔔 2 h"],
    ["🔔 4 h", "🔔 Próximas 7:00"],
  ]);
  await tap(c, board.keyboard![0]![0]!.callback_data);
  assert.equal(c.tg.answers.at(-1), "🔔 Te aviso el 05/12 08:00 (hoy)");
  assert.match(lastScreen(c).text, /^🔔 Te aviso el 05\/12 08:00 \(hoy\): Cama 7 · verificar ultrasonido/);
  assert.match(lastScreen(c).text, /verificar ultrasonido\n   ⏸ En espera · 🔔 05\/12 08:00 \(hoy\)/);
  // Ficha en espera: seguimiento visible y opciones detrás de "🔔 Seguimiento…".
  await tap(c, `t:v:${a}::t1`);
  assert.match(lastScreen(c).text, /Estado: En espera desde 07:00\n🔔 Seguimiento: 05\/12 08:00 \(hoy\)/);
  await tap(c, `t:o:${a}::t1`);
  assert.deepEqual(lastScreen(c).keyboard!.flat().map((b) => b.text), [
    "🔔 1 h", "🔔 2 h", "🔔 4 h", "🔔 Próximas 7:00", "🔕 Quitar seguimiento", "⬅ Volver a la tarea",
  ]);
});

test("U11 · ⬅ Volver regresa a la misma vista y página; si ya no existe, a la última", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  const ids = seed(c, many(7));
  await tap(c, `t:v:${ids[6]}::t2`);
  const back = lastScreen(c).keyboard!.flat().find((b) => b.text === "⬅ Volver")!;
  assert.equal(back.callback_data, "v:t:2");
  await tap(c, back.callback_data);
  assert.match(lastScreen(c).text, /\(página 2 de 2\)/);
  // Completar la única tarea de la página 2: el tablero vuelve a la página 1 (ya no hay 2).
  await tap(c, `t:h:${ids[6]}::t2`);
  assert.match(lastScreen(c).text, /^✓ Hecha: Cama 1 · tarea número 7\n\n📋 Todas las tareas · 6\n/);
  assert.equal(taskButtons(lastScreen(c).keyboard).length, PAGE_SIZE);
});

test("U14 · si el mensaje ya no se puede editar, la vista llega en un mensaje nuevo", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  const [a] = seed(c, [{ action: "BH" }]);
  c.tg.failEdits = true;
  await tap(c, `t:v:${a}::t1`);
  assert.match(c.tg.sent.at(-1)!.text, /^🛏 Cama 1\nBH/);
  await tap(c, `t:h:${a}::t1`);
  assert.match(c.tg.sent.at(-1)!.text, /^✓ Hecha: Cama 1 · BH/);
});

test("U14b · botones de versiones anteriores siguen funcionando", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  const [a, b] = seed(c, [{ action: "BH" }, { action: "ECG" }]);
  await tap(c, `t:v:${a}`); // lista vieja: la ficha llega como mensaje nuevo
  assert.match(c.tg.sent.at(-1)!.text, /^🛏 Cama 1\nBH/);
  await tap(c, `t:h:${b}`); // ficha vieja: vuelve a "Todas"
  assert.equal((await c.deps.repo.getTask(b!))!.status, "hecha");
  assert.match(lastScreen(c).text, /^✓ Hecha: Cama 1 · ECG\n\n📋 Todas las tareas · 1/);
  await tap(c, "l:p");
  assert.match(c.tg.sent.at(-1)!.text, /^📋 Todas las tareas · 1/);
  await tap(c, "l:d");
  assert.match(c.tg.sent.at(-1)!.text, /^✅ Completadas · últimas 1\n\n1\. Cama 1 · ECG\n   ✅ 07:00/);
});

test("U19 · /espera y /pendientes abren el tablero; una nota se sigue guardando con 👍", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  seed(c, [{ action: "BH" }, { action: "US", status: "en_espera" }]);
  await handleUpdate(textUpdate("/espera"), c.deps);
  assert.match(c.tg.sent.at(-1)!.text, /^⏸ En espera · 1\n\n1\. Cama 1 · US\n   ⏸ En espera · sin seguimiento/);
  assert.ok(c.tg.sent.at(-1)!.opts!.keyboard!.flat().some((b) => b.text === "📋 Ver todas (2)"));
  await handleUpdate(textUpdate("Cama 3 BH control"), c.deps);
  assert.equal(await c.deps.repo.countInbox(CHAT), 1);
});

test("U20 · editar desde la ficha conserva la vuelta al tablero de origen", async () => {
  const c = makeDeps(new FakeAi({}), T0);
  const [a] = seed(c, [{ action: "BH" }]);
  await tap(c, `t:e:${a}::w1`);
  const edit = lastScreen(c).keyboard!;
  assert.ok(allCallbacks(edit).every((d) => d.endsWith(":w1")));
  await tap(c, `t:p:${a}:P1:w1`);
  assert.equal((await c.deps.repo.getTask(a!))!.priority, "P1");
  await tap(c, `t:b:${a}::w1`);
  assert.match(lastScreen(c).text, /❗ Urgente/);
  assert.ok(allCallbacks(lastScreen(c).keyboard).includes("v:w:1"));
});
