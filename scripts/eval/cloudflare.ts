/**
 * Consultas de solo lectura a la API de Cloudflare para las evaluaciones: consumo de Workers AI
 * (GraphQL Analytics, conjunto aiInferenceAdaptiveGroups) y si una cuenta aloja el Worker de producción.
 *
 * requestSource separa a quién corresponde cada llamada. "rest api" es la API REST, que usan solo
 * las evaluaciones. "unknown" es el binding env.AI, que usa solo el Worker del bot.
 */

export interface DayUsage {
  day: string;
  source: string;
  errorCode: number;
  requests: number;
  neurons: number;
  inputTokens: number;
  outputTokens: number;
}

export const EVAL_SOURCE = "rest api";

/** Credenciales de evaluación: EVAL_CF_* si existen; si no, las de siempre (con aviso del llamador). */
export function evalCredentials(): { account: string; token: string; dedicated: boolean } {
  const account = process.env.EVAL_CF_ACCOUNT_ID ?? process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
  if (!account) throw new Error("Falta EVAL_CF_ACCOUNT_ID (o CLOUDFLARE_ACCOUNT_ID).");
  // Sin token propio se envía uno de relleno: en el entorno de Claude Code el proxy pone la credencial.
  const token = process.env.EVAL_CF_API_TOKEN ?? process.env.CLOUDFLARE_API_TOKEN ?? "dummy";
  return { account, token, dedicated: !!process.env.EVAL_CF_ACCOUNT_ID && !!process.env.EVAL_CF_API_TOKEN };
}

async function api(token: string, path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  return res.json();
}

/** Consumo de Workers AI por día UTC, origen y código de error. */
export async function fetchAiUsage(account: string, token: string, from: string, to: string): Promise<DayUsage[]> {
  const query = `{ viewer { accounts(filter:{accountTag:"${account}"}) { aiInferenceAdaptiveGroups(limit:5000, filter:{datetime_geq:"${from}", datetime_lt:"${to}"}, orderBy:[date_ASC]) { count sum { totalNeurons totalInputTokens totalOutputTokens } dimensions { date requestSource errorCode } } } } }`;
  const data = (await api(token, "/graphql", { method: "POST", body: JSON.stringify({ query }) })) as {
    data?: { viewer: { accounts: { aiInferenceAdaptiveGroups: { count: number; sum: Record<string, number>; dimensions: { date: string; requestSource: string; errorCode: number } }[] }[] } };
    errors?: unknown;
  };
  if (!data.data || (Array.isArray(data.errors) && data.errors.length)) throw new Error(`GraphQL de Cloudflare: ${JSON.stringify(data.errors)}`);
  const groups = data.data.viewer.accounts[0]?.aiInferenceAdaptiveGroups;
  if (!Array.isArray(groups)) throw new Error("Cloudflare no devolvió datos para la cuenta de evaluación");
  return groups.map((g) => ({
    day: g.dimensions.date,
    source: g.dimensions.requestSource,
    errorCode: g.dimensions.errorCode,
    requests: g.count,
    neurons: g.sum.totalNeurons ?? 0,
    inputTokens: g.sum.totalInputTokens ?? 0,
    outputTokens: g.sum.totalOutputTokens ?? 0,
  }));
}

/**
 * ¿La cuenta aloja el Worker de producción? Si no se puede saber (el token no tiene permiso de
 * lectura de Workers), se responde que sí: es el caso que protege al bot.
 */
export async function hostsProductionWorker(account: string, token: string, worker = "ronda-md"): Promise<{ shared: boolean; known: boolean }> {
  try {
    const data = (await api(token, `/accounts/${account}/workers/scripts`)) as { success: boolean; result?: { id: string }[] };
    if (!data.success || !data.result) return { shared: true, known: false };
    return { shared: data.result.some((s) => s.id === worker), known: true };
  } catch {
    return { shared: true, known: false };
  }
}
