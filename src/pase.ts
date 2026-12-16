import { admittedLabel, dayOfStay, fichaCb, type FichaInput, type View } from "./f1";
import { formatTime } from "./messages";
import { KIND_LABEL, SOURCE_LABEL, pieceText, shortDate, type Entry } from "./patients";
import { esc, type Keyboard } from "./telegram";
import { localDate } from "./time";

type Cut = { at: string; cursor: number } | null;
type Block = { plain: string; html: string };
const safe = (s: string) => esc(s).replace(/\r?\n/g, "<br>");
const para = (s: string): Block => ({ plain: s, html: `<p>${safe(s)}</p>` });
const heading = (s: string): Block => ({ plain: "\n" + s, html: `<h3>${safe(s)}</h3>` });

// Solo emparejar el mismo rótulo escrito explícitamente y la misma unidad.
// Si es texto libre se conserva completo, sin inferir una tendencia.
function lab(x: Entry) {
  const m = /^([^:\n]{1,48}):\s*([<>≤≥]?\s*-?\d+(?:[.,]\d+)?)[ \t]+([^\s]+)$/u.exec(x.text.trim());
  return m ? { key: m[1]!.trim() + "|" + m[3], label: m[1]!.trim(), value: m[2] + " " + m[3] } : null;
}

export function pase(input: FichaInput, last: Cut, oral = false, requested = 1): View & { rich: string } {
  const { episode: e, board: b } = input;
  const tz = b.timeZone;
  const stamp = (iso: string) => `${shortDate(iso, tz)} ${formatTime(iso, tz)}`;
  const entries = input.entries.filter((x) => x.episode_id === e.id && x.chat_id === e.chat_id);
  const fresh = entries.filter((x) => x.id > (last?.cursor ?? 0));
  const cursor = entries.reduce((n, x) => Math.max(n, x.id), 0);
  const day = dayOfStay(e.admitted_on, b.now, tz);
  const who = `${e.bed ? "CAMA " + e.bed : "Sin cama"} · ${e.alias}`;
  const identity = [
    e.sex === "F" ? "Mujer" : e.sex === "M" ? "Hombre" : "Sexo sin registrar",
    e.age || "Edad sin registrar",
  ].join(" · ");
  const location = [e.service || "Servicio sin registrar", e.ward].filter(Boolean).join(" · ");
  const person = identity + "\n" + location;
  const stay = `Día hospitalario ${day ?? "por verificar"} · ${admittedLabel(e, tz)}`;
  const mode = last ? "Seguimiento · Desde " + stamp(last.at) : "Primer pase";
  const title = [who, person, stay, mode].join("\n");
  const top = `<h2>${safe(who)}</h2><p><b>${safe(person)}<br>${safe(stay)}</b><br>${safe(mode)}</p>`;
  const dx = e.diagnoses?.split("\n").filter((s) => s.trim()) ?? [];
  const diagnoses = dx.length ? dx.map((s, i) => `${i + 1}. ${s}`).join("\n") : "Sin diagnósticos consignados.";
  const blocks: Block[] = [];
  const ref = (x: Entry) =>
    `${stamp(x.observed_at)} · ${SOURCE_LABEL[x.source]}` +
    (stamp(x.created_at) !== stamp(x.observed_at) ? " · registrado " + stamp(x.created_at) : "");
  const tagged = (x: Entry, tag: string) => x.kind === "clinico" && x.subject === tag;
  for (const [tag, label] of [
    ["anamnesis", "I. Anamnesis"],
    ["examen", "II. Examen físico"],
  ] as const) {
    blocks.push(heading(label));
    const group = fresh.filter((x) => tagged(x, tag));
    for (const x of group) blocks.push(para(`${x.text} (${ref(x)})`));
    if (
      !group.length ||
      (tag === "examen" && !group.some((x) => localDate(new Date(x.observed_at), tz) === localDate(b.now, tz)))
    )
      blocks.push(para(tag === "examen" ? "Examen de hoy por verificar." : "Sin relato nuevo registrado."));
  }
  blocks.push(heading("III. Novedades"));
  const news = fresh.filter((x) => !tagged(x, "anamnesis") && !tagged(x, "examen"));
  if (!news.length) blocks.push(para("Sin novedades registradas."));
  const results = news.filter((x) => x.kind === "resultado");
  let rows: string[] = [],
    lines: string[] = [];
  function flush() {
    if (!rows.length) return;
    blocks.push({
      plain: lines.join("\n"),
      html: `<table bordered compact><tr><th>Estudio</th>${last ? "<th>Previo</th>" : ""}<th>${last ? "Nuevo" : "Valor"}</th></tr>${rows.join("")}</table>`,
    });
    rows = [];
    lines = [];
  }
  for (const x of results) {
    const item = lab(x);
    if (!item) {
      flush();
      blocks.push(para(`Resultado · ${ref(x)}\n${x.text}`));
      continue;
    }
    const prev =
      last &&
      entries
        .filter((y) => y.kind === "resultado" && y.id <= last.cursor && y.observed_at < x.observed_at && lab(y)?.key === item.key)
        .at(-1);
    const before = prev ? lab(prev)!.value + "\n" + ref(prev) : "—";

    rows.push(
      `<tr><td>${safe(item.label)}</td>${last ? "<td>" + safe(before) + "</td>" : ""}<td><b>${safe(item.value)}</b><br>${safe(ref(x))}</td></tr>`,
    );
    lines.push(`${x.text} (${ref(x)})${prev ? " · Previo " + before.replace("\n", " · ") : ""}`);
    if (rows.join("").length > 1450 || rows.length === 5) flush();
  }
  flush();
  for (const x of news.filter((x) => x.kind !== "resultado")) {
    const label = x.kind === "indicacion" ? "Indicación" : x.kind === "clinico" ? "Dato sin clasificar" : KIND_LABEL[x.kind];
    blocks.push(para(`${label} · ${ref(x)}\n${pieceText(x)}`));
  }
  blocks.push(heading("IV. Pendientes"));
  const tasks = b.all
    .filter((t) => t.episodeId === e.id && !t.unlinked)
    .sort((a, b) => (a.dueAt ?? "~").localeCompare(b.dueAt ?? "~"));
  if (!tasks.length) blocks.push(para("Sin tareas abiertas vinculadas."));
  for (const t of tasks)
    blocks.push(
      para(
        [
          t.status === "en_espera" ? "En espera" : "",
          t.overdue ? "Vencida" : "",
          t.due,
          t.action,
          t.followupAt ? "Seguimiento " + stamp(t.followupAt) : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
  const pages: Block[][] = [[]];
  const budget = Math.max(1200, 3350 - diagnoses.length);
  let used = 0;
  let section: Block | undefined;
  for (const block of blocks) {
    const size = block.plain.length + 1;
    if (block.html.startsWith("<h3>")) {
      section = block;
      continue;
    }
    const prev = pages.at(-1)!;
    if (used && used + size + (section?.plain.length ?? 0) > budget) {
      if (!section)
        section = prev
          .slice()
          .reverse()
          .find((x) => x.html.startsWith("<h3>"));
      pages.push([]);
      used = 0;
    }
    if (section) {
      pages.at(-1)!.push(section);
      used += section.plain.length + 1;
      section = undefined;
    }
    pages.at(-1)!.push(block);
    used += size;
  }
  const page = Math.max(1, Math.min(requested, pages.length));
  const chunk = pages[page - 1]!;
  const foot = `${who} · ${admittedLabel(e, tz)}${pages.length > 1 ? " · " + page + "/" + pages.length : ""}`;
  const button = (text: string, op: string, arg = "") => ({ text, callback_data: fichaCb(op, e.id, arg) });
  const keyboard: Keyboard = [];
  if (pages.length > 1)
    keyboard.push([
      ...(page > 1 ? [button("◀ Anterior", oral ? "g" : "s", String(page - 1))] : []),
      ...(page < pages.length ? [button("Siguiente ▶", oral ? "g" : "s", String(page + 1))] : []),
    ]);
  keyboard.push([button(oral ? "Volver al pase" : "Guion oral", oral ? "s" : "g", String(page)), button("Ficha completa", "f")]);
  keyboard.push([button("Anamnesis", "w", "a"), button("Examen físico", "w", "x")]);
  if (page === pages.length && (!last || fresh.length)) keyboard.push([button("✓ Marcar presentado", "z", String(cursor))]);
  const plain = chunk.map((p) => p.plain).join("\n");
  const lead = dx.length ? "Diagnósticos consignados: " + dx.join("; ") + "." : diagnoses;
  const narrative = chunk
    .map((p) => p.plain)
    .map((s) => {
      switch (s.trim()) {
        case "I. Anamnesis":
          return "\nEn la anamnesis:";
        case "II. Examen físico":
          return "\nAl examen físico:";
        case "III. Novedades":
          return last ? "\nDesde el pase previo:" : "\nEstudios y novedades:";
        case "IV. Pendientes":
          return "\nQueda por revisar:";
        default:
          return s;
      }
    })
    .join(" ");
  const speech = [who, identity, location, stay].join(". ") + ".\n" + lead + "\n" + narrative;
  return {
    keyboard,
    text: oral ? speech + "\n\n" + foot : title + "\n\nDiagnósticos\n" + diagnoses + "\n" + plain + "\n\n" + foot,
    rich: oral
      ? `<h3>Guion oral · ${safe(mode)}</h3><p>${safe(speech)}</p>` + para(foot).html
      : top + "<h3>Diagnósticos</h3>" + para(diagnoses).html + chunk.map((p) => p.html).join("") + para(foot).html,
  };
}
