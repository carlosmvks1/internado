# Ronda MD

Sistema personal de gestión del trabajo clínico durante el internado rotatorio.
**Función central:** transformar anotaciones desordenadas en una lista de trabajo organizada, sin interrumpir el pase de visita.

- Interfaz: bot privado de Telegram (iPhone).
- Infraestructura: Cloudflare Workers + D1 (plan gratuito, US$0). No depende de ninguna computadora encendida.
- IA: solo bajo demanda (`/procesar`, v0.2) y siempre con confirmación humana.

> ⚠️ Desarrollo con **datos ficticios**. Telegram y Cloudflare son servicios externos; antes de cualquier uso
> asistencial real se requiere verificar la autorización institucional. Ver [docs/spec-v0.2.md](docs/spec-v0.2.md) §8.

## Estado: v0.1 · captura silenciosa

| Comando | Función |
|---|---|
| texto libre | Se guarda en la bandeja tal cual. Confirmación: reacción 👍 **después** de guardar. |
| `/pase` | Abrir jornada. |
| `/bandeja` | Ver notas guardadas sin procesar. |
| `/cerrar` | Cerrar jornada. Las notas no se borran. |
| `/ayuda` | Ayuda. |

Garantías de la v0.1: sin duplicados ante reintentos de Telegram, sin confirmación si no se guardó,
aviso explícito si se envía algo que no es texto, ediciones aplicadas a la nota, hora de envío y de recepción por separado,
usuarios desconocidos ignorados.

## Puesta en marcha (sin computadora)

Todo se hace desde el iPhone; el despliegue lo ejecuta una sesión de Claude Code en la nube.

1. **Bot:** en Telegram, `@BotFather` → `/newbot`. Guardar el token (nunca pegarlo en chats).
2. **Cloudflare:** crear cuenta gratuita y un token de API (plantilla *Edit Cloudflare Workers* + permisos *D1: Edit* y *Workers AI: Read*).
3. **Despliegue** (lo hace Claude Code con ese token): `wrangler d1 create ronda-md`, `npm run db:migrate`, `npm run deploy`.
4. **Secreto del bot:** panel de Cloudflare → *Workers & Pages* → `ronda-md` → *Settings* → *Variables and Secrets* →
   *Add* → tipo **Secret**, nombre `TELEGRAM_BOT_TOKEN`, valor: el token de BotFather.
5. **Conectar Telegram:** abrir en Safari `https://ronda-md.<subdominio>.workers.dev/telegram/setup`. Debe decir ✅.
6. **Autorizarte:** mandar `/start` al bot; responde con tu ID. Ponerlo en `ALLOWED_USER_ID` (`wrangler.toml`) y volver a desplegar.

El secreto del webhook se deriva del token del bot: no hay que crear otro. Si cambiás el token, repetí el paso 5.

## Desarrollo

```bash
npm test          # pruebas (usa el SQL real sobre node:sqlite)
npm run typecheck
npm run eval      # evalúa el modelo real (requiere CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN; gasta cuota)
```

### Evaluaciones de IA

`evals/cases/` contiene pases ficticios con el resultado esperado. Un fallo **crítico** bloquea la versión:
tarea perdida, tarea inventada, acción negada registrada, hora o estado incorrectos, nota sin interpretar.
Un fallo **leve** (falta una pregunta de aclaración, categoría distinta) resta calidad pero no bloquea.

Estructura:

```
src/index.ts      webhook: secreto, errores → 500 para que Telegram reintente
src/bot.ts        lógica de captura y comandos
src/db.ts         acceso a D1
src/telegram.ts   cliente de la Bot API
src/messages.ts   textos y formato de horas
src/ai/           prompt, esquema JSON, validador e intérprete (Workers AI)
evals/            casos de evaluación y calificador
migrations/       esquema SQL de D1
test/             pruebas con Vitest
docs/             especificación y decisiones
```

## Hoja de ruta

v0.1 captura silenciosa · v0.2 `/procesar` con IA + diccionario · v0.3 estados, prioridades, entrega ·
v0.4 resiliencia y límites de consumo · v0.5 recordatorios y voz · v1.0 validación integral.
