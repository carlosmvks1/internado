// SIMULACIÓN de Telegram para iOS (no es Telegram): Chromium + Inter + Noto Color Emoji, 390×844 pt, @2x.
// Lee pantallas.json (gen.ts) y mide, para cada ficha y cada tamaño de letra:
//   · alto, pantallas, botones recortados;
//   · qué marcas se ven completas con el mensaje anclado ABAJO (al abrir con /ronda N, al tocar un paciente
//     desde el tablero y al navegar ◀ ▶ editando: así se comportó el iPhone en el video, 00:13 y 00:23)
//     y anclado ARRIBA (si se desplaza hasta el comienzo);
//   · el salto: cuánto se mueve cada marca al pasar de MLC a JRM con ◀ (abajo conservado).
// Uso: node docs/investigacion-ux/ficha-pase/render.mjs
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
for (const d of ["html", "png"]) mkdirSync(join(here, d), { recursive: true });
const pantallas = JSON.parse(readFileSync(join(here, "pantallas.json"), "utf8"));

// Tamaños de letra (supuestos, a verificar en el iPhone): «normal» = el de D3; «grande» ≈ dos pasos más
// en Ajustes de Telegram › Apariencia › Tamaño del texto.
const SIZES = { normal: { text: 16.5, lh: 1.32, btn: 14.5 }, grande: { text: 20, lh: 1.3, btn: 16.5 } };
const THEMES = {
  oscuro: { bg: "#0e0f12", bar: "rgba(22,22,24,.94)", msg: "#1f1f21", fg: "#fff", btn: "rgba(58,58,62,.82)", sub: "#8e8e93", out: "#4b4cc8" },
  claro: { bg: "#dfe6ee", bar: "rgba(248,248,250,.94)", msg: "#ffffff", fg: "#000", btn: "rgba(120,130,140,.32)", sub: "#6d6d72", out: "#e1ffc7" },
};
const MARKS = [
  ["idTop", (l, i) => i === 0],
  ["idBot", (l) => l.startsWith("— ")],
  ["dx", (l) => /Diagnósticos consignados/.test(l)],
  ["sulfas", (l) => /sulfas/.test(l)],
  ["K", (l) => /K 5\.9/.test(l)],
  ["insulina", (l) => /solo con el residente/.test(l)],
  ["pend", (l) => /^📋 Pendientes ·/.test(l)],
  ["clinica", (l) => /Crepitantes|Eritema delimitado/.test(l)],
  ["manana", (l) => /mañana antes de las/.test(l)],
];
const plain = (h) => h.replace(/<\/?b>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const lineHtml = (h, i) => {
  const p = plain(h);
  const m = MARKS.filter(([, f]) => f(p, i)).map(([k]) => k).join(" ");
  return `<div class="ln"${m ? ` data-m="${m}"` : ""}>${h || "&nbsp;"}</div>`;
};
const css = (s, t) => `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:${t.bg};color:${t.fg};font-family:Inter,"Noto Color Emoji",sans-serif;-webkit-font-smoothing:antialiased}
body{width:390px}
.top{position:fixed;top:0;left:0;right:0;z-index:5;background:${t.bar};height:95px}
.status{height:47px;display:flex;align-items:flex-end;justify-content:space-between;padding:0 30px 8px 36px;font-weight:600;font-size:16px}
.head{height:48px;display:flex;align-items:center;justify-content:center}.head b{font-size:16px}
.chat{padding:104px 8px 96px}
.msg{width:342px;background:${t.msg};border-radius:18px 18px 18px 4px;padding:8px 12px 7px;font-size:${s.text}px;line-height:${s.lh};word-wrap:break-word}
.ln{white-space:pre-wrap}
.msg b{font-weight:650}
.kb{width:342px;margin-top:4px;display:flex;flex-direction:column;gap:4px}
.row{display:flex;gap:4px}
.btn{flex:1;min-width:0;height:42px;border-radius:10px;background:${t.btn};display:flex;align-items:center;justify-content:center;font-size:${s.btn}px;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px}
.bottom{position:fixed;bottom:0;left:0;right:0;z-index:5;background:${t.bar};height:84px}
.sim{position:fixed;top:30px;left:0;right:0;text-align:center;z-index:9;font-size:10px;color:#ff9f0a;font-weight:700}
.spacer{height:900px}
`;
const page = (p, s, t) => `<!doctype html><html><head><meta charset="utf-8"><style>${css(s, t)}</style></head><body>
<div class="top"><div class="status"><span>07:40</span><span>87%</span></div><div class="head"><b>Ronda MD</b></div></div>
<div class="sim">SIMULACIÓN · no es Telegram iOS · datos ficticios</div>
<div class="chat"><div class="spacer"></div><div class="m"><div class="msg">${p.text.split("\n").map(lineHtml).join("")}</div>
<div class="kb">${p.keyboard.map((r) => `<div class="row">${r.map((k) => `<div class="btn">${k.text}</div>`).join("")}</div>`).join("")}</div></div><div class="spacer"></div></div>
<div class="bottom"></div></body></html>`;

const TOP = 95, BOTTOM = 844 - 84, VISIBLE = BOTTOM - TOP;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const metrics = [];
const shots = new Set(["actual-labs-mlc-6", "A-labs-mlc-6", "B-labs-mlc-6", "actual-labs-jrm-6", "A-labs-jrm-6", "actual-indicacion-mlc-6", "A-indicacion-mlc-6", "actual-sindatos-mlc-6", "A-sindatos-mlc-6", "actual-labs-ghi-6", "A-labs-ghi-6", "sub-pend-jrm", "sub-pend-mlc", "A-labs-mlc-12", "actual-labs-mlc-12"]);
for (const p of pantallas) {
  for (const [sz, s] of Object.entries(SIZES)) {
    for (const [th, t] of Object.entries(THEMES)) {
      if (th === "claro" && !(sz === "grande" && shots.has(p.id))) continue;
      const file = join(here, "html", `${p.id}-${sz}-${th}.html`);
      writeFileSync(file, page(p, s, t));
      const pg = await ctx.newPage();
      await pg.goto("file://" + file);
      await pg.evaluate(() => document.fonts.ready);
      const geo = await pg.evaluate(() => {
        const m = document.querySelector(".m"), y = window.scrollY, r = m.getBoundingClientRect();
        const btns = [...m.querySelectorAll(".btn")];
        const marks = {};
        for (const el of m.querySelectorAll("[data-m]")) {
          const b = el.getBoundingClientRect();
          for (const k of el.dataset.m.split(" ")) marks[k] = { top: b.top - r.top, bottom: b.bottom - r.top };
        }
        return { top: r.top + y, h: r.height, kbH: m.querySelector(".kb").getBoundingClientRect().height, marks,
          clipped: btns.filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent), minBtnW: Math.round(Math.min(...btns.map((x) => x.getBoundingClientRect().width))) };
      });
      // Anclado abajo: el final del teclado sobre la barra de escritura. Arriba: el comienzo bajo la cabecera.
      const anchors = { abajo: BOTTOM - 8 - geo.h, arriba: TOP + 8 };
      const vis = {};
      for (const [a, msgTop] of Object.entries(anchors)) {
        vis[a] = {};
        for (const [k, b] of Object.entries(geo.marks)) vis[a][k] = msgTop + b.top >= TOP - 1 && msgTop + b.bottom <= BOTTOM + 1;
      }
      const shot = async (a) => {
        await pg.evaluate(([y]) => window.scrollTo(0, y), [geo.top - anchors[a]]);
        await pg.screenshot({ path: join(here, "png", `${p.id}-${sz}-${th}-${a}.png`) });
      };
      if (shots.has(p.id) && (sz === "grande" || th === "oscuro")) {
        await shot("abajo");
        if (th === "oscuro") await shot("arriba");
      }
      await pg.close();
      if (th === "oscuro")
        metrics.push({ id: p.id, diseno: p.diseno, caso: p.caso, paciente: p.paciente, pacientes: p.pacientes, letra: sz,
          alto: Math.round(geo.h), teclado: Math.round(geo.kbH), pantallas: +(geo.h / VISIBLE).toFixed(2), desplazamiento: Math.max(0, Math.round(geo.h - VISIBLE)),
          marcas: Object.fromEntries(Object.entries(geo.marks).map(([k, b]) => [k, { top: Math.round(b.top), bottom: Math.round(b.bottom), yAbajo: Math.round(anchors.abajo + b.top) }])),
          visible: vis, recortados: geo.clipped, botonMin: geo.minBtnW });
    }
  }
}
await browser.close();
writeFileSync(join(here, "metricas.json"), JSON.stringify(metrics, null, 2) + "\n");
const yes = (v, k) => (v[k] === undefined ? "—" : v[k] ? "sí" : "NO");
console.table(metrics.filter((m) => m.diseno !== "sub").map((m) => ({ id: m.id, letra: m.letra, alto: m.alto, pant: m.pantallas,
  "id↑ abajo": yes(m.visible.abajo, "idTop"), "id↓ abajo": yes(m.visible.abajo, "idBot"), "dx abajo": yes(m.visible.abajo, "dx"), "sulfas abajo": yes(m.visible.abajo, "sulfas"), "K abajo": yes(m.visible.abajo, "K"), "insul abajo": yes(m.visible.abajo, "insulina"), "pend abajo": yes(m.visible.abajo, "pend"),
  "id↑ arriba": yes(m.visible.arriba, "idTop"), "sulfas arriba": yes(m.visible.arriba, "sulfas"), "K arriba": yes(m.visible.arriba, "K"), "insul arriba": yes(m.visible.arriba, "insulina"), recortes: m.recortados.join("|") })));
console.table(metrics.filter((m) => m.diseno === "sub").map((m) => ({ id: m.id, letra: m.letra, alto: m.alto, recortes: m.recortados.join(" | "), botonMin: m.botonMin })));
