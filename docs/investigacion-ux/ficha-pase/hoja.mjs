// Hojas de contacto «antes y después» (SIMULACIÓN, datos ficticios). Uso: node hoja.mjs (después de render.mjs)
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const sheets = {
  "antes-despues": {
    title: "Ficha de pase · antes (fichaF1, e5f68e7) y después (candidata A) · mensaje anclado abajo, como en el iPhone",
    cols: ["Actual · fichaF1", "Candidata A"],
    rows: [
      ["MLC, letra normal (video 00:13: botones sin identidad)", "actual-labs-mlc-6-normal-oscuro-abajo", "A-labs-mlc-6-normal-oscuro-abajo"],
      ["◀ a JRM, abajo conservado (video 00:23)", "actual-labs-jrm-6-normal-oscuro-abajo", "A-labs-jrm-6-normal-oscuro-abajo"],
      ["MLC con indicación y motivo posteriores: ¿se ve el K?", "actual-indicacion-mlc-6-normal-oscuro-abajo", "A-indicacion-mlc-6-normal-oscuro-abajo"],
      ["MLC, letra grande, tema claro", "actual-labs-mlc-6-grande-claro-abajo", "A-labs-mlc-6-grande-claro-abajo"],
      ["MLC, letra grande, desplazada hasta arriba", "actual-labs-mlc-6-grande-oscuro-arriba", "A-labs-mlc-6-grande-oscuro-arriba"],
    ],
  },
  "casos": {
    title: "Casos de selección y variantes (SIMULACIÓN, datos ficticios) · anclado abajo salvo indicación",
    cols: ["Actual · fichaF1", "Candidata A", "Variante B (antecedentes antes)"],
    rows: [
      ["Sin datos desde ayer 07:00", "actual-sindatos-mlc-6-normal-oscuro-abajo", "A-sindatos-mlc-6-normal-oscuro-abajo", ""],
      ["Cama 4 reutilizada (GHI; DEF egresó con un pendiente)", "actual-labs-ghi-6-normal-oscuro-abajo", "A-labs-ghi-6-normal-oscuro-abajo", ""],
      ["12 pacientes · letra grande · claro", "actual-labs-mlc-12-grande-claro-abajo", "A-labs-mlc-12-grande-claro-abajo", ""],
      ["Variante B, anclada abajo", "actual-labs-mlc-6-normal-oscuro-abajo", "A-labs-mlc-6-normal-oscuro-abajo", "B-labs-mlc-6-normal-oscuro-abajo"],
      ["Variante B, desplazada arriba", "actual-labs-mlc-6-normal-oscuro-arriba", "A-labs-mlc-6-normal-oscuro-arriba", "B-labs-mlc-6-normal-oscuro-arriba"],
      ["Subpantalla 📋 Pendientes, sin cambios (video 00:30: hora de mañana recortada)", "sub-pend-mlc-normal-oscuro-abajo", "sub-pend-jrm-grande-claro-abajo", ""],
    ],
  },
};
const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 1 });
for (const [name, s] of Object.entries(sheets)) {
  const cell = (id) => (id ? `<td><img src="png/${id}.png"><div class="cap">${id}</div></td>` : "<td></td>");
  const html = `<!doctype html><meta charset="utf-8"><style>body{font:14px Inter,sans-serif;background:#fff;color:#111;margin:16px}h1{font-size:18px}
  td{vertical-align:top;padding:6px}img{width:260px;border:1px solid #ccc;border-radius:8px}.cap{font-size:10px;color:#666;width:260px;word-break:break-all}
  th{text-align:left;font-size:13px}.rl{width:170px;font-weight:600;font-size:13px}.warn{color:#b45309;font-weight:700}</style>
  <h1>${s.title}</h1><p class="warn">SIMULACIÓN en Chromium (Inter), no Telegram para iOS. Datos ficticios: no son los del video ni los de D3.</p>
  <table><tr><th></th>${s.cols.map((c) => `<th>${c}</th>`).join("")}</tr>
  ${s.rows.map(([label, ...ids]) => `<tr><td class="rl">${label}</td>${ids.map(cell).join("")}</tr>`).join("")}</table>`;
  const f = join(here, `${name}.html`);
  writeFileSync(f, html);
  await pg.goto("file://" + f);
  await pg.waitForLoadState("networkidle");
  await pg.screenshot({ path: join(here, `${name}.png`), fullPage: true });
}
await browser.close();
