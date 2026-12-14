/**
 * v0.6 · Demostración de una jornada con seis pacientes ficticios, de punta a punta, con el código
 * real del bot: captura de notas → /procesar (IA SIMULADA: respuesta fija, sin llamadas ni costo) →
 * borrador → Guardar → /ronda → completar, poner en espera, seguimiento → /ronda actualizada →
 * egreso y cama reutilizada → /ronda.
 *
 * Telegram y D1 son los dobles de prueba (test/helpers.ts). Lo que se imprime es exactamente lo que
 * el código envía o edita. Uso: npx tsx scripts/demo-ronda.ts > docs/demo/jornada-v0.6.md
 */
import { handleUpdate } from "../src/bot";
import { runBatch } from "../src/process";
import type { Keyboard } from "../src/telegram";
import { FakeAi, callback, makeDeps, textUpdate } from "../test/helpers";

const P = (n: number, x: Record<string, unknown>) => ({
  n, patient: null, kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [n], doubt: null, ...x,
});

// Notas del pase (todas ficticias). Una por paciente y una general.
const NOTES = [
  "Cama 1 ABC: neumonía en tratamiento, afebril. Tomar hemocultivo #2 antes de las 10. Reclamar Rx de tórax en radiología",
  "Cama 2 DEF: creatinina 2.1 ayer, hoy 1.6. Pedir USG renal. IC a nefrología",
  "Cama 3 GHI: furosemida 40 mg IV c/12h. Conseguir furosemida en farmacia antes de las 9",
  "Cama 4 JKL: posible IVU, tomar EGO y urocultivo",
  "Cama 5 MNO: estable, egreso hoy. Llevar resumen de egreso a archivo",
  "Cama 6 PQR: glucometría c/6h, avisar a R1 si glucometría mayor de 250",
  "Preparar caso clínico para la sesión de las 14:00",
];

// Lo que devolvería el modelo (simulado). Cada pieza cita su nota.
const PIECES = [
  P(1, { patient: "ABC", kind: "clinico", text: "Afebril", quote: "afebril" }),
  P(1, { patient: "ABC", text: "Tomar hemocultivo #2", quote: "Tomar hemocultivo #2 antes de las 10", due_time: "10:00", due_kind: "antes_de", category: "laboratorio" }),
  P(1, { patient: "ABC", text: "Reclamar Rx de tórax en radiología", quote: "Reclamar Rx de tórax en radiología", category: "imagen" }),
  P(2, { patient: "DEF", kind: "resultado", text: "Creatinina 2.1 ayer, hoy 1.6", quote: "creatinina 2.1 ayer, hoy 1.6" }),
  P(2, { patient: "DEF", text: "Solicitar USG renal", quote: "Pedir USG renal", category: "imagen" }),
  P(2, { patient: "DEF", text: "Solicitar IC a nefrología", quote: "IC a nefrología", category: "interconsulta" }),
  P(3, { patient: "GHI", kind: "indicacion", text: "Furosemida 40 mg IV c/12h", quote: "furosemida 40 mg IV c/12h" }),
  P(3, { patient: "GHI", text: "Conseguir furosemida en farmacia", quote: "Conseguir furosemida en farmacia antes de las 9", due_time: "09:00", due_kind: "antes_de" }),
  P(4, { patient: "JKL", kind: "impresion", text: "IVU", certainty: "sospecha", quote: "posible IVU" }),
  P(4, { patient: "JKL", text: "Tomar EGO", quote: "tomar EGO", category: "laboratorio" }),
  P(4, { patient: "JKL", text: "Tomar urocultivo", quote: "urocultivo", category: "laboratorio" }),
  P(5, { patient: "MNO", kind: "clinico", text: "Estable", quote: "estable" }),
  P(5, { patient: "MNO", text: "Llevar resumen de egreso a archivo", quote: "Llevar resumen de egreso a archivo" }),
  P(6, { patient: "PQR", kind: "indicacion", text: "Glucometría c/6h", quote: "glucometría c/6h" }),
  P(6, { patient: "PQR", text: "Avisar a R1 si glucometría mayor de 250", quote: "avisar a R1 si glucometría mayor de 250", category: "comunicacion" }),
  P(7, { text: "Preparar caso clínico para la sesión", quote: "Preparar caso clínico para la sesión de las 14:00", due_time: "14:00", due_kind: "antes_de", category: "academico" }),
].map((p, i) => ({ ...p, n: i + 1 }));

const ai = new FakeAi({ pieces: PIECES, no_action: [] });
// Lunes 15-02-2027 en Tegucigalpa (UTC−6). 06:45 local = 12:45 UTC.
const c = makeDeps(ai, new Date("2027-02-15T12:45:00Z"));
const out: string[] = [];
const local = () =>
  new Intl.DateTimeFormat("es-HN", { timeZone: "America/Tegucigalpa", hour: "2-digit", minute: "2-digit", hour12: false }).format(c.clock.now);
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  c.clock.now = new Date(Date.UTC(2027, 1, 15, h! + 6, m!));
};
const kb = (k?: Keyboard) => (k?.length ? `\n\n${k.map((row) => row.map((b) => `[${b.text}]`).join(" ")).join("\n")}` : "");
let seenSent = 0;
let seenEdits = 0;
let lastKeyboard: Keyboard = [];
/** Lo que el bot mostró desde la última vez: mensajes nuevos y ediciones, tal cual. */
function screens(): string[] {
  const s = c.tg.sent.slice(seenSent).map((m) => {
    lastKeyboard = m.opts?.keyboard ?? lastKeyboard;
    return `${m.text}${kb(m.opts?.keyboard)}`;
  });
  const e = c.tg.edits.slice(seenEdits).map((m) => {
    lastKeyboard = m.keyboard ?? lastKeyboard;
    return `${m.text}${kb(m.keyboard)}`;
  });
  seenSent = c.tg.sent.length;
  seenEdits = c.tg.edits.length;
  return [...s, ...e];
}
function log(title: string) {
  const ss = screens();
  out.push(`### ${local()} · ${title}`, "");
  for (const s of ss) out.push("```text", s, "```", "");
}
const say = async (t: string, title?: string) => {
  await handleUpdate(textUpdate(t, c.clock.now), c.deps);
  if (title) log(title);
};
const press = async (data: string, title: string) => {
  await handleUpdate(callback(data, 500), c.deps);
  log(title);
};
/** callback_data del botón con ese texto en la última pantalla. */
function button(label: RegExp): string {
  const b = lastKeyboard.flat().find((x) => label.test(x.text));
  if (!b) throw new Error(`No hay botón ${label} en: ${lastKeyboard.flat().map((x) => x.text).join(" | ")}`);
  return b.callback_data;
}
/** Botón con el número de una tarea en /ronda, buscando la línea por su texto. */
async function taskNumber(action: RegExp): Promise<string> {
  const ronda = [...c.tg.edits.map((e) => e.text), ...c.tg.sent.map((s) => s.text)].reverse().find((t) => t.startsWith("🩺 Ronda") || t.includes("\n🩺 Ronda"))!;
  const line = ronda.split("\n").find((l) => /^\s*\d+\. /.test(l) && action.test(l));
  if (!line) throw new Error(`No encuentro ${action} en /ronda`);
  return button(new RegExp(`^${/(\d+)\./.exec(line)![1]}$`));
}

out.push(
  "# Demostración · una jornada con /ronda (v0.6)",
  "",
  "Salida real del código (`scripts/demo-ronda.ts`) con Telegram y la base simulados. La IA está",
  "**simulada**: `/procesar` recibe una respuesta fija, sin llamadas al modelo ni costo. Seis pacientes",
  "ficticios. Lunes 15-02-2027, hora de Honduras. Los botones se muestran como `[texto]`.",
  "",
);

at("06:30");
await say("/pase", "Abrir la jornada");
await say("/nuevo ABC 1", "Ingresar al primer paciente (/nuevo ABC 1)");
for (const [i, p] of ["DEF", "GHI", "JKL", "MNO", "PQR"].entries()) await say(`/nuevo ${p} ${i + 2}`);
screens();
out.push("_(Los otros cinco ingresos, /nuevo DEF 2 … /nuevo PQR 6, muestran la misma ficha.)_", "");
await say("/ronda", "/ronda antes del pase: pacientes sin pendientes");

at("06:50");
for (const n of NOTES) {
  await say(n);
  c.clock.now = new Date(c.clock.now.getTime() + 6 * 60_000);
}
log("Notas del pase (cada una recibe 👍; no hay respuesta en texto)");

at("07:45");
await say("/procesar");
log("/procesar");
await runBatch(c.queue.at(-1)!, c.deps);
log("Borrador (IA simulada)");
const batch = c.queue.at(-1)!;
const general = (await c.deps.repo.listItems(batch)).find((i) => /caso clínico/.test(i.action))!;
await press(`i:k:${general.id}`, "La tarea sin paciente: elegir de quién es");
await press(`i:K:${general.id}:0`, "📋 Tarea general (la marca el usuario)");
// La pieza 14 quedó en revisión (el validador no pudo verificar que la frase no pierde el «>250» de la
// misma oración): el usuario la mira y decide.
await press(button(/Listo/), "⬅ Listo: de vuelta al borrador");
await press(button(/^14/), "Revisar la pieza 14 (⚠️)");
await press(button(/Mantener el texto propuesto/), "El usuario decide: mantener «Glucometría c/6h»");
await press(`d:s:${batch}`, "➕ Guardar");

at("07:55");
await say("/ronda", "/ronda al terminar el pase");

at("08:20");
await press(await taskNumber(/Conseguir furosemida/), "Abrir la tarea de farmacia desde /ronda");
await press(button(/Hecha/), "✓ Hecha → /ronda actualizada");

at("08:40");
await press(await taskNumber(/IC a nefrología/), "Abrir la IC a nefrología");
await press(button(/En espera/), "⏸ En espera (la IC fue aceptada; falta que nefrología la vea)");
await press(button(/2 h/), "🔔 Seguimiento en 2 h");
await press(await taskNumber(/USG renal/), "Abrir el USG renal");
await press(button(/En espera/), "⏸ En espera (radiología lo programó)");

at("10:20");
await say("/ronda", "/ronda a media mañana: el hemocultivo venció");

at("11:00");
await say("/paciente 5");
log("/paciente 5");
await press(button(/Egresar/), "🏁 Egresar");
await press(button(/Sí, egresar/), "Confirmar egreso");
await say("/nuevo STU 5", "Nuevo paciente en la cama 5 (cama reutilizada)");
await say("/ronda", "/ronda: STU no hereda el pendiente de MNO");

at("12:30");
await press(await taskNumber(/IC a nefrología/), "Respondió nefrología: abrir la IC");
await press(button(/Hecha/), "✓ Hecha → /ronda actualizada");

out.push("---", "", `Llamadas a la IA (simulada, sin costo) en toda la jornada: ${ai.calls}, solo en /procesar. /ronda no usa IA.`);
console.log(out.join("\n"));
