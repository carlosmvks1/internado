# Ronda MD

Bot de Telegram para el internado: durante el pase de visita se anotan pendientes como mensajes
sueltos; con `/procesar` una IA (Workers AI) los convierte en un borrador de tareas que se
confirman, editan o descartan con botones.

Desde v0.5 también es la libreta clínica del interno: pacientes con identidad estable, ingresos e historial de camas.
Desde v0.5.1 `/procesar` separa cada nota en piezas (dato clínico, impresión del Dr con su certeza, motivo,
indicación, resultado y encargos), cada una con su frase original, fecha, fuente e ingreso; y `/redactar` arma un
borrador de solicitud con ese registro, mostrando de dónde salió cada frase y qué falta. v0.5.2 agrega defensas
que no dependen del modelo (normalización, duplicados, referencias vagas, negaciones), contexto de varios días y
redacción con IA verificada frase por frase (`docs/v0.5-expediente.md` §5d; evaluación en `docs/eval/v0.5.2/`). Próximos: borradores de
evolución (Forma Est. 0020) y de interconsulta. El sistema no decide ni prioriza: ver `docs/v0.5-expediente.md`.

Corre en Cloudflare: Worker `ronda-md` + D1 `ronda-md` + cola `ronda-md-procesar` + Workers AI.

## Comandos del bot
`/pase` · `/bandeja` · `/procesar` · `/pendientes` · `/espera` · `/nuevo ABC 5` · `/paciente <cama|siglas>` · `/pacientes` · `/redactar <cama|siglas> <estudio>` · `/vincular` · `/cerrar` · `/ayuda`

## Desarrollo
```sh
npm install
npm run typecheck
npm test
npm run deploy          # publica el Worker
npm run migrate         # aplica migraciones pendientes en D1
```
El token del bot es un secreto: `npx wrangler secret put TELEGRAM_BOT_TOKEN`.
Tras el primer deploy, abrir `https://ronda-md.<subdominio>.workers.dev/telegram/setup` para conectar el webhook.

## Estructura
- `src/index.ts` — entrada del Worker (webhook + consumidor de la cola)
- `src/bot.ts` — comandos, botones y edición por respuesta
- `src/process.ts` — flujo notas → IA → borrador → piezas del registro y tareas
- `src/ai/` — prompt, esquema, validación determinista de la respuesta de la IA
- `src/patients.ts` — paciente, ingreso y cama: campos, validación y pantallas
- `src/patientFlow.ts` — flujo de Telegram de pacientes (ingreso, cama, egreso, reingreso, /vincular)
- `src/compose.ts` — borrador de solicitud de un estudio con procedencia (sin IA)
- `src/db.ts` — acceso a D1 (transiciones idempotentes)
- `src/views.ts`, `src/messages.ts`, `src/priority.ts`, `src/telegram.ts`

El código de `src/` se recuperó del sourcemap del deploy del 2026-11-30 (el bundle reconstruido es idéntico).
Las migraciones se reconstruyeron desde el esquema real de D1.
