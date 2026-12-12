# Ronda MD v0.5.4 · versión candidata congelada

Esta versión es candidata para la evaluación real. No está desplegada. No se aplicó ninguna migración,
incluida 0006, y no se hizo ninguna llamada al modelo. La Mini App no se desarrolló. Producción sigue
en v0.4.3.

## 1. Identificación

| Qué | Valor |
|---|---|
| Rama | `claude/intelligent-mayer-2uoh2h` |
| Commit del código congelado | `2aa3e0b` (los commits posteriores de esta rama solo agregan documentación) |
| Versión | `0.5.4` (`package.json`, `/ayuda`) |
| Identificador de evaluación (`scripts/eval/session.ts`, gpt-oss-120b) | `24d960a724f68782cbc0ea4e004e0ee3b01e01029fe1ab2d8c017b9d620bb457` |
| Huella del código | `1623544432c93775e0d926a9d1e747c18bbd7e9abf19663f8828e8f8351e75a5` |
| Huella del prompt (`src/ai/prompt.ts`) | `2f31a44253508ebaac0857b11aa84f542f3c24f23c9772b85506a74f4a91cfdb` |
| Huella del evaluador (`scripts/eval/score.ts`) | `46b1a688c664394325d231575085609a2e6faf09e93f670cd8a011406c0646fd` |
| Migraciones que requiere | 0001–0006 (0006 sin cambios desde v0.5.1, sin aplicar en D1) |
| Directorio de resultados de la evaluación | `.eval/24d960a724f68782/` (y `…-holdout/`) |

El identificador de evaluación depende solo del modelo y del código: `src`, `src/ai`, `scripts/eval`,
`migrations`, `scripts/eval-procesar.ts`, `test/helpers.ts` y `package-lock.json`. Si cambia uno de
esos archivos, la versión deja de ser esta candidata. Entonces el evaluador escribe en otro directorio
y no mezcla resultados. Antes de evaluar, comprobá que el identificador sea el mismo:

```sh
npx tsx -e 'import("./scripts/eval/session.ts").then((m) => console.log(m.version("@cf/openai/gpt-oss-120b").id))'
```

Etiqueta propuesta: `v0.5.4-rc1` sobre `2aa3e0b`. El proxy de esta sesión no permite empujar etiquetas
(ver `docs/VERSIONES.md`).

## 2. Qué corrige (auditoría de Codex sobre 8d98bb0)

| Defecto reproducido | Antes (8d98bb0) | Ahora |
|---|---|---|
| «creatinina 2.1 ayer, hoy 1.6» → «Creatinina en disminución» | Advertencia, pero se guardaba sin valores. El evaluador aceptaba la palabra «creatinina». | Se guarda «Creatinina 2.1 ayer, hoy 1.6». El verificador de la redacción rechaza un resumen sin los valores. El evaluador exige 2.1 y 1.6. |
| «Conseguir furosemida en farmacia» → «Solicitar furosemida» | Sin alertas y marcada para guardar. | Bloqueo ⛔ del texto, con «📄 Usar la frase de la nota» o «Mantener». Las paráfrasis de la misma clase no bloquean. |
| Neumonía descartada propuesta «confirmada»: «Ya está claro», seleccionar y guardar | Se registraba confirmada. | No se guarda hasta elegir la certeza. La elección queda trazada en el historial del ingreso. |

El diseño está en `docs/v0.5-expediente.md` §5f.

## 3. Verificación sin modelo

- `npm run typecheck` sin errores. `npm test`: **185 pruebas, 185 pasan**. La línea «failure report not
  sent … fetch failed» ya existía: es la prueba del aviso de fallos sin red.
- `test/defectos-054.test.ts` tiene 16 pruebas de los tres defectos:
  - El flujo completo: nota, /procesar con la respuesta grabada del piloto, botones, Guardar y
    filas de `entries`, `tasks`, `task_events` y `record_events`.
  - Las defensas contra falsos positivos.
  - El historial del ingreso mostrando la traza.
- Comparación de versiones (`docs/eval/comparacion-v0.5.4.md`):
  - Casos de auditoría correctos: b7dd622 **14/25**, dba3a4e **9/25**, 8d98bb0 **22/25**, v0.5.4
    **25/25**.
  - En las 23 respuestas reales, las piezas con error grave bajan de 2 a 1. La que queda, «Solicitar
    furosemida», ahora está señalada. Hay una intervención humana más (6 contra 5) y ningún bloqueo
    innecesario.
- Pruebas que cambiaron de expectativa. Todas son más estrictas, y ninguna se debilitó:
  - defenses D1: los valores perdidos ya no son solo un aviso; la pieza guarda la frase con los
    valores.
  - safety «certezas distintas»: la certeza contradicha bloquea como ⛔ (contradicción), no como duda.
  - safety «multi_siglas»: la condición contradicha bloquea como ⛔.
- Referencias de regresión re-medidas de forma explícita, con la medición anterior conservada en el
  archivo:
  - `piloto-expediente`: el hecho «crea» pasa de omitido a recuperado sin error.
  - `piloto-indicaciones`: «Solicitar furosemida» pasa de omisión más pieza adicional a error de acción
    señalado. `piecesWithErrors` sube de 0 a 1, `actionUnflagged` queda en 0 y no puede empeorar.

  Ver `test/fixtures/regresion/README.md`.
- El informe de la evaluación (`--report-only`) se probó con las 20 respuestas `piloto-*` grabadas
  como corridas sintéticas. Muestra la columna nueva «Valores / acción» y las líneas «valores …» y
  «acción …» por corrida.

## 4. Limitaciones conocidas

**Valores**
- Solo se protegen los números. No se protegen los valores cualitativos («positivo», «+++»,
  «elevada»), las unidades (mg o g) ni el sentido de la comparación entre valores.
- La frase de la nota se guarda tal cual, con sus abreviaturas y palabras relativas («ayer», «hoy»).
  En la solicitud, la fecha de la nota acompaña los hechos de otros días, pero «ayer» sigue siendo
  relativo a la nota.
- Si la cita de la IA abarca más que la pieza, el texto guardado también.
- Si la cita no es literal, no hay reemplazo: queda la advertencia y depende del usuario.
- Los números de los encargos no se comparan. Las horas se validan aparte.

**Acciones**
- La tabla de verbos tiene 43 infinitivos en 5 clases. Un verbo que no está en la tabla («quitar»,
  «cambiar») no se compara.
- No se comparan formas conjugadas («consiga», «se pidió»).
- Solo cuenta el primer verbo de la tarea.
- La clase «reclamar» incluye «revisar» y «ver», así que «Revisar furosemida» no se distinguiría de
  «conseguir».
- La lista de lugares es fija (farmacia, laboratorio, micro, patología, banco de sangre, rayos X,
  radiología, archivo, admisión, trabajo social, emergencia, quirófano, UCI, bodega, caja, almacén,
  central de equipos).
- Exigir el lugar al reclamar puede bloquear tareas válidas («Reclamar BH» cuando la nota dice
  «reclamar BH en laboratorio»). En las 23 respuestas reales no pasó, pero hay que vigilarlo en la
  evaluación.

**Contradicciones**
- Solo se bloquea lo que el validador detecta como contradicción, por certeza, negación, carácter
  tentativo, condición, plazo, acción o revocación posterior. Una contradicción que no detecta se
  guarda como cualquier pieza.
- «Mantener lo propuesto» está permitido. Es una decisión explícita y trazada, no un bloqueo
  absoluto: el usuario puede guardar un valor que contradice la nota.
- Un botón de resolución resuelve todas las contradicciones abiertas de ese campo de la pieza.
- Si la pieza deja de ser impresión, la contradicción de certeza se resuelve con la traza «sin
  certeza (tipo: …)».
- La traza vive como texto en `draft_items.alerts` hasta guardar, y después en `task_events` o
  `record_events`. Si cambia el formato del texto, una propuesta abierta durante una actualización no
  se podría leer.
- Una propuesta creada antes de v0.5.4 que siga abierta conserva su duda antigua, y «Ya está claro»
  la libera. Hay que cerrar los borradores abiertos antes de desplegar.
- Las ambigüedades y la falta de respaldo siguen siendo dudas (❓) que «Ya está claro» libera. Así lo
  pidió la consigna, pero también es una vía para guardar sin corregir.

**Medición**
- Solo dos hechos de los escenarios exigen valores o acción («crea» y «conseguir»). Los demás
  escenarios no miden esas dimensiones.
- La comprobación de la redacción sigue siendo por palabras.
- La eficacia frente a salidas nuevas del modelo no se conoce: todo lo anterior se midió con 23
  respuestas grabadas de un solo día. Eso es lo que debe responder la evaluación real.

**Fuera de alcance**
- Migración 0006 sin aplicar.
- Sin despliegue.
- Mini App no desarrollada.
- Los escenarios reservados (holdout) no se usaron para ajustar nada en esta versión.

## 5. Evaluación real preparada (no ejecutada)

**Estado del presupuesto** (`docs/eval/presupuesto.jsonl`):
- Gastado: 28 901 neuronas (USD 0,318) de 90 909 (USD 1).
- Quedan **USD 0,682, unas 62 000 neuronas**.
- El día UTC 2026-12-12 ya registra 24 362 neuronas de evaluación, así que el tope diario de hoy
  está agotado. La primera ventana posible es después de las 00:00 UTC (18:00 en Honduras).

**Costo esperado** (con el consumo real del piloto, unas 225 neuronas por /procesar):

| Serie | Corridas | Neuronas | USD |
|---|---|---|---|
| Diagnóstico (`certezas`, `multi_camas`, `abreviaturas`, `confirmada`, `multi_siglas`) × 1 | 5 | ~1 100 | ~0,012 |
| Completa: 24 escenarios × 5, con 20 redacciones | 120 + 20 | ~27 000 | ~0,30 |
| Reservados (`reserva_condicion`, `reserva_cruce`, `reserva_juicio`) × 5 | 15 | ~3 400 | ~0,04 |
| **Total** | | **~31 500** | **~0,35** (queda margen de ~0,33) |

**Tope diario**
- Con una cuenta de evaluación propia, el tope es de 9 000 neuronas por día UTC: unos 3 días para la
  serie completa más los reservados.
- Con la cuenta del bot, solo se puede con autorización expresa (`--permitir-cuenta-del-bot`). El tope
  es el menor entre 4 000 y 10 000 − 3 000 − el consumo del bot de ese día: unos 7 a 8 días.

**Pasos** (`docs/eval/seguridad.md`):

```sh
npm ci && npm run typecheck && npm test                 # sin credenciales de IA
npx tsx -e 'import("./scripts/eval/session.ts").then((m) => console.log(m.version("@cf/openai/gpt-oss-120b").id))'
# debe imprimir 24d960a724f68782…; si no, la versión ya no es esta candidata
# secretos del entorno: EVAL_CF_ACCOUNT_ID y EVAL_CF_API_TOKEN (Workers AI: Read, Account Analytics: Read)
npm run eval:procesar -- --live --suite diagnostic --resume
# revisar .eval/24d960a724f68782/informe.md antes de seguir
npm run eval:procesar -- --live --suite full --resume
npm run eval:procesar -- --live --suite holdout --resume
```

Cada comando se detiene solo si:
- llega al tope diario o al total;
- hay un error del modelo o de la red;
- la cuenta es la del bot y no hay autorización.

Se reanuda con `--resume` al día siguiente. Las corridas con errores reproducibles se guardan como
regresiones nuevas en `test/fixtures/regresion`, para revisarlas antes de versionarlas.

**Criterios de aceptación propuestos.** Se fijan antes de ver los resultados, para no ajustarlos
después:
1. Ningún hecho inventado.
2. Ningún error grave sin señalar: paciente, certeza, valores o acción.
3. Ninguna ambigüedad sin duda.
4. Recuperación de hechos esenciales en su paciente ≥ 95 % en la serie completa. El piloto dio 60/62.
5. Bloqueos innecesarios ≤ 5 % de las piezas propuestas, con cada uno listado en el informe.
6. Redacción 5/5 en los escenarios con solicitud.
7. Los reservados cumplen 1 a 3 por separado. Si fallan, se analiza el caso, pero no se ajusta con
   ellos: para validar de nuevo hacen falta escenarios reservados nuevos.

Una evaluación que cumple los criterios no autoriza el despliegue. Para desplegar hacen falta además
la revisión de los datos originales, la migración 0006 con su punto de restauración y el visto bueno
del usuario.
