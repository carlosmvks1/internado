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

export const HELP = `Ronda MD · v0.1 (captura silenciosa)

Escribí tus pendientes como mensajes normales. Cada nota guardada recibe 👍; si no ves el 👍, la nota todavía no llegó.

/pase — abrir jornada y empezar a anotar
/bandeja — ver las notas guardadas sin procesar
/cerrar — cerrar la jornada (las notas no se borran)
/ayuda — esta ayuda

Próximamente: /procesar, /pendientes, /espera, /entrega.`;

export const SAVED_EMOJI = "👍";

export const COMING_SOON: Record<string, string> = {
  procesar: "v0.2",
  pendientes: "v0.3",
  espera: "v0.3",
  entrega: "v0.3",
};

export function comingSoon(command: string, version: string): string {
  return `/${command} llega en ${version}. Tus notas siguen guardadas: /bandeja.`;
}

export const UNSUPPORTED_MEDIA =
  "⚠️ Por ahora solo guardo texto. Este mensaje NO quedó registrado; escribilo como texto.";

export const EDIT_IGNORED = "⚠️ Esa nota ya fue procesada; la edición no se aplicó.";

export const SAVED_FALLBACK = "✓ guardada";

/** Menú de comandos que muestra Telegram (botón "Menú" en el iPhone). */
export const BOT_COMMANDS = [
  { command: "pase", description: "Abrir jornada y anotar" },
  { command: "bandeja", description: "Notas guardadas sin procesar" },
  { command: "cerrar", description: "Cerrar jornada (no borra notas)" },
  { command: "ayuda", description: "Cómo usar Ronda MD" },
];
