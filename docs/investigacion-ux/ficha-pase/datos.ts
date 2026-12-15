/**
 * Ficha de pase · datos FICTICIOS, creados para esta revisión.
 * No son los datos del video ni los de D3: siglas y camas coinciden con el video (MLC cama 2, JRM cama 1)
 * solo para reproducir la navegación; todo el contenido clínico es inventado.
 *
 * Hora de referencia: martes 15/12, 07:40 (America/Tegucigalpa) = 13:40Z, pase de la mañana.
 * «Desde ayer 07:00» = lunes 14/12 07:00.
 */
import { CHAT, FakeAi, makeDeps } from "../../../test/helpers";

export const NOW = new Date("2026-12-15T13:40:00Z");
/** Hora local de Honduras (−06:00) a ISO UTC. */
export const hn = (local: string) => new Date(`${local}:00-06:00`).toISOString();

export type Caso = "labs" | "indicacion" | "impresion" | "sindatos";
export interface Opciones {
  caso: Caso;
  pacientes: 6 | 12;
  mini?: boolean;
}

type Due = [string, "antes_de" | "a_las", string];

export async function escenario(o: Opciones) {
  const h = makeDeps(new FakeAi({}), NOW);
  if (o.mini !== false) h.deps.config.miniAppUrl = "https://prueba.test/ronda";
  const { repo } = h.deps;
  const mk = async (alias: string, bed: string, opened = "2026-12-12T15:00:00Z") => {
    const r = await repo.createPatient(CHAT, alias, bed, new Date(opened));
    if (!r.ok) throw new Error(`no se creó ${alias}`);
    return r.episode.id;
  };
  const field = (ep: number, f: Parameters<typeof repo.setRecordField>[1], v: string) => repo.setRecordField(ep, f, v, new Date("2026-12-12T15:00:00Z"));
  const task = (x: { ep?: number | null; patient?: string | null; action: string; status?: string; due?: Due; created?: string }) => {
    const created = x.created ?? "2026-12-14T15:00:00.000Z";
    const r = h.raw
      .prepare(
        `INSERT INTO tasks (chat_id, patient, category, action, status, priority, due_time, due_kind, due_at, created_at, updated_at, episode_id)
         VALUES (?, ?, 'encargo', ?, ?, 'P3', ?, ?, ?, ?, ?, ?)`,
      )
      .run(CHAT, x.patient ?? null, x.action, x.status ?? "pendiente", x.due?.[0] ?? null, x.due?.[1] ?? null, x.due?.[2] ?? null, created, created, x.ep ?? null);
    return Number(r.lastInsertRowid);
  };
  const entry = (ep: number, kind: "clinico" | "impresion" | "motivo" | "indicacion" | "resultado", source: "pase" | "expediente" | "resultado" | "propio", text: string, local: string, certainty: "sospecha" | "probable" | "confirmada" | "descartada" | null = null, subject?: string) =>
    repo.insertEntry({ chatId: CHAT, episodeId: ep, kind, certainty, source, text, observedAt: new Date(hn(local)), noteId: null }, NOW).then((id) => {
      if (subject) h.raw.prepare(`UPDATE entries SET subject = ? WHERE id = ?`).run(subject, id);
      return id;
    });

  // ── Cama 1 · JRM (ficticio, distinto del JRM de D3) ──
  const jrm = await mk("JRM", "1", "2026-12-13T15:00:00Z");
  await field(jrm, "sex", "M");
  await field(jrm, "age", "64 años");
  await field(jrm, "service", "Medicina Interna");
  await field(jrm, "ward", "Sala B");
  await field(jrm, "admitted_on", "13/12");
  await field(jrm, "diagnoses", "Celulitis de miembro inferior izquierdo\nDiabetes mellitus tipo 2");
  await field(jrm, "background", "DM2 hace 15 años, en glibenclamida. Tabaquismo activo, 20 paquetes-año. Niega alergias medicamentosas.");
  await entry(jrm, "indicacion", "expediente", "Clindamicina 600 mg IV cada 8 h", "2026-12-14 10:00");
  await entry(jrm, "resultado", "resultado", "Glucometría 248 mg/dL", "2026-12-15 05:30");
  await entry(jrm, "clinico", "pase", "Eritema delimitado; no sobrepasa la marca de ayer", "2026-12-15 06:20");
  task({ ep: jrm, patient: "JRM", action: "Marcar de nuevo el borde del eritema", due: ["08:00", "a_las", hn("2026-12-15 08:00")] });
  task({ ep: jrm, patient: "JRM", action: "Solicitar USG Doppler venoso de miembro inferior izquierdo" });
  task({ ep: jrm, patient: "JRM", action: "Hemocultivo de control", due: ["07:00", "antes_de", hn("2026-12-16 07:00")] });
  task({ ep: jrm, patient: "JRM", action: "Valoración por cirugía", status: "en_espera" });

  // ── Cama 2 · MLC ──
  const mlc = await mk("MLC", "2");
  await field(mlc, "sex", "F");
  await field(mlc, "age", "71 años");
  await field(mlc, "service", "Medicina Interna");
  await field(mlc, "ward", "Sala B");
  await field(mlc, "admitted_on", "12/12");
  await field(mlc, "diagnoses", "Insuficiencia cardíaca descompensada\nEnfermedad renal crónica estadio 3b\nDiabetes mellitus tipo 2");
  await field(mlc, "background", "HTA desde 2010, en enalapril. DM2 en insulina NPH. Alergia a sulfas (exantema en 2019). Niega otras alergias. Vive con su hija.");
  // Común a todos los casos, antes de ayer 07:00
  await entry(mlc, "clinico", "pase", "Ortopnea de 2 almohadas; edema de miembros inferiores ++", "2026-12-13 07:50");
  await entry(mlc, "indicacion", "expediente", "Furosemida 40 mg IV cada 12 h", "2026-12-13 08:30");
  if (o.caso !== "sindatos") {
    // Desde ayer 07:00
    await entry(mlc, "clinico", "pase", "Crepitantes bibasales; no tolera decúbito", "2026-12-14 18:00");
    // Dos laboratorios seguidos, de la misma toma
    await entry(mlc, "resultado", "resultado", "K 5.9 mEq/L", "2026-12-15 05:40");
    await entry(mlc, "resultado", "resultado", "Creatinina 2.1 mg/dL", "2026-12-15 05:40");
  }
  if (o.caso === "indicacion" || o.caso === "impresion") {
    await entry(mlc, "motivo", "pase", "descartar cambios por hiperpotasemia", "2026-12-15 06:25", null, "ECG");
    await entry(mlc, "indicacion", "pase", "Suspender enalapril", "2026-12-15 06:30");
  }
  if (o.caso === "impresion") {
    await entry(mlc, "impresion", "pase", "hiperpotasemia asociada a IECA", "2026-12-14 18:05", "probable");
    await entry(mlc, "impresion", "pase", "hiperpotasemia asociada a IECA", "2026-12-15 06:45", "probable");
  }
  task({ ep: mlc, patient: "MLC", action: "ECG de control si K > 5.5 mEq/L", due: ["08:00", "a_las", hn("2026-12-15 08:00")] });
  task({ ep: mlc, patient: "MLC", action: "Ajustar esquema de insulina NPH\nsolo con el residente\nsi la glucometría preprandial pasa de 250 mg/dL", due: ["08:30", "antes_de", hn("2026-12-15 08:30")] });
  task({ ep: mlc, patient: "MLC", action: "Glucometría capilar", due: ["09:00", "a_las", hn("2026-12-15 09:00")] });
  task({ ep: mlc, patient: "MLC", action: "Pesar a la paciente en ayunas", due: ["09:30", "antes_de", hn("2026-12-15 09:30")] });
  task({ ep: mlc, patient: "MLC", action: "Repetir K sérico", due: ["14:00", "a_las", hn("2026-12-15 14:00")] });
  task({ ep: mlc, patient: "MLC", action: "Perfil renal de control", due: ["06:00", "antes_de", hn("2026-12-16 06:00")] });
  task({ ep: mlc, patient: "MLC", action: "Hablar con trabajo social sobre el alta" });
  task({ ep: mlc, patient: "MLC", action: "Ecocardiograma: confirmar cupo con cardiología", status: "en_espera" });
  // Anotada solo con la cama, hace días: no es de MLC
  task({ patient: "Cama 2", action: "reclamar placa de tórax", created: "2026-12-09T14:00:00.000Z" });

  // ── Cama 3 · ARP ──
  const arp = await mk("ARP", "3");
  await field(arp, "admitted_on", "10/12");
  task({ ep: arp, patient: "ARP", action: "Hemoglobina de control", due: ["10:00", "a_las", hn("2026-12-15 10:00")] });

  // ── Cama 4 reutilizada: DEF egresó con un pendiente abierto; GHI ocupa la cama ──
  const def = await mk("DEF", "4", "2026-12-08T15:00:00Z");
  task({ ep: def, patient: "DEF", action: "Reclamar epicrisis firmada" });
  task({ patient: "Cama 4", action: "revisar glucometrías de la noche", created: "2026-12-11T06:00:00.000Z" });
  await repo.discharge(def, new Date(hn("2026-12-14 09:00")));
  const ghi = await mk("GHI", "4", hn("2026-12-14 16:00"));
  await field(ghi, "sex", "M");
  await field(ghi, "age", "45 años");
  await field(ghi, "admitted_on", "14/12");
  await field(ghi, "diagnoses", "Hemorragia digestiva alta, en estudio");
  await field(ghi, "background", "Consumo de AINE por lumbalgia. Niega alergias.");
  await entry(ghi, "resultado", "resultado", "Hb 8.1 g/dL", "2026-12-15 05:00");
  task({ ep: ghi, patient: "GHI", action: "Hb de control", due: ["11:00", "a_las", hn("2026-12-15 11:00")] });

  // ── Camas 5 y 6, y 7 a 12 si se piden 12 ──
  const rest = o.pacientes === 12 ? ["KTV", "DSG", "BNO", "CPR", "EFL", "HMS", "LQZ", "TRV"] : ["KTV", "DSG"];
  const others: number[] = [];
  for (const [i, alias] of rest.entries()) others.push(await mk(alias, String(5 + i)));
  return { h, ep: { jrm, mlc, arp, ghi, def }, others };
}
