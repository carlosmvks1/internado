// Prueba fuera de línea del prototipo: una API de Telegram falsa, sin red. Uso: node prueba.mjs
// 1) Recorre todos los botones alcanzables desde /ronda y /pacientes (BFS) en los cuatro escenarios.
// 2) Verifica cada payload: solo <b>, nada sin escapar, ≤ 4096 caracteres, callback_data ≤ 64 bytes.
// 3) Prueba los flujos que cambian estado: ✓ Hecha y deshacer, en espera, captura válida, captura
//    rechazada después de un egreso, nota suelta, usuario no autorizado.
import assert from "node:assert/strict";
import { createBot } from "./bot.mjs";

const USER = 42;
function harness() {
  const sent = [];
  let msgId = 100;
  const msgs = new Map(); // message_id → último payload
  const call = async (method, body) => {
    sent.push({ method, body });
    if (body.text !== undefined) check(body);
    if (method === "sendMessage") {
      const id = ++msgId;
      msgs.set(id, body);
      return { message_id: id, chat: { id: body.chat_id } };
    }
    if (method === "editMessageText") {
      msgs.set(body.message_id, body);
      return true;
    }
    return true;
  };
  const bot = createBot({ call, userId: USER, log: (e) => { throw new Error(e); } });
  let uid = 0;
  const text = (t, reply) => bot.handle({ update_id: ++uid, message: { message_id: ++msgId, chat: { id: 1 }, from: { id: USER }, text: t, ...(reply ? { reply_to_message: { message_id: reply } } : {}) } });
  const press = (message_id, data) => bot.handle({ update_id: ++uid, callback_query: { id: String(uid), from: { id: USER }, data, message: { message_id, chat: { id: 1 } } } });
  const last = () => [...msgs.entries()].at(-1);
  return { sent, msgs, bot, text, press, last };
}

function check(body) {
  const tags = [...body.text.matchAll(/<\/?([a-z-]+)[^>]*>/g)].map((x) => x[1]);
  assert.deepEqual(tags.filter((t) => t !== "b"), [], `etiquetas: ${body.text.slice(0, 80)}`);
  assert.ok(!/[<>]/.test(body.text.replace(/<\/?b>/g, "")), "hay < o > sin escapar");
  assert.ok(!/undefined|NaN|\[object/.test(body.text), `valor roto: ${body.text.slice(0, 120)}`);
  const plain = body.text.replace(/<\/?b>/g, "").replace(/&lt;|&gt;|&amp;/g, "x");
  assert.ok([...plain].length <= 4096, "más de 4096");
  for (const row of body.reply_markup?.inline_keyboard ?? [])
    for (const k of row) {
      assert.ok(Buffer.byteLength(k.callback_data) <= 64, `callback_data > 64: ${k.callback_data}`);
      assert.ok(!/^\s*\d+\s*$/.test(k.text), `botón solo numérico: ${k.text}`);
      assert.ok(!/undefined|NaN/.test(k.text + k.callback_data), `botón roto: ${k.text}`);
    }
}

const MUTA = /^[dwuz]:|^p:\d+:[na]$/;
let total = 0;
for (const n of ["10", "42", "60", "X"]) {
  const h = harness();
  await h.text(`/escenario ${n}`);
  for (const start of ["/ronda", "/pacientes"]) {
    await h.text(start);
    const [id] = h.last();
    const seen = new Set();
    const queue = h.msgs.get(id).reply_markup.inline_keyboard.flat().map((k) => k.callback_data);
    while (queue.length) {
      const data = queue.shift();
      if (seen.has(data) || MUTA.test(data)) continue;
      seen.add(data);
      await h.press(id, data);
      for (const k of (h.msgs.get(id).reply_markup?.inline_keyboard ?? []).flat()) queue.push(k.callback_data);
    }
    total += seen.size;
    console.log(`escenario ${n} ${start}: ${seen.size} vistas recorridas sin error`);
  }
}

// Flujos con cambios de estado (escenario X).
{
  const h = harness();
  await h.text("/escenario X");
  const [id] = h.last();
  const abiertas = () => Number(/(\d+) abiertas/.exec(h.msgs.get(id).text)[1]);
  assert.equal(abiertas(), 60);
  const insulina = h.msgs.get(id).reply_markup.inline_keyboard.flat().find((k) => k.text.includes("c1 JRM"));
  await h.press(id, insulina.callback_data); // tarjeta
  assert.match(h.msgs.get(id).text, /Ajustar esquema de insulina/);
  const hecha = h.msgs.get(id).reply_markup.inline_keyboard.flat().find((k) => k.text === "✓ Hecha");
  await h.press(id, hecha.callback_data);
  assert.equal(abiertas(), 59);
  assert.match(h.msgs.get(id).text, /✅ <b>Hecha 11:45<\/b>: Cama 1 · JRM · Ajustar esquema de insulina/);
  const deshacer = h.msgs.get(id).reply_markup.inline_keyboard[0][0];
  assert.match(deshacer.text, /^↩ Deshacer/);
  await h.press(id, deshacer.callback_data);
  assert.equal(abiertas(), 60);
  assert.doesNotMatch(h.msgs.get(id).text, /✅/);

  // Desde Pendientes de la ficha, el regreso es a Pendientes.
  await h.press(id, "p:1:t");
  const t1 = h.msgs.get(id).reply_markup.inline_keyboard[0][0];
  await h.press(id, t1.callback_data);
  await h.press(id, h.msgs.get(id).reply_markup.inline_keyboard[0][0].callback_data); // ✓ Hecha
  assert.match(h.msgs.get(id).text, /^<b>📋 Pendientes · Cama 1 · JRM<\/b>/);
  assert.match(h.msgs.get(id).text, /✅ <b>Hecha/);

  // En espera ida y vuelta.
  await h.press(id, "p:2:t");
  const t2 = h.msgs.get(id).reply_markup.inline_keyboard[0][0];
  await h.press(id, t2.callback_data);
  await h.press(id, h.msgs.get(id).reply_markup.inline_keyboard[0][1].callback_data);
  assert.match(h.msgs.get(id).text, /en espera desde 14\/12 11:45/);
  await h.press(id, h.msgs.get(id).reply_markup.inline_keyboard[0][1].callback_data);
  assert.match(h.msgs.get(id).text, /📌 pendiente/);

  // 📝 Anotar desde la ficha: el pedido lleva el ingreso; se guarda en ese ingreso.
  await h.press(id, "p:3");
  await h.press(id, "p:3:n");
  const [pid, ped] = h.last();
  assert.equal(ped.reply_markup.force_reply, true);
  assert.match(ped.text, /Cama 3 · ARP<\/b> · ingreso del 12\/12/);
  await h.text("Refiere melena nueva a las 11:30; avisar al residente", pid);
  assert.match(h.last()[1].text, /✅ Nota guardada para <b>Cama 3 · ARP<\/b> · ingreso del 12\/12/);
  await h.press(id, "p:3");
  assert.match(h.msgs.get(id).text, /11:45 \(nota\) Refiere melena nueva a las 11:30; avisar al residente/);
  // Deshacer la captura.
  const [cid, cap] = h.last();
  await h.press(cid, cap.reply_markup.inline_keyboard[0][0].callback_data);
  await h.press(id, "p:3");
  assert.doesNotMatch(h.msgs.get(id).text, /melena nueva/);

  // ➕ Pendiente desde Pendientes: queda sin hora en ese ingreso.
  await h.press(id, "p:4:a");
  const [pid4] = h.last();
  await h.text("Pedir interconsulta a nutrición", pid4);
  await h.press(id, "p:4:t");
  assert.match(h.msgs.get(id).text, /Pedir interconsulta a nutrición/);

  // Captura iniciada desde la ficha, egreso antes de responder: no se guarda ni se reasigna.
  await h.press(id, "p:5:n");
  const [pid5] = h.last();
  await h.text("/egreso 5");
  await h.text("Control de hemoglobina mañana", pid5);
  assert.match(h.last()[1].text, /No guardé la nota/);
  assert.match(h.last()[1].text, /«Control de hemoglobina mañana»/);
  await h.press(id, "p:5");
  assert.match(h.msgs.get(id).text, /ya no está activo/);
  await h.press(id, "c");
  assert.match(h.msgs.get(id).text, /🏁 RAM · egresado \(era cama 5\)<\/b> · 4 pend\. · ⏸ 1/);

  // Texto suelto = nota sin procesar.
  await h.text("c7 pedir gasometría si empeora la disnea");
  assert.match(h.last()[1].text, /Nota sin procesar guardada/);
  await h.press(id, "r");
  assert.match(h.msgs.get(id).text, /2 notas sin procesar/);
}

// Usuario no autorizado: ninguna llamada.
{
  const h = harness();
  await h.bot.handle({ update_id: 1, message: { message_id: 1, chat: { id: 9 }, from: { id: 7 }, text: "/ronda" } });
  assert.equal(h.sent.length, 0);
}
console.log(`OK · ${total} vistas recorridas por botones + flujos de estado`);
