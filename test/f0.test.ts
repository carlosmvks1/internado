/**
 * F0 · Seguridad de identificación y mensajes completos (docs/investigacion-ux/F0.md).
 * Reproduce el /ronda de las capturas del 14/12: 6 pacientes activos y tareas de prueba anotadas
 * solo con número de cama. Datos ficticios.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Reminder, Task } from "../src/db";
import type { EpisodeView } from "../src/patients";
import { taskTitle, taskWho } from "../src/patients";
import { reminderView } from "../src/reminders";
import { buildRonda, fitLines, rondaKeyboard, rondaText, rondaView, TASK_BUTTONS_PER_PAGE, type RondaInput } from "../src/ronda";
import { boardView, fichaText } from "../src/board";

const TZ = "America/Tegucigalpa";
const NOW = new Date("2026-12-14T17:45:00Z"); // 11:45 en Honduras

let nextId = 1;
const T = (x: Partial<Task>): Task => ({
  id: nextId++, episode_id: null, patient_label: null, chat_id: 42, depends_on: null, created_at: "2026-12-14T15:44:00Z",
  updated_at: "2026-12-14T15:44:00Z", completed_at: null, notes: [], patient: null, category: "logistica", action: "Tarea",
  status: "pendiente", priority: "normal" as Task["priority"], due_time: null, due_kind: null, due_text: null, due_at: null, ...x,
});
const E = (id: number, alias: string, bed: string): EpisodeView =>
  ({ id, alias, bed, status: "activo", chat_id: 42, patient_id: id, service: null, ward: null, age: null, weight: null, bsa: null,
     admitted_on: null, diagnoses: null, opened_at: "2026-12-12T12:00:00Z", discharged_at: null, updated_at: "", sex: null, background: null }) as EpisodeView;
const input = (x: Partial<RondaInput>): RondaInput => ({
  now: NOW, timeZone: TZ, episodes: [], tasks: [], doneToday: 0, followups: new Map(), waitingSince: new Map(), draftUndecided: 0, inbox: 0, ...x,
});
const label = (e: EpisodeView) => `${e.alias} · cama ${e.bed}`;

/** El escenario de las capturas: 6 activos, tareas reales y 24 de prueba sin vincular (07/12–13/12). */
function capturas() {
  const eps = [E(1, "JRM", "1"), E(2, "MLC", "2"), E(3, "ARP", "3"), E(4, "CEV", "4"), E(5, "RAM", "5"), E(6, "DSG", "6")];
  const on = (i: number, x: Partial<Task>) => T({ episode_id: eps[i]!.id, patient: String(i + 1), patient_label: label(eps[i]!), ...x });
  const tasks: Task[] = [
    on(0, { action: "Ajustar esquema de insulina con el residente", due_time: "12:00", due_kind: "antes_de", due_at: "2026-12-14T18:00:00Z" }),
    on(0, { action: "Solicitar Rx de tórax de control", due_time: "09:00", due_kind: "antes_de", due_at: "2026-12-15T15:00:00Z" }),
    on(0, { action: "Reportar resultado de hemocultivos x2 del 12/12", status: "en_espera" }),
    on(1, { action: "ECG de control", due_time: "08:00", due_kind: "antes_de", due_at: "2026-12-14T14:00:00Z" }),
    on(1, { action: "Control de potasio sérico", due_time: "14:00", due_kind: "a_las", due_at: "2026-12-14T20:00:00Z" }),
    on(1, { action: "Solicitar interconsulta a Nefrología" }),
    on(2, { action: "Hemoglobina de control", due_time: "16:00", due_kind: "a_las", due_at: "2026-12-14T22:00:00Z" }),
    on(2, { action: "Reservar 2 unidades de glóbulos rojos cruzadas" }),
    on(2, { action: "Endoscopia digestiva alta: confirmar hora con Gastroenterología", status: "en_espera" }),
    on(3, { action: "Registrar peso y balance hídrico de 24 h", due_time: "10:30", due_kind: "antes_de", due_at: "2026-12-14T16:30:00Z" }),
    on(3, { action: "Ecocardiograma transtorácico: pendiente de cupo", status: "en_espera" }),
    on(4, { action: "USG renal", due_time: "13:00", due_kind: "antes_de", due_at: "2026-12-14T19:00:00Z" }),
    on(4, { action: "Valorar paso a vía oral si cumple 48 h afebril", due_time: "08:00", due_kind: "a_las", due_at: "2026-12-15T14:00:00Z" }),
    on(4, { action: "Reportar urocultivo y antibiograma", status: "en_espera" }),
    on(5, { action: "Sodio sérico de control", due_time: "12:00", due_kind: "a_las", due_at: "2026-12-14T18:00:00Z" }),
    on(5, { action: "Solicitar TSH y cortisol AM" }),
  ];
  const old = (bed: string, action: string, day: string, x: Partial<Task> = {}) =>
    T({ patient: `Cama ${bed}`, action, created_at: `2026-12-${day}T06:00:00Z`, ...x });
  tasks.push(
    old("1", "reclamar hemograma", "07", { due_time: "00:30", due_kind: "antes_de", due_at: "2026-12-07T06:30:00Z" }),
    old("2", "conseguir ECG", "07", { due_time: "00:35", due_kind: "antes_de", due_at: "2026-12-07T06:35:00Z" }),
    old("1", "IC inmunología", "08", { due_time: "08:20", due_kind: "a_las", due_at: "2026-12-08T14:20:00Z" }),
    old("2", "lipasa", "12", { due_time: "08:34", due_kind: "a_las", due_at: "2026-12-12T14:34:00Z" }),
    old("1", "troponinas", "12", { due_time: "08:35", due_kind: "a_las", due_at: "2026-12-12T14:35:00Z" }),
    old("7", "verificar ultrasonido", "13", { status: "en_espera" }),
    ...["hemograma", "CD4", "hemocultivo", "IC con infecto", "revisar resultado de hemocultivos", "solicitar Complemento C3 y C5a", "solicitar ANA y ANCA"].map((a) => old("1", a, "08")),
    ...["IC cardio", "solicitar hemograma", "solicitar creatinina", "IC cardiología"].map((a) => old("2", a, "09")),
    old("3", "interconsulta a Cardiología", "09"), old("5", "reclamar resultado de TAC", "09"), old("7", "actualizar evolución", "10"),
    old("9", "preparar documentación de alta", "10"), old("9", "planificar egreso", "10"), old("4", "actualizar evolución", "10"),
    old("5", "verificar respuesta de interconsulta a Cardiología", "11"),
  );
  return { eps, tasks };
}

test("F0-1 · /ronda: una tarea sin vincular nunca aparece con el formato de un paciente activo", () => {
  const { eps, tasks } = capturas();
  const m = buildRonda(input({ episodes: eps, tasks }));
  const text = rondaText(m);
  // El fallo de las capturas: «17. Cama 1 · reclamar hemograma» junto a «1. Cama 1 · JRM · …».
  for (const line of text.split("\n")) {
    const hit = /^\d+\. (?:⚠️ )?Cama \d+ · (.+)$/.exec(line);
    if (!hit) continue;
    assert.match(line, /^\d+\. Cama \d+ · (JRM|MLC|ARP|CEV|RAM|DSG) · /, `línea ambigua: ${line}`);
  }
  assert.match(text, /^\d+\. ⚠️ Sin vincular «Cama 1» · anotada 07\/12 · reclamar hemograma$/m);
  assert.match(text, /^\d+\. ⚠️ Sin vincular «Cama 7» · anotada 13\/12 · verificar ultrasonido$/m);
  // Las vencidas de hace días siguen visibles (F0 no las mueve ni las oculta).
  assert.equal(m.summary.overdue, 7);
  assert.match(text, /reclamar hemograma\n\s+🔴 vencida · era antes de las 00:30 · 07\/12/);
});

test("F0-2 · mismo nombre del paciente en tablero, ficha de tarea y recordatorios", async () => {
  const linked = T({ episode_id: 1, patient: "1", patient_label: "JRM · cama 1", action: "Ajustar esquema de insulina con el residente", due_time: "12:00", due_kind: "antes_de", due_at: "2026-12-14T18:00:00Z" });
  const unlinked = T({ patient: "Cama 1", action: "reclamar hemograma", due_time: "12:30", due_kind: "antes_de", due_at: "2026-12-14T18:30:00Z" });
  const general = T({ action: "Entregar hoja de censo" });
  assert.equal(taskWho(linked), "JRM · cama 1");
  assert.equal(taskWho(unlinked), "⚠️ Sin vincular «Cama 1»");
  assert.equal(taskWho(general), null);
  assert.equal(taskTitle(unlinked), "⚠️ Sin vincular «Cama 1» · reclamar hemograma");

  const ctx = { now: NOW, timeZone: TZ };
  const board = boardView({ ref: { view: "t", page: 1 }, tasks: [linked, unlinked, general], followups: new Map(), counts: { pending: 3, waiting: 0, done: 0 } }, ctx).text;
  assert.match(board, /JRM · cama 1 · Ajustar esquema de insulina con el residente/);
  assert.match(board, /⚠️ Sin vincular «Cama 1» · reclamar hemograma/);
  assert.ok(!/^\d+\. Cama 1 · /m.test(board));
  assert.match(fichaText({ task: unlinked } as never, ctx), /^🛏 ⚠️ Sin vincular «Cama 1»\nreclamar hemograma/);

  const deps = { config: { timeZone: TZ }, now: () => NOW, repo: { waitingSince: async () => null } } as never;
  const r = { id: 1, task_id: unlinked.id, kind: "due", anchor: unlinked.due_at, fire_at: "2026-12-14T18:15:00Z", created_at: "2026-12-14T15:00:00Z", original_fire_at: null } as unknown as Reminder;
  assert.match((await reminderView(r, unlinked, deps)).text, /^⏰ En 45 min · ⚠️ Sin vincular «Cama 1» · reclamar hemograma/);
  assert.match((await reminderView({ ...r, task_id: linked.id } as Reminder, linked, deps)).text, /JRM · cama 1 · Ajustar esquema de insulina con el residente/);
});

test("F0-3 · el mensaje se recorta por líneas completas y dice qué falta", () => {
  const { eps, tasks } = capturas();
  // Más tareas largas para forzar el recorte, como con 60 abiertas.
  for (let k = 0; k < 20; k++) tasks.push(T({ episode_id: eps[k % 6]!.id, patient_label: label(eps[k % 6]!), action: `Reclamar resultado pendiente número ${k + 1} del laboratorio central` }));
  const m = buildRonda(input({ episodes: eps, tasks }));
  const full = rondaText(m, true);
  const v = rondaView(m);
  assert.ok(full.length > 3800, "el escenario tiene que exceder el límite");
  assert.ok(v.text.length <= 3800, String(v.text.length));
  const fullLines = new Set(full.split("\n"));
  const [body, footer] = v.text.split("\n\n✂️ ");
  for (const line of body!.split("\n")) assert.ok(fullLines.has(line), `línea cortada: «${line}»`);
  assert.match(`✂️ ${footer}`, /^✂️ No entra todo en un mensaje: faltan \d+ líneas desde la tarea \d+\.\nLas \d+ tareas tienen su número en los botones \(◀ ▶ cambian de página\); la lista completa está en \/pendientes\.$/);
});

test("F0-4 · fitLines no separa una tarea de su línea de plazo", () => {
  const { eps, tasks } = capturas();
  const m = buildRonda(input({ episodes: eps, tasks }));
  const text = rondaText(m);
  for (let max = 600; max < text.length; max += 137) {
    const out = fitLines(text, max, m).split("\n\n✂️ ")[0]!.split("\n");
    const last = out.at(-1)!;
    const idx = text.split("\n").indexOf(last);
    const next = text.split("\n")[idx + 1];
    assert.ok(next === undefined || !/^\s{3}(🔴|⏰|🕐|desde|sin seguimiento|🔔)/.test(next), `quedó separada en ${max}: «${last}» / «${next}»`);
  }
});

test("F0-5 · todas las tareas tienen botón: páginas de 30 con ◀ ▶", () => {
  const { eps, tasks } = capturas();
  const m = buildRonda(input({ episodes: eps, tasks }));
  const total = m.summary.pending + m.summary.waiting;
  assert.equal(total, 40); // 16 de los 6 pacientes + 24 de prueba sin vincular
  const numbers = (page: number) => rondaKeyboard(m, undefined, page).flat().filter((b) => /^\d+$/.test(b.text)).map((b) => Number(b.text));
  const p1 = numbers(1), p2 = numbers(2);
  assert.equal(p1.length, TASK_BUTTONS_PER_PAGE);
  assert.deepEqual([...p1, ...p2], Array.from({ length: 40 }, (_, i) => i + 1));
  const nav1 = rondaKeyboard(m, undefined, 1).find((row) => row.some((b) => b.callback_data === "v:r:2"))!;
  assert.deepEqual(nav1.map((b) => b.text), ["·", "1–30 de 40", "31–40 ▶"]);
  const kb2 = rondaKeyboard(m, undefined, 2);
  assert.ok(kb2.flat().some((b) => b.callback_data === "v:r:1" && b.text === "◀ 1–30"));
  // Desde la página 2, la ficha de la tarea vuelve a la página 2.
  assert.ok(kb2.flat().filter((b) => /^\d+$/.test(b.text)).every((b) => b.callback_data!.endsWith(":r2")));
  assert.ok(kb2.flat().some((b) => b.callback_data === "v:r:2" && b.text === "🔄 Actualizar"));
  // Con pocas tareas, ni páginas ni flechas.
  const small = buildRonda(input({ episodes: eps.slice(0, 1), tasks: tasks.slice(0, 3) }));
  assert.ok(!rondaKeyboard(small).flat().some((b) => /▶|◀/.test(b.text)));
});

test("F0-6 · el modo compacto nombra las tareas que no lista, por número", () => {
  const { eps, tasks } = capturas();
  const m = buildRonda(input({ episodes: eps, tasks }));
  const text = rondaText(m, true);
  const p2 = m.patients.find((p) => p.alias === "MLC")!;
  const hidden = p2.pending.slice(2).map((r) => r.n);
  assert.ok(hidden.length > 0);
  assert.match(text, new RegExp(`… y ${hidden.length} más: ${hidden.join(", ")} \\(tocá su número abajo\\)`));
});
