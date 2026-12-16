# La jornada que Ronda MD debe resolver

[Inicio](../README.md) · [Decisiones](DECISIONES.md) · [Cómo comprobarlo](ACEPTACION.md)

## Para quién se diseña

Un interno que trabaja con expedientes de papel, se desplaza entre servicios y necesita conocer a sus pacientes aun cuando lo interrumpen. El contexto inicial es Medicina Interna en el Hospital Escuela de Honduras. La primera versión debe ser útil para una sola persona aunque sus compañeros no adopten la herramienta. Compartir con otros internos es una posibilidad posterior.

La unidad de trabajo es **la persona con su historia y su ingreso actual**. Abrir una ficha debe permitir explicar quién es, por qué está hospitalizada, qué cambió, qué indicó el equipo y qué falta hacer. Cada tarea necesita el contexto suficiente para poder retomarla horas después.

Cuatro prioridades ordenan el diseño. Capturar rápido, consultar rápido, comprender de un vistazo y conservar memoria organizada. Las tres primeras deben funcionar dentro de Telegram. El punto de comparación es una hoja doblada en el bolsillo.

## Un día de Medicina Interna

Los horarios y cantidades provienen de un flujo descrito para orientar el diseño. Cambian por servicio y turno.

| Momento | Trabajo habitual | Qué debe aportar la herramienta |
|---|---|---|
| En casa | Revisar la jornada previa y adelantar la evolución y la referencia de órdenes. | Recuperar hechos con su fecha. Dejar explícito qué falta comprobar en la mañana y qué depende del pase. |
| Al llegar, alrededor de las 6:30 | Revisar expedientes, recoger resultados físicos, examinar y actualizar signos vitales. | Señalar qué datos pertenecen a ayer y cuáles se acaban de obtener. Separar la hora de la muestra y la de registro cuando se conozcan. |
| Antes del pase | Preparar unos seis pacientes por interno, a veces más, organizados por cubículo. | Recorrer el censo, incluidos los pacientes sin pendientes. Un traslado puede cambiar la asignación del interno sin cambiar la historia del paciente. |
| Durante el pase | Presentar al paciente mientras el especialista lee o comprueba la evolución. Anotar instrucciones, comentarios y motivos. | Consulta directa, orden visual constante y escritura breve. Volver al mismo punto después de una interrupción. |
| Después del pase | Revisar lo capturado y organizar recorridos por plazos reales. | Diferenciar acciones con hora, sin hora, vencidas y en espera. Un laboratorio hasta las 10 o una interconsulta hasta las 11 son ejemplos configurables. |
| Durante la gestión | Presentar el caso, conseguir aceptación, trasladar al paciente si corresponde, recoger el resultado y comunicárselo al equipo. | Conservar en qué paso se quedó cada asunto, qué lo bloquea y cuándo volver a preguntar. |
| Al cierre y durante la guardia | Revisar pendientes arrastrados y preparar el día siguiente. | Mantener abiertos los encargos vigentes. Incluir la madrugada cuando una ventana de tiempo cruza la medianoche. |

## Un ejemplo de principio a fin

Ejemplo inventado para diseñar y probar, sin valor de indicación médica.

> C1. El residente refiere menos congestión. Sospecha insuficiencia mitral. Pide eco para aclarar el cuadro. Reclamar el laboratorio antes de las 10.

1. Guardar la nota sin exigir un formulario. Resolver a qué ingreso correspondía C1 al capturarla. Si dos pacientes son posibles, conservar la duda.
2. Distinguir la observación, la impresión con su certeza y procedencia, el motivo del estudio y los dos encargos. El plazo solo corresponde al laboratorio.
3. Mostrar el borrador y sus fuentes. Permitir corrección. Si falla el procesamiento, conservar la nota y permitir trabajo manual.
4. Al pedir la solicitud de eco, recuperar el motivo documentado y los datos pertinentes de ese ingreso. No extender el mismo motivo a un estudio distinto.
5. Al obtener una cita, distinguir aceptación, realización, recepción y revisión. Mostrar el próximo paso sin dar por completada toda la gestión.
6. Si la persona cambia de cama, conservar los vínculos. Al reingresar, iniciar otro episodio con su propia cronología.

Este ejemplo define el comportamiento esperado. El seguimiento integral de todas las etapas aún requiere diseño. Consultá [Estado](ESTADO.md) antes de atribuir capacidades a una versión.

## Qué debe poder producir la ficha

- **Presentación oral.** Sección propia con la [secuencia del pase](DECISIONES.md#secuencia-del-pase). Datos generales, día hospitalario, diagnósticos, anamnesis, examen físico, novedades y pendientes. Incluir día de antibiótico o diuresis cuando sean pertinentes y estén documentados. El relato del paciente no tiene que repetirse en cada formato escrito.
- **Evolución.** Preparar un borrador con fecha, hora, día hospitalario válido y equipo cuando corresponda. Tomar la Forma Est. 0020 y los ejemplos locales como referencias por validar. No imponer SOAP a todas las salas. Dejar el examen actual y los signos vitales pendientes hasta verificarlos. El análisis, las observaciones y el plan reflejan lo comunicado en el pase.
- **Órdenes.** Comparar con el día anterior y distinguir continuar, modificar, suspender y agregar. Una referencia previa jamás se convierte por sí sola en orden vigente.
- **Interconsulta.** Seleccionar servicio, pregunta, contexto clínico, fuentes y datos faltantes. Preparar tanto el texto escrito como la presentación al residente y posibles preguntas. Registrar a quién se presentó, respuesta y próximo seguimiento es una aspiración de producto.
- **Estudio.** Justificar por qué se solicita con información pertinente. Si existe urgencia documentada, explicarla con hechos. Evitar exageraciones, inferencias clínicas y normalidades inventadas.

## Horizonte

Primero, validar la lectura de la ficha y la presentación oral con la navegación actual. Después, preparación de evolución, cambios desde ayer, tendencias y comparación de órdenes. Ajustar la redacción por especialidad cuando existan ejemplos adecuados de Medicina Interna. Las fotos de ingresos o laboratorios, el procesamiento de voz y el uso por más personas quedan en exploración. La captura escrita sigue siendo suficiente para el flujo inicial.
