import { beforeEach, describe, expect, it } from "vitest";
import { handleUpdate, parseCommand } from "../src/bot";
import { splitMessage } from "../src/telegram";
import { ME, STRANGER, setup } from "./harness";

let h: ReturnType<typeof setup>;
let db: ReturnType<typeof setup>["db"];
let tg: ReturnType<typeof setup>["tg"];
let deps: ReturnType<typeof setup>["deps"];
let msg: ReturnType<typeof setup>["msg"];
let send: ReturnType<typeof setup>["send"];
let say: ReturnType<typeof setup>["say"];
let nextUpdate = 10_000;

beforeEach(() => {
  h = setup();
  ({ db, tg, deps, msg, send, say } = h);
});
let clock: Date;
const setClock = (d: Date) => ((clock = d), h.setClock(d));

describe("captura silenciosa", () => {
  it("guarda la nota y reacciona con 👍 sin enviar texto", async () => {
    await say("A hemograma y crea");
    expect(tg.reactions).toEqual([{ chatId: ME, messageId: expect.any(Number), emoji: "👍" }]);
    expect(tg.sent).toEqual([]);
    const inbox = await deps.repo.listInbox(ME);
    expect(inbox.map((n) => n.text)).toEqual(["A hemograma y crea"]);
  });

  it("conserva el texto original exacto (sin interpretar)", async () => {
    await say("  C epicrisis y avisar R1  ");
    expect((await deps.repo.listInbox(ME))[0]!.text).toBe("C epicrisis y avisar R1");
  });

  it("registra hora de envío y de recepción por separado (nota tardía sin señal)", async () => {
    const written = new Date("2027-02-01T13:12:00Z");
    setClock(new Date("2027-02-01T13:40:00Z"));
    await say("B IC cirugía antes 11", { at: written });
    const [n] = await deps.repo.listInbox(ME);
    expect(n!.sent_at).toBe(written.toISOString());
    expect(n!.received_at).toBe(clock.toISOString());
  });

  it("no duplica una nota cuando Telegram reintenta la misma actualización", async () => {
    const m = msg("D reclamar rx");
    await send(m);
    await send(m);
    await send(m);
    expect(await deps.repo.countInbox(ME)).toBe(1);
  });

  it("no confirma si la base de datos falla, y el error sube para que Telegram reintente", async () => {
    db.failNext();
    const m = msg("A hemograma");
    await expect(send(m)).rejects.toThrow();
    expect(tg.reactions).toEqual([]);
    await send(m); // reintento
    expect(await deps.repo.countInbox(ME)).toBe(1);
    expect(tg.reactions).toHaveLength(1);
  });

  it("si la reacción falla, confirma por texto", async () => {
    tg.failReactions = true;
    await say("A hemograma");
    expect(tg.lastText).toBe("✓ guardada");
  });

  it("si tampoco puede confirmar por texto, falla para que Telegram reintente sin duplicar", async () => {
    tg.failReactions = true;
    tg.failSends = true;
    const m = msg("A hemograma");
    await expect(send(m)).rejects.toThrow();
    tg.failReactions = false;
    tg.failSends = false;
    await send(m);
    expect(await deps.repo.countInbox(ME)).toBe(1);
    expect(tg.reactions).toHaveLength(1);
  });

  it("avisa que no guardó mensajes que no son texto (no hay pérdida silenciosa)", async () => {
    await send(msg(undefined));
    expect(tg.lastText).toContain("NO quedó registrado");
    expect(await deps.repo.countInbox(ME)).toBe(0);
  });

  it("aplica la edición de un mensaje a la nota en bandeja", async () => {
    const m = msg("A hemograma");
    await send(m);
    await handleUpdate(
      { update_id: nextUpdate++, edited_message: { ...m, text: "A hemograma y crea", edit_date: m.date + 60 } },
      deps,
    );
    const [n] = await deps.repo.listInbox(ME);
    expect(n!.text).toBe("A hemograma y crea");
    expect(n!.edited_at).not.toBeNull();
  });

  it("avisa si se edita una nota ya procesada", async () => {
    const m = msg("A hemograma");
    await send(m);
    db.raw.exec("UPDATE notes SET status = 'processed'");
    await handleUpdate({ update_id: nextUpdate++, edited_message: { ...m, text: "otra cosa" } }, deps);
    expect(tg.lastText).toContain("ya está en un borrador o fue procesada");
  });
});

describe("seguridad", () => {
  it("ignora en silencio a usuarios no autorizados", async () => {
    await say("hola", { from: STRANGER });
    await say("/bandeja", { from: STRANGER });
    expect(tg.sent).toEqual([]);
    expect(tg.reactions).toEqual([]);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM notes").get()).toEqual({ n: 0 });
  });

  it("ignora grupos aunque escriba el usuario autorizado", async () => {
    const m = msg("A hemograma");
    m.chat = { id: -5, type: "group" };
    await send(m);
    expect(tg.reactions).toEqual([]);
  });

  it("en modo configuración solo informa el ID ante /start y no guarda nada", async () => {
    deps.config.allowedUserId = 0;
    await say("/start", { from: STRANGER });
    expect(tg.lastText).toContain(String(STRANGER));
    await say("A hemograma", { from: STRANGER });
    expect(tg.sent).toHaveLength(1);
    expect(await deps.repo.countInbox(STRANGER)).toBe(0);
  });
});

describe("comandos", () => {
  it("/pase abre la jornada una sola vez", async () => {
    await say("/pase");
    expect(tg.lastText).toContain("Pase iniciado 07:00");
    await say("/pase");
    expect(tg.lastText).toContain("Jornada abierta desde las 07:00");
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM shifts").get()).toEqual({ n: 1 });
  });

  it("asocia las notas a la jornada abierta", async () => {
    await say("/pase");
    await say("A hemograma");
    const row = db.raw.prepare("SELECT shift_id FROM notes").get() as { shift_id: number };
    expect(row.shift_id).toBe(1);
  });

  it("guarda notas aunque no se haya abierto jornada", async () => {
    await say("A hemograma");
    expect(await deps.repo.countInbox(ME)).toBe(1);
  });

  it("/bandeja lista notas en orden con hora local", async () => {
    await say("B IC cirugía antes 11", { at: new Date("2027-02-01T13:15:00Z") });
    await say("A hemograma y crea", { at: new Date("2027-02-01T13:12:00Z") });
    await say("/bandeja");
    expect(tg.lastText).toBe(
      "📥 2 nota(s) guardada(s) sin procesar:\n\n1. 07:12 — A hemograma y crea\n2. 07:15 — B IC cirugía antes 11",
    );
  });

  it("/bandeja vacía", async () => {
    await say("/bandeja");
    expect(tg.lastText).toBe("📥 Bandeja vacía.");
  });

  it("/cerrar cierra la jornada sin borrar las notas", async () => {
    await say("/pase");
    await say("A hemograma");
    await say("/cerrar");
    expect(tg.lastText).toContain("Quedan 1 nota(s) sin procesar");
    expect(await deps.repo.getOpenShift(ME)).toBeNull();
    expect(await deps.repo.countInbox(ME)).toBe(1);
    await say("/pase");
    expect(tg.lastText).toContain("1 nota(s) anteriores sin procesar");
  });

  it("/cerrar sin jornada abierta", async () => {
    await say("/cerrar");
    expect(tg.lastText).toBe("No hay jornada abierta.");
  });

  it("los comandos no se guardan como notas", async () => {
    await say("/ayuda");
    await say("/entrega");
    expect(await deps.repo.countInbox(ME)).toBe(0);
    expect(tg.lastText).toContain("v0.3");
  });

  it("comando desconocido sugiere /ayuda", async () => {
    await say("/xyz");
    expect(tg.lastText).toContain("/ayuda");
  });
});

describe("utilidades", () => {
  it("parseCommand", () => {
    expect(parseCommand("/pase")).toBe("pase");
    expect(parseCommand("/Bandeja@RondaBot")).toBe("bandeja");
    expect(parseCommand("/pase ahora")).toBe("pase");
    expect(parseCommand("A /pase")).toBeNull();
    expect(parseCommand("1/2 tableta")).toBeNull();
  });

  it("splitMessage respeta el límite de Telegram sin perder texto", () => {
    const text = Array.from({ length: 300 }, (_, i) => `${i}. ${"x".repeat(40)}`).join("\n");
    const chunks = splitMessage(text, 1000);
    expect(chunks.every((c) => c.length <= 1000)).toBe(true);
    expect(chunks.join("\n")).toBe(text);
    const long = "y".repeat(2500);
    expect(splitMessage(long, 1000).join("")).toBe(long);
  });
});
