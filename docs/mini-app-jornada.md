# Mi jornada en Telegram

Prueba de integración sobre v0.5.4, pendiente de validación en un cliente de Telegram. La página del prototipo sigue separada. Esta vista usa las tareas de la cuenta permitida en su chat privado y las agrupa por ingreso. El detalle de tareas sin vínculo se muestra aparte. No identifica pacientes por cama.

## Prueba local

Con Node 24 y las dependencias instaladas, ejecutar `npm run typecheck` y `npm test`. El archivo test/miniApp.test.ts utiliza SQLite en memoria, las migraciones locales y dobles de Telegram e IA.

## Prueba en entorno aislado

1. Usar un Worker de prueba con su propia D1, esquema v0.5.4, bot de ensayo, secretos independientes y una cuenta de prueba autorizada. Usar solo datos ficticios. No reutilizar recursos de producción.
2. Activar MINI_APP_ENABLED con el valor de cadena 1 únicamente en ese entorno. La ruta /ronda se sirve en el mismo origen que el Worker. Configurar el botón de menú del bot de ensayo con la URL HTTPS de esa ruta.
3. Abrir desde el chat privado. Verificar con una tarea de prueba que al actualizar aparezca en la ficha correspondiente. Confirmar Hecha y consultar Completadas en el tablero del bot. Comprobar el aviso asociado. Probar cambio en el bot mientras está abierto el diálogo de confirmación.
4. Abrir fuera de Telegram y desde otra cuenta. Verificar que no se entreguen tareas. Al terminar, retirar el botón y deshabilitar la variable.

La vista solicita datos al abrirse, al volver al primer plano, al actualizar manualmente y cada 30 segundos mientras está visible. El botón de confirmación requiere datos firmados con antigüedad máxima de 15 minutos. Para renovar hay que reabrir la vista. No registrar cabeceras de autenticación ni cuerpos de solicitudes.

## Límites

Hasta 100 tareas abiertas. No se actualizan mensajes históricos de Telegram. Se usa la ruta de cambios y avisos existente, que hace varias escrituras. Un fallo parcial requiere volver a consultar la tarea y comprobar avisos y eventos. Antes de producción faltan la prueba real de cliente, la revisión de privacidad y la validación de recuperaciones ante errores de D1. No habilitar el prototipo con datos reales.
