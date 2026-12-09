/** v0.5 · Ficha del paciente (docs/v0.5-expediente.md §2). Solo datos ficticios. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleUpdate } from "../src/bot";
import { aliasKey, checkAlias, findIdentifier, parseFieldInput, splitDiagnoses } from "../src/patients";
import type { Keyboard } from "../src/telegram";
import { CHAT, FakeAi, callback, makeDeps, textUpdate } from "./helpers";

type Ctx = ReturnType<typeof makeDeps> & { screens: { id: number; text: string; keyboard?: Keyboard }[] };
const T0 = new Date("2026-12-05T13:00:00Z");

/** Contexto que registra, en orden, cada pantalla mostrada (mensaje nuevo o edición). */
function make(): Ctx {
  const base = makeDeps(new FakeAi({}), T0);
  const screens: Ctx["screens"] = [];
  const tg = base.tg;
  const send = tg.sendMessage.bind(tg);
  const edit = tg.editMessage.bind(tg);
  tg.sendMessage = async (chatId, text, opts) => {
    const id = await send(chatId, text, opts);
    screens.push({ id, text, keyboard: opts?.keyboard });
    return id;
  };
  tg.editMessage = async (chatId, messageId, text, keyboard) => {
    await edit(chatId, messageId, text, keyboard);
    screens.push({ id: messageId, text, keyboard });
  };
  return { ...base, screens };
}

const lastScreen = (c: Ctx) => c.screens.at(-1)!;
const buttons = (c: Ctx) => lastScreen(c).keyboard!.flat();
const cbOf = (c: Ctx, label: string) => buttons(c).find((b) => b.text === label)!.callback_data;
const tap = (c: Ctx, data: string, messageId = lastScreen(c).id) => handleUpdate(callback(data, messageId), c.deps);

function reply(text: string, toMessageId: number) {
  const u = textUpdate(text);
  return {
    ...u,
    message: { ...u.message, reply_to_message: { message_id: toMessageId, date: 0, chat: u.message.chat } },
  };
}

/** Toca el botón del campo y responde al pedido. */
async function fill(c: Ctx, label: string, value: string) {
  const fichaId = lastScreen(c).id;
  await tap(c, cbOf(c, label), fichaId);
  const prompt = c.tg.sent.at(-1)!;
  assert.match(prompt.text, /^✏️ Respondé a ESTE mensaje/);
  await handleUpdate(reply(value, prompt.id), c.deps);
  return prompt;
}

test("P1 · /paciente 5 crea la ficha; la segunda vez abre la misma", async () => {
  const c = make();
  await handleUpdate(textUpdate("/paciente cama 5"), c.deps);
  const first = c.tg.sent.at(-1)!.text;
  assert.match(first, /^🆕 Ficha nueva/);
  assert.match(first, /🛏 Paciente 5\nServicio: — · Sala: — · Cama: 5\nSexo: — · Edad: —/);
  assert.match(first, /🔒 Sin nombre ni N° de historia/);
  await handleUpdate(textUpdate("/paciente 5"), c.deps);
  assert.doesNotMatch(c.tg.sent.at(-1)!.text, /Ficha nueva/);
  assert.equal((await c.deps.repo.listPatients(CHAT, "activo")).length, 1);
  assert.equal(await c.deps.repo.countInbox(CHAT), 0, "los comandos no se guardan como notas");
});

test("P2 · completar campos respondiendo: se actualiza la ficha y se limpia el chat", async () => {
  const c = make();
  await handleUpdate(textUpdate("/paciente 5"), c.deps);
  const fichaId = c.tg.sent.at(-1)!.id;
  await tap(c, cbOf(c, "F"), fichaId);
  const prompt = await fill(c, "Edad", "1 año");
  await fill(c, "Peso", "10 kg");
  await fill(c, "Servicio", "Pediatría");
  await fill(c, "Sala", "Nutrición");
  await fill(c, "🩺 Diagnósticos", "1. Falla ventilatoria aguda\n2- Neumonía bilateral");
  await fill(c, "🩺 Diagnósticos", "+ Anemia normocítica normocrómica");
  const screen = lastScreen(c);
  assert.equal(screen.id, fichaId, "la ficha se edita en su mismo mensaje");
  assert.match(screen.text, /^✓ Diagnósticos actualizado\n/);
  assert.match(screen.text, /Servicio: Pediatría · Sala: Nutrición · Cama: 5\nSexo: F · Edad: 1 año\nPeso: 10 kg · SC: —/);
  assert.match(screen.text, /Diagnósticos:\n1\. Falla ventilatoria aguda\n2\. Neumonía bilateral\n3\. Anemia normocítica normocrómica\n/);
  assert.ok(c.tg.deleted.includes(prompt.id), "se borra el pedido");
  assert.equal(await c.deps.repo.countInbox(CHAT), 0, "las respuestas no se guardan como notas");
  // «-» borra; tocar el sexo marcado lo quita.
  await fill(c, "Peso", "-");
  assert.match(lastScreen(c).text, /Peso: — /);
  await tap(c, cbOf(c, "• F"));
  assert.match(lastScreen(c).text, /Sexo: — /);
});

test("P3 · números de historia, identidad o teléfono se rechazan y se borran del chat", async () => {
  const c = make();
  await handleUpdate(textUpdate("/paciente 0801 1999 12345"), c.deps);
  assert.match(c.tg.sent.at(-1)!.text, /^🔒 No lo guardé: parece un número de historia/);
  assert.equal((await c.deps.repo.listPatients(CHAT, "activo")).length, 0);

  await handleUpdate(textUpdate("/paciente B"), c.deps);
  await fill(c, "Antecedentes", "Historia 0000 2025 00001");
  const answer = c.tg.sent.at(-1)!;
  assert.match(answer.text, /^🔒 No lo guardé: parece un número de historia clínica o de identidad/);
  const p = (await c.deps.repo.findActivePatient(CHAT, "b"))!;
  assert.equal(p.background, null);
  assert.ok(c.tg.deleted.length === 1, "se borra el mensaje con el identificador");
  // El pedido sigue abierto: se puede responder de nuevo.
  const prompt = c.tg.sent.at(-2)!;
  await handleUpdate(reply("Prematuro", prompt.id), c.deps);
  assert.equal((await c.deps.repo.findActivePatient(CHAT, "B"))!.background, "Prematuro");
});

test("P4 · egreso libera el alias; reactivar solo si nadie más lo usa", async () => {
  const c = make();
  await handleUpdate(textUpdate("/paciente 5"), c.deps);
  const first = (await c.deps.repo.findActivePatient(CHAT, "5"))!;
  await tap(c, cbOf(c, "🏁 Egreso"));
  assert.match(lastScreen(c).text, /^🏁 ¿Egresar al paciente 5\?/);
  await tap(c, cbOf(c, "🏁 Sí, egresar"));
  assert.match(lastScreen(c).text, /^🏁 Egresado\. La ficha queda guardada\.\n\n🛏 Paciente 5 · 🏁 egresado/);
  // Editar un egresado no se permite.
  await tap(c, `p:f:${first.id}:a`);
  assert.match(c.tg.answers.at(-1)!, /egresado/);

  await handleUpdate(textUpdate("/paciente 5"), c.deps);
  assert.match(c.tg.sent.at(-1)!.text, /^🆕 Ficha nueva/);
  await tap(c, `p:a:${first.id}:`);
  assert.match(c.tg.answers.at(-1)!, /Ya hay otro paciente activo como 5/);

  await handleUpdate(textUpdate("/pacientes"), c.deps);
  assert.match(c.tg.sent.at(-1)!.text, /^🛏 Pacientes activos · 1\n\n1\. 5 · sin diagnósticos$/);
  await tap(c, cbOf(c, "🗂 Egresados (1)"));
  assert.match(lastScreen(c).text, /^🗂 Egresados · 1/);
});

test("P5 · la ficha cuenta los pendientes abiertos del paciente («Cama 5» = «5»)", async () => {
  const c = make();
  const ins = (patient: string, status: string) =>
    c.raw
      .prepare(
        `INSERT INTO tasks (chat_id, patient, category, action, status, priority, created_at, updated_at)
         VALUES (?, ?, 'laboratorio', 'BH', ?, 'P3', ?, ?)`,
      )
      .run(CHAT, patient, status, T0.toISOString(), T0.toISOString());
  ins("Cama 5", "pendiente");
  ins("5", "en_espera");
  ins("5", "hecha");
  ins("15", "pendiente");
  await handleUpdate(textUpdate("/paciente 5"), c.deps);
  assert.match(c.tg.sent.at(-1)!.text, /📋 2 pendiente\(s\) abierto\(s\) de este paciente/);
});

test("P6 · lista ordenada en orden natural y botones dentro de 64 bytes", async () => {
  const c = make();
  for (const a of ["10", "2", "C12", "A"]) await handleUpdate(textUpdate(`/paciente ${a}`), c.deps);
  await handleUpdate(textUpdate("/pacientes"), c.deps);
  const { text } = c.tg.sent.at(-1)!;
  assert.deepEqual([...text.matchAll(/^\d+\. (\S+)/gm)].map((m) => m[1]), ["2", "10", "A", "C12"]);
  await tap(c, cbOf(c, "1. 2"));
  for (const b of buttons(c)) assert.ok(new TextEncoder().encode(b.callback_data).length <= 64);
});

test("P7 · validación pura", () => {
  assert.equal(findIdentifier("0801199912345"), "parece un número de historia clínica o de identidad");
  assert.equal(findIdentifier("0701 2024 00220"), "parece un número de historia clínica o de identidad");
  assert.equal(findIdentifier("tel 9988-7766"), "parece un número de teléfono");
  assert.equal(findIdentifier("Glasgow 15/15, Sat 94%, 10 kg, 29/01/2026"), null);
  assert.deepEqual(splitDiagnoses("1- Falla ventilatoria\n2. Neumonía; 3) DBP\n• Laringomalacia"), [
    "Falla ventilatoria",
    "Neumonía",
    "DBP",
    "Laringomalacia",
  ]);
  assert.deepEqual(parseFieldInput("age", "12/03/2025", null), {
    ok: false,
    error: "🔒 Escribí la edad (p. ej. «4 meses»), no la fecha de nacimiento.",
  });
  assert.deepEqual(parseFieldInput("diagnoses", "+ DBP", "Neumonía"), { ok: true, value: "Neumonía\nDBP" });
  assert.equal(checkAlias("María López Hernández Castillo").ok, false);
  assert.equal(aliasKey("Cama 5"), aliasKey("5"));
  assert.equal(aliasKey("cama5"), "5");
  assert.notEqual(aliasKey("15"), aliasKey("5"));
});
