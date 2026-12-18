# Cómo funciona Ronda MD

[Inicio](../README.md) · [Versiones y ramas](ESTADO.md) · [Casos de prueba](ACEPTACION.md)

Esta guía describe la base v0.6.1 y señala los cambios de F1 por separado. La coordinación entre Astra y Claude pertenece al desarrollo del software. Los datos de la aplicación se procesan con las herramientas configuradas en el Worker.

## Recorrido de una nota

1. **Entrada.** [index.ts](../src/index.ts) recibe el webhook de Telegram y conecta el bot, la cola y los eventos programados del Worker. [bot.ts](../src/bot.ts) interpreta comandos, botones y respuestas. El texto se guarda en D1 mediante [db.ts](../src/db.ts).
2. **Procesamiento.** [process.ts](../src/process.ts) reserva las notas de un lote. Las nuevas quedan para el siguiente. El consumidor utiliza [interpreter.ts](../src/ai/interpreter.ts) con Workers AI. El modelo predeterminado es `@cf/openai/gpt-oss-120b` y admite configuración. Es inferencia con instrucciones y validaciones, sin entrenamiento de un modelo propio.
3. **Validación.** [Esquema](../src/ai/schema.ts), [validación](../src/ai/validate.ts) y [fidelidad](../src/ai/fidelity.ts) comprueban la propuesta frente al original. Se revisan vínculos, cifras, certeza y cláusulas. El borrador permite resolver dudas, corregir y descartar. Conservar la nota si falla el modelo y evitar que un reintento duplique registros.
4. **Confirmación.** El usuario resuelve las propuestas. Las piezas se relacionan con fuentes e ingresos y los encargos confirmados alimentan la jornada. [Flujo en Telegram](v0.5-flujo-telegram.md) y [procesamiento por piezas](v0.5-flujo-piezas.md).
5. **Consulta.** [ronda.ts](../src/ronda.ts) construye la jornada. [board.ts](../src/board.ts), [views.ts](../src/views.ts), [messages.ts](../src/messages.ts) y [telegram.ts](../src/telegram.ts) intervienen en organización y presentación. F1 añade [f1.ts](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/src/f1.ts) y [f1Flow.ts](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/src/f1Flow.ts) para vistas y navegación. El tablero se calcula desde datos guardados sin pedir al modelo que asigne prioridades.

## Qué pertenece a quién

| Entidad | Información | Invariante |
|---|---|---|
| Paciente | Identificador interno, alias, sexo y antecedentes | Las siglas pueden repetirse. Confirmar si es la misma persona. |
| Ingreso | Edad, servicio, sala, fecha, diagnósticos, estado y episodios de ubicación | Un reingreso tiene su propia cronología. Solo un ingreso activo por paciente. |
| Cama | Ubicación con intervalo temporal | Solo un ingreso activo por cama. No reasignar por el ocupante actual. |
| Registro | Dato clínico, impresión, motivo, indicación o resultado, con fecha, fuente y frase de respaldo cuando procede de una nota | No mezclar ingresos, fuentes ni certeza. La hora de anotar no demuestra cuándo se tomó una muestra. |
| Tarea | Acción, estado, plazos y relación con el ingreso cuando se conoce | Separar las generales, las que requieren vínculo y las de egresados. Egresar conserva el historial. |

**Correcciones que no deben confundirse.** Deshacer un cambio de tarea y reabrir una tarea hecha son operaciones distintas. La ayuda de v0.6.1 indica una ventana de 15 minutos para deshacer. Corregir un egreso accidental recupera el mismo episodio sin apropiarse de una cama reutilizada. Un nuevo ingreso abre otro episodio. Al cerrar la jornada, las notas sin procesar siguen en la bandeja.

Referencias de implementación en [patients.ts](../src/patients.ts), [patientFlow.ts](../src/patientFlow.ts), [migración 0006](../migrations/0006_patients.sql) y [diseño del expediente](v0.5-expediente.md). Las migraciones 0001 a 0006 describen la evolución del esquema. Su presencia en Git no demuestra su aplicación a una base remota.

## Jornada y Mini App

- [time.ts](../src/time.ts) y [reminders.ts](../src/reminders.ts) manejan plazos, seguimiento y reintentos. La jornada usa la zona horaria configurada, normalmente Honduras. Guardar una tarea y ajustar avisos son pasos separados. Revisar ambos en fallos parciales.
- [miniApp.ts](../src/miniApp.ts) sirve la página cuando está habilitada y valida los datos firmados de Telegram, la cuenta permitida y la vigencia de 15 minutos para las consultas. [miniData.ts](../src/miniData.ts) comprueba ingreso y versión antes de escribir. Ante un conflicto, refrescar y revisar los datos.
- [miniPage.ts](../src/miniPage.ts) y [miniClient.ts](../src/miniClient.ts) presentan jornada, pacientes y borradores. La interfaz vuelve a consultar al recuperar visibilidad y periódicamente, con condiciones para proteger ediciones. Una vista abierta puede quedar rezagada. Hay límites de carga, entre ellos 100 ingresos y 100 tareas abiertas visibles en la lista. Ver [límites y pruebas](mini-app-jornada.md).
- [miniConsult.ts](../src/miniConsult.ts) prepara la interconsulta con datos seleccionados del ingreso. [compose.ts](../src/compose.ts) prepara solicitudes de estudios con fuentes y faltantes. [narrative.ts](../src/ai/narrative.ts) participa en la redacción asistida. Redactar, solicitar y obtener respuesta son acciones distintas.

## Cómo interpretar la evidencia sobre IA

El incidente de evaluación dejó 84 de 120 corridas completas sin conservar las respuestas originales de ese lote. La evaluación compartía cuota con el bot. Los controles posteriores incluyen trazas progresivas, reanudación, identificación de versión, reservas y conciliación. El [informe de consumo](eval/presupuesto.md) separa gasto equivalente y cuota. Un saldo histórico no autoriza uso futuro.

La [comparación de v0.5.7](eval/comparacion-v0.5.7.md) reutilizó **23 respuestas guardadas** de un piloto. De 62 hechos recuperados en su paciente, 59 fueron fieles. Tres cambios de acción o destino quedaron señalados. La evaluación con llamadas nuevas seguía pendiente según la [ficha de candidata](eval/candidata-v0.5.7.md). Ese conjunto no representa todas las notas posibles.

Para investigar una discrepancia, comparar por separado nota original, respuesta del modelo, transformación del validador, criterio del evaluador y texto final que ve el usuario. Empezar con ejemplos locales y casos guardados. Las reglas operativas del [documento de evaluación](eval/seguridad.md) tienen referencias de versión históricas. Verificar la candidata antes de usarlas.
