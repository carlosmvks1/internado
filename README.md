# Ronda MD

Sistema personal de gestión del trabajo clínico durante el internado rotatorio.
**Función central:** transformar anotaciones desordenadas en una lista de trabajo organizada, sin interrumpir el pase de visita.

- Interfaz: bot privado de Telegram (iPhone).
- Infraestructura: Cloudflare Workers + D1 (plan gratuito, US$0). No depende de ninguna computadora encendida.
- IA: solo bajo demanda (`/procesar`, v0.2) y siempre con confirmación humana.

> ⚠️ Desarrollo con **datos ficticios**. Telegram y Cloudflare son servicios externos; antes de cualquier uso
> asistencial real se requiere verificar la autorización institucional. Ver [docs/spec-v0.2.md](docs/spec-v0.2.md) §8.

## Estado: v0.2 · procesamiento con IA y lista de trabajo

| Comando | Función |
|---|---|
| texto libre | Se guarda en la bandeja tal cual. Confirmación: reacción 👍 **después** de guardar. |
| `/pase` | Abrir jornada. |
| `/bandeja` | Ver notas guardadas sin procesar. |
| `/procesar` | La IA convierte las notas en un borrador; cada tarea: ✓ Confirmar · ✏️ Editar · ✗ Descartar. |
| `/pendientes` | Lista de trabajo por prioridad; cada tarea: ✓ Hecha · ⏸ En espera · ↩ Reabrir · ✏️ Editar. |
| `/espera` | Tareas en espera. |
| `/cerrar` | Cerrar jornada. Las notas no se borran. |
| `/ayuda` | Ayuda. |

Garantías:
- Ninguna nota se pierde: se guarda antes del 👍; si la IA falla, vuelve a la bandeja sin marcarse procesada;
  si la IA no la interpreta, vuelve a la bandeja.
- Las notas escritas durante un procesamiento quedan para el siguiente.
- La IA solo propone. "Confirmar todo" excluye las tareas con dudas o alertas.
- Sin duplicados: un procesamiento activo a la vez; confirmar varias veces crea una sola tarea.
- Cada tarea queda vinculada a sus notas originales; cada cambio de estado o prioridad queda en un historial.
- Prioridad sugerida por reglas explícitas (no por la IA), corregible: plazo con hora o dependencia → P2,
  académico → P4, "urgente" → P1, resto → P3. P0 nunca se asigna sola.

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
EVAL_SET=dev npm run eval      # modelo real; requiere CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN
EVAL_SET=holdout npm run eval  # validación con casos inéditos (ver evals/README.md)
```

### Evaluaciones de IA

`evals/dev/` y `evals/holdout/` contienen pases ficticios con el resultado esperado. Un fallo **crítico** bloquea la versión:
tarea perdida, tarea inventada, acción negada registrada, hora o estado incorrectos, nota sin interpretar.
Un fallo **leve** (falta una pregunta de aclaración, categoría distinta) resta calidad pero no bloquea.

Estructura:

```
src/index.ts      webhook: secreto, errores → 500 para que Telegram reintente
src/bot.ts        lógica de captura y comandos
src/db.ts         acceso a D1
src/telegram.ts   cliente de la Bot API
src/messages.ts   textos y formato de horas
src/process.ts    /procesar: cola, borrador, confirmaciones
src/views.ts      textos y botones de borrador y tareas
src/priority.ts   prioridad por reglas y lectura de plazos
src/ai/           prompt, esquema JSON, validador e intérprete (Workers AI)
evals/dev/        casos para ajustar el prompt
evals/holdout/    casos inéditos para validar (no se ajusta el prompt con ellos)
migrations/       esquema SQL de D1
test/             pruebas con Vitest
docs/             especificación y decisiones
```

## Hoja de ruta

v0.1 captura silenciosa · v0.2 `/procesar` con IA + diccionario · v0.3 estados, prioridades, entrega ·
v0.4 resiliencia y límites de consumo · v0.5 recordatorios y voz · v1.0 validación integral.
