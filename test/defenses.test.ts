/**
 * v0.5.2 · Defensas que no dependen del modelo: normalización de piezas, duplicados,
 * referencias vagas, negaciones, paciente por posición, contexto de varios días y
 * verificación de la redacción con IA. Solo datos ficticios.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { handleUpdate } from "../src/bot";
import { buildRequest } from "../src/compose";
import { verifyNarrative, type NarrativeInput } from "../src/ai/narrative";
import { validateDraft } from "../src/ai/validate";
import { runBatch } from "../src/process";
import { blockers } from "../src/views";
import { FakeAi, callback, makeDeps, textUpdate } from "./helpers";

const piece = (n: number, x: Record<string, unknown>) => ({
  n, patient: "1", kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null, ...x,
});
const validate = (note: string | string[], pieces: unknown[]) =>
  validateDraft({ pieces, no_action: [] }, (Array.isArray(note) ? note : [note]).map((text, i) => ({ n: i + 1, time: "07:00", text })));

test("D1 · la certeza va aparte del diagnóstico y el encargo es «Verbo + estudio»", () => {
  const v = validate("cama 1 Sospecha insuficiencia mitral; quiere un ecocardiograma", [
    piece(1, { kind: "impresion", text: "Sospecha insuficiencia mitral", certainty: "sospecha", quote: "Sospecha insuficiencia mitral" }),
    piece(2, { kind: "encargo", text: "quiere un ecocardiograma", quote: "quiere un ecocardiograma", category: "imagen" }),
  ]);
  const [dx, eco] = v.draft.pieces;
  assert.equal(dx!.text, "insuficiencia mitral");
  assert.equal(dx!.certainty, "sospecha");
  assert.equal(eco!.text, "Solicitar ecocardiograma");
  assert.equal(eco!.subject, "ecocardiograma");
  // Ajustes de forma: quedan en el informe pero no ponen ⚠️.
  assert.equal(v.issues.filter((i) => !i.silent && i.task !== undefined).length, 0);
  assert.equal(v.corrections.length, 2);
  // «Neumonía descartada» como dato clínico: es una impresión descartada (si la nota lo dice).
  const x = validate("cama 1 probable ICC; ya descartó neumonía", [
    piece(1, { kind: "clinico", text: "Neumonía descartada", quote: "ya descartó neumonía" }),
    piece(2, { kind: "clinico", text: "Probable ICC", quote: "probable ICC" }),
  ]);
  assert.deepEqual(x.draft.pieces.map((p) => [p.kind, p.text, p.certainty]), [["impresion", "Neumonía", "descartada"], ["impresion", "ICC", "probable"]]);
  const y = validate("cama 1 neumonía", [piece(1, { kind: "clinico", text: "Neumonía descartada", quote: "neumonía" })]);
  assert.equal(y.draft.pieces[0]!.kind, "clinico", "sin respaldo en la nota no se cambia");
  // Valores perdidos en la redacción. v0.5.4: antes solo ⚠️ (y se guardaba «Creatinina en descenso»);
  // ahora la pieza guarda la frase de la nota, con sus valores.
  const z = validate("cama 2 creatinina 2.1 ayer, hoy 1.6", [piece(1, { kind: "resultado", text: "Creatinina en descenso", quote: "creatinina 2.1 ayer, hoy 1.6" })]);
  assert.ok(z.issues.some((i) => /perdió valores de la nota \(2\.1, 1\.6\)/.test(i.text)));
  assert.equal(z.draft.pieces[0]!.text, "Creatinina 2.1 ayer, hoy 1.6");
  // Un estudio sin verbo no dice qué hay que hacer: ⚠️.
  const w = validate("cama 1 Rx de tórax", [piece(1, { text: "Rx de tórax", category: "imagen" })]);
  assert.ok(w.issues.some((i) => /no dice qué hay que hacer/.test(i.text)));
});

test("D2 · duplicados semánticos: se unen; pedidos distintos del mismo estudio no", () => {
  // Indicación + encargo del mismo estudio: queda el encargo, con las notas de ambos.
  const a = validate("cama 1 indica pedir péptido natriurético", [
    piece(1, { kind: "indicacion", text: "Pedir péptido natriurético" }),
    piece(2, { kind: "encargo", text: "Solicitar BNP", category: "laboratorio", related_to: [1] }),
  ]);
  assert.deepEqual(a.draft.pieces.map((p) => [p.kind, p.text]), [["encargo", "Solicitar BNP"]]);
  assert.ok(a.issues.some((i) => i.kind === "correction" && /repetía/.test(i.text)));
  // Dicho dos veces en dos notas: uno solo, citando ambas.
  const b = validate(["cama 1 el Dr indica pedir BH de control", "acordate pedir la BH"], [
    piece(1, { text: "Pedir BH de control" }),
    piece(2, { text: "Pedir BH", source_notes: [2] }),
  ]);
  assert.equal(b.draft.pieces.length, 1);
  assert.deepEqual(b.draft.pieces[0]!.source_notes, [1, 2]);

  const keep = (note: string, pieces: unknown[]) => assert.equal(validate(note, pieces).draft.pieces.length, pieces.length, note);
  keep("cama 2 hemocultivo #1 ahora y #2 en 30 min", [piece(1, { text: "Tomar hemocultivo #1" }), piece(2, { text: "Tomar hemocultivo #2" })]);
  keep("cama 2 USG abdominal y USG renal", [piece(1, { text: "Solicitar USG abdominal" }), piece(2, { text: "Solicitar USG renal" })]);
  keep("cama 2 BH hoy y BH mañana", [piece(1, { text: "Tomar BH" }), piece(2, { text: "Tomar BH", due_text: "mañana" })]);
  keep("cama 2 pedir BH y reclamar la BH de ayer", [piece(1, { text: "Pedir BH" }), piece(2, { text: "Reclamar BH de ayer" })]);
  keep("cama 3 furosemida 40 mg IV. Conseguir furosemida", [piece(1, { kind: "indicacion", text: "Furosemida 40 mg IV" }), piece(2, { text: "Conseguir furosemida" })]);
  keep("ABC y DEF glucometrías", [piece(1, { patient: "ABC", text: "Tomar glucometrías" }), piece(2, { patient: "DEF", text: "Tomar glucometrías" })]);
});

test("D3 · referencias vagas: duda obligatoria aunque la IA no la ponga, y no vale completarlas", () => {
  // La IA no puso duda.
  const a = validate("cama 2 Lo de ayer, repetir", [piece(1, { kind: "indicacion", text: "Repetir lo de ayer", quote: "Lo de ayer, repetir" })]);
  assert.match(a.draft.pieces[0]!.doubt!, /¿A qué se refiere «Lo de ayer»\?/);
  // La IA «resolvió» lo de ayer con un estudio que no está escrito.
  const b = validate("cama 2 Lo de ayer, repetir", [piece(1, { text: "Repetir BH", subject: "BH", quote: "Lo de ayer, repetir" })]);
  assert.ok(b.draft.pieces[0]!.doubt);
  assert.equal(b.draft.pieces[0]!.subject, null);
  assert.ok(b.issues.some((i) => /completó «Lo de ayer» con «BH»/.test(i.text)));
  for (const note of ["cama 3 hacerle lo mismo que a cama 2", "DEF pedir aquello que dijo el Dr", "cama 1 lo que pidió el R1"]) {
    const v = validate(note, [piece(1, { text: note.replace(/^\S+( \d)?\s*/, ""), quote: note.replace(/^\S+( \d)?\s*/, "") })]);
    assert.ok(v.draft.pieces[0]!.doubt, note);
  }
  // Con objeto claro no hay duda.
  const c = validate("cama 2 repetir la BH de ayer", [piece(1, { text: "Repetir BH", quote: "repetir la BH de ayer" })]);
  assert.equal(c.draft.pieces[0]!.doubt, null);
  // La IA omitió la frase vaga: se agrega como propuesta con duda.
  const d = validate("cama 2 afebril. Lo de ayer, repetir", [piece(1, { kind: "clinico", text: "Afebril", quote: "afebril" })]);
  assert.equal(d.draft.pieces.length, 2);
  assert.deepEqual([d.draft.pieces[1]!.text, d.draft.pieces[1]!.patient, !!d.draft.pieces[1]!.doubt], ["Lo de ayer, repetir", null, true]);
});

test("D4 · negaciones y corrección: un encargo de lo negado queda para revisión", () => {
  const a = validate("ABC IC a infecto, no a neuro", [piece(1, { patient: "ABC", text: "Solicitar IC a infecto" }), piece(2, { patient: "ABC", text: "Solicitar IC a neuro" })]);
  assert.ok(a.issues.some((i) => i.task === 2 && /no … neuro/.test(i.text)));
  assert.ok(!a.issues.some((i) => i.task === 1 && /no …/.test(i.text)));
  const b = validate(["cama 2 pedir Rx de tórax", "corrección: no es Rx, es USG abdominal"], [piece(1, { text: "Pedir Rx de tórax", source_notes: [1, 2] })]);
  // v0.5.3: la corrección de otra nota bloquea la tarea (antes: solo aviso «no … rx»).
  assert.ok(b.issues.some((i) => i.code === "block" && /no es Rx/.test(i.text)));
  assert.ok(b.draft.pieces[0]!.doubt);
});

test("D5 · paciente según la posición en la nota: si la frase está después de otro, ⚠️", () => {
  const v = validate("cama 1 BH de control. cama 2 retirar sonda vesical", [
    piece(1, { patient: "1", text: "Tomar BH de control", quote: "BH de control" }),
    piece(2, { patient: "1", text: "Retirar sonda vesical", quote: "retirar sonda vesical" }),
  ]);
  assert.ok(!v.issues.some((i) => i.task === 1 && /Revisá el paciente/.test(i.text)));
  assert.ok(v.issues.some((i) => i.task === 2 && /viene después de «cama 2», no de «1»/.test(i.text)));
  // «ABC y DEF: …» vale para los dos.
  const w = validate("ABC y DEF: glucometrías c/6h", [piece(1, { patient: "ABC", text: "Tomar glucometrías", quote: "glucometrías c/6h" })]);
  assert.ok(!w.issues.some((i) => /Revisá el paciente/.test(i.text)));
});

test("D6 · «cama 1 ABC»: se vincula si cama y siglas coinciden; si no, queda para elegir", async () => {
  const c = makeDeps(new FakeAi({}), new Date("2026-12-10T12:00:00Z"));
  await handleUpdate(textUpdate("/nuevo ABC 1", c.clock.now), c.deps);
  await handleUpdate(textUpdate("/nuevo DEF 2", c.clock.now), c.deps);
  const t = new Date("2026-12-10T13:00:00Z");
  const [abc, def] = [1, 2];
  assert.deepEqual(await c.deps.repo.resolveLabel(42, "cama 1 ABC", t), [abc]);
  assert.deepEqual(await c.deps.repo.resolveLabel(42, "ABC cama 1", t), [abc]);
  assert.deepEqual((await c.deps.repo.resolveLabel(42, "cama 2 ABC", t)).sort(), [abc, def]);
  assert.deepEqual(await c.deps.repo.resolveLabel(42, "C1 ABC", t), [abc]);
  assert.deepEqual(await c.deps.repo.resolveLabel(42, "C2", t), [def]);
});

/** Ingreso con notas de dos días: el contexto de ayer entra en la solicitud de hoy. */
test("D7 · la solicitud recupera contexto de otro día y de otro /procesar, por estudio y por relaciones", async () => {
  const ai = new FakeAi({});
  const c = makeDeps(ai, new Date("2026-12-09T12:00:00Z"));
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);
  await send("/nuevo ABC 1");
  c.raw.prepare(`UPDATE episodes SET age = '67 años', service = 'Medicina Interna'`).run();
  c.raw.prepare(`UPDATE patients SET sex = 'M'`).run();
  const processAndSave = async (pieces: unknown[]) => {
    ai.response = { pieces, no_action: [] };
    await send("/procesar");
    const id = c.queue.at(-1)!;
    await runBatch(id, c.deps);
    for (const i of await c.deps.repo.listItems(id)) if (i.mark === "review" && !blockers(i).length) await handleUpdate(callback(`d:t:${i.id}`), c.deps);
    await handleUpdate(callback(`d:s:${id}`), c.deps);
  };
  // Día 1: contexto, sospecha y motivo; el eco todavía no se pide (no hay cupo).
  c.clock.now = new Date("2026-12-09T13:10:00Z");
  await send("cama 1 ABC: disnea de medianos esfuerzos. Dr sospecha valvulopatía mitral, quiere eco para aclarar el cuadro cuando haya cupo");
  await processAndSave([
    piece(1, { patient: "ABC", kind: "clinico", text: "Disnea de medianos esfuerzos", quote: "disnea de medianos esfuerzos", related_to: [2] }),
    piece(2, { patient: "ABC", kind: "impresion", text: "valvulopatía mitral", certainty: "sospecha", quote: "Dr sospecha valvulopatía mitral", related_to: [1, 3] }),
    piece(3, { patient: "ABC", kind: "motivo", text: "aclarar el cuadro", subject: "ecocardiograma", quote: "quiere eco para aclarar el cuadro", related_to: [2] }),
    piece(4, { patient: "ABC", kind: "clinico", text: "Herida quirúrgica limpia", quote: "herida limpia" }),
  ]);
  // Día 2: el encargo, en otra nota y otro /procesar.
  c.clock.now = new Date("2026-12-10T13:20:00Z");
  await send("cama 1 ABC: hoy sin disnea en reposo. Ya hay cupo: solicitar ETT");
  await processAndSave([
    piece(1, { patient: "ABC", kind: "clinico", text: "Sin disnea en reposo", quote: "hoy sin disnea en reposo" }),
    piece(2, { patient: "ABC", text: "Solicitar ETT", quote: "solicitar ETT", category: "imagen" }),
  ]);
  const ep = (await c.deps.repo.getEpisode(1))!;
  const r = await buildRequest(c.deps.repo, ep, "ecocardiograma", null, "America/Tegucigalpa");
  assert.equal(r.target?.action, "Solicitar ETT", "«ETT» es el ecocardiograma");
  const reasons = Object.fromEntries(r.used.map((u) => [u.entry.text, u.reason]));
  assert.deepEqual(reasons, {
    "Disnea de medianos esfuerzos": "vinculada", // por relación con la sospecha (día 1)
    "valvulopatía mitral": "vinculada", // por relación con el motivo
    "aclarar el cuadro": "vinculada", // ecocardiograma = ETT (mismo estudio, otro nombre)
    "Herida quirúrgica limpia": "contexto",
    "Sin disnea en reposo": "misma_nota",
  });
  assert.equal(
    r.summary,
    "Paciente masculino de 67 años, hospitalizado en el servicio de Medicina Interna. El 09/12: disnea de medianos esfuerzos [1] y herida quirúrgica limpia [4]. El 10/12: sin disnea en reposo [5]. El 09/12, durante el pase de visita, se planteó la posibilidad de valvulopatía mitral [2], por lo que se solicita ETT para aclarar el cuadro [3].",
  );
  assert.deepEqual(verifyNarrative(r.summary, r.narrative), [], "el resumen sin IA pasa el mismo verificador");
});

const INPUT: NarrativeInput = {
  study: "ecocardiograma",
  baseline: "",
  patient: { age: "67 años", sex: "M", service: "Medicina Interna", ward: null, bed: "1" },
  facts: [
    { ref: 1, kind: "clinico", certainty: null, source: "pase", day: "10/12", text: "Congestión en mejoría", quote: "estaba muy congestionado, pero ahora menos", subject: null, linked: true },
    { ref: 2, kind: "impresion", certainty: "sospecha", source: "pase", day: "10/12", text: "insuficiencia mitral", quote: "Sospecha insuficiencia mitral", subject: null, linked: true },
    { ref: 3, kind: "motivo", certainty: null, source: "pase", day: "10/12", text: "aclarar el cuadro", quote: "para aclarar el cuadro", subject: "ecocardiograma", linked: true },
  ],
};

test("D8 · verificador de la redacción con IA: acepta lo respaldado, rechaza lo agregado", () => {
  const good =
    "Paciente masculino de 67 años, hospitalizado en el servicio de Medicina Interna, con cuadro de congestión en mejoría [1]. Durante el pase de visita se plantea la posibilidad de insuficiencia mitral [2], por lo que se solicita ecocardiograma para esclarecer el cuadro clínico [3].";
  assert.deepEqual(verifyNarrative(good, INPUT), []);
  const bad = (text: string, re: RegExp) => assert.ok(verifyNarrative(text, INPUT).some((p) => re.test(p)), `${text}\n${verifyNarrative(text, INPUT).join("\n")}`);
  bad(good.replace("se plantea la posibilidad de insuficiencia mitral", "presenta insuficiencia mitral"), /no conserva su certeza/);
  bad(good.replace("se plantea la posibilidad de", "se confirma"), /se presenta como confirmada/);
  bad(good.replace("en mejoría [1]", "en mejoría y fibrilación auricular [1]"), /fibrilacion/);
  bad(good.replace("con cuadro de congestión", "con disnea y congestión"), /disnea/);
  bad(good.replace("[2], por lo que", "[2] debido a la congestión, por lo que"), /causa/);
  bad("Paciente masculino de 67 años [1]. Se solicita ecocardiograma para aclarar el cuadro [3].", /omitió el hecho \[2\]/);
  bad(good.replace("mejoría [1]", "mejoría [1] con 3 episodios"), /3/);
  bad(good.replace("[3]", "[9]"), /\[9\], que no existe/);
  // «por lo que» sin relación del Dr.
  const unlinked = { ...INPUT, facts: INPUT.facts.map((f) => ({ ...f, linked: false })) };
  assert.ok(verifyNarrative(good, unlinked).some((p) => /por lo que/.test(p)));
});

test("D9 · /redactar con IA: muestra la redacción verificada; si no pasa, la armada sin IA y por qué", async () => {
  const ai = new FakeAi({});
  const c = makeDeps(ai, new Date("2026-12-10T12:50:00Z"));
  c.deps.config.narrative = "ia";
  const send = (t: string) => handleUpdate(textUpdate(t, c.clock.now), c.deps);
  await send("/nuevo ABC 1");
  c.raw.prepare(`UPDATE episodes SET age = '67 años', service = 'Medicina Interna'`).run();
  c.raw.prepare(`UPDATE patients SET sex = 'M'`).run();
  c.clock.now = new Date("2026-12-10T13:10:00Z");
  await send("Paciente de cama 1. Estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro");
  ai.response = {
    pieces: [
      piece(1, { kind: "clinico", text: "Congestión en mejoría", quote: "Estaba muy congestionado, pero ahora menos", related_to: [2] }),
      piece(2, { kind: "impresion", text: "insuficiencia mitral", certainty: "sospecha", quote: "Sospecha insuficiencia mitral", related_to: [3, 4] }),
      piece(3, { kind: "motivo", text: "aclarar el cuadro", subject: "ecocardiograma", quote: "quiere un ecocardiograma para aclarar el cuadro", related_to: [4] }),
      piece(4, { text: "Solicitar ecocardiograma", quote: "quiere un ecocardiograma", category: "imagen", related_to: [3] }),
    ],
    no_action: [],
  };
  await send("/procesar");
  await runBatch(c.queue.at(-1)!, c.deps);
  await handleUpdate(callback(`d:s:${c.queue.at(-1)}`), c.deps);
  assert.equal(c.raw.prepare(`SELECT COUNT(*) AS n FROM entries`).get()!.n, 3);

  const good =
    "Paciente masculino de 67 años, hospitalizado en el servicio de Medicina Interna, con congestión en mejoría [1]. Durante el pase de visita se plantea la posibilidad de insuficiencia mitral [2], por lo que se solicita ecocardiograma para esclarecer el cuadro clínico [3].";
  ai.response = JSON.stringify({ resumen: good });
  await send("redactame la solicitud de ecocardiograma");
  const [draft, sources] = c.tg.sent.slice(-2).map((m) => m.text);
  assert.ok(draft!.includes(`Resumen clínico: ${good}\n`));
  assert.match(sources!, /Redacción: con IA y verificada/);

  // La IA agrega algo: no se muestra; queda la versión sin IA y el motivo.
  ai.response = JSON.stringify({ resumen: good.replace("en mejoría [1]", "en mejoría y edema de miembros inferiores [1]") });
  await send("redactame la solicitud de ecocardiograma");
  const [draft2, sources2] = c.tg.sent.slice(-2).map((m) => m.text);
  assert.doesNotMatch(draft2!, /edema/);
  assert.match(draft2!, /Resumen clínico: Paciente masculino de 67 años, hospitalizado en el servicio de Medicina Interna, con congestión en mejoría \[1\]\. Durante el pase de visita se plantea la posibilidad de insuficiencia mitral \[2\], por lo que se solicita ecocardiograma para aclarar el cuadro \[3\]\./);
  assert.match(sources2!, /Redacción: armada sin IA .*no pasó la verificación: «edema, miembros, inferiores» no está en los hechos que cita/);
});
