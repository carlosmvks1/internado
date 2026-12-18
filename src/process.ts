/**
 * /procesar: notas → IA → borrador → decisiones → tareas.
 *
 * Garantías:
 * - Las notas se reservan al empezar; las que lleguen después quedan en la bandeja.
 * - Si la IA falla, las notas vuelven a la bandeja y nada se marca como procesado.
 * - Un solo procesamiento activo por chat; reintentos y toques repetidos no duplican.
 * - Las notas pasan a "procesadas" solo cuando todas las propuestas fueron decididas.
 */
import type { Deps } from "./bot";
import type { DraftItem, NewDraftItem } from "./db";
import { NO_PRIORITY } from "./db";
import { interpretNotes, DEFAULT_MODEL } from "./ai/interpreter";
import { CLASS_LABEL, DraftParseError } from "./ai/validate";
import { certaintyProblem, pieceClause } from "./ai/fidelity";
import { formatTime } from "./messages";
import { syncReminders } from "./reminders";
import { resolveDue } from "./time";
import {
  PATIENT_ALERT,
  blockers,
  contradictionAlert,
  draftView,
  fieldValue,
  itemText,
  needsReview,
  openAlerts,
  openContradictions,
  parseContradiction,
  parseResolved,
  resolvedAlert,
  type ContradictionField,
  type DraftMode,
} from "./views";

/** Un procesamiento en cola o interpretando por más de esto se considera colgado. */
export const STALE_MS = 10 * 60 * 1000;

export async function startProcessing(chatId: number, deps: Deps): Promise<void> {
  const { repo, tg } = deps;
  const now = deps.now();
  let active = await repo.getActiveBatch(chatId);

  if (active && active.status !== "draft" && now.getTime() - Date.parse(active.updated_at) > STALE_MS) {
    if (await repo.transitionBatch(active.id, ["queued", "interpreting"], "failed", now, "tiempo agotado")) {
      await repo.releaseNotes(active.id);
    }
    active = null;
  }
  if (active?.status === "draft") {
    const pending = (await repo.listItems(active.id)).filter((i) => i.decision === "pending").length;
    await tg.sendMessage(
      chatId,
      `Tenés un borrador abierto con ${pending} propuesta(s) por decidir. Te lo reenvío; cuando lo cierres podés procesar las notas nuevas.`,
    );
    await sendDraft(active.id, deps);
    return;
  }
  if (active) {
    await tg.sendMessage(chatId, "⏳ Ya estoy procesando tus notas. Te aviso al terminar.");
    return;
  }
  if (!(await repo.countInbox(chatId))) {
    await tg.sendMessage(chatId, "📥 No hay notas nuevas para procesar.");
    return;
  }
  const batchId = await repo.createBatch(chatId, now);
  if (batchId === null) {
    await tg.sendMessage(chatId, "⏳ Ya estoy procesando tus notas. Te aviso al terminar.");
    return;
  }
  const notes = await repo.claimInbox(chatId, batchId);
  if (!notes.length) {
    await repo.transitionBatch(batchId, ["queued"], "failed", now, "sin notas");
    await tg.sendMessage(chatId, "📥 No hay notas nuevas para procesar.");
    return;
  }
  try {
    await deps.enqueue(batchId);
  } catch (err) {
    await repo.transitionBatch(batchId, ["queued"], "failed", deps.now(), String(err));
    await repo.releaseNotes(batchId);
    throw err;
  }
  await tg.sendMessage(
    chatId,
    `⏳ Procesando ${notes.length} nota(s). Lo que anotes mientras tanto queda para el próximo /procesar.`,
  );
}

/** Consumidor de la cola: interpreta las notas reservadas y envía el borrador. */
export async function runBatch(batchId: number, deps: Deps): Promise<void> {
  const { repo, tg } = deps;
  // Transición condicional: una entrega duplicada de la cola no vuelve a procesar.
  if (!(await repo.transitionBatch(batchId, ["queued"], "interpreting", deps.now()))) {
    // Reintento tras un fallo al enviar el borrador: completar el envío pendiente.
    const current = await repo.getBatch(batchId);
    if (current?.status === "draft") {
      await sendDraft(batchId, deps, { resume: true });
      await maybeFinish(batchId, deps);
    }
    return;
  }
  const batch = (await repo.getBatch(batchId))!;
  const notes = await repo.notesOfBatch(batchId);
  const model = deps.model ?? DEFAULT_MODEL;

  try {
    const promptNotes = notes.map((n, i) => ({ n: i + 1, time: formatTime(n.sent_at, deps.config.timeZone), text: n.text }));
    // Pacientes registrados: así «TEP» no se toma por siglas y «JKL:» (sin ficha) sí se reconoce como paciente.
    const active = await repo.listEpisodes(batch.chat_id, "activo", 500);
    const known = {
      siglas: active.map((e) => e.alias),
      beds: active.flatMap((e) => (e.bed ? [e.bed] : [])),
      pairs: active.map((e) => ({ sigla: e.alias, bed: e.bed })),
    };
    const result = await interpretNotes(deps.ai, promptNotes, model, known);
    const noteId = (n: number) => notes[n - 1]?.id;

    const tz = deps.config.timeZone;
    const items: NewDraftItem[] = result.draft.pieces.map((t) => {
      // Fecha del plazo: solo si se escribió una hora (validada contra la nota). La referencia es
      // la nota más temprana que la origina. Si la hora ya había pasado al anotar, se pasa a
      // mañana y queda ⚠️ para que el usuario lo confirme.
      // Un conflicto de paciente bloquea como «¿De qué paciente es?»: el vínculo queda manual.
      // Una contradicción explícita con la nota (⛔) no es una duda: no se resuelve con «Ya está claro»,
      // sino eligiendo el valor de ese campo. La duda queda para lo ambiguo o sin respaldo.
      const mine = result.issues.filter((i) => i.task === t.n && !i.silent);
      const alerts = [
        ...new Set(
          mine.map((i) => (i.code === "identity" ? `${PATIENT_ALERT} ${i.text}` : i.contradiction ? contradictionAlert(i.contradiction) : i.text)),
        ),
      ];
      const contradicted = new Set(mine.filter((i) => i.contradiction).map((i) => i.text));
      const doubt =
        t.doubt && !contradicted.has(t.doubt) ? t.doubt : (mine.find((i) => i.code === "block" && !i.contradiction)?.text ?? null);
      let due_at: string | null = null;
      if (t.due_time) {
        const sources = t.source_notes.map((n) => notes[n - 1]?.sent_at).filter((x): x is string => !!x).sort();
        const reference = new Date(sources[0] ?? deps.now().toISOString());
        const tomorrow = /(?<![\p{L}])mañana(?![\p{L}])/iu.test(t.due_text ?? "");
        const { dueAt, rolled } = resolveDue(t.due_time, reference, tz, { tomorrow });
        due_at = dueAt.toISOString();
        if (rolled) {
          alerts.push(
            `Plazo interpretado para mañana ${t.due_time}: la hora ya había pasado cuando se anotó (${formatTime(reference, tz)}). Confirmá o corregí.`,
          );
        }
      }
      return {
        n: t.n,
        kind: t.kind,
        certainty: t.certainty,
        quote: t.quote,
        subject: t.subject,
        source: t.source,
        related: t.related_to,
        patient: t.patient,
        // Las piezas del registro no tienen categoría de tarea: la columna guarda su tipo.
        category: t.category ?? t.kind,
        action: t.text,
        status: t.status,
        // Sin prioridades (docs/v0.5-expediente.md §8): la columna sigue en la base con un valor fijo.
        priority: NO_PRIORITY,
        due_time: t.due_time,
        due_kind: t.due_kind,
        due_text: t.due_text,
        depends_on_n: t.depends_on,
        doubt,
        due_at,
        alerts,
        noteIds: t.source_notes.map(noteId).filter((id): id is number => id !== undefined),
        episode_id: null as number | null,
      };
    });

    // ¿A qué ingreso se refiere «5» o «ABC»? Se resuelve con quién ocupaba esa cama (o tenía
    // esas siglas) a la hora de la nota. Solo se vincula si hay exactamente un candidato.
    // Si no, se pide al usuario que lo resuelva: las piezas del registro no se guardan sin ingreso;
    // un encargo puede guardarse sin vincular (y luego /vincular), pero también pasa a revisión.
    const hasEpisodes = (await repo.countEpisodes(batch.chat_id, "activo")) + (await repo.countEpisodes(batch.chat_id, "egresado")) > 0;
    for (const it of items) {
      let candidates = 0;
      if (it.alerts.some((a) => a.startsWith(PATIENT_ALERT))) continue; // conflicto de paciente: vínculo manual
      if (it.patient) {
        const times = it.noteIds
          .map((id) => notes.find((n) => n.id === id)?.sent_at)
          .filter((x): x is string => !!x)
          .sort();
        const at = new Date(times[0] ?? deps.now().toISOString());
        const ids = await repo.resolveLabel(batch.chat_id, it.patient, at);
        candidates = ids.length;
        if (ids.length === 1) {
          // Una cama puede cambiar de ocupante entre dos notas.
          const otherTimes = [...new Set(times)].slice(1);
          let stable = true;
          for (const time of otherTimes) {
            const later = await repo.resolveLabel(batch.chat_id, it.patient, new Date(time));
            if (later.length !== 1 || later[0] !== ids[0]) { stable = false; break; }
          }
          if (stable) it.episode_id = ids[0]!;
          else {
            it.alerts.push(`${PATIENT_ALERT} «${it.patient}» corresponde a ingresos distintos en las notas de este lote (cambió de cama u ocupante). Elegilo (🛏 Paciente).`);
            continue;
          }
        }
      }
      if (it.episode_id !== null) continue;
      it.alerts.push(unresolvedAlert(it, candidates, hasEpisodes));
    }

    const uncovered = result.uncoveredNotes.map((n) => notes[n - 1]!).filter(Boolean);
    const general = result.issues
      .filter((i) => i.task === undefined && i.code !== "uncovered")
      .map((i) => i.text);
    for (const n of uncovered) general.push(`No se interpretó «${n.text}»: volvió a /bandeja.`);

    if ((await repo.getBatch(batchId))?.status !== "interpreting") return;
    await repo.insertItems(batchId, items);
    await repo.releaseNotes(batchId, uncovered.map((n) => n.id));
    await repo.saveDraftMeta(batchId, {
      model,
      alerts: [...new Set(general)],
      no_action: result.draft.no_action
        .filter((x) => notes[x.note - 1])
        .map((x) => ({ noteId: notes[x.note - 1]!.id, text: notes[x.note - 1]!.text, reason: x.reason })),
    });
    if (!(await repo.transitionBatch(batchId, ["interpreting"], "draft", deps.now()))) return; // El cron ya lo canceló.
  } catch (err) {
    await failBatch(batch.id, batch.chat_id, err, deps);
    return;
  }

  await sendDraft(batchId, deps);
  await maybeFinish(batchId, deps);
}

/** Aviso para una propuesta sin ingreso identificado. Toda propuesta sin ingreso lo lleva. */
export function unresolvedAlert(it: Pick<NewDraftItem, "kind" | "patient">, candidates: number, hasEpisodes: boolean): string {
  const who = it.patient ? `«${it.patient}»` : null;
  const why = !who
    ? "la nota no dice de qué paciente es"
    : candidates > 1
      ? `${who} coincide con ${candidates} ingresos`
      : hasEpisodes
        ? `${who} no coincide con ningún ingreso a la hora de la nota`
        : `${who} todavía no tiene ficha: creala con /nuevo (siglas y cama)`;
  if (it.kind !== "encargo") return `${PATIENT_ALERT} ${why[0]!.toUpperCase()}${why.slice(1)}. Elegilo (🛏 Paciente) antes de guardarla: no la asigno por mi cuenta.`;
  // También sin fichas creadas: no hay ingreso identificado, así que se pide crear o elegir el paciente.
  // Una tarea general sin paciente solo existe si el usuario la marca «📋 Tarea general».
  return `${PATIENT_ALERT} ${why[0]!.toUpperCase()}${why.slice(1)}. Elegilo (🛏 Paciente) o, si no es de un paciente, «📋 Tarea general».`;
}

export { PATIENT_ALERT };

/**
 * Vuelve a calcular el aviso de paciente de una propuesta después de editarla
 * (otro paciente escrito, elegido de la lista o cambio de tipo).
 * chosen: el usuario eligió explícitamente (un ingreso o «sin paciente»).
 * Si ya no quedan avisos ni dudas, la propuesta deja de estar en ⚠️.
 */
export async function refreshPatientAlert(itemId: number, deps: Deps, chosen = false): Promise<void> {
  const { repo } = deps;
  const item = await repo.getItem(itemId);
  if (!item || item.decision !== "pending") return;
  const alerts = item.alerts.filter((a) => !a.startsWith(PATIENT_ALERT));
  if (item.episode_id === null && !(chosen && item.kind === "encargo")) {
    const at = (await repo.itemNoteTime(item.id)) ?? deps.now();
    const candidates = item.patient ? (await repo.resolveLabel(item.chat_id, item.patient, at)).length : 0;
    const has = (await repo.countEpisodes(item.chat_id, "activo")) + (await repo.countEpisodes(item.chat_id, "egresado")) > 0;
    alerts.push(unresolvedAlert(item, candidates, has));
  }
  await repo.setItemAlerts(item.id, alerts);
  await releaseIfResolved(item.id, deps);
}

export type ItemFields = Parameters<Deps["repo"]["updateItem"]>[1];

/** Decisión del usuario sobre un campo: la traza se escribe junto con el valor elegido. */
export interface Decision {
  field: ContradictionField;
  how: string;
  /** Lo elegido, si no es el valor nuevo del campo (p. ej. «sin certeza» al dejar de ser impresión). */
  chosen?: string;
}

/**
 * Cambia campos de una propuesta y, en la MISMA escritura, deja la traza de cada decisión:
 * - resuelve las contradicciones abiertas de ese campo (propuesta de la IA → elegido);
 * - si ya estaba resuelta y el valor vuelve a cambiar, agrega otra traza, para que la última
 *   decisión registrada sea siempre el valor que se guarda.
 * Si la escritura falla, no cambia ni el campo ni la traza. Devuelve si se escribió y si había
 * alguna contradicción abierta.
 */
export async function updateItemTraced(
  item: DraftItem,
  fields: ItemFields,
  decisions: Decision[],
  deps: Deps,
): Promise<{ ok: boolean; resolved: boolean }> {
  if (item.decision !== "pending") return { ok: false, resolved: false };
  const next = { ...item, ...fields } as DraftItem;
  let alerts = item.alerts;
  let resolved = false;
  for (const d of decisions) {
    const chosen = d.chosen ?? fieldValue(next, d.field);
    let found = false;
    alerts = alerts.map((a) => {
      const c = parseContradiction(a);
      if (!c || c.field !== d.field) return a;
      found = true;
      return resolvedAlert({ ...c, proposed: fieldValue(item, d.field), chosen, how: d.how });
    });
    if (found) {
      resolved = true;
      continue;
    }
    const last = alerts.map(parseResolved).filter((r) => r?.field === d.field).at(-1);
    if (last && last.chosen !== chosen) alerts = [...alerts, resolvedAlert({ ...last, chosen, how: `${d.how}, cambio posterior` })];
  }
  const ok = await deps.repo.updateItem(item.id, alerts === item.alerts ? fields : { ...fields, alerts });
  return { ok, resolved };
}

/**
 * Al volver a ser impresión, la certeza se compara otra vez con la frase de la nota, como al
 * procesar: si la contradice queda ⛔ certeza abierta; si no la respalda, queda la duda.
 */
export async function revalidateCertainty(itemId: number, deps: Deps): Promise<void> {
  const item = await deps.repo.getItem(itemId);
  if (!item || item.decision !== "pending" || item.kind !== "impresion") return;
  const note = await deps.repo.itemNoteText(item.id);
  const clause = pieceClause(note, { quote: item.quote, text: item.action })?.text ?? null;
  const pr = certaintyProblem(clause, item.certainty ?? "sospecha", item.action);
  if (!pr) return;
  const text = `${CLASS_LABEL[pr.cls]}: ${pr.text}`;
  if (pr.cls === "incorrecta") {
    if (openContradictions(item).some((c) => c.field === "certeza")) return;
    const alerts = [...item.alerts, contradictionAlert({ field: "certeza", said: pr.said ?? clause, reason: pr.text })];
    await deps.repo.updateItem(item.id, { alerts });
  } else if (!item.doubt) await deps.repo.updateItem(item.id, { doubt: text });
  await deps.repo.setItemMark(item.id, "review");
}

/** Trazas ✔ de una propuesta, listas para el historial (task_events o record_events). */
function resolutionEvents(item: DraftItem): { old_value: string; new_value: string }[] {
  // «decision»: orden de la traza en la propuesta. Distingue decisiones sucesivas del mismo campo y
  // mantiene idempotente el reintento (la misma traza no se copia dos veces).
  const traces = item.alerts.map(parseResolved).filter((r): r is NonNullable<typeof r> => r !== null);
  return traces.flatMap((r, decision) => {
    return [
      {
        old_value: JSON.stringify({ id_propuesta: item.id, lote: item.batch_id, n: item.n, decision, campo: r.field, propuesta: r.proposed, nota: r.said, motivo: r.reason }),
        new_value: JSON.stringify({ elegido: r.chosen, como: r.how }),
      },
    ];
  });
}

/** Si ya no queda nada por resolver, la propuesta deja ⚠️ y queda marcada para guardar. */
export async function releaseIfResolved(itemId: number, deps: Deps): Promise<void> {
  const item = await deps.repo.getItem(itemId);
  if (item && item.decision === "pending" && item.mark === "review" && !openAlerts(item).length && !item.doubt) {
    await deps.repo.setItemMark(item.id, "in");
  }
}

async function failBatch(batchId: number, chatId: number, err: unknown, deps: Deps): Promise<void> {
  const { repo, tg } = deps;
  console.error("batch failed", batchId, err);
  await repo.transitionBatch(batchId, ["queued", "interpreting"], "failed", deps.now(), String(err).slice(0, 500));
  await repo.releaseNotes(batchId);
  const reason =
    err instanceof DraftParseError
      ? "la IA devolvió una respuesta que no pasó la validación"
      : "la IA no respondió (puede ser el límite diario gratuito)";
  await tg.sendMessage(
    chatId,
    `❌ No pude procesar: ${reason}.\nTus notas siguen en /bandeja y no se marcó nada como procesado. Probá de nuevo con /procesar.`,
  );
}

/**
 * Envía el borrador como un solo mensaje con botones y guarda su id.
 * resume: si ya se envió (reintento de la cola), no lo repite.
 * Sin resume (p. ej. /procesar con un borrador abierto) lo manda de nuevo al final del chat.
 */
export async function sendDraft(batchId: number, deps: Deps, opts: { resume?: boolean } = {}): Promise<void> {
  const { repo, tg } = deps;
  const batch = (await repo.getBatch(batchId))!;
  if (opts.resume && batch.header_message_id) return;
  if (batch.header_message_id) {
    // Una sola copia con botones: la anterior queda como aviso.
    await tg
      .editMessage(batch.chat_id, batch.header_message_id, "⬇️ Este borrador sigue más abajo.")
      .catch(() => undefined);
  }
  const view = draftView(batch, await repo.listItems(batchId), "main", { now: deps.now(), timeZone: deps.config.timeZone });
  const id = await tg.sendMessage(batch.chat_id, view.text, { keyboard: view.keyboard });
  await repo.setBatchHeader(batchId, id);
}

/** Vuelve a dibujar el mensaje del borrador (lista o modo edición). */
export async function refreshHeader(batchId: number, deps: Deps, mode: DraftMode = "main"): Promise<void> {
  const { repo } = deps;
  const batch = await repo.getBatch(batchId);
  if (!batch?.header_message_id) return;
  const items = await repo.listItems(batchId);
  const inbox = batch.status === "finished" ? await repo.countInbox(batch.chat_id) : 0;
  let returned = 0;
  if (batch.status === "finished" && batch.no_action.length) {
    const attached = new Set((await repo.notesOfBatch(batchId)).map((note) => note.id));
    const noActionIds = new Set(batch.no_action.map((note) => note.noteId));
    for (const id of noActionIds) if (!attached.has(id)) returned++;
  }
  const view = draftView(batch, items, mode, { inbox, returned, now: deps.now(), timeZone: deps.config.timeZone });
  await deps.tg
    .editMessage(batch.chat_id, batch.header_message_id, view.text, view.keyboard)
    .catch((e) => console.warn("draft edit failed", e));
}

/**
 * "Guardar": confirma las marcadas ✓ y quita las ✗. Las ⚠️ quedan en el borrador.
 * Devuelve cuántas se guardaron y quitaron.
 */
export async function saveDraft(batchId: number, deps: Deps): Promise<{ saved: number; removed: number; review: number }> {
  const all = await deps.repo.listItems(batchId);
  // Reparación (v0.5.6): mientras el borrador sigue abierto, una propuesta confirmada cuyo guardado se
  // cortó (p. ej. después de crear la pieza y antes de copiar su traza) se completa otra vez al tocar
  // Guardar. confirmItem es idempotente: no duplica la pieza, la tarea ni la traza.
  if ((await deps.repo.getBatch(batchId))?.status === "draft")
    for (const item of all) if (item.decision === "confirmed") await confirmItem(item, deps);
  const items = all.filter((i) => i.decision === "pending");
  let saved = 0;
  let removed = 0;
  let review = items.filter((i) => i.mark === "review").length;
  for (const item of items) {
    if (item.mark === "in") {
      const r = await confirmItem(item, deps);
      if (r === "confirmed") saved++;
      if (r === "blocked") {
        // Sin ingreso o con duda: no se guarda a ciegas; vuelve a ⚠️.
        await deps.repo.setItemMark(item.id, "review");
        review++;
      }
    }
    if (item.mark === "out" && (await deps.repo.decideItem(item.id, "discarded", deps.now()))) removed++;
  }
  await maybeFinish(batchId, deps);
  return { saved, removed, review };
}

/**
 * Confirma una propuesta. Idempotente y autorreparable: si un intento anterior
 * marcó la decisión pero no llegó a crear la tarea o la pieza, este la crea.
 * Encargo → tarea. Otra pieza → registro del ingreso; sin ingreso no se guarda ("needs_patient").
 */
export async function confirmItem(item: DraftItem, deps: Deps): Promise<"confirmed" | "already" | "discarded" | "blocked"> {
  if (item.decision === "discarded") return "discarded";
  // Sin ingreso identificado o con duda sin aclarar no se guarda, aunque se haya marcado.
  if (item.decision === "pending" && blockers(item).length) return "blocked";
  const changed = await deps.repo.decideItem(item.id, "confirmed", deps.now());
  const fresh = (await deps.repo.getItem(item.id))!;
  if (fresh.decision !== "confirmed") return "discarded";
  if (fresh.kind === "encargo") {
    const taskId = await deps.repo.createTaskFromItem(fresh, deps.now());
    await deps.repo.addResolutionEvents({ taskId }, resolutionEvents(fresh), deps.now());
    await syncReminders(taskId, deps); // idempotente: también repara un intento anterior a medias
  } else {
    const entryId = await deps.repo.createEntryFromItem(fresh, deps.now());
    if (entryId !== null && fresh.episode_id !== null) await deps.repo.addResolutionEvents({ episodeId: fresh.episode_id }, resolutionEvents(fresh), deps.now());
  }
  return changed ? "confirmed" : "already";
}

export async function confirmAll(batchId: number, deps: Deps): Promise<number> {
  const items = (await deps.repo.listItems(batchId)).filter((i) => i.decision === "pending" && !needsReview(i));
  let count = 0;
  for (const item of items) {
    if ((await confirmItem(item, deps)) === "confirmed") {
      count++;
      if (item.message_id) {
        const fresh = (await deps.repo.getItem(item.id))!;
        await deps.tg.editMessage(item.chat_id, item.message_id, itemText(fresh)).catch(() => undefined);
      }
    }
  }
  return count;
}

/** Cierra el borrador cuando no quedan propuestas por decidir: el mensaje pasa a ser el resumen. */
export async function maybeFinish(batchId: number, deps: Deps): Promise<void> {
  const { repo } = deps;
  if (await repo.countUndecided(batchId)) return refreshHeader(batchId, deps);
  if (!(await repo.transitionBatch(batchId, ["draft"], "finished", deps.now()))) return;
  await repo.markBatchNotesProcessed(batchId);
  await refreshHeader(batchId, deps);
}

/** Los pedidos de edición sin responder se borran después de esto. */
export const INPUT_PROMPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Mantenimiento periódico (cron): libera procesamientos colgados (p. ej. si el Worker
 * se cortó mientras la IA trabajaba) y avisa al usuario; limpia pedidos de edición viejos.
 */
export async function sweep(deps: Deps): Promise<{ expired: number; prompts: number }> {
  const { repo, tg } = deps;
  const now = deps.now();
  let expired = 0;
  for (const batch of await repo.listStaleBatches(new Date(now.getTime() - STALE_MS))) {
    if (!(await repo.transitionBatch(batch.id, ["queued", "interpreting"], "failed", now, "tiempo agotado"))) continue;
    await repo.releaseNotes(batch.id);
    expired++;
    await tg
      .sendMessage(
        batch.chat_id,
        "❌ El procesamiento tardó demasiado y se canceló. Tus notas siguen en /bandeja; probá de nuevo con /procesar.",
      )
      .catch((e) => console.warn("sweep notify failed", e));
  }
  await repo.releaseFailedBatchNotes();
  const prompts = await repo.deleteInputPromptsBefore(new Date(now.getTime() - INPUT_PROMPT_TTL_MS));
  return { expired, prompts };
}
