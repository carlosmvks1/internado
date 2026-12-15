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

## Cambios de dirección que importa recordar

- **Octubre y noviembre de 2026.** La necesidad inicial era personal y compatible con papel. La regla histórica de guardar antes de confirmar y conservar el original aparece en el [archivo v0.2](https://github.com/carlosmvks1/internado/blob/082602e1188a092f1b17f5bcfe9ad69f0f9bae0f/docs/historico/v0.2/CLAUDE.md). Sus comandos y herramientas de prueba corresponden a esa etapa.
- **8 y 9 de diciembre.** Una bandeja con demasiadas tareas por cama motivó organizar la ficha. El objetivo se amplió a conservar observaciones, interpretación atribuida al equipo, razones y relaciones entre datos. Se exploró la grabación del pase. No es un requisito de la primera versión.
- **12 al 14 de diciembre.** Las revisiones de fidelidad derivaron en regresiones y controles de evaluación. Se decidió avanzar también en la jornada y la interfaz sin activar una evaluación de pago. La Mini App pasó de prototipo a integración compartida. [Integración](mini-app-jornada.md).
- **14 de diciembre, tablero.** Se descartó limitar el chat a captura y avisos, ocultar automáticamente vencidas de más de 24 horas y multiplicar botones numéricos. F0 corrigió recortes y vínculos ambiguos. F1 adoptó el tablero y censo nativos de la alternativa D3. [Alternativas](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/docs/investigacion-ux/D3.md).
- **14 de diciembre, ficha.** El flujo de navegación recibió una valoración favorable. Sigue pendiente hacer la información legible para una persona durante el pase. Una propuesta anterior de rediseñar el conjunto de la Mini App queda detrás de esta necesidad. Evitar un bot adicional para la investigación visual. Toda prueba que toque el bot real requiere su propio alcance.
- **14 de diciembre, colaboración.** Astra coordina y revisa. Claude aporta una segunda perspectiva o ejecuta un encargo acotado. La memoria común se prepara antes de automatizar el intercambio. [Plan](COLABORACION.md).

## Alcance de la reconstrucción

La memoria se apoya en los mensajes disponibles sobre el flujo personal, el bot, las revisiones de IA, la integración y la ficha. Para las etapas sin conversación original accesible, usá el código, los documentos históricos y los traspasos como evidencia indirecta. Las fotografías mencionadas en conversaciones previas no constituyen una colección validada de plantillas. La siguiente revisión de Claude debe aportar las decisiones ausentes o corregirlas con su fuente.

## Cómo registrar una decisión nueva

Anotar fecha local, problema, decisión, razón, evidencia y qué acuerdo anterior reemplaza. Marcar como propuesta lo que requiere validación. Si cambia el comportamiento, enlazar la prueba y el commit que lo demuestra. Si cambia la versión desplegada, actualizar también el registro de versiones con evidencia operativa.
