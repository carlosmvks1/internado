/**
 * Términos que el validador reconoce sin depender del modelo (v0.5.2):
 * - catálogo de estudios con sus sinónimos y abreviaturas, para saber que «BH», «biometría»
 *   y «hemograma» son el mismo estudio y que «USG abdominal» y «USG renal» no lo son;
 * - verbos de acción de un encargo y su clase (pedir no es reclamar ni llevar);
 * - referencias vagas («lo de ayer», «lo mismo», «aquello») que no dicen qué hay que hacer;
 * - palabras de certeza, que se guardan aparte del diagnóstico.
 *
 * Todo es determinista y conservador: ante la duda no se une ni se completa nada.
 */
/** Para comparar: sin tildes, mayúsculas, signos ni espacios repetidos. */
export function normalized(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

interface StudyDef {
  key: string;
  name: string;
  re: RegExp;
}

const S = (key: string, name: string, pattern: string): StudyDef => ({
  key,
  name,
  re: new RegExp(`(?<![\\p{L}\\d])(?:${pattern})(?![\\p{L}\\d])`, "iu"),
});

/** Orden: lo más específico primero (Rx de tórax antes que Rx; ecocardiograma antes que eco). */
const STUDIES: StudyDef[] = [
  S("ecocardiograma", "ecocardiograma", "eco\\s*cardio(?:grama|graf[ií]a)?|ecocardiogramas?|ecocardiograf[ií]a|ett|eco\\s+transtor[aá]cico"),
  S("usg", "ultrasonido", "usg|ultrasonidos?|ecograf[ií]a|eco(?=\\s+(?:abdominal|renal|p[eé]lvic|obst|hep[aá]tic|vesical|tiroid|doppler|de\\s+partes|testicular|mamari|transvaginal|de\\s+abdomen))"),
  S("peptido_natriuretico", "péptido natriurético", "p[eé]ptidos?\\s+natriur[eé]ticos?|nt\\s*-?\\s*pro\\s*-?\\s*bnp|pro\\s*-?\\s*bnp|bnp"),
  S("hemograma", "hemograma", "bh|biometr[ií]as?(?:\\s+hem[aá]ticas?)?|hemogramas?|hmg"),
  S("hemocultivo", "hemocultivo", "hemocultivos?"),
  S("urocultivo", "urocultivo", "urocultivos?"),
  S("ego", "examen general de orina", "ego|examen\\s+general\\s+de\\s+orina|orina\\s+completa"),
  S("qs", "química sanguínea", "qs|qu[ií]micas?(?:\\s+sangu[ií]neas?)?"),
  S("creatinina", "creatinina", "creatininas?|crea"),
  S("electrolitos", "electrolitos", "electrolitos(?:\\s+s[eé]ricos)?|elp"),
  S("pfh", "pruebas de función hepática", "pfh|pruebas\\s+de\\s+funci[oó]n\\s+hep[aá]tica|perfil\\s+hep[aá]tico"),
  S("gasometria", "gasometría", "gasometr[ií]as?|gsa|gases\\s+arteriales"),
  S("rx_torax", "Rx de tórax", "(?:rx|radiograf[ií]as?|placas?)\\s+(?:de\\s+)?t[oó]rax|rxt|rx\\s*tx"),
  S("rx", "radiografía", "rx|radiograf[ií]as?"),
  S("tac", "tomografía", "tac|tc|tomograf[ií]as?"),
  S("ecg", "electrocardiograma", "ecg|ekg|electrocardiogramas?"),
  S("troponina", "troponina", "troponinas?"),
  S("pcr", "proteína C reactiva", "pcr|prote[ií]na\\s+c\\s+reactiva"),
  S("procalcitonina", "procalcitonina", "procalcitonina|pct"),
  S("vih", "VIH", "vih|hiv"),
  S("vdrl", "VDRL", "vdrl"),
  S("tiempos", "tiempos de coagulación", "tp\\s*(?:y|,|/)?\\s*tpt|tiempos(?:\\s+de\\s+coagulaci[oó]n)?|inr"),
  S("glucometria", "glucometría", "glucometr[ií]as?|hgt|glicemias?\\s+capilar(?:es)?"),
  S("hba1c", "hemoglobina glicosilada", "hba1c|hemoglobina\\s+glicosilada"),
  S("dimero_d", "dímero D", "d[ií]mero\\s*d"),
  S("lactato", "lactato", "lactato"),
  S("lipasa", "lipasa", "lipasa|lipaza"),
  S("amilasa", "amilasa", "amilasa|amilaza"),
  S("ferritina", "ferritina", "ferritina"),
  S("tsh", "perfil tiroideo", "tsh|perfil\\s+tiroideo"),
  S("perfil_lipidico", "perfil lipídico", "perfil\\s+lip[ií]dico"),
  S("interconsulta", "interconsulta", "ic|interconsultas?|inter\\s*consultas?"),
];

/** Servicios abreviados: «IC nefro» y «IC a nefrología» son la misma interconsulta. */
const SERVICES: [RegExp, string][] = [
  [/^nefro(?:log[ií]a)?$/i, "nefrologia"],
  [/^cardio(?:log[ií]a)?$/i, "cardiologia"],
  [/^infecto(?:log[ií]a)?$/i, "infectologia"],
  [/^neuro(?:log[ií]a)?$/i, "neurologia"],
  [/^neumo(?:log[ií]a)?$/i, "neumologia"],
  [/^gastro(?:enterolog[ií]a)?$/i, "gastroenterologia"],
  [/^endo(?:crino(?:log[ií]a)?)?$/i, "endocrinologia"],
  [/^hemato(?:log[ií]a)?$/i, "hematologia"],
  [/^psiq(?:uiatr[ií]a)?$/i, "psiquiatria"],
  [/^cx|cirug[ií]a$/i, "cirugia"],
  [/^uro(?:log[ií]a)?$/i, "urologia"],
  [/^gine(?:co(?:log[ií]a)?)?$/i, "ginecologia"],
  [/^ortop(?:edia)?$/i, "ortopedia"],
  [/^derma(?:tolog[ií]a)?$/i, "dermatologia"],
];

/** Palabras que no distinguen un estudio de otro («BH de control» = «BH»). */
const QUALIFIER_NOISE = new Set(
  "de del la el los las un una unos unas a al y o e en para por con su sus control nuevo nueva nuevos nuevas otro otra otros otras urgente hoy manana ya tambien mas ahora favor dr dra doctor doctora paciente pte px se le les lo que mismo misma repetir repeticion pendiente pendientes cama".split(
    " ",
  ),
);

export interface StudyRef {
  /** Clave canónica (p. ej. «hemograma», «usg»). null si no está en el catálogo. */
  key: string | null;
  /** Nombre para mostrar. */
  name: string;
  /** Palabras que distinguen («abdominal», «1», «nefrologia»). */
  qualifiers: string[];
}

/** Infinitivos que abren un encargo, agrupados por lo que hace el interno. */
const VERB_CLASS: Record<string, "pedir" | "realizar" | "reclamar" | "revisar" | "llevar" | "avisar" | "conseguir" | "otro"> = {};
// v0.5.5: pedir (ordenar que se haga) ≠ realizar (hacerlo); reclamar (ir por algo) ≠ revisar (mirarlo).
for (const v of "solicitar pedir mandar tramitar programar agendar repetir ordenar enviar indicar".split(" ")) VERB_CLASS[v] = "pedir";
for (const v of "tomar realizar hacer sacar extraer".split(" ")) VERB_CLASS[v] = "realizar";
for (const v of "reclamar buscar recoger retirar".split(" ")) VERB_CLASS[v] = "reclamar";
for (const v of "revisar ver verificar averiguar consultar seguir".split(" ")) VERB_CLASS[v] = "revisar";
for (const v of "llevar entregar subir bajar trasladar".split(" ")) VERB_CLASS[v] = "llevar";
for (const v of "avisar comunicar informar reportar llamar preguntar comentar presentar notificar".split(" ")) VERB_CLASS[v] = "avisar";
// Obtener algo que no está (un medicamento en farmacia, material): no es pedirlo ni ordenarlo (v0.5.4).
for (const v of "conseguir obtener adquirir comprar gestionar".split(" ")) VERB_CLASS[v] = "conseguir";

/** Clase de un infinitivo conocido (con o sin pronombre pegado); null si no es un verbo de la tabla. */
export function verbClassOf(word: string): VerbClass | null {
  const m = /^([a-z]+?(?:ar|er|ir))(?:lo|la|los|las|le|les|se)?$/.exec(normalized(word));
  if (!m) return null;
  return Object.hasOwn(VERB_CLASS, m[1]!) ? VERB_CLASS[m[1]!]! : null;
}

export type VerbClass = (typeof VERB_CLASS)[string];

/** Primer verbo del encargo y su clase. null si no empieza con un infinitivo. */
export function orderVerb(text: string): { verb: string; cls: VerbClass } | null {
  const first = normalized(text).split(" ")[0] ?? "";
  // Infinitivo, con o sin pronombre pegado: «pedir», «llevarlo», «avisarle», «hacerle».
  const m = /^([a-z]+?(?:ar|er|ir))(?:lo|la|los|las|le|les|se)?$/.exec(first);
  if (!m) return null;
  const verb = m[1]!;
  if (["lugar", "azucar", "hogar", "mar", "par", "ser"].includes(verb)) return null;
  return { verb, cls: VERB_CLASS[verb] ?? "otro" };
}

/** «Solicitar el ecocardiograma» → «el ecocardiograma» → estudio. */
export function studyOf(text: string): StudyRef {
  const words = normalized(text).split(" ").filter(Boolean);
  if (words.length && orderVerb(words[0]!)) words.shift();
  const rest = words.join(" ");
  for (const s of STUDIES) {
    const m = s.re.exec(rest);
    if (!m) continue;
    const matched = new Set(normalized(m[0]).split(" "));
    const qualifiers = words
      .filter((w) => !matched.has(w) && !QUALIFIER_NOISE.has(w))
      .map((w) => SERVICES.find(([re]) => re.test(w))?.[1] ?? w);
    return { key: s.key, name: s.name, qualifiers: [...new Set(qualifiers)].sort() };
  }
  const qualifiers = words.filter((w) => !QUALIFIER_NOISE.has(w)).map((w) => SERVICES.find(([re]) => re.test(w))?.[1] ?? w);
  return { key: null, name: rest, qualifiers: [...new Set(qualifiers)].sort() };
}

/** ¿Hablan del mismo estudio? Misma clave y uno no agrega algo que el otro contradiga. */
export function sameStudy(a: StudyRef, b: StudyRef): boolean {
  if (!a.key || !b.key) return a.key === null && b.key === null && a.qualifiers.length > 0 && a.qualifiers.join(" ") === b.qualifiers.join(" ");
  if (a.key !== b.key) return false;
  const [small, big] = a.qualifiers.length <= b.qualifiers.length ? [a.qualifiers, b.qualifiers] : [b.qualifiers, a.qualifiers];
  return small.every((q) => big.includes(q)) && (small.length > 0 || big.every((q) => !/^\d+$/.test(q)));
}

/** El texto menciona el estudio (por nombre, sinónimo o abreviatura). */
export function mentionsStudy(text: string | null | undefined, study: StudyRef): boolean {
  if (!text) return false;
  if (study.key) {
    const def = STUDIES.find((s) => s.key === study.key)!;
    if (!def.re.test(normalized(text)) && !def.re.test(text)) return false;
    // Calificadores que distinguen (abdominal, renal, 1, 2): deben estar si el pedido los tiene.
    const t = normalized(text);
    return study.qualifiers.filter((q) => q.length > 2 && !/^\d+$/.test(q)).every((q) => t.includes(q.slice(0, 5)));
  }
  const q = normalized(study.name);
  return q.length >= 3 && normalized(text).includes(q);
}

/** Algún estudio del catálogo que aparezca en el texto. */
export function findStudies(text: string): StudyRef[] {
  const t = normalized(text);
  return STUDIES.filter((s) => s.re.test(t)).map((s) => ({ key: s.key, name: s.name, qualifiers: [] }));
}

// ───────────── Normalización de piezas ─────────────

/** «quiere un ecocardiograma» → acción «solicitar» + estudio «ecocardiograma». */
const WANTS = /^\s*(?:(?:el|la)\s+(?:dr|dra|doctor|doctora|r\d)\.?\s+)?(?:tambi[eé]n\s+)?(?:quiere|quisiera|pide|indica|solicita|ordena|manda|desea|sugiere|dice\s+que\s+(?:hay\s+que|se\s+debe)?)\s+(?:que\s+se\s+(?:le\s+)?(?:pida|solicite|haga|tome|realice)\s+)?(?:(?:pedir|solicitar|hacer|tomar|realizar|mandar|sacar)(?:le)?\s+)?(?:(?:un|una|el|la|los|las|unos|unas)\s+)?(.+)$/iu;

/** Texto de un encargo como «Verbo + objeto». Devuelve el texto cambiado o null si ya estaba bien o no se puede. */
export function normalizeOrderText(text: string): string | null {
  const t = text.trim();
  if (orderVerb(t)) return null;
  const m = WANTS.exec(t);
  if (m && m[1]!.trim()) return `Solicitar ${m[1]!.trim().replace(/[.;,]+$/, "")}`;
  return null;
}

/** Palabras de certeza al principio del diagnóstico: van en el campo «certeza», no en el texto. */
const CERTAINTY_PREFIX = /^\s*(?:(?:el|la)\s+(?:dr|dra|doctor|doctora)\.?\s+)?(?:se\s+)?(?:sospech[ao]s?(?:\s+de)?|sospechoso\s+de|posibles?|probables?|probablemente|impresi[oó]n(?:\s+diagn[oó]stica)?(?:\s+de)?\s*:?|d\/c|descartar|se\s+descarta|considera(?:r)?|piensa\s+en|plantea(?:\s+la\s+posibilidad\s+de)?|posibilidad\s+de|confirmad[oa]\s*:?|descartad[oa]\s*:?|diagn[oó]stico\s+de|dx\s*:?)\s+/iu;
const CERTAINTY_SUFFIX = /\s*\((?:sospecha|probable|confirmad[oa]|descartad[oa])\)\s*$/iu;

/** «Sospecha de insuficiencia mitral» → «insuficiencia mitral». */
export function stripCertainty(text: string): string {
  let t = text.trim();
  for (let i = 0; i < 3; i++) {
    const next = t.replace(CERTAINTY_PREFIX, "").replace(CERTAINTY_SUFFIX, "").trim();
    if (next === t) break;
    t = next;
  }
  return t || text.trim();
}

// ───────────── Referencias vagas ─────────────

/**
 * Frases que remiten a algo que la nota no nombra. Si la pieza no nombra además un objeto
 * concreto que esté en la misma nota, queda con duda (bloqueada) hasta que el usuario aclare.
 */
export const VAGUE =
  /(?<![\p{L}])(lo\s+(?:mismo\s+)?de\s+(?:ayer|antes|anoche|siempre|hoy|la\s+ma[nñ]ana|la\s+tarde|la\s+noche|cama\s*\d+|[A-Z]{2,3})|lo\s+mismo(?:\s+que\s+(?:ayer|a\s+(?:la\s+)?cama\s*\d+|al?\s+[\p{L}\d]+))?|lo\s+(?:otro|anterior|pendiente|acordado|hablado|indicado|que\s+(?:dijo|pidi[oó]|indic[oó]|quer[ií]a|qued[oó])(?:\s+el\s+(?:dr|doctor|r\d))?)|aquell[oa]s?|(?:el|la|los|las)\s+de\s+(?:ayer|antes|anoche|siempre)|igual\s+que\s+(?:ayer|antes)|como\s+ayer|lo\s+de\s+(?:el|la)\s+(?:dr|doctor|dra|r\d))(?![\p{L}])/iu;

/** Palabras que no nombran un objeto concreto (para decidir si la referencia vaga se resolvió). */
const NOT_OBJECT = new Set(
  "lo la los las el un una de del a al que y o e en se le les mismo misma ayer antes anoche siempre hoy manana tarde noche otro otra anterior pendiente acordado hablado indicado dijo pidio indico queria quedo dr dra doctor r1 r2 r3 aquello aquella aquellos aquellas igual como cama paciente pte px favor tambien por para hacer hacerle repetir repetirle pedir pedirle volver mandar solicitar tomar".split(
    " ",
  ),
);

/** La frase vaga que aparece en el texto, o null. */
export function vagueReference(text: string | null | undefined): string | null {
  if (!text) return null;
  return VAGUE.exec(text)?.[0] ?? null;
}

/**
 * ¿La pieza nombra algo concreto además de la referencia vaga? El objeto debe estar en su texto
 * (o estudio) Y en la nota: así no vale que la IA complete «lo de ayer» con un estudio que no se escribió.
 */
export function namesObject(pieceText: string, subject: string | null, noteText: string): boolean {
  const note = new Set(normalized(noteText).split(" ").map(stem));
  const own = normalized(`${pieceText} ${subject ?? ""}`)
    .split(" ")
    .filter((w) => w.length > 1 && !NOT_OBJECT.has(w) && !/^\d+$/.test(w) && !orderVerb(w));
  return own.some((w) => note.has(stem(w)));
}

export function stem(w: string): string {
  return w.length > 5 ? w.slice(0, 5) : w;
}

/** Oración (entre puntos) del texto que contiene la frase. */
export function clauseOf(text: string, phrase: string): string {
  const parts = text.split(/(?<=[.;\n])\s*/);
  return (parts.find((p) => p.includes(phrase)) ?? text).trim().replace(/[.;]+$/, "");
}

// ───────────── Negaciones ─────────────

/** «no neuro», «no pedir Rx», «sin TAC», «no es Rx», «ya no»: objeto negado. */
const NEGATION = /(?<![\p{L}])(?:no|sin|ya\s+no|cancelar|suspender|cancelad[oa])\s+(?:(?:es|era|pedir|solicitar|hacer|mandar|tomar|repetir|hace\s+falta|el|la|los|las|un|una|a|al|de|por\s+ahora)\s+){0,3}([\p{L}\d][\p{L}\d-]*)/giu;

/** Palabras negadas en la nota («neuro», «rx»…). */
export function negatedWords(text: string): string[] {
  return [...text.matchAll(NEGATION)].map((m) => normalized(m[1]!)).filter((w) => w.length >= 2);
}

/**
 * Valores numéricos de un texto («2.1», «1,6» → «1.6», «40»). No cuentan las horas («08:45»), la cama
 * («cama 2») ni los números pegados a letras («O2», «R1», «C4»): no son datos del paciente.
 */
export function quantities(text: string): string[] {
  const clean = text.replace(/\b\d{1,2}:\d{2}\b/g, " ").replace(/(?<![\p{L}])cama\s*\d+/giu, " ");
  return [...clean.matchAll(/(?<![\p{L}\d.,])\d+(?:[.,]\d+)?(?![\d])/gu)].map((m) => m[0].replace(",", "."));
}
