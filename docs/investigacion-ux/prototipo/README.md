# Prototipo D3 en Telegram (bot de prueba)

Este prototipo sirve para probar D3 en el iPhone antes de implementar F1. Es un bot **independiente** de Ronda MD y trabaja solo con datos ficticios en memoria.

- No usa D1, Workers AI, la Mini App, un servidor ni un webhook.
- Usa las mismas vistas que generaron las pantallas y los payloads de `../chat-d3/` (`vistas.mjs`) y navega editando los mensajes.

## Por qué así

| Opción | Costo y cambios | Por qué sí o no |
|---|---|---|
| **Script local con long polling (este)** | Ninguno: el bot de @BotFather es gratis y no se crea infraestructura | Lo más simple. Ronda MD no se toca y el token del bot de prueba se queda en tu computadora |
| Worker aparte en Cloudflare | Gratis en el plan actual, pero es un recurso nuevo, con webhook y secreto | Solo sirve si el bot tiene que funcionar con la computadora apagada. Requiere tu aprobación |
| Reusar el bot ronda-md | — | Descartado: mezclaría el prototipo con el bot clínico real |

## Cómo correrlo

1. En Telegram, abrí @BotFather y mandá `/newbot`. Elegí un nombre (p. ej., «Ronda prototipo») y un usuario terminado en `bot`. Copiá el token. **No uses el token de Ronda MD.**
2. Tu id numérico de Telegram es el mismo que figura como `ALLOWED_USER_ID` en `wrangler.toml`.
3. Instalá Node 18 o posterior. No hace falta `npm install`.
4. Desde la raíz del repositorio, en la rama `claude/relaxed-fermi-3x5gzo`, corré:
   ```sh
   cd docs/investigacion-ux/prototipo
   PROTO_BOT_TOKEN='<token del bot de prueba>' PROTO_USER_ID='<tu id>' node bot.mjs
   ```
5. Abrí el bot nuevo en el iPhone y mandá `/start`. El bot funciona mientras el script esté corriendo (Ctrl+C lo detiene) y todo vuelve a cero al reiniciarlo.

### Salvaguardas

- **Nunca configura ni borra un webhook.** Si por error usás un token con webhook activo, como el de producción, Telegram responde 409 a `getUpdates` y el script se detiene sin cambiar nada.
- Solo contesta a `PROTO_USER_ID`.

## Qué probar

| Comando o botón | Qué cubre |
|---|---|
| `/ronda` | D3-A (jornada primero) |
| `/pacientes` | D3-B (censo primero, futura /pacientes) |
| `🛏 1 JRM (5)` | Ficha |
| `🧪 Resultados`, `💊 Indicaciones`, `📈 Evolución` (◀ ▶ por día), `📋 Pendientes` | Subpantallas de la ficha |
| Una tarea → `✓ Hecha` | Regreso a la vista de origen con «✅ Hecha 11:45: …» y `↩ Deshacer` |
| `📝 Anotar` en la ficha, `➕ Pendiente` en Pendientes | Captura con force_reply: respondé al mensaje |
| `📝 Anotar`, luego `/egreso 1`, luego responder | La captura se rechaza porque el ingreso ya no está activo; el texto se devuelve y no pasa a la cama |
| Texto suelto | Nota sin procesar (sin IA) |
| `/aviso` | Interrupción: un recordatorio debajo del tablero |
| `/escenario 10`, `42`, `60`, `X` | Volúmenes. X: 12 pacientes, todo vinculado, 11 acciones en las próximas 2 h |

### Preguntas que solo responde el iPhone

1. Con 42 abiertas, ¿D3-A entra en una pantalla? (Simulado: 0,98.)
2. Al llegar un tablero más alto que la pantalla (60 o X), ¿dónde deja Telegram la vista?
3. Al editar en el lugar (ficha → Resultados → volver), ¿la posición se mantiene arriba, abajo o salta?
4. Con X, ¿qué se pierde de vista y cuál de las opciones de D3.md §7 preferís?
5. ¿Los botones de 4 por fila («10 BCS (5)») se leen y se tocan bien?

## Prueba sin red

```sh
node prueba.mjs
```

Simula la API de Telegram y recorre todos los botones alcanzables en los cuatro escenarios (1294 vistas). Verifica el formato, el escape, la longitud y `callback_data`, además de los flujos de ✓ Hecha y deshacer, en espera, la captura válida, la captura rechazada por egreso, la nota suelta y el usuario no autorizado.

## Límites

- El reloj está fijo en lun 14/12 11:45: los avisos no llegan solos, se simulan con `/aviso`.
- Los datos son de ejemplo y se pierden al detener el script.
- `📱 Mini App` muestra solo un aviso.
