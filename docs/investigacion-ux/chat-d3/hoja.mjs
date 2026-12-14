// Hojas de contacto: lo que se ve al llegar a cada pantalla, con sus medidas. Uso: node hoja.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const M = Object.fromEntries(JSON.parse(readFileSync(join(here, "metricas.json"))).map((m) => [m.id, m]));
const sheets = {
  "00-tableros": ["A-10", "A-42", "A-60", "A-X", "B-10", "B-42", "B-60", "B-X"],
  "00-ficha": ["F-42", "F-X", "F-X-res", "F-X-ind", "F-X-evo", "F-X-pen"],
  "00-otras": ["G-X-h", "G-X-s", "G-42-u", "T-X", "R-X", "R-42", "C-X", "C-X-egr", "I-42A"],
};
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1300, height: 800 }, deviceScaleFactor: 1 });
for (const [name, ids] of Object.entries(sheets)) {
  const cells = ids.map((id) => {
    const m = M[id];
    return `<figure><figcaption><b>${m.title}</b><br>${m.total} pt · ${m.pantallas} pantallas · ${m.buttons} botones · ${m.numericOnly} numéricos</figcaption><img src="png/${id}.png"></figure>`;
  }).join("");
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:16px;background:#fff;font:13px Inter,sans-serif;width:1268px}
h1{font-size:16px;margin:0 0 10px}.g{display:grid;grid-template-columns:repeat(${ids.length % 4 === 0 ? 4 : 3},1fr);gap:14px}figure{margin:0}img{width:100%;border:1px solid #ccc;border-radius:10px}figcaption{min-height:38px;margin-bottom:4px}</style>
<h1>D3 · lo que se ve al llegar (SIMULACIÓN a 390×844 pt; no es una prueba en Telegram para iOS)</h1><div class="g">${cells}</div>`;
  writeFileSync(join(here, `${name}.html`), html);
  await page.goto("file://" + join(here, `${name}.html`));
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: join(here, "png", `${name}.png`), fullPage: true });
}
await browser.close();
