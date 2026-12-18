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

export const HELP = `Ronda MD · v0.7.1

Durante el pase escribí lo que dice el Dr y tus pendientes como mensajes normales. Cada nota guardada recibe 👍; si no ves el 👍, la nota todavía no llegó.

/pase — abrir jornada y empezar a anotar
/bandeja — ver las notas guardadas sin procesar
/procesar — separar las notas en piezas del paciente y encargos (IA), para que las revisés
/ronda — tu jornada: vencidas, próximas 2 h, vistas globales y un botón por paciente
/ronda 1 — ficha rápida de la cama 1 (o /ronda ABC): resultados, evolución, indicaciones, pendientes y 📝 Anotar
/pacientes — censo: una línea por paciente con sus horarios
/ronda_anterior — el resumen anterior (respaldo temporal)
/pendientes — tablero con todas tus tareas
/nuevo ABC 5 — ingresar un paciente (siglas y cama)
/paciente 5 — ficha completa para editar (cama, datos, egreso) de quien ocupa la cama 5
/pacientes_anterior — lista anterior de pacientes (respaldo temporal)
/redactar 1 ecocardiograma — borrador de solicitud con lo registrado del paciente
/vincular — asignar a un paciente las tareas anotadas solo con cama o letra
/espera — tareas en espera
/cerrar — cerrar la jornada (las notas no se borran)
/rotacion — exportar los datos y cerrar la rotación
/ayuda — esta ayuda

Cómo funciona:
1. Anotás durante el pase (cada nota recibe 👍).
2. /procesar: separo cada nota en piezas: 🩺 dato clínico, 💭 lo que piensa el Dr (con su certeza: una sospecha sigue siendo sospecha), 🎯 motivo de un estudio, 💊 indicación, 🧪 resultado, y encargos para vos. Cada pieza guarda la frase original, la fecha y el ingreso. Si alguna sobra, tocá su número y no se guarda; ✏️ Corregir para cambiar texto, tipo o paciente. Si no está claro de qué paciente es, queda ⚠️ para que lo elijas. Después ➕ Guardar: las piezas van al registro del paciente y los encargos a pendientes (como pendientes: nada pasa solo a «solicitado» o «hecho»).
3. /ronda: al terminar el pase, cuántos pacientes y pendientes tenés, qué venció, qué tiene hora hoy, qué está en espera y qué es general. El orden sale solo de las horas que anotaste, no de una prioridad clínica.
4. /pendientes: tu tablero; arriba lo vencido y lo que tiene plazo más próximo. Tocá el número de una tarea y después ✓ Hecha: vuelve solo al tablero actualizado. Si te equivocaste, ↩ Deshacer (hasta 15 min).

Avisos: si escribís una hora ("Rx antes 11"), te aviso 15 min antes y otra vez si vence (🔴). Desde el aviso podés marcarla ✓ Hecha, posponer el aviso (el plazo no cambia) o cambiar el plazo. Sin hora escrita no hay aviso.
Tareas en espera: al pasarla a ⏸ En espera elegí 🔔 1 h / 2 h / 4 h / próximas 7:00 y te pregunto si ya salió. Si Telegram falla, reintento varias horas; si un aviso no llega, te lo cuento cuando vuelva la conexión.
Pacientes: cada paciente tiene su ficha y sus ingresos. La cama es un dato que cambia: 🛏 Cambiar cama mueve al paciente con todo su registro. 🏁 Egresar cierra el ingreso y libera la cama, sin borrar nada; ↩ Corregir egreso lo reabre si fue un error; 🏥 Nuevo ingreso abre otro ingreso aparte. 📝 Anotar guarda datos clínicos, sospechas del Dr, resultados, indicaciones o pendientes con fecha y fuente.
Redactar: «redactame la solicitud de ecocardiograma» (o ✍️ Redactar solicitud en el encargo) te da la solicitud redactada con lo registrado y, aparte, de dónde salió cada frase y qué falta. No inventa datos: lo que no está queda [falta]. No la firma ni la envía.
Próximamente: borradores de evolución y de interconsulta con el mismo registro.`;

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
