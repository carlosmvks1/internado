# Ronda MD en Telegram · Mi jornada

Integración sobre la v0.6 (8a7be43). Está desactivada por defecto. La página de demostración sigue separada. La Mini App la sirve el Worker del bot y consulta la misma base D1. Se validó en local con datos ficticios. Falta la prueba dentro de un cliente real de Telegram.

## Durante el pase

- `/ronda` conserva el resumen de Telegram y sus botones. Cuando se habilita la Mini App aparece también **Abrir Ronda MD**. Desde una tarea, volver al resumen conserva el acceso.
- `/ronda 1` abre la ficha del ingreso activo en cama 1 y `/ic 1` abre la preparación de la interconsulta. También admiten siglas. Si hay varias coincidencias hay que elegir la ficha. El botón guarda el número interno del ingreso para que un cambio de cama nunca lo redirija al nuevo ocupante.
- **Pacientes** muestra ingresos activos por cama, incluidos los que no tienen tareas. Se puede buscar por cama, sala o alias. El ingreso, traslado, egreso y la vinculación de tareas se gestionan en el bot.
- **Anotar** registra un pendiente, una nota propia de evolución, un resultado, una indicación o un motivo del pase. Se revisa y confirma un dato por vez. La fecha de una anotación manual es la del registro. Si el estudio fue de otra fecha, escribirla en el texto.
- **Antecedentes** se actualiza en la ficha del paciente y se comparte entre sus ingresos. La evolución, los resultados y los pendientes pertenecen al ingreso correspondiente. La evolución es un registro cronológico con fecha y fuente. La aplicación no redacta una evolución diaria ni copia hallazgos previos como actuales.

## Pendientes y tiempos

La pantalla y el chat usan `buildRonda` para distinguir lo vencido, lo que tiene hora hoy y lo que sigue en espera. El tablero permite consultar también los próximos días, lo que carece de hora confirmada y las últimas tareas completadas. El horario de cada servicio se anota explícitamente. Podés editar el plazo para hoy o mañana, diferenciar «a las» de «antes de las» y quitar el plazo. Se usa la zona horaria del bot.

Marcar hecha, pasar a espera y reabrir usan la misma función que el bot para actualizar los avisos. En espera se ve desde cuándo y el próximo seguimiento si está programado. Los seguimientos se programan en el chat. Una tarea general se distingue de una referencia aún sin vincular. Usá `/vincular` para confirmar a quién pertenece.

El bot guarda las notas de la bandeja y las propuestas sin confirmar por separado. La página muestra sus conteos. Los datos aparecen en la ficha al quedar guardados. Se actualiza al entrar, al volver al primer plano, al tocar **Actualizar** y cada 30 segundos si está visible y sin diálogo abierto ni búsqueda en curso. Los mensajes anteriores del chat conservan su contenido hasta actualizar o volver a consultar.

## Preparación de interconsultas

1. Escribí el servicio y la pregunta indicada por el equipo.
2. Elegí entre uno y treinta registros de ese ingreso y, si corresponde, los antecedentes. Se incluyen los datos generales y diagnósticos consignados.
3. Revisá el guion oral, la solicitud escrita y sus fuentes. Las preguntas ayudan a repasar qué cambió, qué decisión se busca y qué dato respalda una eventual urgencia.
4. Editá y copiá el texto si corresponde. Los cambios al borrador son temporales y se pierden al cerrar, regenerar o vencer la sesión. Las fuentes corresponden a la versión inicial. La aplicación no envía ni firma solicitudes, no marca la gestión como hecha y no deduce urgencia de un plazo administrativo.

La selección de datos es manual. Se usan plantillas sin llamadas a IA. El servidor verifica la pertenencia de los registros al ingreso y no entrega las notas crudas de varias camas.

## Validación local

Con Node 24 y las dependencias del proyecto instaladas, ejecutar desde la raíz.

```sh
npm run typecheck
npm test
node scripts/miniapp-smoke.mjs
WRANGLER_SEND_METRICS=false npx --no-install wrangler deploy --dry-run --outdir /tmp/ronda-bundle
node scripts/miniapp-smoke.mjs /tmp/ronda-bundle/index.js
```

La prueba de integración ejecuta el Worker en Miniflare con D1 temporal, las migraciones locales, un webhook simulado y firmas de prueba. Intercepta las solicitudes salientes. El guion usa esbuild y Miniflare de las dependencias instaladas con Wrangler. El paquete de Wrangler también se comprueba porque el entorno del Worker puede rechazar exportaciones que Node acepta.

## Prueba pendiente en Telegram

1. Usar un bot de prueba, un Worker HTTPS y recursos aislados, con su propia D1 hasta la migración 0006, cola, secretos y usuario permitido. No se requiere una migración adicional. Usar únicamente pacientes ficticios. Evitar el comando de migración remota del proyecto, que apunta a la base habitual.
2. Configurar `MINI_APP_ENABLED="1"` y `MINI_APP_ORIGIN` con el origen HTTPS exacto de ese Worker, sin ruta. El botón añade `/ronda`. Configurar el webhook de ese bot y actualizar el menú del entorno de prueba. No reutilizar credenciales de producción.
3. En el chat privado, probar `/nuevo XYZ 15`, `/ronda`, `/ronda 15` y `/ic XYZ`. Anotar un resultado en la ficha, revisarlo en el bot, preparar el texto y comprobar la copia en el teléfono. Confirmar también que el botón de volver en Telegram conserva el resumen y la apertura de la página.
4. Crear dos tareas en camas diferentes con plazos a las 10 y 11, mover una a espera, configurar un seguimiento en Telegram y volver a la página. Comprobar los avisos, marcar hecha y reabrir. Probar una edición simultánea, un traslado y la reutilización de cama.
5. Probar con otra cuenta, fuera de Telegram y con datos de inicio vencidos. Comprobar que no se entregan datos. Al terminar, deshabilitar la opción y retirar los accesos del bot de prueba.

## Límites antes de activar

- Máximo de 100 ingresos activos, 100 tareas abiertas por lista, 30 completadas y 300 registros recientes por ficha. Los conteos de pendientes en la página corresponden a la porción visible si se alcanza el límite.
- Se comprueban la firma de Telegram, la cuenta autorizada y una vigencia de 15 minutos. Para renovar, cerrar y volver a abrir desde el chat. Evitar registrar cabeceras de autenticación, datos clínicos o cuerpos de solicitudes.
- Si cambia una tarea o la ficha durante la edición, actualizar y comprobar el contenido antes de repetir. Las escrituras de la tarea, su historial y los avisos son operaciones separadas. Ante un fallo parcial verificar el resultado y los avisos. Faltan pruebas de recuperación ante fallos de D1 y revisión de privacidad antes de usar datos reales.
