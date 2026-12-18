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

export const HELP_IC = "/ic 1 — preparar una interconsulta (Mini App)";

export const HELP = `Ronda MD · v0.7.2
Cada nota que escribís recibe 👍 cuando quedó guardada; sin 👍, todavía no llegó.

🛏 PACIENTES
/nuevo ABC 5 — ingresar (siglas y cama)
/pacientes — censo, una línea por paciente
/ronda 1 — ficha rápida de la cama 1 (o /ronda ABC): resultados, evolución, indicaciones, pendientes y 📝 Anotar
/paciente 5 — ficha completa para editar datos, cambiar cama o egresar

📝 DURANTE EL PASE
/pase — abrir la jornada; anotá lo que dice el Dr y tus pendientes como mensajes normales
🗣 Presentar en el pase — botón en la ficha: guion en orden (identificación, día hospitalario, diagnósticos, anamnesis, examen físico, novedades, pendientes). «✓ Marcar presentado» deja el corte; el próximo pase muestra solo lo nuevo.

✅ DESPUÉS DEL PASE
/bandeja — notas sin procesar
/procesar — la IA separa las notas en piezas del paciente (🩺 dato, 💭 impresión del Dr con su certeza, 🎯 motivo, 💊 indicación, 🧪 resultado) y encargos para vos. Nada se guarda sin que lo revisés y toques ➕ Guardar. Las notas «sin tareas» se pueden devolver a /bandeja con un botón.
/ronda — tu jornada: vencidas (⏸ si está en espera), próximas 2 h y un botón por paciente
/pendientes — todas tus tareas; tocá una y ✓ Hecha (↩ Deshacer hasta 15 min)
/espera — tareas esperando respuesta
/vincular — asignar tareas anotadas solo con cama o letra

✍️ DOCUMENTOS
/redactar 1 ecocardiograma — borrador de solicitud con lo registrado; lo que falta queda [falta]. No firma ni envía.

⏰ AVISOS
Si escribís una hora («Rx antes 11»), te aviso 15 min antes y si vence 🔴. En espera elegís 🔔 1 h, 2 h, 4 h o 7:00 y te pregunto si ya salió. Sin hora escrita no hay aviso.

🏁 CIERRES
/cerrar — cerrar la jornada (no borra nada)
/rotacion — al terminar la rotación: 📦 Exportar primero (archivo legible y respaldo completo) y después 🗑 Borrar todo, con confirmación

El orden sale de las horas que anotaste, no de una prioridad clínica. Las decisiones clínicas son del equipo.`;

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
  { command: "procesar", description: "Separar notas en piezas y encargos (IA)" },
  { command: "pendientes", description: "Lista de trabajo" },
  { command: "espera", description: "Tareas en espera" },
  { command: "pacientes", description: "Censo por paciente" },
  { command: "nuevo", description: "Ingresar paciente: /nuevo ABC 5" },
  { command: "redactar", description: "Borrador de solicitud: /redactar 1 eco" },
  { command: "vincular", description: "Asignar tareas sin paciente" },
  { command: "cerrar", description: "Cerrar jornada (no borra notas)" },
  { command: "rotacion", description: "Exportar datos y cerrar rotación" },
  { command: "ayuda", description: "Cómo usar Ronda MD" },
];
