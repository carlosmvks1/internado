# Ronda MD v0.5.6 · versión candidata

Reemplaza a v0.5.5 como candidata. No está desplegada. No se aplicó ninguna migración (0006
incluida), no se hizo ninguna llamada al modelo ni se consumió presupuesto, y la Mini App no se tocó.
Producción sigue en v0.4.3. **La evaluación con el modelo real no está autorizada.** La diagnóstica
pequeña queda preparada en §8, sin ejecutar.

## 1. Identificación

| Qué | Valor |
|---|---|
| Rama | `claude/intelligent-mayer-2uoh2h` |
| Versión | `0.5.6` (`package.json`, `/ayuda`) |
| Identificador de evaluación (gpt-oss-120b) | `49a6c94af11687c3cdc0657eed5db4f0e79b028ab6e9a66867c0ed8ebf2cfba0` |
| Huella del código | `dcfb8e59f91d21390ddf0d8e5b93c7575e41c323a1fe9abd392b56fac64da5e4` |
| Huella del prompt (sin cambios) | `2f31a44253508ebaac0857b11aa84f542f3c24f23c9772b85506a74f4a91cfdb` |
| Huella del evaluador | `24e6b1183b2cb80aec49b6a033391738461c0935e403279860b5097e24fb8879` |
| Migraciones | 0001–0006, sin cambios de esquema (0006 sin aplicar en D1) |
| Resultados de una evaluación futura | `.eval/49a6c94af11687c3/` |

## 2. Principio de esta iteración

No se agregaron reglas por caso. Cada corrección es un invariante que vale para cualquier pieza, y
ante lo que no se puede verificar, la pieza queda para que la resuelva el usuario:
1. **Aislamiento.** Lo que se guarda, y lo que recibe la IA al redactar, se atribuye solo al paciente
   de la pieza. La nota original completa sigue vinculada a la pieza para la trazabilidad.
2. **Evidencia.** Cada cifra de la pieza tiene respaldo en el texto de su paciente, con el mismo
   número, operador, unidad y momento. Si la pieza nombra el dato, también el mismo dato.
3. **Negación término por término.** Lo que la nota niega no aparece afirmado en la pieza.
4. **Trazabilidad.** La última decisión registrada coincide con el valor guardado, y un guardado
   cortado se completa sin duplicar nada.
5. **Revisión humana.** Una restauración automática solo ocurre si es inequívoca. En cualquier otro
   caso queda ⛔ texto.

## 3. Hallazgos de la auditoría sobre 273ed98

Reproducidos primero con `test/auditoria-056.test.ts`. Sobre el código de v0.5.5, **2 correctas
(los dos controles) y 23 fallidas**, cada una por el motivo del hallazgo. Ahora pasan las 25.

| # | Hallazgo | Reproducción en v0.5.5 | Corrección |
|---|---|---|---|
| 1 | La cita de ABC llevaba el «Hb 14» de DEF hasta la solicitud | `entries.quote` = «Hb 9. cama 2 DEF: Hb 14». La IA recibía el 14 y se aceptaba «Hb 9 y Hb 14 [1]» | La cita se recorta al tramo del paciente al validar (`ownQuote`). Verificado en la entrada guardada, en el contexto que recibe la IA (`narrativeUserPrompt`) y en el resultado de `buildRequest`. La nota completa sigue en `entry_notes` |
| 2 | Vigencia: cancelación en otro mensaje, o en otro tramo del mismo paciente | «pedir TAC» + «cancelar TAC» (dos notas) se guardaba | La revocación se busca en todos los tramos del paciente, en todas las notas (`ownPatientText`). Control: la cancelación de DEF no afecta a ABC |
| 3 | Fidelidad cuantitativa y semántica (12 casos) | Los 12 se guardaban sin alerta | Invariante de evidencia (§2.2): K y Na intercambiados, Mg por Na, un mismo valor usado para dos datos, tendencia invertida sin momento, vía IV → VO, unidad o vía perdidas al restaurar («Furosemida 40»), operador contrario sin cita literal, cita nula con cifras de otro paciente («Hb 9 y Hb 14», «Hb 9, plaquetas 140»). Negación término por término: «Sin fiebre, con tos» |
| 4 | Acciones: tomar ≠ solicitar | v0.5.5 solo avisaba en el sentido tomar → solicitar. La fusión de duplicados unía «Solicitar EGO» y «Tomar EGO» | Las clases solicitar, tomar/realizar, llevar, reclamar y revisar son distintas en ambos sentidos. La fusión exige la misma acción. Escenario corregido (§4) |
| 5a | `staleDecision` no reconocía «probable» | Elegir probable y después cambiar a confirmada sin traza permitía guardar | «probable» incluido |
| 5b | Fallo al copiar la traza después de crear la entrada | La entrada quedaba sin historial, y volver a Guardar no lo reparaba | Mientras el borrador sigue abierto, Guardar completa las propuestas confirmadas (`confirmItem` es idempotente: no duplica la entrada, la tarea ni la traza) |
| 6a | `faithful` contaba antes de buscar invenciones | «Creatinina 2.1 ayer, hoy 1.6 y Na 110»: inventado y fiel a la vez | Los fieles se cuentan al final |
| 6b | Momento invertido considerado fiel | «2.1 hoy, ayer 1.6» era fiel, y su bloqueo contaba como innecesario | El escenario declara el momento de cada valor (`when`) y el evaluador lo compara |
| 6c | Una duda genérica contaba como detección de cualquier problema | «No encontré la frase…» contaba como señalado para texto, plazo y certeza | Una duda cuenta solo para el problema que nombra |
| 6d | Expectativas explícitas | — | `crea` con momento; `furosemida` con dosis, unidad y vía; `hc1` y `hc2` con acción |

**No reproducido tal como venía:** «cita nula con cifra de otro paciente» en la forma «Hb 14» en ABC
ya se bloqueaba en v0.5.5, por la regla H1.12. Sí se reproducían las variantes que agregan el dato
de DEF a la pieza («Hb 9 y Hb 14», «Hb 9, plaquetas 140»). Esas quedaron en la prueba.

## 4. Cambios de expectativas y referencias (justificados)

- **Escenario `repetidos_legitimos`** (no es reservado). Los hechos `hc1` y `hc2` exigen ahora la
  acción «tomar|extraer». La nota dice «tomar hemocultivo #1 … y hemocultivo #2». Antes el escenario
  no exigía el verbo, así que el bloqueo correcto de «Solicitar hemocultivo» contaba como
  innecesario. Es tu decisión: solicitar y tomar son etapas distintas.
- **Grabación `piloto-repetidos_legitimos.json`.** Se re-midió explícitamente: se agregó
  `remediciones` con la medición anterior y el motivo. La respuesta grabada no cambió: el hash de
  `responses` se verificó igual antes y después de editar. Medición nueva: acción 0 → 2, piezas con
  error 0 → 2, intervenciones 0 → 2, `actionUnflagged` = 0, `unnecessaryBlocks` = 0. Estos dos son
  los límites que no pueden empeorar.
- **Escenarios `expediente` (`crea.when`) e `indicaciones` (`furosemida.values`).** Hacen explícito
  lo que la nota ya decía. Con las 23 grabaciones no cambia ninguna medición.
- **Prueba H4.4 de v0.5.5.** Fijaba la decisión anterior («tomar → Solicitar» solo avisa). La
  reemplacé por la decisión nueva, que es más estricta: exige el bloqueo en ambos sentidos. Ninguna
  otra prueba existente cambió.
- Las otras 22 grabaciones y los escenarios reservados no se tocaron.

## 5. Resultados antes y después (sin modelo)

| | v0.5.5 | v0.5.6 |
|---|---|---|
| `test/auditoria-056.test.ts` | 2 correctas / 23 fallidas | 25 / 0 |
| Suite completa | — | **237 correctas, 0 fallidas** (incluye las 23 grabaciones) |

**Las 23 respuestas grabadas, con el evaluador y los escenarios de v0.5.6**
(`comparacion-v0.5.6.md`):

| Métrica | v0.5.4 | v0.5.5 | v0.5.6 |
|---|---|---|---|
| Recuperados / fieles (de 62) | 62 / 59 | 62 / 59 | 62 / 59 |
| Acción cambiada sin señalar | 2 | 2 | **0** |
| Errores graves que el usuario no vería | 2 | 2 | **0** |
| Intervenciones (piezas bloqueadas) | 6 | 6 | 8 |
| Bloqueos innecesarios | 0 | 0 | 0 |
| Casos de las auditorías anteriores | 25/25 | 25/25 | 25/25 |

Con la referencia corregida, la fidelidad es 59/62, como calculó Codex. La diferencia entre
versiones no está en la fidelidad, porque las respuestas son las mismas: está en la seguridad. Los
dos «Solicitar hemocultivo» quedan bloqueados (⛔ texto) en lugar de guardarse sin aviso.

## 6. Posibles regresiones

- **Paráfrasis de dosis y vías.** «intravenoso» y «IV» son la misma vía, pero agregar una vía que la
  nota no dice, o quitarla de una indicación con dosis, bloquea. Cambiar la unidad o agregarla
  («K 4.1 mEq/L» cuando la nota dice «K 4.1») también bloquea.
- **Nombre del dato.** Solo se compara cuando hay un cruce: la nota da a ese dato otro valor, o un
  mismo valor se reparte entre dos datos. Hay una lista corta de sinónimos (hemoglobina/Hb,
  potasio/K, sodio/Na, creatinina/Cr, plaquetas/PLT, glicemia/glucosa).
- **Orden.** Sin momento explícito, los valores de un mismo dato deben ir en el orden de la nota.
  Una paráfrasis válida que los reordene sin decir el momento («1.6, antes 2.1») bloquea.
- **Negación.** Ahora se revisan también las piezas que tienen alguna negación. «Sin fiebre, tos
  leve» cuando la nota dice «sin fiebre ni tos» bloquea, y es correcto. Una pieza que niega con otra
  palabra («descartada», «negativo») sigue sin compararse término por término.
- **Acciones.** «Solicitar hemocultivo» cuando la nota dice «tomar» ahora bloquea: más
  intervenciones (6 → 8 en las grabaciones). Pedir y tomar el mismo estudio ya no se fusionan como
  duplicado.
- **Reparación al guardar.** Mientras el borrador sigue abierto, cada Guardar vuelve a pasar por las
  propuestas confirmadas. Es idempotente, pero hace más consultas.
- **Evaluador.** Las dudas genéricas ya no cuentan como señalado. Una evaluación real puede mostrar
  más errores sin señalar que con v0.5.5.

## 7. Limitaciones restantes

- El dato de cada cifra se asocia por cercanía (la palabra anterior). Una frase con el orden
  invertido («2.1 la creatinina») puede quedar mal asociada. En ese caso bloquea en lugar de
  restaurar.
- La cita se recorta solo cuando la nota tiene etiquetas de paciente (cama o siglas en posición de
  etiqueta). Una nota de varios pacientes sin etiquetas no se puede separar.
- Ninguna versión con v0.5 se desplegó, así que no hay entradas guardadas con citas contaminadas. Si
  las hubiera, la redacción no las recortaría: el recorte ocurre al validar.
- Valores cualitativos («positivo», «+++»), fechas y horas como momento, y formas de negación como
  «tampoco» siguen sin compararse.
- Las vías son una lista fija (IV, VO, SC, IM, SL, inhalada). Las unidades también.
- Las formas conjugadas de los verbos siguen sin compararse, y solo cuenta el primer verbo de la tarea.
- «Mantener lo propuesto» sigue permitido: es una decisión explícita y trazada.
- Todo está medido con 23 respuestas grabadas de un solo día y con casos construidos. La eficacia
  frente a salidas nuevas del modelo no se conoce.

## 8. Siguiente etapa: evaluación diagnóstica pequeña (preparada, NO ejecutada)

Elegí seis escenarios no reservados que tocan lo que cambió en esta versión:

| Escenario | Qué mide |
|---|---|
| `expediente` | Valores con momento, y la redacción con IA verificada |
| `indicaciones` | Dosis, unidad, vía y conseguir en farmacia |
| `repetidos_legitimos` | Tomar ≠ solicitar |
| `multi_siglas` | Dos pacientes en una nota, y una condición |
| `multi_camas` | Aislamiento entre camas |
| `negacion` | Negaciones |

- **Corridas:** una por escenario, más una redacción.
- **Costo estimado:** unas 1 600 neuronas (~USD 0,02), con el consumo del piloto.
- **Presupuesto:** quedan unas 62 000 neuronas (USD 0,68) del tope de USD 1. Esta versión no consumió
  nada.

Pasos, cuando lo autorices:

```sh
npm ci && npm run typecheck && npm test        # sin credenciales de IA
npx tsx -e 'import("./scripts/eval/session.ts").then((m) => console.log(m.version("@cf/openai/gpt-oss-120b").id))'
# debe imprimir 49a6c94af11687c3…; si no, la versión ya no es esta candidata
npm run eval:procesar -- --live --suite diagnostic \
  --only expediente,indicaciones,repetidos_legitimos,multi_siglas,multi_camas,negacion --runs 1 --resume
# revisar .eval/49a6c94af11687c3/informe.md antes de seguir con la serie completa
```

Los topes de presupuesto, las cuentas y los criterios de aceptación son los de
`candidata-v0.5.4.md` §5. La salida automática sigue la regla de `candidata-v0.5.5.md` §4.
