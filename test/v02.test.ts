import { beforeEach, describe, expect, it } from "vitest";
import ideal from "../evals/dev/pase-01.ideal.json";
import { pase01 } from "../evals/dev/pase-01";
import { Repo, type Task } from "../src/db";
import { runBatch } from "../src/process";
import { ME, STRANGER, setup } from "./harness";

let h: ReturnType<typeof setup>;
const clone = () => structuredClone(ideal) as typeof ideal;

/** Escribe las 20 notas del pase de referencia y procesa con la respuesta ideal de la IA. */
async function writePase() {
  for (const n of pase01.notes) await h.say(n.text);
}
async function processWith(response: unknown = ideal) {
  h.ai.respond = () => response;
  await h.say("/procesar");
  await h.drainQueue();
}
const notesRows = () => h.db.raw.prepare("SELECT id, text, status, batch_id FROM notes ORDER BY id").all() as {
  id: number; text: string; status: string; batch_id: number | null;
}[];
const tasks = () => h.db.raw.prepare("SELECT * FROM tasks ORDER BY id").all() as unknown as Task[];
const count = (table: string) => (h.db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const itemMsg = (re: RegExp | string) => {
  for (const m of [...h.tg.messages.values()].reverse()) {
    if (m.keyboard?.some((r) => r.some((b) => b.callback_data.startsWith("i:"))) && (typeof re === "string" ? m.text.includes(re) : re.test(m.text))) return m;
  }
  throw new Error(`Mensaje de propuesta no encontrado: ${re}`);
};

beforeEach(() => {
  h = setup();
});

describe("/procesar → borrador", () => {
  it("envía encabezado y una propuesta por tarea, con notas originales y prioridad por reglas", async () => {
    await writePase();
    await processWith();
    expect(h.ai.calls).toBe(1);
    const header = h.tg.sent.find((m) => m.text.startsWith("📋 Borrador"))!;
    expect(header.text).toContain("22 tarea(s)");
    expect(header.text).toContain("Sin tareas: «L nada pendiente»");
    const b = itemMsg("IC nefro");
    expect(b.text).toContain("P2");
    expect(b.text).toContain("antes de las 10:00");
    expect(b.text).toContain("«B IC nefro antes 11» · «B corrección IC nefro antes 10 no 11»");
    expect(itemMsg("Exposición de dengue").text).toContain("P4");
    expect(itemMsg("Reclamar Rx tórax").text).toContain("P3");
  });

  it("muestra la duda y marca ⚠️ las propuestas ambiguas", async () => {
    await writePase();
    await processWith();
    const c = itemMsg("EGO pendiente");
    expect(c.text).toMatch(/^⚠️ C · EGO pendiente/);
    expect(c.text).toContain("❓ ¿Solicitar, tomar muestra o reclamar el EGO?");
  });

  it("sin notas no crea procesamiento", async () => {
    await h.say("/procesar");
    expect(h.tg.lastText).toContain("No hay notas nuevas");
    expect(h.queue).toEqual([]);
  });
});

describe("1 · Confirmar, Editar y Descartar por tarea", () => {
  beforeEach(async () => {
    await writePase();
    await processWith();
  });

  it("confirmar crea la tarea y actualiza el mensaje", async () => {
    await h.tap("Confirmar", "Reclamar Rx tórax");
    expect(tasks().map((t) => t.action)).toEqual(["Reclamar Rx tórax"]);
    expect(h.tg.lastAnswer).toBe("✓ Confirmada");
    expect([...h.tg.messages.values()].some((m) => m.text.startsWith("✅ Confirmada\nE · Reclamar Rx tórax") && !m.keyboard?.length)).toBe(true);
  });

  it("descartar no crea tarea", async () => {
    await h.tap("Descartar", "Reclamar Rx tórax");
    expect(tasks()).toEqual([]);
    expect(h.tg.lastAnswer).toBe("🗑 Descartada");
  });

  it("editar la acción respondiendo al mensaje y luego confirmar", async () => {
    await h.tap("Editar", "EGO pendiente");
    await h.tap("Acción", "Editando");
    const prompt = h.tg.sent.at(-1)!;
    expect(prompt.forceReply).toBe(true);
    await h.say("Tomar muestra de EGO", { replyTo: prompt.id });
    expect(h.tg.lastText).toContain("✓ Actualizada:\n⚠️ C · Tomar muestra de EGO");
    await h.tap("Confirmar", "Tomar muestra de EGO");
    expect(tasks()[0]!.action).toBe("Tomar muestra de EGO");
    // La respuesta no se guardó como nota.
    expect(notesRows().some((n) => n.text === "Tomar muestra de EGO")).toBe(false);
  });

  it("editar paciente y plazo", async () => {
    await h.tap("Editar", "Reclamar Rx tórax");
    await h.tap("Paciente", "Editando");
    await h.say("E2", { replyTo: h.tg.sent.at(-1)!.id });
    await h.tap("Editar", "Reclamar Rx tórax");
    await h.tap("Plazo", "Editando");
    await h.say("antes 9:30", { replyTo: h.tg.sent.at(-1)!.id });
    expect(h.tg.lastText).toContain("E2 · Reclamar Rx tórax");
    expect(h.tg.lastText).toContain("antes de las 09:30");
  });

  it("un plazo inválido no cambia nada y permite reintentar", async () => {
    await h.tap("Editar", "Reclamar Rx tórax");
    await h.tap("Plazo", "Editando");
    const prompt = h.tg.sent.at(-1)!.id;
    await h.say("25:99", { replyTo: prompt });
    expect(h.tg.lastText).toContain("No entendí el plazo");
    await h.say("3 pm", { replyTo: prompt });
    expect(h.tg.lastText).toContain("a las 15:00");
  });

  it("responder a un mensaje cualquiera sigue guardando una nota", async () => {
    const header = h.tg.sent.find((m) => m.text.startsWith("📋"))!;
    await h.say("Z nueva nota", { replyTo: header.id });
    expect(notesRows().at(-1)!.text).toBe("Z nueva nota");
    expect(h.tg.reactions.at(-1)!.emoji).toBe("👍");
  });

  it("no edita una propuesta ya decidida", async () => {
    await h.tap("Editar", "Reclamar Rx tórax");
    await h.tap("Acción", "Editando");
    const prompt = h.tg.sent.at(-1)!.id;
    const item = h.db.raw.prepare("SELECT id FROM draft_items WHERE action = 'Reclamar Rx tórax'").get() as { id: number };
    await h.press(`i:c:${item.id}`);
    await h.say("otra cosa", { replyTo: prompt });
    expect(h.tg.lastText).toContain("ya fue confirmada o descartada");
    expect(tasks()[0]!.action).toBe("Reclamar Rx tórax");
  });
});

describe("2 · Confirmar todo solo incluye tareas sin alertas", () => {
  it("deja las ambiguas y las que tienen alertas para revisión individual", async () => {
    await writePase();
    const response = clone();
    response.tasks.find((t) => t.n === 11)!.due_time = "14:00"; // hora que no está en las notas → alerta
    await processWith(response);
    const header = h.tg.sent.find((m) => m.text.startsWith("📋 Borrador"))!;
    // 22 propuestas: 7 con duda + 1 con alerta = 8 a revisar.
    expect(header.text).toContain("8 requieren revisión individual");
    await h.tap(/Confirmar todo sin alertas \(14\)/);
    expect(tasks()).toHaveLength(14);
    expect(h.tg.lastAnswer).toBe("✓ 14 confirmada(s)");
    const pending = h.db.raw.prepare("SELECT action FROM draft_items WHERE decision = 'pending' ORDER BY n").all() as { action: string }[];
    expect(pending.map((p) => p.action)).toContain("Reclamar Rx tórax");
    expect(pending.map((p) => p.action)).toContain("EGO pendiente");
    expect(pending).toHaveLength(8);
    // El borrador sigue abierto: las notas no se marcan procesadas todavía.
    expect(notesRows().every((n) => n.status === "inbox")).toBe(true);
  });
});

describe("3 · Notas originales conservadas y vinculadas", () => {
  it("cada tarea queda vinculada a sus notas; al cerrar, las notas quedan procesadas con su texto intacto", async () => {
    await writePase();
    await processWith();
    await h.tap(/Confirmar todo/);
    for (let i = 0; i < 7; i++) await h.tap("Confirmar", /^⚠️/);
    expect(h.tg.sent.at(-1)!.text).toContain("✅ Borrador cerrado: 22 tarea(s) confirmada(s), 0 descartada(s)");
    const links = h.db.raw
      .prepare(
        `SELECT n.text FROM tasks t JOIN task_notes l ON l.task_id = t.id JOIN notes n ON n.id = l.note_id
         WHERE t.action = 'IC nefro' ORDER BY n.id`,
      )
      .all() as { text: string }[];
    expect(links.map((l) => l.text)).toEqual(["B IC nefro antes 11", "B corrección IC nefro antes 10 no 11"]);
    const rows = notesRows();
    expect(rows.every((n) => n.status === "processed")).toBe(true);
    expect(rows.map((n) => n.text)).toEqual(pase01.notes.map((n) => n.text));
  });
});

describe("4 · Notas nuevas durante el procesamiento quedan para el siguiente", () => {
  it("una nota escrita mientras la IA interpreta no entra en el borrador", async () => {
    await h.say("A reclamar BH");
    h.ai.respond = async () => {
      await h.say("B nota durante la IA");
      return { tasks: [{ n: 1, patient: "A", category: "laboratorio", action: "Reclamar BH", status: "pendiente", due_time: null, due_kind: null, due_text: null, depends_on: null, source_notes: [1], doubt: null }], no_action: [] };
    };
    await h.say("/procesar");
    await h.say("C nota en cola"); // antes de que corra la cola
    await h.drainQueue();
    await h.tap(/Confirmar todo/);
    expect(h.tg.sent.at(-1)!.text).toContain("Tenés 2 nota(s) nueva(s) en /bandeja");
    await h.say("/bandeja");
    expect(h.tg.lastText).toContain("C nota en cola");
    expect(h.tg.lastText).toContain("B nota durante la IA");
    expect(h.tg.lastText).not.toContain("A reclamar BH");
  });

  it("/bandeja informa las notas reservadas por el procesamiento en curso", async () => {
    await h.say("A reclamar BH");
    await h.say("/procesar");
    await h.say("/bandeja");
    expect(h.tg.lastText).toContain("📥 Bandeja vacía.");
    expect(h.tg.lastText).toContain("1 nota(s) más están en el procesamiento actual");
  });
});

describe("5 · Sin duplicados", () => {
  beforeEach(async () => {
    await writePase();
  });

  it("/procesar repetido mientras está en cola no crea otro procesamiento", async () => {
    h.ai.respond = () => ideal;
    await h.say("/procesar");
    await h.say("/procesar");
    expect(h.tg.lastText).toContain("Ya estoy procesando");
    expect(h.queue).toHaveLength(1);
    await h.drainQueue();
    expect(h.ai.calls).toBe(1);
    expect(count("batches")).toBe(1);
  });

  it("una entrega duplicada de la cola no vuelve a llamar a la IA ni duplica propuestas", async () => {
    h.ai.respond = () => ideal;
    await h.say("/procesar");
    const id = h.queue[0]!;
    await h.drainQueue();
    await runBatch(id, h.deps);
    expect(h.ai.calls).toBe(1);
    expect(count("draft_items")).toBe(22);
  });

  it("/procesar con borrador abierto reenvía solo lo pendiente, sin llamar a la IA", async () => {
    await processWith();
    await h.tap("Confirmar", "Reclamar Rx tórax");
    const before = h.tg.sent.length;
    await h.say("/procesar");
    expect(h.ai.calls).toBe(1);
    const resent = h.tg.sent.slice(before);
    expect(resent[0]!.text).toContain("21 tarea(s) por decidir");
    expect(resent.filter((m) => m.keyboard?.[0]?.[0]?.callback_data.startsWith("i:c:"))).toHaveLength(21);
  });

  it("tocar Confirmar varias veces (y luego Confirmar todo) crea una sola tarea", async () => {
    await processWith();
    const b = h.tg.findButton("Confirmar", "Reclamar Rx tórax");
    await h.press(b.data, { messageId: b.messageId });
    await h.press(b.data, { messageId: b.messageId });
    expect(h.tg.lastAnswer).toBe("Ya estaba confirmada.");
    const all = h.tg.findButton(/Confirmar todo/);
    await h.press(all.data);
    await h.press(all.data);
    expect(tasks().filter((t) => t.action === "Reclamar Rx tórax")).toHaveLength(1);
    expect(count("tasks")).toBe(15);
  });

  it("si un intento confirmó pero falló antes de crear la tarea, el reintento la crea", async () => {
    await processWith();
    const item = h.db.raw.prepare("SELECT id FROM draft_items WHERE action = 'Reclamar Rx tórax'").get() as { id: number };
    h.db.raw.prepare("UPDATE draft_items SET decision = 'confirmed' WHERE id = ?").run(item.id);
    await h.press(`i:c:${item.id}`);
    expect(tasks().map((t) => t.action)).toEqual(["Reclamar Rx tórax"]);
  });

  it("descartar una confirmada no la descarta", async () => {
    await processWith();
    const item = h.db.raw.prepare("SELECT id FROM draft_items WHERE action = 'Reclamar Rx tórax'").get() as { id: number };
    await h.press(`i:c:${item.id}`);
    await h.press(`i:x:${item.id}`);
    expect(h.tg.lastAnswer).toBe("Ya estaba confirmada.");
    expect(count("tasks")).toBe(1);
  });
});

describe("6 · El borrador persiste", () => {
  it("después de un reinicio, /procesar lo reenvía y los botones viejos siguen funcionando", async () => {
    await writePase();
    await processWith();
    const old = h.tg.findButton("Confirmar", "Reclamar Rx tórax");
    h.deps.repo = new Repo(h.db); // simula otra instancia del Worker
    await h.say("/procesar");
    expect(h.tg.sent.some((m) => m.text.includes("Tenés un borrador abierto con 22"))).toBe(true);
    await h.press(old.data, { messageId: old.messageId });
    expect(tasks().map((t) => t.action)).toEqual(["Reclamar Rx tórax"]);
  });
});

describe("7 · /pendientes con botones", () => {
  beforeEach(async () => {
    await writePase();
    await processWith();
    await h.tap(/Confirmar todo/);
  });

  it("lista por prioridad y abre el detalle de una tarea con sus notas", async () => {
    await h.say("/pendientes");
    const list = h.tg.sent.at(-1)!;
    expect(list.text).toMatch(/^📋 Pendientes: 12 · ⏸ En espera: 1/);
    expect(list.text.indexOf("P2")).toBeLessThan(list.text.indexOf("P3"));
    expect(list.text).toContain("⏸ En espera\n");
    await h.tap(/B · Reclamar electrolitos/);
    expect(h.tg.lastText).toContain("B · Reclamar electrolitos\nLaboratorio · Pendiente · P3");
    expect(h.tg.lastText).toContain("«B reclamar electrolitos y avisar R1 cuando salgan»");
  });

  it("completar, poner en espera y reabrir, con historial", async () => {
    await h.say("/pendientes");
    await h.tap(/Reclamar Rx tórax/);
    await h.tap("Hecha", "Reclamar Rx tórax");
    expect(h.tg.lastAnswer).toBe("Hecha");
    await h.tap("Reabrir", "Reclamar Rx tórax");
    await h.tap("En espera", "Reclamar Rx tórax");
    const t = tasks().find((x) => x.action === "Reclamar Rx tórax")!;
    expect(t.status).toBe("en_espera");
    const events = h.db.raw.prepare("SELECT old_value, new_value FROM task_events WHERE task_id = ? ORDER BY id").all(t.id);
    expect(events).toEqual([
      { old_value: "pendiente", new_value: "hecha" },
      { old_value: "hecha", new_value: "pendiente" },
      { old_value: "pendiente", new_value: "en_espera" },
    ]);
    await h.say("/espera");
    expect(h.tg.lastText).toContain("Reclamar Rx tórax");
  });

  it("las hechas se ven y se pueden reabrir", async () => {
    await h.say("/pendientes");
    await h.tap(/Reclamar Rx tórax/);
    await h.tap("Hecha", "Reclamar Rx tórax");
    await h.say("/pendientes");
    await h.tap(/Ver hechas/);
    expect(h.tg.lastText).toContain("Reclamar BH"); // vino hecha del borrador
    await h.tap(/Reclamar Rx tórax/, /Últimas hechas/);
    await h.tap("Reabrir", "Reclamar Rx tórax");
    expect(tasks().find((x) => x.action === "Reclamar Rx tórax")!.status).toBe("pendiente");
  });

  it("muestra la dependencia confirmada", async () => {
    await h.say("/pendientes");
    await h.tap(/Avisar a R1 cuando salgan/);
    expect(h.tg.lastText).toContain("⛓ Después de: B · Reclamar electrolitos");
  });
});

describe("8 · Si falla la IA no se pierde nada", () => {
  it("error de la IA: notas de vuelta en la bandeja, nada procesado, se puede reintentar", async () => {
    await writePase();
    h.ai.respond = () => {
      throw new Error("4006: daily free allocation exceeded");
    };
    await h.say("/procesar");
    await h.drainQueue();
    expect(h.tg.lastText).toContain("❌ No pude procesar");
    expect(h.tg.lastText).toContain("siguen en /bandeja");
    expect(notesRows().every((n) => n.status === "inbox" && n.batch_id === null)).toBe(true);
    expect(count("draft_items")).toBe(0);
    await processWith();
    expect(count("draft_items")).toBe(22);
  });

  it("respuesta inválida de la IA: mismo comportamiento", async () => {
    await writePase();
    await processWith("{esto no es json");
    expect(h.tg.lastText).toContain("no pasó la validación");
    expect(notesRows().every((n) => n.status === "inbox" && n.batch_id === null)).toBe(true);
  });

  it("una nota que la IA no interpretó vuelve a la bandeja", async () => {
    await writePase();
    const response = clone();
    response.tasks = response.tasks.filter((t) => t.n !== 22); // pierde la exposición
    await processWith(response);
    const header = h.tg.sent.find((m) => m.text.startsWith("📋 Borrador"))!;
    expect(header.text).toContain("No se interpretó «Exposición de dengue para mañana»: volvió a /bandeja");
    await h.say("/bandeja");
    expect(h.tg.lastText).toContain("Exposición de dengue para mañana");
  });

  it("un procesamiento colgado se libera y permite volver a procesar", async () => {
    await writePase();
    await h.say("/procesar"); // queda en cola y nunca corre
    h.setClock(new Date(h.clock.getTime() + 11 * 60 * 1000));
    h.ai.respond = () => ideal;
    await h.say("/procesar");
    await h.drainQueue();
    expect(count("draft_items")).toBe(22);
  });

  it("editar una nota reservada por el borrador no la cambia", async () => {
    const m = h.msg("A reclamar BH");
    await h.send(m);
    await h.say("/procesar");
    await h.deps.repo.editNote(ME, m.message_id, "otra cosa", h.clock);
    expect(notesRows()[0]!.text).toBe("A reclamar BH");
  });
});

describe("9 · Estados y prioridades corregibles", () => {
  beforeEach(async () => {
    await writePase();
    await processWith();
  });

  it("en el borrador, antes de confirmar", async () => {
    await h.tap("Editar", "Reclamar Rx tórax");
    await h.tap("P1", "Editando");
    await h.tap("En espera", "Editando");
    expect(h.tg.messages.get(h.tg.findButton("Listo").messageId)!.keyboard!.flat().map((b) => b.text)).toContain("• P1");
    await h.tap("Listo");
    await h.tap("Confirmar", "Reclamar Rx tórax");
    const t = tasks()[0]!;
    expect([t.priority, t.status]).toEqual(["P1", "en_espera"]);
  });

  it("en la lista de trabajo, después de confirmar", async () => {
    await h.tap("Confirmar", "Reclamar Rx tórax");
    await h.say("/pendientes");
    await h.tap(/Reclamar Rx tórax/);
    await h.tap("Editar", "Reclamar Rx tórax");
    await h.tap("P0", "Editando");
    await h.tap("Acción", "Editando");
    await h.say("Reclamar Rx tórax PA y lateral", { replyTo: h.tg.sent.at(-1)!.id });
    const t = tasks()[0]!;
    expect([t.priority, t.action]).toEqual(["P0", "Reclamar Rx tórax PA y lateral"]);
  });
});

describe("seguridad de los botones", () => {
  it("ignora botones de otros usuarios", async () => {
    await writePase();
    await processWith();
    const b = h.tg.findButton("Confirmar", "Reclamar Rx tórax");
    await h.press(b.data, { from: STRANGER });
    expect(count("tasks")).toBe(0);
  });

  it("rechaza datos de botón con ids inexistentes", async () => {
    await h.press("i:c:9999");
    expect(h.tg.lastAnswer).toBe("No encontrado.");
    await h.press("t:h:9999");
    expect(h.tg.lastAnswer).toBe("No encontrado.");
  });
});
