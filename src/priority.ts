import type { DueKind, Priority } from "./db";

/**
 * Prioridad sugerida por reglas explícitas (spec §6.5), no por la IA.
 * P0 nunca se asigna automáticamente: requiere comunicación inmediata con el equipo.
 */
export function suggestPriority(t: {
  category: string;
  due_time: string | null;
  depends_on: number | null;
  sourceText: string;
}): Priority {
  if (/(?<![\p{L}])(urgente|urge|stat|inmediat[oa])(?![\p{L}])/iu.test(t.sourceText)) return "P1";
  if (t.due_time) return "P2";
  if (t.category === "academico") return "P4";
  if (t.depends_on !== null) return "P2";
  return "P3";
}

export type ParsedDue = {
  due_time: string | null;
  due_kind: DueKind | null;
  due_text: string | null;
  /** "mañana" / "hoy" escrito antes de la hora. null = la próxima vez que llegue esa hora. */
  day: "hoy" | "mañana" | null;
};

/**
 * Interpreta el plazo que escribe el usuario al editar:
 * "10", "10:30", "10 am", "3 pm", "antes 11", "antes de las 9:15", "mañana 10", "hoy 15:30",
 * "mañana" (sin hora: no genera avisos), "-" (sin plazo).
 */
export function parseDue(input: string): ParsedDue | null {
  const full = input.trim();
  if (!full) return null;
  if (/^(-|—|ninguno|ninguna|sin plazo|sin hora)$/i.test(full)) {
    return { due_time: null, due_kind: null, due_text: null, day: null };
  }
  const dayMatch = /^(hoy|mañana)\s+(?=\S)/i.exec(full);
  const day = dayMatch ? (dayMatch[1]!.toLowerCase() as "hoy" | "mañana") : null;
  const s = dayMatch ? full.slice(dayMatch[0].length) : full;
  const m = /^(antes(?:\s+de)?(?:\s+las?)?\s+)?(?:a\s+las?\s+)?(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.?\s?m\.?|p\.?\s?m\.?)?$/i.exec(s);
  if (m) {
    let h = Number(m[2]);
    const min = Number(m[3] ?? 0);
    const ampm = m[4]?.toLowerCase().replace(/[.\s]/g, "");
    if (ampm === "pm" && h < 12) h += 12;
    if (ampm === "am" && h === 12) h = 0;
    if (h > 23 || min > 59) return null;
    return {
      due_time: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
      due_kind: m[1] ? "antes_de" : "a_las",
      due_text: null,
      day,
    };
  }
  if (/\d{1,2}[:.]\d{2}/.test(s) || full.length > 40) return null; // hora mal escrita o texto largo
  // Sin hora (p. ej. "mañana"): se guarda como texto y no genera avisos.
  return { due_time: null, due_kind: null, due_text: full, day: null };
}
