// Mapa de navegación y hoja de contacto de las pantallas de screens.mjs. Uso: node mapa.mjs (después de render.mjs)
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { screens } from "./screens.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));

const box = (x, y, t, s, c = "#2a2f3a") =>
  `<g><rect x="${x}" y="${y}" width="200" height="64" rx="12" fill="${c}" stroke="#4a5263"/><text x="${x + 100}" y="${y + 28}" text-anchor="middle" font-size="16" font-weight="650" fill="#fff">${t}</text><text x="${x + 100}" y="${y + 49}" text-anchor="middle" font-size="12.5" fill="#a9b1c2">${s}</text></g>`;
const arrow = (x1, y1, x2, y2, l = "", c = "#7fb4ff") =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="2" marker-end="url(#a)"/>${l ? `<text x="${(x1 + x2) / 2 + 6}" y="${(y1 + y2) / 2 - 6}" font-size="12" fill="#c9d4e6">${l}</text>` : ""}`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="640" font-family="Inter">
<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#7fb4ff"/></marker></defs>
<rect width="1100" height="640" fill="#0e1014"/>
<text x="30" y="40" font-size="22" font-weight="700" fill="#fff">Alternativa D · navegación en el chat (un solo mensaje que se edita en el lugar)</text>
<text x="30" y="64" font-size="13.5" fill="#a9b1c2">Azul: botón de navegación (callback). Verde: deshacer. Naranja: abre la Mini App (profundizar, tendencias, edición). Cada pantalla tiene ⬅ al nivel anterior y 🗂 Ronda.</text>
${box(450, 95, "🗂 /ronda", "tablero D2 · pantalla 1b", "#24324a")}
${box(80, 245, "🛏 Paciente", "resumen · pantalla 2")}
${box(450, 245, "⚠️ Sin vincular", "revisar y vincular a mano")}
${box(820, 245, "📋 Todos", "/pendientes actual")}
${box(30, 425, "🧪 Resultados", "pantalla 3")}
${box(260, 425, "📈 Evolución", "día por día · pantalla 4")}
${box(30, 515, "💊 Indicaciones", "pantalla 5")}
${box(260, 515, "📋 Pendientes", "del paciente · pantalla 6")}
${box(560, 420, "Tarea n", "ficha · pantalla 7")}
${box(820, 420, "✅ Hecha", "vuelve al origen + ↩ · pantalla 8", "#23402e")}
${box(820, 95, "📥 Captura", "texto libre · pantalla 9")}
${box(560, 540, "📱 Mini App", "tendencias · edición · documentos", "#4a3418")}
${arrow(500, 159, 230, 245, "🛏 n")}
${arrow(550, 159, 550, 245)}
${arrow(600, 159, 900, 245)}
<rect x="10" y="395" width="470" height="200" rx="16" fill="none" stroke="#4a5263" stroke-dasharray="6 5"/>
<text x="24" y="414" font-size="12" fill="#a9b1c2">subpantallas del paciente · ⬅ vuelve al paciente</text>
${arrow(180, 309, 180, 395, "botones")}
${arrow(480, 470, 560, 460, "número")}
${arrow(660, 159, 660, 420, "número")}
${arrow(760, 452, 820, 452)}
${arrow(920, 420, 650, 159, "regresa", "#5fd38a")}
${arrow(920, 159, 920, 245)}
${arrow(480, 570, 560, 570, "", "#f0a44a")}
<text x="860" y="200" font-size="12" fill="#c9d4e6">guarda en el paciente o sin vincular</text>
<text x="30" y="625" font-size="12.5" fill="#a9b1c2">◀ ▶ en el paciente pasan a la cama anterior/siguiente sin volver al tablero. La miga de pan es solo texto: Telegram no permite callbacks en enlaces.</text>
</svg>`;
writeFileSync(join(here, "mapa.svg"), svg);

const shots = screens.map((s) => `<figure><img src="png/${s.id}.png"><figcaption>${s.title}</figcaption></figure>`).join("");
writeFileSync(join(here, "hoja.html"), `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#0e1014;font-family:Inter;color:#ddd;display:grid;grid-template-columns:repeat(5,260px);gap:18px;padding:20px;width:max-content}img{width:260px;border-radius:22px;border:1px solid #333}figure{margin:0}figcaption{font-size:13px;margin-top:6px}</style>${shots}`);

const b = await chromium.launch();
const p = await b.newPage({ deviceScaleFactor: 2, viewport: { width: 1100, height: 640 } });
await p.goto("file://" + join(here, "mapa.svg"));
await p.screenshot({ path: join(here, "png", "00-mapa.png") });
await p.setViewportSize({ width: 1440, height: 600 });
await p.goto("file://" + join(here, "hoja.html"));
await p.screenshot({ path: join(here, "png", "00-hoja.png"), fullPage: true });
await b.close();
