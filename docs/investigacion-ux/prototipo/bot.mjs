// Prototipo navegable de D3 para probar en Telegram (iPhone). Bot de PRUEBA, independiente de Ronda MD.
//
// - Datos exclusivamente ficticios (chat-d3/datos.mjs), en memoria. Sin D1, sin Workers AI, sin Mini App.
// - Navegación por edición de mensajes (editMessageText) con las mismas vistas que generan los payloads
//   de chat-d3/ (vistas.mjs). El reloj está fijo: lun 14/12 11:45.
// - Corre en tu computadora con long polling (getUpdates): no necesita servidor, dominio ni webhook.
//
// Uso:
//   PROTO_BOT_TOKEN=<token del bot de prueba> PROTO_USER_ID=<tu id numérico> node bot.mjs
//
// Salvaguardas:
// - Nunca llama setWebhook ni deleteWebhook. Si el token tiene un webhook activo (p. ej., es el token del
//   bot de producción por error), getUpdates responde 409 y el script se detiene sin tocar nada.
// - Solo responde a PROTO_USER_ID; a cualquier otro usuario no le contesta.
import { fileURLToPath } from "node:url";
import { escenario } from "../chat-d3/datos.mjs";
import * as V from "../chat-d3/vistas.mjs";

const AYUDA = [
  "<b>Prototipo D3 · datos ficticios</b>",
  "Reloj fijo: lun 14/12 11:45. Nada se guarda fuera de esta sesión.",
  "",
  "/ronda · D3-A, jornada primero",
  "/pacientes · D3-B, censo primero (futura /pacientes)",
  "/escenario 10 | 42 | 60 | X · cambia el volumen (X: 12 pacientes, todo vinculado)",
  "/aviso · simula un recordatorio que interrumpe",
  "/egreso 1 · simula el egreso del paciente de la cama 1 (para probar la verificación al anotar)",
  "/reiniciar · vuelve a los datos iniciales",
  "",
  "Texto suelto (sin responder a un pedido) = nota sin procesar.",
].join("\n");

/** Estado por chat: escenario mutable + capturas pendientes. */
function nuevoEstado(n = 42) {
  const sc = escenario(n);
  sc.inbox = sc.inboxNotes.length;
  return { n, sc, pedidos: new Map(), ultimaCaptura: null, seq: 5000 };
}

export function createBot({ call, userId, log = () => {} }) {
  const chats = new Map();
  const st = (chatId) => chats.get(chatId) ?? (chats.set(chatId, nuevoEstado()), chats.get(chatId));
  const model = (s) => V.buildModel(s.sc);

  const payload = (view) => {
    const text = V.stripMarks(view.text);
    const plain = text.replace(/<\/?b>/g, "").replace(/&lt;|&gt;|&amp;/g, "x");
    if ([...plain].length > 4096) return { text: "⚠️ Esta vista no cabe en un mensaje (prototipo).", reply_markup: { inline_keyboard: [[{ text: "🗂 Ronda", callback_data: "r" }]] } };
    return { text, reply_markup: { inline_keyboard: view.keyboard ?? [] } };
  };
  const send = (chat_id, view) => call("sendMessage", { chat_id, parse_mode: "HTML", ...payload(view) });
  const edit = async (msg, view) => {
    try {
      await call("editMessageText", { chat_id: msg.chat.id, message_id: msg.message_id, parse_mode: "HTML", ...payload(view) });
    } catch (e) {
      if (!/message is not modified/.test(String(e.message))) throw e;
    }
  };

  async function onMessage(msg) {
    const chatId = msg.chat.id, s = st(chatId);
    const text = (msg.text ?? "").trim();
    const [cmd, arg] = text.split(/\s+/);
    // Respuesta a un pedido de captura (force_reply).
    const pedido = msg.reply_to_message && s.pedidos.get(msg.reply_to_message.message_id);
    if (pedido) {
      s.pedidos.delete(msg.reply_to_message.message_id);
      return guardarCaptura(chatId, s, pedido, text);
    }
    switch (cmd) {
      case "/start":
      case "/ayuda":
        return call("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: AYUDA });
      case "/ronda":
        return send(chatId, V.d3a(model(s)));
      case "/pacientes":
      case "/censo":
        return send(chatId, V.d3b(model(s)));
      case "/escenario": {
        const n = arg?.toUpperCase() === "X" ? "X" : Number(arg);
        if (![10, 42, 60, "X"].includes(n)) return call("sendMessage", { chat_id: chatId, text: "Usá /escenario 10, 42, 60 o X." });
        chats.set(chatId, nuevoEstado(n));
        return send(chatId, V.d3a(model(st(chatId))));
      }
      case "/reiniciar":
        chats.set(chatId, nuevoEstado(s.n));
        return send(chatId, V.d3a(model(st(chatId))));
      case "/aviso": {
        const m = model(s);
        const t = m.proximas[0] ?? m.hoy[0];
        if (!t) return call("sendMessage", { chat_id: chatId, text: "No hay nada con hora hoy para avisar." });
        return send(chatId, V.recordatorio(t, "11:58"));
      }
      case "/egreso": {
        const e = s.sc.episodes.find((x) => x.bed === arg && !x.discharged);
        if (!e) return call("sendMessage", { chat_id: chatId, text: "Usá /egreso <cama> con una cama ocupada." });
        e.discharged = true;
        return call("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: `🏁 (simulado) Egreso de ${V.esc(e.alias)}, cama ${e.bed}, ingreso del ${e.admitted}. Sus pendientes siguen abiertos en «De egresados» (D3-B); no pasan a la cama.` });
      }
      default:
        if (cmd?.startsWith("/")) return call("sendMessage", { chat_id: chatId, parse_mode: "HTML", text: AYUDA });
        if (!text) return;
        s.sc.inboxNotes.push(text);
        s.sc.inbox = s.sc.inboxNotes.length;
        return call("sendMessage", {
          chat_id: chatId, parse_mode: "HTML",
          text: `📥 Nota sin procesar guardada (prototipo, sin IA):\n«${V.esc(text)}»\nNo se asigna a ningún paciente.`,
          reply_markup: { inline_keyboard: [[{ text: `📥 Notas ${s.sc.inbox}`, callback_data: "k" }, { text: "🗂 Ronda", callback_data: "r" }]] },
        });
    }
  }

  /** Guarda la captura solo si el ingreso pedido sigue activo y es el mismo (id + fecha de ingreso). */
  async function guardarCaptura(chatId, s, pedido, text) {
    const m = model(s);
    const e = s.sc.episodes.find((x) => x.id === pedido.epId);
    const valido = e && !e.discharged && e.admitted === pedido.admitted;
    if (!text) return call("sendMessage", { chat_id: chatId, text: "No llegó texto; no guardé nada." });
    if (!valido) return send(chatId, V.capturaRechazada(m, pedido.epId, text));
    if (pedido.kind === "a") {
      const t = { id: ++s.seq, ep: e.id, written: null, action: text, status: "pendiente", due: null, created: "14/12" };
      s.sc.tasks.push(t);
      s.ultimaCaptura = { kind: "a", epId: e.id, id: t.id };
    } else {
      const entry = { d: 14, t: "11:45", kind: "clinico", text, src: "nota" };
      s.sc.clin[e.id].entries.unshift(entry);
      s.ultimaCaptura = { kind: "n", epId: e.id, entry };
    }
    return send(chatId, V.capturaHecha(model(s), e.id, text, pedido.kind));
  }

  async function onCallback(q) {
    const msg = q.message, s = st(msg.chat.id);
    const [k, a, b2, c] = (q.data ?? "").split(":");
    const answer = (extra = {}) => call("answerCallbackQuery", { callback_query_id: q.id, ...extra });
    const m = () => model(s);
    const task = (id) => s.sc.tasks.find((t) => t.id === Number(id));
    switch (k) {
      case "x":
        return answer();
      case "m":
        return answer({ text: "En el bot real abre la Mini App. El prototipo no la incluye.", show_alert: true });
      case "r":
        await answer();
        return edit(msg, V.d3a(m()));
      case "c":
        await answer();
        return edit(msg, V.d3b(m()));
      case "k":
        await answer();
        return edit(msg, V.nota(m()));
      case "g":
        await answer();
        return edit(msg, V.grupo(m(), a, Number(b2)));
      case "p": {
        const ep = Number(a);
        if (b2 === "n" || b2 === "a") {
          const ped = V.capturaPedido(m(), ep, b2);
          if (!ped) return answer({ text: "Ese ingreso ya no está activo.", show_alert: true });
          await answer();
          const e = s.sc.episodes.find((x) => x.id === ep);
          const sent = await call("sendMessage", {
            chat_id: msg.chat.id, parse_mode: "HTML", text: ped.text,
            reply_markup: { force_reply: true, input_field_placeholder: ped.placeholder },
          });
          s.pedidos.set(sent.message_id, { epId: ep, admitted: e.admitted, kind: b2 });
          return;
        }
        await answer();
        const view = !b2 ? V.ficha(m(), ep)
          : b2 === "r" ? V.resultados(m(), ep)
          : b2 === "i" ? V.indicaciones(m(), ep)
          : b2 === "e" ? V.evolucion(m(), ep, Number(c))
          : V.pendientes(m(), ep);
        return edit(msg, view);
      }
      case "t":
        await answer();
        return edit(msg, V.tarea(m(), Number(a), b2));
      case "d": {
        const t = task(a);
        if (!t || t.status === "hecha") return answer({ text: "Esa tarea ya no está abierta." });
        const before = m().tasks.find((x) => x.id === t.id);
        t.prev = t.status;
        t.status = "hecha";
        await answer({ text: "✓ Hecha" });
        return edit(msg, V.viewOf(m(), b2, before));
      }
      case "u": {
        const t = task(a);
        if (t?.status === "hecha") t.status = t.prev ?? "pendiente";
        await answer({ text: "↩ Deshecho" });
        return edit(msg, V.viewOf(m(), b2));
      }
      case "w": {
        const t = task(a);
        if (!t || t.status === "hecha") return answer({ text: "Esa tarea ya no está abierta." });
        t.status = t.status === "en_espera" ? "pendiente" : "en_espera";
        t.since = t.status === "en_espera" ? "14/12 11:45" : undefined;
        await answer({ text: t.status === "en_espera" ? "⏸ En espera" : "📌 Pendiente" });
        return edit(msg, V.tarea(m(), t.id, b2));
      }
      case "z": {
        const u = s.ultimaCaptura;
        if (!u || u.epId !== Number(a)) return answer({ text: "No hay nada para deshacer." });
        if (u.kind === "a") s.sc.tasks = s.sc.tasks.filter((t) => t.id !== u.id);
        else s.sc.clin[u.epId].entries = s.sc.clin[u.epId].entries.filter((x) => x !== u.entry);
        s.ultimaCaptura = null;
        await answer({ text: "↩ Deshecho" });
        return edit(msg, { text: "↩ Captura deshecha: no quedó guardada.", keyboard: [[{ text: "🛏 Volver a la ficha", callback_data: `p:${a}` }, { text: "🗂 Ronda", callback_data: "r" }]] });
      }
      default:
        return answer();
    }
  }

  return {
    async handle(update) {
      const from = update.message?.from ?? update.callback_query?.from;
      if (!from || String(from.id) !== String(userId)) return; // solo el usuario autorizado
      try {
        if (update.message) await onMessage(update.message);
        else if (update.callback_query) await onCallback(update.callback_query);
      } catch (e) {
        log(`error: ${e.message}`);
      }
    },
    _state: chats,
  };
}

// ───────────── Ejecución con long polling ─────────────
async function main() {
  const token = process.env.PROTO_BOT_TOKEN, userId = process.env.PROTO_USER_ID;
  if (!token || !userId) {
    console.error("Faltan PROTO_BOT_TOKEN y PROTO_USER_ID.");
    process.exit(1);
  }
  const call = async (method, body) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!j.ok) {
      const err = new Error(`${method}: ${j.error_code} ${j.description}`);
      err.code = j.error_code;
      throw err;
    }
    return j.result;
  };
  const me = await call("getMe", {});
  console.log(`Prototipo D3 corriendo como @${me.username}. Ctrl+C para detener.`);
  await call("setMyCommands", {
    commands: [
      { command: "ronda", description: "D3-A · jornada primero" },
      { command: "pacientes", description: "D3-B · censo primero" },
      { command: "escenario", description: "10 | 42 | 60 | X" },
      { command: "aviso", description: "Simular un recordatorio" },
      { command: "egreso", description: "Simular egreso: /egreso 1" },
      { command: "reiniciar", description: "Volver a los datos iniciales" },
      { command: "ayuda", description: "Qué es esto" },
    ],
  });
  const bot = createBot({ call, userId, log: console.error });
  let offset = 0;
  for (;;) {
    let updates;
    try {
      updates = await call("getUpdates", { offset, timeout: 50, allowed_updates: ["message", "callback_query"] });
    } catch (e) {
      if (e.code === 409) {
        console.error("Este token tiene un webhook activo: no parece un bot de prueba. Me detengo sin cambiar nada.");
        process.exit(2);
      }
      console.error(e.message);
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    for (const u of updates) {
      offset = u.update_id + 1;
      await bot.handle(u);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
