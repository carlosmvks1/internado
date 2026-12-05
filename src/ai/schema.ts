import { z } from "zod";

/** Categorías de tareas (plan maestro §6.3). */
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

export const TaskDraftSchema = z.object({
  n: z.number().int().min(1).describe("Número de la tarea dentro de este borrador, empezando en 1"),
  patient: z.string().min(1).nullable().describe("Identificador tal como se anotó (A, B, C12...). null si no es de un paciente"),
  category: z.enum(CATEGORIES),
  action: z.string().min(1).describe("Acción breve, fiel a lo anotado, en español"),
  status: z.enum(["pendiente", "en_espera", "hecha"]),
  due_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .describe("Hora explícita en formato HH:MM de 24 h; null si no se anotó una hora"),
  due_kind: z.enum(["antes_de", "a_las"]).nullable(),
  due_text: z.string().nullable().describe("Plazo no horario tal como se anotó (ej. 'mañana'); null si no hay"),
  depends_on: z.number().int().min(1).nullable().describe("n de la tarea que debe completarse antes"),
  source_notes: z.array(z.number().int().min(1)).min(1).describe("Números de TODAS las notas que originan o modifican esta tarea"),
  doubt: z.string().nullable().describe("Pregunta para el usuario si la acción o el dato es ambiguo; null si está claro"),
});

export const NoActionSchema = z.object({
  note: z.number().int().min(1),
  reason: z.string().min(1),
});

export const DraftSchema = z.object({
  tasks: z.array(TaskDraftSchema),
  no_action: z.array(NoActionSchema).describe("Notas que no generan tareas propias (sin pendientes, o solo modifican otra tarea ya listada no van aquí)"),
});

export type TaskDraft = z.infer<typeof TaskDraftSchema>;
export type Draft = z.infer<typeof DraftSchema>;

/** JSON Schema para el modo de salida estructurada del modelo. */
export const DRAFT_JSON_SCHEMA = z.toJSONSchema(DraftSchema, { target: "draft-7" });
