# Versiones de Ronda MD

Cada versión desplegada, con su commit, su versión en Cloudflare y las migraciones de D1 que requiere.
Para volver a una versión: `git checkout <commit>` y `npx wrangler versions deploy <versión-cloudflare>`
(o `npm run deploy` desde ese commit). Las migraciones solo agregan; una versión vieja funciona
sobre una base migrada más nueva, salvo lo indicado.

| Versión | Commit | Etiqueta | Versión Cloudflare | Migraciones | Notas |
|---|---|---|---|---|---|
| v0.2 (original) | — | — | `6c62e675` (2026-11-30) | 0001–0002 | Código rescatado del Worker en `5a346a0` |
| v0.2.1 | `8714c9f` | `v0.2.1` | `70c14933` | 0001–0002 | No perder notas, borradores interrumpidos |
| v0.2.2 | `59d8c1b` | `v0.2.2` | `fe0f9abb` | 0001–0002 | Modelo gpt-oss-120b (incluye `cec3bb1`) |
| v0.3 | `a679e45` | `v0.3` | `444e39a2` | 0001–0003 | Borrador en un solo mensaje, autorreparación del webhook |
| v0.3.1 | `b4fba21` | `v0.3.1` | `303b3c1b` | 0001–0003 | Versión estable validada (15 pruebas de aceptación) |
| v0.4 | `f9b2f13` | `v0.4` | `fccb294b` | 0001–0004 | Plazos, recordatorios y seguimiento |
| v0.4.1 | `5e00585` | `v0.4.1` | `fad85f28` | 0001–0005 | Corrige la gestión temporal: ver docs/v0.4-gestion-temporal.md §11 |
| v0.4.2 | `933a3ec` | `v0.4.2` | `e252513d` | 0001–0005 | UX 2.0, incremento 1: tablero y ficha (docs/ux-2.0.md) |
| v0.4.3 | `2f8e973` | `v0.4.3` | `ae89e98c` | 0001–0005 | UX 2.0, incremento 2: deshacer, editar en palabras, nota original |
| v0.5.0 | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 | Paciente / ingreso / cama, 📝 Anotar, egreso, corrección y reingreso, /vincular; sin prioridades (docs/v0.5-expediente.md) |
| v0.5.1 | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 (ampliada) | /procesar por piezas relacionadas, con frase, certeza y procedencia; /redactar solicitud con procedencia (docs/v0.5-expediente.md §5–5b, docs/v0.5-flujo-piezas.md) |
| v0.5.2 | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 (sin cambios) | Normalización de piezas, duplicados semánticos, referencias vagas con duda obligatoria, negaciones, contexto de varios días en la solicitud, redacción con IA verificada; evaluación de 24 escenarios × 5 (docs/v0.5-expediente.md §5d, docs/eval/v0.5.2/) |
| v0.5.3 | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 (sin cambios) | Integración de dba3a4e (Codex): evaluación con presupuesto y trazas, vínculo de paciente estable entre notas, timeout, lotes cancelados. Validación por cláusula sin sustituir certezas, identidad contrastada con pacientes registrados, medición del validador (docs/v0.5-expediente.md §5e, docs/eval/integracion-v0.5.3.md) |
| v0.5.4 (candidata anterior) | `2aa3e0b` | `v0.5.4-rc1` (propuesta, sin empujar) | **sin desplegar** | 0001–0006 (sin cambios) | Congelada para la evaluación real. Corrige la auditoría de Codex sobre 8d98bb0: valores de la nota conservados, verbo y destino de los encargos, contradicciones ⛔ que exigen elegir el campo, con traza en el historial. Identificador de evaluación `24d960a724f68782…` (docs/eval/candidata-v0.5.4.md, docs/v0.5-expediente.md §5f) |
| v0.5.5 (candidata anterior) | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 (sin cambios) | Corrige la auditoría de Codex sobre 2aa3e0b/4047cdd: valores aislados por paciente, con operador, unidad y momento; vigencia independiente y por paciente; trazas de decisión atómicas; negación coordinada, «posible egreso», clases de verbo más finas; evaluador que separa recuperación, fidelidad y seguridad. Identificador de evaluación `d5dd02fcf3a02759…` (docs/eval/candidata-v0.5.5.md, docs/v0.5-expediente.md §5g) |
| v0.5.6 (candidata anterior) | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 (sin cambios) | Corrige la auditoría de Codex sobre 273ed98: la cita y la redacción aisladas por paciente; cifras con respaldo en el texto de su paciente (dato, operador, unidad, momento, orden, vía); vigencia en todas las notas del paciente; negación término por término; solicitar ≠ tomar; trazas reparables. Identificador de evaluación `49a6c94af11687c3…` (docs/eval/candidata-v0.5.6.md, docs/v0.5-expediente.md §5h) |
| v0.5.7 (validador) | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 (sin cambios) | Cierra la ronda de correcciones del validador (auditoría de Codex sobre e6da128): etiquetas «C1» sin «:», cama reutilizada, valor asociado a su concepto, vía sin cita, verbos fuera de la tabla, vigencia en notas posteriores no citadas, «Usar la frase de la nota» repartida entre varias tareas. Identificador de evaluación `1a2338c7640c1bb6…` (docs/eval/candidata-v0.5.7.md, docs/v0.5-expediente.md §5i) |
| v0.6 (candidata) | (rama `claude/intelligent-mayer-2uoh2h`) | — | **sin desplegar** | 0001–0006 (sin cambios) | /ronda: resumen de la jornada (vencidas, próximas por hora anotada, por paciente y cama, en espera, generales) sobre las mismas tareas, sin IA, hora de Honduras, cama reutilizada sin herencia. Modelo reutilizable desde la Mini App (docs/v0.6-ronda.md, demostración en docs/demo/jornada-v0.6.md) |
| v0.6.1 | `1d91435` (código de `06359c2`; `main`) | `v0.6.1` (local, falta empujar) | `bdf1dfed` (2026-12-14) | 0001–0006 | Integra la Mini App de Codex (3fdf075) con /ronda v0.6. `MINI_APP_ENABLED=1`, origen `https://ronda-md.carlosmuricar.workers.dev`. /ronda siempre en el menú, /ic con la Mini App. 0006 aplicada en producción. Punto de restauración: versión `ae89e98c` (v0.4.3) y marcador D1 `00000114-00000000-00005141-6d228365233922afc86631728e3bb723`. Demostración en docs/demo/medicina-interna.md |
| v0.6.2 (F0) | `36bc6da` | `v0.6.2` (propuesta, sin empujar) | `3115273c-017f-4bbc-85c2-488844ae41cc` (2026-12-14 23:35 UTC) | 0001–0006 (sin cambios) | Identificación inequívoca de tareas sin vincular en todas las vistas del bot, recorte de /ronda por tareas completas (incluidas las de varias líneas), editMessage sin recorte silencioso, todas las tareas con botón (páginas de 30). Sin mover vencidas ni archivar (docs/investigacion-ux/F0.md). Desplegado desde un árbol limpio en `36bc6da`, mismos bindings, variables, secreto, crons y cola que v0.6.1. Punto de restauración: versión `bdf1dfed-9804-430e-8498-5c035224a0da` (v0.6.1, `npx wrangler versions deploy bdf1dfed-9804-430e-8498-5c035224a0da@100`); D1 sin cambios, marcador `0000011b-00000008-00005141-7d1aff4279b8efc06f659b3a28971f7c` |
| v0.7.0 (F1) | `e5f68e7` (rama `claude/relaxed-fermi-3x5gzo`) | `v0.7.0` (propuesta, sin empujar) | `95ddc623-ac3c-41e4-860a-f0952f0fc74d` (2026-12-15 00:29 UTC) | 0001–0006 (sin cambios) | Experiencia nativa de Telegram: /ronda D3-A (botones con hora y total de abiertas por paciente), /pacientes como censo D3-B, /ronda 1 abre la ficha rápida con resultados, evolución, indicaciones, pendientes y 📝 Anotar; navegación editando el mensaje, HTML con escape central, próximas en una ventana de 120 min que cruza la medianoche (3 completas + contador), día de internación solo con fechas calendario válidas. Incluye `dbe14f5` y las correcciones de la revisión de Codex. Sin IA, sin migraciones, sin tocar datos. Desplegado desde un árbol limpio; mismos bindings, variables, secreto, crons y cola que v0.6.2. Reversión: variable `RONDA_UI=anterior` (vuelven /ronda y /pacientes de v0.6.2), comandos `/ronda_anterior` y `/pacientes_anterior` siempre disponibles, o `npx wrangler versions deploy 3115273c-017f-4bbc-85c2-488844ae41cc@100` (v0.6.2). D1 sin cambios, marcador `0000011b-00000008-00005141-7d1aff4279b8efc06f659b3a28971f7c` |
| Pase oral (PR 7) | `83a8bf1` (rama `codex/pase-oral`, sobre v0.7.0) | — | `28efdf10-e4bf-461b-ac42-d37dd18fd9cf` (2026-12-16) | 0001–0006 | Presentación oral y seguimiento por ingreso en Telegram (Codex). Punto de restauración de v0.7.1 |
| v0.7.1 | `7458368` (en `main` desde el 18-12; sobre `83a8bf1`) | — | `aa121d4f-769b-47d1-bf50-06ea3fe8f295` (2026-12-18) | 0001–0006 (sin cambios) | Consultas en lotes por el límite de 100 parámetros de D1; vencida en espera sigue vencida; notas «sin tareas» visibles y devolvibles a /bandeja; el cron recupera notas de lotes fallidos; /rotacion exporta (Markdown + JSON) y borra los datos del chat. Hecho por Codex (gpt-6.2-sol) con revisión de Claude; detalle en `docs/auditoria-producto-2026-12.md` §7c |
| v0.7.2 | `10ac4ce` (`main`) | `v0.7.2` | `949a1615-d574-4ed3-a10b-65cfc10571e3` (2026-12-18) | 0001–0006 (sin cambios) | Ayuda corta ordenada por momento del día: pacientes, pase (con Presentar en el pase), después del pase, documentos, avisos y cierres (/rotacion). Sin /ronda_anterior ni /pacientes_anterior en la ayuda (los comandos siguen). /ic aparece solo con la Mini App activa. Restauración: `aa121d4f` (v0.7.1) |

Volver de v0.4.1 a v0.4 sobre una base con 0005: funciona (las columnas nuevas se ignoran), pero el
índice `reminders_once` ya no cuenta los avisos fallidos, así que la v0.4 podría reprogramar una
vencida fallida al editar la tarea.

## Etiquetas y ramas

Desde el 18-12-2026 las etiquetas están publicadas en GitHub:

- **Versiones desplegadas:** `v0.2.1`, `v0.2.2`, `v0.3`, `v0.3.1`, `v0.4`, `v0.4.1`, `v0.4.2`, `v0.4.3`, `v0.6.1`, `v0.6.2` (F0), `v0.7.0` (F1) y `v0.7.1`. Para volver a una: `git checkout v0.7.0`.
- **Ramas archivadas:** cada rama de trabajo anterior quedó como `archivo/<rama>`, por ejemplo `archivo/codex/pase-oral`, y la rama se borró. Para recuperarla: `git switch -c <rama> archivo/<rama>`. Las únicas que no están en `main`:
  - `archivo/feat/core-v0`: prototipo de octubre, PR #1 cerrado.
  - `archivo/claude/determined-euler-o4b6sx`: historia v0.1–v0.2, cuyo contenido útil está en `docs/historico/`.
  - `archivo/claude/zen-rubin-trda3v`: memoria inicial, reemplazada por el PR #6.
  - `archivo/fix/v0.6.2-confiabilidad`: los mismos arreglos de v0.7.1 aplicados sobre v0.6.1, ya superados.
- **Regla de trabajo:** `main` es siempre lo que corre en producción. Cada cambio va en una rama, se fusiona en `main` y se despliega desde `main`.

## Puntos de restauración de D1

- Al desplegar v0.6.2 (2026-12-14, sin migraciones): bookmark
  `0000011b-00000008-00005141-7d1aff4279b8efc06f659b3a28971f7c`.
- Antes de la migración 0005 (v0.4.1, 2026-12-07): bookmark
  `000000c7-00000026-0000513a-f6faef58537027cbf9dba09df458069a`
  (`npx wrangler d1 time-travel restore ronda-md --bookmark=<bookmark>`; D1 los conserva 30 días).

## Pendientes técnicos

- **Ediciones largas fuera de `show()`** (observado por Codex al revisar v0.6.2). Desde v0.6.2,
  `editMessage` rechaza un texto de más de 4096 caracteres en lugar de cortarlo. `show()` (bot.ts)
  recupera ese caso enviando mensajes nuevos, pero hay llamadas directas a `editMessage` que no pasan
  por `show()`: `process.ts` (cabecera y vista del borrador, ítem procesado), `bot.ts` (edición de
  ítems, elección de paciente, cierre de un recordatorio). `patientFlow.ts` tiene su propio `show()` con el mismo respaldo. Varias ignoran el error
  con `.catch(() => undefined)`, así que un texto demasiado largo dejaría el mensaje anterior sin
  actualizar. Revisar después, fuera del alcance de v0.6.2.
