// Clasificación y conteos de D3. Mismas definiciones que buildRonda (src/ronda.ts) y que la tabla
// de F0.md: las categorías temporales forman una partición de las abiertas; «sin vincular» la cruza.
import { NOW } from "./datos.mjs";

const mins = (d, t) => d * 1440 + Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const NOW_MIN = mins(NOW.d, NOW.t);
/** Ventana de «Próximas»: un rango de horas fijo y rotulado, no una prioridad clínica. */
export const WINDOW_MIN = 120;

export function hhmm(m) {
  const x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
}

export function buildModel(sc) {
  const active = sc.episodes.filter((e) => !e.discharged);
  const eps = new Map(sc.episodes.map((e) => [e.id, e]));
  // Solo abiertas (el prototipo guarda también las hechas).
  const T = sc.tasks.filter((t) => t.status !== "hecha").map((t) => {
    const at = t.due ? mins(t.due.d, t.due.t) : null;
    const owner = t.ep ? (eps.get(t.ep)?.discharged ? "egresado" : "paciente") : t.written ? "sin_vincular" : "general";
    const pend = t.status === "pendiente";
    const when = !pend ? "espera" : at === null ? "sin_hora" : at < NOW_MIN ? "vencida" : t.due.d === NOW.d ? "hoy" : "otro_dia";
    return { ...t, at, owner, when, minutes: at === null ? null : at - NOW_MIN, episode: t.ep ? eps.get(t.ep) : null };
  });
  // Orden estable: plazo, luego cama, luego id.
  const byTime = (a, b) => (a.at ?? 1e9) - (b.at ?? 1e9) || (a.episode?.bed ?? "z").localeCompare(b.episode?.bed ?? "z") || a.id - b.id;
  const of = (w) => T.filter((t) => t.when === w).sort(byTime);
  const m = {
    sc, tasks: T,
    vencidas: of("vencida"), hoy: of("hoy"), otroDia: of("otro_dia"), sinHora: of("sin_hora"), espera: of("espera"),
    sinVincular: T.filter((t) => t.owner === "sin_vincular"),
    general: T.filter((t) => t.owner === "general"),
    egresados: T.filter((t) => t.owner === "egresado"),
    perEpisode: active.map((e) => {
      const mine = T.filter((t) => t.ep === e.id);
      return { e, mine, pend: mine.filter((t) => t.status === "pendiente"), wait: mine.filter((t) => t.status === "en_espera") };
    }),
  };
  m.proximas = m.hoy.filter((t) => t.minutes <= WINDOW_MIN);
  m.masTarde = m.hoy.filter((t) => t.minutes > WINDOW_MIN);
  // Invariantes (si una falla, el wireframe no se genera).
  const sum = m.vencidas.length + m.hoy.length + m.otroDia.length + m.sinHora.length + m.espera.length;
  if (sum !== T.length) throw new Error(`partición temporal: ${sum} ≠ ${T.length}`);
  const own = m.perEpisode.reduce((a, p) => a + p.mine.length, 0) + m.sinVincular.length + m.general.length + m.egresados.length;
  if (own !== T.length) throw new Error(`partición por dueño: ${own} ≠ ${T.length}`);
  return m;
}

export function untilText(min) {
  const a = Math.abs(min);
  if (a >= 1440) return `${min < 0 ? "hace" : "en"} ${Math.round(a / 1440)} días`;
  const h = Math.floor(a / 60), r = a % 60;
  const s = h ? `${h} h${r ? ` ${r} min` : ""}` : `${r} min`;
  return min < 0 ? `hace ${s}` : `en ${s}`;
}

/** «antes de las 12:00», «a las 08:20 del 08/12», «mañana a las 08:00». Conserva el tipo de plazo. */
export function dueText(t, past = false) {
  const kind = t.due.k === "antes_de" ? "antes de las" : "a las";
  const day = t.due.d === NOW.d ? "" : t.due.d === NOW.d + 1 ? "mañana " : "";
  const suffix = t.due.d === NOW.d || t.due.d === NOW.d + 1 ? "" : ` del ${String(t.due.d).padStart(2, "0")}/12`;
  return `${past ? "era " : ""}${day}${kind} ${t.due.t}${suffix}`;
}

export function who(t) {
  if (t.episode?.discharged) return `${t.episode.alias} · egresado (era cama ${t.episode.bed})`;
  if (t.episode) return `Cama ${t.episode.bed} · ${t.episode.alias}`;
  if (t.written) return `⚠️ Sin vincular «${t.written}» · anotada ${t.created}`;
  return "📋 Sin paciente";
}

/** Botón de una tarea: hora + cama + siglas. Nunca solo un número; nunca un pedazo de la acción. */
export function taskButtonLabel(t, icon = "⏰") {
  const w = t.episode ? `c${t.episode.bed} ${t.episode.alias}` : t.written ? `⚠️«${t.written}»` : "📋 general";
  return `${icon} ${t.due ? t.due.t : ""} ${w}`.replace(/\s+/g, " ").trim();
}
