import type { RotationCounts, RotationSnapshot } from "./db";
import type { Deps } from "./bot";
import { CERTAINTY_LABEL, KIND_LABEL, SOURCE_LABEL } from "./patients";
import { formatDue, STATUS_LABEL } from "./views";
import { localDate } from "./time";

export function rotationView(counts: RotationCounts, confirming = false) {
  const summary = [
    "Rotación",
    `Pacientes: ${counts.patients}`,
    `Ingresos: ${counts.active} activos y ${counts.discharged} egresados`,
    `Tareas: ${counts.open} abiertas y ${counts.done} hechas`,
    `Piezas del registro: ${counts.entries} · Notas: ${counts.notes}`,
  ].join("\n");
  return confirming ? {
    text: `${summary}\n\nNo se puede deshacer. ¿Exportaste?`,
    keyboard: [[
      { text: "Sí, borrar todo", callback_data: "rot:confirm" },
      { text: "Cancelar", callback_data: "rot:cancel" },
    ]],
  } : {
    text: `${summary}\n\nExportá primero. Borrar no se puede deshacer.`,
    keyboard: [[
      { text: "📦 Exportar", callback_data: "rot:export" },
      { text: "🗑 Borrar todo", callback_data: "rot:delete" },
    ]],
  };
}

export async function exportRotation(chatId: number, { repo, tg, config, now }: Deps): Promise<void> {
  const snapshot = await repo.rotationSnapshot(chatId);
  const { y, m, d } = localDate(now(), config.timeZone);
  const date = [String(y).padStart(4, "0"), String(m).padStart(2, "0"), String(d).padStart(2, "0")].join("-");
  const filename = `rotacion-${date}`;
  await tg.sendDocument(chatId, filename + ".md", new Blob(
    [rotationMarkdown(snapshot, date, config.timeZone)], { type: "text/markdown;charset=utf-8" },
  ));
  await tg.sendDocument(chatId, filename + ".json", new Blob(
    [JSON.stringify(snapshot, null, 2) + "\n"], { type: "application/json;charset=utf-8" },
  ));
}

function groupBy<T, K>(rows: T[], keyOf: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function chronological<T>(rows: T[], at: (row: T) => string): T[] {
  return [...rows].sort((a, b) => Date.parse(at(a)) - Date.parse(at(b)));
}

function rotationMarkdown(data: RotationSnapshot, date: string, timeZone: string): string {
  const format = new Intl.DateTimeFormat("es-HN", {
    timeZone, dateStyle: "short", timeStyle: "short", hourCycle: "h23",
  });
  const at = (iso: string | null) => iso ? format.format(new Date(iso)) : "—";
  const episodes = groupBy(data.episodes, e => e.patient_id);
  const beds = groupBy(data.bed_assignments, b => b.episode_id);
  const entries = groupBy(data.entries, e => e.episode_id);
  const tasks = groupBy(data.tasks, t => t.episode_id);
  const taskLine = (t: RotationSnapshot["tasks"][number]) => {
    const due = t.due_at
      ? `${t.due_kind === "antes_de" ? "Antes de " : ""}${at(t.due_at)}`
      : formatDue(t) || "—";
    const label = t.episode_id === null && t.patient ? ` (${t.patient})` : "";
    return `- ${t.action}${label} · ${STATUS_LABEL[t.status]} · Plazo: ${due} · Cierre: ${at(t.completed_at)}`;
  };
  const lines = [`# Rotación · ${date}`, "", `Zona horaria: ${timeZone}`];
  for (const p of data.patients) {
    lines.push("", `## ${p.alias} · Paciente #${p.id}`, "",
      `- Sexo: ${p.sex ?? "—"}`, `- Antecedentes: ${p.background ?? "—"}`);
    for (const e of chronological(episodes.get(p.id) ?? [], e => e.opened_at)) {
      lines.push("", `### Ingreso #${e.id} · ${e.status}`, "",
        `- Cama: ${e.bed ?? "—"}`, `- Servicio: ${e.service ?? "—"}`, `- Sala: ${e.ward ?? "—"}`,
        `- Edad: ${e.age ?? "—"}`, `- Peso: ${e.weight ?? "—"}`,
        `- Ingreso: ${e.admitted_on ?? at(e.opened_at)}`, `- Egreso: ${at(e.discharged_at)}`,
        "- Diagnósticos:", ...(e.diagnoses ?? "—").split("\n").map(d => `  - ${d}`));

      lines.push("", "#### Historial de camas", "");
      for (const b of chronological(beds.get(e.id) ?? [], b => b.from_at)) {
        lines.push(`- Cama ${b.bed} · Desde ${at(b.from_at)} · Hasta ${at(b.to_at)}`);
      }
      if (!beds.has(e.id)) lines.push("Sin asignaciones registradas.");

      lines.push("", "#### Registro", "");
      for (const item of chronological(entries.get(e.id) ?? [], item => item.observed_at)) {
        const certainty = item.certainty ? CERTAINTY_LABEL[item.certainty] : "—";
        lines.push(`- ${at(item.observed_at)} · ${KIND_LABEL[item.kind]} · Certeza: ${certainty} · Fuente: ${SOURCE_LABEL[item.source]}`,
          `  - Texto: ${item.text}`, `  - Frase original: ${item.quote ?? "—"}`);
      }
      if (!entries.has(e.id)) lines.push("Sin piezas registradas.");

      lines.push("", "#### Tareas", "", ...(tasks.get(e.id)?.map(taskLine) ?? ["Sin tareas."]));
    }
  }
  lines.push("", "## Tareas sin paciente", "", ...(tasks.get(null)?.map(taskLine) ?? ["Sin tareas."]));
  const inbox = data.notes.filter(n => n.status === "inbox" && n.batch_id === null);
  lines.push("", "## Notas en la bandeja", "");
  for (const n of chronological(inbox, n => n.sent_at)) lines.push(`- ${at(n.sent_at)} · ${n.text}`);
  if (!inbox.length) lines.push("Bandeja vacía.");
  return lines.join("\n") + "\n";
}
