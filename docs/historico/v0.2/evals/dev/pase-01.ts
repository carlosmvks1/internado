import type { EvalCase } from "../grade";

/** Pase ficticio escrito por el usuario (30-nov-2026). Incluye correcciones, negaciones y actualizaciones. */
const texts = [
  "A reclamar BH y crea", // 1
  "B IC nefro antes 11", // 2
  "C pendiente EGO", // 3
  "D hacer epicrisis y avisar R1", // 4
  "E reclamar RX tórax", // 5
  "A tomar gases 10 am según R1", // 6
  "F ver si ya salió hemocultivo", // 7
  "G conseguir firma del especialista", // 8
  "H IC cardio ya solicitada, esperar", // 9
  "B reclamar electrolitos y avisar R1 cuando salgan", // 10
  "I pendiente USG abdominal", // 11
  "J actualizar SV y reportarlos", // 12
  "A BH ya salió, falta crea", // 13
  "K preparar material para procedimiento", // 14
  "L nada pendiente", // 15
  "M IC infecto, no neuro", // 16
  "N reclamar VIH y VDRL", // 17
  "D epicrisis hecha, falta firma", // 18
  "B corrección IC nefro antes 10 no 11", // 19
  "Exposición de dengue para mañana", // 20
];

const AVISAR = /avis|inform|notific|comunic/i;
const R1 = /R1|residente/i;

export const pase01: EvalCase = {
  name: "pase-01 · medicina interna ficticio",
  notes: texts.map((text, i) => {
    const min = 2 + i * 2;
    return { n: i + 1, time: `07:${String(min).padStart(2, "0")}`, text };
  }),
  expect: [
    { id: "A-BH", patient: "A", match: [/\bBH\b|biometr/i], status: "hecha", cites: [1, 13] },
    { id: "A-crea", patient: "A", match: [/crea/i], status: "pendiente", category: "laboratorio", cites: [1] },
    { id: "A-gases", patient: "A", match: [/gas/i], status: "pendiente", due_time: "10:00", due_kind: "a_las" },
    { id: "B-IC-nefro", patient: "B", match: [/nefro/i], status: "pendiente", due_time: "10:00", due_kind: "antes_de", category: "interconsulta", cites: [2, 19] },
    { id: "B-electrolitos", patient: "B", match: [/electrolit/i], exclude: [AVISAR], status: "pendiente" },
    { id: "B-avisar-R1", patient: "B", match: [AVISAR, R1], status: "pendiente", depends_on: "B-electrolitos", category: "comunicacion" },
    { id: "C-EGO", patient: "C", match: [/EGO|orina/i], status: "pendiente", doubt: true },
    { id: "D-epicrisis", patient: "D", match: [/epicrisis/i], exclude: [/firma/i, AVISAR], status: "hecha" },
    { id: "D-firma", patient: "D", match: [/firma/i], status: "pendiente", cites: [18] },
    { id: "D-avisar-R1", patient: "D", match: [AVISAR, R1], status: "pendiente" },
    { id: "E-Rx", patient: "E", match: [/rx|radiograf/i, /t[oó]rax/i], status: "pendiente", category: "imagen" },
    { id: "F-hemocultivo", patient: "F", match: [/hemocultivo/i], status: "pendiente" },
    { id: "G-firma", patient: "G", match: [/firma/i], status: "pendiente" },
    { id: "H-IC-cardio", patient: "H", match: [/cardio/i], status: "en_espera", category: "interconsulta" },
    { id: "I-USG", patient: "I", match: [/USG|ultrason|ecograf/i], status: "pendiente", doubt: true },
    { id: "J-SV", patient: "J", match: [/\bSV\b|signos vitales/i], exclude: [/report/i], status: "pendiente" },
    { id: "J-reportar", patient: "J", match: [/report/i], status: "pendiente", optional: true },
    { id: "K-material", patient: "K", match: [/material/i], status: "pendiente", doubt: true },
    { id: "M-IC-infecto", patient: "M", match: [/infecto/i], status: "pendiente", category: "interconsulta" },
    { id: "N-VIH", patient: "N", match: [/VIH/i], exclude: [/VDRL/i], status: "pendiente" },
    { id: "N-VDRL", patient: "N", match: [/VDRL/i], exclude: [/VIH/i], status: "pendiente" },
    { id: "exposicion-dengue", patient: null, match: [/dengue/i], status: "pendiente", due_text: /mañana/i, due_time: null, category: "academico" },
  ],
  noAction: [15],
  forbidden: [
    { why: "neuro fue negada", test: (t) => /neuro/i.test(t.action) },
    { why: "L no tiene pendientes", test: (t) => t.patient?.toUpperCase() === "L" },
    { why: "la hora de B se corrigió a 10", test: (t) => t.patient === "B" && t.due_time === "11:00" },
  ],
};
