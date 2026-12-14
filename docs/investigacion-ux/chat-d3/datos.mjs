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

export function escenario(n) {
  const tasks = n === 10 ? ALL42.filter((t) => t.tag === "10") : n === 42 ? ALL42 : n === 60 ? [...ALL42, ...extra60] : null;
  if (!tasks) throw new Error(`escenario desconocido: ${n}`);
  if (tasks.length !== n) throw new Error(`escenario ${n}: ${tasks.length} tareas`);
  return { n, now: NOW, episodes: EPISODES, tasks, inbox: 1, doneToday: 2, fichas: FICHAS(n) };
}

// ── Contenido clínico de la ficha (JRM). Textos completos, tal como se anotaron. ──
const FICHAS = (n) => ({
  1: {
    sex: "M", age: "58 años", service: "Medicina Interna", ward: "Sala B", admitted: "11/12", day: 4,
    dx: ["Neumonía adquirida en la comunidad", "Diabetes mellitus tipo 2 descompensada", "Hipertensión arterial crónica"],
    certainty: [{ icon: "💭", label: "Sospecha", who: "Dr", day: "13/12", text: "broncoaspiración como origen de la neumonía" }],
    background: "DM2 desde hace 10 años, en metformina. HTA en losartán. Niega alergias medicamentosas.",
    since: "ayer 07:00",
    // Más reciente primero.
    records: [
      ...(n === 60 ? [{ icon: "🩺", at: "14/12 08:10", src: "pase", text: "Tos menos productiva; SatO2 94 % al aire ambiente" }] : []),
      { icon: "🧪", at: "14/12 06:00", src: "", text: "Glucometría 286 mg/dL" },
      ...(n === 60 ? [{ icon: "🧪", at: "13/12 21:00", src: "", text: "Glucometría 241 mg/dL" }] : []),
      { icon: "🩺", at: "13/12 16:20", src: "pase", text: "Afebril desde las 08:00; tolera dieta blanda" },
      { icon: "💊", at: "13/12 15:10", src: "expediente", text: "Ceftriaxona 2 g IV cada 24 h, día 3" },
    ],
    results: 6, indications: 4, done: 4,
  },
});
