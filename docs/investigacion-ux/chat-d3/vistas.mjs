// D3 · vistas del chat como mensajes de Telegram reales: texto con parse_mode HTML (solo <b>; todo
// el texto escrito pasa por esc()) y teclado inline. Sin texto atenuado, sin colores de botón y sin
// estilos de CSS: lo que no puede hacer Telegram, no aparece.
// <span data-m="…"> marca bloques para medir su visibilidad; se quita antes de armar el payload.
import { NOW } from "./datos.mjs";
import { NOW_MIN, WINDOW_MIN, dueText, hhmm, taskButtonLabel, untilText, who } from "./modelo.mjs";

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const b = (html) => `<b>${html}</b>`;
const mark = (k, html) => `<span data-m="${k}">${html}</span>`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** La acción completa; las líneas siguientes de una acción multilínea van con sangría. */
const action = (t) => t.action.split("\n").map((l, i) => (i ? "   " : "") + esc(l)).join("\n");
const btn = (text, data, web = false) => ({ text, ...(web ? { web_app: { url: "https://ronda-md.example/ronda" } } : { callback_data: data }) });

/** Solo la hora va en negrita: el tipo de plazo («antes de las», «a las») se lee completo y ocupa menos. */
const dueHtml = (t) => esc(dueText(t, t.minutes < 0)).replace(t.due.t, b(t.due.t));
const taskBlock = (t, key) => mark(key, `${dueHtml(t)} · ${untilText(t.minutes)}\n${esc(who(t))} · ${action(t)}`);

function groupRows(m) {
  const conHora = m.hoy.length + m.otroDia.length;
  return [
    // Tres por fila no admiten ícono sin recortarse (medido); la fila de dos sí.
    [btn(`Vencidas ${m.vencidas.length}`, "g:v:1"), btn(`Con hora ${conHora}`, "g:h:1"), btn(`Sin hora ${m.sinHora.length}`, "g:s:1")],
    [btn(`⏸ En espera ${m.espera.length}`, "g:e:1"), btn(`⚠️ Sin vincular ${m.sinVincular.length}`, "g:u:1")],
  ];
}
const footer = (m, t = NOW.t) => [...(m.sc.inbox ? [btn(`📥 Nota ${m.sc.inbox}`, "k:i")] : []), btn(`🔄 ${t}`, "v:r:1"), btn("📱 Mini App", "", true)];

function header(m) {
  const L = [mark("head", b(`🩺 Ronda ${NOW.label.slice(4)} · ${NOW.t}`))];
  L.push([`${m.tasks.length} abiertas`, m.general.length ? `📋 ${m.general.length} sin paciente` : "", m.sc.inbox ? mark("inbox", `📥 ${plural(m.sc.inbox, "nota sin procesar", "notas sin procesar")}`) : ""].filter(Boolean).join(" · "));
  return L;
}

const range = (ts) => {
  const days = [...new Set(ts.map((t) => t.created))].sort((a, b) => a.slice(3).localeCompare(b.slice(3)) || a.localeCompare(b));
  return days.length === 1 ? days[0] : `${days[0].slice(0, 2)}–${days.at(-1)}`;
};

// ───────────── D3-A · Jornada primero ─────────────
export const MAX_VENCIDAS = 2;
export const MAX_PROXIMAS = 3;

export function d3a(m, { done } = {}) {
  const L = header(m);
  // Vencidas: las de pacientes activos y las generales, completas (hasta 3); las sin vincular, contadas.
  const vShown = m.vencidas.filter((t) => t.owner !== "sin_vincular").slice(0, MAX_VENCIDAS);
  const vUnl = m.vencidas.filter((t) => t.owner === "sin_vincular");
  const vRest = m.vencidas.length - vShown.length - vUnl.length;
  L.push(mark("vencH", `${b(`🔴 Vencidas · ${m.vencidas.length}`)}${vUnl.length ? ` · ${vUnl.length} sin vincular` : ""}`));
  if (!m.vencidas.length) L.push("Ninguna.");
  for (const t of vShown) L.push(taskBlock(t, "venc"));
  if (vRest) L.push(`y ${vRest} más de pacientes → Vencidas`);
  // Próximas: plazo hoy dentro de la ventana, completas.
  L.push(b(`⏰ Próximas · hasta las ${hhmm(NOW_MIN + WINDOW_MIN)}`));
  const pShown = m.proximas.slice(0, MAX_PROXIMAS);
  if (!pShown.length) L.push(`Nada con hora hasta las ${hhmm(NOW_MIN + WINDOW_MIN)}.`);
  for (const t of pShown) L.push(taskBlock(t, "prox"));
  if (m.proximas.length > pShown.length) L.push(`y ${m.proximas.length - pShown.length} más hasta las ${hhmm(NOW_MIN + WINDOW_MIN)} → Con hora`);
  const later = [m.masTarde.length ? `${m.masTarde.length} más tarde hoy` : "", m.otroDia.length ? `${m.otroDia.length} otro día` : ""].filter(Boolean);
  if (later.length) L.push(`Después: ${later.join(" · ")}`);
  if (done) L.push("", mark("done", `✅ ${b(`Hecha ${done.at}`)}: ${esc(who(done.t))} · ${action(done.t)}`));

  const rows = [];
  if (done) rows.push([btn(`↩ Deshacer ✓ ${taskButtonLabel(done.t, "").trim()}`, `t:u:${done.t.id}`)]);
  if (pShown.length) rows.push(pShown.map((t) => btn(taskButtonLabel(t, ""), `t:v:${t.id}:r`)));
  rows.push(...groupRows(m));
  rows.push(...patientRows(m, false));
  rows.push(footer(m, done ? done.at : undefined));
  return { text: L.join("\n"), keyboard: rows };
}

function patientRows(m, withCounts) {
  const pb = m.perEpisode.map((p) => btn(`🛏 ${p.e.bed} ${p.e.alias}${withCounts ? ` (${p.mine.length})` : ""}`, `p:v:${p.e.id}`));
  return [pb.slice(0, 3), pb.slice(3, 6)];
}

// ───────────── D3-B · Censo primero ─────────────
export function d3b(m) {
  const L = header(m);
  L.push("🔴 vencidas · ⏰ hoy · 📅 otro día · 🕐 sin hora");
  /** Una línea por dueño: los conteos suman sus pendientes; de cada grupo, el horario más relevante. */
  const timesOf = (ts) => {
    const pend = ts.filter((t) => t.status === "pendiente").sort((a, b) => (a.at ?? 1e9) - (b.at ?? 1e9) || a.id - b.id);
    const v = pend.filter((t) => t.when === "vencida"), h = pend.filter((t) => t.when === "hoy");
    const o = pend.filter((t) => t.when === "otro_dia").length, s = pend.filter((t) => t.when === "sin_hora").length;
    const since = (t) => (t.due.d === NOW.d ? t.due.t : `${String(t.due.d).padStart(2, "0")}/12`);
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
  for (const [title, ts] of [["⚠️ Sin vincular", m.sinVincular], ["📋 Sin paciente", m.general]]) {
    if (!ts.length) continue;
    const pend = ts.filter((t) => t.status === "pendiente").length, w = ts.length - pend;
    L.push(`${b(title)} · ${pend} pend.${w ? ` · ⏸ ${w}` : ""}`);
    L.push(timesOf(ts));
  }
  const rows = [...patientRows(m, true), ...groupRows(m), footer(m)];
  return { text: L.join("\n"), keyboard: rows };
}

// ───────────── Ficha D3 ─────────────
export const MAX_RECORDS = 2;

export function ficha(m, epId) {
  const f = m.sc.fichas[epId];
  const p = m.perEpisode.find((x) => x.e.id === epId);
  const e = p.e;
  const L = [];
  L.push(mark("id", `${b(`🛏 Cama ${e.bed} · ${esc(e.alias)}`)} · ${f.sex} · ${f.age} · día ${f.day}`));
  L.push(`${f.service} · ${f.ward} · ingresó ${f.admitted}`);
  L.push(mark("dx", [b(`🩺 Diagnósticos consignados · ${f.dx.length}`), ...f.dx.map((d, i) => `${i + 1}. ${esc(d)}`)].join("\n")));
  for (const c of f.certainty) L.push(`${c.icon} ${c.label} (${c.who}, ${c.day}): ${esc(c.text)}`);
  L.push(mark("bg", `${b("📁 Antecedentes:")} ${esc(f.background)}`));
  const recs = f.records;
  L.push(mark("rec", [b(`🗒 Registros desde ${f.since} · ${recs.length}`), ...recs.slice(0, MAX_RECORDS).map((r) => `${r.icon} ${r.at}${r.src ? ` (${r.src})` : ""} ${esc(r.text)}`)].join("\n")));
  if (recs.length > MAX_RECORDS) L.push(`y ${recs.length - MAX_RECORDS} más → 📈 Evolución`);
  const next = p.pend.filter((t) => t.at !== null).sort((a, b) => a.at - b.at);
  const sameBed = m.sinVincular.filter((t) => t.written === `Cama ${e.bed}` || t.written === e.bed || t.written === e.alias);
  const pl = [`${b(`📋 Pendientes · ${p.pend.length}`)}${p.wait.length ? ` · ⏸ ${p.wait.length} en espera` : ""}`];
  for (const t of next.filter((t) => t.when === "vencida" || t.when === "hoy").slice(0, 2))
    pl.push(`${t.when === "vencida" ? "🔴" : "⏰"} ${dueHtml(t)} · ${untilText(t.minutes)}: ${action(t)}`);
  const forms = [...new Set(sameBed.map((t) => `«${esc(t.written)}»`))].join(" o ");
  if (sameBed.length) pl.push(`⚠️ ${sameBed.length} sin vincular ${forms}`);
  L.push(mark("pend", pl.join("\n")));
  const prev = m.perEpisode[(m.perEpisode.indexOf(p) + 5) % 6].e, nxt = m.perEpisode[(m.perEpisode.indexOf(p) + 1) % 6].e;
  const rows = [
    [btn(`🧪 Resultados ${f.results}`, `p:r:${epId}`), btn(`💊 Indicaciones ${f.indications}`, `p:i:${epId}`)],
    [btn("📈 Evolución", `p:e:${epId}`), btn(`📋 Pendientes ${p.mine.length}`, `p:t:${epId}`)],
    [btn(`◀ ${prev.bed} ${prev.alias}`, `p:v:${prev.id}`), btn("🗂 Ronda", "v:r:1"), btn("📱 App", "", true), btn(`${nxt.bed} ${nxt.alias} ▶`, `p:v:${nxt.id}`)],
  ];
  return { text: L.join("\n"), keyboard: rows };
}

// ───────────── Vista global «Sin hora» ─────────────
export const PAGE = 6;

export function sinHora(m, page = 1) {
  const list = [...m.sinHora].sort((a, b) =>
    (a.episode ? 0 : a.written ? 2 : 1) - (b.episode ? 0 : b.written ? 2 : 1) ||
    (a.episode?.bed ?? "").localeCompare(b.episode?.bed ?? "") ||
    (a.written ?? "").localeCompare(b.written ?? "", "es", { numeric: true }) || a.id - b.id);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const slice = list.slice((page - 1) * PAGE, page * PAGE);
  const L = [b(`🕐 Sin hora · ${list.length}`) + ` · página ${page} de ${pages}`, "Pendientes sin plazo anotado. Por cama; las sin vincular, por lo escrito."];
  let group = null;
  slice.forEach((t, i) => {
    const g = t.episode ? `Cama ${t.episode.bed} · ${esc(t.episode.alias)}` : t.written ? `⚠️ Sin vincular «${esc(t.written)}»` : "📋 Sin paciente";
    if (g !== group) L.push("", b(g)), (group = g);
    const n = (page - 1) * PAGE + i + 1;
    L.push(`${n}. ${action(t)}${t.written ? ` · anotada ${t.created}` : ""}`);
  });
  const tb = slice.map((t, i) => {
    const n = (page - 1) * PAGE + i + 1;
    return btn(`${n} · ${t.episode ? `c${t.episode.bed} ${t.episode.alias}` : t.written ? `⚠️«${t.written}»` : "📋 general"}`, `t:v:${t.id}:s${page}`);
  });
  const rows = [];
  for (let i = 0; i < tb.length; i += 2) rows.push(tb.slice(i, i + 2));
  rows.push([
    page > 1 ? btn(`◀ ${(page - 2) * PAGE + 1}–${(page - 1) * PAGE}`, `g:s:${page - 1}`) : btn("·", "x"),
    btn(`${(page - 1) * PAGE + 1}–${(page - 1) * PAGE + slice.length} de ${list.length}`, "x"),
    page < pages ? btn(`${page * PAGE + 1}–${Math.min(list.length, (page + 1) * PAGE)} ▶`, `g:s:${page + 1}`) : btn("·", "x"),
  ]);
  rows.push([btn("🗂 Ronda", "v:r:1")]);
  return { text: L.join("\n"), keyboard: rows };
}

// ───────────── Recordatorio que interrumpe ─────────────
export function recordatorio(t, at) {
  return {
    text: `⏰ ${b(`En ${untilText(t.minutes - 13).replace("en ", "")}`)} · ${esc(who(t))} · ${action(t)}\n${esc(dueText(t))} · aviso de las ${at}`,
    keyboard: [[btn("✓ Hecha", `t:d:${t.id}`), btn("⏸ En espera", `t:w:${t.id}`)], [btn("⏰ +15 min", `t:s:${t.id}`), btn("🗂 Volver a la ronda", "v:r:1")]],
  };
}
