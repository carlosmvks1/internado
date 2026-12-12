import { z } from "zod";

/** Categorías de encargos (plan maestro §6.3). */
export const CATEGORIES = [
  "laboratorio",
  "imagen",
  "interconsulta",
  "procedimiento",
  "evaluacion",
  "comunicacion",
  "documentacion",
  "egreso",
  "academico",
  "logistica",
] as const;

/**
 * Tipos de pieza (docs/v0.5-expediente.md §5). Una nota puede dar varias, o ninguna tarea.
 * Solo los encargos van a /pendientes; el resto queda en el registro del ingreso.
 */
export const PIECE_KINDS = ["clinico", "impresion", "motivo", "indicacion", "resultado", "encargo"] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

/** Certeza de una impresión. Por defecto «sospecha»: nunca se sube sin que la nota lo diga. */
export const CERTAINTIES = ["sospecha", "probable", "confirmada", "descartada"] as const;
export type Certainty = (typeof CERTAINTIES)[number];

export const SOURCES = ["pase", "expediente", "resultado", "propio"] as const;
export type Source = (typeof SOURCES)[number];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Lo que se le pide al modelo: todos los campos presentes (null donde no aplica). */
const ModelPiece = z.object({
  n: z.number().int().min(1).describe("Número de la pieza dentro de este borrador, empezando en 1"),
  patient: z.string().min(1).nullable().describe("Paciente tal como se anotó (A, C12, cama 1, 1). null si no es de un paciente"),
  kind: z.enum(PIECE_KINDS),
  text: z.string().min(1).describe("Redacción breve y fiel, en español, sin agregar nada"),
  quote: z.string().min(1).describe("Frase EXACTA de la nota de donde sale la pieza"),
  certainty: z.enum(CERTAINTIES).nullable().describe("Solo impresion: sospecha salvo que la nota diga otra cosa. null en los demás"),
  subject: z.string().nullable().describe("Estudio, interconsulta o indicación al que se refiere (ej. 'ecocardiograma'); null si no aplica"),
  related_to: z.array(z.number().int().min(1)).describe("n de otras piezas relacionadas (motivo → encargo, impresión → encargo)"),
  source: z.enum(SOURCES).describe("pase (lo dijo el Dr o se vio en el pase), expediente, resultado o propio"),
  category: z.enum(CATEGORIES).nullable().describe("Solo encargo; null en los demás"),
  status: z.enum(["pendiente", "en_espera", "hecha"]).nullable().describe("Solo encargo; null en los demás"),
  due_time: z.string().regex(HHMM).nullable().describe("Solo encargo: hora explícita HH:MM de 24 h; null si no se anotó"),
  due_kind: z.enum(["antes_de", "a_las"]).nullable(),
  due_text: z.string().nullable().describe("Solo encargo: plazo no horario tal como se anotó (ej. 'mañana')"),
  depends_on: z.number().int().min(1).nullable().describe("Solo encargo: n del encargo que debe completarse antes"),
  source_notes: z.array(z.number().int().min(1)).min(1).describe("Números de TODAS las notas que originan o modifican esta pieza"),
  doubt: z.string().nullable().describe("Pregunta para el usuario si algo es ambiguo; null si está claro"),
});

export const NoActionSchema = z.object({
  note: z.number().int().min(1),
  reason: z.string().min(1),
});

const ModelDraft = z.object({
  pieces: z.array(ModelPiece),
  no_action: z.array(NoActionSchema).describe("Solo notas que dicen explícitamente que no hay nada (ni información ni tareas)"),
});

/** JSON Schema para el modo de salida estructurada del modelo. */
export const DRAFT_JSON_SCHEMA = z.toJSONSchema(ModelDraft, { target: "draft-7" });

/**
 * Lo que acepta el validador: igual que el del modelo, pero tolerante con campos ausentes
 * (y con el formato anterior { tasks: [...] }, que se lee como encargos).
 */
export const PieceSchema = z.object({
  n: z.number().int().min(1),
  patient: z.string().min(1).nullable(),
  kind: z.enum(PIECE_KINDS).default("encargo"),
  text: z.string().min(1).optional(),
  action: z.string().min(1).optional(),
  quote: z.string().nullable().default(null),
  certainty: z.enum(CERTAINTIES).nullable().default(null),
  subject: z.string().nullable().default(null),
  related_to: z.array(z.number().int().min(1)).default([]),
  source: z.enum(SOURCES).default("pase"),
  category: z.enum(CATEGORIES).nullable().default(null),
  status: z.enum(["pendiente", "en_espera", "hecha"]).nullable().default(null),
  due_time: z.string().regex(HHMM).nullable().default(null),
  due_kind: z.enum(["antes_de", "a_las"]).nullable().default(null),
  due_text: z.string().nullable().default(null),
  depends_on: z.number().int().min(1).nullable().default(null),
  source_notes: z.array(z.number().int().min(1)).min(1),
  doubt: z.string().nullable().default(null),
});

export const DraftSchema = z.preprocess(
  (raw) => {
    const o = raw as { tasks?: unknown; pieces?: unknown } | null;
    return o && typeof o === "object" && o.pieces === undefined && Array.isArray(o.tasks) ? { ...o, pieces: o.tasks } : raw;
  },
  z.object({ pieces: z.array(PieceSchema), no_action: z.array(NoActionSchema).default([]) }),
);

type ParsedPiece = z.infer<typeof PieceSchema>;
/** Pieza ya normalizada por el validador: text siempre presente; en encargos, categoría y estado. */
export type Piece = Omit<ParsedPiece, "text" | "action" | "category" | "status"> & {
  text: string;
  category: (typeof CATEGORIES)[number] | null;
  status: "pendiente" | "en_espera" | "hecha";
};
export interface Draft {
  pieces: Piece[];
  no_action: z.infer<typeof NoActionSchema>[];
}
