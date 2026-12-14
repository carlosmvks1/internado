/**
 * Concilia el consumo de Workers AI que registró Cloudflare con el registro de presupuesto de las
 * evaluaciones. Solo lee de Cloudflare; con --aplicar agrega al registro lo que faltaba.
 *
 *   NODE_USE_ENV_PROXY=1 EVAL_CF_ACCOUNT_ID=… npx tsx scripts/eval/conciliar.ts \
 *     [--desde 2026-12-01] [--hasta 2026-12-13] [--registro docs/eval/presupuesto.jsonl] [--aplicar [--incluir-hoy]]
 *
 * Por cada día UTC muestra lo que Cloudflare contó para las evaluaciones (API REST) y para el bot
 * (binding), lo que tiene el registro y la diferencia. Las analíticas tardan algunos minutos en
 * aparecer, así que no conviene conciliar el día en curso mientras corre una evaluación.
 */
import { Budget, FREE_DAILY_NEURONS, usdOf, utcDay } from "./budget";
import { EVAL_SOURCE, evalCredentials, fetchAiUsage } from "./cloudflare";

const args = process.argv.slice(2);
const opt = (name: string, def: string) => (args.includes(name) ? args[args.indexOf(name) + 1]! : def);
const tomorrow = utcDay(new Date(Date.now() + 864e5));
const from = opt("--desde", utcDay(new Date(Date.now() - 30 * 864e5)));
const to = opt("--hasta", tomorrow);
const file = opt("--registro", "docs/eval/presupuesto.jsonl");
const apply = args.includes("--aplicar");
// El día en curso solo se concilia a pedido: con una evaluación corriendo, las analíticas van atrasadas.
const today = args.includes("--incluir-hoy");

const { account, token } = evalCredentials();
const usage = await fetchAiUsage(account, token, `${from}T00:00:00Z`, `${to}T00:00:00Z`);
const budget = new Budget(file, { totalUsd: 1, dailyNeurons: Infinity }, account);
if (apply) budget.lock();

const days = [...new Set(usage.map((u) => u.day))].sort();
const n = (x: number) => Math.round(x).toLocaleString("es");
const rows = [
  "| Día (UTC) | Evaluación: llamadas (bloqueadas) | Evaluación: neuronas | Bot: llamadas | Bot: neuronas | Total del día | Registro | Diferencia | USD evaluación |",
  "|---|---|---|---|---|---|---|---|---|",
];
let added = 0;
for (const day of days) {
  const ev = usage.filter((u) => u.day === day && u.source === EVAL_SOURCE);
  const bot = usage.filter((u) => u.day === day && u.source !== EVAL_SOURCE);
  const sum = (xs: typeof usage, f: (u: (typeof usage)[0]) => number) => xs.reduce((a, u) => a + f(u), 0);
  const evN = sum(ev, (u) => u.neurons);
  const blocked = sum(ev.filter((u) => u.errorCode !== 0), (u) => u.requests);
  const total = evN + sum(bot, (u) => u.neurons);
  const ledger = budget.spentDay(day);
  rows.push(
    `| ${day} | ${sum(ev, (u) => u.requests)}${blocked ? ` (${blocked})` : ""} | ${n(evN)} | ${sum(bot, (u) => u.requests)} | ${n(sum(bot, (u) => u.neurons))} | ${n(total)}${total > FREE_DAILY_NEURONS ? " ⚠️ pasó la cuota gratuita" : ""} | ${n(ledger)} | ${n(evN - ledger)} | ${usdOf(evN).toFixed(4)} |`,
  );
  if (apply && (day < utcDay() || today)) added += budget.reconcile(day, evN, `Cloudflare registró ${n(evN)} neuronas de la API REST y el registro tenía ${n(ledger)}.`);
}
console.log(rows.join("\n"));
if (apply) console.log(added ? `\nAgregadas ${n(added)} neuronas al registro (${file}).` : "\nEl registro ya estaba al día" + (today ? "." : " (el día en curso no se concilia sin --incluir-hoy)."));
console.log(`\n${budget.report()}`);
budget.unlock();
