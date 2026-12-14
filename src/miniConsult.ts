import type { Deps } from "./bot";
import { episodeLabel, pieceText, SOURCE_LABEL, KIND_LABEL, type EpisodeView } from "./patients";

/** Only explicitly selected, server-confirmed facts. No access to notes containing multiple patients. */
export async function composeConsult(e: EpisodeView, input: Record<string,unknown>, deps: Deps) {
  const ids = input.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length>30 || ids.some(x=>!Number.isSafeInteger(x)) ||
      new Set(ids).size!==ids.length || e.chat_id!==deps.config.allowedUserId || e.status!=="activo") return null;
  const clean = (v:unknown) => typeof v === "string" ? v.trim() : "";
  const service = clean(input.service), question = clean(input.question);
  if (!service || service.length>80 || !question || question.length>500) return null;
  const data = await deps.repo.miniEntries(e.chat_id, e.id);
  if (input.serviceAtEntry !== e.service || input.ward !== e.ward || typeof input.includeBackground !== "boolean" || input.head !== (data[0]?.id ?? 0) || e.diagnoses !== input.diagnoses ||
      (input.includeBackground && input.background !== e.background) || input.age !== e.age || input.sex !== e.sex) return null;
  const selected = data.filter(x=>ids.includes(x.id))
    .sort((a,b)=>a.observed_at.localeCompare(b.observed_at)||a.id-b.id);
  if (selected.length !== ids.length) return null;
  const date = new Intl.DateTimeFormat("es-HN",{timeZone:deps.config.timeZone,day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const facts = selected.map(x=>({at:date.format(new Date(x.observed_at)), title:KIND_LABEL[x.kind],
    source:SOURCE_LABEL[x.source], text:pieceText(x)}));
  const general = [episodeLabel(e),e.age,e.sex,e.service,e.ward].filter(Boolean).join(" · ");
  const context = [e.diagnoses && "Diagnósticos consignados\n"+e.diagnoses,
    input.includeBackground && e.background && "Antecedentes\n"+e.background].filter(Boolean).join("\n\n");
  const dated = facts.map(x=>x.at+" · "+x.title+" · "+x.text);
  const written = ["Interconsulta a "+service,general,"Motivo de consulta\n"+question,context,
    "Resumen clínico\n"+dated.join("\n"),
    "Se solicita valoración por su servicio."].filter(Boolean).join("\n\n");
  const location = [e.ward,e.bed && "cama "+e.bed].filter(Boolean).join(", ");
  const intro = ["Le presento el caso de "+e.alias,e.age && "de "+e.age,location && "en "+location].filter(Boolean).join(" ")+".";
  const oral = [intro,e.diagnoses && "Diagnósticos consignados · "+e.diagnoses,
    input.includeBackground && e.background && "Antecedentes · "+e.background,
    ...facts.map(x=>x.at+" · "+(x.title==="Impresión del Dr"?"":x.title+" · ")+x.text),
    "Solicitamos valoración por "+service+". "+question].filter(Boolean).join("\n");
  return { written, oral, facts, prompts:[
    "¿Qué cambió y desde cuándo?", "¿Qué resultados y tratamientos están documentados?",
    "¿Qué decisión depende de la valoración?", "Si se plantea urgencia, ¿qué dato y hora la respaldan?"
  ]};
}
