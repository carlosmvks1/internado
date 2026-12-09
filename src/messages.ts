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

export const HELP = `Ronda MD · v0.5.0

Durante el pase escribí tus pendientes como mensajes normales. Cada nota guardada recibe 👍; si no ves el 👍, la nota todavía no llegó.

/pase — abrir jornada y empezar a anotar
/bandeja — ver las notas guardadas sin procesar
/procesar — convertir las notas en un borrador de tareas (IA)
/pendientes — tablero con todas tus tareas
/pacientes — fichas de tus pacientes
/paciente 5 — abrir o crear la ficha de la cama 5
/espera — tareas en espera
/cerrar — cerrar la jornada (las notas no se borran)
/ayuda — esta ayuda

Cómo funciona:
1. Anotás durante el pase (cada nota recibe 👍).
2. /procesar: te muestro las tareas que entendí, en un solo mensaje. Si alguna sobra, tocá su número y no se agrega; ✏️ Corregir para cambiarla. Después ➕ Agregar a pendientes.
3. /pendientes: tu tablero; arriba lo vencido y lo que tiene plazo más próximo. Tocá el número de una tarea y después ✓ Hecha: vuelve solo al tablero actualizado. Si te equivocaste, ↩ Deshacer (hasta 15 min).

Avisos: si escribís una hora ("Rx antes 11"), te aviso 15 min antes y otra vez si vence (🔴). Desde el aviso podés marcarla ✓ Hecha, posponer el aviso (el plazo no cambia) o cambiar el plazo. Sin hora escrita no hay aviso.
Tareas en espera: al pasarla a ⏸ En espera elegí 🔔 1 h / 2 h / 4 h / próximas 7:00 y te pregunto si ya salió. Si Telegram falla, reintento varias horas; si un aviso no llega, te lo cuento cuando vuelva la conexión.
Fichas: /paciente 5 crea la ficha de la cama 5 (o usá una letra). Ahí guardás sexo, edad, peso, servicio, sala, diagnósticos y antecedentes. Nunca el nombre ni el número de historia: esos van a mano en la hoja; si escribís un número de historia o identidad, no lo guardo.
Próximamente: contexto clínico del pase y del expediente, borradores de evolución y de interconsulta.`;

export const SAVED_EMOJI = "👍";

export const COMING_SOON: Record<string, string> = {
  entrega: "una próxima versión",
  evolucion: "una próxima versión",
  ic: "una próxima versión",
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
  { command: "pacientes", description: "Fichas de pacientes" },
  { command: "cerrar", description: "Cerrar jornada (no borra notas)" },
  { command: "ayuda", description: "Cómo usar Ronda MD" },
];
