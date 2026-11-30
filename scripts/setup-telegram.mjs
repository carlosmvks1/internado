// Registra el webhook y el menú de comandos del bot.
// Uso: TELEGRAM_BOT_TOKEN=... WEBHOOK_SECRET=... WORKER_URL=https://ronda-md.<tu-subdominio>.workers.dev npm run telegram:setup
const { TELEGRAM_BOT_TOKEN: token, WEBHOOK_SECRET: secret, WORKER_URL: base } = process.env;
if (!token || !secret || !base) {
  console.error("Faltan TELEGRAM_BOT_TOKEN, WEBHOOK_SECRET o WORKER_URL.");
  process.exit(1);
}

async function call(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  console.log(`✓ ${method}`);
}

await call("setWebhook", {
  url: `${base.replace(/\/$/, "")}/telegram/webhook`,
  secret_token: secret,
  allowed_updates: ["message", "edited_message"],
  drop_pending_updates: false,
});
await call("setMyCommands", {
  commands: [
    { command: "pase", description: "Abrir jornada y anotar" },
    { command: "bandeja", description: "Notas guardadas sin procesar" },
    { command: "cerrar", description: "Cerrar jornada (no borra notas)" },
    { command: "ayuda", description: "Cómo usar Ronda MD" },
  ],
});
