/** Textos que ve el usuario y formato de horas. */

export function formatTime(iso: string | Date, timeZone: string): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("es-HN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export const HELP = `Ronda MD · v0.3

Durante el pase escribí tus pendientes como mensajes normales. Cada nota guardada recibe 👍; si no ves el 👍, la nota todavía no llegó.

/pase — abrir jornada y empezar a anotar
/bandeja — ver las notas guardadas sin procesar
/procesar — convertir las notas en un borrador de tareas (IA)
/pendientes — lista de trabajo con botones
/espera — tareas en espera
/cerrar — cerrar la jornada (las notas no se borran)
/ayuda — esta ayuda

El borrador llega en un solo mensaje: tocá un número para quitar o poner esa tarea, ✏️ Editar para cambiar una, y ✓ Guardar. Las tareas con ⚠️ tienen dudas y no se guardan hasta que las toques.
Próximamente: /entrega.`;

export const SAVED_EMOJI = "👍";

export const COMING_SOON: Record<string, string> = {
  entrega: "v0.3",
};

export function comingSoon(command: string, version: string): string {
  return `/${command} llega en ${version}. Tus notas siguen guardadas: /bandeja.`;
}

export const UNSUPPORTED_MEDIA =
  "⚠️ Por ahora solo guardo texto. Este mensaje NO quedó registrado; escribilo como texto.";

export const EDIT_IGNORED =
  "⚠️ Esa nota ya está en un borrador o fue procesada; la edición no se aplicó. Corregí la tarea con ✏️ Editar.";

export const SAVED_FALLBACK = "✓ guardada";

/** Menú de comandos que muestra Telegram (botón "Menú" en el iPhone). */
export const BOT_COMMANDS = [
  { command: "pase", description: "Abrir jornada y anotar" },
  { command: "bandeja", description: "Notas guardadas sin procesar" },
  { command: "procesar", description: "Convertir notas en tareas (IA)" },
  { command: "pendientes", description: "Lista de trabajo" },
  { command: "espera", description: "Tareas en espera" },
  { command: "cerrar", description: "Cerrar jornada (no borra notas)" },
  { command: "ayuda", description: "Cómo usar Ronda MD" },
];
