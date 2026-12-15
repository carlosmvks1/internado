/**
 * Genera los mensajes y teclados exactos (payload de la Bot API) de la ficha ACTUAL (fichaF1 de src/f1.ts,
 * idéntica en e5f68e7 y en la rama vigente) y de la CANDIDATA (candidata.ts), con las mismas entradas.
 * Uso: npx tsx docs/investigacion-ux/ficha-pase/gen.ts  → payloads/*.json y pantallas.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fichaF1, pendientesF1, type View } from "../../../src/f1";
import { loadBoard } from "../../../src/f1Flow";
import { CHAT } from "../../../test/helpers";
import { fichaCandidata } from "./candidata";
import { escenario, type Caso } from "./datos";

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, "payloads"), { recursive: true });

interface Pantalla {
  id: string;
  titulo: string;
  diseno: "actual" | "A" | "B" | "sub";
  caso: string;
  paciente: string;
  pacientes: number;
  view: View;
}
const out: Pantalla[] = [];

async function fichas(caso: Caso, pacientes: 6 | 12, quien: ("mlc" | "jrm" | "ghi")[], disenos: ("actual" | "A" | "B")[]) {
  const s = await escenario({ caso, pacientes });
  const b = await loadBoard(CHAT, s.h.deps);
  for (const k of quien) {
    const ep = s.ep[k];
    const e = (await s.h.deps.repo.getEpisode(ep))!;
    const input = { board: b, episode: e, entries: await s.h.deps.repo.listEntries(ep) };
    for (const d of disenos) {
      const view = d === "actual" ? fichaF1(input) : fichaCandidata(input, d);
      out.push({ id: `${d}-${caso}-${k}-${pacientes}`, titulo: `${d === "actual" ? "Actual (fichaF1)" : `Candidata ${d}`} · ${e.alias} · caso ${caso} · ${pacientes} pacientes`, diseno: d, caso, paciente: e.alias, pacientes, view });
    }
    if (caso === "labs" && pacientes === 6 && k !== "ghi") {
      out.push({ id: `sub-pend-${k}`, titulo: `Actual · 📋 Pendientes de ${e.alias} (subpantalla)`, diseno: "sub", caso, paciente: e.alias, pacientes, view: pendientesF1(b, e) });
    }
  }
}

for (const caso of ["labs", "indicacion", "impresion", "sindatos"] as Caso[]) await fichas(caso, 6, ["mlc"], ["actual", "A", "B"]);
await fichas("labs", 6, ["jrm", "ghi"], ["actual", "A", "B"]);
await fichas("labs", 12, ["mlc"], ["actual", "A", "B"]);

for (const p of out) {
  const payload = { parse_mode: "HTML", text: p.view.text, reply_markup: { inline_keyboard: p.view.keyboard } };
  writeFileSync(join(here, "payloads", `${p.id}.json`), JSON.stringify(payload, null, 2) + "\n");
}
writeFileSync(join(here, "pantallas.json"), JSON.stringify(out.map(({ view, ...x }) => ({ ...x, text: view.text, keyboard: view.keyboard })), null, 2) + "\n");
console.log(out.map((p) => `${p.id}: ${[...p.view.text.replace(/<\/?b>/g, "")].length} car., ${p.view.keyboard.flat().length} botones`).join("\n"));
