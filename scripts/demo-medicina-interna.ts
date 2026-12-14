/**
 * Seis pacientes FICTICIOS de Medicina Interna para simular una jornada en el bot real.
 * Usa el mismo código del Worker (Repo, changeTask, setFollowup), así que los avisos de
 * plazo y de seguimiento se programan como si se hubieran cargado desde Telegram.
 *
 *   npx tsx scripts/demo-medicina-interna.ts --local     # ensayo sobre SQLite en memoria
 *   npx tsx scripts/demo-medicina-interna.ts --remote    # D1 "ronda-md" vía API de Cloudflare
 *
 * Solo agrega filas. Se niega a correr si alguna de las camas 1–6 está ocupada o si ya
 * existe un paciente con alguna de estas siglas. Los ids creados quedan en la salida para
 * poder egresarlos o borrarlos después (ver docs/demo/medicina-interna.md).
 */
import type { Deps } from "../src/bot";
import { Repo, type Database, type Statement, type TaskFields } from "../src/db";
import type { Certainty, EntryKind, EntrySource } from "../src/patients";
import { changeTask, dueFields, setFollowup } from "../src/reminders";

const CHAT = 1015296388;
const TZ = "America/Tegucigalpa";
const DB_ID = "f4f5776e-b439-4cc8-97af-12dc43991e7d";

function remoteDb(): Database {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) throw new Error("Falta CLOUDFLARE_ACCOUNT_ID");
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${DB_ID}/query`;
  const query = async (sql: string, params: unknown[]) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(process.env.CLOUDFLARE_API_TOKEN ? { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } : {}) },
      body: JSON.stringify({ sql, params: params.map((v) => (v === undefined ? null : v)) }),
    });
    const body = (await res.json()) as { success: boolean; errors: unknown[]; result: { results: unknown[]; meta: { changes: number; last_row_id: number } }[] };
    if (!body.success) throw new Error(`D1: ${JSON.stringify(body.errors)} · ${sql.slice(0, 80)}`);
    return body.result[0]!;
  };
  const prepare = (sql: string, values: unknown[] = []): Statement => ({
    bind: (...v) => prepare(sql, v),
    first: async <T>() => ((await query(sql, values)).results[0] as T) ?? null,
    all: async <T>() => ({ results: (await query(sql, values)).results as T[] }),
    run: async () => ({ meta: (await query(sql, values)).meta }),
  });
  return { prepare: (sql) => prepare(sql) };
}

type Piece = { kind: EntryKind; source: EntrySource; text: string; daysAgo: number; at: string; certainty?: Certainty };
type Todo = {
  action: string;
  due?: { day: "hoy" | "mañana"; kind: "antes_de" | "a_las"; time: string };
  status?: "en_espera" | "hecha";
  followupMin?: number;
};
type Demo = {
  alias: string; bed: string; sex: "M" | "F"; age: string; weight: string; ward: string; admitted: string;
  background: string; diagnoses: string; pieces: Piece[]; tasks: Todo[];
};

const SERVICE = "Medicina Interna";

export const DEMO: Demo[] = [
  {
    alias: "JRM", bed: "1", sex: "M", age: "67 años", weight: "78 kg", ward: "Medicina de Hombres", admitted: "12/12",
    background: "DM2 desde hace 15 años, con metformina 850 mg c/12 h. HTA con losartán 50 mg/d. Tabaquismo 30 paquetes-año, activo. Sin alergias conocidas.",
    diagnoses: "Neumonía adquirida en la comunidad, lóbulo inferior derecho (CURB-65 2)\nDiabetes mellitus tipo 2 descompensada\nHipertensión arterial",
    pieces: [
      { kind: "motivo", source: "expediente", daysAgo: 2, at: "07:30", text: "Fiebre, tos productiva con esputo amarillento y disnea de 4 días de evolución." },
      { kind: "clinico", source: "expediente", daysAgo: 2, at: "08:10", text: "Ingresa con T 38.9 °C, FR 24, FC 108, PA 128/76, SatO2 90 % al aire ambiente. Crepitantes en base derecha." },
      { kind: "resultado", source: "resultado", daysAgo: 2, at: "09:00", text: "Rx de tórax: consolidación en lóbulo inferior derecho, sin derrame." },
      { kind: "resultado", source: "resultado", daysAgo: 2, at: "10:15", text: "Leucocitos 16 800/µL, neutrófilos 86 %, PCR 180 mg/L, creatinina 1.1 mg/dL, glucosa 286 mg/dL." },
      { kind: "indicacion", source: "pase", daysAgo: 2, at: "11:00", text: "Ceftriaxona 1 g IV c/12 h y azitromicina 500 mg VO c/24 h. Insulina NPH 10 U SC por la mañana más correcciones." },
      { kind: "clinico", source: "pase", daysAgo: 1, at: "07:40", text: "Persiste febril 38.2 °C por la noche. SatO2 93 % con cánula nasal a 2 L/min." },
      { kind: "clinico", source: "propio", daysAgo: 0, at: "06:50", text: "Afebril desde hace 24 h. SatO2 95 % con cánula nasal a 2 L/min. Tolera vía oral." },
      { kind: "resultado", source: "resultado", daysAgo: 0, at: "07:05", text: "Glucemia capilar en ayunas 212 mg/dL." },
    ],
    tasks: [
      { action: "Reportar resultado de hemocultivos x2 del 12/12", status: "en_espera", followupMin: 180 },
      { action: "Ajustar esquema de insulina con el residente", due: { day: "hoy", kind: "antes_de", time: "12:00" } },
      { action: "Solicitar Rx de tórax de control", due: { day: "mañana", kind: "antes_de", time: "09:00" } },
    ],
  },
  {
    alias: "MLC", bed: "2", sex: "F", age: "58 años", weight: "64 kg", ward: "Medicina de Mujeres", admitted: "13/12",
    background: "Enfermedad renal crónica G4 por nefropatía diabética, en control con Nefrología. DM2 con insulina. HTA. Alergia a sulfas.",
    diagnoses: "Hiperkalemia moderada\nEnfermedad renal crónica G4\nDiabetes mellitus tipo 2\nHipertensión arterial",
    pieces: [
      { kind: "motivo", source: "expediente", daysAgo: 1, at: "18:20", text: "Debilidad generalizada y náuseas de 2 días." },
      { kind: "resultado", source: "resultado", daysAgo: 1, at: "19:00", text: "K 6.4 mEq/L, Na 134 mEq/L, creatinina 3.8 mg/dL, BUN 72 mg/dL, HCO3 17 mEq/L." },
      { kind: "resultado", source: "resultado", daysAgo: 1, at: "19:10", text: "ECG: ondas T picudas en V2–V4, sin ensanchamiento del QRS." },
      { kind: "indicacion", source: "pase", daysAgo: 1, at: "19:30", text: "Gluconato de calcio 10 % 10 mL IV, insulina regular 10 U con dextrosa 50 % 50 mL, salbutamol nebulizado. Suspender losartán." },
      { kind: "resultado", source: "resultado", daysAgo: 0, at: "05:30", text: "K 5.6 mEq/L, glucosa 148 mg/dL." },
      { kind: "clinico", source: "pase", daysAgo: 0, at: "07:15", text: "Asintomática. Diuresis 900 mL en 12 h." },
    ],
    tasks: [
      { action: "ECG de control", due: { day: "hoy", kind: "antes_de", time: "08:00" } },
      { action: "Control de potasio sérico", due: { day: "hoy", kind: "a_las", time: "14:00" } },
      { action: "Enviar interconsulta a Nefrología" },
    ],
  },
  {
    alias: "ARP", bed: "3", sex: "M", age: "45 años", weight: "70 kg", ward: "Medicina de Hombres", admitted: "13/12",
    background: "Cirrosis hepática por alcohol, Child-Pugh B. Consumo de alcohol activo hasta hace 1 semana. Várices esofágicas no documentadas previamente.",
    diagnoses: "Hemorragia digestiva alta\nAnemia aguda\nCirrosis hepática alcohólica Child-Pugh B",
    pieces: [
      { kind: "motivo", source: "expediente", daysAgo: 1, at: "02:40", text: "Hematemesis en 2 ocasiones y melena desde hace 12 h." },
      { kind: "clinico", source: "expediente", daysAgo: 1, at: "03:00", text: "PA 96/60, FC 112, pálido, sin encefalopatía." },
      { kind: "resultado", source: "resultado", daysAgo: 1, at: "03:30", text: "Hb 7.2 g/dL, plaquetas 92 000/µL, INR 1.6, albúmina 2.9 g/dL." },
      { kind: "indicacion", source: "pase", daysAgo: 1, at: "04:00", text: "Transfundir 2 unidades de glóbulos rojos. Omeprazol 80 mg IV en bolo y luego infusión. Octreotida en infusión. Ceftriaxona 1 g IV c/24 h." },
      { kind: "resultado", source: "resultado", daysAgo: 0, at: "05:45", text: "Hb 8.6 g/dL posterior a 2 unidades de glóbulos rojos." },
      { kind: "clinico", source: "pase", daysAgo: 0, at: "07:20", text: "Sin nuevos episodios de hematemesis. PA 112/70, FC 94." },
    ],
    tasks: [
      { action: "Endoscopia digestiva alta: confirmar hora con Gastroenterología", status: "en_espera", followupMin: 120 },
      { action: "Hemoglobina de control", due: { day: "hoy", kind: "a_las", time: "16:00" } },
      { action: "Reservar 2 unidades de glóbulos rojos cruzadas" },
    ],
  },
  {
    alias: "CEV", bed: "4", sex: "F", age: "72 años", weight: "81 kg", ward: "Medicina de Mujeres", admitted: "11/12",
    background: "Insuficiencia cardiaca con FEVI 30 % (eco 2025). Fibrilación auricular permanente anticoagulada con warfarina. HTA. Hipotiroidismo con levotiroxina.",
    diagnoses: "Insuficiencia cardiaca descompensada, perfil húmedo-caliente\nFibrilación auricular con respuesta ventricular rápida\nHipertensión arterial\nHipotiroidismo",
    pieces: [
      { kind: "motivo", source: "expediente", daysAgo: 3, at: "21:00", text: "Disnea progresiva hasta ortopnea y edema de miembros inferiores de 1 semana." },
      { kind: "clinico", source: "expediente", daysAgo: 3, at: "21:30", text: "FC 128 irregular, PA 150/90, crepitantes bilaterales hasta campos medios, edema ++ hasta rodillas. Peso 84 kg." },
      { kind: "resultado", source: "resultado", daysAgo: 3, at: "22:30", text: "NT-proBNP 6 800 pg/mL, troponina negativa, INR 2.4, TSH 3.1 mUI/L." },
      { kind: "indicacion", source: "pase", daysAgo: 3, at: "23:00", text: "Furosemida 40 mg IV c/12 h, metoprolol 25 mg VO c/12 h, restricción hídrica 1.5 L/d, balance hídrico estricto." },
      { kind: "clinico", source: "pase", daysAgo: 1, at: "07:30", text: "Balance negativo de 1 800 mL. Peso 82 kg. FC 96." },
      { kind: "clinico", source: "propio", daysAgo: 0, at: "07:00", text: "Duerme con 1 almohada. Crepitantes solo basales. Peso 81 kg." },
      { kind: "resultado", source: "resultado", daysAgo: 0, at: "06:00", text: "Creatinina 1.4 mg/dL (ingreso 1.1), K 3.6 mEq/L, INR 2.6." },
    ],
    tasks: [
      { action: "Registrar peso y balance hídrico de 24 h", due: { day: "hoy", kind: "antes_de", time: "10:30" } },
      { action: "Ecocardiograma transtorácico: pendiente de cupo", status: "en_espera", followupMin: 240 },
      { action: "Revisar dosis de warfarina con INR de hoy", status: "hecha" },
    ],
  },
  {
    alias: "RAM", bed: "5", sex: "F", age: "29 años", weight: "58 kg", ward: "Medicina de Mujeres", admitted: "13/12",
    background: "Infecciones urinarias a repetición (3 en el último año). Sin otras enfermedades. Alergia a penicilina (urticaria).",
    diagnoses: "Pielonefritis aguda derecha\nInfección urinaria recurrente",
    pieces: [
      { kind: "motivo", source: "expediente", daysAgo: 1, at: "14:00", text: "Fiebre de 39 °C, escalofríos, disuria y dolor lumbar derecho de 3 días." },
      { kind: "clinico", source: "expediente", daysAgo: 1, at: "14:20", text: "Puño-percusión derecha positiva. FC 104, PA 110/70." },
      { kind: "resultado", source: "resultado", daysAgo: 1, at: "15:10", text: "EGO: leucocitos incontables, nitritos positivos, bacterias abundantes. β-hCG negativa. Leucocitos 14 200/µL, creatinina 0.8 mg/dL." },
      { kind: "indicacion", source: "pase", daysAgo: 1, at: "15:30", text: "Ciprofloxacino 400 mg IV c/12 h. Acetaminofén 1 g VO c/8 h si fiebre." },
      { kind: "clinico", source: "pase", daysAgo: 0, at: "07:25", text: "Último pico febril 38.4 °C a las 02:00. Tolera la dieta." },
    ],
    tasks: [
      { action: "Reportar urocultivo y antibiograma", status: "en_espera", followupMin: 300 },
      { action: "USG renal", due: { day: "hoy", kind: "antes_de", time: "13:00" } },
      { action: "Valorar paso a vía oral si cumple 48 h afebril", due: { day: "mañana", kind: "a_las", time: "08:00" } },
    ],
  },
  {
    alias: "DSG", bed: "6", sex: "M", age: "81 años", weight: "62 kg", ward: "Medicina de Hombres", admitted: "12/12",
    background: "EPOC GOLD 3 con oxígeno domiciliario nocturno. Hiperplasia prostática. Tomaba hidroclorotiazida 25 mg/d por HTA.",
    diagnoses: "Hiponatremia hipotónica sintomática\nEPOC GOLD 3\nHipertensión arterial",
    pieces: [
      { kind: "motivo", source: "expediente", daysAgo: 2, at: "10:00", text: "Confusión y somnolencia de 2 días, según la familia." },
      { kind: "resultado", source: "resultado", daysAgo: 2, at: "11:00", text: "Na 118 mEq/L, osmolaridad sérica 248 mOsm/kg, osmolaridad urinaria 420 mOsm/kg, Na urinario 48 mEq/L." },
      { kind: "indicacion", source: "pase", daysAgo: 2, at: "11:30", text: "Suspender hidroclorotiazida. Solución salina 3 % 100 mL en bolo. Restricción hídrica 1 L/d. Meta de corrección ≤ 8 mEq/L en 24 h." },
      { kind: "resultado", source: "resultado", daysAgo: 1, at: "11:00", text: "Na 124 mEq/L a las 24 h." },
      { kind: "resultado", source: "resultado", daysAgo: 0, at: "06:00", text: "Na 128 mEq/L." },
      { kind: "clinico", source: "propio", daysAgo: 0, at: "07:35", text: "Orientado en persona y lugar, no en tiempo. SatO2 91 % con cánula a 1 L/min." },
      { kind: "impresion", source: "pase", certainty: "probable", daysAgo: 0, at: "07:50", text: "Hiponatremia por tiazida, con posible componente de SIADH." },
    ],
    tasks: [
      { action: "Sodio sérico de control", due: { day: "hoy", kind: "a_las", time: "12:00" } },
      { action: "Solicitar TSH y cortisol AM" },
      { action: "Restricción hídrica 1 L/d indicada en enfermería", status: "hecha" },
    ],
  },
];

/** Fecha y hora local de Honduras (UTC−6, sin horario de verano) a UTC. */
function localAt(now: Date, daysAgo: number, hhmm: string): Date {
  const local = new Date(now.getTime() - 6 * 3600_000);
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysAgo, h! + 6, m!));
}

export async function seed(db: Database, now = new Date(), log = console.log) {
  const repo = new Repo(db);
  const deps = { repo, now: () => now, config: { allowedUserId: CHAT, timeZone: TZ } } as unknown as Deps;

  for (const d of DEMO) {
    if (await repo.occupant(CHAT, d.bed)) throw new Error(`La cama ${d.bed} está ocupada: no se cargó nada.`);
    if ((await repo.activeByAlias(CHAT, d.alias)).length) throw new Error(`Ya existe ${d.alias} activo: no se cargó nada.`);
  }

  const created: { alias: string; bed: string; episode: number; patient: number; entries: number[]; tasks: number[] }[] = [];
  for (const d of DEMO) {
    const opened = localAt(now, Math.max(...d.pieces.map((p) => p.daysAgo)), d.pieces[0]!.at);
    const r = await repo.createPatient(CHAT, d.alias, d.bed, opened);
    if (!r.ok) throw new Error(`No se pudo crear ${d.alias}: ${r.reason}`);
    const episode = r.episode.id;
    const set = (f: Parameters<Repo["setRecordField"]>[1], v: string) => repo.setRecordField(episode, f, v, opened);
    await set("sex", d.sex);
    await set("age", d.age);
    await set("weight", d.weight);
    await set("service", SERVICE);
    await set("ward", d.ward);
    await set("admitted_on", d.admitted);
    await set("background", d.background);
    await set("diagnoses", d.diagnoses);

    const entries: number[] = [];
    for (const p of d.pieces) {
      const at = localAt(now, p.daysAgo, p.at);
      if (at > now) throw new Error(`${d.alias}: dato en el futuro (${p.at}). Corré el script después de las 08:00.`);
      entries.push(await repo.insertEntry({ chatId: CHAT, episodeId: episode, kind: p.kind, certainty: p.certainty ?? null,
        source: p.source, text: p.text, observedAt: at, noteId: null }, at));
    }

    const label = `${d.alias} · cama ${d.bed}`;
    const tasks: number[] = [];
    for (const t of d.tasks) {
      const head = await repo.lastMiniTaskId(CHAT, episode);
      const e = (await repo.getEpisode(episode))!;
      if (!(await repo.addFromMini(e, head, t.action, now, { kind: "pendiente", label }))) throw new Error(`${d.alias}: tarea no creada`);
      const id = await repo.lastMiniTaskId(CHAT, episode);
      tasks.push(id);
      const fields: Partial<TaskFields> = {};
      if (t.due) Object.assign(fields, dueFields({ day: t.due.day, due_kind: t.due.kind, due_time: t.due.time, due_text: null }, now, TZ));
      if (t.status) fields.status = t.status;
      if (Object.keys(fields).length) await changeTask(id, fields, deps);
      if (t.followupMin) await setFollowup((await repo.getTask(id))!, t.followupMin, deps);
    }
    created.push({ alias: d.alias, bed: d.bed, episode, patient: r.episode.patient_id, entries, tasks });
    log(`✓ ${label} · ingreso #${episode} · ${entries.length} registros · ${tasks.length} tareas`);
  }
  return created;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const mode = process.argv[2];
  let db: Database;
  if (mode === "--remote") db = remoteDb();
  else if (mode === "--local") db = (await import("../test/helpers")).makeDb().db;
  else throw new Error("Usar --local o --remote");
  const created = await seed(db);
  console.log(JSON.stringify(created));
}
