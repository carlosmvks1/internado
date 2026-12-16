/**
 * v0.5 · Flujo de Telegram de pacientes, ingresos y camas (docs/v0.5-expediente.md §2).
 *
 * Comandos: /nuevo ABC 5 · /paciente 5|ABC · /pacientes · /vincular.
 * Botones p:<op>:<id>:<arg> (id = ingreso, salvo donde se indica) y k:<op>:<id>:<arg> (vincular tareas).
 */
import type { Deps } from "./bot";
import type { PatientPrompt, Task } from "./db";
import {
  FIELDS,
  FIELD_BY_CODE,
  MAX_ENTRY,
  NOTE_KINDS,
  askFieldText,
  askText,
  checkAlias,
  checkBed,
  chooserView,
  confirmView,
  entryLine,
  episodeKeyboard,
  episodeLabel,
  episodeListView,
  episodeText,
  formatDateTime,
  labelKey,
  linkCb,
  linkGroupView,
  noteKindView,
  parseFieldInput,
  parseNewArgs,
  patientCb,
  recordView,
  shortDate,
  type EpisodeView,
  type LinkGroup,
  type RecordLine,
  type TextField,
} from "./patients";
import type { Keyboard, Message } from "./telegram";
import { showFicha } from "./f1Flow";

type Answer = (text?: string) => Promise<void>;
type View = { text: string; keyboard: Keyboard };

async function show(chatId: number, messageId: number | undefined | null, view: View, deps: Deps): Promise<void> {
  if (messageId) {
    try {
      await deps.tg.editMessage(chatId, messageId, view.text, view.keyboard);
      return;
    } catch (err) {
      console.warn("no se pudo editar; envío un mensaje nuevo", err);
    }
  }
  await deps.tg.sendMessage(chatId, view.text, { keyboard: view.keyboard });
}

const tz = (deps: Deps) => deps.config.timeZone;
const btn = (text: string, data: string) => ({ text, callback_data: data });

// ───────────── Pantallas ─────────────

export async function showEpisode(chatId: number, messageId: number | undefined | null, episodeId: number, deps: Deps, banner?: string) {
  const e = (await deps.repo.getEpisode(episodeId))!;
  const all = await deps.repo.episodesOfPatient(e.patient_id);
  const screen = {
    episode: e,
    index: all.findIndex((x) => x.id === e.id) + 1,
    total: all.length,
    counts: await deps.repo.episodeCounts(e.id),
    impressions: (await deps.repo.listEntries(e.id)).filter((x) => x.kind === "impresion"),
    banner,
  };
  await show(chatId, messageId, { text: episodeText(screen, tz(deps)), keyboard: episodeKeyboard(screen) }, deps);
}

export async function showList(chatId: number, messageId: number | undefined, mode: "activos" | "egresados", deps: Deps) {
  const list = await deps.repo.listEpisodes(chatId, mode === "activos" ? "activo" : "egresado");
  const view = episodeListView(
    list,
    {
      mode,
      discharged: mode === "activos" ? await deps.repo.countEpisodes(chatId, "egresado") : 0,
      unlinked: mode === "activos" ? await deps.repo.countUnlinked(chatId) : 0,
    },
    tz(deps),
  );
  await show(chatId, messageId, view, deps);
}

/** «contradicción resuelta (certeza): la IA propuso «confirmada»; elegido «descartada» (…)». */
function resolutionText(oldV: string | null, newV: string | null): string {
  try {
    const o = JSON.parse(oldV ?? "{}") as { campo?: string; propuesta?: string; nota?: string | null };
    const n = JSON.parse(newV ?? "{}") as { elegido?: string; como?: string };
    return `contradicción con la nota resuelta (${o.campo}): la IA propuso «${o.propuesta}»${o.nota ? `, la nota dice «${o.nota}»` : ""}; elegido «${n.elegido}» (${n.como})`;
  } catch {
    return `contradicción con la nota resuelta: ${newV ?? ""}`;
  }
}

async function recordLines(e: EpisodeView, deps: Deps): Promise<RecordLine[]> {
  const z = tz(deps);
  // Primero los movimientos: a igual hora, el orden (estable) deja «ingreso» arriba.
  const lines: RecordLine[] = [];
  for (const ev of await deps.repo.recordEvents(e.id)) {
    const when = formatDateTime(ev.at, z);
    const text =
      ev.field === "pase_presentado" ? `🗣 ${when} pase presentado`
      : ev.field === "ingreso" ? `🏥 ${when} ingreso · ${ev.new_value}`
      : ev.field === "cama" ? `🛏 ${when} cama ${ev.old_value ?? "(sin cama)"} → ${ev.new_value ?? "(sin cama)"}`
      : ev.field === "egreso" ? `🏁 ${when} egreso · liberó ${ev.old_value}`
      : ev.field === "egreso_corregido" ? `↩ ${when} egreso corregido · ${ev.new_value}`
      : ev.field === "contradiccion" ? `⛔ ${when} ${resolutionText(ev.old_value, ev.new_value)}`
      : `✏️ ${when} ${FIELDS[ev.field as TextField]?.label ?? ev.field}: ${ev.new_value?.replace(/\n/g, "; ") ?? "(borrado)"}`;
    lines.push({ at: ev.at, text });
  }
  lines.push(...(await deps.repo.listEntries(e.id)).map((x) => entryLine(x, z)));
  for (const t of await deps.repo.tasksOfEpisode(e.id)) {
    const state = t.status === "hecha" ? "✅ hecha" : t.status === "en_espera" ? "⏸ en espera" : "pendiente";
    lines.push({ at: t.created_at, text: `📋 ${formatDateTime(t.created_at, z)} ${t.action} (${state})` });
  }
  return lines;
}

// ───────────── Comandos ─────────────

/** Devuelve true si el comando era de pacientes. */
export async function patientCommand(command: string, msg: Message, deps: Deps): Promise<boolean> {
  const chatId = msg.chat.id;
  const arg = (msg.text ?? "").trim().replace(/^\/\S+\s*/, "");
  switch (command) {
    case "pacientes":
      await showList(chatId, undefined, "activos", deps);
      return true;
    case "nuevo":
      await newPatient(chatId, arg, deps);
      return true;
    case "paciente": {
      if (!arg) {
        await showList(chatId, undefined, "activos", deps);
        return true;
      }
      const found = await deps.repo.searchEpisodes(chatId, arg);
      if (found.length === 1) {
        await showEpisode(chatId, undefined, found[0]!.id, deps);
      } else if (!found.length) {
        await deps.tg.sendMessage(
          chatId,
          `No hay nadie en la cama «${arg}» ni un paciente con esas siglas.\nPara ingresarlo: /nuevo ABC ${arg} (siglas y cama).`,
        );
      } else {
        const view = episodeListView(found, { mode: "busqueda", heading: `🔎 «${arg}» coincide con ${found.length}. Elegí:` }, tz(deps));
        await show(chatId, undefined, view, deps);
      }
      return true;
    }
    case "vincular":
      await showLinkGroup(chatId, undefined, 0, deps);
      return true;
  }
  return false;
}

/**
 * /nuevo ABC 5. Si la cama está ocupada, no se fuerza. Si ya existe alguien con esas siglas,
 * el usuario decide si es la misma persona (nuevo ingreso) u otra (paciente nuevo): nunca se adivina.
 */
async function newPatient(chatId: number, raw: string, deps: Deps): Promise<void> {
  const parsed = parseNewArgs(raw);
  if (!parsed.ok) {
    await deps.tg.sendMessage(chatId, parsed.error);
    return;
  }
  await admitNew(chatId, parsed.value.alias, parsed.value.bed, deps);
}

async function admitNew(chatId: number, alias: string, bed: string | null, deps: Deps, messageId?: number, forceNew = false): Promise<void> {
  const { repo } = deps;
  if (bed) {
    const occ = await repo.occupant(chatId, bed);
    if (occ) {
      await show(chatId, messageId, bedTakenView(bed, occ), deps);
      return;
    }
  }
  if (!forceNew) {
    const active = await repo.activeByAlias(chatId, alias);
    const past = await repo.latestDischargedByAlias(chatId, alias);
    if (active.length || past.length) {
      const lines = [
        `Ya existe «${alias}». ¿Es la misma persona?`,
        "",
        ...active.map((e) => `• ${episodeLabel(e)} (ingresado ahora)`),
        ...past.map((e) => `• ${e.alias} · egresado ${e.discharged_at ? shortDate(e.discharged_at, tz(deps)) : ""} · última cama ${e.bed ?? "—"}`),
      ];
      const rows: Keyboard = [
        ...active.map((e) => [btn(`Abrir ${episodeLabel(e)}`.slice(0, 40), patientCb("v", e.id))]),
        ...past.map((e) => [btn(`🏥 Nuevo ingreso de ${e.alias}${bed ? ` en cama ${bed}` : ""}`.slice(0, 40), patientCb("I", e.id, bed ?? ""))]),
        [btn("🆕 Es otra persona", patientCb("N", 0, `${alias}|${bed ?? ""}`))],
      ];
      await show(chatId, messageId, { text: lines.join("\n"), keyboard: rows }, deps);
      return;
    }
  }
  const r = await repo.createPatient(chatId, alias, bed, deps.now());
  if (!r.ok) {
    await show(chatId, messageId, r.occupant ? bedTakenView(bed!, r.occupant) : { text: "No se pudo crear.", keyboard: [] }, deps);
    return;
  }
  await showEpisode(chatId, messageId, r.episode.id, deps, `🆕 ${alias} ingresado ${bed ? `en cama ${bed}` : "sin cama"}. Completá la ficha con los botones.`);
}

function bedTakenView(bed: string, occ: EpisodeView): View {
  return {
    text: `🛏 La cama ${bed} está ocupada por ${episodeLabel(occ)}.\nPrimero cambiá de cama o egresá a ${occ.alias}; no los mezclo.`,
    keyboard: [[btn(`Abrir ${episodeLabel(occ)}`.slice(0, 40), patientCb("v", occ.id))]],
  };
}

// ───────────── Botones de la ficha ─────────────

export async function handlePatientButton(
  chatId: number,
  op: string,
  id: number,
  arg: string | undefined,
  messageId: number | undefined,
  answer: Answer,
  deps: Deps,
): Promise<void> {
  const { repo, tg } = deps;
  if (op === "l" || op === "L") {
    await showList(chatId, messageId, op === "l" ? "activos" : "egresados", deps);
    return answer();
  }
  if (op === "N") {
    // «Es otra persona»: paciente nuevo aunque las siglas coincidan.
    const [alias, bed] = (arg ?? "").split("|");
    const a = checkAlias(alias ?? "");
    const b = checkBed(bed || "-");
    if (!a.ok || !b.ok) return answer("Opción inválida.");
    await admitNew(chatId, a.value, b.value, deps, messageId, true);
    return answer();
  }
  const e = await repo.getEpisode(id);
  if (!e || e.chat_id !== chatId) return answer("No encontrado.");
  const refresh = (banner?: string) => showEpisode(chatId, messageId, id, deps, banner);
  const ask = async (field: string, text: string, placeholder: string) => {
    const promptId = await tg.sendMessage(chatId, text, { forceReply: { placeholder } });
    await repo.savePatientPrompt(chatId, promptId, { episode_id: id, field, view_id: messageId ?? null }, deps.now());
  };

  const editOps = ["x", "f", "m", "n", "w", "e", "E"];
  if (e.status === "egresado" && editOps.includes(op)) {
    await refresh();
    return answer("Este ingreso está cerrado. Corregí el egreso o abrí un nuevo ingreso.");
  }

  switch (op) {
    case "v":
      await refresh();
      return answer();
    case "x": {
      const sex = arg === "M" || arg === "F" ? arg : arg === "-" ? null : undefined;
      if (sex === undefined) return answer("Opción inválida.");
      await repo.setRecordField(id, "sex", sex, deps.now());
      await refresh();
      return answer(sex ? `Sexo: ${sex}` : "Sexo borrado");
    }
    case "f": {
      const field = FIELD_BY_CODE[arg ?? ""];
      if (!field) return answer("Opción inválida.");
      await ask(field, askFieldText(e, field), FIELDS[field].example);
      return answer();
    }
    case "m":
      await ask("bed", askText(e, "la nueva cama", "8", " «-» para dejarlo sin cama. Todo su registro sigue vinculado."), "8");
      return answer();
    case "n":
      await show(chatId, messageId, noteKindView(e), deps);
      return answer();
    case "w": {
      const k = NOTE_KINDS[arg ?? ""];
      if (!k) return answer("Opción inválida.");
      await ask(`note:${arg}`, askText(e, `el texto (${k.label})`, k.kind === "pendiente" ? "llevar IC a cardio" : "Glasgow 15/15"), "texto");
      await refresh();
      return answer();
    }
    case "g":
      await show(chatId, messageId, recordView(e, await recordLines(e, deps), tz(deps)), deps);
      return answer();
    case "h": {
      const list = await repo.episodesOfPatient(e.patient_id);
      const view = episodeListView(list, { mode: "ingresos", heading: `🗂 Ingresos de ${e.alias} · ${list.length}` }, tz(deps));
      await show(chatId, messageId, view, deps);
      return answer();
    }
    case "e": {
      const open = (await repo.episodeCounts(id)).openTasks;
      const text = [
        `🏁 ¿Egresar a ${episodeLabel(e)}?`,
        "",
        `Se cierra este ingreso y se libera ${e.bed ? `la cama ${e.bed}` : "su lugar"}. No se borra nada: la ficha y el registro quedan guardados.`,
        open ? `Tiene ${open} pendiente(s) abierto(s): no se cierran solos.` : "",
      ].filter(Boolean).join("\n");
      await show(chatId, messageId, confirmView(text, ["🏁 Sí, egresar", patientCb("E", id)], patientCb("v", id)), deps);
      return answer();
    }
    case "E": {
      const done = await repo.discharge(id, deps.now());
      await refresh(done ? `🏁 Egresado. ${e.bed ? `Cama ${e.bed} libre. ` : ""}Nada se borró.` : undefined);
      return answer(done ? "🏁 Egresado" : "Ya estaba egresado");
    }
    case "a": {
      if (e.status !== "egresado") {
        await refresh();
        return answer("Este ingreso está activo.");
      }
      const occ = e.bed ? await repo.occupant(chatId, e.bed) : null;
      const bedLine = !e.bed
        ? "Vuelve sin cama."
        : occ
          ? `⚠️ La cama ${e.bed} ahora la ocupa ${episodeLabel(occ)}: vuelve sin cama y le asignás otra.`
          : `Vuelve a la cama ${e.bed}.`;
      const text = [`↩ ¿Corregir el egreso de ${e.alias}?`, "", "Es para un egreso hecho por error: el mismo ingreso vuelve a estar activo, con todo su registro.", bedLine].join("\n");
      await show(chatId, messageId, confirmView(text, ["↩ Sí, corregir", patientCb("A", id)], patientCb("v", id)), deps);
      return answer();
    }
    case "A": {
      const r = await repo.reopen(id, deps.now());
      if (!r.ok) {
        const why = {
          not_latest: "Solo se corrige el último ingreso. Este paciente ya tiene uno posterior.",
          not_discharged: "Este ingreso ya está activo.",
          not_found: "No encontrado.",
        }[r.reason];
        await refresh();
        return answer(why);
      }
      const banner = r.bedLost
        ? `↩ Egreso corregido. La cama ${r.bedLost.bed} la ocupa ${episodeLabel(r.bedLost.occupant)}: asigná otra con 🛏 Cambiar cama.`
        : `↩ Egreso corregido${r.episode.bed ? `: vuelve a la cama ${r.episode.bed}` : ""}.`;
      await refresh(banner);
      return answer("↩ Corregido");
    }
    case "i": {
      const active = (await repo.episodesOfPatient(e.patient_id)).find((x) => x.status === "activo");
      if (active) {
        await showEpisode(chatId, messageId, active.id, deps);
        return answer(`${e.alias} ya tiene un ingreso activo.`);
      }
      await ask("readmit", askText(e, "la cama del NUEVO ingreso", "3", " «-» si todavía no tiene cama. El ingreso anterior queda cerrado con su registro."), "3");
      return answer();
    }
    case "I": {
      // Desde /nuevo: es la misma persona → nuevo ingreso del paciente de este episodio.
      return readmit(chatId, messageId, e, arg ? arg : null, answer, deps);
    }
  }
  return answer();
}

async function readmit(chatId: number, messageId: number | undefined | null, e: EpisodeView, bed: string | null, answer: Answer, deps: Deps) {
  const r = await deps.repo.admit(e.patient_id, bed, deps.now());
  if (!r.ok) {
    if (r.reason === "bed_taken" && r.occupant) {
      await show(chatId, messageId, bedTakenView(bed!, r.occupant), deps);
      return answer("Cama ocupada");
    }
    if (r.reason === "has_active" && r.occupant) {
      await showEpisode(chatId, messageId, r.occupant.id, deps);
      return answer(`${e.alias} ya tiene un ingreso activo.`);
    }
    return answer("No se pudo.");
  }
  await showEpisode(
    chatId,
    messageId,
    r.episode.id,
    deps,
    `🏥 Nuevo ingreso de ${e.alias}${bed ? ` en cama ${bed}` : ""}. El ingreso anterior quedó cerrado con su registro; lo nuevo va aparte.`,
  );
  return answer("🏥 Nuevo ingreso");
}

// ───────────── Respuestas a los pedidos ─────────────

export async function applyPatientInput(msg: Message & { text: string }, prompt: PatientPrompt, deps: Deps): Promise<void> {
  const { repo, tg } = deps;
  const chatId = msg.chat.id;
  const replyTo = msg.reply_to_message!.message_id;
  const e = await repo.getEpisode(prompt.episode_id);
  if (!e || e.chat_id !== chatId) return;
  const retry = (text: string) => tg.sendMessage(chatId, `${text}\nProbá de nuevo respondiendo al mismo mensaje.`);
  // F1: lo pedido desde la ficha rápida vuelve a la ficha rápida.
  const fromF1 = prompt.field.startsWith("fnote:");
  const done = async (episodeId: number, banner: string, clean = true) => {
    if (fromF1) await showFicha(chatId, prompt.view_id, episodeId, deps, { text: banner });
    else await showEpisode(chatId, prompt.view_id, episodeId, deps, banner);
    await repo.deletePatientPrompt(chatId, replyTo);
    await tg.deleteMessage(chatId, replyTo).catch(() => undefined);
    if (clean) await tg.deleteMessage(chatId, msg.message_id).catch(() => undefined);
  };

  if (prompt.field === "readmit") {
    const bed = checkBed(msg.text);
    if (!bed.ok) return void (await retry(bed.error));
    const r = await repo.admit(e.patient_id, bed.value, deps.now());
    if (!r.ok) {
      if (r.reason === "bed_taken" && r.occupant) return void (await retry(`🛏 La cama ${bed.value} está ocupada por ${episodeLabel(r.occupant)}.`));
      return void (await retry(`${e.alias} ya tiene un ingreso activo.`));
    }
    return done(r.episode.id, `🏥 Nuevo ingreso de ${e.alias}${bed.value ? ` en cama ${bed.value}` : ""}. El ingreso anterior quedó cerrado con su registro; lo nuevo va aparte.`);
  }

  if (e.status !== "activo") {
    // El ingreso del pedido ya no está activo: no se guarda ni se pasa a quien ocupe hoy la cama.
    await tg.sendMessage(
      chatId,
      prompt.field.startsWith("note:") || fromF1
        ? `⚠️ No guardé tu texto: el ingreso de ${e.alias}${e.bed ? ` (última cama ${e.bed})` : ""} ya no está activo. Tu mensaje queda en el chat; no lo asigno a quien ocupe hoy esa cama.`
        : "Ese ingreso está cerrado; no se cambió. Corregí el egreso o abrí un nuevo ingreso.",
    );
    return;
  }

  if (prompt.field === "bed") {
    const bed = checkBed(msg.text);
    if (!bed.ok) return void (await retry(bed.error));
    const r = await repo.moveBed(e.id, bed.value, deps.now());
    if (!r.ok) {
      if (r.reason === "same") return done(e.id, "Cama: sin cambios");
      if (r.reason === "bed_taken" && r.occupant) {
        return void (await retry(`🛏 La cama ${bed.value} está ocupada por ${episodeLabel(r.occupant)}. Movelo a otra cama o egresalo primero.`));
      }
      return void (await retry("No se pudo cambiar la cama."));
    }
    const from = e.bed ? `cama ${e.bed}` : "sin cama";
    const to = bed.value ? `cama ${bed.value}` : "sin cama";
    return done(e.id, `🛏 ${e.alias}: ${from} → ${to}. Todo su registro sigue vinculado.`);
  }

  if (prompt.field.startsWith("note:") || fromF1) {
    const k = NOTE_KINDS[prompt.field.slice(prompt.field.indexOf(":") + 1)];
    const text = msg.text.trim();
    if (!k || !text) return void (await retry("Respondé con el texto."));
    if (text.length > MAX_ENTRY) return void (await retry(`Demasiado largo (máx. ${MAX_ENTRY} caracteres).`));
    const at = new Date(msg.date * 1000);
    // El texto original queda como nota del ingreso; la pieza o el pendiente apuntan a ella.
    const noteId = await repo.insertLinkedNote({
      chatId,
      messageId: msg.message_id,
      text,
      sentAt: at,
      receivedAt: deps.now(),
      episodeId: e.id,
    });
    if (k.kind === "pendiente") {
      await repo.createEpisodeTask(chatId, e.id, e.alias, text, noteId, deps.now());
    } else {
      const section = k === NOTE_KINDS.a ? "anamnesis" : k === NOTE_KINDS.x ? "examen" : undefined;
      await repo.insertEntry({ chatId, episodeId: e.id, section, kind: k.kind, certainty: k.certainty ?? null, source: k.source, text, observedAt: at, noteId }, deps.now());
    }
    // Tu mensaje queda en el chat (es el texto original); solo se quita el pedido.
    await tg.react(chatId, msg.message_id, "👍").catch(() => undefined);
    return done(e.id, `✓ Anotado en ${e.alias}: ${k.label}`, false);
  }

  const field = prompt.field as TextField;
  if (!FIELDS[field]) return;
  const current = (e as unknown as Record<string, string | null>)[field] ?? null;
  const result = parseFieldInput(field, msg.text, current);
  if (!result.ok) return void (await retry(result.error));
  const changed = await repo.setRecordField(e.id, field, result.value, deps.now());
  const label = FIELDS[field].label;
  return done(e.id, changed ? `✓ ${label} ${result.value === null ? "borrado" : "actualizado"}` : `${label}: sin cambios`);
}

// ───────────── Vincular tareas anotadas solo con cama o letra ─────────────

/**
 * Agrupa por lo escrito («5» = «Cama 5») y por día de creación: así no se mezclan pacientes de días distintos.
 * Candidatos: si el historial de camas dice quién era «5» cuando se creó la tarea, ese; si no (p. ej. tareas
 * anteriores a v0.5), quienes hoy coinciden. En ambos casos el usuario confirma: nada se asigna solo.
 */
async function linkGroups(chatId: number, deps: Deps): Promise<LinkGroup[]> {
  const tasks = await deps.repo.unlinkedTasks(chatId);
  const active = await deps.repo.listEpisodes(chatId, "activo");
  const groups = new Map<string, LinkGroup>();
  for (const t of tasks) {
    const day = shortDate(t.created_at, tz(deps));
    const key = `${labelKey(t.patient!)}|${day}`;
    if (!groups.has(key)) {
      const k = labelKey(t.patient!);
      const then = await deps.repo.resolveLabel(chatId, t.patient!, new Date(t.created_at));
      const thenEp = then.length === 1 ? await deps.repo.getEpisode(then[0]!) : null;
      const candidates = thenEp
        ? [thenEp]
        : active.filter((e) => (e.bed && labelKey(e.bed) === k) || labelKey(e.alias) === k);
      groups.set(key, { label: t.patient!, day, tasks: [], candidates, basis: thenEp ? "entonces" : "hoy" });
    }
    groups.get(key)!.tasks.push({ id: t.id, action: t.action, status: t.status });
  }
  return [...groups.values()];
}

function groupOf(groups: LinkGroup[], taskId: number): LinkGroup | undefined {
  return groups.find((g) => g.tasks.some((t) => t.id === taskId));
}

export async function showLinkGroup(chatId: number, messageId: number | undefined, offset: number, deps: Deps, banner?: string) {
  const groups = await linkGroups(chatId, deps);
  const prefix = banner ? `${banner}\n\n` : "";
  if (!groups.length) {
    await show(chatId, messageId, { text: `${prefix}🔗 No hay tareas sin vincular.`, keyboard: [] }, deps);
    return;
  }
  if (offset >= groups.length) {
    const n = groups.reduce((a, g) => a + g.tasks.length, 0);
    await show(
      chatId,
      messageId,
      { text: `${prefix}🔗 Revisaste todos los grupos. Quedan ${n} tarea(s) sin vincular; siguen en /pendientes como siempre.`, keyboard: [[btn("↺ Empezar de nuevo", linkCb("v", 0, "0"))]] },
      deps,
    );
    return;
  }
  const view = linkGroupView(groups[offset]!, offset, groups.length);
  await show(chatId, messageId, { text: `${prefix}${view.text}`, keyboard: view.keyboard }, deps);
}

/** Botones k:<op>:<id>:<arg>. v = ver grupo, c = elegir paciente para el grupo, g = vincular grupo, t/T = una tarea. */
export async function handleLinkButton(
  chatId: number,
  op: string,
  id: number,
  arg: string | undefined,
  messageId: number | undefined,
  answer: Answer,
  deps: Deps,
  showTask: (task: Task, banner: string | undefined, ref: string) => Promise<void>,
): Promise<void> {
  const { repo } = deps;
  const offset = Math.max(0, Number(arg) || 0);
  if (op === "v") {
    await showLinkGroup(chatId, messageId, offset, deps);
    return answer();
  }
  if (op === "c") {
    const active = await repo.listEpisodes(chatId, "activo");
    const g = groupOf(await linkGroups(chatId, deps), id);
    if (!g) return answer("Ese grupo ya se vinculó.");
    await show(chatId, messageId, chooserView(`¿De quién son las tareas «${g.label}» del ${g.day}?`, active, "g", id, linkCb("v", 0, String(offset))), deps);
    return answer();
  }
  if (op === "g") {
    const g = groupOf(await linkGroups(chatId, deps), id);
    const e = await repo.getEpisode(Number(arg));
    if (!g || !e || e.chat_id !== chatId) return answer("Ese grupo ya se vinculó.");
    const n = await repo.linkTasks(g.tasks.map((t) => t.id), e.id, deps.now());
    await showLinkGroup(chatId, messageId, 0, deps, `✓ ${n} tarea(s) «${g.label}» vinculadas a ${episodeLabel(e)}.`);
    return answer("✓ Vinculadas");
  }
  const task = await repo.getTask(id);
  if (!task || task.chat_id !== chatId) return answer("No encontrado.");
  if (op === "t") {
    const active = await repo.listEpisodes(chatId, "activo");
    const current = task.patient_label ? `Ahora: ${task.patient_label}` : `Ahora: «${task.patient ?? "sin paciente"}» sin vincular`;
    const ref = /^[twdracVHSEUP]\d{1,9}$/.test(arg ?? "") ? arg! : "t1";
    await show(chatId, messageId, chooserView(`🛏 ¿De qué paciente es «${task.action}»?\n${current}`, active, "T", id, `t:b:${id}::${ref}`, `.${ref}`), deps);
    return answer();
  }
  if (op === "T") {
    const [rawEp, rawRef] = (arg ?? "").split(".");
    const epId = Number(rawEp);
    const ref = /^[twdracVHSEUP]\d{1,9}$/.test(rawRef ?? "") ? rawRef! : "t1";
    const e = epId ? await repo.getEpisode(epId) : null;
    if (epId && (!e || e.chat_id !== chatId)) return answer("No encontrado.");
    await repo.linkTasks([id], e ? e.id : null, deps.now());
    const fresh = (await repo.getTask(id))!;
    await showTask(fresh, e ? `✓ Vinculada a ${episodeLabel(e)}` : "✓ Sin paciente", ref);
    return answer("✓");
  }
  return answer();
}
