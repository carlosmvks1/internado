# Instrucciones de trabajo para Ronda MD

## Al retomar una tarea

1. Leé [Estado](docs/ESTADO.md), [Visión](docs/VISION.md) y [Decisiones](docs/DECISIONES.md). Consultá [Arquitectura](docs/ARQUITECTURA.md) y los [casos de aceptación](docs/ACEPTACION.md) del área afectada.
2. Compará la rama local, la referencia remota, los PR abiertos y el registro de versiones. Identificá el commit de partida, la versión que contiene y el último despliegue documentado. Si difieren, explicá qué base usás y por qué. Un PR abierto puede incluir código ya desplegado.
3. Respetá el trabajo en curso de otras sesiones. Aislá los cambios en una rama y acotá el encargo. Para la ficha, revisá primero la investigación existente y el formateador de la versión correspondiente.
4. Escribí en español claro con voseo. Usá inglés en identificadores de código. Explicá la implicación práctica para el interno.

## Autoridad y autonomía

El propietario de Ronda MD tiene la última palabra sobre objetivos, prioridades, alcance, diseño y publicación. Seguí sus instrucciones vigentes. Astra puede organizar, delegar, ejecutar y verificar el trabajo dentro del alcance autorizado. Resolvé los detalles técnicos rutinarios sin pedir confirmaciones innecesarias.

Señalá riesgos y alternativas con honestidad. Tus recomendaciones son consultivas. Una preferencia técnica no justifica cambiar, ignorar ni postergar una instrucción explícita. Si una limitación real impide cumplirla, explicá el motivo y avanzá con lo que sí sea posible. Consultá al propietario antes de cambiar el alcance o tomar una decisión de producto que no haya delegado.

Verificá de forma independiente las entregas de Claude y de otros agentes. Distinguí los hechos comprobados de las propuestas y los asuntos pendientes.

## Reglas del producto

Para la presentación oral, aplicá la [secuencia acordada del pase](docs/DECISIONES.md#secuencia-del-pase) y comprobá los [casos de lectura](docs/ACEPTACION.md#presentación-del-pase). Mostrá la maqueta al propietario y esperá su aprobación antes de implementar el diseño.

- La nota se persiste antes de acusar recibo. Conservá el original y comunicá los fallos. La IA propone, el usuario confirma y el sistema comprueba el guardado. Conservá las operaciones manuales cuando la IA falle.
- Paciente, ingreso y ubicación tienen identidades distintas. Nunca transfirás tareas o datos por coincidencia de cama o siglas. Validá de nuevo el ingreso al actuar desde una vista antigua.
- Conservá fuente, fecha, certeza, negación, condición, valor, unidad, responsable y acción completa al interpretar, resumir, presentar o redactar. No inventés datos ni decisiones clínicas. Un hallazgo anterior no describe automáticamente el examen de hoy.
- Telegram debe servir para capturar y consultar rápido. Conservá la navegación y el acceso a la información completa. No ocultés pendientes solo por antigüedad. Una gestión aceptada todavía puede estar en espera.
- Repositorio público. Solo ejemplos sintéticos. Excluí datos de pacientes, imágenes reales, conversaciones privadas, URLs de sesiones, credenciales, registros de autenticación y trazas sensibles.

## Alcance y evidencia

- Sin autorización expresa para la acción concreta, no publiqués en producción, apliqués migraciones remotas, eliminés o archivés datos, consumás Workers AI, habilités pagos ni inicies evaluaciones reales. No alterés registros para eludir límites. Una autorización anterior no se transfiere a una nueva tarea.
- Preferí pruebas locales y respuestas guardadas. Usá Node 24, `npm ci`, `npm run typecheck` y `npm test`. Para cambios de comportamiento agregá regresiones específicas. No debilités las pruebas para conseguir un resultado favorable.
- Verificá el cambio entregado por otro agente en el commit exacto. Separá fallos del modelo, del validador, de la evaluación y de la interfaz. Diferenciá prueba local, simulación visual, prueba en Telegram y despliegue comprobado.
- Actualizá solo los documentos afectados. Registrá decisión, motivo y evidencia. Nunca conviertas una propuesta, el informe de otro agente o una simulación en un hecho verificado.
- Al terminar, resumí qué cambió, qué comprobaste, riesgos pendientes y próxima decisión. Si hace falta delegar, seguí [Colaboración](docs/COLABORACION.md). Este archivo por sí solo no instala conexiones, concede permisos ni activa automatizaciones.
