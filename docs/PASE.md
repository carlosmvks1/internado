# Presentar en el pase

16 de diciembre de 2026 · Honduras. Implementación sobre F1 (998e265). [Secuencia aprobada](https://github.com/carlosmvks1/internado/blob/954cb67a5c50f27bc8b8083218f3fc83c9ee94f7/docs/DECISIONES.md#secuencia-del-pase).

Abrí un ingreso activo desde /ronda o /pacientes y tocá **Presentar en el pase**. La pantalla y el guion siguen este orden.

1. Cama, identificación, sexo, edad, servicio y sala.
2. Día hospitalario según fecha de ingreso válida.
3. Diagnósticos enumerados.
4. Anamnesis.
5. Examen físico.
6. Novedades.
7. Pendientes y esperas.

## Registrar y presentar

- Usá **Anamnesis** para el relato y **Examen físico** para tus hallazgos. Conservá las fechas relevantes dentro de lo escrito. Los registros clínicos genéricos van en novedades sin atribuirlos al paciente ni al examen de hoy.
- En **Anotar → Resultado** podés escribir un resultado por mensaje, por ejemplo `Sodio: 140 mmol/L` (ficticio). Para comparar se exige el mismo nombre y unidad, con una observación previa anterior al dato nuevo. Se muestran fecha de la nota y fuente. No se deduce la hora de la muestra. El texto libre se conserva.
- **Guion oral** reorganiza los datos guardados sin pedir interpretación a un modelo. **Ficha completa** vuelve a la ficha de F1 con acceso a las subpantallas.
- Al final, **Marcar presentado** registra el último identificador de entrada de este ingreso. Si otra entrada llegó mientras leías, volvé a revisar antes de confirmar. Abrir una pantalla no mueve el corte. Al volver se muestran las entradas registradas después del corte, aun si la nota era anterior. Las tareas abiertas se conservan. No se cierra ninguna tarea por presentar.
- Si un ingreso egresó, volvé al censo. Los botones conservan el ingreso original aunque la cama se reutilice.

## Evidencia

El Worker usa el esquema existente hasta 0006. El corte se guarda en record_events y las secciones manuales en entries.subject. Para Telegram se intenta una edición enriquecida con cuadros. Ante rechazo de formato hay una alternativa textual. No requiere migrar D1 ni consumir Workers AI.

Node 24, comprobación de tipos, 321 pruebas locales aprobadas y empaquetado de Wrangler en seco. Los casos de prueba son sintéticos. Falta verificar la publicación y la lectura en Telegram para iPhone con un ingreso ficticio, incluida la posición de la pantalla al volver del guion.

