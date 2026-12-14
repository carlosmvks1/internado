# Candidata v0.5.7 · cierre de la ronda de correcciones del validador

Fecha: 14-12-2026. Sin llamadas al modelo, sin consumo de presupuesto, sin despliegue, sin migraciones
remotas y sin cambios a la Mini App.

## 1. Identificación

| | |
|---|---|
| Rama | `claude/intelligent-mayer-2uoh2h` |
| Versión | `0.5.7` (`package.json`, `/ayuda`) |
| Identificador de evaluación (gpt-oss-120b) | `1a2338c7640c1bb65d930cac48f620277a8ac6f0d6ed04730abf7ec840504f57` |
| Huella del código | `7a25977e91fe63d174be296b2f54ef446cedd92519c660b0c1c6198a559503ec` |
| Huella del prompt (sin cambios) | `2f31a44253508ebaac0857b11aa84f542f3c24f23c9772b85506a74f4a91cfdb` |
| Huella del evaluador (sin cambios) | `24e6b1183b2cb80aec49b6a033391738461c0935e403279860b5097e24fb8879` |
| Migraciones | 0001–0006, sin cambios de esquema (0006 sin aplicar en D1) |

## 2. Alcance

Solo los cuatro hallazgos críticos de la auditoría de Codex sobre `e6da128`. Con esta versión se cierra
la ronda de correcciones del validador: lo secundario queda en §6 como trabajo pendiente y el desarrollo
pasa al producto (v0.6, `/ronda`).

## 3. Reproducción (antes de corregir)

`test/auditoria-057.test.ts`, escrito antes de tocar el código. Sobre v0.5.6: **6 pasan** (los
controles B1.3, B2.6, B3.4–B3.6 y B4.2) y **18 fallan**, cada una por el motivo del hallazgo:

| Hallazgo | Casos | v0.5.6 | v0.5.7 |
|---|---|---|---|
| 1. Aislamiento con «C1 … C2 …» sin «:» (registrados y sin registrar) | B1.1–B1.2 | cita «Hb 9. C2 Hb 14» guardada | cita «Hb 9»; contexto y solicitud sin 14 |
| 2. Valor ↔ concepto (Hb→Glucosa, Na→K, furosemida→omeprazol, vía perdida, retirar→colocar; citas literales, parciales y nulas) | B2.1–B2.5c | guardados sin aviso | ⛔ texto, nada se guarda |
| 3. Cancelación en una nota posterior no citada (misma etiqueta, cama ↔ siglas, siglas ↔ «C1») | B3.1–B3.3 | tarea guardada | ⛔ vigencia, no se guarda |
| 4. «Usar la frase de la nota» con dos tareas de la misma frase | B4.1 | ambas reciben la frase completa | cada una su parte y su horario |

Controles que siguen pasando: «C3 bajo, C4 normal» no es una cama; paráfrasis del mismo dato
(«Hemoglobina 9», «Hb bajó a 9», «Sodio 140»); cancelación de otro paciente; cama reutilizada por otro
paciente; cancelación anterior al pedido; frase que no se puede repartir (no se ofrece).

## 4. Correcciones (invariantes, sin diccionarios)

Detalle en `docs/v0.5-expediente.md` §5i.
1. **Identidad del paciente.** «C<n>» al empezar una oración es una cama si está registrada o si la nota
   lista otras camas así. Las siglas mandan sobre la cama: la cama reutilizada no une pacientes. «cama 1»
   y «ABC» se unen solo con un ingreso activo inequívoco (los ingresos activos ahora se pasan con su cama).
2. **Concepto del valor.** La cláusula de la pieza que nombra un valor comparte al menos una palabra con la
   cláusula de la nota que lo nombra (o un sinónimo de la lista corta existente; se agregó «O2» =
   oxígeno). La vía se busca en la cláusula del valor aunque no haya cita. Dos infinitivos distintos
   (fuera de las equivalencias de la tabla) son una acción distinta, también en indicaciones.
3. **Vigencia.** Se suman las notas posteriores del lote, filtradas por paciente. Una nota sin paciente se
   incluye y se revisa; la de otro paciente (o de otro en la misma cama) no.
4. **Frase de la nota repartida.** Una frase coordinada que abarca varias piezas se reparte por lo que
   cada pieza tiene de propio; la parte sin verbo hereda el de la frase. Sin reparto inequívoco no se
   ofrece la frase y la alerta pide editar la pieza.

## 5. Resultados

- `npm test`: **261/261** (237 anteriores + 24 nuevas). Ninguna prueba ni grabación existente cambió de
  expectativa. `tsc --noEmit` limpio.
- 23 respuestas grabadas del piloto, medidas con el mismo evaluador (`comparar-versiones.ts`):

| | v0.5.6 | v0.5.7 |
|---|---|---|
| Hechos recuperados / fieles (de 62) | 62 / 59 | 62 / 59 |
| Errores graves que el usuario no vería | 0 | 0 |
| Intervenciones humanas | 8 | 8 |
| Bloqueos innecesarios | 0 | 0 |
| Casos de auditoría anteriores | 25/25 | 25/25 |

Un primer intento bloqueaba «Oxígeno por cánulas nasales a 2 L» (grabación `indicaciones`): el nombre del
valor se comparaba solo con la palabra anterior, y la vía con toda la oración. Se corrigió comparando la
cláusula completa y buscando la vía en la cláusula del valor; la grabación vuelve a 0 bloqueos
innecesarios sin tocar su expectativa.

## 6. Trabajo pendiente (no crítico, documentado y fuera de esta ronda)

Por importancia:
1. **Paráfrasis sin palabra en común** («cánulas» por «puntas» sin otra palabra compartida, «GB» por
   «leucocitos»): quedan en revisión. Seguro, pero agrega intervenciones.
2. **Vigencia entre lotes.** Solo se miran las notas del mismo /procesar. Una cancelación enviada en un
   lote posterior no se compara con las tareas ya guardadas: el usuario la ve como pieza nueva.
3. **Nota sin paciente** posterior con «cancelar X»: bloquea las piezas X de todos los pacientes del lote.
4. **Reparto de la frase** solo por «,», «y», «e»; listas con «luego», «después» o paréntesis no se reparten
   (se pide edición).
5. **«C<n>» sin registrar** en una sola oración no se reconoce como cama.
6. **Valor de otra cláusula de la misma oración** (desde v0.5.5): «glucometría c/6h, avisar a R1 si
   glucometría mayor de 250» bloquea la pieza «Glucometría c/6h» porque el «>250» comparte el dato. Es
   seguro, pero es un bloqueo innecesario; apareció en la demostración de v0.6 y el usuario lo resuelve con
   «Mantener el texto propuesto».
7. Lo heredado de v0.5.6 §7: valores cualitativos, fechas y horas como momento, «tampoco», verbos
   conjugados, listas cortas de vías y unidades.

## 7. Evaluación con el modelo real

No se ejecutó. La evaluación diagnóstica de `candidata-v0.5.6.md` §8 sigue preparada y sin autorizar;
si se autoriza, usar el identificador de §1. Presupuesto de gasto adicional autorizado hoy: USD 0.
