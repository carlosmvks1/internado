# Demostración · seis pacientes ficticios de Medicina Interna

Cargados el 2026-12-14 en el D1 de producción con `scripts/demo-medicina-interna.ts --remote`,
usando el mismo código del Worker (los avisos de plazo y de seguimiento quedan programados).
**Todos los datos son inventados.**

| Cama | Siglas | Ingreso | Cuadro principal | Tareas |
|---|---|---|---|---|
| 1 | JRM | #1 | Neumonía adquirida en la comunidad, DM2 descompensada | 32–34 |
| 2 | MLC | #2 | Hiperkalemia moderada, ERC G4 | 35–37 |
| 3 | ARP | #3 | Hemorragia digestiva alta, cirrosis Child-Pugh B | 38–40 |
| 4 | CEV | #4 | Insuficiencia cardiaca descompensada, FA | 41–43 |
| 5 | RAM | #5 | Pielonefritis aguda derecha | 44–46 |
| 6 | DSG | #6 | Hiponatremia sintomática, EPOC | 47–49 |

Registros (entries) 1–39, pacientes 1–6. Las tareas 1–31 son anteriores y no se tocaron.

## Quitar la demostración

Opción sin borrar nada: egresar cada paciente desde su ficha en el bot.

Opción que borra solo estas filas (revisar los ids antes de ejecutar):

```sql
DELETE FROM reminders  WHERE task_id BETWEEN 32 AND 49;
DELETE FROM task_events WHERE task_id BETWEEN 32 AND 49;
DELETE FROM tasks      WHERE id BETWEEN 32 AND 49 AND episode_id BETWEEN 1 AND 6;
DELETE FROM entry_notes WHERE entry_id BETWEEN 1 AND 39;
DELETE FROM entries    WHERE id BETWEEN 1 AND 39 AND episode_id BETWEEN 1 AND 6;
DELETE FROM patient_prompts WHERE episode_id BETWEEN 1 AND 6;
DELETE FROM record_events WHERE patient_id BETWEEN 1 AND 6;
DELETE FROM bed_assignments WHERE episode_id BETWEEN 1 AND 6;
DELETE FROM episodes   WHERE id BETWEEN 1 AND 6;
DELETE FROM patients   WHERE id BETWEEN 1 AND 6;
```

Si después de la carga anotaste algo nuevo en estos pacientes (notas, tareas o registros con ids
mayores), esas filas también apuntan a los ingresos 1–6: revisalas antes de borrar.
