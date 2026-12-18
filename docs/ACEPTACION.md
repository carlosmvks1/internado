# Cómo saber si Ronda MD mejora el pase

[Inicio](../README.md) · [Estado](ESTADO.md) · [Arquitectura](ARQUITECTURA.md)

Estos escenarios son criterios para revisar cambios. Algunos expresan necesidades todavía pendientes. No representan ejecuciones ya aprobadas. Usar datos completamente ficticios, zona de Honduras y una versión identificada.

## Matriz de comprobación

| Caso | Preparación | Resultado que se busca |
|---|---|---|
| A1. Captura interrumpida | Anotar dos encargos, iniciar el procesamiento e ingresar otra nota. Simular fallo y reintento. | Original recuperable, nueva nota fuera del lote, estado visible, sin pérdida ni duplicación al confirmar dos veces. |
| A2. Reutilización de cama | A pasa de 1 a 8. B entra en 1. Abrir un botón anterior y procesar una nota previa al traslado. | La historia de A sigue con A. B jamás recibe esas tareas. Si el vínculo es dudoso, queda por resolver. |
| A3. Reingreso y alias | Egresar A con tareas abiertas. Crear otro ingreso y registrar otra persona con sus mismas siglas. | Confirmación explícita de identidad, separación de episodios, tareas de egreso rastreables y censo con pacientes sin tareas. |
| A4. Fidelidad | «El residente sospecha X. No se ha realizado el estudio. Revisar mañana con el residente si llega el resultado». Añadir dos cifras con unidades de otra persona. | Ni confirmación de X ni estudio realizado. Conservar negación, horario, condición, responsable y cifras del paciente correcto. Sin mezcla de cláusulas. |
| A5. Plazos | A las 23:30 agregar una tarea de mañana a las 00:15, otra antigua, una sin hora y una vencida en espera. | F1 incluye la próxima con su fecha. Ninguna desaparece por antigüedad. Distinguir espera vencida y comprobar totales sin duplicación. |
| A6. Calendario | Usar cambio de mes y año, 29 de febrero válido e inválido y fecha de ingreso futura. | Calcular día hospitalario solo con una fecha válida y no futura. Mantener el dato original si hay dudas. |
| A7. Guardado parcial | Simular localmente que se guarda el plazo y falla la escritura del aviso. Reintentar y reabrir desde ambas interfaces. | Detectar la diferencia, comprobar recuperación y evitar avisos duplicados. Una hora visible no acredita que exista un recordatorio. |
| A8. Dos superficies | Editar por Telegram con la ficha abierta en la Mini App. Intentar guardar una versión obsoleta y después actualizar. | Un solo cambio confirmado, conflicto identificable, datos consistentes al refrescar. Comprobar con sesión vencida y cuenta ajena usando pruebas locales. |
| A9. Texto largo | Probar una acción condicional de varias líneas junto al límite de Telegram y un mensaje de más de 4096 caracteres. | Conservar la acción completa o permitir abrirla sin perder información. Evitar mensajes antiguos que aparenten un guardado exitoso. |
| A10. Redacción | Registrar un motivo solo para estudio A. Pedir borradores para A, B e interconsulta con fuentes seleccionadas. | Motivo unido solo a A, faltantes claros en B, ninguna acción marcada como realizada. Un examen de ayer sigue fechado como anterior. |

Puntos de entrada en `test/` para la base v0.6.1. [Procesamiento](../test/process.test.ts), [pacientes](../test/patients.test.ts), [regresiones](../test/regresion.test.ts), [tiempo](../test/time.test.ts), [recordatorios](../test/reminders.test.ts), [Mini App](../test/miniApp.test.ts) y [jornada](../test/ronda.test.ts). Para F1 revisar además las pruebas de [F0](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/test/f0.test.ts) y [F1](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/test/f1.test.ts).

## Presentación del pase

Verificar la [secuencia del pase](DECISIONES.md#secuencia-del-pase) en la vista y el texto oral. Usar un ingreso ficticio y dos cortes sucesivos.

- En ambos pases comprobar cama e identidad, sexo, edad, servicio, sala y día hospitalario con alto contraste. Los diagnósticos se ven sin tocar un botón. Luego vienen anamnesis, examen físico, novedades y pendientes.
- Una muestra tomada antes del primer pase se informa por la tarde. Debe figurar pendiente al primer corte y como novedad en el siguiente. Conservar ambas horas. No repetir estudios sin cambios ni confundir ausencia de resultado con normalidad.
- Un síntoma referido, un hallazgo de ayer sin verificar hoy y una indicación sin ejecución deben seguir distinguiéndose. Una tarea condicionada conserva responsable y plazo.
- Desde arriba y desde los botones, después de una interrupción, medir si el interno ubica la sección solicitada en tres segundos. Comprobar identidad al cambiar de ingreso y reutilizar cama. Registrar desplazamientos y recortes con letra normal, grande y modo oscuro. Separar simulación, prueba real en iPhone y aprobación de diseño.

## Una sesión de lectura en iPhone

**Pregunta.** ¿Puede el interno mirar la ficha, identificar a la persona y recuperar el dato buscado después de una interrupción, sin tener que reconstruir la pantalla?

1. Comparar F1 y la candidata con el mismo formateador de referencia y casos ficticios equivalentes. Variar cuál se muestra primero para reducir el efecto de memoria. Ensayar seis y doce pacientes, una jornada cargada de 42 tareas y un paciente sin resultados.
2. Incluir dos resultados seguidos, una observación seguida de indicaciones, una impresión duplicable, una alergia en antecedentes y una tarea que requiere a un responsable. Probar desde el inicio del mensaje y desde la posición junto a los botones.
3. Abrir desde `/ronda`, cambiar de paciente, hacer una pausa breve y recuperar el contexto. Buscar identidad, motivo de ingreso, alergia, último resultado con su hora, acción completa, número de pendientes y esperas. Volver al tablero. Repetir con letra mayor y observar el modo oscuro.
4. Registrar dispositivo, versión, escenario, respuesta correcta, segundos, toques, desplazamientos, etiquetas recortadas y cualquier asociación errónea. Anotar información ausente como tal, sin interpretarla como hallazgo normal.

| Versión y escenario | Tarea | Acierto | Segundos | Toques | Desplazamientos | Dato omitido o confuso |
|---|---|---|---|---|---|---|
| Por medir | Identificar paciente y último resultado | — | — | — | — | — |

**Objetivo aspiracional del producto.** Recuperar el contexto esencial en menos de diez segundos. La investigación de Claude propone además comprobar si alergia o resultado exigen más de cinco segundos o más de un desplazamiento. Este segundo umbral es una hipótesis de diseño. Una confusión de paciente, una condición perdida o una falsa certeza exigen corregir antes de aceptar una mejora de velocidad.

Separar los resultados de la simulación de los observados en Telegram. Una prueba de escritorio no mide la posición que conserva iOS al editar el mensaje. Toda modificación del bot de uso habitual se autoriza por separado.
