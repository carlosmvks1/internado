/**
 * PROTOTIPO LOCAL (no es código del producto): ficha de lectura estable para el pase.
 * Recibe exactamente las mismas entradas que fichaF1 (FichaInput) y devuelve el mismo tipo de vista.
 *
 * Lugares fijos, siempre presentes y siempre en el mismo orden (aunque estén vacíos):
 *   1 Identidad y estancia            5 🧪 Resultado (la última toma, con fecha, hora y fuente)
 *   2 🩺 Diagnósticos consignados       6 📋 Pendientes y ⏸ esperas
 *     y 💭 impresiones con su certeza  7 ⚠️ aviso breve de tareas ajenas al ingreso
 *   3 📁 Antecedentes, íntegros       8 Identidad repetida justo encima de los botones, con la hora de la vista
 *   4 🩺 Clínica (el último registro clínico desde ayer 07:00, con fecha, hora y fuente)
 *
 * Variante "B" (comparación interna): los antecedentes van antes de los diagnósticos.
 *
 * Reglas: no se infiere motivo de ingreso, gravedad, cambio, alergias ni prioridad. Nada se acorta:
 * lo que no se muestra se cuenta por clase y queda a un toque. Una impresión idéntica (mismo texto y
 * misma certeza) registrada varias veces se muestra una vez con todas sus fechas.
 */
import { actionHtml, admittedLabel, dayOfStay, dueHtml, fichaCb, viewCb, type FichaInput, type View } from "../../../src/f1";
import { formatTime } from "../../../src/messages";
import { CERTAINTY_LABEL, SOURCE_LABEL, pieceText, shortDate, type Entry, type EpisodeView } from "../../../src/patients";
import type { RondaTask } from "../../../src/ronda";
import { esc, type InlineButton, type Keyboard } from "../../../src/telegram";
import { addDays, localDate, localToUtc } from "../../../src/time";

const btn = (text: string, data: string): InlineButton => ({ text, callback_data: data });
const bold = (h: string) => `<b>${h}</b>`;
const bedTitle = (e: Pick<EpisodeView, "bed" | "alias">) => (e.bed ? `Cama ${e.bed} · ${e.alias}` : `${e.alias} · sin cama`);
const byDue = (a: RondaTask, b: RondaTask) => Date.parse(a.dueAt ?? "") - Date.parse(b.dueAt ?? "") || a.n - b.n;
const MAX_NEXT = 3;
const MAX_SAME_DRAW = 3;

function when(x: Entry, tz: string) {
  return `${shortDate(x.observed_at, tz)} ${formatTime(x.observed_at, tz)} (${SOURCE_LABEL[x.source]})`;
}

export function fichaCandidata(f: FichaInput, variant: "A" | "B" = "A"): View {
  const { board: b, episode: e, entries } = f;
  const tz = b.timeZone;
  const active = e.status === "activo";
  const p = b.perEpisode.find((x) => x.e.id === e.id);
  const open = p ? [...p.pending, ...p.waiting] : b.egresados.find((g) => g.episodeId === e.id)?.tasks ?? [];
  const pending = open.filter((r) => r.status === "pendiente");
  const waiting = open.filter((r) => r.status === "en_espera");
  const day = active ? dayOfStay(e.admitted_on, b.now, tz) : null;
  const L: string[] = [];

  // 1 · Identidad y estancia
  L.push([bold(`🛏 ${esc(bedTitle(e))}`), e.sex ?? "", e.age ? esc(e.age) : "", day ? `día ${day}` : ""].filter(Boolean).join(" · "));
  if (!active) L.push(`🏁 Egresado${e.discharged_at ? ` el ${shortDate(e.discharged_at, tz)}` : ""}: solo lectura.`);
  L.push([e.service, e.ward].filter(Boolean).map((x) => esc(x!)).concat(esc(admittedLabel(e, tz))).join(" · "));

  // 2 · Diagnósticos e impresiones (todas, agrupando solo las idénticas)
  const dxBlock: string[] = [];
  const dx = e.diagnoses ? e.diagnoses.split("\n").filter(Boolean) : [];
  dxBlock.push(bold(`🩺 Diagnósticos consignados · ${dx.length}`));
  if (dx.length) dx.forEach((d, i) => dxBlock.push(`${i + 1}. ${esc(d)}`));
  else dxBlock.push("Sin diagnósticos anotados.");
  const imp = entries.filter((x) => x.kind === "impresion");
  const groups = new Map<string, Entry[]>();
  for (const x of imp) {
    const k = `${x.certainty ?? "sospecha"}|${x.text.trim()}`;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  for (const g of groups.values()) {
    const dates = [...new Set(g.map((x) => shortDate(x.observed_at, tz)))];
    dxBlock.push(`💭 ${CERTAINTY_LABEL[g[0]!.certainty ?? "sospecha"]} (Dr, ${dates.join(" y ")}): ${actionHtml(g[0]!.text)}`);
  }

  // 3 · Antecedentes íntegros (texto libre tal como se escribió)
  const bgBlock = [`${bold("📁 Antecedentes:")} ${e.background ? actionHtml(e.background) : "sin antecedentes anotados."}`];

  if (variant === "B") L.push(...bgBlock, ...dxBlock);
  else L.push(...dxBlock, ...bgBlock);

  // 4 y 5 · Registros desde ayer 07:00, con selección explícita
  const since = localToUtc(addDays(localDate(b.now, tz), -1), "07:00", tz).getTime();
  const recs = entries.filter((x) => Date.parse(x.observed_at) >= since);
  const latest = (k: Entry["kind"]) => recs.filter((x) => x.kind === k).at(-1);
  const shown = new Set<number>();
  const c = latest("clinico");
  if (c) {
    shown.add(c.id);
    L.push(`🩺 ${bold("Clínica")} · ${when(c, tz)}: ${actionHtml(pieceText(c))}`);
  } else L.push(`🩺 ${bold("Clínica")}: nada anotado desde ayer 07:00`);
  const r = latest("resultado");
  if (r) {
    const draw = recs.filter((x) => x.kind === "resultado" && x.observed_at === r.observed_at);
    const show = draw.slice(0, MAX_SAME_DRAW);
    show.forEach((x) => shown.add(x.id));
    L.push(`🧪 ${bold("Resultado")} · ${when(r, tz)}: ${show.map((x) => actionHtml(x.text)).join(" · ")}`);
  } else L.push(`🧪 ${bold("Resultado")}: nada anotado desde ayer 07:00`);
  const rest = recs.filter((x) => !shown.has(x.id) && x.kind !== "impresion");
  if (rest.length) {
    const by = (k: Entry["kind"], icon: string, one: string, many: string) => {
      const n = rest.filter((x) => x.kind === k).length;
      return n ? `${icon} ${n} ${n === 1 ? one : many}` : "";
    };
    const parts = [by("clinico", "🩺", "clínico", "clínicos"), by("resultado", "🧪", "resultado", "resultados"), by("indicacion", "💊", "indicación", "indicaciones"), by("motivo", "🎯", "motivo", "motivos")].filter(Boolean);
    L.push(`Además desde ayer 07:00: ${parts.join(" · ")} → 📈 Evolución`);
  }

  // 6 · Pendientes y esperas
  L.push(`${bold(`📋 Pendientes · ${pending.length}`)}${waiting.length ? ` · ⏸ ${waiting.length} en espera` : ""}`);
  const next = pending.filter((t) => t.overdue || b.hoy.includes(t) || b.proximas.includes(t)).sort(byDue);
  for (const t of next.slice(0, MAX_NEXT)) L.push(`${t.overdue ? "🔴" : "⏰"} ${dueHtml(t.due)}: ${actionHtml(t.action)}`);
  const others = pending.filter((t) => !next.slice(0, MAX_NEXT).includes(t));
  if (others.length) {
    const conHora = others.filter((t) => t.dueAt).length;
    const sinHora = others.length - conHora;
    L.push(`y ${others.length} más (${[conHora ? `${conHora} con hora` : "", sinHora ? `${sinHora} sin hora` : ""].filter(Boolean).join(", ")}) → 📋 Pendientes`);
  }
  if (waiting.length) {
    L.push(`⏸ ${actionHtml(waiting[0]!.action)}`);
    if (waiting.length > 1) L.push(`y ${waiting.length - 1} más en espera → 📋 Pendientes`);
  }

  // 7 · Aviso breve: tareas anotadas solo con la cama o las siglas
  const sb = active
    ? b.sinVincular.filter((t) => {
        const w = (t.written ?? "").trim().replace(/^cama\s*/i, "").toLocaleLowerCase("es");
        return (e.bed && w === e.bed.toLocaleLowerCase("es")) || w === e.alias.toLocaleLowerCase("es");
      })
    : [];
  if (sb.length) L.push(`⚠️ ${sb.length} «${esc(sb[0]!.written ?? "")}» sin vincular: no ${sb.length === 1 ? "es" : "son"} de este ingreso`);

  // 8 · Identidad junto a los botones
  L.push(`— ${bold(esc(bedTitle(e)))} · ${esc(admittedLabel(e, tz))} · 🔄 ${formatTime(b.now.toISOString(), tz)}`);

  const n = (k: Entry["kind"]) => entries.filter((x) => x.kind === k).length;
  const kb: Keyboard = [
    [btn(`🧪 Resultados ${n("resultado")}`, fichaCb("r", e.id)), btn(`💊 Indicaciones ${n("indicacion")}`, fichaCb("i", e.id))],
    [btn("📈 Evolución", fichaCb("e", e.id)), btn(`📋 Pendientes ${open.length}`, viewCb("P", e.id))],
  ];
  if (active) {
    const url = b.data.miniAppUrl;
    kb.push([btn("📝 Anotar", fichaCb("n", e.id)), btn("✏️ Editar", `p:v:${e.id}:`), ...(url ? [{ text: "📱 App", callback_data: "f:m:0:", web_app: { url: `${url}?ficha=${e.id}` } }] : [])]);
    const i = b.perEpisode.findIndex((x) => x.e.id === e.id);
    const N = b.perEpisode.length;
    const short = (x: EpisodeView) => `${x.bed ? `${x.bed} ` : ""}${x.alias}`;
    if (i >= 0 && N > 1) {
      const prev = b.perEpisode[(i + N - 1) % N]!.e;
      const nxt = b.perEpisode[(i + 1) % N]!.e;
      kb.push([btn(`◀ ${short(prev)}`, fichaCb("f", prev.id)), btn("🗂 Ronda", viewCb("a")), btn(`${short(nxt)} ▶`, fichaCb("f", nxt.id))]);
    } else kb.push([btn("🗂 Ronda", viewCb("a"))]);
  } else kb.push([btn("✏️ Ficha completa", `p:v:${e.id}:`), btn("🗂 Ronda", viewCb("a"))]);
  return { text: L.join("\n"), keyboard: kb };
}
