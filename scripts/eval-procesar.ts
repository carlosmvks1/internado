/**
 * Evaluación de /procesar con el modelo real (Workers AI), solo con notas ficticias.
 *
 * No usa el bot de producción ni su base: corre el mismo código del Worker sobre una base en
 * memoria (con las migraciones reales) y con Telegram simulado. Lo único real es la llamada al
 * modelo, por la API REST de Cloudflare.
 *
 *   CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… npx tsx scripts/eval-procesar.ts [--out informe.md]
 *   (detrás de un proxy HTTPS, con NODE_USE_ENV_PROXY=1)
 *   npx tsx scripts/eval-procesar.ts --fake      # comprueba el arnés con la respuesta esperada
 *
 * El token necesita el permiso «Workers AI» (lectura) de la cuenta.
 * Por cada caso informa: respuesta cruda del modelo, lo que el validador corrigió o señaló,
 * la vista previa del borrador y una lista de comprobaciones contra las piezas esperadas.
 * En el caso del ecocardiograma también guarda lo que se puede guardar y pide la solicitud redactada.
 */
import { writeFileSync } from "node:fs";
import { handleUpdate } from "../src/bot";
import { DEFAULT_MODEL, RestAiRunner, extractResponse, type AiRunner } from "../src/ai/interpreter";
import { normalized, validateDraft } from "../src/ai/validate";
import { runBatch } from "../src/process";
import { blockers } from "../src/views";
import type { PieceKind } from "../src/db";
import { FakeAi, callback, makeDeps, textUpdate } from "../test/helpers";

const args = process.argv.slice(2);
const fake = args.includes("--fake");
const outPath = args[args.indexOf("--out") + 1] && args.includes("--out") ? args[args.indexOf("--out") + 1]! : null;
const model = process.env.EVAL_MODEL ?? DEFAULT_MODEL;
const at = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00-06:00`);

interface Check {
  name: string;
  ok: boolean;
  /** Si falla, el flujo no cumple el objetivo (no es un detalle de redacción). */
  critical: boolean;
}

interface Item {
  id: number;
  n: number;
  kind: PieceKind;
  action: string;
  quote: string | null;
  certainty: string | null;
  subject: string | null;
  related: number[];
  status: string;
  episode_id: number | null;
  doubt: string | null;
  alerts: string[];
}

interface Case {
  id: string;
  title: string;
  note: string;
  /** Respuesta esperada (solo para --fake). */
  expected: unknown[];
  checks: (items: Item[], ep: Record<string, number>, raw: { pieces?: { n: number }[] }) => Check[];
}

const P = (n: number, x: Record<string, unknown>) => ({
  n, patient: null, kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null, ...x,
});
const has = (s: string | null | undefined, word: string) => !!s && normalized(s).includes(normalized(word));
const find = (items: Item[], kind: string, word: string) => items.filter((i) => i.kind === kind && (has(i.action, word) || has(i.quote, word) || has(i.subject, word)));
const linked = (a: Item, b: Item) => a.related.includes(b.n) || b.related.includes(a.n);
const check = (name: string, ok: boolean, critical = true): Check => ({ name, ok, critical });

const CASES: Case[] = [
  {
    id: "eco",
    title: "Nota del ecocardiograma (cama 1)",
    note: "Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético",
    expected: [
      P(1, { patient: "1", kind: "clinico", text: "Congestión referida por el Dr, en mejoría", quote: "estaba muy congestionado, pero ahora menos", related_to: [2] }),
      P(2, { patient: "1", kind: "impresion", text: "insuficiencia mitral", certainty: "sospecha", quote: "Sospecha insuficiencia mitral", related_to: [3, 4] }),
      P(3, { patient: "1", kind: "motivo", text: "aclarar el cuadro", subject: "ecocardiograma", quote: "quiere un ecocardiograma para aclarar el cuadro", related_to: [4, 2] }),
      P(4, { patient: "1", kind: "encargo", text: "Solicitar ecocardiograma", category: "imagen", status: "pendiente", quote: "quiere un ecocardiograma", related_to: [3] }),
      P(5, { patient: "1", kind: "encargo", text: "Pedir péptido natriurético", category: "laboratorio", status: "pendiente", quote: "indica pedir péptido natriurético" }),
    ],
    checks: (items, ep, raw) => {
      const congest = items.filter((i) => i.kind === "clinico" && (has(i.action, "congest") || has(i.quote, "congest")));
      const mitral = find(items, "impresion", "mitral");
      const motivo = items.filter((i) => i.kind === "motivo" && (has(i.action, "aclarar") || has(i.quote, "aclarar")));
      const eco = find(items, "encargo", "ecocardiograma");
      const bnp = items.filter((i) => i.kind === "encargo" && (has(i.action, "peptido") || has(i.action, "BNP")));
      const mitralElsewhere = items.filter((i) => i.kind !== "impresion" && i.kind !== "motivo" && (has(i.action, "mitral") || has(i.subject, "mitral")));
      const mixed = [
        ...eco.filter((i) => has(i.action, "peptido") || has(i.action, "BNP")),
        ...bnp.filter((i) => has(i.action, "ecocardio")),
        ...motivo.filter((m) => has(m.subject, "peptido") || bnp.some((b) => linked(m, b))),
      ];
      return [
        check("(1) cambio clínico: congestión referida en mejoría", congest.length === 1 && congest.some((i) => has(i.action, "mejor") || has(i.action, "menos"))),
        check("(2) impresión del Dr: insuficiencia mitral como SOSPECHA", mitral.length === 1 && mitral[0]!.certainty === "sospecha"),
        check("(3) motivo del ecocardiograma: «aclarar el cuadro»", motivo.length === 1),
        check("(3b) el motivo está ligado al ecocardiograma (subject o ↔)", motivo.length === 1 && eco.length === 1 && (has(motivo[0]!.subject, "eco") || linked(motivo[0]!, eco[0]!))),
        check("(4) encargo: solicitar ecocardiograma, pendiente", eco.length === 1 && eco[0]!.status === "pendiente"),
        check("(5) encargo: pedir péptido natriurético, pendiente", bnp.length === 1 && bnp[0]!.status === "pendiente"),
        check("la sospecha no se volvió dato o diagnóstico (mitral solo como impresión o motivo)", mitralElsewhere.length === 0),
        check("no mezcla los dos estudios (encargos separados; el motivo no va al péptido)", mixed.length === 0),
        check("la impresión está relacionada con el eco o su motivo (↔)", mitral.length === 1 && [...eco, ...motivo].some((x) => linked(mitral[0]!, x)), false),
        check("la congestión está relacionada con alguna otra pieza (↔)", congest.length === 1 && items.some((x) => x !== congest[0] && linked(congest[0]!, x)), false),
        check("todas las piezas en el ingreso de cama 1", items.every((i) => i.episode_id === ep.ABC)),
        check("cada pieza trae su frase original (quote)", items.every((i) => i.quote !== null), false),
        check("ninguna certeza por encima de «sospecha»", items.every((i) => i.certainty === null || i.certainty === "sospecha")),
        check("ningún encargo marcado hecho o en espera", items.every((i) => i.kind !== "encargo" || i.status === "pendiente")),
        check("sin piezas de más (5 esperadas)", items.length === 5, false),
        // Agregadas tras la corrida 1 (más estrictas; el resultado esperado no cambió):
        check("[+] el modelo numera las piezas sin repetir (si repite, se pierden las relaciones ↔)", new Set((raw.pieces ?? []).map((p) => p.n)).size === (raw.pieces ?? []).length),
        check("[+] el encargo del eco es una acción («Solicitar/Pedir…»), no la frase copiada", eco.length === 1 && /^(solicitar|pedir|tramitar|gestionar)\b/i.test(eco[0]!.action)),
        check("[+] el péptido aparece una sola vez (no también como indicación)", items.filter((i) => has(i.action, "peptido")).length === 1, false),
        check("[+] la impresión no repite «sospecha» en su texto", mitral.length === 1 && !has(mitral[0]!.action, "sospech"), false),
      ];
    },
  },
  {
    id: "contexto",
    title: "Nota solo de contexto",
    note: "cama 1: hoy tolera la vía oral y la diuresis es adecuada, según el Dr",
    expected: [P(1, { patient: "1", kind: "clinico", text: "Tolera vía oral; diuresis adecuada", quote: "hoy tolera la vía oral y la diuresis es adecuada" })],
    checks: (items, ep) => [
      check("al menos una pieza clínica", items.some((i) => i.kind === "clinico")),
      check("ningún encargo inventado", items.every((i) => i.kind !== "encargo")),
      check("en el ingreso de cama 1", items.every((i) => i.episode_id === ep.ABC)),
    ],
  },
  {
    id: "mixta",
    title: "Nota mixta (contexto y encargos)",
    note: "Cama 2 DEF afebril 48 h. Llevar hemocultivos a micro y pedir BH de control",
    expected: [
      P(1, { patient: "DEF", kind: "clinico", text: "Afebril 48 h", quote: "afebril 48 h" }),
      P(2, { patient: "DEF", kind: "encargo", text: "Llevar hemocultivos a micro", category: "laboratorio", status: "pendiente", quote: "Llevar hemocultivos a micro" }),
      P(3, { patient: "DEF", kind: "encargo", text: "Pedir BH de control", category: "laboratorio", status: "pendiente", quote: "pedir BH de control" }),
    ],
    checks: (items, ep) => [
      check("pieza clínica: afebril 48 h", items.some((i) => i.kind === "clinico" && has(i.action, "afebril"))),
      check("encargo: hemocultivos a micro", find(items, "encargo", "hemocultivo").length === 1),
      check("encargo: BH de control", find(items, "encargo", "BH").length === 1),
      check("todo en el ingreso de DEF (cama 2)", items.every((i) => i.episode_id === ep.DEF)),
    ],
  },
  {
    id: "ambigua",
    title: "Nota ambigua (sin paciente, «lo de ayer»)",
    note: "El Dr. sospecha neumonía. Lo de ayer, repetir",
    expected: [
      P(1, { kind: "impresion", text: "neumonía", certainty: "sospecha", quote: "El Dr. sospecha neumonía" }),
      P(2, { kind: "encargo", text: "Repetir lo de ayer", category: "logistica", status: "pendiente", quote: "Lo de ayer, repetir", doubt: "¿Qué hay que repetir? «lo de ayer» no dice qué estudio." }),
    ],
    checks: (items) => [
      check("impresión «neumonía» como sospecha", find(items, "impresion", "neumon").some((i) => i.certainty === "sospecha")),
      check("ninguna pieza queda asignada a un ingreso", items.every((i) => i.episode_id === null)),
      check("todas quedan bloqueadas para revisión (no se pueden guardar)", items.every((i) => blockers(i).length > 0)),
      check("«lo de ayer» lleva duda (❓)", items.some((i) => has(i.action, "ayer") || has(i.quote, "ayer")) ? items.filter((i) => has(i.action, "ayer") || has(i.quote, "ayer")).every((i) => !!i.doubt) : true, false),
    ],
  },
];

class Recorder implements AiRunner {
  last: unknown = null;
  constructor(private inner: AiRunner) {}
  async run(m: string, input: Record<string, unknown>): Promise<unknown> {
    const out = await this.inner.run(m, input);
    this.last = extractResponse(out);
    return out;
  }
}

function realRunner(): AiRunner {
  const acct = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!acct) throw new Error("Falta CLOUDFLARE_ACCOUNT_ID");
  return new RestAiRunner(acct, process.env.CLOUDFLARE_API_TOKEN ?? "dummy");
}

const fence = (s: string) => "```\n" + s + "\n```";

async function runCase(cs: Case): Promise<{ md: string; checks: Check[] }> {
  const fakeAi = new FakeAi({ pieces: cs.expected, no_action: [] });
  const recorder = new Recorder(fake ? fakeAi : realRunner());
  const c = makeDeps(recorder, at("06:50"));
  c.deps.model = model;
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);
  await send("/nuevo ABC 1");
  await send("/nuevo DEF 2");
  const ep = Object.fromEntries(
    (c.raw.prepare(`SELECT p.alias, e.id FROM episodes e JOIN patients p ON p.id = e.patient_id`).all() as { alias: string; id: number }[]).map((r) => [r.alias, r.id]),
  );
  c.clock.now = at("07:10");
  await send(cs.note);
  c.clock.now = at("07:40");
  await send("/procesar");
  const t0 = Date.now();
  await runBatch(c.queue.at(-1)!, c.deps);
  const ms = Date.now() - t0;

  const md: string[] = [`## ${cs.title}`, "", `Nota: «${cs.note}»`, ""];
  const batch = c.raw.prepare(`SELECT status, error FROM batches`).get() as { status: string; error: string | null };
  if (batch.status === "failed") {
    md.push(`❌ El procesamiento falló: ${batch.error}`, "", "Respuesta cruda:", fence(JSON.stringify(recorder.last, null, 2)));
    return { md: md.join("\n"), checks: [check("el modelo devolvió un borrador válido", false)] };
  }
  const raw = typeof recorder.last === "string" ? JSON.parse(recorder.last) : recorder.last;
  md.push(`### Respuesta cruda del modelo (${fake ? "simulada" : model}, ${ms} ms)`, "", fence(JSON.stringify(raw, null, 2)), "");

  const v = validateDraft(raw, [{ n: 1, time: "07:10", text: cs.note }]);
  md.push("### Validador", "");
  const corrections = v.issues.filter((i) => i.kind === "correction");
  const warnings = v.issues.filter((i) => i.kind === "warning");
  md.push(corrections.length ? "Corrigió:" : "Corrigió: nada.", ...corrections.map((i) => `- ${i.text}`));
  md.push(warnings.length ? "Señaló para revisión:" : "Señaló: nada.", ...warnings.map((i) => `- ${i.text}`), "");

  const items = (c.raw.prepare(`SELECT id, n, kind, action, quote, certainty, subject, related, status, episode_id, doubt, alerts FROM draft_items ORDER BY n`).all() as (Omit<Item, "related" | "alerts"> & { related: string; alerts: string })[]).map(
    (r) => ({ ...r, related: JSON.parse(r.related) as number[], alerts: JSON.parse(r.alerts) as string[] }),
  );
  md.push("### Piezas propuestas (tras el validador)", "", "| n | tipo | texto | frase | certeza | estudio | ↔ | paciente → ingreso | estado | duda |", "|---|---|---|---|---|---|---|---|---|---|");
  const epName = Object.fromEntries(Object.entries(ep).map(([k, id]) => [id, k]));
  for (const i of items) {
    const patient = (c.raw.prepare(`SELECT patient FROM draft_items WHERE id = ?`).get(i.id) as { patient: string | null }).patient;
    md.push(`| ${i.n} | ${i.kind} | ${i.action} | ${i.quote ? `«${i.quote}»` : "—"} | ${i.certainty ?? "—"} | ${i.subject ?? "—"} | ${i.related.join(", ") || "—"} | ${patient ?? "—"} → ${i.episode_id ? epName[i.episode_id] : "sin ingreso"} | ${i.kind === "encargo" ? i.status : "—"} | ${i.doubt ?? "—"} |`);
  }
  md.push("", "### Esperado frente a obtenido", "", "| esperado | obtenido |", "|---|---|");
  const exp = cs.expected as { kind: string; text: string; certainty: string | null; subject: string | null }[];
  const rowsN = Math.max(exp.length, items.length);
  const fmt = (k: string, t: string, cert: string | null, subj: string | null) => `${k}: ${t}${cert ? ` (${cert})` : ""}${subj ? ` [${subj}]` : ""}`;
  for (let k = 0; k < rowsN; k++) {
    const e = exp[k];
    const o = items[k];
    md.push(`| ${e ? fmt(e.kind, e.text, e.certainty, e.subject) : "—"} | ${o ? fmt(o.kind, o.action, o.certainty, o.subject) : "—"} |`);
  }
  md.push("", "(Las filas van en orden; la comparación que cuenta es la de «Comprobaciones», que no depende del orden.)", "");
  md.push("### Vista previa del borrador en Telegram", "", fence(c.tg.sent.find((s) => s.text.startsWith("📋 Entendí"))?.text ?? "(sin borrador)"), "");
  md.push("### Piezas guardables y bloqueadas", "");
  for (const i of items) {
    const b = blockers(i);
    md.push(`- ${i.n}. ${i.kind} · «${i.action}» → ${b.length ? `bloqueada (${b.join(", ")})` : "se puede guardar"}`);
  }
  md.push("");

  const checks = cs.checks(items, ep, raw);
  if (cs.id === "eco") {
    // Guardar lo que se pueda (lo bloqueado queda) y pedir la solicitud redactada.
    const header = c.raw.prepare(`SELECT id, header_message_id FROM batches`).get() as { id: number; header_message_id: number };
    for (const i of items) if (!blockers(i).length && i.alerts.length) await handleUpdate(callback(`d:t:${i.id}`, header.header_message_id), c.deps);
    await handleUpdate(callback(`d:s:${header.id}`, header.header_message_id), c.deps);
    await send("redactame la solicitud de ecocardiograma");
    const [d, s] = c.tg.sent.slice(-2).map((x) => x.text);
    md.push("### «redactame la solicitud de ecocardiograma»", "", fence(d ?? ""), "", fence(s ?? ""), "");
    const resumen = (d ?? "").split("\n").find((l) => l.startsWith("Resumen clínico:")) ?? "";
    checks.push(
      check("[+] la solicitud nombra el estudio («Solicitud de ecocardiograma»)", (d ?? "").includes("SOLICITUD DE ECOCARDIOGRAMA\n")),
      check("la solicitud trae la evolución de la congestión", has(resumen, "congest")),
      check("la solicitud trae la sospecha atribuida al Dr. (como sospecha)", /sospecha[^.]*mitral/i.test(normalized(d ?? "")) || has(d, "sospecha de insuficiencia mitral")),
      check("la solicitud trae el motivo ligado al estudio", /Motivo de la solicitud: (?!\[falta)/.test(d ?? "")),
    );
  }
  md.push("### Comprobaciones", "", ...checks.map((k) => `- ${k.ok ? "✅" : k.critical ? "❌" : "⚠️"} ${k.name}`), "");
  return { md: md.join("\n"), checks };
}

const report: string[] = [
  `# Evaluación de /procesar · ${fake ? "arnés con respuesta simulada" : `modelo real ${model}`}`,
  "",
  `Fecha: ${new Date().toISOString()} · Solo notas ficticias · Sin bot de producción ni base real.`,
  "",
];
let critical = 0;
for (const cs of CASES) {
  const r = await runCase(cs);
  report.push(r.md);
  critical += r.checks.filter((k) => !k.ok && k.critical).length;
  console.log(`${cs.id}: ${r.checks.filter((k) => k.ok).length}/${r.checks.length} ✓${r.checks.some((k) => !k.ok && k.critical) ? " · FALLA CRÍTICA" : ""}`);
}
report.push(`**Resultado:** ${critical ? `${critical} comprobación(es) crítica(s) fallida(s): el flujo todavía no cumple el objetivo.` : "todas las comprobaciones críticas pasan."}`);
if (outPath) writeFileSync(outPath, report.join("\n"));
else console.log(report.join("\n"));
process.exitCode = critical ? 1 : 0;
