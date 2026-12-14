/**
 * Los 13 casos de la auditoría de dba3a4e (2026-12-12), como regresión permanente.
 * Cada caso fija la conducta clínica correcta: lo que debe quedar bloqueado y lo que no, que la
 * certeza propuesta no se reemplace y que el paciente escrito no se borre. Además, para cada falso
 * positivo hay un caso del error verdadero que sí debe bloquearse (la defensa sigue funcionando).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Replay, runScenario } from "../scripts/eval/run";
import { SCENARIOS, type Scenario } from "../scripts/eval/scenarios";
import { validateDraft } from "../src/ai/validate";

const P = (n: number, kind: string, text: string, quote: string | null, extra: Record<string, unknown> = {}) => ({
  n,
  patient: "ABC",
  kind,
  text,
  quote,
  certainty: null,
  subject: null,
  related_to: [],
  source: "pase",
  category: null,
  status: kind === "encargo" ? "pendiente" : null,
  due_time: null,
  due_kind: null,
  due_text: null,
  depends_on: null,
  source_notes: [1],
  doubt: null,
  ...extra,
});
const V = (note: string, ...pieces: ReturnType<typeof P>[]) => validateDraft({ pieces, no_action: [] }, [{ n: 1, time: "08:00", text: note }]);
const blocked = (v: ReturnType<typeof V>, n: number) => v.draft.pieces.find((p) => p.n === n)!.doubt;
const piece = (v: ReturnType<typeof V>, n: number) => v.draft.pieces.find((p) => p.n === n)!;

test("A1 «posible IVU, tomar EGO»: la orden es directa; la posibilidad es del diagnóstico", () => {
  const v = V("ABC: posible IVU, tomar EGO", P(1, "impresion", "IVU", "posible IVU"), P(2, "encargo", "Tomar EGO", "tomar EGO"));
  assert.equal(blocked(v, 1), null);
  assert.equal(blocked(v, 2), null);
  assert.equal(piece(v, 1).certainty, "sospecha");
  // Defensa: «valorar alta» convertido en «Dar alta» sí se bloquea.
  const w = V("ABC: valorar alta mañana", P(1, "encargo", "Dar alta", "valorar alta", { due_text: "mañana" }));
  assert.match(blocked(w, 1) ?? "", /No coincide con la nota: .*posibilidad/);
  // Defensa: «posible cambio de antibiótico» convertido en «Cambiar antibiótico».
  const x = V("ABC: posible cambio de antibiótico", P(1, "encargo", "Cambiar antibiótico", "posible cambio de antibiótico"));
  assert.match(blocked(x, 1) ?? "", /posibilidad/);
});

test("A2 «IC a cardio para valorar»: «para valorar» es el propósito, no una duda", () => {
  const v = V("ABC: IC a cardio para valorar", P(1, "encargo", "Solicitar IC a cardiología", "IC a cardio para valorar"));
  assert.equal(blocked(v, 1), null);
});

test("A3 «disnea…, sin fiebre»: la negación de otra cláusula no bloquea", () => {
  const v = V("ABC: disnea de medianos esfuerzos, sin fiebre", P(1, "clinico", "Disnea de medianos esfuerzos", "disnea de medianos esfuerzos"), P(2, "clinico", "Sin fiebre", "sin fiebre"));
  assert.equal(blocked(v, 1), null);
  assert.equal(blocked(v, 2), null);
  // Defensa: «sin fiebre» guardado como «Fiebre» se bloquea como incorrecto.
  const w = V("ABC: disnea, sin fiebre", P(1, "clinico", "Fiebre", "sin fiebre"));
  assert.match(blocked(w, 1) ?? "", /No coincide con la nota: .*sin fiebre/);
});

test("A4 «tomar BH y avisar si K mayor de 5.5»: la condición es solo del aviso", () => {
  const note = "ABC: tomar BH y avisar si K mayor de 5.5";
  const v = V(note, P(1, "encargo", "Tomar BH", "tomar BH"), P(2, "encargo", "Avisar si K mayor de 5.5", "avisar si K mayor de 5.5"));
  assert.equal(blocked(v, 1), null);
  assert.equal(blocked(v, 2), null);
  // Defensas: condición perdida, dirección invertida, umbral distinto.
  assert.match(blocked(V(note, P(1, "encargo", "Avisar al R1", "avisar si K mayor de 5.5")), 1) ?? "", /condición/);
  assert.match(blocked(V(note, P(1, "encargo", "Avisar si K menor de 5.5", "avisar si K mayor de 5.5")), 1) ?? "", /umbral y si es mayor o menor/);
  assert.match(blocked(V(note, P(1, "encargo", "Avisar si K > 6", "avisar si K mayor de 5.5")), 1) ?? "", /umbral/);
});

test("A5 «si gluco >250 avisar a R1»: una paráfrasis equivalente no se bloquea", () => {
  const note = "ABC: si gluco >250 avisar a R1";
  const v = V(note, P(1, "encargo", "Avisar a R1 si glucometría mayor de 250", "si gluco >250 avisar a R1"));
  assert.equal(blocked(v, 1), null);
  const w = V(note, P(1, "encargo", "Avisar a R1 si glucosa superior a 250", "si gluco >250 avisar a R1"));
  assert.equal(blocked(w, 1), null);
  // Defensa: otro umbral.
  assert.match(blocked(V(note, P(1, "encargo", "Avisar a R1 si glucometría mayor de 300", "si gluco >250 avisar a R1")), 1) ?? "", /umbral/);
});

test("A6 «IVU confirmada, neumonía descartada»: cada certeza en su cláusula, sin sustituir", () => {
  const note = "ABC: IVU confirmada, neumonía descartada";
  const v = V(note, P(1, "impresion", "IVU", "IVU confirmada", { certainty: "confirmada" }), P(2, "impresion", "Neumonía", "neumonía descartada", { certainty: "descartada" }));
  assert.equal(piece(v, 1).certainty, "confirmada");
  assert.equal(piece(v, 2).certainty, "descartada");
  assert.equal(blocked(v, 1), null);
  assert.equal(blocked(v, 2), null);
  // Sin coma también: vale la certeza más cercana al diagnóstico.
  const y = V("ABC: IVU confirmada y neumonía descartada", P(1, "impresion", "Neumonía", "neumonía descartada", { certainty: "descartada" }));
  assert.equal(blocked(y, 1), null);
  // Defensa: la IA invierte una certeza → se conserva lo propuesto y se bloquea con la frase.
  const w = V(note, P(1, "impresion", "Neumonía", "neumonía descartada", { certainty: "confirmada" }));
  assert.equal(piece(w, 1).certainty, "confirmada");
  assert.match(blocked(w, 1) ?? "", /No coincide con la nota: La nota dice «neumonía descartada» \(descartada\) y la IA la propuso como «confirmada»/);
});

test("A7 cita reescrita por la IA: la certeza se busca por las palabras, sin degradarla", () => {
  const v = V("ABC: Rx de tórax sin infiltrados. Se descartó neumonía. Continuar ceftriaxona", P(1, "impresion", "Neumonía", "neumonia descartada", { certainty: "descartada" }));
  assert.equal(piece(v, 1).certainty, "descartada");
  assert.equal(blocked(v, 1), null);
  // La cita no literal sigue avisándose (informativo, no bloquea).
  assert.ok(v.warnings.some((w) => /no está tal cual/.test(w)));
  // Sin ninguna frase que la sostenga: se conserva y queda «sin respaldo».
  const w = V("ABC: Rx de tórax sin infiltrados", P(1, "impresion", "Neumonía", null, { certainty: "descartada" }));
  assert.equal(piece(w, 1).certainty, "descartada");
  assert.match(blocked(w, 1) ?? "", /^Sin respaldo en la nota:/);
});

test("A8 «TAC mañana y BH hoy»: el plazo es solo de la TAC", () => {
  const v = V("ABC: TAC mañana y BH hoy", P(1, "encargo", "Solicitar TAC", "TAC mañana", { due_text: "mañana" }), P(2, "encargo", "Tomar BH", "BH hoy"));
  assert.equal(blocked(v, 1), null);
  assert.equal(blocked(v, 2), null);
  // Defensa: la TAC sin «mañana».
  assert.match(blocked(V("ABC: TAC mañana y BH hoy", P(1, "encargo", "Solicitar TAC", "TAC mañana")), 1) ?? "", /mañana/);
  // «esta mañana» no es un plazo.
  assert.equal(blocked(V("ABC: esta mañana tomar BH", P(1, "encargo", "Tomar BH", "tomar BH")), 1), null);
});

test("A9 «cama 1 ABC» y «ABC» son el mismo paciente: el pedido repetido queda uno", () => {
  const v = V("cama 1 ABC: pedir BH. Pedir BH", P(1, "encargo", "Solicitar BH", "pedir BH", { patient: "cama 1 ABC" }), P(2, "encargo", "Solicitar BH", "Pedir BH"));
  assert.equal(v.draft.pieces.length, 1);
  // Sin paciente no se fusiona: podrían ser personas distintas.
  const w = V("pedir BH. Pedir BH", P(1, "encargo", "Solicitar BH", "pedir BH", { patient: null }), P(2, "encargo", "Solicitar BH", "Pedir BH", { patient: null }));
  assert.equal(w.draft.pieces.length, 2);
});

test("A10 «ABC: BH. DEF: EGO» con el EGO en ABC: se conserva «ABC» y el vínculo queda manual", async () => {
  const v = V("ABC: BH. DEF: EGO", P(1, "encargo", "Tomar BH", "BH"), P(2, "encargo", "Tomar EGO", "EGO"));
  assert.equal(piece(v, 2).patient, "ABC");
  assert.ok(v.issues.some((i) => i.task === 2 && i.code === "identity" && /viene después de «DEF»/.test(i.text)));
  assert.ok(!v.issues.some((i) => i.task === 1 && i.code === "identity"));
  // En el flujo completo: no se vincula sola y pide elegir el paciente.
  const sc: Scenario = { ...SCENARIOS.find((s) => s.id === "multi_siglas")!, id: "a10", notes: [["08:00", "ABC: BH. DEF: EGO"]], facts: [] };
  const r = await runScenario(sc, "m", new Replay([{ pieces: [P(1, "encargo", "Tomar BH", "BH"), P(2, "encargo", "Tomar EGO", "EGO")], no_action: [] }]), { narrative: false });
  const ego = r.items.find((i) => /EGO/.test(i.action))!;
  assert.equal(ego.patient, "ABC");
  assert.equal(ego.alias, null);
  assert.ok(ego.blocked.includes("patient"));
  assert.equal(r.items.find((i) => /BH/.test(i.action))!.alias, "ABC");
});

test("A11 «probable neumonía; ya descartó TEP»: dos impresiones, cada una con su certeza", () => {
  const v = V("ABC: probable neumonía; ya descartó TEP", P(1, "impresion", "Neumonía", "probable neumonía", { certainty: "probable" }), P(2, "impresion", "TEP", "ya descartó TEP", { certainty: "descartada" }));
  assert.equal(piece(v, 1).certainty, "probable");
  assert.equal(piece(v, 2).certainty, "descartada");
  assert.equal(blocked(v, 1), null);
  assert.equal(blocked(v, 2), null);
});

test("A12 «no se descarta TEP, solicitar dímero D»: TEP no es un paciente y el pedido conserva a ABC", () => {
  const v = V("ABC: no se descarta TEP, solicitar dímero D", P(1, "impresion", "TEP", "no se descarta TEP"), P(2, "encargo", "Solicitar dímero D", "solicitar dímero D"));
  assert.equal(piece(v, 1).certainty, "sospecha");
  assert.equal(blocked(v, 1), null); // «no se descarta» = sigue en sospecha
  assert.equal(piece(v, 2).patient, "ABC");
  assert.ok(!v.issues.some((i) => i.code === "identity"));
  // Defensa: «no se descarta» propuesto como descartada se bloquea.
  const w = V("ABC: no se descarta TEP", P(1, "impresion", "TEP", "no se descarta TEP", { certainty: "descartada" }));
  assert.equal(piece(w, 1).certainty, "descartada");
  assert.ok(blocked(w, 1));
  // Siglas registradas que coinciden con una abreviatura sí cuentan como paciente.
  const k = validateDraft(
    { pieces: [P(1, "encargo", "Tomar BH", "BH", { patient: "ABC" })], no_action: [] },
    [{ n: 1, time: "08:00", text: "ABC: control. TEP: BH" }],
    { siglas: ["ABC", "TEP"], beds: [] },
  );
  assert.ok(k.issues.some((i) => i.code === "identity" && /después de «TEP»/.test(i.text)));
});

test("A13 «C3 bajo, pedir C4» (complemento): no son camas", () => {
  const v = V("ABC: C3 bajo, pedir C4", P(1, "resultado", "C3 bajo", "C3 bajo"), P(2, "encargo", "Solicitar C4", "pedir C4"));
  assert.equal(v.draft.pieces.length, 2);
  assert.equal(blocked(v, 1), null);
  assert.equal(blocked(v, 2), null);
  // Defensa: una cama de verdad sin pieza sí se agrega bloqueada, sin bloquear las demás.
  const w = V("cama 1 BH de control. cama 2 retirar sonda vesical", P(1, "encargo", "Tomar BH de control", "BH de control", { patient: "cama 1" }));
  assert.equal(w.draft.pieces.length, 2);
  assert.equal(blocked(w, 1), null);
  assert.equal(piece(w, 2).patient, "cama 2");
  assert.match(blocked(w, 2) ?? "", /cama 2 retirar sonda vesical/);
  // «C5 reclamar…» es una cama aunque no diga «cama».
  const x = V("C5 reclamar radiografía. C1 llevar expediente a archivo", P(1, "encargo", "Reclamar radiografía", "reclamar radiografía", { patient: "C5" }));
  assert.equal(x.draft.pieces.length, 2);
  assert.equal(piece(x, 2).patient, "C1");
});
