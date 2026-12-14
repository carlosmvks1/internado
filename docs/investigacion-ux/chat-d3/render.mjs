// D3 · SIMULACIÓN del chat de Telegram para iOS (tema oscuro) a 390×844 pt, deviceScaleFactor 2.
// No es una prueba en Telegram para iOS: es Chromium con Inter, que imita sus medidas.
// Uso: node render.mjs  → html/, png/<id>.png (al llegar), png/<id>-completo.png, payloads/, metricas.json
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { escenario } from "./datos.mjs";
import { buildModel } from "./modelo.mjs";
import * as V from "./vistas.mjs";
const { d3a, d3b, ficha, recordatorio, grupo, resultados, indicaciones, evolucion, pendientes, tarea, capturaPedido, capturaHecha, capturaRechazada } = V;

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
for (const d of ["html", "png", "payloads"]) mkdirSync(join(here, d), { recursive: true });

// ── Pantallas ──
// Escenarios: 10 / 42 / 60 (con tareas viejas sin vincular) y X (exigente: 12 pacientes, todo vinculado,
// 11 acciones con hora en las próximas dos horas).
const screens = [];
for (const n of [10, 42, 60, "X"]) {
  const m = buildModel(escenario(n));
  screens.push({ id: `A-${n}`, title: `D3-A · Jornada primero · ${n === "X" ? "X exigente" : n} · ${m.tasks.length} abiertas`, kind: "tablero", msgs: [{ out: "/ronda" }, d3a(m)] });
  screens.push({ id: `B-${n}`, title: `D3-B · Censo primero · ${n === "X" ? "X exigente" : n} · ${m.tasks.length} abiertas`, kind: "tablero", msgs: [{ out: "/pacientes" }, d3b(m)] });
}
for (const n of [42, "X"]) {
  const m = buildModel(escenario(n));
  screens.push({ id: `F-${n}`, title: `Ficha · Cama 1 · JRM · escenario ${n}`, kind: "ficha", edited: true, msgs: [ficha(m, 1)] });
}
{
  const m = buildModel(escenario("X"));
  screens.push({ id: "F-X-res", title: "Ficha → 🧪 Resultados · JRM", kind: "sub", edited: true, msgs: [resultados(m, 1)] });
  screens.push({ id: "F-X-ind", title: "Ficha → 💊 Indicaciones · JRM", kind: "sub", edited: true, msgs: [indicaciones(m, 1)] });
  screens.push({ id: "F-X-evo", title: "Ficha → 📈 Evolución · JRM · hoy", kind: "sub", edited: true, msgs: [evolucion(m, 1, 14)] });
  screens.push({ id: "F-X-pen", title: "Ficha → 📋 Pendientes · JRM", kind: "sub", edited: true, msgs: [pendientes(m, 1)] });
  screens.push({ id: "G-X-h", title: "Vista global «Con hora» · escenario X · página 1", kind: "grupo", edited: true, msgs: [grupo(m, "h", 1)] });
  screens.push({ id: "G-X-s", title: "Vista global «Sin hora» · escenario X · página 1", kind: "grupo", edited: true, msgs: [grupo(m, "s", 1)] });
  const ins = m.tasks.find((t) => t.action.startsWith("Ajustar esquema de insulina"));
  screens.push({ id: "T-X", title: "Tarjeta de tarea desde Próximas", kind: "tarea", edited: true, msgs: [tarea(m, ins.id, "r")] });
  const sc = escenario("X");
  const after = buildModel({ ...sc, tasks: sc.tasks.filter((t) => t.id !== ins.id) });
  screens.push({ id: "R-X", title: "D3-A · regreso después de ✓ Hecha · escenario X", kind: "tablero", edited: true, msgs: [d3a(after, { done: ins })] });
  const pedido = capturaPedido(m, 1, "n");
  const texto = "Familiar refiere que no ha orinado desde las 06:00; revisar balance antes del pase de la tarde";
  screens.push({ id: "C-X", title: "📝 Anotar desde la ficha → pedido → guardada", kind: "captura", msgs: [{ text: pedido.text, keyboard: [], forceReply: pedido.placeholder }, { out: texto }, capturaHecha(m, 1, texto, "n")] });
  screens.push({ id: "C-X-egr", title: "📝 Anotar cuando el ingreso dejó de estar activo", kind: "captura", msgs: [{ text: pedido.text, keyboard: [], forceReply: pedido.placeholder }, { out: texto }, capturaRechazada(m, 1, texto)] });
}
for (const n of [42]) {
  const m = buildModel(escenario(n));
  screens.push({ id: `G-${n}-s`, title: `Vista global «Sin hora» · ${n} · página 1`, kind: "grupo", edited: true, msgs: [grupo(m, "s", 1)] });
  screens.push({ id: `G-${n}-u`, title: `Vista global «Sin vincular» · ${n}`, kind: "grupo", edited: true, msgs: [grupo(m, "u", 1)] });
  const sc = escenario(n);
  const ins = m.tasks.find((t) => t.action.startsWith("Ajustar esquema de insulina"));
  const after = buildModel({ ...sc, tasks: sc.tasks.filter((t) => t.id !== ins.id) });
  screens.push({ id: `R-${n}`, title: `D3-A · regreso después de ✓ Hecha · ${n} → ${after.tasks.length} abiertas`, kind: "tablero", edited: true, msgs: [d3a(after, { done: ins })] });
  const sodio = m.tasks.find((x) => x.action === "Sodio sérico de control");
  screens.push({ id: `I-${n}A`, title: "Interrupción: recordatorio de las 11:58 debajo del tablero D3-A", kind: "interrupcion", msgs: [{ out: "/ronda" }, d3a(m), recordatorio(sodio, "11:58")] });
}

// ── Payload real de Telegram y validación de capacidades ──
const stripMarks = (h) => h.replace(/<span data-m="[^"]*">/g, "").replace(/<\/span>/g, "");
function telegramPayload(msg) {
  const text = stripMarks(msg.text);
  const tags = [...text.matchAll(/<\/?([a-z-]+)[^>]*>/g)].map((x) => x[1]);
  const bad = tags.filter((t) => t !== "b");
  if (bad.length) throw new Error(`etiqueta fuera de lo permitido: ${bad}`);
  const plain = text.replace(/<\/?b>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  if (/<|>/.test(text.replace(/<\/?b>/g, ""))) throw new Error("hay < o > sin escapar");
  for (const row of msg.keyboard ?? []) for (const k of row) if (k.callback_data && Buffer.byteLength(k.callback_data) > 64) throw new Error(`callback_data > 64: ${k.callback_data}`);
  const reply_markup = msg.forceReply ? { force_reply: true, input_field_placeholder: msg.forceReply } : { inline_keyboard: msg.keyboard };
  if (msg.forceReply && Buffer.byteLength(msg.forceReply) > 64) throw new Error("placeholder > 64");
  return { payload: { parse_mode: "HTML", text, reply_markup }, chars: [...plain].length };
}

// ── HTML que imita Telegram para iOS. Solo negrita; botones todos iguales (Telegram no los colorea). ──
const css = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#0b0b0d;color:#fff;font-family:Inter,"Noto Color Emoji",sans-serif;-webkit-font-smoothing:antialiased}
body{width:390px}
body.full{position:relative}
body.full .top,body.full .bottom,body.full .home,body.full .sim{position:absolute}
body.full .bottom{top:auto;bottom:0}
.top{position:fixed;top:0;left:0;right:0;z-index:5;background:rgba(22,22,24,.94);border-bottom:.5px solid #2c2c2e}
.status{height:47px;display:flex;align-items:flex-end;justify-content:space-between;padding:0 30px 8px 36px;font-weight:600;font-size:16px}
.head{height:48px;display:flex;align-items:center;padding:0 10px}
.back{color:#3e88f7;font-size:17px;width:80px}
.who{flex:1;text-align:center}.who b{display:block;font-size:16px}.who span{font-size:12.5px;color:#8e8e93}
.ava{width:38px;height:38px;border-radius:50%;background:#2a7de1;display:flex;align-items:center;justify-content:center;font-size:19px;margin-left:42px}
.chat{padding:104px 8px 96px;background:#0e0f12}
.day{text-align:center;margin:6px 0 10px}.day span{background:rgba(60,60,64,.7);font-size:13px;padding:3px 10px;border-radius:12px;color:#ddd}
.out{margin:0 0 8px auto;max-width:300px;background:#4b4cc8;border-radius:18px 18px 4px 18px;padding:7px 12px;font-size:16.5px;line-height:1.3;width:fit-content}
.t{font-size:11.5px;color:rgba(255,255,255,.55);float:right;margin:6px 0 0 10px}
.msg{width:342px;background:#1f1f21;border-radius:18px 18px 18px 4px;padding:8px 12px 7px;font-size:16.5px;line-height:1.32;white-space:pre-wrap;word-wrap:break-word;margin-top:8px}
.msg b{font-weight:650}
.kb{width:342px;margin-top:4px;display:flex;flex-direction:column;gap:4px}
.row{display:flex;gap:4px}
.btn{flex:1;min-width:0;height:42px;border-radius:10px;background:rgba(58,58,62,.82);display:flex;align-items:center;justify-content:center;font-size:14.5px;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px;position:relative}
.bottom{position:fixed;bottom:0;left:0;right:0;z-index:5;background:rgba(22,22,24,.94);border-top:.5px solid #2c2c2e;height:84px;padding:8px 10px 0;display:flex;gap:8px;align-items:flex-start}
.menu{height:34px;padding:0 12px;border-radius:17px;background:#3e88f7;font-weight:600;font-size:15px;display:flex;align-items:center}
.input{flex:1;height:34px;border-radius:17px;border:.5px solid #3a3a3c;background:#1c1c1e;color:#8e8e93;font-size:16px;display:flex;align-items:center;padding:0 12px}
.home{position:fixed;bottom:8px;left:50%;transform:translateX(-50%);width:134px;height:5px;border-radius:3px;background:#fff;z-index:6}
.sim{position:fixed;top:30px;left:0;right:0;text-align:center;z-index:9;font-size:10px;color:#ff9f0a;font-weight:700;letter-spacing:.3px}
`;
const msgHtml = (msg, i) => {
  if (msg.out) return `<div class="out">${msg.out}<span class="t">11:45 ✓✓</span></div>`;
  const kb = (msg.keyboard ?? []).map((row) => `<div class="row">${row.map((k) => `<div class="btn">${k.text}</div>`).join("")}</div>`).join("");
  return `<div class="m" data-i="${i}"><div class="msg">${msg.text}<span class="t">11:45</span></div><div class="kb">${kb}</div></div>`;
};
const inputOf = (s) => s.msgs.find((x) => x.forceReply && s.msgs.indexOf(x) === s.msgs.length - 1)?.forceReply ?? "Mensaje";
const page = (s) => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<div class="top"><div class="status"><span>11:45</span><span>▮▮▮ 87%</span></div>
<div class="head"><span class="back">‹ Chats</span><div class="who"><b>Ronda MD</b><span>bot</span></div><div class="ava">🩺</div></div></div>
<div class="sim">SIMULACIÓN · no es Telegram iOS</div>
<div class="chat"><div class="day"><span>Hoy</span></div>${s.msgs.map(msgHtml).join("")}</div>
<div class="bottom"><div class="menu">☰ Menú</div><div class="input">${inputOf(s)}</div></div><div class="home"></div></body></html>`;

const TOP = 95, BOTTOM = 844 - 84, VISIBLE = BOTTOM - TOP;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const metrics = [];
for (const s of screens) {
  const bot = s.msgs.filter((x) => !x.out);
  const payloads = bot.map(telegramPayload);
  writeFileSync(join(here, "payloads", `${s.id}.json`), JSON.stringify(payloads.map((p) => p.payload), null, 2));
  const file = join(here, "html", `${s.id}.html`);
  writeFileSync(file, page(s));
  const p = await ctx.newPage();
  await p.goto("file://" + file);
  await p.evaluate(() => document.fonts.ready);
  const main = s.kind === "interrupcion" ? 0 : bot.length - 1; // el mensaje que se evalúa
  const box = await p.evaluate((i) => {
    const m = document.querySelectorAll(".m")[i];
    const r = m.getBoundingClientRect(), y = window.scrollY;
    const btns = [...m.querySelectorAll(".btn")];
    return {
      top: r.top + y, bottom: r.bottom + y, msgH: Math.round(m.querySelector(".msg").getBoundingClientRect().height),
      kbH: Math.round(m.querySelector(".kb").getBoundingClientRect().height),
      buttons: btns.length, numericOnly: btns.filter((x) => /^\s*\d+\s*$/.test(x.textContent)).length,
      clipped: btns.filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent),
      minBtnW: btns.length ? Math.round(Math.min(...btns.map((x) => x.getBoundingClientRect().width))) : null,
      docH: document.documentElement.scrollHeight,
    };
  }, main);
  // Al llegar: un mensaje nuevo deja visible el final del chat; uno editado en el lugar, su comienzo
  // (supuesto: Telegram conserva el desplazamiento al editar; a verificar en iOS).
  const measure = () => p.evaluate(([T, B]) => {
    const out = {};
    for (const el of document.querySelectorAll("[data-m]")) {
      const k = el.dataset.m, r = el.getBoundingClientRect();
      out[k] ??= { total: 0, visible: 0 };
      out[k].total++;
      if (r.top >= T - 1 && r.bottom <= B + 1) out[k].visible++;
    }
    return out;
  }, [TOP, BOTTOM]);
  let visTop = null;
  if (s.edited) {
    await p.evaluate((y) => window.scrollTo(0, y), Math.max(0, box.top - TOP - 8));
    visTop = await measure();
  }
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const vis = await measure();
  await p.screenshot({ path: join(here, "png", `${s.id}.png`) });
  await p.evaluate(() => { window.scrollTo(0, 0); document.body.classList.add("full"); });
  await p.screenshot({ path: join(here, "png", `${s.id}-completo.png`), fullPage: true });
  await p.close();
  const total = Math.round(box.bottom - box.top);
  metrics.push({
    id: s.id, title: s.title, chars: payloads.map((x) => x.chars), msgH: box.msgH, kbH: box.kbH, total,
    pantallas: +(total / VISIBLE).toFixed(2), desplazamiento: Math.max(0, total - VISIBLE),
    buttons: box.buttons, numericOnly: box.numericOnly, minBtnW: box.minBtnW, clipped: box.clipped, visibleAlLlegar: vis, visibleSiAnclaArriba: visTop,
  });
}
await browser.close();
writeFileSync(join(here, "metricas.json"), JSON.stringify(metrics, null, 2));
const v = (x, k) => (x.visibleAlLlegar[k] ? `${x.visibleAlLlegar[k].visible}/${x.visibleAlLlegar[k].total}` : "—");
console.table(metrics.map((x) => ({ id: x.id, chars: x.chars.join("+"), total: x.total, pant: x.pantallas, desp: x.desplazamiento, btn: x.buttons, num: x.numericOnly, minW: x.minBtnW, clip: x.clipped.join("|"), head: v(x, "head"), vH: v(x, "vencH"), prox: v(x, "prox"), proxT: v(x, "proxT"), venc: v(x, "venc"), proxMas: v(x, "proxMas"), inbox: v(x, "inbox"), dx: v(x, "dx"), rec: v(x, "rec"), pend: v(x, "pend"), done: v(x, "done") })));
