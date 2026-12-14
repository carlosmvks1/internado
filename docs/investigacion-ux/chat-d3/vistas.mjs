// D3 (iteración 2) · vistas del chat como mensajes de Telegram reales: texto con parse_mode HTML
// (solo <b>; todo texto escrito pasa por esc()) y teclado inline. Sin texto atenuado, sin colores de
// botón y sin estilos de CSS. Las usan el renderizador (render.mjs) y el prototipo (prototipo/bot.mjs).
//
// Reglas de esta iteración:
// - Horas absolutas. Sin «era» ni «hace 3 h 45 min»: el encabezado («Vencidas», «Próximas») ya lo
//   dice. Siempre «antes de las» o «a las», y la fecha cuando no es hoy.
// - Contenido clínico completo; lo que no cabe se agrupa y se cuenta.
// - Ningún botón solo con un número.
//
// <span data-m="…"> marca bloques para medir su visibilidad; stripMarks() lo quita antes de enviar.
import { NOW } from "./datos.mjs";
import { NOW_MIN, WINDOW_MIN, buildModel, dueText, hhmm, who } from "./modelo.mjs";

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const stripMarks = (h) => h.replace(/<span data-m="[^"]*">/g, "").replace(/<\/span>/g, "");
const b = (html) => `<b>${html}</b>`;
const mark = (k, html) => `<span data-m="${k}">${html}</span>`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const btn = (text, data) => ({ text, callback_data: data });
const dd = (d) => `${String(d).padStart(2, "0")}/12`;
/** La acción completa; las líneas siguientes de una acción multilínea van con sangría. */
const action = (t) => t.action.split("\n").map((l, i) => (i ? "   " : "") + esc(l)).join("\n");
/** «antes de las <b>12:00</b>», «a las <b>08:20</b> del 08/12», «mañana antes de las <b>09:00</b>». */
const dueHtml = (t) => esc(dueText(t)).replace(t.due.t, b(t.due.t));
const taskLine = (t, key, withWho = true) => mark(key, `${t.due ? `${dueHtml(t)} · ` : ""}${withWho ? `${esc(who(t))} · ` : ""}${action(t)}`);
const shortWho = (t) => (t.episode ? `c${t.episode.bed} ${t.episode.alias}` : t.written ? `⚠️«${t.written}»` : "📋 general");
/** Botón de una tarea: hora + cama + siglas. Nunca solo un número ni un pedazo de la acción. */
const taskBtn = (t, back, n) => btn(`${n !== undefined ? `${n} · ` : ""}${t.due ? `${t.due.t} ` : ""}${shortWho(t)}`, `t:${t.id}:${back}`);

const MINI = () => btn("📱 Mini App", "m");
const footer = (m) => [...(m.sc.inbox ? [btn(`📥 Nota ${m.sc.inbox}`, "k")] : []), btn(`🔄 ${NOW.t}`, "r"), MINI()];

function header(m) {
  const L = [mark("head", b(`🩺 Ronda ${NOW.label.slice(4)} · ${NOW.t}`))];
  L.push([`${m.tasks.length} abiertas`, m.general.length ? `📋 ${m.general.length} sin paciente` : "", m.sc.inbox ? mark("inbox", `📥 ${plural(m.sc.inbox, "nota sin procesar", "notas sin procesar")}`) : ""].filter(Boolean).join(" · "));
  return L;
}

function groupRows(m) {
  const conHora = m.hoy.length + m.otroDia.length;
  return [
    // Tres por fila no admiten ícono sin recortarse (medido); la fila de dos sí.
    [btn(`Vencidas ${m.vencidas.length}`, "g:v:1"), btn(`Con hora ${conHora}`, "g:h:1"), btn(`Sin hora ${m.sinHora.length}`, "g:s:1")],
    [btn(`⏸ En espera ${m.espera.length}`, "g:e:1"), btn(`⚠️ Sin vincular ${m.sinVincular.length}`, "g:u:1")],
  ];
}

/** Pacientes con su total de abiertas (pendientes + en espera), de a tres por fila. */
function patientRows(m) {
  // Hasta 9 pacientes: tres por fila con 🛏. Desde 10: cuatro por fila sin ícono (medido: no se recortan).
  const per = m.perEpisode.length > 9 ? 4 : 3;
  const pb = m.perEpisode.map((p) => btn(`${per === 3 ? "🛏 " : ""}${p.e.bed} ${p.e.alias} (${p.mine.length})`, `p:${p.e.id}`));
  const rows = [];
  for (let i = 0; i < pb.length; i += per) rows.push(pb.slice(i, i + per));
  return rows;
}

/** Confirmación de ✓ Hecha: al final del texto, junto al botón para deshacer. */
function withDone(view, done, back) {
  if (!done) return view;
  view.text += `\n\n${mark("done", `✅ ${b(`Hecha ${NOW.t}`)}: ${esc(who(done))} · ${action(done)}`)}`;
  view.keyboard.unshift([btn(`↩ Deshacer ✓ ${done.due ? `${done.due.t} ` : ""}${shortWho(done)}`, `u:${done.id}:${back}`)]);
  return view;
}

// ───────────── D3-A · Jornada primero (/ronda) ─────────────
export const MAX_VENCIDAS = 2;
export const MAX_PROXIMAS = 3;

export function d3a(m, { done } = {}) {
  const L = header(m);
  const vShown = m.vencidas.filter((t) => t.owner !== "sin_vincular").slice(0, MAX_VENCIDAS);
  const vUnl = m.vencidas.filter((t) => t.owner === "sin_vincular");
  const vRest = m.vencidas.length - vShown.length - vUnl.length;
  L.push(mark("vencH", `${b(`🔴 Vencidas · ${m.vencidas.length}`)}${vUnl.length ? ` · ${vUnl.length} sin vincular` : ""}`));
  if (!m.vencidas.length) L.push("Ninguna.");
  for (const t of vShown) L.push(taskLine(t, "venc"));
  if (vRest) L.push(`y ${vRest} más de pacientes → Vencidas`);
  const until = hhmm(NOW_MIN + WINDOW_MIN);
  L.push(b(`⏰ Próximas · hasta las ${until}`));
  const pShown = m.proximas.slice(0, MAX_PROXIMAS);
  if (!pShown.length) L.push(`Nada con hora hasta las ${until}.`);
  for (const t of pShown) L.push(taskLine(t, "prox"));
  if (m.proximas.length > pShown.length) L.push(mark("proxMas", `y ${m.proximas.length - pShown.length} más hasta las ${until} → Con hora`));
  const later = [m.masTarde.length ? `${m.masTarde.length} más tarde hoy` : "", m.otroDia.length ? `${m.otroDia.length} otro día` : ""].filter(Boolean);
  if (later.length) L.push(`Después: ${later.join(" · ")}`);
  const rows = [];
  if (pShown.length) rows.push(pShown.map((t) => taskBtn(t, "r")));
  rows.push(...groupRows(m), ...patientRows(m), footer(m));
  return withDone({ text: L.join("\n"), keyboard: rows }, done, "r");
}

// ───────────── D3-B · Censo primero (futura /pacientes) ─────────────
export function d3b(m, { done } = {}) {
  const L = header(m);
  L.push("🔴 vencidas · ⏰ hoy · 📅 otro día · 🕐 sin hora");
  /** Una línea por dueño: los conteos suman sus pendientes; de cada grupo, el horario más relevante. */
  const timesOf = (ts) => {
    const pend = ts.filter((t) => t.status === "pendiente").sort((a, b) => (a.at ?? 1e9) - (b.at ?? 1e9) || a.id - b.id);
    const v = pend.filter((t) => t.when === "vencida"), h = pend.filter((t) => t.when === "hoy");
    const o = pend.filter((t) => t.when === "otro_dia").length, s = pend.filter((t) => t.when === "sin_hora").length;
    const since = (t) => (t.due.d === NOW.d ? t.due.t : dd(t.due.d));
    return [
      v.length ? `🔴 ${v.length} desde ${since(v[0])}` : "",
      h.length ? mark(m.proximas.includes(h[0]) ? "proxT" : "hoyT", `⏰ ${esc(dueText(h[0]))}${h.length > 1 ? ` +${h.length - 1}` : ""}`) : "",
      o ? `📅 ${o}` : "",
      s ? `🕐 ${s}` : "",
    ].filter(Boolean).join(" · ");
  };
  for (const p of m.perEpisode) {
    const c = p.mine.length ? [`${p.pend.length} pend.`, p.wait.length ? `⏸ ${p.wait.length}` : ""].filter(Boolean).join(" · ") : "sin pendientes";
    L.push(mark("pac", `${b(`Cama ${p.e.bed} · ${esc(p.e.alias)}`)} · ${c}`));
    const tl = timesOf(p.mine);
    if (tl) L.push(tl);
  }
  // Egresados: uno por ingreso, con sus siglas y la cama que ocupaban (nunca a nombre de la cama).
  const egr = [...new Set(m.egresados.map((t) => t.episode))].map((e) => [`🏁 ${esc(e.alias)} · egresado (era cama ${e.bed})`, m.egresados.filter((t) => t.episode === e)]);
  for (const [title, ts] of [["⚠️ Sin vincular", m.sinVincular], ["📋 Sin paciente", m.general], ...egr]) {
    if (!ts.length) continue;
    const pend = ts.filter((t) => t.status === "pendiente").length, w = ts.length - pend;
    L.push(`${b(title)} · ${pend} pend.${w ? ` · ⏸ ${w}` : ""}`);
    const tl = timesOf(ts);
    if (tl) L.push(tl);
  }
  const rows = [...patientRows(m), ...groupRows(m), footer(m)];
  return withDone({ text: L.join("\n"), keyboard: rows }, done, "c");
}

// ───────────── Ficha del paciente ─────────────
export const MAX_RECORDS = 2;
const ICON = { resultado: "🧪", clinico: "🩺", impresion: "💭", motivo: "🎯", indicacion: "💊" };
const SINCE = { d: NOW.d - 1, t: "07:00" };
const at = (e) => e.d * 1440 + Number(e.t.slice(0, 2)) * 60 + Number(e.t.slice(3));
const entryLine = (e, withDay = true) => `${ICON[e.kind]} ${withDay ? `${dd(e.d)} ` : ""}${e.t}${e.src ? ` (${e.src})` : ""} ${esc(e.text)}`;

function episodeOf(m, epId) {
  const p = m.perEpisode.find((x) => x.e.id === epId);
  if (!p) return null;
  return { p, e: p.e, c: m.sc.clin[epId] };
}

const back = (e) => btn(`⬅ Cama ${e.bed} · ${e.alias}`, `p:${e.id}`);
const toRonda = () => btn("🗂 Ronda", "r");

export function ficha(m, epId) {
  const x = episodeOf(m, epId);
  if (!x) return gone(m);
  const { p, e, c } = x;
  const day = NOW.d - Number(e.admitted.slice(0, 2)) + 1;
  const L = [];
  L.push(mark("id", `${b(`🛏 Cama ${e.bed} · ${esc(e.alias)}`)} · ${c.sex} · ${c.age} · día ${day}`));
  L.push(`${c.service} · ${c.ward} · ingresó ${e.admitted}`);
  L.push(mark("dx", [b(`🩺 Diagnósticos consignados · ${c.dx.length}`), ...c.dx.map((d, i) => `${i + 1}. ${esc(d)}`)].join("\n")));
  for (const k of c.certainty) L.push(`${k.icon} ${k.label} (${k.who}, ${k.day}): ${esc(k.text)}`);
  L.push(mark("bg", `${b("📁 Antecedentes:")} ${esc(c.background)}`));
  const recs = c.entries.filter((r) => at(r) >= at(SINCE));
  L.push(mark("rec", [b(`🗒 Registros desde ayer ${SINCE.t} · ${recs.length}`), ...recs.slice(0, MAX_RECORDS).map((r) => entryLine(r))].join("\n")));
  if (recs.length > MAX_RECORDS) L.push(`y ${recs.length - MAX_RECORDS} más → 📈 Evolución`);
  const next = p.pend.filter((t) => t.when === "vencida" || t.when === "hoy").sort((a, b) => a.at - b.at);
  const sameBed = m.sinVincular.filter((t) => t.written === `Cama ${e.bed}` || t.written === e.bed || t.written === e.alias);
  const pl = [`${b(`📋 Pendientes · ${p.pend.length}`)}${p.wait.length ? ` · ⏸ ${p.wait.length} en espera` : ""}`];
  for (const t of next.slice(0, 2)) pl.push(`${t.when === "vencida" ? "🔴" : "⏰"} ${dueHtml(t)}: ${action(t)}`);
  if (next.length > 2) pl.push(`y ${next.length - 2} más con hora hoy → 📋 Pendientes`);
  if (sameBed.length) pl.push(`⚠️ ${sameBed.length} sin vincular ${[...new Set(sameBed.map((t) => `«${esc(t.written)}»`))].join(" o ")}`);
  L.push(mark("pend", pl.join("\n")));
  const i = m.perEpisode.indexOf(p), N = m.perEpisode.length;
  const prev = m.perEpisode[(i + N - 1) % N].e, nxt = m.perEpisode[(i + 1) % N].e;
  const n = (k) => c.entries.filter((r) => r.kind === k).length;
  const rows = [
    [btn(`🧪 Resultados ${n("resultado")}`, `p:${epId}:r`), btn(`💊 Indicaciones ${n("indicacion")}`, `p:${epId}:i`)],
    [btn("📈 Evolución", `p:${epId}:e:${NOW.d}`), btn(`📋 Pendientes ${p.mine.length}`, `p:${epId}:t`)],
    [btn("📝 Anotar", `p:${epId}:n`), MINI()],
    [btn(`◀ ${prev.bed} ${prev.alias}`, `p:${prev.id}`), toRonda(), btn(`${nxt.bed} ${nxt.alias} ▶`, `p:${nxt.id}`)],
  ];
  return { text: L.join("\n"), keyboard: rows };
}

function gone(m) {
  return { text: "⚠️ Ese ingreso ya no está activo. No muestro ni guardo nada a su nombre.", keyboard: [[toRonda()]] };
}

/** Subpantalla por tipo de registro, día por día, más reciente primero. */
function entriesView(m, epId, kind, title, note) {
  const x = episodeOf(m, epId);
  if (!x) return gone(m);
  const { e, c } = x;
  const list = c.entries.filter((r) => r.kind === kind);
  const L = [b(`${title} · Cama ${e.bed} · ${esc(e.alias)}`), `${plural(list.length, "registrado", "registrados")} en este ingreso. ${note}`];
  let day = null;
  for (const r of list) {
    if (r.d !== day) L.push("", b(r.d === NOW.d ? `Hoy ${dd(r.d)}` : dd(r.d))), (day = r.d);
    L.push(entryLine(r, false));
  }
  if (!list.length) L.push("", "Nada registrado todavía.");
  L.push("", "(expediente) = copiado del expediente; (pase) = dicho en el pase de visita.");
  return { text: L.join("\n"), keyboard: [[back(e), toRonda()]] };
}
export const resultados = (m, ep) => entriesView(m, ep, "resultado", "🧪 Resultados", "Tal como se anotaron: no se interpretan valores.");
export const indicaciones = (m, ep) => entriesView(m, ep, "indicacion", "💊 Indicaciones", "La vigencia se confirma en el expediente.");

export function evolucion(m, epId, day) {
  const x = episodeOf(m, epId);
  if (!x) return gone(m);
  const { e, c } = x;
  const first = Number(e.admitted.slice(0, 2));
  const d = Math.min(NOW.d, Math.max(first, day));
  const list = c.entries.filter((r) => r.d === d);
  const L = [b(`📈 Evolución · Cama ${e.bed} · ${esc(e.alias)}`), b(`${dd(d)} · día ${d - first + 1} de ingreso`) + ` · ${plural(list.length, "registro", "registros")}`, ""];
  for (const r of [...list].reverse()) L.push(`${r.t}${r.src ? ` (${r.src})` : ""} ${ICON[r.kind]} ${esc(r.text)}`);
  if (!list.length) L.push("Nada registrado ese día.");
  const rows = [
    [d > first ? btn(`◀ ${dd(d - 1)}`, `p:${epId}:e:${d - 1}`) : btn("·", "x"), btn(dd(d), "x"), d < NOW.d ? btn(`${dd(d + 1)} ▶`, `p:${epId}:e:${d + 1}`) : btn("·", "x")],
    [btn("📝 Anotar", `p:${epId}:n`), MINI()],
    [back(e), toRonda()],
  ];
  return { text: L.join("\n"), keyboard: rows };
}

export function pendientes(m, epId, { done } = {}) {
  const x = episodeOf(m, epId);
  if (!x) return gone(m);
  const { p, e } = x;
  const list = [...p.pend].sort((a, b) => (a.at ?? 1e9) - (b.at ?? 1e9) || a.id - b.id).concat(p.wait);
  const L = [b(`📋 Pendientes · Cama ${e.bed} · ${esc(e.alias)}`), `${p.pend.length} pendientes · ⏸ ${p.wait.length} en espera`, ""];
  list.forEach((t, i) => L.push(`${i + 1}. ${t.status === "en_espera" ? "⏸ " : t.when === "vencida" ? "🔴 " : ""}${t.due ? `${dueHtml(t)} · ` : ""}${action(t)}`));
  if (!list.length) L.push("Nada abierto.");
  const sameBed = m.sinVincular.filter((t) => t.written === `Cama ${e.bed}` || t.written === e.bed || t.written === e.alias);
  if (sameBed.length) L.push("", `⚠️ ${sameBed.length} anotadas solo con «Cama ${e.bed}» o «${esc(e.alias)}», sin vincular: no se atribuyen a ${esc(e.alias)}. Están en ⚠️ Sin vincular.`);
  const tb = list.map((t, i) => btn(`${i + 1} · ${t.status === "en_espera" ? "⏸" : t.due ? t.due.t : "sin hora"}`, `t:${t.id}:p.${epId}`));
  const rows = [];
  for (let i = 0; i < tb.length; i += 3) rows.push(tb.slice(i, i + 3));
  rows.push([btn("➕ Pendiente", `p:${epId}:a`), back(e)], [toRonda()]);
  return withDone({ text: L.join("\n"), keyboard: rows }, done, `p.${epId}`);
}

// ───────────── Vistas globales por grupo ─────────────
export const PAGE = 6;
const GROUPS = {
  v: { title: "🔴 Vencidas", note: "Pendientes con el plazo ya pasado, de cualquier antigüedad. Las más antiguas primero.", list: (m) => m.vencidas },
  h: { title: "⏰ Con hora", note: "Pendientes con plazo más tarde hoy o en otro día. Por hora.", list: (m) => [...m.hoy, ...m.otroDia] },
  s: { title: "🕐 Sin hora", note: "Pendientes sin plazo anotado. Por cama; las sin vincular, por lo escrito.", list: (m) => m.sinHora, byOwner: true },
  e: { title: "⏸ En espera", note: "Aceptadas o en trámite: siguen abiertas hasta marcarlas ✓ Hecha.", list: (m) => m.espera, byOwner: true },
  u: { title: "⚠️ Sin vincular", note: "Anotadas solo con cama o siglas. No se atribuyen a quien ocupa hoy esa cama.", list: (m) => m.sinVincular, byOwner: true },
};
const ownerKey = (t) => (t.episode ? `0${t.episode.bed.padStart(3, "0")}` : t.written ? `2${t.written}` : "1");
const ownerTitle = (t) => (t.episode ? `Cama ${t.episode.bed} · ${esc(t.episode.alias)}` : t.written ? `⚠️ Sin vincular «${esc(t.written)}»` : "📋 Sin paciente");

export function grupo(m, k, page = 1, { done } = {}) {
  const g = GROUPS[k];
  let list = g.list(m);
  if (g.byOwner) list = [...list].sort((a, b) => ownerKey(a).localeCompare(ownerKey(b), "es", { numeric: true }) || (a.at ?? 1e9) - (b.at ?? 1e9) || a.id - b.id);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  page = Math.min(Math.max(1, page), pages);
  const slice = list.slice((page - 1) * PAGE, page * PAGE);
  const L = [b(`${g.title} · ${list.length}`) + (pages > 1 ? ` · página ${page} de ${pages}` : ""), g.note];
  let owner = null;
  slice.forEach((t, i) => {
    const n = (page - 1) * PAGE + i + 1;
    if (g.byOwner) {
      if (ownerTitle(t) !== owner) L.push("", b(ownerTitle(t))), (owner = ownerTitle(t));
      L.push(`${n}. ${t.due ? `${dueHtml(t)} · ` : ""}${action(t)}${t.written ? ` · anotada ${t.created}` : ""}`);
    } else L.push("", `${n}. ${dueHtml(t)}`, `${esc(who(t))} · ${action(t)}`);
  });
  if (!list.length) L.push("", "Nada en este grupo.");
  const tb = slice.map((t, i) => taskBtn(t, `g.${k}.${page}`, (page - 1) * PAGE + i + 1));
  const rows = [];
  for (let i = 0; i < tb.length; i += 2) rows.push(tb.slice(i, i + 2));
  if (pages > 1)
    rows.push([
      page > 1 ? btn(`◀ ${(page - 2) * PAGE + 1}–${(page - 1) * PAGE}`, `g:${k}:${page - 1}`) : btn("·", "x"),
      btn(`${(page - 1) * PAGE + 1}–${(page - 1) * PAGE + slice.length} de ${list.length}`, "x"),
      page < pages ? btn(`${page * PAGE + 1}–${Math.min(list.length, (page + 1) * PAGE)} ▶`, `g:${k}:${page + 1}`) : btn("·", "x"),
    ]);
  rows.push([toRonda()]);
  return withDone({ text: L.join("\n"), keyboard: rows }, done, `g.${k}.${page}`);
}

// ───────────── Ficha de la tarea ─────────────
export function tarea(m, id, backRoute) {
  const t = m.tasks.find((x) => x.id === id);
  if (!t) return { text: "Esa tarea ya no está abierta.", keyboard: [[btn("⬅ Volver", routeData(backRoute)), toRonda()]] };
  const L = [b(action(t)), "", `🛏 ${esc(who(t))}${t.episode ? ` · ingreso del ${t.episode.admitted}` : ""}`];
  L.push(t.due ? `${t.when === "vencida" ? "🔴 vencida · " : "⏰ "}${dueHtml(t)}${t.due.d === NOW.d ? " de hoy" : ""}` : "🕐 sin hora anotada");
  L.push(`📌 ${t.status === "en_espera" ? `en espera desde ${esc(t.since ?? "—")}` : "pendiente"} · anotada ${t.created}`);
  if (t.written) L.push("", "⚠️ No está vinculada a ningún ingreso. No se atribuye a quien ocupa hoy esa cama.");
  const rows = [
    [btn("✓ Hecha", `d:${t.id}:${backRoute}`), t.status === "en_espera" ? btn("📌 Volver a pendiente", `w:${t.id}:${backRoute}`) : btn("⏸ En espera", `w:${t.id}:${backRoute}`)],
    [btn("⬅ Volver", routeData(backRoute)), toRonda()],
  ];
  return { text: L.join("\n"), keyboard: rows };
}

// ───────────── Captura y nota sin procesar ─────────────
/** Pedido de nota desde la ficha: lleva el ingreso (id y fecha), no solo la cama. */
export function capturaPedido(m, epId, kind = "n") {
  const x = episodeOf(m, epId);
  if (!x) return null;
  const { e } = x;
  return {
    text: `${kind === "a" ? "➕ Pendiente" : "📝 Nota"} para ${b(`Cama ${e.bed} · ${esc(e.alias)}`)} · ingreso del ${e.admitted}\nRespondé a este mensaje con el texto. Antes de guardarlo verifico que este ingreso siga activo.`,
    placeholder: `${kind === "a" ? "Pendiente" : "Nota"} para ${e.alias} (cama ${e.bed})`,
  };
}

export function capturaHecha(m, epId, text, kind = "n") {
  const e = m.sc.episodes.find((x) => x.id === epId);
  return {
    text: `✅ ${kind === "a" ? "Pendiente guardado" : "Nota guardada"} para ${b(`Cama ${e.bed} · ${esc(e.alias)}`)} · ingreso del ${e.admitted}:\n«${esc(text)}»${kind === "a" ? "\nSin hora: está en 🕐 Sin hora y en sus pendientes." : "\nQueda sin procesar: en el prototipo no hay IA."}`,
    keyboard: [[btn("↩ Deshacer", `z:${epId}`), btn(`🛏 Abrir ${e.alias}`, `p:${epId}`)], [toRonda()]],
  };
}

export function capturaRechazada(m, epId, text) {
  const e = m.sc.episodes.find((x) => x.id === epId);
  return {
    text: `⚠️ ${b("No guardé la nota.")} El ingreso de ${esc(e.alias)} en la cama ${e.bed} (del ${e.admitted}) ya no está activo.\nTu texto, sin guardar:\n«${esc(text)}»\nNo lo asigno a quien ocupe hoy la cama ${e.bed}.`,
    keyboard: [[toRonda()]],
  };
}

export function nota(m) {
  const L = [b(`📥 Notas sin procesar · ${m.sc.inboxNotes.length}`), "Todavía no son tareas.", ""];
  m.sc.inboxNotes.forEach((n, i) => L.push(`${i + 1}. «${esc(n)}»`));
  L.push("", "En el bot real, /procesar las convierte en propuestas para confirmar. El prototipo no usa IA.");
  return { text: L.join("\n"), keyboard: [[toRonda()]] };
}

export function recordatorio(t, at) {
  return {
    text: `⏰ ${b(`Aviso ${at}`)} · ${esc(who(t))} · ${action(t)}\n${dueHtml(t)}`,
    keyboard: [[btn("✓ Hecha", `d:${t.id}:r`), btn("⏸ En espera", `w:${t.id}:r`)], [btn("🗂 Volver a la ronda", "r")]],
  };
}

// ───────────── Rutas ─────────────
/** Ruta interna («r», «c», «g.v.1», «p.3») → callback_data. */
export function routeData(route) {
  if (route === "r" || route === "c") return route;
  const [kind, a, b2] = route.split(".");
  if (kind === "g") return `g:${a}:${b2}`;
  if (kind === "p") return `p:${a}:t`;
  return "r";
}

/** Vista de una ruta interna, con la confirmación de ✓ Hecha si corresponde. */
export function viewOf(m, route, done) {
  if (route === "c") return d3b(m, { done });
  const [kind, a, b2] = route.split(".");
  if (kind === "g") return grupo(m, a, Number(b2), { done });
  if (kind === "p") return pendientes(m, Number(a), { done });
  return d3a(m, { done });
}

export { buildModel };
