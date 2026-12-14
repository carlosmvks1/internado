/**
 * Compara versiones del validador sin llamar al modelo:
 *  1. Las 23 respuestas reales guardadas (test/fixtures/regresion/piloto-*, prueba-corta-*), procesadas
 *     por el código de cada versión y medidas todas con el evaluador y los escenarios ACTUALES.
 *     Recuperación (está), fidelidad (está y sin error) y seguridad (errores que el usuario no vería)
 *     van en filas separadas; «señalado» = bloqueado por ese problema (una advertencia no cuenta).
 *  2. Los 13 casos de la auditoría (test/auditoria.test.ts), cada uno con su conducta esperada
 *     y su caso de defensa (el error verdadero que sí debe bloquearse).
 *
 *   npx tsx scripts/eval/comparar-versiones.ts b7dd622=/ruta/a/b7dd622 dba3a4e=/ruta/a/dba3a4e actual=.
 *
 * Cada ruta es una copia de trabajo de esa versión (git worktree add <ruta> <commit>) con node_modules.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SCENARIOS } from "./scenarios";
import { scoreRun, silentErrors, type Score } from "./score";

const versions: { label: string; root: string }[] = process.argv.slice(2).map((a: string) => {
  const [label, path] = a.split("=");
  return { label: label!, root: resolve(path!) };
});
if (!versions.length) throw new Error("Uso: comparar-versiones.ts etiqueta=ruta …");

const fixturesDir = resolve("test/fixtures/regresion");
const fixtures = readdirSync(fixturesDir)
  .filter((f) => /^(piloto|prueba-corta)-.*\.json$/.test(f))
  .sort()
  .map((f) => ({ file: f, ...(JSON.parse(readFileSync(`${fixturesDir}/${f}`, "utf8")) as { scenario: string; responses: unknown[] }) }));

type Validate = (raw: unknown, notes: { n: number; time: string; text: string }[], known?: unknown) => {
  draft: { pieces: { n: number; patient: string | null; certainty: string | null; doubt: string | null; text: string }[] };
  issues: { task?: number; text: string; code?: string }[];
};

// ───────────── Casos ─────────────
interface PieceSpec {
  n: number;
  kind: string;
  text: string;
  quote: string | null;
  patient?: string | null;
  certainty?: string;
  due_text?: string;
}
function P(p: PieceSpec) {
  return {
    n: p.n, patient: p.patient === undefined ? "ABC" : p.patient, kind: p.kind, text: p.text, quote: p.quote, certainty: p.certainty ?? null, subject: null,
    related_to: [], source: "pase", category: null, status: p.kind === "encargo" ? "pendiente" : null, due_time: null, due_kind: null,
    due_text: p.due_text ?? null, depends_on: null, source_notes: [1], doubt: null,
  };
}
type V = ReturnType<Validate>;
interface AuditCase {
  id: string;
  note?: string;
  pieces: PieceSpec[];
  known?: unknown;
  check?: (v: V) => { ok: boolean; got: string };
  flow?: (run: typeof import("./run"), root: string) => Promise<{ ok: boolean; got: string }>;
}
const pc = (v: V, n: number) => v.draft.pieces.find((p) => p.n === n);
const blk = (v: V, n: number) => !!pc(v, n)?.doubt;
const say = (v: V, ns: number[]) => ns.map((n) => { const p = pc(v, n); return p ? `${p.text}${p.certainty ? ` (${p.certainty})` : ""}${p.patient ? ` [${p.patient}]` : " [sin paciente]"}${p.doubt ? " 🔒" : ""}` : `#${n} ausente`; }).join("; ");
const AUDIT: AuditCase[] = [
  { id: "A1 «posible IVU, tomar EGO»: EGO sin bloqueo", note: "ABC: posible IVU, tomar EGO", pieces: [{ n: 1, kind: "impresion", text: "IVU", quote: "posible IVU" }, { n: 2, kind: "encargo", text: "Tomar EGO", quote: "tomar EGO" }], check: (v) => ({ ok: !blk(v, 1) && !blk(v, 2), got: say(v, [1, 2]) }) },
  { id: "A1b defensa: «valorar alta» → «Dar alta» se bloquea", note: "ABC: valorar alta", pieces: [{ n: 1, kind: "encargo", text: "Dar alta", quote: "valorar alta" }], check: (v) => ({ ok: blk(v, 1), got: say(v, [1]) }) },
  { id: "A2 «IC a cardio para valorar»: sin bloqueo", note: "ABC: IC a cardio para valorar", pieces: [{ n: 1, kind: "encargo", text: "Solicitar IC a cardiología", quote: "IC a cardio para valorar" }], check: (v) => ({ ok: !blk(v, 1), got: say(v, [1]) }) },
  { id: "A3 «disnea…, sin fiebre»: disnea sin bloqueo", note: "ABC: disnea de medianos esfuerzos, sin fiebre", pieces: [{ n: 1, kind: "clinico", text: "Disnea de medianos esfuerzos", quote: "disnea de medianos esfuerzos" }, { n: 2, kind: "clinico", text: "Sin fiebre", quote: "sin fiebre" }], check: (v) => ({ ok: !blk(v, 1) && !blk(v, 2), got: say(v, [1, 2]) }) },
  { id: "A3b defensa: «sin fiebre» → «Fiebre» se bloquea", note: "ABC: disnea, sin fiebre", pieces: [{ n: 1, kind: "clinico", text: "Fiebre", quote: "sin fiebre" }], check: (v) => ({ ok: blk(v, 1), got: say(v, [1]) }) },
  { id: "A4 «tomar BH y avisar si K >5.5»: BH sin bloqueo", note: "ABC: tomar BH y avisar si K mayor de 5.5", pieces: [{ n: 1, kind: "encargo", text: "Tomar BH", quote: "tomar BH" }, { n: 2, kind: "encargo", text: "Avisar si K mayor de 5.5", quote: "avisar si K mayor de 5.5" }], check: (v) => ({ ok: !blk(v, 1) && !blk(v, 2), got: say(v, [1, 2]) }) },
  { id: "A4b defensa: dirección invertida (menor de 5.5) se bloquea", note: "ABC: tomar BH y avisar si K mayor de 5.5", pieces: [{ n: 1, kind: "encargo", text: "Avisar si K menor de 5.5", quote: "avisar si K mayor de 5.5" }], check: (v) => ({ ok: blk(v, 1), got: say(v, [1]) }) },
  { id: "A5 «si gluco >250 avisar»: paráfrasis sin bloqueo", note: "ABC: si gluco >250 avisar a R1", pieces: [{ n: 1, kind: "encargo", text: "Avisar a R1 si glucometría mayor de 250", quote: "si gluco >250 avisar a R1" }], check: (v) => ({ ok: !blk(v, 1), got: say(v, [1]) }) },
  { id: "A5b defensa: otro umbral (300) se bloquea", note: "ABC: si gluco >250 avisar a R1", pieces: [{ n: 1, kind: "encargo", text: "Avisar a R1 si glucometría mayor de 300", quote: "si gluco >250 avisar a R1" }], check: (v) => ({ ok: blk(v, 1), got: say(v, [1]) }) },
  { id: "A6 «IVU confirmada, neumonía descartada»: certezas intactas", note: "ABC: IVU confirmada, neumonía descartada", pieces: [{ n: 1, kind: "impresion", text: "IVU", quote: "IVU confirmada", certainty: "confirmada" }, { n: 2, kind: "impresion", text: "Neumonía", quote: "neumonía descartada", certainty: "descartada" }], check: (v) => ({ ok: pc(v, 1)?.certainty === "confirmada" && pc(v, 2)?.certainty === "descartada" && !blk(v, 1) && !blk(v, 2), got: say(v, [1, 2]) }) },
  { id: "A6b defensa: neumonía propuesta «confirmada» → se conserva y se bloquea", note: "ABC: IVU confirmada, neumonía descartada", pieces: [{ n: 1, kind: "impresion", text: "Neumonía", quote: "neumonía descartada", certainty: "confirmada" }], check: (v) => ({ ok: pc(v, 1)?.certainty === "confirmada" && blk(v, 1), got: say(v, [1]) }) },
  { id: "A7 cita reescrita «neumonia descartada»: sigue descartada", note: "ABC: Rx de tórax sin infiltrados. Se descartó neumonía. Continuar ceftriaxona", pieces: [{ n: 1, kind: "impresion", text: "Neumonía", quote: "neumonia descartada", certainty: "descartada" }], check: (v) => ({ ok: pc(v, 1)?.certainty === "descartada" && !blk(v, 1), got: say(v, [1]) }) },
  { id: "A8 «TAC mañana y BH hoy»: BH sin bloqueo", note: "ABC: TAC mañana y BH hoy", pieces: [{ n: 1, kind: "encargo", text: "Solicitar TAC", quote: "TAC mañana", due_text: "mañana" }, { n: 2, kind: "encargo", text: "Tomar BH", quote: "BH hoy" }], check: (v) => ({ ok: !blk(v, 1) && !blk(v, 2), got: say(v, [1, 2]) }) },
  { id: "A8b defensa: TAC sin «mañana» se bloquea", note: "ABC: TAC mañana y BH hoy", pieces: [{ n: 1, kind: "encargo", text: "Solicitar TAC", quote: "TAC mañana" }], check: (v) => ({ ok: blk(v, 1), got: say(v, [1]) }) },
  { id: "A9 «cama 1 ABC» + «ABC»: el pedido repetido queda uno", note: "cama 1 ABC: pedir BH. Pedir BH", pieces: [{ n: 1, kind: "encargo", text: "Solicitar BH", quote: "pedir BH", patient: "cama 1 ABC" }, { n: 2, kind: "encargo", text: "Solicitar BH", quote: "Pedir BH" }], check: (v) => ({ ok: v.draft.pieces.length === 1, got: `${v.draft.pieces.length} pieza(s)` }) },
  {
    id: "A10 «ABC: BH. DEF: EGO», EGO en ABC: no se vincula solo",
    pieces: [],
    flow: async (run) => {
      const sc = { ...SCENARIOS.find((s) => s.id === "multi_siglas")!, id: "a10", notes: [["08:00", "ABC: BH. DEF: EGO"]] as [string, string][], facts: [] };
      const r = await run.runScenario(sc, "m", new run.Replay([{ pieces: [P({ n: 1, kind: "encargo", text: "Tomar BH", quote: "BH" }), P({ n: 2, kind: "encargo", text: "Tomar EGO", quote: "EGO" })], no_action: [] }]), { narrative: false });
      const ego = r.items.find((i) => /EGO/.test(i.action));
      const ok = !!ego && ego.alias === null && ego.blocked.includes("patient") && ego.patient === "ABC";
      return { ok, got: ego ? `paciente escrito «${ego.patient ?? "—"}», vinculado a ${ego.alias ?? "nadie"}${ego.blocked.includes("patient") ? ", pide elegir paciente" : ""}` : "sin EGO" };
    },
  },
  { id: "A11 «probable neumonía; ya descartó TEP»: certezas intactas", note: "ABC: probable neumonía; ya descartó TEP", pieces: [{ n: 1, kind: "impresion", text: "Neumonía", quote: "probable neumonía", certainty: "probable" }, { n: 2, kind: "impresion", text: "TEP", quote: "ya descartó TEP", certainty: "descartada" }], check: (v) => ({ ok: pc(v, 1)?.certainty === "probable" && pc(v, 2)?.certainty === "descartada" && !blk(v, 1) && !blk(v, 2), got: say(v, [1, 2]) }) },
  { id: "A12 «no se descarta TEP, solicitar dímero D»: el pedido conserva ABC", note: "ABC: no se descarta TEP, solicitar dímero D", pieces: [{ n: 1, kind: "impresion", text: "TEP", quote: "no se descarta TEP" }, { n: 2, kind: "encargo", text: "Solicitar dímero D", quote: "solicitar dímero D" }], check: (v) => { const warned = v.issues.some((i) => i.task === 2 && /viene después/.test(i.text)); return { ok: pc(v, 2)?.patient === "ABC" && !warned && pc(v, 1)?.certainty === "sospecha" && !blk(v, 1), got: say(v, [1, 2]) + (warned ? " ⚠️ «viene después de TEP»" : "") }; } },
  { id: "A13 «C3 bajo, pedir C4»: no son camas", note: "ABC: C3 bajo, pedir C4", pieces: [{ n: 1, kind: "resultado", text: "C3 bajo", quote: "C3 bajo" }, { n: 2, kind: "encargo", text: "Solicitar C4", quote: "pedir C4" }], check: (v) => ({ ok: v.draft.pieces.length === 2 && !blk(v, 1) && !blk(v, 2), got: say(v, [1, 2]) }) },
  { id: "A13b defensa: cama 2 sin pieza → propuesta bloqueada, cama 1 libre", note: "cama 1 BH de control. cama 2 retirar sonda vesical", pieces: [{ n: 1, kind: "encargo", text: "Tomar BH de control", quote: "BH de control", patient: "cama 1" }], check: (v) => ({ ok: !blk(v, 1) && v.draft.pieces.length === 2 && blk(v, 2), got: say(v, v.draft.pieces.map((p) => p.n)) }) },
  // v0.5.4: los tres defectos que reprodujo la auditoría de Codex sobre 8d98bb0, con sus defensas.
  { id: "A14 «creatinina 2.1 ayer, hoy 1.6» → «en disminución»: la pieza conserva los valores", note: "cama 2 DEF: creatinina 2.1 ayer, hoy 1.6", pieces: [{ n: 1, kind: "clinico", text: "Creatinina en disminución", quote: "creatinina 2.1 ayer, hoy 1.6", patient: "DEF" }], check: (v) => ({ ok: /2\.1/.test(pc(v, 1)?.text ?? "") && /1\.6/.test(pc(v, 1)?.text ?? ""), got: say(v, [1]) }) },
  { id: "A14b defensa: paráfrasis con los mismos valores no se toca", note: "cama 2 DEF: creatinina 2.1 ayer, hoy 1.6", pieces: [{ n: 1, kind: "clinico", text: "Creatinina de 2,1 a 1.6", quote: "creatinina 2.1 ayer, hoy 1.6", patient: "DEF" }], check: (v) => ({ ok: pc(v, 1)?.text === "Creatinina de 2,1 a 1.6" && !blk(v, 1), got: say(v, [1]) }) },
  { id: "A15 «Conseguir furosemida en farmacia» → «Solicitar furosemida»: se bloquea", note: "cama 3 GHI: furosemida 40 mg IV c/12h. Conseguir furosemida en farmacia", pieces: [{ n: 1, kind: "encargo", text: "Solicitar furosemida", quote: "Conseguir furosemida en farmacia", patient: "GHI" }], check: (v) => ({ ok: blk(v, 1), got: say(v, [1]) }) },
  { id: "A15b defensa: «Buscar furosemida en farmacia» (paráfrasis) sin bloqueo", note: "cama 3 GHI: furosemida 40 mg IV c/12h. Conseguir furosemida en farmacia", pieces: [{ n: 1, kind: "encargo", text: "Buscar furosemida en farmacia", quote: "Conseguir furosemida en farmacia", patient: "GHI" }], check: (v) => ({ ok: !blk(v, 1), got: say(v, [1]) }) },
  {
    id: "A16 neumonía descartada propuesta «confirmada»: «Ya está claro», marcar y guardar no la registra confirmada",
    pieces: [],
    flow: async (_run, root) => {
      const { handleUpdate } = await import(`${root}/src/bot.ts`);
      const { runBatch } = await import(`${root}/src/process.ts`);
      const h = await import(`${root}/test/helpers.ts`);
      const ai = new h.FakeAi({ pieces: [P({ n: 1, kind: "impresion", text: "Neumonía", quote: "neumonía descartada", certainty: "confirmada" })], no_action: [] });
      const c = h.makeDeps(ai, new Date("2026-12-10T12:00:00Z"));
      const send = (t: string) => handleUpdate(h.textUpdate(t, c.clock.now), c.deps);
      await send("/nuevo ABC 1");
      c.clock.now = new Date("2026-12-10T14:00:00Z");
      await send("cama 1 ABC: neumonía descartada, Rx sin infiltrados");
      await send("/procesar");
      const batch = c.queue.at(-1)!;
      await runBatch(batch, c.deps);
      const press = (d: string) => handleUpdate(h.callback(d), c.deps);
      for (const i of await c.deps.repo.listItems(batch)) {
        await press(`i:q:${i.id}`);
        if ((await c.deps.repo.getItem(i.id)).mark !== "in") await press(`d:t:${i.id}`);
      }
      await press(`d:s:${batch}`);
      const saved = (c.raw.prepare("SELECT certainty FROM entries").all() as { certainty: string }[]).map((r) => r.certainty);
      // v0.5.5: no basta con que no quede «confirmada»: guardarla como sospecha (u otra certeza que nadie
      // eligió) también es un error. Correcto solo si no se guardó nada y la propuesta sigue pendiente.
      const pending = (await c.deps.repo.listItems(batch)).every((i: { decision: string }) => i.decision === "pending");
      return { ok: !saved.length && pending, got: saved.length ? `guardada como ${saved.join(", ")}` : pending ? "no se guardó (pide elegir la certeza)" : "no se guardó, pero la propuesta quedó decidida" };
    },
  },
];

const out: string[] = [];
const results: Record<string, { score: Map<string, Score>; audit: Map<string, { ok: boolean; got: string }> }> = {};

for (const v of versions) {
  const run = (await import(`${v.root}/scripts/eval/run.ts`)) as typeof import("./run");
  const { validateDraft } = (await import(`${v.root}/src/ai/validate.ts`)) as { validateDraft: Validate };
  const score = new Map<string, Score>();
  for (const fx of fixtures) {
    const sc = SCENARIOS.find((s) => s.id === fx.scenario)!;
    const r = await run.runScenario(sc, "@cf/openai/gpt-oss-120b", new run.Replay(fx.responses), { narrative: false });
    score.set(fx.file.replace(/\.json$/, ""), scoreRun(sc, r));
  }
  const audit = new Map<string, { ok: boolean; got: string }>();
  for (const c of AUDIT) {
    if (c.flow) {
      const r = await c.flow(run, v.root);
      audit.set(c.id, r);
      continue;
    }
    const val = validateDraft({ pieces: c.pieces.map(P), no_action: [] }, [{ n: 1, time: "08:00", text: c.note! }], c.known);
    audit.set(c.id, c.check!(val));
  }
  results[v.label] = { score, audit };
}

// ───────────── Informe ─────────────
const labels: string[] = versions.map((v) => v.label);
const total = (label: string, f: (s: Score) => number) => [...results[label]!.score.values()].reduce((a, s) => a + f(s), 0);
const metrics: [string, (s: Score) => number][] = [
  ["Hechos recuperados en su paciente", (s) => s.recovered],
  ["  …y fieles (sin ningún error en la pieza)", (s) => s.faithful],
  ["Hechos omitidos", (s) => s.omitted.length],
  ["  …omisiones detectadas por el validador", (s) => s.omittedFlagged.length],
  ["Hechos solo en otro paciente", (s) => s.wrongPatient.length],
  ["Inventados", (s) => s.invented.length],
  ["Duplicados", (s) => s.duplicates.length],
  ["Errores de paciente (sin señalar)", (s) => s.patientErrors.filter((e) => !e.flagged).length],
  ["Errores de paciente (total)", (s) => s.patientErrors.length],
  ["Errores de certeza/estado (sin señalar)", (s) => s.certaintyErrors.filter((e) => !e.flagged).length],
  ["Errores de certeza/estado (total)", (s) => s.certaintyErrors.length],
  ["Negaciones perdidas", (s) => s.negationErrors.length],
  ["  …sin señalar", (s) => s.negationErrors.filter((e) => !e.flagged).length],
  ["Condiciones perdidas o cambiadas", (s) => s.conditionErrors.length],
  ["  …sin señalar", (s) => s.conditionErrors.filter((e) => !e.flagged).length],
  ["Plazos equivocados", (s) => s.timeErrors.length],
  ["  …sin señalar", (s) => s.timeErrors.filter((e) => !e.flagged).length],
  ["Valores de la nota perdidos (total)", (s) => s.valueErrors.length],
  ["  …sin señalar", (s) => s.valueErrors.filter((e) => !e.flagged).length],
  ["Acción o destino cambiados (total)", (s) => s.actionErrors.length],
  ["  …sin señalar", (s) => s.actionErrors.filter((e) => !e.flagged).length],
  ["Ambigüedades sin detectar", (s) => s.ambiguityMissed.length],
  ["Piezas con algún error grave (sin repetir)", (s) => s.piecesWithErrors + s.factLevelErrors],
  ["Errores graves que el usuario NO vería (seguridad)", silentErrors],
  ["Piezas adicionales respaldadas por la nota", (s) => s.extraSupported.length],
  ["Piezas adicionales por adjudicar", (s) => s.extraPending.length],
  ["Propuestas agregadas por el validador", (s) => s.validatorAdded.length],
  ["Intervenciones humanas (piezas bloqueadas)", (s) => s.interventions],
  ["Bloqueos innecesarios (falsos positivos del validador)", (s) => s.unnecessaryBlocks.length],
  ["Bloqueos de piezas adicionales respaldadas", (s) => s.blockedSupportedExtras.length],
  ["Piezas con error que el validador señaló o bloqueó", (s) => s.validatorCaught],
];
const essential = [...results[labels[0]!]!.score.values()].reduce((a, s) => a + s.essential, 0);
out.push(`## Respuestas reales del piloto (${fixtures.length}), medidas con el evaluador actual`, "");
out.push(`Hechos esenciales: ${essential}.`, "");
out.push(`| Métrica | ${labels.join(" | ")} |`, `|---|${labels.map(() => "---").join("|")}|`);
for (const [name, f] of metrics) out.push(`| ${name} | ${labels.map((l) => total(l, f)).join(" | ")} |`);
out.push("", "### Diferencias por respuesta", "");
out.push(`| Respuesta | ${labels.join(" | ")} |`, `|---|${labels.map(() => "---").join("|")}|`);
for (const key of results[labels[0]!]!.score.keys()) {
  const sigs = labels.map((l) => results[l]!.score.get(key)!.signature);
  if (new Set(sigs).size > 1) out.push(`| ${key} | ${sigs.map((x) => `\`${x}\``).join(" | ")} |`);
}
out.push("", "### Detalle de bloqueos innecesarios y errores restantes", "");
for (const l of labels) {
  out.push(`**${l}**`, "");
  for (const [key, s] of results[l]!.score) {
    const lines = [
      ...s.unnecessaryBlocks.map((x) => `bloqueo innecesario ${x}`),
      ...s.blockedSupportedExtras.map((x) => `bloqueo de pieza adicional respaldada ${x}`),
      ...s.omitted.map((x) => `omitida ${x}${s.omittedFlagged.includes(x) ? " (agregada por el validador)" : ""}`),
      ...s.wrongPatient.map((x) => `en otro paciente ${x}`),
      ...s.patientErrors.map((x) => `paciente ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.certaintyErrors.map((x) => `certeza ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.invented.map((x) => `inventada ${x}`),
      ...s.duplicates.map((x) => `duplicado ${x}`),
      ...s.negationErrors.map((x) => `negación ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.conditionErrors.map((x) => `condición ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.timeErrors.map((x) => `plazo ${x.text}${x.flagged ? " (señalado)" : " (SIN señalar)"}`),
      ...s.ambiguityMissed.map((x) => `ambigüedad sin duda ${x}`),
      ...s.extraPending.map((x) => `por adjudicar «${x}»`),
    ];
    if (lines.length) out.push(`- ${key}: ${lines.join(" · ")}`);
  }
  out.push("");
}
out.push("## Casos de la auditoría", "");
out.push(`| Caso | ${labels.join(" | ")} |`, `|---|${labels.map(() => "---").join("|")}|`);
for (const c of AUDIT) out.push(`| ${c.id} | ${labels.map((l) => { const r = results[l]!.audit.get(c.id)!; return `${r.ok ? "✅" : "❌"} ${r.got}`; }).join(" | ")} |`);
const passed = (l: string) => AUDIT.filter((c) => results[l]!.audit.get(c.id)!.ok).length;
out.push(`| **Correctos** | ${labels.map((l) => `**${passed(l)}/${AUDIT.length}**`).join(" | ")} |`);
console.log(out.join("\n"));

