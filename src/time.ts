/**
 * Hora local ↔ instante UTC en una zona IANA (America/Tegucigalpa), con Intl.
 * No usa un desfase fijo: sirve igual si la zona tuviera horario de verano.
 */

export interface LocalDate {
  y: number;
  m: number; // 1..12
  d: number;
}

function parts(instant: Date, timeZone: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

/** Minutos que la hora local adelanta a UTC en ese instante (Tegucigalpa: −360). */
export function offsetMinutes(instant: Date, timeZone: string): number {
  const p = parts(instant, timeZone);
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

export function localDate(instant: Date, timeZone: string): LocalDate {
  const p = parts(instant, timeZone);
  return { y: p.year!, m: p.month!, d: p.day! };
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const t = new Date(Date.UTC(date.y, date.m - 1, date.d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** Instante UTC de una fecha y hora locales ("HH:MM"). */
export function localToUtc(date: LocalDate, hhmm: string, timeZone: string): Date {
  const [h, min] = hhmm.split(":").map(Number) as [number, number];
  const wall = Date.UTC(date.y, date.m - 1, date.d, h, min);
  let guess = new Date(wall - offsetMinutes(new Date(wall), timeZone) * 60000);
  guess = new Date(wall - offsetMinutes(guess, timeZone) * 60000); // segunda pasada por si cruza un cambio de hora
  return guess;
}

/**
 * Fecha de un plazo con hora: la próxima vez que llega esa hora desde la referencia
 * (o mañana, si se escribió "mañana"). No inventa horas: solo pone la fecha.
 * rolled = la hora ya había pasado en la referencia y se pasó al día siguiente sin que se pidiera.
 */
export function resolveDue(
  hhmm: string,
  reference: Date,
  timeZone: string,
  opts: { tomorrow?: boolean } = {},
): { dueAt: Date; rolled: boolean } {
  const today = localDate(reference, timeZone);
  if (opts.tomorrow) return { dueAt: localToUtc(addDays(today, 1), hhmm, timeZone), rolled: false };
  const sameDay = localToUtc(today, hhmm, timeZone);
  if (sameDay.getTime() >= reference.getTime()) return { dueAt: sameDay, rolled: false };
  return { dueAt: localToUtc(addDays(today, 1), hhmm, timeZone), rolled: true };
}

/** "" si es el mismo día local que `now`; "mañana", "ayer" o "dd/mm" si no. */
export function dayLabel(instant: Date, now: Date, timeZone: string): string {
  const a = localDate(instant, timeZone);
  const b = localDate(now, timeZone);
  const diff = Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86400000);
  if (diff === 0) return "";
  if (diff === 1) return "mañana";
  if (diff === -1) return "ayer";
  return `${String(a.d).padStart(2, "0")}/${String(a.m).padStart(2, "0")}`;
}
