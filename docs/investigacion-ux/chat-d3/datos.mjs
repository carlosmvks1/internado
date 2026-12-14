// Conjunto de datos ficticio para comparar D3-A y D3-B. Un solo origen: los tres volúmenes
// (10, 42 y 60 abiertas) salen de la misma lista. 42 = las capturas del 14/12 (igual que
// capturas42() en test/f0.test.ts): 37 pendientes · 7 vencidas · 5 con hora hoy · 5 en espera ·
// 2 hechas hoy · 1 nota sin procesar.
//
// Hora de referencia: lunes 14/12 11:45 (America/Tegucigalpa). Plazos en hora local: { d: día de
// diciembre, t: "HH:MM", k: "antes_de" | "a_las" }.

export const NOW = { d: 14, t: "11:45", label: "lun 14/12" };

export const EPISODES = [
  { id: 1, bed: "1", alias: "JRM", admitted: "11/12" },
  { id: 2, bed: "2", alias: "MLC", admitted: "10/12" },
  { id: 3, bed: "3", alias: "ARP", admitted: "12/12" },
  { id: 4, bed: "4", alias: "CEV", admitted: "09/12" },
  { id: 5, bed: "5", alias: "RAM", admitted: "12/12" },
  { id: 6, bed: "6", alias: "DSG", admitted: "13/12" },
];
/** Escenario exigente: 12 pacientes. */
export const EPISODES_X = [
  ...EPISODES,
  { id: 7, bed: "7", alias: "LPA", admitted: "13/12" },
  { id: 8, bed: "8", alias: "NFR", admitted: "11/12" },
  { id: 9, bed: "9", alias: "TGM", admitted: "12/12" },
  { id: 10, bed: "10", alias: "BCS", admitted: "10/12" },
  { id: 11, bed: "11", alias: "ORH", admitted: "13/12" },
  { id: 12, bed: "12", alias: "VEZ", admitted: "14/12" },
];

const due = (d, t, k) => ({ d, t, k });
let seq = 0;
const L = (ep, action, x = {}) => ({ id: ++seq, ep, written: null, action, status: "pendiente", due: null, created: "14/12", ...x });
const U = (written, action, created, x = {}) => ({ id: ++seq, ep: null, written, action, status: "pendiente", due: null, created, ...x });
const G = (action, x = {}) => ({ id: ++seq, ep: null, written: null, action, status: "pendiente", due: null, created: "14/12", ...x });
const W = { status: "en_espera" };

// ── Las 42 de las capturas ──
const linked42 = [
  L(1, "Ajustar esquema de insulina con el residente", { due: due(14, "12:00", "antes_de"), tag: "10" }),
  L(1, "Solicitar Rx de tórax de control", { due: due(15, "09:00", "antes_de") }),
  L(1, "Reportar resultado de hemocultivos x2 del 12/12", { ...W, since: "12/12 18:30", tag: "10" }),
  L(2, "ECG de control", { due: due(14, "08:00", "antes_de"), tag: "10" }),
  L(2, "Control de potasio sérico", { due: due(14, "14:00", "a_las"), tag: "10" }),
  L(2, "Solicitar interconsulta a Nefrología", { tag: "10" }),
  L(3, "Hemoglobina de control", { due: due(14, "16:00", "a_las") }),
  L(3, "Reservar 2 unidades de glóbulos rojos cruzadas"),
  L(3, "Endoscopia digestiva alta: confirmar hora con Gastroenterología", { ...W, since: "13/12 10:15" }),
  L(4, "Registrar peso y balance hídrico de 24 h", { due: due(14, "10:30", "antes_de") }),
  L(4, "Ecocardiograma transtorácico: pendiente de cupo", { ...W, since: "13/12 09:00" }),
  L(5, "USG renal", { due: due(14, "13:00", "antes_de") }),
  L(5, "Valorar paso a vía oral\nsi cumple 48 horas afebril\ny lo autoriza el residente", { due: due(15, "08:00", "a_las") }),
  L(5, "Reportar urocultivo y antibiograma", { ...W, since: "13/12 16:40" }),
  L(6, "Sodio sérico de control", { due: due(14, "12:00", "a_las"), tag: "10" }),
  L(6, "Solicitar TSH y cortisol AM"),
];
const unlinked42 = [
  U("Cama 1", "reclamar hemograma", "07/12", { due: due(7, "00:30", "antes_de"), tag: "10" }),
  U("Cama 2", "conseguir ECG", "07/12", { due: due(7, "00:35", "antes_de") }),
  U("Cama 1", "IC inmunología", "08/12", { due: due(8, "08:20", "a_las") }),
  U("Cama 2", "lipasa", "12/12", { due: due(12, "08:34", "a_las"), tag: "10" }),
  U("Cama 1", "troponinas", "12/12", { due: due(12, "08:35", "a_las") }),
  U("Cama 7", "verificar ultrasonido", "13/12", { ...W, since: "13/12 07:50", tag: "10" }),
  U("Cama 1", "hemograma", "08/12", { tag: "10" }),
  ...["CD4", "hemocultivo", "IC con infecto", "revisar resultado de hemocultivos", "solicitar Complemento C3 y C5a", "solicitar ANA y ANCA"].map((a) => U("Cama 1", a, "08/12")),
  ...["IC cardio", "solicitar hemograma", "solicitar creatinina", "IC cardiología"].map((a) => U("Cama 2", a, "09/12")),
  U("Cama 3", "interconsulta a Cardiología", "09/12"),
  U("Cama 5", "reclamar resultado de TAC", "09/12"),
  U("Cama 7", "actualizar evolución", "10/12"),
  U("Cama 9", "preparar documentación de alta", "10/12"),
  U("Cama 9", "planificar egreso", "10/12"),
  U("Cama 4", "actualizar evolución", "10/12"),
  U("Cama 5", "verificar respuesta de interconsulta a Cardiología", "11/12"),
  U("Cama 3", "pedir perfil lipídico", "09/12"),
  U("Cama 6", "revisar glucometrías", "10/12"),
];
// ── 18 más para el volumen de 60 (condiciones, responsables, «<» y dos generales) ──
const extra60 = [
  L(1, "Avisar al residente si la glucometría pasa de 300 mg/dL"),
  L(2, "Repetir ECG si el potasio sale > 5.5 mEq/L", { due: due(14, "14:30", "a_las") }),
  L(2, "Ajustar furosemida según balance, con el residente"),
  L(3, "Transfundir solo si Hb < 7 g/dL y lo autoriza el residente"),
  L(3, "Control de Hb 6 h después de transfundir"),
  L(4, "Solicitar BNP", { due: due(14, "10:00", "antes_de") }),
  L(4, "Restringir líquidos a 1 L/día; confirmar con enfermería"),
  L(5, "Retirar sonda vesical si la diuresis es > 0.5 mL/kg/h", { due: due(14, "15:00", "a_las") }),
  L(5, "Hemocultivos de control si vuelve a tener fiebre"),
  L(6, "Repetir sodio a las 18:00 si el de las 12:00 sale < 125 mEq/L", { due: due(14, "18:00", "a_las") }),
  L(6, "Interconsulta a Endocrinología", { ...W, since: "14/12 08:30" }),
  L(6, "Calcular velocidad de corrección del sodio con el residente"),
  U("Cama 3", "reclamar EGO", "11/12", { due: due(11, "09:00", "a_las") }),
  U("JRM", "revisar cultivo", "13/12"),
  U("Cama 6", "glucosa", "12/12"),
  U("4", "Rx", "13/12", { ...W, since: "13/12 15:00" }),
  G("Entregar censo a jefatura de sala", { due: due(14, "13:00", "antes_de") }),
  G("Actualizar la lista de pendientes del turno"),
];

const ALL42 = [...linked42, ...unlinked42];

// ── Escenario exigente «X»: 60 abiertas, todas de 12 pacientes activos, sin nada sin vincular. ──
// 4 vencidas de hoy · 11 dentro de las 2 h siguientes · 6 más tarde hoy · 3 mañana · 27 sin hora · 9 en espera.
const X = (bed, action, x = {}) => ({ id: 1000 + bed * 10 + (xCount[bed] = (xCount[bed] ?? 0) + 1), ep: bed, written: null, action, status: "pendiente", due: null, created: "14/12", ...x });
const xCount = {};
const today = (t, k = "antes_de") => ({ due: due(14, t, k) });
const TASKS_X = [
  X(1, "Ajustar esquema de insulina con el residente", today("12:00")),
  X(1, "Avisar al residente si la glucometría pasa de 300 mg/dL"),
  X(1, "Solicitar Rx de tórax de control", { due: due(15, "09:00", "antes_de") }),
  X(1, "Reportar resultado de hemocultivos x2 del 12/12", W),
  X(1, "Glucometría capilar antes del almuerzo", today("12:30", "a_las")),
  X(2, "ECG de control", today("08:00")),
  X(2, "Control de potasio sérico", today("14:00", "a_las")),
  X(2, "Repetir ECG si el potasio sale > 5.5 mEq/L"),
  X(2, "Solicitar interconsulta a Nefrología", W),
  X(2, "Ajustar furosemida según balance, con el residente"),
  X(3, "Hemoglobina de control", today("16:00", "a_las")),
  X(3, "Transfundir solo si Hb < 7 g/dL y lo autoriza el residente"),
  X(3, "Reservar 2 unidades de glóbulos rojos cruzadas", today("12:00")),
  X(3, "Endoscopia digestiva alta: confirmar hora con Gastroenterología", W),
  X(3, "Control de signos vitales cada hora hasta la endoscopia"),
  X(4, "Registrar peso y balance hídrico de 24 h", today("10:30")),
  X(4, "Solicitar BNP"),
  X(4, "Ecocardiograma transtorácico: pendiente de cupo", W),
  X(4, "Restringir líquidos a 1 L/día; confirmar con enfermería"),
  X(4, "Administrar furosemida 40 mg IV", today("13:00", "a_las")),
  X(5, "USG renal", today("13:00")),
  X(5, "Valorar paso a vía oral\nsi cumple 48 horas afebril\ny lo autoriza el residente", { due: due(15, "08:00", "a_las") }),
  X(5, "Reportar urocultivo y antibiograma", W),
  X(5, "Retirar sonda vesical si la diuresis es > 0.5 mL/kg/h", today("15:00", "a_las")),
  X(5, "Hemocultivos de control si vuelve a tener fiebre"),
  X(6, "Sodio sérico de control", today("12:00", "a_las")),
  X(6, "Repetir sodio a las 18:00 si el de las 12:00 sale < 125 mEq/L", today("18:00", "a_las")),
  X(6, "Solicitar TSH y cortisol AM"),
  X(6, "Calcular velocidad de corrección del sodio con el residente"),
  X(6, "Interconsulta a Endocrinología", W),
  X(7, "Gasometría arterial de control", today("11:00")),
  X(7, "Nebulizar con salbutamol cada 4 h"),
  X(7, "Valorar retiro de oxígeno si SatO2 > 92 % al aire ambiente", today("13:30", "a_las")),
  X(7, "Espirometría al egreso: pedir cupo a Neumología"),
  X(7, "Prednisona: confirmar dosis con el residente"),
  X(8, "Glucemia central en ayunas", { due: due(15, "06:00", "a_las") }),
  X(8, "Curación de pie diabético con enfermería", today("12:15", "a_las")),
  X(8, "Interconsulta a Cirugía Vascular", W),
  X(8, "Rx de pie izquierdo: buscar osteomielitis"),
  X(8, "Ajustar antibiótico según cultivo de secreción, con el residente"),
  X(9, "Paracentesis diagnóstica: confirmar con el residente", today("12:45")),
  X(9, "Albúmina sérica"),
  X(9, "Medir perímetro abdominal y peso diario"),
  X(9, "Lactulosa: ajustar a 2–3 deposiciones blandas al día"),
  X(9, "Reportar citoquímico del líquido ascítico", W),
  X(10, "Tomar hemocultivos x2 antes del antibiótico", today("09:00")),
  X(10, "Iniciar antibiótico después de los hemocultivos"),
  X(10, "Lactato sérico de control", today("13:15", "a_las")),
  X(10, "Balance hídrico estricto"),
  X(10, "Avisar al residente si la PAM es < 65 mmHg"),
  X(11, "TAC de cráneo simple: confirmar hora con Radiología", W),
  X(11, "Glasgow cada 2 h", today("11:50", "a_las")),
  X(11, "Interconsulta a Neurología"),
  X(11, "No iniciar antiagregante hasta descartar sangrado en la TAC"),
  X(11, "Control de presión arterial cada 4 h", today("20:00", "a_las")),
  X(12, "Completar historia clínica de ingreso", today("22:00")),
  X(12, "Solicitar hemograma, química y EGO de ingreso"),
  X(12, "Conciliar medicamentos de casa con el residente"),
  X(12, "Rx de tórax de ingreso"),
  X(12, "ECG de ingreso"),
];

// ── Contenido clínico. Textos completos, tal como se anotaron. Más reciente primero. ──
// kind: resultado 🧪 · clinico 🩺 · impresion 💭 · motivo 🎯 · indicacion 💊. src: pase · expediente · "" (propio).
const E = (d, t, kind, text, src = "pase", certainty = null) => ({ d, t, kind, text, src, certainty });
const CLIN = {
  1: { sex: "M", age: "58 años", service: "Medicina Interna", ward: "Sala B",
    dx: ["Neumonía adquirida en la comunidad", "Diabetes mellitus tipo 2 descompensada", "Hipertensión arterial crónica"],
    certainty: [{ icon: "💭", label: "Sospecha", who: "Dr", day: "13/12", text: "broncoaspiración como origen de la neumonía" }],
    background: "DM2 desde hace 10 años, en metformina. HTA en losartán. Niega alergias medicamentosas.",
    entries: [
      E(14, "08:10", "clinico", "Tos menos productiva; SatO2 94 % al aire ambiente"),
      E(14, "06:00", "resultado", "Glucometría 286 mg/dL", ""),
      E(13, "21:00", "resultado", "Glucometría 241 mg/dL", ""),
      E(13, "16:20", "clinico", "Afebril desde las 08:00; tolera dieta blanda"),
      E(13, "15:10", "indicacion", "Ceftriaxona 2 g IV cada 24 h, día 3", "expediente"),
      E(13, "08:20", "motivo", "Motivo (Rx de tórax de control): descartar derrame pleural"),
      E(13, "08:15", "impresion", "Sospecha (Dr): broncoaspiración como origen de la neumonía", "pase", "Sospecha"),
      E(13, "08:00", "clinico", "Fiebre de 38.4 °C a las 03:00; tos con expectoración amarillenta"),
      E(13, "05:40", "resultado", "Hemograma: leucocitos 13 800, neutrófilos 82 %, Hb 12.1 g/dL, plaquetas 310 000", "expediente"),
      E(13, "05:40", "resultado", "PCR 96 mg/L", "expediente"),
      E(12, "18:30", "resultado", "Hemocultivos x2: sin crecimiento a las 24 h (preliminar)", ""),
      E(12, "07:30", "indicacion", "Insulina NPH 10 U SC antes del desayuno y 6 U antes de la cena; esquema correctivo con insulina cristalina según glucometría"),
      E(12, "07:30", "indicacion", "Suspender metformina mientras esté hospitalizado"),
      E(12, "06:10", "resultado", "Creatinina 1.1 mg/dL; Na 134 mEq/L; K 4.1 mEq/L", "expediente"),
      E(11, "22:00", "indicacion", "Dieta blanda para diabético; cabecera a 30°", "expediente"),
    ] },
  2: { sex: "F", age: "71 años", service: "Medicina Interna", ward: "Sala B",
    dx: ["Enfermedad renal crónica estadio 4", "Hiperpotasemia", "Insuficiencia cardíaca con fracción de eyección reducida"],
    certainty: [], background: "ERC en control por Nefrología. Alergia a penicilina (exantema).",
    entries: [
      E(14, "05:30", "resultado", "K 5.9 mEq/L; creatinina 3.4 mg/dL", "expediente"),
      E(13, "17:00", "clinico", "Diuresis de 900 mL en 24 h"),
      E(13, "09:00", "indicacion", "Furosemida 40 mg IV cada 12 h", "expediente"),
      E(12, "06:00", "resultado", "K 6.1 mEq/L; creatinina 3.6 mg/dL", "expediente"),
    ] },
  3: { sex: "M", age: "45 años", service: "Medicina Interna", ward: "Sala A",
    dx: ["Hemorragia digestiva alta", "Anemia aguda", "Hepatopatía crónica en estudio"],
    certainty: [{ icon: "💭", label: "Probable", who: "Dr", day: "13/12", text: "várices esofágicas como origen del sangrado" }],
    background: "Consumo diario de alcohol por 20 años. Niega alergias medicamentosas.",
    entries: [
      E(14, "06:00", "resultado", "Hb 8.1 g/dL", "expediente"),
      E(13, "22:00", "resultado", "Hb 8.6 g/dL", "expediente"),
      E(13, "10:15", "clinico", "Sin nuevos episodios de melena desde el ingreso"),
      E(12, "23:00", "indicacion", "Omeprazol 80 mg IV en bolo y luego 8 mg/h", "expediente"),
    ] },
  4: { sex: "F", age: "66 años", service: "Medicina Interna", ward: "Sala B",
    dx: ["Insuficiencia cardíaca descompensada", "Fibrilación auricular", "Hipertensión arterial crónica"],
    certainty: [], background: "Fibrilación auricular en warfarina. Niega alergias medicamentosas.",
    entries: [
      E(14, "07:00", "clinico", "Peso 71.2 kg (ayer 72.0 kg); edema de miembros inferiores ++"),
      E(13, "16:00", "indicacion", "Restricción hídrica de 1 L/día"),
      E(13, "06:00", "resultado", "INR 2.4", "expediente"),
    ] },
  5: { sex: "M", age: "34 años", service: "Medicina Interna", ward: "Sala A",
    dx: ["Pielonefritis aguda", "Lesión renal aguda"],
    certainty: [], background: "Sin antecedentes patológicos. Niega alergias medicamentosas.",
    entries: [
      E(14, "06:30", "clinico", "Afebril desde el 13/12 a las 10:00"),
      E(13, "11:00", "resultado", "Urocultivo: más de 100 000 UFC/mL de E. coli; antibiograma pendiente", ""),
      E(12, "20:00", "indicacion", "Ceftriaxona 1 g IV cada 24 h", "expediente"),
    ] },
  6: { sex: "F", age: "79 años", service: "Medicina Interna", ward: "Sala A",
    dx: ["Hiponatremia hipotónica sintomática"],
    certainty: [{ icon: "💭", label: "Sospecha", who: "Dr", day: "13/12", text: "SIADH" }],
    background: "Hipotiroidismo en levotiroxina. Niega alergias medicamentosas.",
    entries: [
      E(14, "06:00", "resultado", "Na 121 mEq/L", "expediente"),
      E(13, "19:00", "indicacion", "Solución salina al 3 % a 30 mL/h; no corregir más de 8 mEq/L en 24 h"),
      E(13, "18:00", "resultado", "Na 119 mEq/L", "expediente"),
    ] },
};
const simple = (sex, age, ward, dx, bg, entry) => ({ sex, age, service: "Medicina Interna", ward, dx, certainty: [], background: bg, entries: [entry] });
Object.assign(CLIN, {
  7: simple("F", "62 años", "Sala A", ["EPOC exacerbado"], "Tabaquismo de 40 paquetes-año. Niega alergias medicamentosas.", E(14, "07:40", "resultado", "Gasometría: pH 7.33, PaCO2 52 mmHg", "expediente")),
  8: simple("M", "55 años", "Sala B", ["Pie diabético infectado"], "DM2 en insulina. Alergia a sulfas.", E(13, "15:00", "clinico", "Secreción purulenta en el primer dedo del pie izquierdo")),
  9: simple("M", "61 años", "Sala A", ["Cirrosis hepática descompensada", "Ascitis"], "Hepatitis C crónica. Niega alergias medicamentosas.", E(14, "06:00", "resultado", "Albúmina 2.4 g/dL", "expediente")),
  10: simple("F", "48 años", "Sala B", ["Sepsis de foco urinario"], "Niega alergias medicamentosas.", E(14, "08:30", "clinico", "PA 92/58 mmHg; FC 112 lpm")),
  11: simple("M", "70 años", "Sala A", ["Evento cerebrovascular en estudio"], "HTA en enalapril. Niega alergias medicamentosas.", E(14, "07:15", "clinico", "Glasgow 14 (O4 V4 M6)")),
  12: simple("F", "39 años", "Sala B", ["Ingreso de hoy: en evaluación"], "Sin registrar.", E(14, "10:50", "clinico", "Ingresa por fiebre de 3 días")),
});


/** n: 10, 42, 60 o "X" (exigente). Devuelve una copia: el prototipo la modifica sin tocar el original. */
export function escenario(n) {
  const tasks = n === 10 ? ALL42.filter((t) => t.tag === "10") : n === 42 ? ALL42 : n === 60 ? [...ALL42, ...extra60] : n === "X" ? TASKS_X : null;
  if (!tasks) throw new Error(`escenario desconocido: ${n}`);
  if (tasks.length !== (n === "X" ? 60 : n)) throw new Error(`escenario ${n}: ${tasks.length} tareas`);
  const episodes = n === "X" ? EPISODES_X : EPISODES;
  return structuredClone({
    n, now: NOW, episodes, tasks, inbox: 1, doneToday: 2,
    inboxNotes: ["c3 pedir USG abdominal si la Hb baja de 8 y avisar al residente antes de pedirla"],
    clin: Object.fromEntries(episodes.map((e) => [e.id, CLIN[e.id]])),
  });
}
