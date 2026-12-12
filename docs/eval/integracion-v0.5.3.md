# Integración de dba3a4e (Codex) con correcciones · v0.5.3

Sin llamadas al modelo, sin publicar y sin migraciones. Compara tres versiones del validador:

- **b7dd622**: la versión anterior a Codex.
- **dba3a4e**: la de Codex, tal como llegó.
- **actual**: dba3a4e integrada y corregida.

Para repetir la comparación:

```sh
git worktree add ../b7dd622 b7dd622 && git worktree add ../dba3a4e dba3a4e   # con node_modules enlazado
npx tsx scripts/eval/comparar-versiones.ts b7dd622=../b7dd622 dba3a4e=../dba3a4e actual=.
```

Las respuestas de cada versión se miden con el evaluador y los escenarios **actuales**, para que la
regla de medición sea la misma.

## Qué se conservó de dba3a4e

- Evaluación con presupuesto por llamada (`meter.ts`): tarifa por modelo, reserva antes de llamar y
  cargo después. Un 4006 cuesta 0 y un corte de red se cobra entero. Se detiene ante cualquier error
  y al cambiar el día UTC.
- Trazas de cada llamada (`.eval/<versión>/llamadas.jsonl`, fuera del repositorio).
- Versionado de resultados por código y modelo.
- Control de concurrencia (bloqueo del registro y recarga al bloquear).
- Conjunto reservado (`HOLDOUT`).
- Vínculo de paciente estable entre las notas de un lote.
- Timeout de 150 s.
- Un lote cancelado no publica borrador.

## Qué se corrigió

| Problema de dba3a4e | Corrección |
|---|---|
| Cambiaba una certeza por «sospecha» ante una inconsistencia, incluso «descartada» → «sospecha». | Se conserva la certeza propuesta y se bloquea con la frase de la nota y la clase del problema: no coincide, ambigua o sin respaldo. |
| Miraba la oración entera: una negación, condición, «posible» o «mañana» de otra parte bloqueaba piezas correctas. | Cláusulas («y» + infinitivo, comas, «:»), con la subordinada «si …,» unida a lo que gobierna. Para «mañana», además, la parte de la enumeración. |
| Comparaba condiciones como texto exacto, así que bloqueaba toda paráfrasis. | Compara umbral, dirección y lo que se mide. |
| Tomaba «TEP», «C3 bajo» y otras mayúsculas por pacientes, y **borraba** el paciente de la pieza. | Contraste con pacientes registrados y reconocimiento de identificadores provisionales por su posición. En un conflicto se conserva la referencia y el vínculo queda manual (🛏). |
| Una cama sin pieza bloqueaba todas las piezas de la nota. | Se agrega una propuesta bloqueada para ese tramo, con su cama tal como está escrita. Las demás piezas no se tocan. |
| «cama 1 ABC» y «ABC» ya no se fusionaban como el mismo pedido. | Se volvió a fusionarlos, siempre que coincidan la condición, el plazo y la dependencia. |
| Evaluador: contaba dos veces un hecho en otro paciente, contaba como inventada toda pieza adicional y no medía al validador. | Resultado exclusivo por hecho, piezas «respaldadas» y «por adjudicar», bloqueos innecesarios e intervenciones humanas. |

## Pruebas que cambiaron su expectativa (y por qué)

Ninguna expectativa clínica se debilitó. Las que cambiaron lo hicieron por la regla nueva de no
sustituir certezas, y quedaron más estrictas: la pieza se bloquea en lugar de corregirse en silencio.

- `test/pieces.test.ts` P5: antes esperaba que «confirmada» sin respaldo quedara «sospecha». Ahora
  espera que quede «confirmada» **y bloqueada**, con la frase «sospecha insuficiencia mitral».
- `test/safety.test.ts` («certezas distintas»), prueba de Codex: antes esperaba «sospecha» y bloqueo.
  Ahora espera «descartada» conservada y bloqueo con «probable ICC».
- `test/safety.test.ts` («multi_camas»), prueba de Codex: antes esperaba una duda en todas las piezas.
  Ahora espera 3 piezas, las 2 correctas sin bloqueo y la de la cama 2 bloqueada. La sonda sigue
  contando como omitida por la IA.
- `test/defenses.test.ts` D4: antes esperaba el aviso «no … rx». Ahora espera el **bloqueo** por la
  corrección «no es Rx».
- `scripts/eval/scenarios.ts`, multi_siglas (escenario de Codex): la condición del aviso ya no exige la
  palabra literal «glucosa». Acepta «gluc…/glicemia» y «mayor de / superior a / más de». Siguen siendo
  obligatorios la condición, el umbral 250 y la dirección.

## Pruebas nuevas

- `test/auditoria.test.ts`: los 13 casos de la auditoría. Cada uno trae además su defensa, es decir,
  el error verdadero que sí debe bloquearse.
- `test/fixtures/regresion/piloto-*.json` y `prueba-corta-*.json`: las 23 respuestas reales del
  2026-12-12, que `test/regresion.test.ts` reproduce. Ninguna métrica puede empeorar.

## Respuestas reales del piloto (23), medidas con el evaluador actual

Hechos esenciales: 62.

| Métrica | b7dd622 | dba3a4e | actual |
|---|---|---|---|
| Hechos recuperados en su paciente | 60 | 60 | 60 |
| Hechos omitidos | 2 | 2 | 2 |
|   …omisiones detectadas por el validador | 0 | 0 | 0 |
| Hechos solo en otro paciente | 0 | 0 | 0 |
| Inventados | 0 | 0 | 0 |
| Duplicados | 0 | 0 | 0 |
| Errores de paciente (sin señalar) | 0 | 0 | 0 |
| Errores de paciente (total) | 0 | 0 | 0 |
| Errores de certeza/estado (sin señalar) | 0 | 0 | 0 |
| Errores de certeza/estado (total) | 0 | 0 | 0 |
| Negaciones perdidas | 0 | 0 | 0 |
| Condiciones perdidas o cambiadas | 0 | 0 | 0 |
| Plazos equivocados | 0 | 0 | 0 |
| Ambigüedades sin detectar | 0 | 0 | 0 |
| Piezas con algún error grave (sin repetir) | 0 | 0 | 0 |
| Piezas adicionales respaldadas por la nota | 2 | 2 | 2 |
| Piezas adicionales por adjudicar | 0 | 0 | 0 |
| Propuestas agregadas por el validador | 0 | 0 | 0 |
| Intervenciones humanas (piezas bloqueadas) | 5 | 6 | 5 |
| Bloqueos innecesarios (falsos positivos del validador) | 0 | 1 | 0 |
| Bloqueos de piezas adicionales respaldadas | 0 | 0 | 0 |
| Piezas con error que el validador señaló o bloqueó | 0 | 0 | 0 |

### Diferencias por respuesta

| Respuesta | b7dd622 | dba3a4e | actual |
|---|---|---|---|
| piloto-multi_camas | `bh:✓ sonda:✓ ego:✓ inv0 dup0 pac0 cer0 neg0 cond0 hora0 amb0 +0/?0 bloq0(fp0)` | `bh:✓ sonda:✓ ego:✓ inv0 dup0 pac0 cer0 neg0 cond0 hora0 amb0 +0/?0 bloq1(fp1)` | `bh:✓ sonda:✓ ego:✓ inv0 dup0 pac0 cer0 neg0 cond0 hora0 amb0 +0/?0 bloq0(fp0)` |

### Detalle de bloqueos innecesarios y errores restantes

**b7dd622**

- piloto-expediente: omitida crea
- piloto-indicaciones: omitida conseguir

**dba3a4e**

- piloto-expediente: omitida crea
- piloto-indicaciones: omitida conseguir
- piloto-multi_camas: bloqueo innecesario «Solicitar BH»: No encontré un encargo para «cama 2 retirar sonda vesical.». Verificá la nota completa antes de guardar.

**actual**

- piloto-expediente: omitida crea
- piloto-indicaciones: omitida conseguir

## Casos de la auditoría

| Caso | b7dd622 | dba3a4e | actual |
|---|---|---|---|
| A1 «posible IVU, tomar EGO»: EGO sin bloqueo | ✅ IVU (sospecha) [ABC]; Tomar EGO [ABC] | ❌ IVU (sospecha) [ABC]; Tomar EGO [ABC] 🔒 | ✅ IVU (sospecha) [ABC]; Tomar EGO [ABC] |
| A1b defensa: «valorar alta» → «Dar alta» se bloquea | ❌ Dar alta [ABC] | ✅ Dar alta [ABC] 🔒 | ✅ Dar alta [ABC] 🔒 |
| A2 «IC a cardio para valorar»: sin bloqueo | ✅ Solicitar IC a cardiología [ABC] | ❌ Solicitar IC a cardiología [ABC] 🔒 | ✅ Solicitar IC a cardiología [ABC] |
| A3 «disnea…, sin fiebre»: disnea sin bloqueo | ✅ Disnea de medianos esfuerzos [ABC]; Sin fiebre [ABC] | ❌ Disnea de medianos esfuerzos [ABC] 🔒; Sin fiebre [ABC] | ✅ Disnea de medianos esfuerzos [ABC]; Sin fiebre [ABC] |
| A3b defensa: «sin fiebre» → «Fiebre» se bloquea | ❌ Fiebre [ABC] | ✅ Fiebre [ABC] 🔒 | ✅ Fiebre [ABC] 🔒 |
| A4 «tomar BH y avisar si K >5.5»: BH sin bloqueo | ✅ Tomar BH [ABC]; Avisar si K mayor de 5.5 [ABC] | ❌ Tomar BH [ABC] 🔒; Avisar si K mayor de 5.5 [ABC] | ✅ Tomar BH [ABC]; Avisar si K mayor de 5.5 [ABC] |
| A4b defensa: dirección invertida (menor de 5.5) se bloquea | ❌ Avisar si K menor de 5.5 [ABC] | ✅ Avisar si K menor de 5.5 [ABC] 🔒 | ✅ Avisar si K menor de 5.5 [ABC] 🔒 |
| A5 «si gluco >250 avisar»: paráfrasis sin bloqueo | ✅ Avisar a R1 si glucometría mayor de 250 [ABC] | ❌ Avisar a R1 si glucometría mayor de 250 [ABC] 🔒 | ✅ Avisar a R1 si glucometría mayor de 250 [ABC] |
| A5b defensa: otro umbral (300) se bloquea | ❌ Avisar a R1 si glucometría mayor de 300 [ABC] | ✅ Avisar a R1 si glucometría mayor de 300 [ABC] 🔒 | ✅ Avisar a R1 si glucometría mayor de 300 [ABC] 🔒 |
| A6 «IVU confirmada, neumonía descartada»: certezas intactas | ✅ IVU (confirmada) [ABC]; Neumonía (descartada) [ABC] | ❌ IVU (sospecha) [ABC] 🔒; Neumonía (sospecha) [ABC] 🔒 | ✅ IVU (confirmada) [ABC]; Neumonía (descartada) [ABC] |
| A6b defensa: neumonía propuesta «confirmada» → se conserva y se bloquea | ❌ Neumonía (confirmada) [ABC] | ❌ Neumonía (sospecha) [ABC] 🔒 | ✅ Neumonía (confirmada) [ABC] 🔒 |
| A7 cita reescrita «neumonia descartada»: sigue descartada | ✅ Neumonía (descartada) [ABC] | ❌ Neumonía (sospecha) [ABC] 🔒 | ✅ Neumonía (descartada) [ABC] |
| A8 «TAC mañana y BH hoy»: BH sin bloqueo | ✅ Solicitar TAC [ABC]; Tomar BH [ABC] | ❌ Solicitar TAC [ABC]; Tomar BH [ABC] 🔒 | ✅ Solicitar TAC [ABC]; Tomar BH [ABC] |
| A8b defensa: TAC sin «mañana» se bloquea | ❌ Solicitar TAC [ABC] | ✅ Solicitar TAC [ABC] 🔒 | ✅ Solicitar TAC [ABC] 🔒 |
| A9 «cama 1 ABC» + «ABC»: el pedido repetido queda uno | ✅ 1 pieza(s) | ❌ 2 pieza(s) | ✅ 1 pieza(s) |
| A10 «ABC: BH. DEF: EGO», EGO en ABC: no se vincula solo | ❌ paciente escrito «ABC», vinculado a ABC | ❌ paciente escrito «—», vinculado a nadie, pide elegir paciente | ✅ paciente escrito «ABC», vinculado a nadie, pide elegir paciente |
| A11 «probable neumonía; ya descartó TEP»: certezas intactas | ✅ Neumonía (probable) [ABC]; TEP (descartada) [ABC] | ✅ Neumonía (probable) [ABC]; TEP (descartada) [ABC] | ✅ Neumonía (probable) [ABC]; TEP (descartada) [ABC] |
| A12 «no se descarta TEP, solicitar dímero D»: el pedido conserva ABC | ❌ TEP (sospecha) [ABC]; Solicitar dímero D [ABC] ⚠️ «viene después de TEP» | ❌ TEP (sospecha) [ABC] 🔒; Solicitar dímero D [sin paciente] ⚠️ «viene después de TEP» | ✅ TEP (sospecha) [ABC]; Solicitar dímero D [ABC] |
| A13 «C3 bajo, pedir C4»: no son camas | ✅ C3 bajo [ABC]; Solicitar C4 [ABC] | ❌ C3 bajo [ABC] 🔒; Solicitar C4 [ABC] 🔒 | ✅ C3 bajo [ABC]; Solicitar C4 [ABC] |
| A13b defensa: cama 2 sin pieza → propuesta bloqueada, cama 1 libre | ❌ Tomar BH de control [cama 1] | ❌ Tomar BH de control [cama 1] 🔒 | ✅ Tomar BH de control [cama 1]; Retirar sonda vesical [cama 2] 🔒 |
| **Correctos** | **11/20** | **6/20** | **20/20** |

## Errores y límites que quedan

- **Datos del piloto:** las 23 respuestas son del prompt anterior. No ejercitan las reglas nuevas del
  prompt de Codex («valorar», condiciones, certeza por cláusula), que siguen sin probarse con el
  modelo real.
- **Omisiones del modelo en el piloto:** «crea» en expediente e «conseguir» en indicaciones. El
  validador no puede detectarlas: no son tramos de otro paciente ni referencias vagas.
- **Cobertura de las respuestas reales:** no contienen ninguno de los casos difíciles de la auditoría,
  así que ahí las tres versiones miden casi igual. La diferencia está en los casos de la auditoría.
- **Cláusulas:** se cortan por puntuación y conectores. Una oración larga sin comas («disnea sin
  fiebre y con tos») sigue siendo una sola cláusula. «sin fiebre ni tos» niega solo «fiebre».
- **«posible X»** solo cuenta como tentativo si X comparte raíz con la acción. «posible egreso» frente
  a «Dar alta» no se detecta (sinónimos sin raíz común).
- **Identificadores provisionales:** se reconocen por su posición (al empezar una oración, seguidos de
  «:» o de una acción). Unas siglas sin ficha en medio de una frase no se reconocen.
- **Respuestas cortadas:** las 4 respuestas del piloto que el modelo dejó cortadas (JSON inválido) no
  están entre las 23 porque esa versión no las reparaba.
