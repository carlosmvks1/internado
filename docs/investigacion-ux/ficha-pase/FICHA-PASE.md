# Ficha de Ronda MD para leer durante el pase · revisión de diseño

Estado: **investigación y prototipo local. No se implementó nada.**

- No cambió el producto ni hubo despliegue, bot de prueba, migraciones, datos reales ni Workers AI.
- El prototipo (`candidata.ts`) está fuera de `src/` y no lo importa ningún archivo del producto.
- Todo lo que dice «medido» sale de una **simulación**: Chromium con Inter, imitando Telegram para iOS, a 390×844 pt.
- **Los datos son ficticios** y se crearon para esta revisión (`datos.ts`). No son los del video ni el JRM de D3. Solo se repiten las siglas y camas del video (MLC cama 2, JRM cama 1) para reproducir la navegación.

**Qué se mantiene igual:**

- /ronda y /pacientes.
- El acceso directo a la ficha (`/ronda 2`, `/ronda MLC`).
- Las subpantallas, 📝 Anotar, ◀ ▶ y 🗂 Ronda.

La propuesta cambia **solo el texto de la ficha y dos etiquetas**.

## 0. Resumen

1. **La identidad desaparece.** En el iPhone, Telegram deja visible la **parte de abajo** del mensaje (video, 00:13 y 00:23).
   - Esto pasa al abrir una ficha y también al cambiar de paciente con ◀ ▶.
   - La ficha actual, con letra normal, mide **1,28 pantallas** en MLC, así que su única línea de identidad queda fuera.
   - Al pasar de MLC a JRM, esa línea **salta 218 pt** (312 pt con letra grande).
   - La simulación lo reproduce.
2. **La ficha actual pierde el K de las 05:40 en 2 de 4 casos.** Elige «los 2 registros más recientes de cualquier clase».
   - Con una indicación o una impresión posteriores, esas dos ocupan los lugares y el K pasa a «y 3 más».
   - Con dos laboratorios seguidos, el registro clínico de la tarde queda fuera.
3. **La hora de mañana se recorta.** Ocurre en el botón «6 · mañ. 06:00» de 📋 Pendientes, ya con letra normal (video, 00:30, reproducido). «✏️ Editar ficha» también se recorta.
4. **Recomendación: candidata A, de lectura estable.**
   - Lugares fijos y siempre presentes, con fecha, hora y fuente.
   - Identidad repetida justo encima de los botones, con la hora de la vista.
   - Etiquetas «✏️ Editar» y «📱 App».
   - Costo: unos 90 pt más (1,41 frente a 1,28 pantallas en MLC con letra normal). Para llegar a las sulfas desde abajo hay que desplazar 100 pt (13 pt en la actual).
   - La variante B (antecedentes antes que los diagnósticos) **empeora** esa búsqueda: 209 pt. Se descarta.
5. **Una sola prueba en el iPhone** decide lo que la simulación no puede (§7).

## 1. F-42.json frente a la salida real de fichaF1

`src/` y `test/` son idénticos en `e5f68e7` (desplegada) y en la rama vigente (`git diff e5f68e7 HEAD -- src test` no muestra nada). La salida real se generó con `fichaF1` y las mismas entradas que la candidata.

| Aspecto | F-42.json (wireframe D3) | fichaF1 real (e5f68e7 = rama) | Consecuencia |
|---|---|---|---|
| Fecha de ingreso | «ingresó 11/12» | «ingreso del 11/12» | Ninguna |
| Registros | 2 líneas, sin fuente en el resultado | 2 líneas de **cualquier clase**, con fuente | Con una indicación o impresión posteriores, el resultado clave desaparece (§0.2) |
| Impresiones | 1, en el bloque de diagnósticos | Hasta 5 en diagnósticos y **otra vez** en registros si son recientes | Una impresión repetida se ve 3 veces (2 en diagnósticos y 1 en registros) |
| Pendientes en la ficha | 1, en una línea | Hasta 2, con todas las líneas | La 3.ª próxima queda en «y N más» |
| Tareas sin vincular | 1 línea corta | 2–3 líneas («no se atribuye a este ingreso (está en ⚠️ Sin vincular)») | Ocupa la zona que se ve al llegar |
| Teclado | 4 filas, Mini App con callback | 4 filas; fila 3 «📝 Anotar · ✏️ Editar ficha · 📱 Mini App» (web_app) | «✏️ Editar ficha» se recorta a 111 pt |
| Supuesto de altura | «anclada arriba: todo visible» (0,98–1,02) | Telegram ancla **abajo** (video). Con letra grande mide 1,75 pantallas | La identidad nunca se ve al llegar |

## 2. Reproducción del video (simulación)

**No pude abrir el video.** El enlace de ChatGPT es privado y la red de esta sesión no lo alcanza. Reconstruí los estados con tus observaciones y con datos ficticios. La posición del texto corresponde a esta simulación, no al video.

| Momento | Observación tuya | Estado simulado | Resultado medido |
|---|---|---|---|
| 00:13 | Botones de MLC sin la identidad visible | `actual-labs-mlc-6`, anclada abajo | Alto 852 pt. La línea «🛏 Cama 2 · MLC» queda 187 pt por encima del área visible. Se ven los botones «◀ 1 JRM · 🗂 Ronda · 3 ARP ▶» y ninguna línea dice de quién es |
| 00:23 | Al pasar a JRM se conserva la parte inferior | ◀ editando, abajo conservado → `actual-labs-jrm-6` | El teclado no se mueve. La identidad baja 218 pt (de −92 a 126). Con letra normal, la de JRM sí entra (0,95); con grande, no |
| 00:30 | Se recorta la hora de mañana | Subpantalla 📋 Pendientes, botones de 3 por fila de 111 pt | «6 · mañ. 06:00» se recorta con letra normal y con grande; «2 · mañ. 07:00» de JRM, con grande. Es la hipótesis más coherente: la ficha no muestra tareas de mañana fuera de la ventana de 2 h |

## 3. Evidencia

**Cómo se verificó cada fuente:**

- **[L]** = leído en la fuente.
- **[R]** = solo el resumen del buscador. La red de esta sesión bloquea pmc.ncbi.nlm.nih.gov, hl7.org, w3.org, jabfm.org, psnet.ahrq.gov y el espejo de la guía NHS. Las cifras [R] hay que confirmarlas antes de citarlas fuera de este documento.

Lo ya cubierto en `INFORME.md` §2 no se repite: interrupciones, Cowan, I-PASS, Adelman 2019 y alertas.

### 3.1 Lectura y búsqueda de datos clínicos

| Fuente | Figura o sección | Población y tarea | Hallazgo | Límite | Decisión que cambia |
|---|---|---|---|---|---|
| Brown et al., *What do physicians read (and ignore) in electronic progress notes?*, Appl Clin Inform 2014. [PMC4081746](https://pmc.ncbi.nlm.nih.gov/articles/PMC4081746) [R] | Resultados: tiempo por zona de la nota | 10 hospitalistas, 3 notas, seguimiento ocular y entrega verbal simulada | 67 % del tiempo de lectura en «Impresión y plan». Medicación, signos vitales y laboratorio se leyeron muy rápido aunque tuvieran más contenido. Solo el 9 % de lo entregado verbalmente salió de fuera de esa sección | Un centro, escritorio, notas largas | Los **pendientes** (el plan) van junto a los botones, donde se aterriza. Del laboratorio, solo la última toma en un lugar fijo, no una lista |
| Estudio de orden de secciones SOAP/APSO/SAPO/mixto con cuadrado latino. [PMC6584143](https://pmc.ncbi.nlm.nih.gov/articles/PMC6584143); resumen MEDINFO 2019 [IOS Press](https://ebooks.iospress.nl/publication/52361) [R] | Diseño: 4 casos × 9 notas en 4 órdenes | Clínicos leyendo notas en un prototipo | Mucha variación entre lectores. **Sin relación** entre el tiempo en una sección y el origen de lo que resumieron | Muestra chica, resultados breves | **Evidencia en contra:** reordenar secciones no garantiza mejor lectura. Pesa contra la variante B |
| Belden et al., *Dynamic EHR note prototype: seeing more by showing less*, J Am Board Fam Med 2017;30(6):691. [JABFM](https://www.jabfm.org/content/30/6/691) [R] | Comparación de 4 prototipos (A = SOAP; B–D = APSO) | Médicos de atención primaria; encontrar datos en una consulta de enfermedad crónica | Los prototipos APSO fueron más rápidos y precisos que SOAP; A tuvo la peor usabilidad | Atención primaria, prototipos, escritorio | Lo accionable cerca del punto de entrada. En Telegram el punto de entrada es abajo, así que los pendientes van al final, junto al teclado |
| Semanik et al., *Impact of a problem-oriented view on clinical data retrieval*, JAMIA 2021. [PMC8068438](https://pmc.ncbi.nlm.nih.gov/articles/PMC8068438) [R] | Resultados primarios | 51 residentes de Medicina Interna de 3 instituciones; recuperar laboratorios y medicación en un expediente simulado | 173 s frente a 205 s y errores de 3,4 % frente a 7,7 % a favor de la vista por problema | Simulado. Necesita vínculos problema→dato ya estructurados | **No adoptarla:** agrupar por problema obligaría a inferir qué resultado corresponde a qué diagnóstico, y eso está prohibido. Se conserva la lista consignada y los lugares fijos por clase |
| Magrabi et al., interrupciones al prescribir. [PMC3240749](https://pmc.ncbi.nlm.nih.gov/articles/PMC3240749) [R] | Resultados: demora para retomar | 34 médicos en laboratorio | Retomar costó 9,6 s en tareas complejas y 3,4 s en simples. Las claves de la interfaz podrían ayudar | Prescripción, no lectura | Posiciones fijas como claves para retomar. Identidad y hora junto a los botones |
| AHRQ, *Half-life of a printed handoff document*, Rosenbluth et al., BMJ Qual Saf 2016;25:324. [BMJ](https://qualitysafety.bmj.com/content/25/5/324.info) [R] | Resultado principal | Listas de entrega impresas en pediatría | La mitad de la lista era inexacta a las 6 h de noche y a las 3,3 h de día. El 92 % de los pacientes tuvo al menos un cambio en 24 h | Un centro, pediatría | Cada dato lleva fecha, hora y fuente, y la ficha lleva la hora en que se armó (🔄 07:40) |
| Errores de paciente equivocado: Adelman et al., JAMIA 2013 ([PSNet](https://psnet.ahrq.gov/issue/understanding-and-preventing-wrong-patient-electronic-orders-randomized-controlled-trial)) [R] y foto en el encabezado, JAMA Netw Open 2020 ([PMC7658731](https://pmc.ncbi.nlm.nih.gov/articles/PMC7658731)) [R] | Ensayo; cohorte de 2,56 millones de órdenes | Médicos que indican en escritorio | Volver a escribir la identidad: OR 0,60. Alerta de verificación: OR 0,84. La foto en el encabezado se asoció a menos órdenes al paciente equivocado | Escritorio y órdenes, no lectura en el teléfono. No encontré estudios sobre el móvil | La identidad tiene que estar **en el punto de acción** (los botones), no solo arriba. Ronda MD no puede usar fotos y no se agregan confirmaciones |
| Alergias fuera del módulo de alergias (Mass General Brigham). [AHRQ](https://ahrq.gov/sites/default/files/2024-07/zhou-report.pdf), [PMC7704710](https://pmc.ncbi.nlm.nih.gov/articles/PMC7704710) [R] | Comparación del módulo de alergias con notas, laboratorio y órdenes | Expedientes de dos sistemas académicos | Las alergias aparecen en texto libre y en otras secciones sin llegar a la lista | Sistemas grandes de EE. UU. | En Ronda MD las alergias solo existen dentro de los antecedentes, en texto libre. **No se extraen ni se resumen** (sería inferir). Los antecedentes se muestran siempre completos y en un lugar fijo |
| Resúmenes generados frente a escritos por clínicos, JAMIA Open 2025. [OUP](https://academic.oup.com/jamiaopen/article-pdf/8/4/ooaf082/63895477/ooaf082.pdf) [R] | Valoración por clínicos | Casos simulados de atención primaria | Los clínicos prefirieron resúmenes cronológicos y claros; las omisiones fueron el problema central | Simulado, sin desenlaces | Selección explícita: lo que no se muestra se cuenta por clase («Además desde ayer 07:00: 💊 1 indicación · 🎯 1 motivo») |
| Listas impresas para el pase de Medicina Interna | — | — | **No encontré un estudio controlado.** Solo encuestas: «rounding reports» con 44 min/día de ahorro autorreportado (Fam Med 2010) y la evaluación preliminar de «Pocket Rounds» (AMIA 2001, [NLM](https://www.lhncbc.nlm.nih.gov/LHC-publications/pubs/Acomparisonofaprintedpatientsummarydocumentwithitselectronicequivalentearlyresults.html)) [R] | — | Ninguna: la evidencia no alcanza |

### 3.2 Sistemas clínicos y hoja de pase

| Referente | Qué verifiqué | Qué tomo | Qué no tomo |
|---|---|---|---|
| **Medplum `PatientSummary`** [L] (`packages/react/src/PatientSummary/sectionConfigs.tsx`, `getDefaultSections`; `SummaryResourceListSection.tsx`) | Orden fijo: Demographics, Insurance, **Allergies**, Problems, Medications, Immunizations, Labs, Sexual orientation, Smoking, Vitals, Goals, Pharmacies. **Todas las secciones se dibujan siempre**; las vacías dicen «(none)». La cabecera lleva avatar y nombre | Secciones siempre presentes, con un vacío explícito («🧪 Resultado: nada anotado desde ayer 07:00») | Poner alergias antes que problemas: Medplum tiene alergias estructuradas, Ronda MD no |
| **OpenMRS O3, patient banner** [L] (`esm-patient-banner-app/README.md`; `banner/patient-banner.component.tsx`) | Nombre, avatar, sexo, edad e identificadores; un panel desplegable con contacto y relaciones; con menos de 520 px reacomoda el botón de detalles. No dice si queda fijo al desplazar | Una línea de identidad con lo esencial, y el detalle completo a un toque (✏️ Editar) | — |
| **HL7 IPS** [R] ([estructura](https://hl7.org/fhir/uv/ips/Structure-of-the-International-Patient-Summary.html)) | Secciones obligatorias: Allergies and Intolerances, Medication Summary y Problems. Sin datos, `emptyReason` obligatorio: «sin información» no es «sin alergias» | Nunca mostrar «sin alergias» si no está escrito. Sin antecedentes, «sin antecedentes anotados» | Una sección de alergias propia: obligaría a extraerla del texto libre |
| **NHS CUI Patient Banner (ISB 1505) y Micro Patient Banner** [R] ([standards.nhs.uk](https://standards.nhs.uk/published-standards/common-user-interface-standards)) | El encabezado busca reducir errores de identificación y da acceso a resúmenes como las alergias. La versión para dispositivos de mano se centra en la identificación. **No pude leer** si exige mantenerlo visible al desplazar | La identidad visible donde se actúa | Afirmar que la norma exige un encabezado fijo |
| **W3C COGA, *Making Content Usable*** [R] ([TR](https://www.w3.org/TR/coga-usable/)) | Objetivo «Help users find what they need»: disposición y lugar de los controles constantes entre bloques | Mismo orden y mismos botones en todas las fichas, aunque haya secciones vacías | — |
| **Hoja de pase escrita I-PASS** [R] (WSU, *IPASS Study Written Handoff Tool Template*, [PDF](https://learning.medicine.wsu.edu/wp-content/uploads/sites/4/2025/04/surgery-oralexam-ipass_handoff-2.pdf); variación de hojas impresas, Rosenbluth et al., J Hosp Med 2015, [doi](https://shmpublications.onlinelibrary.wiley.com/doi/10.1002/jhm.2380)) | Cabecera: sala, nombre, expediente, servicio, fecha de ingreso, edad/sexo, motivo de ingreso y peso. En 9 sitios, solo 4 de 23 datos estaban en todas las hojas; el panel consideró **las alergias esenciales** | Identidad y estancia en la primera línea; antecedentes completos siempre visibles en la ficha | Un «motivo de ingreso»: en Ronda MD el campo motivo explica un estudio o tratamiento, y el de ingreso no se infiere |

### 3.3 Evidencia que contradice la propuesta

- **El orden de secciones no mostró efecto consistente** (PMC6584143). La ventaja de la candidata **no viene del orden** sino de que nada clave se desplace o desaparezca según lo último anotado. Eso es lo que se mide en §5.
- **Los médicos ignoran el laboratorio importado** (Brown 2014). Un lugar fijo para el resultado podría ignorarse igual. Queda para la prueba humana: si no se mira, sobra.
- **Medplum y la guía NHS ponen las alergias arriba, con la identidad.** Es el mejor argumento para la variante B. No se aplica igual porque Ronda MD no tiene alergias estructuradas, y en el estado real (anclada abajo) B aleja las sulfas (§5).
- **Las listas estáticas caducan** (half-life). Un mensaje de Telegram es estático hasta que se edita. Por eso se agrega la hora de la vista; no lo resuelve del todo.
- **En pediatría prefirieron el papel** y no vieron ganancia de eficiencia (ACI 2015, ya en INFORME). Si la ficha exige desplazarse, el papel gana: costo de altura de la candidata en §5.

## 4. Guardia, pase y consulta móvil

| Momento | Qué busca | Cómo llega | Qué exige a la ficha |
|---|---|---|---|
| **Pase** (de pie, con el residente, paciente por paciente con ◀ ▶) | De quién es, qué tiene, qué cambió desde ayer y qué hay que hacer hoy | Edición en el lugar: **abajo conservado** | Identidad junto a los botones, lugares fijos, nada que salte entre pacientes |
| **Guardia** (interrumpida, de noche) | Lo vencido y lo de las próximas 2 h, cruzando la medianoche | Recordatorio o /ronda → ficha | Próximas con fecha explícita («mañana a las 00:15»); la hora de la vista |
| **Consulta móvil** (en el pasillo, alguien pregunta) | Un dato: alergia, K, quién ajusta la insulina | `/ronda MLC`: **mensaje nuevo**, anclado abajo | Antecedentes completos sin abrir nada; el resultado con hora y fuente |

## 5. Comparación medida (cálculos, no pruebas humanas)

Las mismas entradas para la actual, A y B (`payloads/*.json`, exactamente lo que se enviaría a la Bot API).

**Supuestos:**

- Área útil de 665 pt.
- Teclado de 180 pt.
- Letra normal de 16,5 pt; «grande» de 20 pt (botones de 16,5).

**Visible anclada abajo** es al abrir y al editar desde abajo; **visible arriba**, después de desplazar hasta el comienzo. Sí/no indica si la línea se ve completa.

| Ficha · caso | Letra | Alto (pant.) | Identidad arriba · junto a los botones (abajo) | Diagnósticos (abajo) | Sulfas abajo · arriba | K abajo · arriba | Resp. insulina abajo | Pendientes abajo | Recortes |
|---|---|---|---|---|---|---|---|---|---|
| Actual · MLC dos laboratorios | normal | 852 (1,28) | no · — | no | no · sí | sí · sí | sí | sí | «✏️ Editar ficha» |
| **A** · MLC dos laboratorios | normal | 939 (1,41) | no · **sí** | no | no · sí | sí · sí | sí | sí | — |
| Actual · MLC dos laboratorios | grande | 1161 (1,75) | no · — | no | no · sí | no · sí | sí | sí | «✏️ Editar ficha» |
| **A** · MLC dos laboratorios | grande | 1239 (1,86) | no · **sí** | no | no · sí | no · sí | sí | encabezado no; tareas sí | — |
| Actual · MLC indicación posterior | normal | 874 (1,31) | no · — | no | no · sí | **no está** | sí | sí | «✏️ Editar ficha» |
| **A** · MLC indicación posterior | normal | 983 (1,48) | no · **sí** | no | no · sí | **sí · sí** | sí | sí | — |
| Actual · MLC impresión repetida | normal | 961 (1,44) | no · — | no | no · sí | **no está** | sí | sí | «✏️ Editar ficha» |
| **A** · MLC impresión repetida | normal | 1026 (1,54) | no · **sí** | no | no · sí | **sí · sí** | sí | sí | — |
| Actual · MLC sin datos desde ayer | normal | 765 (1,15) | no · — | no | sí · sí | — | sí | sí | «✏️ Editar ficha» |
| **A** · MLC sin datos desde ayer | normal | 917 (1,38) | no · **sí** | no | no · sí | — | sí | sí | — |
| Actual · JRM | normal | 634 (0,95) | sí · — | sí | — | — | — | sí | «✏️ Editar ficha» |
| **A** · JRM | normal | 743 (1,12) | no · **sí** | no | — | — | — | sí | — |
| Actual · GHI, cama 4 reutilizada | normal | 482 (0,72) | sí · — | sí | — | — | — | sí | «✏️ Editar ficha» |
| **A** · GHI, cama 4 reutilizada | normal | 547 (0,82) | sí · **sí** | sí | — | — | — | sí | — |

**B** mide igual que A en altura y en lo que se ve abajo (`metricas.json`). Con 12 pacientes las fichas de MLC son iguales a las de 6: solo cambian las etiquetas ◀ ▶, que en MLC son las mismas.

**Saltos al pasar de MLC a JRM con ◀ (abajo conservado):**

| | Línea de identidad de arriba | Identidad junto a los botones | Teclado |
|---|---|---|---|
| Actual, normal · grande | se mueve 218 pt · 312 pt | no existe | 0 |
| A, normal · grande | se mueve 196 pt · 260 pt | **0 pt (fija a 517 pt · 509 pt)** | 0 |

**Desplazamiento desde abajo hasta la línea de las sulfas** (búsqueda de alergias):

| Diseño | Letra normal | Letra grande |
|---|---|---|
| Actual | 13 pt | 236 pt |
| **A** | 100 pt | 314 pt |
| B (antecedentes antes) | 209 pt | 470 pt |

**Lectura:**

- **Lo que A arregla.**
  - **Lo que estaba mal en la actual:**
    - El K desaparece en 2 de 4 casos.
    - El registro clínico de la tarde desaparece con dos laboratorios seguidos.
    - Muestra 2 de las 3 próximas.
    - La espera aparece solo contada.
    - Una impresión repetida se ve 3 veces.
    - «Editar ficha» se recorta.
    - Nunca hay identidad junto a los botones al llegar.
  - **Cómo se ve en A:**
    - El K está en el lugar 🧪 en todos los casos.
    - La clínica tiene su propio lugar.
    - Se ven las 3 próximas.
    - La espera aparece con su acción.
    - La impresión repetida se ve una vez, con sus dos fechas.
    - La identidad junto a los botones queda fija entre pacientes y se ve siempre.
- **Lo que A cuesta.**
  - 65–152 pt más de alto según el caso (5–8 líneas).
  - 87 pt más para llegar a las sulfas con letra normal.
  - Con letra grande ninguna ficha de MLC entra en una pantalla, tampoco la actual.
- **Por qué no B.**
  - No mejora nada de lo que se ve al llegar.
  - Arriba, A y B muestran las sulfas igual.
  - Desde abajo, que es el estado real, B las aleja 109–156 pt más que A.
  - La evidencia sobre el orden de secciones no compensa eso.

## 6. Recomendación: candidata A (`candidata.ts`)

**Orden fijo, siempre igual y con vacíos explícitos:**

1. `🛏 Cama 2 · MLC · F · 71 años · día 4` / `Medicina Interna · Sala B · ingreso del 12/12`
2. `🩺 Diagnósticos consignados · N`, completos.
   - Debajo, cada impresión con su certeza.
   - Las idénticas (mismo texto y misma certeza) van una vez con todas sus fechas: `💭 Probable (Dr, 14/12 y 15/12): …`.
3. `📁 Antecedentes:`, íntegros, tal como se escribieron. Sin extraer alergias.
4. `🩺 Clínica · 14/12 18:00 (pase): …`: el último registro clínico desde ayer 07:00, o `nada anotado desde ayer 07:00`.
5. `🧪 Resultado · 15/12 05:40 (resultado): K 5.9 mEq/L · Creatinina 2.1 mg/dL`: la última toma (hasta 3 de la misma hora), o `nada anotado desde ayer 07:00`.
   - Lo demás desde ayer se cuenta por clase: `Además desde ayer 07:00: 💊 1 indicación · 🎯 1 motivo → 📈 Evolución`.
   - El motivo se rotula como motivo de un estudio, nunca de ingreso.
6. `📋 Pendientes · N · ⏸ N en espera`.
   - Hasta 3 vencidas o con hora próxima, completas: todas sus líneas, responsable («solo con el residente»), condicional y plazo.
   - `y 4 más (3 con hora, 1 sin hora) → 📋 Pendientes`.
   - La primera espera, completa, y `y N más en espera` si hay más.
7. `⚠️ 1 «Cama 2» sin vincular: no es de este ingreso`. Una línea; no se atribuye ni se suma.
8. `— Cama 2 · MLC · ingreso del 12/12 · 🔄 07:40`, justo encima de los botones.

**Botones** (mismas filas y destinos que hoy):

- 🧪 Resultados N · 💊 Indicaciones N
- 📈 Evolución · 📋 Pendientes N
- 📝 Anotar · **✏️ Editar** · **📱 App**
- ◀ · 🗂 Ronda · ▶

El detalle completo sigue a un toque: ✏️ Editar abre la ficha completa, y están las subpantallas y la Mini App.

**Lo que no hace:**

- No infiere motivo de ingreso, gravedad, cambio, alergias ni prioridad.
- No pliega instrucciones clínicas.
- No oculta antecedentes libres.
- No atribuye tareas por cama.

**Fuera de esta revisión, pero visto en el video:** el recorte de «mañ. 06:00» en 📋 Pendientes. La salida más simple sería 2 botones por fila cuando la etiqueta lleva fecha. Se decide aparte.

## 7. Guion para una única prueba en el iPhone habitual

**Antes de empezar:**

- La versión actual, sin cambios.
- Tu tamaño de letra y tema de siempre.
- Grabá la pantalla.
- Hacé la prueba durante o justo después de un pase real.
- Contrastá con el prototipo impreso de §5.

1. **Al abrir.** Escribí `/ronda 2`, soltá el teléfono 3 s y volvé a mirarlo. Sin desplazar, decí en voz alta de quién es la ficha y qué ves. *Mide:* identidad al llegar (hipótesis: no se ve).
2. **Navegar.** Tocá ◀ y ▶ tres veces. *Mide:* si el teclado queda quieto y cuánto se mueve el texto. Confirma el «abajo conservado».
3. **Buscar.** Sin ayuda, encontrá:
   - a) la alergia;
   - b) el último K y su hora;
   - c) quién ajusta la insulina;
   - d) cuántos pendientes hay.
   *Mide:* segundos y desplazamientos de cada búsqueda. Anotá si algo no estaba.
4. **Editar desde abajo.** Tocá 📋 Pendientes, después ⬅ para volver a la ficha. *Mide:* dónde queda la vista y si se recorta «mañ.».
5. **Letra.** Repetí el paso 3 con un paso más de letra.

**Criterio:** si en el paso 3 la alergia o el K tardan más de 5 s, o hace falta más de un desplazamiento, la ficha es demasiado alta para el pase, y A hay que ajustarla antes de implementar.

**Esto lo decide solo la prueba:**

- el ancla real al abrir;
- la altura con SF Pro;
- si el lugar 🧪 se lee o se ignora.

## 8. Archivos

| Archivo | Qué es |
|---|---|
| `datos.ts` | Escenario ficticio: 6 o 12 pacientes, cama 4 reutilizada y 4 casos de selección para MLC |
| `candidata.ts` | Prototipo de la candidata A (y de B con `variant: "B"`). No es código del producto |
| `gen.ts` | Genera la salida real de `fichaF1` y la de la candidata con las mismas entradas → `payloads/`, `pantallas.json` |
| `render.mjs` | Simulación y mediciones → `metricas.json`; `png/` y `html/` no se versionan (se regeneran) |
| `hoja.mjs` | `antes-despues.png` y `casos.png` |

Para regenerar todo: `npx tsx docs/investigacion-ux/ficha-pase/gen.ts && node docs/investigacion-ux/ficha-pase/render.mjs && node docs/investigacion-ux/ficha-pase/hoja.mjs`.
