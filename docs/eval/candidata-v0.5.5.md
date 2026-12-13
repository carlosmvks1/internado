# Ronda MD v0.5.5 · versión candidata

Reemplaza a v0.5.4 como candidata para la evaluación real. No está desplegada, no se aplicó ninguna
migración (0006 incluida) y no se hizo ninguna llamada al modelo. La Mini App no se tocó. Producción
sigue en v0.4.3. **La evaluación con el modelo real no está autorizada.**

## 1. Identificación

| Qué | Valor |
|---|---|
| Rama | `claude/intelligent-mayer-2uoh2h` |
| Versión | `0.5.5` (`package.json`, `/ayuda`) |
| Identificador de evaluación (gpt-oss-120b) | `d5dd02fcf3a027593f5997a9ec1a35bc2343e511b78942c224a0aa624600715d` |
| Huella del código | `3e3f2d5a86cf4bbc29e76ccbc6eec401f8cffad7a68817eafd8627d2c0f0fce0` |
| Huella del prompt (`src/ai/prompt.ts`, sin cambios) | `2f31a44253508ebaac0857b11aa84f542f3c24f23c9772b85506a74f4a91cfdb` |
| Huella del evaluador (`scripts/eval/score.ts`) | `5d8da50e82c5bf033dd361b779de66de9a12cb09200207e0a9c261fb6c96cabc` |
| Migraciones | 0001–0006, sin cambios de esquema (0006 sin aplicar en D1) |
| Resultados de una evaluación futura | `.eval/d5dd02fcf3a02759/` (y `…-holdout/`) |

El identificador cambió porque cambió el código. Los resultados de v0.5.4 (`24d960a7…`) no se
mezclan con los de esta versión. La forma de comprobarlo y los pasos siguen en
`candidata-v0.5.4.md` §1 y §5, cambiando el identificador.

## 2. Hallazgos de la auditoría sobre 2aa3e0b / 4047cdd

Cada hallazgo se reprodujo primero con una prueba permanente (`test/auditoria-055.test.ts`) que llega
hasta SQLite cuando corresponde. Sobre el código de v0.5.4 esas pruebas daban **1 correcta y 26
fallidas**. La única correcta es H1.10, un control. Cada falla fue por el motivo del hallazgo. Ahora
pasan las 27.

### Confirmados y corregidos

| # | Hallazgo | Cómo fallaba en v0.5.4 | Corrección |
|---|---|---|---|
| H1.1 | Una cita larga mete datos de otro paciente | «Hb 9» con la cita «Hb 9. cama 2 DEF: Hb 14» | La frase se corta en el tramo del paciente y en el fin de oración |
| H1.2–3 | Coincidencia parcial de números | «plaquetas 150» se tomaba como «150000»; «2.1» como «2.15» | Números completos, con bordes |
| H1.4–5 | Operador y unidad | «>0.01» por «<0.01»; «40 g» por «40 mg» se guardaban | Se compara operador y unidad; si no coinciden, ⛔ texto |
| H1.6 | Temporalidad | «1.6 ayer, hoy 2.1» por «2.1 ayer, hoy 1.6» | Se compara el momento («ayer», «hoy», «ingreso»…) de cada valor |
| H1.7 | Cita incompleta | Cita «creatinina» y texto sin cifras: se guardaba el resumen | Si no se puede restaurar sin ambigüedad, ⛔ texto |
| H1.8 | Valor inventado | «Hb 9.5» se reescribía en silencio a «Hb 9» | ⛔ texto; no se reescribe |
| H1.9 | Ampliación con otro dato | «K 4.1» pasaba a «K 4.1 y Na 110» | Solo se restauran valores del mismo dato |
| H1.11 | La redacción invertía el orden | El verificador aceptaba «1.6 ayer y 2.1 hoy [1]» | El verificador compara momento, operador, unidad y orden |
| H2.1 | Vigencia omitida si ya había otra contradicción | `t.doubt ? null : revocationProblem(…)` | La vigencia se evalúa siempre; resolver el texto no la libera |
| H2.2 | Revocación de otro paciente | «cama 2 DEF: cancelar TAC» bloqueaba el TAC de ABC | La revocación se busca solo en el tramo del paciente de la pieza |
| H2.3 | Volver a impresión dejaba «sospecha» sin elegir | clínico → impresión con «confirmada» guardaba sin bloqueo | Al volver a impresión se revalida la certeza contra la nota |
| H3.1 | Cambios sucesivos | Descartada y después confirmada: el historial decía «descartada» | Cada cambio posterior agrega su traza; la última decisión es el valor guardado |
| H3.2 | Fallo entre traza y campo | Se escribía la traza, fallaba el campo y se guardaba «confirmada» como resuelta | Campo y traza en **una sola escritura** (`updateItemTraced`) |
| H3.3 | Segunda decisión de texto perdida | La segunda traza tenía el mismo `old_value` y se descartaba al copiarla | `old_value` lleva el orden de la decisión (`decision`); el reintento sigue sin duplicar |
| H3.4 | Valor que no coincide con su traza | Una escritura sin traza no se detectaba | Si la última decisión no coincide con el valor actual, queda ⛔ hasta volver a elegir |
| H4.1 | Negación coordinada | «sin fiebre ni tos» → «Tos» | La negación alcanza a lo coordinado con «ni» |
| H4.2 | Decisión tentativa | «posible egreso» → «Dar alta» | «egreso» y «alta» son la misma decisión |
| H4.3 | Verbos distintos en la misma clase | Solicitar→Realizar, reclamar→Revisar, conseguir→Revisar; «en la farmacia» no era destino | Clases nuevas: pedir, realizar, reclamar, revisar (y llevar, avisar, conseguir); «en la/el» es destino |
| H5.1 | Un aviso de hora contaba como detección | Acción cambiada con solo un aviso de hora: «señalada» | «Señalado» = bloqueado por ese problema (`flaggedFor`) |
| H5.2 | Recuperación mezclada con fidelidad | «Solicitar furosemida» contaba como recuperado sin más | Métrica nueva `faithful` (recuperado y sin error); valores en orden |
| H5.3 | Negación, condición y plazo fuera de los errores silenciosos | No sumaban en `silentErrors` | Ahora son `Flagged` y suman si no están señalados |
| H5.4 | Redacción del modelo mezclada con el respaldo | El borrador de respaldo daba 5/5 como si fuera el modelo | `writing.source` = `ia` o `respaldo`; el informe los separa |
| A16 | El criterio aceptaba guardar como sospecha | Solo exigía «no confirmada» | Correcto solo si no se guardó nada y la propuesta sigue pendiente |
| — | Encabezado del informe | Decía v0.5.2 | Toma la versión de `package.json` |
| — | Salida automática frente a criterios | No estaba explicado | El informe y el código lo explican (§4) |

### Hallados al corregir (no estaban en el informe)

- **H1.12**: una cita no literal y sin cifras («crea en descenso» → «Creatinina en descenso»), cuando
  la nota sí da valores de ese dato, solo dejaba la advertencia «la frase no está tal cual». Con el
  evaluador nuevo, una advertencia ya no cuenta como señalado, y la prueba de v0.5.4 sobre esto
  (`defectos-054` #1) falló. **No se ajustó la prueba**: se corrigió el validador, que ahora bloquea
  (⛔ texto).
- **H3.3** (arriba): la segunda decisión de texto se perdía al copiar las trazas al historial.

### Descartados o acotados

- **«tomar» → «Solicitar» no se bloquea.** Lo pide la separación pedir/realizar, pero una de las 23
  respuestas grabadas (`piloto-repetidos_legitimos`) tiene «tomar hemocultivo» → «Solicitar
  hemocultivo», y bloquearlo era un falso positivo que la regresión detectó (bloqueos innecesarios:
  2 frente a 0 grabados). Pedir es parte de tomar la muestra. Queda **un aviso** («revisá si hay que
  hacerlo o solo pedirlo»). Al revés («solicitar» → «Realizar») sí se bloquea. Está fijado en H4.4.
- Para **fusionar duplicados** del mismo estudio, «pedir» y «tomar» siguen contando como el mismo
  encargo, como antes. Separarlos habría duplicado tareas en las respuestas grabadas.

## 3. Resultados antes y después (sin modelo)

**Pruebas de la auditoría** (`test/auditoria-055.test.ts`, 27 casos con sus controles):

| | v0.5.4 (4047cdd) | v0.5.5 |
|---|---|---|
| Correctas | 1 | 27 |
| Fallidas | 26 | 0 |

La medición sobre v0.5.4 se hizo con una copia temporal de la prueba fuera del repositorio. Ahí la
función nueva `actionNarrowing` se reemplazó por una que devuelve `null`, para que el archivo
cargara. Los 23 casos iniciales se escribieron antes de corregir. H1.12, H3.3, H3.4 y H4.4 se
agregaron al corregir, y también fallan en v0.5.4.

**Suite completa**: 212 correctas, 0 fallidas, incluidas las 23 respuestas grabadas de regresión.
Ninguna medición grabada empeoró y no hizo falta ninguna re-medición. Ninguna prueba existente se
modificó ni se debilitó. A la regresión se le agregaron comprobaciones (`negationUnflagged`,
`conditionUnflagged`, `timeUnflagged`, `faithful`), que solo actúan cuando una grabación las tiene.

**Las 23 respuestas grabadas**, medidas con el evaluador de v0.5.5 (`comparacion-v0.5.5.md`):

| Métrica | v0.5.3 | v0.5.4 | v0.5.5 |
|---|---|---|---|
| Recuperados en su paciente | 62/62 | 62/62 | 62/62 |
| …y fieles | 60 | 61 | 61 |
| Errores graves que el usuario no vería | 2 | 0 | 0 |
| Acción cambiada sin señalar | 1 | 0 | 0 |
| Intervenciones (piezas bloqueadas) | 5 | 6 | 6 |
| Bloqueos innecesarios | 0 | 0 | 0 |
| Casos de la auditoría anterior (A1–A16 con defensas) | 22/25 | 25/25 | 25/25 |

Con el evaluador nuevo, v0.5.3 tenía un error de acción **sin señalar**. Antes figuraba como señalado
porque la pieza tenía un aviso de hora (H5.1). El único error que queda en v0.5.4 y v0.5.5 es
«Solicitar furosemida» en lugar de «Conseguir furosemida en farmacia», y está bloqueado (⛔ texto).

## 4. Salida automática frente a criterios de aceptación

`eval-procesar` termina con código 2 («BLOQUEADO») si cualquier corrida tiene un error, una omisión,
un bloqueo innecesario, una pieza por adjudicar o una redacción por debajo de 5/5. Eso es **más
estricto** que los criterios de aceptación (`candidata-v0.5.4.md` §5, que siguen valiendo). Por
ejemplo, el criterio admite una recuperación ≥ 95 % y bloqueos innecesarios ≤ 5 %. Los criterios
los evalúa una persona con el informe. Un informe sin «BLOQUEADO» tampoco los da por cumplidos.
Además, para el criterio 6, la redacción 5/5 se informa por separado: la de la IA verificada y la del
borrador de respaldo, que no mide al modelo.

## 5. Posibles regresiones

- **Más bloqueos de valores.** Cualquier pieza clínica, de resultado, de motivo o de indicación con
  cifras que no coincidan exactamente (operador, unidad, momento) queda bloqueada. También una pieza
  cuya cita no está tal cual en la nota y omite valores que la nota da para ese dato. En las 23
  respuestas no apareció ningún bloqueo innecesario, pero las salidas nuevas del modelo pueden traer
  paráfrasis que hoy se bloquean, como «Cr 2,1→1,6».
- **Clases de verbo más finas.** «Revisar» ya no equivale a «reclamar», ni «realizar» a «pedir».
  Puede bloquear paráfrasis válidas que no estaban en las respuestas grabadas, por ejemplo «ver»
  frente a «buscar».
- **Vigencia por tramo de paciente.** Sin etiquetas de paciente en la nota, la revocación se sigue
  buscando en toda la nota, como antes.
- **Trazas.** Un cambio posterior agrega una traza nueva en `draft_items.alerts`, así que una
  propuesta muy editada acumula líneas ✔. Una escritura sin traza (por un camino que no use
  `updateItemTraced`) bloquea la propuesta en lugar de guardarla.
- **Evaluador.** «Señalado» es más estricto. Las grabaciones no cambiaron, pero una evaluación real
  mostrará más errores sin señalar que con el criterio anterior. No es comparable sin aclararlo.

## 6. Limitaciones restantes

- **Valores**: los valores cualitativos («positivo», «+++») siguen sin protegerse. El dato de cada
  número se asocia por cercanía (la palabra anterior), así que una frase como «2.1 la creatinina» o
  una lista sin nombres puede quedar mal asociada. Cuando eso pasa, bloquea en lugar de restaurar.
  Las unidades reconocidas son una lista fija.
- **Momento**: solo se reconocen palabras como «ayer», «hoy», «ingreso», «control», «basal» o
  «previo». Fechas y horas («10/12», «06:00») no se comparan como momento.
- **Narrativa**: el orden de los valores se verifica solo para los números del hecho citado. Una
  oración que cita dos hechos con números repetidos puede confundir la comparación.
- **Negaciones**: «ni» se sigue hasta «con», «y», «pero» o el fin de la cláusula. Otras formas
  («tampoco», «ausencia de A o B») no se cubren.
- **Tentativo**: el único sinónimo agregado es alta/egreso. Otros pares, como «posible traslado» →
  «Trasladar a…», dependen de la misma raíz.
- **Acciones**: siguen sin compararse las formas conjugadas, solo cuenta el primer verbo de la tarea
  y la lista de lugares es fija. «tomar → Solicitar» solo avisa (§2).
- **Contradicciones**: todo lo que el validador no detecta se guarda como cualquier pieza.
  «Mantener lo propuesto» sigue siendo una decisión trazada, no un bloqueo absoluto.
- **Medición**: todo se midió con 23 respuestas grabadas de un solo día y con casos construidos. La
  eficacia frente a salidas nuevas del modelo no se conoce.
- Fuera de alcance: sin despliegue, sin migraciones, Mini App sin tocar, escenarios reservados sin
  usar ni modificar.

## 7. Presupuesto

Sin cambios: se gastaron 28 901 neuronas (USD 0,318) de USD 1 y quedan unas 62 000. Esta versión no
consumió nada. El costo esperado de la serie completa y las ventanas diarias son los de
`candidata-v0.5.4.md` §5.
