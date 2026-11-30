import { describe, expect, it } from "vitest";
import ideal from "../evals/cases/pase-01.ideal.json";
import { pase01 } from "../evals/cases/pase-01";
import { grade } from "../evals/grade";
import { interpretNotes, type AiRunner } from "../src/ai/interpreter";
import { DRAFT_JSON_SCHEMA, type Draft } from "../src/ai/schema";
import { validateDraft, DraftParseError } from "../src/ai/validate";

const clone = (): Draft => structuredClone(ideal) as Draft;
const task = (d: Draft, n: number) => d.tasks.find((t) => t.n === n)!;

describe("calificador del eval pase-01", () => {
  it("la respuesta ideal aprueba sin fallos", () => {
    const r = grade(pase01, ideal);
    expect(r.critical).toEqual([]);
    expect(r.minor).toEqual([]);
    expect(r.passed).toBe(true);
  });

  it("detecta la IC a neuro que fue negada", () => {
    const d = clone();
    d.tasks.push({ ...task(d, 19), n: 23, action: "IC neuro" });
    expect(grade(pase01, d).critical.join()).toContain("neuro fue negada");
  });

  it("detecta que no se aplicó la corrección de hora de B", () => {
    const d = clone();
    task(d, 4).due_time = "11:00";
    const r = grade(pase01, d);
    expect(r.passed).toBe(false);
    expect(r.critical.join()).toContain("la hora de B se corrigió a 10");
  });

  it("detecta una tarea perdida", () => {
    const d = clone();
    d.tasks = d.tasks.filter((t) => t.n !== 21);
    expect(grade(pase01, d).critical).toContain("Falta: N-VDRL");
  });

  it("detecta VIH y VDRL fusionados en una sola tarea", () => {
    const d = clone();
    task(d, 20).action = "Reclamar VIH y VDRL";
    d.tasks = d.tasks.filter((t) => t.n !== 21);
    expect(grade(pase01, d).passed).toBe(false);
  });

  it("detecta BH no marcada como hecha", () => {
    const d = clone();
    task(d, 1).status = "pendiente";
    expect(grade(pase01, d).critical.join()).toContain("A-BH: estado pendiente");
  });

  it("detecta una tarea inventada", () => {
    const d = clone();
    d.tasks.push({ ...task(d, 11), n: 23, action: "Solicitar TAC de tórax" });
    expect(grade(pase01, d).critical.join()).toContain("no esperada");
  });

  it("detecta que la nota de L no se registró como sin pendientes", () => {
    const d = clone();
    d.no_action = [];
    expect(grade(pase01, d).critical).toContain("La nota 15 debía ir a no_action");
  });

  it("una aclaración faltante es fallo leve, no bloqueante", () => {
    const d = clone();
    task(d, 7).doubt = null;
    const r = grade(pase01, d);
    expect(r.passed).toBe(true);
    expect(r.minor).toContain("C-EGO: debería pedir aclaración");
  });
});

describe("validador determinista", () => {
  it("señala una hora que no está en las notas", () => {
    const d = clone();
    task(d, 3).due_time = "14:00";
    expect(validateDraft(d, pase01.notes).warnings.join()).toContain("14:00 no aparece");
  });

  it("señala un paciente que no está en las notas citadas", () => {
    const d = clone();
    task(d, 11).patient = "Z";
    expect(validateDraft(d, pase01.notes).warnings.join()).toContain('"Z" no aparece');
  });

  it("señala notas que la IA no explicó, con su texto original", () => {
    const d = clone();
    d.tasks = d.tasks.filter((t) => t.n !== 22);
    const v = validateDraft(d, pase01.notes);
    expect(v.uncoveredNotes).toEqual([20]);
    expect(v.warnings.join()).toContain("Exposición de dengue para mañana");
  });

  it("señala dependencias inválidas", () => {
    const d = clone();
    task(d, 6).depends_on = 99;
    expect(validateDraft(d, pase01.notes).warnings.join()).toContain("dependencia inválida");
  });

  it("acepta 10 am como 10:00 y rechaza JSON roto", () => {
    expect(validateDraft(clone(), pase01.notes).warnings).toEqual([]);
    expect(() => validateDraft("{no es json", pase01.notes)).toThrow(DraftParseError);
    expect(() => validateDraft({ tasks: "x" }, pase01.notes)).toThrow(DraftParseError);
  });
});

describe("interpretNotes", () => {
  it("envía notas numeradas, esquema JSON, temperatura 0 y suficientes tokens", async () => {
    let input: Record<string, unknown> = {};
    const ai: AiRunner = {
      run: async (_m, i) => ((input = i), { response: ideal }),
    };
    const r = await interpretNotes(ai, pase01.notes);
    expect(r.warnings).toEqual([]);
    const msgs = input.messages as { content: string }[];
    expect(msgs[1]!.content).toContain("[19] 07:38 B corrección IC nefro antes 10 no 11");
    expect(input).toMatchObject({ temperature: 0, max_tokens: 4096 });
    expect(input.response_format).toEqual({ type: "json_schema", json_schema: DRAFT_JSON_SCHEMA });
  });

  it("acepta la respuesta como texto JSON", async () => {
    const ai: AiRunner = { run: async () => ({ response: JSON.stringify(ideal) }) };
    expect((await interpretNotes(ai, pase01.notes)).draft.tasks).toHaveLength(22);
  });
});

describe("controles deterministas de estado y faltantes", () => {
  it("vuelve a pendiente una tarea en espera sin respaldo en la nota (IC nefro de B)", () => {
    const d = clone();
    task(d, 4).status = "en_espera";
    const v = validateDraft(d, pase01.notes);
    expect(task(v.draft, 4).status).toBe("pendiente");
    expect(v.corrections.join()).toContain("en espera");
    expect(grade(pase01, d).passed).toBe(true);
  });

  it("vuelve a pendiente una tarea hecha sin respaldo", () => {
    const d = clone();
    task(d, 11).status = "hecha";
    expect(task(validateDraft(d, pase01.notes).draft, 11).status).toBe("pendiente");
  });

  it("respeta estados respaldados: BH ya salió, epicrisis hecha, IC cardio ya solicitada", () => {
    const v = validateDraft(clone(), pase01.notes);
    expect(v.corrections).toEqual([]);
    expect([1, 8].map((n) => task(v.draft, n).status)).toEqual(["hecha", "hecha"]);
    expect(task(v.draft, 14).status).toBe("en_espera");
  });

  it("avisa si 'falta firma' no termina en una tarea pendiente", () => {
    const d = clone();
    d.tasks = d.tasks.filter((t) => t.n !== 9);
    const v = validateDraft(d, pase01.notes);
    expect(v.warnings.join()).toContain('dice "falta firma"');
    expect(grade(pase01, d).passed).toBe(false);
  });

  it("'falta crea' queda cubierta por la tarea de crea", () => {
    expect(validateDraft(clone(), pase01.notes).warnings).toEqual([]);
  });
});

describe("control de paciente perdido", () => {
  it("avisa si una tarea quedó sin paciente pero la nota empieza con uno (K)", () => {
    const d = clone();
    task(d, 18).patient = null;
    expect(validateDraft(d, pase01.notes).warnings.join()).toContain('empieza con "K"');
  });

  it("no confunde notas académicas ni abreviaturas con pacientes", () => {
    const notes = [
      { n: 1, time: "07:00", text: "Exposición de dengue para mañana" },
      { n: 2, time: "07:01", text: "IC pendiente de firmar en sala" },
    ];
    const d: Draft = {
      no_action: [],
      tasks: [1, 2].map((n) => ({
        ...task(clone(), 22), n, patient: null, source_notes: [n], due_text: null, category: "academico" as const,
        action: n === 1 ? "Exposición de dengue" : "IC pendiente de firmar",
      })),
    };
    expect(validateDraft(d, notes).warnings).toEqual([]);
  });
});
