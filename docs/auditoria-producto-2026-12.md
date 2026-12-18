# Auditoría de producto · Ronda MD v0.6.1 frente a la «Memoria del interno»

Fecha: 17-12-2026. Faltan seis semanas para el 1 de febrero de 2027.
Base: `main` en `dc0a71a`, la versión v0.6.1 desplegada (Cloudflare `bdf1dfed`) y el documento
[Memoria del interno](https://claude.ai/artifact/RF4wTAfe9f88WVVkXo5G9R), con sus pestañas Guía, Plantillas y Autoevaluación.
Estado técnico verificado en esta auditoría: `npm test` pasa 288 de 288 y `tsc --noEmit` está limpio.

## 1. Veredicto

**La base técnica va bien encaminada, pero las prioridades se desviaron.**

- **Lo que está bien:**
  - Captura rápida con 👍.
  - «Nada se inventa».
  - La identidad se sigue por ingreso y no por cama.
  - Plazos con aviso.
  - `/ronda`.
  - Encaja con lo que la guía llama *organización del día* (CDIM p. 42–44) y con la regla de no decidir por el superior (reglamento, art. 15, núm. 25).
- **Lo que se desvió:** de v0.5.2 a v0.5.7 hubo seis versiones seguidas para pulir la fidelidad de la IA de `/procesar`.
  - `src/ai/fidelity.ts` y `src/ai/validate.ts` suman unas 1 600 líneas.
  - Se armó un arnés de evaluación con presupuesto.
  - Mientras tanto, el bot real hizo **1 o 2 llamadas por día** (`docs/eval/presupuesto.md`) y **nunca se usó en una sala**.
- **Lo que falta:** las tres prioridades altas del documento son entregar un turno, responder a un llamado de enfermería y pedir una interconsulta.
  - Hoy solo la interconsulta existe, y a medias.
  - `/entrega` sigue en «próximamente».
  - No hay nada para guardia.

¿Va a ahorrar tiempo? **Para organizar los pendientes del pase, probablemente sí.** Para lo que más
cuesta al interno hondureño (guardias de 24 horas, entregas, llamados y papelería del reglamento),
**todavía no**. Hay que recular en la IA e iterar hacia la guardia antes del 1 de febrero.

Además, la revisión técnica (§7) encontró un defecto que hace fallar `/ronda` después de unas 100
tareas hechas. Eso pasa en las primeras semanas de uso, así que va primero (§8).

## 2. Cruce: prioridades del documento → qué hace Ronda MD hoy

| Tema (prioridad en la guía) | Qué hay en Ronda MD | Brecha |
|---|---|---|
| **Entrega de turno** (alta; CDIM 28–32, I-PASS, EPA 8) | No existe (`COMING_SOON.entrega`). Los datos están: fichas, diagnósticos, pendientes y plazos | Falta: gravedad marcada por el interno, contingencias «si pasa X → hacer Y», alergias y contacto familiar, texto copiable para el interno que sigue (lo exige el reglamento al terminar la guardia) |
| **Lista de pacientes graves al salir** (art. 15, núm. 23) | No existe | Fácil: cama, siglas, diagnóstico y procedimientos pendientes ya están en la base. El nombre y el registro los completa a mano, porque la app solo guarda siglas, y está bien que sea así |
| **Llamado de enfermería y triaje** (alta; CDIM 12–14, EPA 10) | Nada | Falta una nota de evento con hora del llamado y de la evaluación, quién llamó, signos, examen, conducta, superior consultado y reevaluación (plantilla «Nota de evento en guardia»). Ignorar el llamado es falta grave (art. 23) |
| **Interconsulta** (alta; CDIM 6–9) | `/ic` en la Mini App: selección manual de registros, guion oral y solicitud escrita, sin IA | **El guion contradice la guía:** pone la pregunta al final (`src/miniConsult.ts:33`) y puede leer hasta 30 registros con fecha. La guía dice «decir la pregunta primero» y menos de un minuto. Además, la ayuda todavía la anuncia como «próximamente» (`src/messages.ts:41,48`) |
| **Organización del día** (alta; CDIM 42–44) | `/ronda`, `/pendientes`, plazos, avisos y espera con seguimiento | Lo mejor del producto. Falta una **vista por lugar** (laboratorio, rayos X, farmacia, archivo): la guía pide agrupar las tareas por lugar y el validador ya extrae el destino de cada encargo. También faltan horarios por sala (Falta HN: a qué hora salen laboratorio y rayos X) |
| **Seguridad diaria** (alta; CDIM 47) | Nada | Falta un repaso por paciente: vías y sondas necesarias, antibiótico antes de 72 h, líquidos con hora de fin, si cada examen cambia la conducta. Es una lista de chequeo y no requiere IA |
| **Plazos del reglamento** (art. 15, núm. 9, 10 y 15) | Nada automático | Al hacer `/nuevo`, crear el plazo «historia clínica antes de 5 h», o de 1 h si es grave o va a procedimiento. Avisar si hay más de 7 pacientes activos. No es juicio clínico, es la norma |
| **Evolución diaria** (art. 15: escribirla a diario) | `COMING_SOON.evolucion` | Un borrador sin IA hecho con las piezas del día (formato del hospital, Forma Est. 0020 según el README) |
| **Egreso y epicrisis** (media; CDIM 35–41) | Egresar es un cambio de estado; no hay epicrisis | Borrador de epicrisis por problema y repaso antes del alta (está en Plantillas). La conciliación en cuatro grupos (nuevos, modificados, iguales, suspendidos) necesita medicamentos estructurados: más adelante |
| **Cambio de sala o rotación** (art. 15; CDIM 33–34) | Nada | Nota de cambio de sala generada del registro, y «cerrar rotación» para egresar en bloque y exportar |
| **Guardias, posturno y permisos** (arts. 17, 20, 32 y 33) | Nada | Calendario de guardias cada 6 días, aviso del posturno y conteo de permisos y ausencias, porque más de 21 días obliga a repetir la rotación |
| **Autoevaluación EPA 6, 8 y 10** (pestaña Autoevaluación) | Nada | Recordatorio al inicio y al final de cada rotación para registrar el nivel del 1 al 5 y la evidencia. Prioridad baja |
| Consentimiento, malas noticias, muerte | Nada | Basta con tener los guiones a mano (enlace al documento). No conviene automatizarlos |

## 3. Qué recular

1. **Congelar el validador de IA.** No hacer más rondas de auditoría sobre `/procesar` hasta tener notas reales del pase.
   - La última comparación ya da 62 de 62 hechos recuperados y 0 errores graves invisibles (`docs/eval/candidata-v0.5.7.md`).
   - Cada punto que se gane ahora cuesta semanas y no cambia la experiencia en sala.
2. **Quitarle a `/procesar` el centro del producto.**
   - Tarda unos 15 segundos por llamada (`docs/eval/procesar-real-2.md`).
   - El borrador de una mañana de 6 pacientes trae 16 piezas en un mensaje enorme que se repite al editar (`docs/demo/jornada-v0.6.md`).
   - Propuesta:
     - Modo rápido sin IA, en el que cada nota con cama o siglas pasa a ser un pendiente.
     - `/procesar` queda como opción para separar el registro clínico.
     - El borrador largo se revisa en la Mini App y no en el chat.
3. **Bajar la ambición de «libreta clínica completa».**
   - El expediente oficial es el del hospital.
   - Ronda MD gana si produce rápido los papeles que el interno igual tiene que hacer: entrega, lista de graves, nota de evento, evolución, interconsulta y epicrisis. No gana por tener otro expediente.
4. **Revisar «el sistema no prioriza».** El principio es correcto para la IA, pero I-PASS empieza por la gravedad.
   - Solución compatible: la gravedad la marca **el interno** (estable, vigilar, inestable) y la app solo la muestra y ordena por ella.
   - No contradice el principio 1 de `docs/v0.5-expediente.md`.

## 4. Qué iterar y qué funciones nuevas

Orden recomendado. Las tres primeras caben antes del 1 de febrero.

1. **v0.7 · Guardia** (2 semanas):
   - `/entrega` en formato I-PASS, con gravedad marcada a mano, contingencias por paciente y síntesis.
   - Texto listo para copiar a WhatsApp o imprimir.
   - Lista de graves al salir con los campos del art. 15, núm. 23.
   - `/llamado` para la nota de evento:
     - Registra la hora al abrirlo.
     - Recorre la plantilla y deja el texto copiable.
     - Recuerda que, salvo emergencia extrema, el interno debe ver al paciente y tener el visto bueno del superior.
2. **v0.7.1 · Reglamento y día** (1 semana):
   - Plazos automáticos de historia clínica (5 h, o 1 h).
   - Aviso al pasar de 7 pacientes.
   - Vista por lugar en `/ronda`.
   - Horarios por sala configurables, que generan los plazos «reclamar laboratorio».
   - Arreglar el guion de `/ic`:
     - Saludo e identificación, después la pregunta, solo los datos elegidos (con tope de 5 a 6) y la urgencia con su sustento.
     - Al final, cama y registro, y anotar quién responde.
     - Corregir la ayuda que dice «próximamente».
3. **Piloto real** (antes y durante la inducción, del 19 al 22 de enero):
   - Usarlo en un turno con un interno actual o en una práctica.
   - Medir:
     - Minutos del fin del pase a la lista de pendientes.
     - Pendientes olvidados.
     - Si la entrega se hizo con la app.
     - Cuántas notas pasaron por `/procesar`.
   - Con eso decidir qué sigue, y no al revés.
4. **Después del inicio:**
   - Borrador de evolución diaria sin IA.
   - Nota de cambio de sala y «cerrar rotación».
   - Epicrisis y repaso antes del alta.
   - Repaso de seguridad por paciente.
   - Calendario de guardias y permisos.
   - Autoevaluación por rotación.
5. **Explorar:** notas de voz. Hoy se rechazan (`src/messages.ts:55`), y en el pase son lo más rápido. Antes de hacerlo hay que resolver la privacidad, porque el audio puede contener nombres.

## 5. Riesgos que hay que atender antes de usar datos reales

- **Un solo usuario** (`ALLOWED_USER_ID`). En Honduras el turno se entrega a otro interno, así que la salida tiene que ser texto compartible. No hace falta multiusuario.
- **Privacidad:**
  - Las siglas son un buen diseño, pero el texto libre puede llevar nombres o registros.
  - «Nada se borra solo» hace que los datos clínicos se acumulen sin fin en una cuenta personal de Cloudflare.
  - Agregar exportación y **borrado al cerrar la rotación**.
  - Confirmar qué permite el hospital (Falta HN).
  - La Mini App misma lo marca como pendiente («revisión de privacidad antes de usar datos reales», `docs/mini-app-jornada.md`).
- **La demostración en producción.** Los seis pacientes ficticios cargados el 14-12 en la D1 real (`docs/demo/medicina-interna.md`) hay que retirarlos antes del 1 de febrero.
- **Señal en el hospital.** El 👍 como acuse de recibo está bien pensado. Lo que dependa de la IA o de la Mini App necesita conexión: el modo rápido sin IA también mitiga eso.
- **Desorden de documentación:**
  - El README sigue describiendo v0.5.
  - `/ayuda` dice v0.6 y anuncia la interconsulta como futura.
  - `VERSIONES.md` cita ramas `claude/...` que no están en `main`.

## 6. Observaciones sobre el documento «Memoria del interno»

- **Número del reglamento.** La sección de reglas lo cita como Acuerdo CU-O-025-02-2012 y la tabla de fuentes como Acta CU-O-006-06-2012. Hay que unificarlo, o aclarar que una es el acta y otra el acuerdo.
- **Ítems «Falta HN» que alimentan el producto:**
  - Formato real de entrega por sala.
  - Horarios de laboratorio y rayos X.
  - A quién se llama para una interconsulta.
  - Formato de epicrisis.
  - Las preguntas para los internos del HEU son, en la práctica, la investigación de usuarios de Ronda MD. Conviene hacerlas antes de construir la v0.7.

## 7. Revisión técnica independiente (Codex)

Codex revisó el repositorio en solo lectura, con `gpt-6.3-astra` y razonamiento alto. Coincide en el
diagnóstico: hay que congelar la expansión del validador e implementar `/entrega`, la lista de graves,
la nota de evento y los plazos del reglamento. Abajo van sus hallazgos técnicos, cada uno con lo que
se comprobó en el código.

| # | Hallazgo | Gravedad | Verificación |
|---|---|---|---|
| 1 | **`/ronda` se va a romper con el uso.** `loadRonda` pide hasta 300 tareas hechas (`src/ronda.ts:133`) y `attachTaskNotes` arma una consulta con un parámetro por tarea (`src/db.ts:620-630`). D1 admite como máximo 100 parámetros por consulta. Con poco más de 100 tareas hechas en la historia, unas dos o tres semanas de internado, `/ronda` falla aunque hoy tengas cinco pacientes. También afecta a `/pendientes` con muchas tareas abiertas | **Crítica** | Confirmado leyendo el código. No se reprodujo en D1 porque las pruebas usan SQLite, que tolera más parámetros. Arreglo: contar las hechas con `COUNT(*)` y armar las consultas en lotes de 90 |
| 2 | **Una nota puede salir de la bandeja sin revisión.** Si la IA la clasifica como `no_action` y no quedan propuestas, el lote se cierra solo. El original sigue en D1, pero ya no se ve. Un lote que pasa a `failed` antes de liberar sus notas tampoco lo recupera el mantenimiento | Crítica | Plausible. La regla de «cubierta» incluye `no_action` (`src/ai/validate.ts:316-319`). Falta una prueba que lo reproduzca |
| 3 | **Escrituras no atómicas.** La tarea, su historial y sus avisos se escriben por separado, y un fallo a mitad deja estados inconsistentes | Alta | La documentación de la Mini App lo reconoce (`docs/mini-app-jornada.md`) |
| 4 | **Una vencida que pasa a espera deja de contar como vencida**, y hay una prueba que lo fija como correcto (`src/ronda.ts:188-192`). En sala da una falsa tranquilidad | Alta | Coincide con la limitación 4 de `docs/v0.6-ronda.md` |
| 5 | **Mala señal en la Mini App.** Corta a los 12 s, cierra el formulario ante un error y no guarda borradores locales. Una nota larga se puede perder sin que sepas si se guardó | Alta | `src/miniClient.ts:276-330` |
| 6 | **Las alertas de seguridad se interpretan con expresiones regulares** sobre el texto en español (`src/views.ts:106-112`, `src/process.ts:295-322`). Cambiar la redacción de un aviso puede cambiar qué se deja guardar | Media (deuda) | Separarlas en un campo estructurado |
| 7 | **Privacidad.** El alias admite hasta 12 caracteres libres, así que cabe un nombre o un registro. La retención no tiene fin. Los errores guardados pueden incluir texto clínico. Workers AI recibe las notas completas | Crítica antes de usar datos reales | Coincide con §5 |
| 8 | `/telegram/setup` es público | Baja | Solo apunta el webhook a este mismo Worker y es idempotente: no hay riesgo real. Protegerlo es higiene, no urgencia |
| 9 | **Latencia de IA:** mediana de 19,9 s y máximo de 88,6 s (evaluación v0.5.2). El enlace de producción no tiene un límite de tiempo propio y `/redactar` espera dentro del webhook | Alta | `docs/eval/v0.5.2/parcial.md` |

## 7b. ¿La Mini App sirve o sobra? (auditoría del 18-12-2026)

Son 584 líneas en `src/mini*.ts`. Usa la misma base y las mismas funciones que el bot, así que mantenerla cuesta poco.

**Lo que aporta y el chat no puede dar bien:**
- **Preparar interconsulta (`/ic`):** solo existe en la Mini App. Permite elegir datos, revisar el guion y copiar el texto.
- **Leer y revisar mucho contenido en el teléfono:**
  - La ficha con la evolución cronológica.
  - El tablero de los próximos días.
  - Los pacientes sin tareas, con búsqueda por cama, sala o alias.
- **Editar plazos con selector** (hoy o mañana, «a las» o «antes de las», quitar plazo) en vez de escribirlos.

**Lo que duplica al bot:** anotar, marcar hecha y pasar a espera. No molesta, pero no hay que ampliar esa duplicación.

**Debilidades:**
- Nunca se probó en un Telegram real (`docs/mini-app-jornada.md`, «Prueba pendiente»).
- Ante un corte de red de 12 s cierra el formulario y pierde lo escrito.
- La sesión dura 15 minutos y se actualiza cada 30 s.

**Veredicto: sirve, no es un agregado inútil, pero hay que enfocarla.**
- El chat queda para la captura rápida y para cerrar tareas.
- La Mini App queda para leer y revisar textos largos:
  - El borrador de `/procesar`.
  - La futura `/entrega` I-PASS.
  - La ficha y la evolución.
  - La interconsulta.
- Antes de agregarle algo:
  1. Hacer la prueba en el teléfono.
  2. Guardar en el teléfono (localStorage) lo que se está escribiendo, para no perderlo con mala señal.

## 7c. Arreglos hechos en v0.6.2 (rama `fix/v0.6.2-confiabilidad`)

Los hizo Codex con `gpt-6.2-sol` y razonamiento medio. Claude los revisó con el diff, `npm test` y `tsc`.

1. **Límite de D1:**
   - Las consultas por lista de ids van en lotes de 90.
   - «Hechas hoy» se cuenta con `COUNT(*)`.
   - El doble de pruebas ahora rechaza más de 100 parámetros, igual que D1.
   - Hay una prueba con 150 tareas hechas y 120 pendientes.
2. **Vencida en espera:** sigue contando como vencida y se marca con ⏸ en «por horario».
3. **Notas «sin tareas»:**
   - Aparecen siempre en el resumen del borrador, también cuando se cerró solo.
   - El botón «↩ Devolver a /bandeja» las devuelve.
   - El cron libera las notas de lotes fallidos.
4. **`/rotacion`:**
   - Exporta todo en dos archivos: un Markdown legible por paciente e ingreso y un JSON completo de las 17 tablas.
   - Después borra todos los datos del chat, con confirmación.
   - No borra mientras haya un lote en proceso.
   - El borrado es una sola transacción de D1 y no toca otros chats.
   - No impone ninguna restricción sobre qué se escribe: queda a criterio del usuario.

Resultado: 301 de 301 pruebas, `tsc` limpio, build del Worker correcto. **Sin desplegar.**

## 8. Plan consolidado, por orden

1. **Antes de cualquier función nueva:**
   - Arreglar el límite de D1 en `/ronda` y `/pendientes`, con una prueba de 300 tareas hechas.
   - Exigir revisión de las notas `no_action` y recuperar los lotes huérfanos.
   - Que una vencida en espera siga contando como vencida.
   - Es una semana como mucho, y evita que el producto falle en la tercera semana de uso.
2. **Privacidad mínima:**
   - Advertencia y validación del alias, para que no entren nombres ni registros.
   - Errores sin texto clínico.
   - Exportar y borrar al cerrar la rotación.
   - Retirar los pacientes de la demostración de la D1 de producción.
3. **v0.7 Guardia:** `/entrega` I-PASS, la lista de graves al salir y `/llamado` (§4.1).
4. **v0.7.1:**
   - Plazos del reglamento desde la hora de asignación. Las 5 h no se reinician si abrís la ficha tarde.
   - Aviso al pasar de 7 pacientes, vista por lugar y el guion de `/ic` con la pregunta primero.
5. **Piloto en la inducción,** con las métricas de §4.3.
6. **Después:**
   - Evolución, cambio de sala y epicrisis.
   - Formularios de la Mini App que resistan la mala señal.
   - Modularizar `db.ts` y `bot.ts`.
   - Alertas estructuradas.
