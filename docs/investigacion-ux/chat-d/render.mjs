// Renderiza las pantallas de screens.mjs como un chat de Telegram para iOS (tema oscuro)
// a 390×844 pt (iPhone 12–15) con deviceScaleFactor 2. Uso: node render.mjs
import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { screens } from "./screens.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "png");
mkdirSync(join(here, "html"), { recursive: true });
mkdirSync(out, { recursive: true });

const css = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#0b0b0d;color:#fff;font-family:Inter,"Noto Color Emoji",sans-serif;-webkit-font-smoothing:antialiased}
body{width:390px}
.top{position:fixed;top:0;left:0;right:0;z-index:5;background:rgba(22,22,24,.94);backdrop-filter:blur(20px);border-bottom:.5px solid #2c2c2e}
.status{height:47px;display:flex;align-items:flex-end;justify-content:space-between;padding:0 30px 8px 36px;font-weight:600;font-size:16px}
.head{height:48px;display:flex;align-items:center;padding:0 10px}
.back{color:#3e88f7;font-size:17px;width:80px}
.who{flex:1;text-align:center}.who b{display:block;font-size:16px}.who span{font-size:12.5px;color:#8e8e93}
.ava{width:38px;height:38px;border-radius:50%;background:linear-gradient(#5fb8ff,#2a7de1);display:flex;align-items:center;justify-content:center;font-size:19px;margin-left:42px}
.chat{padding:104px 8px 96px;background:radial-gradient(circle at 20% 30%,#15171c 0,#0b0b0d 60%)}
.day{text-align:center;margin:6px 0 10px}.day span{background:rgba(60,60,64,.7);font-size:13px;padding:3px 10px;border-radius:12px;color:#ddd}
.out{margin:0 0 8px auto;max-width:300px;background:#3a3a3c;background:linear-gradient(#5a5bd6,#4b4cc8);border-radius:18px 18px 4px 18px;padding:7px 12px 7px;font-size:16.5px;line-height:1.3;width:fit-content}
.out .t,.msg .t{font-size:11.5px;color:rgba(255,255,255,.55);float:right;margin:6px 0 0 10px}
.msg{width:342px;background:#1f1f21;border-radius:18px 18px 18px 4px;padding:8px 12px 7px;font-size:16.5px;line-height:1.32;white-space:pre-wrap;word-wrap:break-word}
.msg b{font-weight:650}.dim{color:#a1a1a6}.crumb{color:#7fb4ff;font-size:14.5px}
.kb{width:342px;margin-top:4px;display:flex;flex-direction:column;gap:4px}
.row{display:flex;gap:4px}
.btn{flex:1;min-width:0;height:42px;border-radius:10px;background:rgba(58,58,62,.82);display:flex;align-items:center;justify-content:center;font-size:14.5px;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px;position:relative}
.btn.n{font-variant-numeric:tabular-nums;font-size:16px}
.btn.w::after{content:"↗";position:absolute;top:3px;right:6px;font-size:10px;opacity:.7}
.btn.u{background:rgba(48,110,70,.9)}
.btn.nav{background:rgba(44,62,92,.9)}
.bottom{position:fixed;bottom:0;left:0;right:0;z-index:5;background:rgba(22,22,24,.94);backdrop-filter:blur(20px);border-top:.5px solid #2c2c2e;height:84px;padding:8px 10px 0;display:flex;gap:8px;align-items:flex-start}
.menu{height:34px;padding:0 12px;border-radius:17px;background:#3e88f7;font-weight:600;font-size:15px;display:flex;align-items:center}
.input{flex:1;height:34px;border-radius:17px;border:.5px solid #3a3a3c;background:#1c1c1e;color:#8e8e93;font-size:16px;display:flex;align-items:center;padding:0 12px}
.home{position:fixed;bottom:8px;left:50%;transform:translateX(-50%);width:134px;height:5px;border-radius:3px;background:#fff;z-index:6}
.gauge{position:fixed;right:2px;top:95px;bottom:84px;width:3px;z-index:7}
`;

const esc = (s) => s; // los textos ya vienen como HTML controlado (wireframe)

function page(s) {
  const kb = s.keyboard
    .map((row) => `<div class="row">${row.map(([t, k = ""]) => `<div class="btn ${k}">${esc(t)}</div>`).join("")}</div>`)
    .join("");
  const out = s.outgoing ? `<div class="out">${s.outgoing}<span class="t">11:45 ✓✓</span></div>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=390"><style>${css}</style></head><body>
<div class="top"><div class="status"><span>11:45</span><span>􀙇 ▮▮▮ 87%</span></div>
<div class="head"><span class="back">‹ Chats</span><div class="who"><b>Ronda MD</b><span>bot</span></div><div class="ava">🩺</div></div></div>
<div class="chat"><div class="day"><span>Hoy</span></div>${out}
<div class="msg">${s.text.join("\n")}<span class="t">11:45</span></div><div class="kb">${kb}</div></div>
<div class="bottom"><div class="menu">☰ Menú</div><div class="input">Mensaje</div></div><div class="home"></div>
</body></html>`;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const metrics = [];
for (const s of screens) {
  const html = page(s).replace("􀙇 ", "");
  const file = join(here, "html", `${s.id}.html`);
  writeFileSync(file, html);
  const p = await ctx.newPage();
  await p.goto("file://" + file);
  await p.evaluate(() => document.fonts.ready);
  const m = await p.evaluate(() => {
    const msg = document.querySelector(".msg").getBoundingClientRect();
    const kb = document.querySelector(".kb").getBoundingClientRect();
    const btns = [...document.querySelectorAll(".btn")].map((x) => x.getBoundingClientRect());
    const clipped = [...document.querySelectorAll(".btn")].filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent);
    return {
      msgH: Math.round(msg.height), kbH: Math.round(kb.height), total: Math.round(kb.bottom - msg.top),
      minBtnW: Math.round(Math.min(...btns.map((r) => r.width))), minBtnH: Math.round(Math.min(...btns.map((r) => r.height))),
      buttons: btns.length, clipped,
      docH: document.documentElement.scrollHeight,
    };
  });
  // Lo que se ve al llegar: Telegram muestra el final del mensaje y su teclado sobre la barra de escritura.
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.screenshot({ path: join(out, `${s.id}.png`) });
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: join(out, `${s.id}-completo.png`), fullPage: true });
  const visible = 844 - 95 - 84; // área útil entre la cabecera y la barra de escritura
  metrics.push({ id: s.id, title: s.title, ...m, pantallas: +(m.total / visible).toFixed(2) });
  await p.close();
}
await browser.close();
writeFileSync(join(here, "metricas.json"), JSON.stringify(metrics, null, 2));
console.table(metrics.map(({ id, msgH, kbH, total, pantallas, buttons, minBtnW, minBtnH, clipped }) => ({ id, msgH, kbH, total, pantallas, buttons, minBtnW, minBtnH, clipped: clipped.join(" | ") })));
