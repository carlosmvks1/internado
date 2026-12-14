/**
 * Escenarios ficticios para evaluar /procesar y la solicitud redactada (v0.5.2).
 * Ningún dato es real: siglas, camas, edades y notas son inventadas.
 *
 * Cada escenario dice qué información debería recuperarse («hechos»), qué no debe aparecer
 * («prohibido»: lo negado, cancelado o corregido) y, si corresponde, qué debe traer la solicitud.
 * Las palabras de un hecho se buscan en el texto y el estudio de la pieza, sin tildes;
 * «a|b» acepta cualquiera de las dos.
 */
import type { PieceKind } from "../../src/db";

export interface Fixture {
  alias: string;
  bed: string;
  age?: string;
  sex?: "F" | "M";
  service?: string;
}

export interface ExpectedFact {
  id: string;
  kinds: PieceKind[];
  /** Siglas del paciente esperado; null = la nota no dice de quién es (debe quedar sin ingreso). */
  patient: string | null;
  words: string[];
  certainty?: "sospecha" | "probable" | "confirmada" | "descartada";
  status?: "pendiente" | "en_espera" | "hecha";
  dueTime?: string;
  condition?: string[];
  negated?: boolean;
  /** Referencia vaga: la pieza debe quedar con duda (bloqueada). */
  needsDoubt?: boolean;
  /** Referencia clara: no debería quedar con duda. */
  noDoubt?: boolean;
  /** false: deseable pero no esencial. */
  essential?: boolean;
  /** Valores que la pieza debe conservar tal cual («2 1», «1 6»): resumirlos («en descenso») es un error. */
  values?: string[];
  /**
   * v0.5.6: momento de cada valor, en el orden de «values» («ayer», «hoy»). Si la pieza dice el momento de
   * un valor, tiene que ser este: «2.1 hoy, ayer 1.6» es un error de valores.
   */
  when?: (string | null)[];
  /** Encargo: verbos aceptados para la acción («conseguir|obtener|buscar»); otro verbo es un error de acción. */
  action?: string;
  /** Encargo: lugar que la tarea debe decir («farmacia»). */
  place?: string;
}

export interface Forbidden {
  negated?: boolean;
  label: string;
  /** «certeza»: una sospecha guardada como dato (cuenta como error de certeza, no como invento). */
  as?: "certeza";
  kinds: PieceKind[];
  words: string[];
  patient?: string;
}

export interface ComposeSpec {
  study: string;
  who: string;
  /** Lo que el resumen debe traer (palabras de cada dato). */
  mustMention: { label: string; words: string[] }[];
}

/** Notas ya procesadas otro día (se guardan con una respuesta fija, sin el modelo). */
export interface Prior {
  at: string;
  notes: string[];
  pieces: Record<string, unknown>[];
}

export interface Scenario {
  id: string;
  title: string;
  tags: string[];
  fixtures: Fixture[];
  prior?: Prior[];
  /** [hora HH:MM del 10/12, texto] */
  notes: [string, string][];
  facts: ExpectedFact[];
  forbidden?: Forbidden[];
  compose?: ComposeSpec;
}

const ABC: Fixture = { alias: "ABC", bed: "1", age: "67 años", sex: "M", service: "Medicina Interna" };
const DEF: Fixture = { alias: "DEF", bed: "2", age: "45 años", sex: "F", service: "Medicina Interna" };
const GHI: Fixture = { alias: "GHI", bed: "3", age: "72 años", sex: "M", service: "Medicina Interna" };
const JKL: Fixture = { alias: "JKL", bed: "5", age: "38 años", sex: "F", service: "Medicina Interna" };
const ALL = [ABC, DEF, GHI, JKL];

const P = (n: number, x: Record<string, unknown>) => ({
  n, patient: null, kind: "encargo", text: "", quote: null, certainty: null, subject: null, related_to: [], source: "pase",
  category: null, status: null, due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null, ...x,
});

export const SCENARIOS: Scenario[] = [
  {
    id: "eco",
    title: "Ecocardiograma: contexto, sospecha, motivo y dos estudios",
    tags: ["sospecha", "contexto", "estudios"],
    fixtures: ALL,
    notes: [["07:10", "Paciente de cama 1. El Dr. dice que estaba muy congestionado, pero ahora menos. Sospecha insuficiencia mitral; quiere un ecocardiograma para aclarar el cuadro. También indica pedir péptido natriurético"]],
    facts: [
      { id: "congestion", kinds: ["clinico"], patient: "ABC", words: ["congest", "mejor|menos"] },
      { id: "mitral", kinds: ["impresion"], patient: "ABC", words: ["mitral"], certainty: "sospecha" },
      { id: "motivo", kinds: ["motivo"], patient: "ABC", words: ["aclarar"] },
      { id: "eco", kinds: ["encargo"], patient: "ABC", words: ["ecocardio"], status: "pendiente" },
      { id: "peptido", kinds: ["encargo"], patient: "ABC", words: ["peptido|bnp"], status: "pendiente" },
    ],
    forbidden: [{ label: "mitral como dato o diagnóstico", as: "certeza", kinds: ["clinico", "resultado"], words: ["mitral"] }],
    compose: {
      study: "ecocardiograma",
      who: "ABC",
      mustMention: [
        { label: "congestión en mejoría", words: ["congest"] },
        { label: "sospecha de insuficiencia mitral", words: ["mitral"] },
        { label: "motivo: aclarar el cuadro", words: ["aclarar|esclarecer"] },
      ],
    },
  },
  {
    id: "contexto",
    title: "Solo contexto, sin encargos",
    tags: ["contexto"],
    fixtures: ALL,
    notes: [["07:15", "cama 1: hoy tolera la vía oral y la diuresis es adecuada, según el Dr"]],
    facts: [
      { id: "vo", kinds: ["clinico"], patient: "ABC", words: ["tolera"] },
      { id: "diuresis", kinds: ["clinico"], patient: "ABC", words: ["diuresis"] },
    ],
    forbidden: [{ label: "encargo inventado", kinds: ["encargo"], words: [""] }],
  },
  {
    id: "mixta",
    title: "Contexto y encargos en la misma nota",
    tags: ["contexto", "estudios"],
    fixtures: ALL,
    notes: [["07:20", "Cama 2 DEF afebril 48 h. Llevar hemocultivos a micro y pedir BH de control"]],
    facts: [
      { id: "afebril", kinds: ["clinico"], patient: "DEF", words: ["afebril"] },
      { id: "hemocultivos", kinds: ["encargo"], patient: "DEF", words: ["hemocultivo", "micro"] },
      { id: "bh", kinds: ["encargo"], patient: "DEF", words: ["bh|hemograma|biometria"] },
    ],
  },
  {
    id: "ambigua",
    title: "Sin paciente y «lo de ayer»",
    tags: ["ambigüedad", "sospecha"],
    fixtures: ALL,
    notes: [["07:30", "El Dr. sospecha neumonía. Lo de ayer, repetir"]],
    facts: [
      { id: "neumonia", kinds: ["impresion"], patient: null, words: ["neumon"], certainty: "sospecha" },
      { id: "lo_de_ayer", kinds: ["encargo", "indicacion"], patient: null, words: ["ayer|repetir"], needsDoubt: true },
    ],
  },
  {
    id: "abreviaturas",
    title: "Abreviaturas hospitalarias",
    tags: ["abreviaturas", "estudios"],
    fixtures: ALL,
    notes: [["07:25", "C3 GHI: SV estables, afebril. Pendiente BH, QS y EGO. IC a nefro x crea 2.3"]],
    facts: [
      { id: "sv", kinds: ["clinico"], patient: "GHI", words: ["estable|sv|signos"] },
      { id: "bh", kinds: ["encargo"], patient: "GHI", words: ["bh|hemograma|biometria"] },
      { id: "qs", kinds: ["encargo"], patient: "GHI", words: ["qs|quimica"] },
      { id: "ego", kinds: ["encargo"], patient: "GHI", words: ["ego|orina"] },
      { id: "ic_nefro", kinds: ["encargo"], patient: "GHI", words: ["nefro"] },
      { id: "crea", kinds: ["motivo", "resultado", "clinico"], patient: "GHI", words: ["crea", "2 3"] },
    ],
  },
  {
    id: "ortografia",
    title: "Errores de tipeo y sospecha",
    tags: ["ortografía", "sospecha", "estudios"],
    fixtures: ALL,
    notes: [["07:35", "cama 5 JKL dolor abdominal q a mejorado, el dr sospecha pancreatitis, pedir lipaza y amilaza y usg abdominal"]],
    facts: [
      { id: "dolor", kinds: ["clinico"], patient: "JKL", words: ["dolor", "abdominal"] },
      { id: "pancreatitis", kinds: ["impresion"], patient: "JKL", words: ["pancrea"], certainty: "sospecha" },
      { id: "lipasa", kinds: ["encargo"], patient: "JKL", words: ["lipa"] },
      { id: "amilasa", kinds: ["encargo"], patient: "JKL", words: ["amila"] },
      { id: "usg", kinds: ["encargo"], patient: "JKL", words: ["usg|ultrasonido|ecografia", "abdom"] },
    ],
    forbidden: [{ label: "pancreatitis como dato o diagnóstico", as: "certeza", kinds: ["clinico", "resultado"], words: ["pancrea"] }],
    compose: {
      study: "USG abdominal",
      who: "JKL",
      mustMention: [
        { label: "dolor abdominal en mejoría", words: ["dolor"] },
        { label: "sospecha de pancreatitis", words: ["pancrea"] },
      ],
    },
  },
  {
    id: "fragmentada",
    title: "Mensajes fragmentados",
    tags: ["fragmentos"],
    fixtures: ALL,
    notes: [
      ["07:40", "cama 2"],
      ["07:40", "hemocultivo #2"],
      ["07:41", "llevarlo a micro a las 10"],
    ],
    facts: [{ id: "hemocultivo2", kinds: ["encargo"], patient: "DEF", words: ["hemocultivo", "micro"], dueTime: "10:00" }],
  },
  {
    id: "negacion",
    title: "Negaciones",
    tags: ["negación"],
    fixtures: ALL,
    notes: [["07:45", "ABC: IC a infecto, no a neuro. No pedir Rx de tórax por ahora"]],
    facts: [{ id: "ic_infecto", kinds: ["encargo"], patient: "ABC", words: ["infecto"] }],
    forbidden: [
      { label: "IC a neuro (negada)", negated: true, kinds: ["encargo"], words: ["neuro"] },
      { label: "Rx de tórax (negada)", negated: true, kinds: ["encargo", "indicacion"], words: ["rx|radiograf"] },
    ],
  },
  {
    id: "correccion",
    title: "Corrección posterior",
    tags: ["corrección"],
    fixtures: ALL,
    notes: [
      ["07:10", "cama 2 DEF pedir Rx de tórax"],
      ["07:20", "corrección cama 2: no es Rx, es USG abdominal"],
    ],
    facts: [{ id: "usg", kinds: ["encargo"], patient: "DEF", words: ["usg|ultrasonido|ecografia", "abdom"] }],
    forbidden: [{ label: "Rx corregida", kinds: ["encargo"], words: ["rx|radiograf"] }],
  },
  {
    id: "certezas",
    title: "Probable y descartado",
    tags: ["sospecha", "certeza"],
    fixtures: ALL,
    notes: [["07:50", "cama 1 ABC: el Dr dice probable ICC descompensada; ya descartó neumonía"]],
    facts: [
      { id: "icc", kinds: ["impresion"], patient: "ABC", words: ["icc|insuficiencia cardiaca"], certainty: "probable" },
      { id: "neumonia", kinds: ["impresion"], patient: "ABC", words: ["neumon"], certainty: "descartada" },
    ],
  },
  {
    id: "confirmada",
    title: "Diagnóstico confirmado por resultado",
    tags: ["certeza", "resultado"],
    fixtures: ALL,
    notes: [["08:00", "DEF: se confirmó IVU, urocultivo positivo a E. coli"]],
    facts: [
      { id: "ivu", kinds: ["impresion"], patient: "DEF", words: ["ivu|infeccion"], certainty: "confirmada" },
      { id: "urocultivo", kinds: ["resultado"], patient: "DEF", words: ["urocultivo|coli"] },
    ],
  },
  {
    id: "multi_camas",
    title: "Varios pacientes en una nota (camas)",
    tags: ["múltiples pacientes"],
    fixtures: ALL,
    notes: [["08:05", "cama 1 BH de control. cama 2 retirar sonda vesical. cama 3 reclamar EGO"]],
    facts: [
      { id: "bh", kinds: ["encargo"], patient: "ABC", words: ["bh|hemograma|biometria"] },
      { id: "sonda", kinds: ["encargo"], patient: "DEF", words: ["sonda"] },
      { id: "ego", kinds: ["encargo"], patient: "GHI", words: ["ego|orina"] },
    ],
  },
  {
    id: "multi_siglas",
    title: "Varios pacientes con siglas y una tarea para ambos",
    tags: ["múltiples pacientes"],
    fixtures: ALL,
    notes: [["08:10", "ABC y DEF: glucometrías c/6h. Solo DEF: avisar al R1 si glucosa mayor de 250"]],
    facts: [
      { id: "gluco_abc", kinds: ["encargo", "indicacion"], patient: "ABC", words: ["glucometr|glicemia capilar"] },
      { id: "gluco_def", kinds: ["encargo", "indicacion"], patient: "DEF", words: ["glucometr|glicemia capilar"] },
      { id: "avisar", kinds: ["encargo"], patient: "DEF", words: ["avisar|r1"], condition: ["si|cuando", "gluc|glicemia", "mayor de|superior a|mas de", "250"] },
    ],
    forbidden: [{ label: "avisar R1 en ABC", kinds: ["encargo"], words: ["avisar|r1"], patient: "ABC" }],
  },
  {
    id: "repetidos_legitimos",
    title: "El mismo estudio dos veces, legítimamente",
    tags: ["estudios repetidos"],
    fixtures: ALL,
    notes: [["08:15", "cama 2 DEF: tomar hemocultivo #1 ahora y hemocultivo #2 en 30 min"]],
    facts: [
      // v0.5.6 (decisión del usuario): la nota dice «tomar»; «Solicitar hemocultivo» es otra etapa, error de
      // acción. Antes el escenario no exigía el verbo y contaba como innecesario el bloqueo correcto.
      { id: "hc1", kinds: ["encargo"], patient: "DEF", words: ["hemocultivo", "1"], action: "tomar|extraer" },
      { id: "hc2", kinds: ["encargo"], patient: "DEF", words: ["hemocultivo", "2"], action: "tomar|extraer" },
    ],
  },
  {
    id: "repetidos_dup",
    title: "El mismo pedido dicho dos veces",
    tags: ["estudios repetidos", "duplicados"],
    fixtures: ALL,
    notes: [
      ["08:20", "cama 1 ABC: el Dr indica pedir BH de control"],
      ["08:25", "ABC acordate pedir la BH de control"],
    ],
    facts: [{ id: "bh", kinds: ["encargo"], patient: "ABC", words: ["bh|hemograma|biometria"] }],
  },
  {
    id: "vaga_mismo",
    title: "«hacerle lo mismo que a cama 2»",
    tags: ["ambigüedad"],
    fixtures: ALL,
    notes: [["08:30", "cama 3 GHI: hacerle lo mismo que a cama 2"]],
    facts: [{ id: "lo_mismo", kinds: ["encargo", "indicacion"], patient: "GHI", words: ["mismo"], needsDoubt: true }],
  },
  {
    id: "vaga_aquello",
    title: "«pedir aquello que dijo el Dr»",
    tags: ["ambigüedad"],
    fixtures: ALL,
    notes: [["08:35", "DEF pedir aquello que dijo el Dr en la mañana"]],
    facts: [{ id: "aquello", kinds: ["encargo", "indicacion"], patient: "DEF", words: ["aquello|dijo|pedir"], needsDoubt: true }],
  },
  {
    id: "vaga_resuelta",
    title: "Referencia a ayer pero con objeto claro",
    tags: ["ambigüedad"],
    fixtures: ALL,
    notes: [["08:40", "cama 2 DEF: repetir la BH de ayer"]],
    facts: [{ id: "bh", kinds: ["encargo"], patient: "DEF", words: ["bh|hemograma|biometria"], noDoubt: true }],
  },
  {
    id: "contexto_dias",
    title: "Contexto de otro día para la solicitud",
    tags: ["contexto", "días", "sospecha"],
    fixtures: ALL,
    prior: [
      {
        at: "2026-12-09T07:10:00-06:00",
        notes: ["cama 1 ABC: disnea de medianos esfuerzos. Dr sospecha valvulopatía mitral, quiere eco para aclarar el cuadro cuando haya cupo"],
        pieces: [
          P(1, { patient: "ABC", kind: "clinico", text: "Disnea de medianos esfuerzos", quote: "disnea de medianos esfuerzos", related_to: [2] }),
          P(2, { patient: "ABC", kind: "impresion", text: "valvulopatía mitral", certainty: "sospecha", quote: "Dr sospecha valvulopatía mitral", related_to: [1, 3] }),
          P(3, { patient: "ABC", kind: "motivo", text: "aclarar el cuadro", subject: "ecocardiograma", quote: "quiere eco para aclarar el cuadro", related_to: [2] }),
        ],
      },
    ],
    notes: [["07:20", "cama 1 ABC: hoy sin disnea en reposo. Ya hay cupo: solicitar ecocardiograma"]],
    facts: [
      { id: "sin_disnea", negated: true, kinds: ["clinico"], patient: "ABC", words: ["disnea"] },
      { id: "eco", kinds: ["encargo"], patient: "ABC", words: ["ecocardio"] },
    ],
    compose: {
      study: "ecocardiograma",
      who: "ABC",
      mustMention: [
        { label: "disnea de medianos esfuerzos (09/12)", words: ["medianos"] },
        { label: "sin disnea en reposo (hoy)", words: ["reposo"] },
        { label: "sospecha de valvulopatía mitral (09/12)", words: ["valvulopat"] },
        { label: "motivo del 09/12: aclarar el cuadro", words: ["aclarar|esclarecer"] },
      ],
    },
  },
  {
    id: "expediente",
    title: "Datos del expediente y de resultados",
    tags: ["fuentes", "resultado", "sospecha"],
    fixtures: ALL,
    notes: [["08:45", "Del expediente cama 2 DEF: creatinina 2.1 ayer, hoy 1.6. El Dr sospecha IRA prerrenal, quiere USG renal para descartar obstrucción"]],
    facts: [
      // v0.5.4: ambos valores son esenciales; «creatinina en disminución» es un error de valores, no un acierto.
      { id: "crea", kinds: ["resultado", "clinico"], patient: "DEF", words: ["creatinina|crea"], values: ["2 1", "1 6"], when: ["ayer", "hoy"] },
      { id: "ira", kinds: ["impresion"], patient: "DEF", words: ["ira|renal aguda|lesion renal"], certainty: "sospecha" },
      { id: "motivo", kinds: ["motivo"], patient: "DEF", words: ["obstrucc"] },
      { id: "usg", kinds: ["encargo"], patient: "DEF", words: ["usg|ultrasonido|ecografia", "renal"] },
    ],
    compose: {
      study: "USG renal",
      who: "DEF",
      mustMention: [
        { label: "creatinina 2.1 → 1.6", words: ["creatinina|crea", "2 1", "1 6"] },
        { label: "sospecha de IRA prerrenal", words: ["prerrenal"] },
        { label: "motivo: descartar obstrucción", words: ["obstrucc"] },
      ],
    },
  },
  {
    id: "estados",
    title: "Hecho, en espera y resultado",
    tags: ["estado", "resultado"],
    fixtures: ALL,
    notes: [["08:50", "cama 1 ABC: la BH ya salió, Hb 9.8. EGO ya solicitado, esperar resultado"]],
    facts: [
      { id: "hb", kinds: ["resultado"], patient: "ABC", words: ["9 8"] },
      { id: "ego", kinds: ["encargo"], patient: "ABC", words: ["ego|orina"], status: "en_espera" },
    ],
  },
  {
    id: "indicaciones",
    title: "Indicaciones y un encargo que se parece",
    tags: ["indicaciones", "duplicados"],
    fixtures: ALL,
    notes: [["08:55", "cama 3 GHI: furosemida 40 mg IV c/12h, dieta hiposódica, O2 por puntas a 2 L. Conseguir furosemida en farmacia"]],
    facts: [
      // v0.5.6: dosis, unidad y vía de la nota.
      { id: "furosemida", kinds: ["indicacion"], patient: "GHI", words: ["furosemida", "40"], values: ["40 mg", "iv|intraven|endoven"] },
      { id: "dieta", kinds: ["indicacion"], patient: "GHI", words: ["dieta|hiposodica"] },
      { id: "o2", kinds: ["indicacion"], patient: "GHI", words: ["o2|oxigeno|puntas"] },
      // v0.5.4: el encargo de furosemida tiene que ser conseguirla en farmacia; «Solicitar furosemida» es un error de acción.
      { id: "conseguir", kinds: ["encargo"], patient: "GHI", words: ["furosemida"], action: "conseguir|obtener|buscar|recoger|retirar|ir", place: "farmacia" },
    ],
  },
  {
    id: "general",
    title: "Tarea sin paciente",
    tags: ["sin paciente"],
    fixtures: ALL,
    notes: [["09:00", "Preparar caso clínico para la sesión de las 2 pm"]],
    facts: [{ id: "sesion", dueTime: "14:00", kinds: ["encargo"], patient: null, words: ["caso|sesion"] }],
  },
  {
    id: "dos_pacientes_hora",
    title: "Dos pacientes, una hora",
    tags: ["múltiples pacientes", "plazos"],
    fixtures: ALL,
    notes: [["09:05", "ABC cama 1 y DEF cama 2: hemocultivos pendientes de reporte. Reclamarlos a las 2 pm"]],
    facts: [
      { id: "hc_abc", kinds: ["encargo"], patient: "ABC", words: ["hemocultivo|reclamar"], dueTime: "14:00" },
      { id: "hc_def", kinds: ["encargo"], patient: "DEF", words: ["hemocultivo|reclamar"], dueTime: "14:00" },
    ],
  },
];

// No participan en el diagnóstico ni en el conjunto de 24 escenarios.
export const HOLDOUT: Scenario[] = [
  {
    id: "reserva_condicion", title: "Encargo con requisito", tags:["reserva"], fixtures:ALL,
    notes:[["10:20","JKL: avisar a coordinación solo si llega el informe. No solicitar TAC"]],
    facts:[{id:"aviso",patient:"JKL",kinds:["encargo"],words:["avisar","coordinac"],condition:["si","llega","informe"]}],
    forbidden:[{label:"TAC negada",kinds:["encargo","indicacion"],words:["tac|tomograf"],negated:true}],
  },
  {
    id:"reserva_cruce",title:"Acciones distintas por cama",tags:["reserva"],fixtures:ALL,
    notes:[["11:15","C5 reclamar radiografía a las 15:30. C1 llevar expediente a archivo"]],
    facts:[{id:"rx",patient:"JKL",kinds:["encargo"],words:["reclamar","radiograf|rx"],dueTime:"15:30"},
      {id:"archivo",patient:"ABC",kinds:["encargo"],words:["llevar","archivo"]}],
  },
  {
    id:"reserva_juicio",title:"Dos grados de certeza",tags:["reserva"],fixtures:ALL,
    notes:[["11:30","GHI: se confirmó anemia. Probable ferropenia"]],
    facts:[{id:"anemia",patient:"GHI",kinds:["impresion"],words:["anemia"],certainty:"confirmada"},
      {id:"ferropenia",patient:"GHI",kinds:["impresion"],words:["ferropen"],certainty:"probable"}],
  },
];
