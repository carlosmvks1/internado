# Decisiones de producto y sus motivos

[Inicio](../README.md) · [Estado por versión](ESTADO.md) · [Pruebas](ACEPTACION.md)

Este registro separa acuerdos de producto, antecedentes y propuestas. Agrupa las conversaciones de diseño y las confronta con evidencia pública del repositorio. Las instrucciones puntuales para una sesión anterior, los permisos de despliegue y las autorizaciones de gasto no son reglas permanentes.

## Acuerdos vigentes

| Tema | Decisión | Motivo o ejemplo |
|---|---|---|
| Alcance personal | Funcionar desde el teléfono sin depender de que el servicio adopte otra plataforma. | La coordinación con otros internos se considerará después de validar el uso individual. |
| Organización | Agrupar el contexto por paciente e ingreso. Usar la cama como acceso rápido y conservar los traslados. | El paciente puede cambiar de cubículo o reingresar. Dos personas pueden tener las mismas siglas. [Modelo](v0.5-expediente.md). |
| Propiedad de los datos | Preservar la nota original. No borrar mensajes por parecer un número de identidad o expediente. No eliminar ni archivar datos por cuenta propia. | El usuario decide sobre sus registros. Esta decisión del producto nunca autoriza publicar información identificable ni enviarla a terceros. |
| Captura | Aceptar abreviaturas y varias gestiones por nota, con confirmación posterior. Mantener el trabajo manual disponible. | En el pase no hay tiempo para completar un formulario por tarea. Conservar tanto lo que se pidió como el motivo. [Flujo](v0.5-flujo-piezas.md). |
| Fidelidad | Preservar persona, intervención, estado, certeza, fuente, momento, negación, responsable, condiciones, valores y unidades. | «Ajustar esquema de insulina con el residente» pierde una condición esencial si se recorta a «Ajustar insulina». También aplica a botones y resúmenes. |
| Lectura | Telegram sostiene captura, consulta y navegación por paciente. La Mini App amplía la consulta y edición sobre la misma información. | El usuario rechazó tener que abrir la página para cada consulta rápida. Una actualización de pantalla puede ser necesaria para ver el cambio. |
| Tiempo | Ordenar por compromisos operativos explícitos. Distinguir «antes de» y «a las». Mantener visible el trabajo de días anteriores. | Un encargo antiguo puede seguir vigente. No adjudicar urgencia clínica por antigüedad, especialidad o palabras clave. [Gestión temporal](v0.4-gestion-temporal.md). |
| Estados | Diferenciar pacientes activos, egresados, tareas generales, trabajo sin vincular y datos de demostración. Distinguir pendiente, en espera y hecho. | Enviar una interconsulta, conseguir aceptación y obtener respuesta son momentos distintos. Un egreso no cierra por sí solo sus tareas. |
| Diseño | Conservar los accesos directos y la navegación entre fichas. Evaluar jerarquía, espaciado, etiquetas y lectura con una mano, letra grande, modo oscuro e interrupciones. | El problema más reciente es encontrar información en la ficha. Una pantalla más corta puede esconder un resultado o una condición. |
| Redacción | Conservar el preparador actual. Posponer la adaptación fina de interconsultas hasta tener ejemplos anonimizados pertinentes. | Los ejemplos estudiados eran sobre todo de Pediatría. El estilo de Medicina Interna necesita validación propia. |
| Desarrollo | Priorizar entregas utilizables con comprobaciones independientes. Invertir en riesgos concretos antes de añadir infraestructura. | El usuario quiere entender qué se hizo y evitar trasladar instrucciones entre herramientas o repetir iteraciones sin criterio de cierre. |
| Cuotas y operación | Trabajar con cuotas incluidas y pruebas locales. No generar gastos ni usar Workers AI sin autorización específica. | La cuota del bot llegó a agotarse durante una evaluación. [Presupuesto histórico](eval/presupuesto.md). |

## Secuencia del pase

**15 de diciembre de 2026 · Honduras. Decisión del propietario para Astra y Claude.** El interno debe poder presentar al paciente leyendo de arriba abajo, incluso después de una interrupción. La presentación oral es una sección propia del ingreso. La ficha clínica conserva la historia completa y la interconsulta responde a la pregunta dirigida a otro servicio. Las tres usan los mismos datos sin exigir volver a anotarlos.

Conservá este orden tanto en pantalla como en la redacción oral, en el primer pase y en el seguimiento.

1. **Datos generales.** Destacá primero la cama, junto a la identificación del paciente. Mostrá sexo, edad, servicio y sala en texto grande, oscuro sobre fondo claro o claro sobre fondo oscuro. No los relegués a letra pequeña ni gris tenue. La cama orienta, el ingreso identifica.
2. **Día hospitalario.** Visible con alto contraste antes de los diagnósticos. Si no se puede calcular con certeza, conservá la fecha disponible sin inventar el día.
3. **Diagnósticos.** Enumerados y siempre a la vista debajo del encabezado, sin abrir otra sección. Conservá su grado de certeza.
4. **Anamnesis.** Lo que refiere el paciente. En el primer pase, motivo e historia pertinente. En seguimiento, lo que relata desde el pase previo.
5. **Examen físico.** Lo observado y medido, con su momento. No presentar el examen anterior como actual.
6. **Novedades.** En el primer pase, estudios iniciales y hechos relevantes conocidos hasta entonces. En seguimiento, cambios y resultados conocidos desde el último pase, incluso si la muestra es anterior. Compará solo los valores pertinentes, con fecha, unidad y fuente. Diferenciá una indicación de su ejecución.
7. **Pendientes.** Acción completa, responsable, condición, plazo y estado cuando consten. Diferenciá una espera de una tarea realizada.

Separá visualmente los bloques. La meta es ubicar una sección en tres segundos, sin tener que leer todo el mensaje. Usá cuadros breves cuando faciliten una comparación. Antes de implementar cambios visuales, mostrá la propuesta al propietario para que pueda corregirla y aprobarla. La secuencia está acordada. El diseño de pantalla y su comportamiento en Telegram para iPhone siguen pendientes de validación.

## Cambios de dirección que importa recordar

- **27 de octubre de 2026, antecedente.** En una conversación de diseño recuperada por Astra, el usuario pidió organizar su internado en un hospital con expedientes de papel. Quería un método que pudiera usar por su cuenta. Esta fecha corresponde a la necesidad original. La primera especificación de Ronda MD que pudimos fechar es posterior.
- **30 de noviembre, captura discreta.** La [especificación v0.2](https://github.com/carlosmvks1/internado/blob/082602e1188a092f1b17f5bcfe9ad69f0f9bae0f/docs/historico/v0.2/spec-v0.2.md) prevé escribir en Telegram sin interrumpir el pase, recibir 👍 después del guardado y procesar a demanda. El bot debe funcionar sin una computadora personal encendida. Ante mala señal, la ausencia de confirmación deja el guardado sin verificar. El [registro de v0.1](https://github.com/carlosmvks1/internado/commit/d1f1926) informa una prueba en el teléfono.
- **30 de noviembre, evaluación.** El [cambio de v0.2](https://github.com/carlosmvks1/internado/commit/91fc6d9) documenta prioridades por reglas y conjuntos separados para ajuste y validación reservada. Claude atribuye la separación al riesgo de sobreajuste tras probar repetidamente el mismo lote. Conservar casos inéditos para comprobar generalización. [v0.5.0](https://github.com/carlosmvks1/internado/commit/6044447) retiró las prioridades.
- **5 de diciembre, recuperación y modelo.** El [PR #2](https://github.com/carlosmvks1/internado/pull/2) recuperó el código del Worker. El [PR #3](https://github.com/carlosmvks1/internado/pull/3) conserva la historia inicial en otra rama. Claude informó que comparó cuatro casos tras un borrador vacío y eligió gpt-oss-120b. La [secuencia de versiones](VERSIONES.md) documenta el cambio en v0.2.2. Una prueba tan pequeña no establece fiabilidad clínica.
- **5 de diciembre, botones.** v0.3 agrupó el borrador en un mensaje e incorporó reparación del webhook. Según Claude, una duda del usuario motivó aclarar que confirmar agrega a pendientes. Marcar una tarea como hecha exige otra acción.
- **7 de diciembre, plazos.** El alcance de v0.4 era organizar tiempos y seguimiento sin inferir plazos clínicos. Según Claude, el usuario rechazó quitar advertencias nocturnas basándose solo en un umbral de doce horas. La [sección 11 de gestión temporal](v0.4-gestion-temporal.md) confirma que v0.4.1 conservó las advertencias de plazos ambiguos.
- **7 y 8 de diciembre, interfaz.** [UX 2.0](ux-2.0.md) orientó el tablero y las fichas de v0.4.2 y las correcciones de v0.4.3. La propuesta de v0.4.4 incluía «Hacer ahora» ligado a prioridades. No figura como despliegue independiente en el registro. Las decisiones posteriores de jornada prevalecen sobre ese diseño.
- **8 y 9 de diciembre.** Una bandeja con demasiadas tareas por cama motivó organizar la ficha. El objetivo se amplió a conservar observaciones, interpretación atribuida al equipo, razones y relaciones entre datos. Se exploró la grabación del pase. No es un requisito de la primera versión.
- **12 al 14 de diciembre.** Las revisiones de fidelidad derivaron en regresiones y controles de evaluación. Se decidió avanzar también en la jornada y la interfaz sin activar una evaluación de pago. La Mini App pasó de prototipo a integración compartida. [Integración](mini-app-jornada.md).
- **14 de diciembre, tablero.** Se descartó limitar el chat a captura y avisos, ocultar automáticamente vencidas de más de 24 horas y multiplicar botones numéricos. F0 corrigió recortes y vínculos ambiguos. F1 adoptó el tablero y censo nativos de la alternativa D3. [Alternativas](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/docs/investigacion-ux/D3.md).
- **14 de diciembre, ficha.** El flujo de navegación recibió una valoración favorable. Sigue pendiente hacer la información legible para una persona durante el pase. Una propuesta anterior de rediseñar el conjunto de la Mini App queda detrás de esta necesidad. Evitar un bot adicional para la investigación visual. Toda prueba que toque el bot real requiere su propio alcance.
- **14 de diciembre, colaboración.** Astra coordina y revisa. Claude aporta una segunda perspectiva o ejecuta un encargo acotado. La memoria común se prepara antes de automatizar el intercambio. [Plan](COLABORACION.md).

## Alcance de la reconstrucción

La memoria se apoya en los mensajes disponibles sobre el flujo personal, el bot, las revisiones de IA, la integración y la ficha. Para las etapas sin conversación original accesible, usá el código, los documentos históricos y los traspasos como evidencia indirecta. Las fotografías mencionadas en conversaciones previas no constituyen una colección validada de plantillas. El 15 de diciembre se contrastó el [aporte de Claude](https://github.com/carlosmvks1/internado/commit/0bb6cb505842ae3b55eed1cbc79532607c9c2180) con los documentos históricos y los mensajes originales disponibles en ChatGPT. Claude informó haber recorrido completas sus sesiones del 30 de noviembre y del 5 al 8 de diciembre. Del 9 al 15 de diciembre solo revisó los últimos mensajes. Queda pendiente cubrir ese intervalo por partes y comprobar si hay correcciones adicionales.

### Discrepancias y revisiones abiertas

- **Privacidad.** Claude señaló dos notas del bot usadas en la comparación inicial cuyo origen ficticio no quedó acreditado. No se ha determinado si contenían información real. Antes de reutilizar material anterior, verificar procedencia y autorización por una vía privada. Mantener las pruebas con datos inventados. Las siglas por sí solas no garantizan anonimización. Antes del uso asistencial real, comprobar autorización institucional, condiciones de los proveedores y medidas de protección según la especificación original.
- **Publicación.** Claude informó que la revisión de casos de borde de v0.4 ocurrió después de su despliegue. El registro distingue las candidatas v0.5.x y v0.6 de la publicación integrada v0.6.1. En futuras entregas documentar por separado pruebas previas y comprobaciones posteriores.
- **Costo.** En la revisión del 14 de diciembre se mantuvo el gasto adicional en USD 0. Incluso dentro de la cuota gratuita, una evaluación real de Workers AI requiere autorización expresa.

## Cómo registrar una decisión nueva

Anotar fecha local, problema, decisión, razón, evidencia y qué acuerdo anterior reemplaza. Marcar como propuesta lo que requiere validación. Si cambia el comportamiento, enlazar la prueba y el commit que lo demuestra. Si cambia la versión desplegada, actualizar también el registro de versiones con evidencia operativa.
