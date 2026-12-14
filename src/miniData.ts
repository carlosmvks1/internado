import type { Deps } from "./bot";
import type { Task, TaskFields } from "./db";
import { episodeLabel, FIELDS, KIND_LABEL, MAX_ENTRY, parseFieldInput, pieceText, SOURCE_LABEL, type EpisodeView } from "./patients";
import { changeTask, dueFields } from "./reminders";
import { dueLabel, isOverdue } from "./views";
import { localDate, localToUtc } from "./time";
import { buildRonda } from "./ronda";
import { composeConsult } from "./miniConsult";

type Body = Record<string, unknown>;
const ok = (body: unknown = { ok: true }) => ({ body, status: 200 });
const fail = (status: number) => ({ body: null, status });
const validId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;

function summary(e: EpisodeView) {
  return { id: e.id, label: episodeLabel(e), alias: e.alias, bed: e.bed, status: e.status,
    age: e.age, ward: e.ward, service: e.service, admitted: e.admitted_on, opened: e.opened_at };
}
function taskLabel(t: Pick<Task,"episode_id"|"patient"|"patient_label">) {
  if (t.episode_id !== null) return t.patient_label;
  return t.patient ? "Sin vincular · " + t.patient : null;
}
function item(t: Omit<Task, "notes">, now: Date, tz: string) {
  return {
    id: t.id, episode: t.episode_id, label: taskLabel(t), action: t.action, status: t.status,
    due: dueLabel(t, now, tz), at: t.due_at, time: t.due_time, dueText: t.due_text, kind: t.due_kind,
    overdue: isOverdue(t, now), version: t.updated_at
  };
}

export async function miniData(input: Body, deps: Deps) {
  const { repo, config: { allowedUserId: chat, timeZone: tz } } = deps;
  const now = deps.now();
  const today = localDate(now, tz);
  const day = [today.y,today.m,today.d].join("-");
  const { op } = input;

  if (op === "list") {
    const [tasks, finished, episodes, wait, counts, inbox] = await Promise.all([
      repo.miniTasks(chat, false), repo.miniTasks(chat, true), repo.listEpisodes(chat, "activo", 101),
      repo.miniWaiting(chat), repo.miniCounts(chat, localToUtc(today,"00:00",tz).toISOString()), repo.countInbox(chat)
    ]);
    const visible = tasks.slice(0,100), active = episodes.slice(0,100);
    // Mismas reglas de horario y espera que /ronda. No se cargan las notas originales.
    const model = buildRonda({
      now, timeZone:tz, episodes:active, tasks:visible.map(t=>({...t, notes:[]})),
      inbox, doneToday:counts!.doneToday, draftUndecided:counts!.draftUndecided,
      waitingSince:new Map(wait.map(w=>[w.id,w.since])),
      followups:new Map(wait.flatMap(w=>w.followup ? [[w.id,new Date(w.followup)] as const] : []))
    });
    const waiting = new Map(model.waiting.map(w=>[w.id,w]));
    const dueToday = new Set(model.upcoming.map(t=>t.id));
    return ok({ day, tz, now, more: tasks.length > 100, moreEpisodes: episodes.length > 100,
      episodes: active.map(summary), summary:model.summary,
      tasks: visible.map(t=>({ ...item(t,now,tz), dueToday:dueToday.has(t.id),
        since:waiting.get(t.id)?.waitingSince, followup:waiting.get(t.id)?.followupAt })),
      finished: finished.slice(0,30).map(t => item(t, now, tz)) });
  }

  if (op === "chart" || op === "append" || op === "background" || op === "consult") {
    if (!validId(input.episode)) return fail(400);
    const e = await repo.getEpisode(input.episode);
    if (!e || e.chat_id !== chat) return fail(404);
    if (op === "chart") {
      const [data, tasks, taskHead] = await Promise.all([
        repo.miniEntries(chat, e.id), repo.miniTasks(chat, false, e.id), repo.lastMiniTaskId(chat,e.id)
      ]);
      const entries = data.slice(0,300).sort((a,b) => b.observed_at.localeCompare(a.observed_at) || b.id-a.id);
      return ok({ ...summary(e), sex:e.sex, background:e.background, diagnoses:e.diagnoses, weight:e.weight, bsa:e.bsa,
        day, tz, now, entryHead:data[0]?.id ?? 0, taskHead, moreEntries:data.length>300, more:tasks.length>100,
        tasks:tasks.slice(0,100).map(t=>item(t,now,tz)),
        entries:entries.map(x=>({ id:x.id, kind:x.kind, at:x.observed_at, text:pieceText(x),
          title:KIND_LABEL[x.kind], source:SOURCE_LABEL[x.source] })) });
    }
    if (e.status !== "activo" || input.label !== episodeLabel(e)) return fail(409);
    if (op === "consult") {
      const draft = await composeConsult(e, input, deps);
      return draft ? ok(draft) : fail(409);
    }
    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (op === "background") {
      if (input.previous !== e.background) return fail(409);
      if (!text || text.length>FIELDS.background.max || !parseFieldInput("background",text,e.background).ok || /^[-—]$/.test(text)) return fail(400);
      return await repo.setRecordField(e.id, "background", text, now, e) ? ok() : fail(409);
    }
    if (!text || text.length>MAX_ENTRY || !(input.head === 0 || validId(input.head))) return fail(400);
    const kind = input.kind;
    if (kind !== "pendiente" && kind !== "clinico" && kind !== "resultado" && kind !== "indicacion" && kind !== "motivo") return fail(400);
    const saved = await repo.addFromMini(e,input.head,text,now,kind === "pendiente" ? {kind,label:episodeLabel(e)} :
      {kind,source:kind === "resultado" ? "resultado" : kind === "clinico" ? "propio" : "pase"});
    return saved ? ok() : fail(409);
  }

  if (!validId(input.id) || typeof op !== "string" || !["done","wait","reopen","deadline"].includes(op)) return fail(400);
  const task = await repo.getTask(input.id);
  if (!task || task.chat_id !== chat) return fail(404);
  if (task.updated_at !== input.version || task.status !== input.status ||
      task.episode_id !== input.episode || taskLabel(task) !== input.label || task.action !== input.action ||
      input.at !== task.due_at || input.time !== task.due_time || input.dueText !== task.due_text || input.kind !== task.due_kind) return fail(409);
  let fields: Partial<TaskFields>;
  if (op === "deadline") {
    if (task.status === "hecha" || input.day !== day) return fail(409);
    if (input.clear === true) fields = {due_at:null, due_text:null, due_time:null, due_kind:null};
    else {
      const { when, hhmm, relation } = input;
      if (!(when==="hoy" || when==="mañana") || !(relation==="antes_de" || relation==="a_las") ||
          typeof hhmm!=="string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) return fail(400);
      fields = dueFields({day:when, due_kind:relation, due_time:hhmm, due_text:null},now,tz);
    }
  } else {
    if ((task.status==="hecha" && op !== "reopen") ||
        (task.status==="en_espera" && op==="wait") ||
        (task.status==="pendiente" && op==="reopen")) return fail(409);
    fields = {status:op==="done" ? "hecha" : op==="wait" ? "en_espera" : "pendiente"};
  }
  return await changeTask(task.id, fields, deps, task) ? ok() : fail(409);
}
