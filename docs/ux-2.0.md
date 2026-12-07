# UX 2.0 — Plan de implementación

Estado: **aprobada** con las 5 decisiones de §7. Incrementos 1 (v0.4.2) y 2 (v0.4.3): **implementados**. Referencia oficial de diseño para la próxima etapa.
Base: v0.4.1 (`5e00585`, desplegada como `fad85f28`).

Principio rector: la interfaz se organiza según lo que el usuario necesita hacer, no según las tablas.
Ante la duda, gana la opción más simple que el usuario entienda sin explicación.

---

## 1. Lo que hay hoy (inspección)

| Pieza | Hoy | Problema para el usuario |
|---|---|---|
| `/pendientes` (`views.ts` `taskListView`) | Una lista agrupada por P0…P4, un botón por fila, todas las tareas | Códigos P2/P3 sin significado; listas largas; un botón por fila obliga a desplazarse |
| Detalle (`taskText` / `taskKeyboard`) | Se abre como **mensaje nuevo**; tras ✓ Hecha queda en la ficha | Los mensajes se acumulan; no vuelve a la lista; la lista vieja queda desactualizada |
| Editar (`editKeyboard`) | Fila de estados + fila P0 P1 P2 P3 P4 | Memorización de códigos; el estado se cambia en dos lugares |
| `/espera`, hechas (`l:d`) | Listas sueltas, cada una un mensaje nuevo | Sin navegación entre vistas |
| `/bandeja` | Todas las notas completas | Larga en jornadas con muchas notas |
| `/start` | Muestra la ayuda | No hay una pantalla de inicio |
| Avisos (`reminders.ts` `reminderView`) | «⏰ En 15 min · Cama 1 · acción» + «⏰ +15 min» | El paciente y la acción van en una línea; «⏰ +15» se puede confundir con un cambio de plazo |
| Borrador (`draftView`) | Ya está agrupado por cama, con ⚠️ y revisión humana | Muestra «P1», «P4» |
| Captura | Texto → 👍 | Funciona bien: no se toca |

Restricciones que **no** cambian:
- el motor de recordatorios (programación, envío, reintentos y unión de avisos);
- la captura de notas;
- la IA;
- las migraciones: **UX 2.0 no necesita cambios en la base de datos**.

## 2. Restricciones reales de Telegram y cómo las resolvemos

| Restricción | Consecuencia en el diseño |
|---|---|
| `callback_data` ≤ 64 bytes | Navegación sin estado guardado: cada botón lleva vista y página, p. ej. `t:h:123:a2` = marcar hecha la tarea 123 y volver a «Hacer ahora», página 2. Para «Por cama» basta el id de una tarea de esa cama (la cama es la de esa tarea). No hace falta una tabla nueva |
| En el teléfono, el texto de un botón se corta (en dos columnas se leen unos 18 caracteres) | El botón lleva número + nombre corto (≤ 16 caracteres, cortado con «…»); la descripción completa va en el cuerpo del mensaje |
| Los avisos emergentes (`answerCallbackQuery`) tienen ≤ 200 caracteres y **no admiten botones** | «Deshacer» va como botón en el tablero, no en el aviso emergente |
| Solo se pueden editar los mensajes propios, y solo dentro de las 48 h | Toda la navegación edita **un solo mensaje**. Si la edición falla (mensaje viejo o borrado), se manda uno nuevo |
| `editMessageText` falla con «message is not modified» si nada cambió | Ese error se ignora (p. ej. al tocar 🔄 sin cambios) |
| Texto plano, sin Markdown ni HTML (hoy no usamos `parse_mode`) | La jerarquía se arma con el orden de las líneas, líneas en blanco y un único emoji por estado. Así no hace falta escapar texto clínico, que puede traer `*`, `_` o `<` |
| El teclado de respuesta fijo (`ReplyKeyboardMarkup`) manda texto | **No se usa**: ese texto se guardaría como nota. La navegación va con botones del mensaje, `/inicio` y el menú de comandos |
| Mensajes de ≤ 4096 caracteres | 6 tareas × 2–3 líneas entran sin problema; la bandeja se compacta a una línea por nota |

## 3. Navegación

```
            /inicio  /start
                 │
            🏠 INICIO ──────────────┬───────────────┬──────────────┐
   ┌───────────┬─┴──────────┬───────┴─────┐         │              │
⚡ Hacer ahora  📋 Todas   🛏 Por cama  ⏸ En espera  📥 Notas   ✅ Completadas · 🔚 Cerrar jornada
   └───────────┴─────┬──────┴──────┬──────┘
                 TABLERO (6 por página)     ← el mismo componente para las cinco vistas de tareas
                     │ tocar número
                   FICHA ── ✓ Hecha / ⏸ En espera ──► vuelve al TABLERO actualizado + ↩ Deshacer
                     ├─ 🕐 Cambiar plazo (pide la hora respondiendo al mensaje, como hoy)
                     ├─ ✏️ Editar tarea
                     └─ 📝 Nota original
```

- **Un mensaje vivo**: inicio, tablero, ficha y edición se reemplazan en el mismo mensaje. Los comandos
  (`/pendientes`, `/espera`, `/bandeja`, `/inicio`) abren un mensaje nuevo con su vista.
- **Siempre hay una salida**: la última fila de cada pantalla es `⬅ Volver` y/o `🏠 Inicio`.
- **Máximo dos toques** desde el tablero: número → ✓ Hecha.

## 4. Maquetas

Notación: `[ texto ]` es un botón; los botones de una misma línea forman una fila. Todo es texto plano.

### 4.1 Inicio

```
🏠 Ronda MD · lunes 07/12
🟢 Jornada abierta desde 07:02

Requieren atención
🔴 2 vencidas · ⏰ 1 vence antes de 2 h · ❗ 1 urgente

1. Cama 1 · Reclamar hemograma — 🔴 venció 06:30
2. Cama 2 · Conseguir ECG — ⏰ antes de 09:30
3. Cama 5 · Interconsulta a Cardiología — ❗ urgente

📋 12 pendientes · ⏸ 2 en espera · 📥 3 notas sin procesar · ✅ 5 hechas hoy

[ ⚡ Hacer ahora (4) ]  [ 📋 Todas (14) ]
[ 🛏 Por cama ]         [ ⏸ En espera (2) ]
[ 📥 Notas (3) ]        [ 🤖 Procesar notas ]
[ ✅ Completadas ]      [ 🔚 Cerrar jornada ]
```
- Sin jornada abierta: `⚪ Sin jornada abierta. Igual podés anotar: cada mensaje se guarda.` y el botón `[ ▶️ Abrir jornada ]` en lugar de «Cerrar jornada».
- Sin nada urgente: `✅ Nada urgente ahora.` y la vista previa muestra las 3 primeras de «Todas».
- `🤖 Procesar notas` solo aparece si hay notas sin procesar; si no hay, «📥 Notas» ocupa la fila sola.
- Las cifras de la línea de estado son exactamente las que se ven al entrar en cada vista.

### 4.2 Tablero (las cinco vistas comparten el mismo componente)

```
⚡ Hacer ahora · 4 de 14 tareas

1. Cama 1 · Reclamar hemograma
   🔴 Vencida · era antes de las 06:30
2. Cama 2 · Conseguir ECG
   ⏰ antes de las 09:30 (en 40 min)
3. Cama 5 · Interconsulta a Cardiología
   ❗ Urgente
4. Cama 3 · Revisar creatinina
   🚨 Comunicar ya al equipo

Tocá un número para ver la tarea.

[ 1 · Reclamar hemog… ]  [ 2 · Conseguir ECG ]
[ 3 · Interconsulta… ]   [ 4 · Revisar creat… ]
[ 📋 Ver todas (14) ]    [ 🏠 Inicio ]
```

Con más de 6 tareas («Todas», página 1 de 3):
```
📋 Todas las tareas · 14 (página 1 de 3)
…6 tareas…
[ 1 · … ]  [ 2 · … ]
[ 3 · … ]  [ 4 · … ]
[ 5 · … ]  [ 6 · … ]
[ ◀ ]  [ 1 / 3 ]  [ ▶ ]
[ 🏠 Inicio ]  [ 🔄 Actualizar ]
```
- Línea 1: cama · acción **completa**. Línea 2 solo si hay algo que destacar (si no hay, la tarea ocupa una línea):
  `🔴 Vencida · era…`, `⏰ antes de las HH:MM (en N min)` / `· mañana`, `🚨 Comunicar ya al equipo` (P0),
  `❗ Urgente` (P1), `⏸ En espera · 🔔 07/12 07:00 (mañana)`, `⛓ Después de: …`.
  **P2, P3 y P4 no se muestran nunca.**
- Numeración continua entre páginas (la página 2 empieza en 7). `◀`/`▶` se desactivan en los extremos; el botón del medio no hace nada.
- Orden (el mismo en todas las vistas):
  1. vencidas (la más antigua primero);
  2. 🚨 y ❗;
  3. con plazo (la más próxima primero);
  4. el resto por antigüedad;
  5. al final, ⏸ en espera.
- **📋 Todas** = pendientes + en espera. Nunca oculta una pendiente. Las demás vistas indican «N de M» y ofrecen `📋 Ver todas`.
- **⚡ Hacer ahora** = pendientes que cumplen al menos una condición: vencidas, vencen en ≤ 2 h, 🚨 o ❗. Si está vacía:
  `✅ Nada urgente. Tenés 14 tareas en total.` + `[ 📋 Ver todas (14) ]`.
- **🛏 Por cama**: primero una lista de camas (botones de 2 columnas `🛏 Cama 1 (3)`, orden numérico, «Sin cama» al final). Al tocar una, se abre el tablero de esa cama.
- **⏸ En espera**: el mismo tablero, con el seguimiento en la línea 2.
- **✅ Completadas**: las últimas 20 hechas (de la más reciente a la más vieja). Su ficha ofrece `↩ Reabrir`.

### 4.3 Ficha

```
🛏 Cama 1
Reclamar hemograma

Estado: Pendiente
Plazo: antes de las 10:30 · hoy (en 25 min)
❗ Urgente
⛓ Después de: Cama 1 · Tomar muestra

[ ✓ Hecha ]           [ ⏸ En espera ]
[ 🕐 Cambiar plazo ]  [ ✏️ Editar tarea ]
[ 📝 Nota original ]
[ ⬅ Volver ]          [ 🏠 Inicio ]
```
- Las líneas sin dato no aparecen (sin plazo → no hay línea «Plazo»).
- En espera: `Estado: En espera desde 08:10` y `🔔 Seguimiento: 07/12 07:00 (mañana)`, o `🔔 Sin seguimiento`.
  Los botones principales pasan a ser `[ ✓ Hecha ] [ ↩ Volver a pendiente ]`, y debajo `[ 🔔 Seguimiento… ]`, que abre las opciones 1 h / 2 h / 4 h / Próximas 7:00 / Quitar.
- Hecha: `Estado: ✅ Hecha a las 09:12` y `[ ↩ Reabrir ]`.
- **Extensibilidad «Ayudarme con esta tarea»** (no se implementa ahora): la ficha se arma como una lista de filas. La futura fila irá entre las secundarias y `⬅ Volver`. Se elegirá según `category`:
  - interconsulta → redactar la interconsulta;
  - documentación → evolución;
  - egreso → epicrisis.

  Hoy solo queda separada la función que arma las filas secundarias. No se agregan tablas, botones ocultos ni configuración.

### 4.4 Después de una acción: tablero actualizado con Deshacer

Tras `✓ Hecha`:
```
✓ Hecha: Cama 1 · Reclamar hemograma

⚡ Hacer ahora · 3 de 13 tareas
1. …
[ ↩ Deshacer ]
[ 1 · … ]  [ 2 · … ]
…
```
Tras `⏸ En espera`, la misma idea, con la pregunta de seguimiento en el mismo mensaje:
```
⏸ En espera: Cama 7 · Verificar ultrasonido
¿Te recuerdo revisarla?
[ 🔔 1 h ] [ 🔔 2 h ] [ 🔔 4 h ] [ 🔔 Próximas 7:00 ]
[ ↩ Deshacer ]
…tablero…
```
- La franja de arriba desaparece con la siguiente navegación. El emergente de Telegram confirma igual: «✓ Hecha».
- **Deshacer solo cuando es seguro**. El botón lleva el id del evento de estado (`u:<tarea>:<evento>`) y funciona si:
  1. el último cambio de estado de la tarea sigue siendo ese evento (nadie la cambió después);
  2. pasaron ≤ 15 min.

  Si no, el emergente dice «Ya no se puede deshacer; abrí la tarea para cambiarla» y la franja desaparece.
- Deshacer vuelve el estado anterior con `changeTask`. Los avisos ya enviados no se repiten. Un seguimiento cancelado no vuelve solo: al deshacer hacia «en espera» se vuelve a ofrecer.
- Deshacer «Hecha» con el plazo ya vencido hace que llegue la 🔴 Vencida, igual que al reabrir: la tarea está realmente vencida.

### 4.5 Editar tarea

```
✏️ Editar · Cama 1 · Reclamar hemograma

Tocá lo que querés cambiar.

[ ✏️ Acción ]  [ 🛏 Cama ]
Prioridad:
[ 🚨 Comunicar ya ] [ ❗ Urgente ]
[ • Normal ]        [ Baja ]
[ ⬅ Listo ]
```
- Normal = P2/P3. Tocar «Normal» en una tarea que ya es P2 o P3 no hace nada, así no se pierde el orden interno. Urgente = P1, Comunicar ya = P0 (nunca automática), Baja = P4.
- El estado ya no se cambia aquí: se cambia con las acciones de la ficha. Así hay un solo lugar para cada cosa.
- Acción, cama y plazo se cambian respondiendo al mensaje, como hoy.

### 4.6 Nota original

```
📝 Nota original de: Cama 1 · Reclamar hemograma

07:05 — «Cama 1: reclamar hemograma antes de las 10:30, urge»

[ ⬅ Volver a la tarea ]
```

### 4.7 Notas (bandeja compacta)

```
📥 3 notas sin procesar

07:05 Cama 1: reclamar hemograma antes de las 10:30, u…
07:11 Cama 2: ECG antes 9:30
07:20 Cama 7 verificar si ya hicieron el US
🔒 2 notas más en el procesamiento actual.

[ 🤖 Procesar 3 notas ]
[ 🏠 Inicio ]
```
Una línea por nota, cortada a unos 60 caracteres. El texto completo se ve en el borrador y en «Nota original».

### 4.8 Borrador de IA

Se mantiene el diseño de v0.3.1: un mensaje, agrupado por cama, ⚠️ para revisar, tocar el número para quitar o poner, `✏️ Corregir`, `➕ Agregar N`.
Cambios:
- `P1`/`P4` → `❗ urgente` / se omite;
- una línea en blanco entre camas;
- `🛏` delante de cada cama;
- `🏠 Inicio` en el resumen final.

### 4.9 Recordatorios

```
⏰ Vence en 15 min
Reclamar hemograma
🛏 Cama 1 · plazo: antes de las 10:30 (hoy)

[ ✓ Hecha ]  [ 🕐 Cambiar plazo ]
[ 🔔 Avisar +15 min ]  [ 🔔 Avisar +1 h ]
[ 📄 Ver tarea ]
```
```
🔴 Venció hace 5 min
Reclamar hemograma
🛏 Cama 1 · plazo: antes de las 10:30 (hoy)
(aviso pospuesto)
```
```
🔔 Seguimiento
Verificar ultrasonido
🛏 Cama 7 · en espera desde 08:10

[ ✓ Hecha ]  [ ↩ Volver a pendiente ]
[ 🔔 Avisar +1 h ]  [ 🔔 Avisar +4 h ]
```
- Tres líneas fijas: qué pasa, qué hay que hacer, quién y cuándo.
- «Avisar +…» (posponer el aviso) va en una fila separada de «Cambiar plazo».
- Al posponer, el mensaje queda: `🔔 Te aviso de nuevo el 07/12 10:30 (hoy). El plazo no cambió: antes de las 10:30.`
- Solo cambian el texto y las etiquetas. Los `callback_data` (`r:h`, `r:z`, `r:e`) y el motor siguen iguales; «Ver tarea» abre la ficha en un mensaje nuevo, porque el aviso no es el mensaje vivo.

### 4.10 Comandos (todos se mantienen)

| Comando | UX 2.0 |
|---|---|
| `/inicio` (nuevo), `/start` | Inicio. Hoy `/start` muestra la ayuda: **decisión 1** |
| `/pendientes` | Tablero «📋 Todas» |
| `/espera` | Tablero «⏸ En espera» |
| `/bandeja` | Notas (compacta) |
| `/pase`, `/procesar`, `/cerrar`, `/ayuda` | Igual; la respuesta suma `[ 🏠 Inicio ]` |

«Cerrar jornada» desde Inicio pide confirmación solo si quedan notas sin procesar («Quedan 3 notas sin procesar. ¿Cerrar igual? [ Cerrar ] [ Cancelar ]»). `/cerrar` funciona igual que hoy.

## 5. Plan incremental

Cada incremento se despliega solo, conserva las 62 pruebas y suma las suyas. Ninguno migra la base de datos.

| # | Versión | Contenido | Archivos |
|---|---|---|---|
| 1 | v0.4.2 «rediseño de pendientes» | Tablero (6 por página, 2 columnas, etiquetas explícitas, sin códigos P, orden por atención), ficha en el mismo mensaje con ⬅ Volver, regreso al tablero tras ✓ Hecha / ⏸ En espera, `/pendientes` y `/espera` con el tablero nuevo | `views.ts` (nuevo `board.ts` si `views.ts` crece demasiado), `bot.ts` |
| 2 | v0.4.3 | ↩ Deshacer seguro y franja de seguimiento tras «En espera»; Editar con prioridad en palabras; 📝 Nota original | `bot.ts`, `views.ts`, `db.ts` (una consulta: último evento de estado) |
| 3 | v0.4.4 | Inicio (`/inicio`, `/start`), ⚡ Hacer ahora, 🛏 Por cama, ✅ Completadas, 📥 Notas compacta, cerrar jornada con confirmación, menú de comandos | `bot.ts`, `views.ts`, `messages.ts`, `index.ts` (menú) |
| 4 | v0.5.0 «UX 2.0» | Textos de recordatorios y botones «Avisar +…», «Ver tarea», borrador sin códigos, ayuda reescrita, documentación | `reminders.ts` (solo `reminderView`), `bot.ts` (texto al posponer), `views.ts`, `messages.ts` |

El incremento 1 ya resuelve el problema principal (encontrar y cerrar tareas rápido). Si en uso real resulta suficiente, los siguientes se pueden reordenar.

Sobre las 62 pruebas actuales: sus escenarios no cambian. Algunas comparan textos o etiquetas que este rediseño reemplaza a propósito. En esos casos se actualiza **solo el texto esperado**, como en la v0.4.1, y se detalla en el informe de cada incremento:
- A11 (formato de `/pendientes`), A12 (botones de la ficha en espera) y E5d (línea de seguimiento de la ficha): incremento 1;
- A5, A13, E1a, E1c, E3d, E5c y E6b (texto de los avisos): incremento 4.

## 6. Criterios de aceptación (serán pruebas automáticas `test/ui.test.ts`)

**Tablero**
- U1 · Con 14 tareas, «Todas» muestra 6 por página, 3 páginas, numeración 1–6 / 7–12 / 13–14, y ◀ ▶ llevan a la página correcta.
- U2 · Los botones de tareas van en filas de 2, cada uno con «N · nombre» de ≤ 18 caracteres. El cuerpo tiene la acción completa.
- U3 · Ningún texto del tablero, la ficha, el inicio ni el borrador contiene `P0`…`P4`. P0 se ve como «🚨 Comunicar ya al equipo» y P1 como «❗ Urgente».
- U4 · Una vencida aparece primero con «🔴 Vencida», y una con plazo hoy muestra hora y minutos restantes.
- U5 · «Todas» incluye todas las pendientes y en espera; el total del encabezado coincide con la base de datos.
- U6 · «Hacer ahora» incluye vencidas, con plazo ≤ 2 h, P0 y P1, y nada más. Vacía, ofrece «Ver todas (N)».
- U7 · Cada `callback_data` generado mide ≤ 64 bytes, aun con ids de 7 dígitos.

**Ficha y acciones**
- U8 · **Dos toques**: desde el tablero, tocar el número y después ✓ Hecha deja la tarea hecha, edita **el mismo mensaje** con el tablero actualizado (sin esa tarea) y no envía mensajes nuevos.
- U9 · ⏸ En espera vuelve al tablero con la franja de seguimiento; 🔔 1 h programa el seguimiento y confirma con fecha y hora.
- U10 · ↩ Deshacer dentro de 15 min devuelve el estado anterior y reprograma los avisos sin repetir los ya enviados. Si la tarea cambió después o pasaron más de 15 min, no hace nada y lo explica.
- U11 · ⬅ Volver desde la ficha regresa a la misma vista y página. Si la página ya no existe, va a la última.
- U12 · Editar cambia la prioridad con palabras; «Normal» sobre una P2 no la convierte en P3.
- U13 · 📝 Nota original muestra la hora y el texto de cada nota de origen, y ⬅ vuelve a la ficha.
- U14 · Un botón de un mensaje viejo que no se puede editar abre la vista en un mensaje nuevo, sin errores.

**Inicio y otras vistas**
- U15 · El inicio muestra el estado de la jornada, los contadores de atención, ≤ 3 tareas de vista previa y los accesos. Sus cifras coinciden con las de cada vista.
- U16 · «Por cama» agrupa por cama en orden numérico, con «Sin cama» al final, y al tocar una abre su tablero.
- U17 · La bandeja compacta muestra una línea por nota (≤ 60 caracteres + «…») y el botón para procesar.
- U18 · Cerrar jornada con notas sin procesar pide confirmación; sin notas, cierra directo.
- U19 · Todos los comandos existentes siguen respondiendo, y `/inicio` y `/start` abren el inicio.
- U20 · Una nota de texto sigue guardándose con 👍 desde cualquier pantalla (la captura no depende de menús).

**Recordatorios y borrador**
- U21 · Los avisos muestran en líneas separadas qué pasa, la acción y «🛏 cama · plazo», con botones «🔔 Avisar +15 min» y «🔔 Avisar +1 h» separados de «🕐 Cambiar plazo».
- U22 · Posponer confirma que el plazo no cambió, con fecha y hora.
- U23 · El borrador no muestra códigos P y sigue agrupado por cama, con revisión ⚠️.

**Sin regresiones**
- Siguen pasando las 62 pruebas, con los ajustes de texto que se informan.
- No hay migraciones.
- El motor de recordatorios no cambia: `dispatchReminders`, `syncReminders`, `snooze` y `setFollowup` quedan iguales.

## 7. Decisiones que necesito

1. **`/start` abre el Inicio** (con «ℹ️ /ayuda» al pie) en lugar de la ayuda. *Recomendado.*
2. **«Hacer ahora» = vencidas, vencen en ≤ 2 h, 🚨 o ❗.** ¿2 h está bien para tu ritmo de sala?
3. **Deshacer durante 15 min.**
4. **Nombre corto del botón = las primeras letras de la acción** («Reclamar hemog…»), sin IA. Es predecible y no cuesta nada. Si en uso resulta poco reconocible, el siguiente paso sería quitar verbos comunes («reclamar», «revisar») antes de cortar.
5. **Versiones**: v0.4.2 → v0.4.3 → v0.4.4 → v0.5.0, con un despliegue (y tu validación) por incremento.

## 8. Fuera de alcance

- «Ayudarme con esta tarea» y cualquier asistencia clínica: solo se deja el lugar previsto en la ficha.
- `/entrega`, notas de voz, gestión de pacientes.
- Cambios en la IA, en la base de datos o en el motor de recordatorios.

## 9. Registro de implementación

### v0.4.2 — tablero y ficha (incremento 1)
- `src/board.ts` (nuevo): tablero, orden por atención, ficha y franjas. Son funciones puras.
- `src/bot.ts`:
  - `showBoard` y `show` (editan el mensaje vivo; si no se puede, mandan uno nuevo);
  - callbacks `v:<vista>:<página>` y `t:<op>:<id>:<arg>:<ref>`;
  - los botones viejos (`t:h:<id>`, `t:v:<id>`, `l:p`, `l:d`) siguen funcionando.
- `src/views.ts`: se quitaron `taskText`, `taskKeyboard` y `taskListView`. `editKeyboard` acepta la referencia de vuelta.
- Se adelantó la franja de seguimiento tras «⏸ En espera» (prevista para el incremento 2). Sin ella, pasar a espera perdía la pregunta de seguimiento que ya existía.
- Pendiente para el incremento 2: Deshacer, Editar con prioridad en palabras (el menú de edición todavía muestra P0–P4) y Nota original (la ficha todavía muestra la nota completa).
- Pruebas: 13 de interfaz nuevas (`test/ui.test.ts`). Se actualizó el texto esperado de A11, A12, A18 y E5d, por el formato del tablero. A18 no estaba en la lista prevista de §5.

### v0.4.3 — Deshacer, Editar, Nota original (incremento 2)
- **↩ Deshacer** en la franja, tras cualquier cambio de estado desde el tablero o la ficha (`t:u:<id>:<evento>:<ref>`).
  - Corre solo si el último cambio de estado de la tarea sigue siendo ese evento y pasaron ≤ 15 min (`UNDO_MS`). Si no, lo explica y no cambia nada.
  - Vuelve el estado con `changeTask`, así que los avisos se reprograman igual que al reabrir y los ya enviados no se repiten.
  - Lo deshecho no se puede volver a deshacer: no hay rehacer, para mantenerlo simple.
- **Editar tarea** (`taskEditView`):
  - Acción y Cama; la prioridad en palabras (🚨 Comunicar ya · ❗ Urgente · Normal · Baja).
  - «Normal» sobre una P2 o P3 no la cambia.
  - El estado ya no se edita ahí. El menú de las propuestas del borrador queda igual hasta el incremento 4.
- **📝 Nota original**: hora y texto de cada nota de origen. La ficha ya no repite la nota.
- `db.ts`: dos consultas de lectura (`lastStatusEvent`, `taskNotes`). Sin migración.
- Pruebas: 6 de interfaz nuevas (U10, U10b, U10c, U12, U13, U13b). Ninguna prueba existente cambió.
