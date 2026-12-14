# Evaluación de Ronda MD

Solo se admiten notas ficticias. La base de prueba corre en memoria con las migraciones locales y Telegram simulado. Estos comandos no despliegan, no modifican D1 remota ni activan pagos.

## Orden de trabajo

Versión candidata vigente: **v0.5.4** (`2aa3e0b`), identificador de evaluación `24d960a724f68782…`. La
identificación, el costo esperado, los criterios de aceptación y las limitaciones están en
[candidata-v0.5.4.md](candidata-v0.5.4.md).

1. Usá Node 24, instalá con `npm ci` y comprobá `npm run typecheck` y `npm test`. No requieren credenciales de IA.
2. Antes de usar la IA real, actualizá el registro de [presupuesto](presupuesto.md). Usá una sola copia de trabajo a la vez. El bloqueo es local. Dos clones o ramas independientes no comparten reservas nuevas hasta sincronizar el archivo. Conservá también el directorio privado de resultados entre sesiones.
3. Configurá `EVAL_CF_ACCOUNT_ID` y `EVAL_CF_API_TOKEN` de evaluación mediante secretos. El evaluador comprueba si la cuenta aloja el bot. Si no puede descartarlo, se detiene. Para identificar una cuenta propia se necesita acceso de lectura a la lista de Workers. Solo con autorización expresa para compartir cuota se puede añadir `--permitir-cuenta-del-bot`. Esto permite recurrir a credenciales generales y requiere consultar el consumo del día.
4. Con autorización para consumir cuota, iniciá el diagnóstico de cinco casos. Revisá la cadena nota → salida original → validación → asignación → medición para cada fallo. Registrá la causa solo cuando se pueda reproducir. Una sonda como indicación y una sonda ausente requieren diagnósticos distintos.
5. Tras corregir, repetí el diagnóstico y ejecutá la serie completa de 24 × 5 con la versión estable. Después ejecutá los tres escenarios reservados por separado. Si se usan para ajustar el sistema, prepará otros antes de validar.

```sh
npm run eval:procesar -- --live --suite diagnostic --resume
npm run eval:procesar -- --live --suite full --resume
npm run eval:procesar -- --live --suite holdout --resume
```

Para regenerar un informe sin red usá `npm run eval:procesar -- --report-only --suite full`. Seleccioná el mismo modelo y la misma versión. El modelo predeterminado es GPT-OSS-120B. Para una comparación independiente, `EVAL_MODEL=@cf/openai/gpt-oss-20b` genera otro conjunto con la misma contabilidad. No cambia el modelo del bot.

## Interpretación

- El código de salida 2 indica bloqueo, evaluación incompleta o rechazo de la cuenta. El éxito solo describe los casos solicitados. No autoriza despliegues. Revisá los datos originales aun cuando todas las comprobaciones pasen.
- Se exige revisar las invenciones, asignaciones, certezas, negaciones, condiciones, tiempos, valores perdidos, verbos y destinos de los encargos, omisiones, duplicados y dudas. La precisión mide coincidencias únicas por palabras, tipo y paciente entre las piezas propuestas. Una pieza adicional puede ser válida. Los patrones no detectan todas las paráfrasis, condiciones o negaciones. Un bloqueo del borrador requiere revisión humana y no cuenta como recuperación de una tarea omitida.
- El informe separa latencias totales y por fase. Con pocas corridas los percentiles son descriptivos. Los costos son equivalentes brutos, no facturas. El registro acumulado incluye reservas, conciliaciones y reintentos. El límite acumulado es USD 1, incluidos los consumos anteriores. El tope diario compartido es como máximo 4000 neuronas. Ningún tope local controla otros clientes de Cloudflare.
- `.eval/<versión>/llamadas.jsonl` conserva cada entrada, respuesta y consumo. `corridas.jsonl` contiene el resultado por escenario y repetición con la nota, versión, piezas validadas, borrador, tiempos y medición. El informe queda en el mismo directorio. Una ejecución incompatible no sobrescribe la anterior. Para una copia externa utilizá `--out` en un directorio privado.
- Los errores reproducibles con salida válida generan casos para `test/regresion.test.ts`. Revisá los archivos antes de versionarlos. El criterio de regresión impide empeorar una grabación. Actualizá la referencia al corregirla. Las llamadas fallidas y respuestas inválidas permanecen en las trazas privadas.
- Los 84 resultados históricos sin respuesta cruda quedan fuera de esta medición. No se pueden volver a puntuar de forma fiable.
