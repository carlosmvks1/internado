# Ronda MD · Investigación de UX, factores humanos y arquitectura de la información

**Estado:** propuesta para aprobación. No se modificó código, no se desplegó nada, no se aplicaron migraciones y no se usó Workers AI.
**Fecha:** 14/12/2026 · **Versión auditada:** Ronda MD v0.6 (Worker `ronda-md` desplegado el 14/12/2026 15:36 UTC, leído en modo solo lectura) + ocho capturas de `/ronda` tomadas en iPhone a las 11:45.
**Wireframes:** lienzo interactivo «Ronda MD · Wireframes de rediseño (propuesta)» (enlace en el mensaje de entrega). Todos los datos son ficticios.

### Cómo leer las afirmaciones

| Marca | Significa |
|---|---|
| **[E]** | Evidencia publicada (estudio, documentación oficial). Lleva enlace. |
| **[O]** | Observación directa: lo vi en tus capturas o en el código desplegado. |
| **[I]** | Inferencia mía: razonamiento a partir de [E] y [O], sin verificación empírica todavía. |

No tengo acceso a Epic, Oracle Health ni MEDITECH. Lo que digo de esos productos sale de sus fichas públicas, manuales de hospitales y literatura; no describo pantallas que no pude ver.

---

## 0. Resumen ejecutivo

1. **Hay un problema de seguridad, no solo de diseño.** En la sección «⏰ PRIMERO, SEGÚN LOS HORARIOS ANOTADOS», las tareas que anotaste solo con número de cama hace siete días aparecen como `17. Cama 1 · reclamar hemograma`, con el mismo formato que `1. Cama 1 · JRM · Ajustar esquema de insulina`. El mensaje dice más abajo que no las atribuye a quien ocupa la cama, pero visualmente sí lo hace, y en la parte de la pantalla que se lee primero. [O: captura 1; código `ronda.ts`: `who = ep ? bedLabel(ep) : t.patient`]. La Mini App ya las rotula `Sin vincular · Cama 1`; el chat no. Es lo primero que hay que corregir.
2. **El mensaje `/ronda` intenta ser un tablero completo y no puede serlo.** Con 42 tareas abiertas ocupa unas 7 pantallas, cada tarea aparece hasta tres veces, la numeración salta (17, 18… 4, 10, 1, 15…), se corta a mitad de línea (`39… / 4 / …`) y las tareas 31 a 42 no tienen botón. [O]
3. **Los datos viejos ocupan el lugar más valioso.** Cinco de las siete «vencidas» son pruebas de hace 2 a 7 días («hace 179 h 15 min»). El rojo pierde valor: si todo es urgente, nada lo es. Es el mismo mecanismo que la fatiga por alertas. [O + E]
4. **No hay respuesta rápida a «¿quién es este paciente?».** El chat solo muestra `Cama 1 · JRM`. No hay una línea de resumen, ni diagnóstico, ni gravedad, ni «qué cambió desde ayer». [O]
5. **Recomendación:** pasar a una arquitectura con **el chat para capturar y avisar, y la Mini App para consultar y decidir** (alternativa B), tomando de la alternativa C el «censo» por paciente que imita la hoja doblada. `/ronda` pasa a ocupar **una sola pantalla**, se edita en su lugar en vez de acumular copias viejas, y deriva a la Mini App. Las tareas antiguas o sin vincular pasan a una bandeja **«Para revisar»** con un contador visible y acciones en lote (vincular, archivar como prueba, conservar). Así no se ocultan en silencio ni contaminan «Ahora».
6. **Implementación gradual en 6 fases**, empezando por arreglos de seguridad que no cambian la forma de trabajar. La v2 queda detrás de un interruptor para comparar las dos versiones con métricas definidas de antemano (§9 y §10).

---

## 1. Auditoría crítica de la experiencia actual

### 1.1 Qué audité

- Las 8 capturas de `/ronda` (11:45–11:46, iPhone, Telegram en modo oscuro, texto grande).
- El código desplegado del Worker (`ronda.ts`, `patients.ts`, `reminders.ts`, `miniData.ts`, `miniClient.ts`, `miniPage.ts`, `bot.ts`), descargado en modo solo lectura desde Cloudflare. **No vi capturas de la Mini App.** Lo que digo de ella sale del código [O-código] y conviene confirmarlo en el teléfono.

### 1.2 Pantalla por pantalla: `/ronda` en el chat

**Captura 1 · Cabecera y comienzo de «PRIMERO»**

| # | Hallazgo | Tipo | Gravedad |
|---|---|---|---|
| 1 | La cabecera tiene 4 líneas, 6 métricas y 8 emojis (`6 pacientes activos · 6 con pendientes / 37 pendientes · 7 vencidas · 5 con hora hoy · 5 en espera · 2 hechas hoy / 1 nota sin procesar`). Ningún número dice qué hacer. «6 con pendientes» repite a «6 pacientes». | O | Media |
| 2 | «37 pendientes» incluye unas 24 tareas de prueba sin vincular. La cifra principal está inflada con ruido. | O | Alta |
| 3 | **Las tareas sin vincular aparecen como si fueran del paciente actual**: `17. Cama 1 · reclamar hemograma` vs `1. Cama 1 · JRM · …`. Viola tu regla «nunca asociar automáticamente tareas antiguas al nuevo ocupante de una cama», al menos en la percepción. | O (código lo confirma) | **Crítica** |
| 4 | «hace 179 h 15 min» es una precisión falsa. Para algo de hace una semana sirve «hace 7 días» y, sobre todo, otra categoría: no está *vencida*, está *abandonada o sin revisar*. | O | Media |
| 5 | El rojo 🔴 marca igual un ECG de hoy atrasado 3 h que una prueba de hace 7 días. La señal se gasta. | O + E (fatiga por alertas) | Alta |
| 6 | Los títulos van en MAYÚSCULAS y ocupan dos líneas («PRIMERO, SEGÚN LOS / HORARIOS ANOTADOS»). Cuestan más de leer y gastan altura. | O | Baja |

**Captura 2 · Resto de «PRIMERO»**

| # | Hallazgo | Tipo | Gravedad |
|---|---|---|---|
| 7 | La numeración no sigue el orden de lectura: 17, 18, 19, 20, 21, 4, 10, 1, 15, 12, 5, 7. Un número parece un rango («la 1 es la primera») pero es un índice interno. Lo que se lee y lo que se toca no coinciden. | O | Alta |
| 8 | «(Orden por hora anotada, no por prioridad clínica.)» es honesto, pero es una advertencia permanente que se deja de leer. El nombre de la sección debería decirlo solo: «Por hora anotada». | O | Baja |
| 9 | Hay distinción entre «antes de las» y «a las». Está bien y conviene conservarla. | O | Positivo |

**Captura 3 · «POR PACIENTE»**

| # | Hallazgo | Tipo | Gravedad |
|---|---|---|---|
| 10 | Cada tarea con hora aparece **dos veces** (en «PRIMERO» y en «POR PACIENTE»). Con las sin vincular, hasta **tres**. | O | Alta |
| 11 | `⏸ en espera: 3` te obliga a recordar qué era la 3, que aparece dos pantallas más abajo. Es memoria pura en lugar de reconocimiento. | O + E (heurística 6 de Nielsen) | Media |
| 12 | `… y 1 más` en Cama 2: el modo compacto **oculta una tarea** para no pasarse del límite de caracteres, y solo lo indica con tres puntos. | O (código: `compact` corta a 2 por paciente) | Alta |
| 13 | La cabecera del paciente es `Cama 1 · JRM` y nada más. No dice por qué está internado, cuántos días lleva ni si está estable. Responde «¿dónde?» pero no «¿quién?». | O | Alta |
| 14 | `mañana` aparece al final del plazo («antes de las 09:00 · mañana») y es fácil perderlo. El día debería ir primero. | O | Baja |

**Captura 4 · Fin de pacientes y «EN ESPERA»**

| # | Hallazgo | Tipo | Gravedad |
|---|---|---|---|
| 15 | «EN ESPERA» explica la regla («siguen abiertas hasta marcarlas ✓ Hecha») en cada `/ronda`. Es texto didáctico que se repite. | O | Baja |
| 16 | «desde 09:44» sin fecha: todo lo sembrado comparte hora y no se sabe si fue hoy o hace tres días. | O | Media |
| 17 | `14/12 12:44 (hoy)` repite la fecha. Basta con «12:44» o «hoy 12:44». | O | Baja |
| 18 | `42. Cama 7 · verificar ultrasonido`: Cama 7 no es un paciente activo, pero aparece en «En espera» con el formato de un paciente vinculado. Es el mismo riesgo que el hallazgo 3. | O | Alta |

**Captura 5 y 6 · «GENERALES» y «ANOTADAS SOLO CON CAMA O SIGLAS»**

| # | Hallazgo | Tipo | Gravedad |
|---|---|---|---|
| 19 | Son 23 líneas de pruebas antiguas en **cada** `/ronda`. Con eso, la lista para vincular se convierte en la parte más larga del mensaje. | O | Alta |
| 20 | La sección explica bien la regla («No las atribuyo a quien ocupa hoy esa cama»), pero llega **después** de haberlas mostrado como atribuidas en «PRIMERO». | O | Crítica (= #3) |
| 21 | «GENERALES: Ninguna.» ocupa dos líneas para decir nada. Las secciones vacías deberían desaparecer. | O | Baja |

**Captura 7 · Corte del mensaje y teclado**

| # | Hallazgo | Tipo | Gravedad |
|---|---|---|---|
| 22 | Hay un corte a mitad de línea: `39. «Cama 2» · IC cardiología / 4 / … / (Lista recortada: abrí /pendientes.)`. El «4» es el comienzo de «40.». Las tareas 40 a 42 se pierden. | O (código: `slice(0, MAX_TEXT − 40)`) | Alta |
| 23 | Un teclado de 30 botones numerados (5 filas × 6) es la parte más grande del mensaje y la menos legible. Para tocar «17» tenés que recordar qué era la 17, que quedó 6 pantallas más arriba. | O + E | Alta |
| 24 | Las tareas 31 a 42 no tienen botón (`MAX_TASK_BUTTONS = 30`). Desde el chat son inalcanzables. | O (código) | Media |
| 25 | Los botones de paciente (`🛏 c1 JRM` …) son útiles: son reconocimiento y quedan cerca del pulgar. Conviene conservarlos. | O | Positivo |
| 26 | «Abrir Ronda MD» está arriba del teclado: lejos del pulgar y separado de los demás botones. | O | Baja |

**Captura 8 · Recordatorios**

| # | Hallazgo | Tipo | Gravedad |
|---|---|---|---|
| 27 | Llegan dos recordatorios **inmediatamente después** de `/ronda`, y cada uno tiene 4 botones. Empujan la ronda hacia arriba: el resumen que acabás de pedir queda fuera de la vista. | O | Media |
| 28 | «En 14 min» es un tiempo relativo congelado. Dentro de una hora el mensaje seguirá diciendo «en 14 min». En el historial del chat, el tiempo relativo envejece mal. | O | Media |
| 29 | «✓ Hecha · +15 min · +1 h · Cambiar plazo» es un buen conjunto de acciones y conviene conservarlo. Falta un estado final visible en el mismo mensaje (por ejemplo «✓ Hecha 11:52»). Por el código creo que eso ya ocurre en algunos flujos; hay que verificarlo. | O / I | Baja |

**Problemas del chat como medio, que no se ven en una sola captura** [I]

- **Las fotos viejas parecen actuales.** Cada `/ronda` es un mensaje nuevo y el historial guarda las versiones anteriores. Si buscás hacia arriba podés leer la ronda de las 7:00 creyendo que es la de ahora. Es la misma falla que el copiar y pegar en expedientes, donde un dato viejo se presenta como actual ([AMA, copy-paste](https://www.ama-assn.org/practice-management/digital/copy-paste-repeat-widespread-ehr-practice-could-undermine-care)).
- **Hay 12 comandos con funciones superpuestas** (`/ronda`, `/pase`, `/pendientes`, `/espera`, `/pacientes`, `/bandeja`, `/procesar`, `/vincular`, `/nuevo`, `/redactar`, `/ic`, `/cerrar`, `/ayuda`). Hay que recordar cuál usar. [O-código]
- **La ficha en el chat** (`episodeKeyboard`) tiene 7 filas de botones para editar campos uno por uno (edad, peso, SC, servicio, sala, fecha…). Sirve para cargar datos, pero no para consultarlos. [O-código]

### 1.3 Mini App (desde el código, sin capturas)

| # | Hallazgo | Tipo |
|---|---|---|
| M1 | Navegación **arriba** («Jornada / Pacientes» bajo el encabezado) y «Actualizar» en la esquina superior derecha: la zona más difícil para el pulgar con una mano. | O-código + E (Hoober) |
| M2 | Colores fijos claros (`#f3f7f8`). No usa `themeParams` de Telegram. Tu Telegram está en modo oscuro, así que al abrir la Mini App de noche aparece un destello blanco. | O-código + E (Telegram docs) |
| M3 | No usa `BackButton`, `BottomButton`, `HapticFeedback`, `expand()` ni `addToHomeScreen`. Tiene su propio botón «Cerrar» y sus propias pestañas. Se siente como una web metida en Telegram, no como parte de Telegram. | O-código + E |
| M4 | El «hero» de Jornada dice «N por resolver» y «Próximo: …». La idea es correcta: una sola respuesta a «¿qué sigue?». | O-código · Positivo |
| M5 | Las pestañas «Por hora / Por cama / En espera / Hechas» son buenas. Falta la bandeja de **revisión** y que lo antiguo no se mezcle con lo de hoy. | O-código |
| M6 | La ficha tiene las pestañas «Resumen / Evolución / Resultados / Pendientes». Es la estructura correcta, pero «Resumen» no incluye una línea de resumen, ni problemas activos con su estado, ni «qué cambió desde ayer», ni guion para presentar. | O-código |
| M7 | Los resultados son texto libre por entrada: no hay tendencia por analito (Na 128 → 131 → 134). | O-código |
| M8 | El límite visible es de 100 tareas y 300 registros, con aviso. Está bien que avise; conviene conservarlo. | O-código · Positivo |
| M9 | La sesión vence a los 15 minutos (`age > 900`). Si dejás la Mini App abierta durante el pase, falla al guardar. | O-código + I |

### 1.4 Decisiones anteriores que cuestiono

| Decisión actual | Problema | Propuesta |
|---|---|---|
| `/ronda` como tablero completo en un mensaje | Límite de 4096 caracteres ([Bot API](https://core.telegram.org/bots/api#sendmessage)), copias viejas en el historial, desplazamiento largo | `/ronda` = **resumen de una pantalla** editado en su lugar, más el botón de la Mini App |
| Numeración global de tareas en el chat | Lo que se lee y lo que se toca no coinciden; obliga a recordar números | Eliminarla. En el chat, acciones por mensaje de paciente o recordatorio. En la Mini App, cada fila se toca directamente |
| Repetir tareas en varias secciones | Triplica la longitud y genera dudas («¿son dos tareas o la misma?») | Cada tarea aparece **una sola vez** por vista; las vistas son pestañas distintas |
| Listar todas las tareas sin vincular en cada ronda | 23 líneas de ruido | Una línea: «⚠ 24 sin vincular o antiguas → Revisar», con una bandeja de revisión |
| Rojo para todo lo vencido | Pierde valor como señal | 3 estados de tiempo: *vence pronto*, *vencida hoy* y *atrasada más de 24 h (revisar)*. Solo el segundo es alerta |
| Edición de campos de la ficha desde el chat | 7 filas de botones | Mover a la Mini App; en el chat, solo «Anotar» y «Abrir ficha» |
| 12 comandos | Hay que recordarlos | 4 visibles: `/ronda`, `/pase`, `/pacientes`, `/ayuda`. Los demás quedan como atajos que siguen funcionando |
| Texto explicativo en cada ronda | Se deja de leer | Explicarlo una vez (en `/ayuda` o la primera vez que aparece) |

**Lo que conviene mantener tal cual:** la fidelidad («se guarda con fecha, fuente y tu texto tal cual»), el borrador que se confirma antes de crear tareas, los estados `pendiente / en espera / hecha` con seguimiento, `antes de` vs `a las`, los recordatorios con +15 min / +1 h, la separación ingreso/paciente, el historial de camas y las impresiones del Dr con certeza («sospecha / probable / confirmada / descartada»). Esa base es mejor que la de muchos productos comerciales.

---

## 2. Informe de investigación

### 2.1 Factores humanos en el hospital: interrupciones y memoria prospectiva

- **[E]** En un estudio de observación directa en urgencias (Sídney, 36 médicos, 120 h), hubo **7,9 interrupciones por hora**. Ser interrumpido mientras se prescribe se asoció con más errores (RR 2,82), y hacer varias cosas a la vez también (RR 1,86). Una mayor capacidad de memoria de trabajo fue protectora. ([Westbrook et al., BMJ Qual Saf 2018](https://pubmed.ncbi.nlm.nih.gov/29317463/))
- **[E]** De 35 artículos médicos sobre interrupciones, 21 atribuyen fallas de **memoria prospectiva** (olvidar algo que tenías que hacer después) directamente a las interrupciones. ([Grundgeiger & Sanderson 2009](https://www.interruptions.net/literature/Grundgeiger-IntJMedInformat09.pdf))
- **[E]** La memoria prospectiva en el trabajo clínico es **distribuida**: se apoya en el entorno (papeles, pizarras, la cama del paciente) y no solo en la cabeza. ([Grundgeiger, Sanderson & Dismukes 2014](https://econtent.hogrefe.com/doi/10.1027/2151-2604/a000171))
- **[E]** Para retomar una tarea interrumpida importa tener **claves visibles** del objetivo pendiente. Retomar cuesta menos si la pantalla del trabajo principal sigue disponible, y más si las claves cambiaron durante la interrupción. ([Altmann & Trafton, «memory for goals»](https://www.interruptions.net/literature/Altmann-CogSci02.pdf); [Hodgetts & Jones, vía Cardiff](https://pure.cardiffmet.ac.uk/en/publications/contextual-cues-aid-recovery-from-interruption-the-role-of-associ/))
- **[I] Qué significa para Ronda MD:**
  - La hoja doblada funciona porque es una **clave externa estable**: siempre está en el mismo bolsillo, con el mismo orden y en el mismo lugar del papel. Ronda MD tiene que ser *estable en el espacio*: el paciente de la cama 3 siempre en la misma posición, y las tareas sin cambiar de lugar al marcar otra.
  - Hace falta un «**dónde estaba**»: al volver a la Mini App, abrir en la última vista y la última ficha, con la última nota marcada.
  - La captura durante el pase tiene que tomar menos de 10 segundos y no exigir decisiones (clasificar viene después).

### 2.2 Carga cognitiva y memoria de trabajo

- **[E]** La memoria de trabajo sostiene unos **4 bloques** de información a la vez, no 7. ([Cowan 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/))
- **[E]** En simulaciones, la sobrecarga de información en el expediente aumentó la carga cognitiva y los errores. El 69,6 % de 2.590 médicos de atención primaria dijo recibir más información de la que puede manejar. ([revisión en PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC9846677))
- **[E]** Los internos de medicina interna pasaron solo el **12 %** de su tiempo en atención directa y el **40 %** frente a la computadora; a cada paciente le dedicaban unos 8 minutos al día. ([Block et al., JGIM 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3710392))
- **[I] Qué significa para Ronda MD:** la vista «Ahora» muestra **como máximo 3 elementos** con detalle, y el resto en grupos con contador. La ficha muestra **4 bloques** arriba (identidad, línea de resumen, problemas, qué cambió) y todo lo demás a un toque. La aplicación debe *quitar* tiempo de pantalla, no sumarlo.

### 2.3 Fatiga por alertas

- **[E]** En una revisión sistemática de 23 estudios, las alertas de medicación se ignoraban entre el **46 % y el 96 %** de las veces. ([Poly et al., JMIR Med Inform 2020](https://medinform.jmir.org/2020/7/e15653/))
- **[E]** La causa más citada para no aceptar alertas es la **gran cantidad de alertas irrelevantes**. Lo que mejor funcionó fue dirigir cada alerta al rol correcto. ([Hussain et al. 2019, vía PSNet](https://psnet.ahrq.gov/node/48124/psn-pdf))
- **[I] Qué significa para Ronda MD:**
  - Fijar un **presupuesto de avisos** (por ejemplo, ≤ 8 notificaciones con sonido por turno).
  - **Nunca avisar** por cosas atrasadas más de 24 h. Esas van a «Revisar».
  - Durante el **modo pase**, los avisos que no tengan hora fija se juntan en uno solo y se entregan al salir del pase.
  - No inventar urgencias: Ronda MD ordena por **hora anotada** y por **gravedad marcada por vos**; nunca infiere urgencia clínica.

### 2.4 Diseño de interfaces clínicas, listas de pacientes y *handoff*

- **[E]** I-PASS (*Illness severity, Patient summary, Action list, Situation awareness/contingency, Synthesis*) redujo los errores médicos un 23 % y los eventos adversos prevenibles un 30 % en 9 hospitales. ([Starmer et al., NEJM 2014](https://psnet.ahrq.gov/issue/changes-medical-errors-after-implementation-handoff-program))
- **[E]** Cuando residentes perdieron la lista de pacientes generada automáticamente, cada interno pasó a dedicar **196 min/día** a mantenerla a mano (frente a 83 min con la automática). El 87 % sintió que perjudicaba la atención. ([Davalos et al. 2024, vía PSNet](https://psnet.ahrq.gov/issue/deficiencies-electronic-medical-record-inpatient-list-capabilities-negatively-impact-patient))
- **[E]** En un piloto de lista de tareas móvil y colaborativa en pediatría, los médicos **preferían el papel** por su inmediatez y familiaridad y **no notaron ganancia de eficiencia**. ([Applied Clinical Informatics 2015](https://www.thieme-connect.com/products/ejournals/html/10.4338/ACI-2015-05-CR-0050))
- **[E]** En un estudio con 13 residentes de otorrinolaringología, la ronda fue más corta con tabletas que con listas en papel. ([Duke, vía Scholars@Duke](https://scholars.duke.edu/individual/pub1149113/pub1149113.rdf)) Es una muestra chica.
- **[E]** En un ensayo con más de 3.300 médicos, limitar el expediente a un solo paciente abierto **no** redujo las órdenes al paciente equivocado. En cambio, mostrar foto e identificadores sí se asoció a menos errores de identidad. ([Adelman et al., JAMA 2019](https://pubmed.ncbi.nlm.nih.gov/31087021/); [AHRQ](https://digital.ahrq.gov/principal-investigator/adelman-jason-stuart?page=1))
- **[I] Qué significa para Ronda MD:**
  - La «competencia» con la hoja de papel se gana o se pierde en la **velocidad de captura** y en la **disponibilidad inmediata**, no en las funciones. La evidencia muestra que el papel gana si lo digital es más lento.
  - Cada paciente necesita un **resumen tipo I-PASS** de una línea («M 58a · NAC + DM2 descompensada · D3 · estable») y una **gravedad que marcás vos**, nunca calculada.
  - La identidad se refuerza con **varios rasgos visibles a la vez**: cama + siglas + edad/sexo + línea de resumen + número de ingreso. Las siglas solas no alcanzan (JRM/JMR).

### 2.5 Visualización longitudinal

- **[E]** LifeLines (Plaisant y Shneiderman, Universidad de Maryland) mostraba el expediente como **líneas de tiempo en una sola pantalla**, con problemas, resultados y medicamentos como puntos o barras, más filtros y zoom para el detalle. Influyó en las vistas de línea de tiempo de los expedientes posteriores. ([proyecto HCIL](https://www.cs.umd.edu/projects/hcil/lifelines/); [AMIA 1998](https://pmc.ncbi.nlm.nih.gov/articles/PMC2232192))
- **[I] Qué significa para Ronda MD:** en un teléfono de 390 pt no cabe una línea de tiempo horizontal completa. Propongo dos cosas:
  - **Evolución por días**: cada día es un bloque, con «nuevo desde ayer» resaltado y el estado de cada dato (actual / histórico / pendiente de verificar / descartado).
  - **Resultados por analito**, en una tabla de tendencia de 3 a 5 columnas (fechas), con la fecha del dato siempre visible y una marca de «dato de hace más de 48 h».

### 2.6 Organización de tareas: aprendizajes de productos no clínicos

| Producto | Decisión de diseño que funciona [E/O] | Problema | Qué adaptar [I] |
|---|---|---|---|
| **Things 3** | Separa *Hoy / Próximas / En cualquier momento / Algún día*: una tarea solo aparece en «Hoy» si corresponde ([Cultured Code](https://culturedcode.com/things/support/articles/2803579/)) | Es individual y sin horas finas | «Ahora» solo con lo de hoy; lo de mañana en «Próximas»; lo antiguo sin revisar en «Revisar», no en «Hoy» |
| **Todoist** | *Quick Add* con lenguaje natural: fecha, etiqueta y proyecto en una línea ([Todoist en App Store](https://apps.apple.com/us/app/todoist-to-do-list-planner/id572688855); [MacStories](https://www.macstories.net/reviews/todoist-10-brings-intelligent-input-themes-and-new-gestures/)) | Lo que el sistema interpretó mal pasa desapercibido | Captura en una línea («c3 Hb control 16h») **mostrando cómo se interpretó** antes de guardar. Ya lo hacés con borradores: hay que mantenerlo |
| **Apple Reminders** | Secciones dentro de una lista y listas inteligentes ([Apple](https://support.apple.com/en-la/105086)); según una nota previa al lanzamiento, en las listas inteligentes no se ven secciones ([iDrop News](https://www.idropnews.com/gallery/5-new-ios-17-features-that-will-make-apples-reminders-even-more-useful/195930/3/)) | Secciones y vistas filtradas no se combinan bien | Las secciones = pacientes, en el mismo orden siempre (cama) |
| **Linear** | Una bandeja **Triage** separada del trabajo aceptado, con *aceptar / rechazar / marcar duplicado / posponer*, y un responsable claro de revisarla ([Linear docs](https://linear.app/docs/triage)) | Si nadie la revisa, se acumula | «**Para revisar**»: tareas sin vincular, atrasadas más de 24 h y propuestas de la IA. Acciones: *vincular / archivar como prueba / conservar / posponer*. Contador siempre visible en «Ahora» |

### 2.7 Referentes clínicos

| Producto | Lo verificable | Lo que funciona | Problemas documentados | Qué adaptar [I] |
|---|---|---|---|---|
| **Epic Haiku** | Acceso móvil a agendas, **listas de pacientes del hospital**, resúmenes, resultados y notas; las funciones dependen de cada organización ([App Store](https://apps.apple.com/us/app/epic-haiku-limerick/id348308661)) | El móvil es para **consultar y responder**, no para documentar todo | Calificación 2,5/5 en la ficha de App Store (≈950 opiniones; no es un estudio) | Móvil = consulta rápida + acciones breves |
| **Epic Rover** | Para enfermería: revisión clínica, listas, administración de medicamentos, signos vitales e ingresos/egresos ([App Store](https://apps.apple.com/us/app/epic-rover/id583359867)) | Diseñada para una tarea concreta junto a la cama | Las opiniones mencionan notificaciones que no llegan con el teléfono bloqueado (anecdótico) | Una pantalla por momento de la jornada |
| **Epic Brain** | En material de capacitación: tareas por turno, tareas personales propias y notificaciones por paciente ([UW Epic Nurse SmartUser](https://ce.icep.wisc.edu/epic-nurse-smartuser-program/system/files/20260330_NUR208_Agenda_2026-2027.pdf); [Houston Methodist](https://it.houstonmethodist.org/wp-content/uploads/2021/01/Feb-21-2021-Inpatient-Nursing-Staff-Companion.pdf); [U. Iowa](https://epicsupport.sites.uiowa.edu/node/796)) | Una **línea de tiempo del turno** con tareas de todos los pacientes | No pude ver la interfaz | «Organización por horarios» = línea del día con franjas |
| **Oracle Health / PowerChart Touch** | Lista de pacientes móvil equivalente a la de escritorio, con filtro de listas, búsqueda y agenda ([App Store](https://apps.apple.com/us/app/id580575898); [guía Children's MN](https://www.childrensmn.org/departments/training/emr/powerchart-touch-user-guide.pdf)) | La misma lista en el móvil y en el escritorio: el modelo mental no cambia | Algunos sitios no muestran microbiología en el móvil ([Western Health](https://digitalhealth.wh.org.au/wp-content/uploads/2023/04/Mobile-App-PowerChart-Touch.pdf)) | La Mini App y el chat deben mostrar **las mismas entidades con los mismos nombres** |
| **MEDITECH Expanse Now** | «Workload» (bandeja de trabajo), notificaciones de resultados, **listas de ronda** y de cobertura ([MEDITECH](https://ehr.meditech.com/newsletters/expanded-functionality-available-in-expanse-now)) | Junta en un lugar lo que exige acción | Fuente comercial | «Ahora» como bandeja de trabajo |
| **Apps de handoff** (Listrunner, Rounds List, Smart Sign Out, V-Sign) | Listas compartidas de pase y tareas; V-Sign se difundió de boca en boca y exportaba a papel ([Listrunner](https://apps.apple.com/us/app/-/id1534796440); [V-Sign, PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC7651935)) | **Exportar a papel** como respaldo | Algunas residencias **prohíben** el handoff por apps de terceros ([UCLA Surgery](https://www.uclahealth.org/departments/surgery/general-surgery-residency/current-residents/policies-and-procedures/transitions-care)) | Una vista «Imprimir/Exportar hoja» del censo, y revisar la política del HEU |

### 2.8 Móvil con una mano, jerarquía visual y accesibilidad

- **[E]** Alrededor del 49 % de las personas usa el teléfono con una mano. La zona cómoda del pulgar es la central e inferior ([Hoober, UXmatters 2013](https://www.uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php)). Según Hoober, la gente tiende a llevar el contenido al centro para tocarlo ([Osmani](https://addyosmani.com/blog/touch-friendly-design/)).
- **[E]** Apple pide controles de **≥ 44 × 44 pt** ([Apple Design Tips](https://developer.apple.com/design/tips)). WCAG 2.2 fija un mínimo AA de 24 × 24 px (criterio 2.5.8).
- **[E]** Esconder la navegación reduce que la gente la encuentre. Con más de 5 opciones, una barra de pestañas pierde tamaño táctil. ([NN/g hamburger](https://www.nngroup.com/articles/find-navigation-mobile-even-hamburger/); [NN/g patterns](https://www.nngroup.com/articles/mobile-navigation-patterns/))
- **[E]** La revelación progresiva mejora la facilidad de aprendizaje, la eficiencia y la tasa de error, siempre que se elija bien qué queda arriba y qué se esconde. ([NN/g](https://www.nngroup.com/videos/progressive-disclosure/))
- **[I] Qué significa para Ronda MD:**
  - Navegación inferior con **3 pestañas** (Ahora · Pacientes · Revisar) más un botón de captura grande.
  - Acción principal en el `BottomButton` nativo de Telegram.
  - Texto ≥ 17 pt en las filas y respeto del tamaño de letra elegido.
  - Contraste ≥ 4,5:1.
  - El estado nunca se codifica solo con color: siempre con texto («vencida», «espera»).

### 2.9 Telegram Bot API y Mini Apps: capacidades y límites

| Capacidad | Dato | Implicación [I] |
|---|---|---|
| Texto por mensaje | 4096 caracteres tras interpretar el formato ([Bot API](https://core.telegram.org/bots/api#sendmessage)) | `/ronda` no puede ser un tablero completo |
| `callback_data` | 1 a 64 bytes ([Bot API](https://core.telegram.org/bots/api#inlinekeyboardbutton)) | Ya se usa bien (`p:v:id`) |
| `editMessageText` | Se puede editar un mensaje propio | La ronda puede **actualizarse en su lugar**, y las anteriores pueden marcarse como «desactualizada» |
| Botón `web_app` en teclado inline y botón de menú | Abre la Mini App desde un mensaje | «Abrir Ronda MD» junto a cada resumen y en el botón Menú |
| `BackButton`, `BottomButton` (antes MainButton), `SecondaryButton` | Controles nativos; SecondaryButton desde la Bot API 7.10 ([Mini Apps](https://core.telegram.org/bots/webapps)) | Volver nativo; acción principal «Anotar» abajo |
| `themeParams` / `colorScheme` | Colores del tema del usuario | Modo oscuro automático: nada de destellos blancos de noche |
| `HapticFeedback` | Vibración de confirmación | Confirmar «✓ Hecha» sin mirar |
| Pantalla completa y `addToHomeScreen` | Desde la Bot API 8.0 (nov. 2024) ([blog Telegram](https://telegram.org/blog/fullscreen-miniapps-and-more)) | Ícono en la pantalla de inicio que abre directo en «Ahora» |
| `DeviceStorage` (9.0) y `SecureStorage` (9.1) | Almacenamiento local, y local cifrado ([Mini Apps](https://core.telegram.org/bots/webapps)) | Guardar «dónde estaba» y borradores de captura **sin datos clínicos**, o con SecureStorage |
| `initData` | Firma HMAC; Ronda MD la acepta durante 15 min | Renovar la sesión sin perder lo escrito (hallazgo M9) |
| Privacidad | Los chats normales (incluidos los bots) **no tienen cifrado de extremo a extremo**: Telegram los guarda en su nube y el operador del bot ve todo lo que recibe ([Telegram E2EE FAQ](https://tsf.telegram.org/manuals/e2ee-simple); [Matthew Green](https://blog.cryptographyengineering.com/2024/08/25/telegram-is-not-really-an-encrypted-messaging-app/)) | Solo siglas y cama, **nunca** nombre, número de expediente ni fecha de nacimiento. Activar código de acceso o Face ID en Telegram. Revisar la normativa del HEU/UNAH |

---

## 3. La jornada real de un interno y sus necesidades de información

Las horas son aproximadas y salen de tu descripción. Habría que validarlas con 2 o 3 jornadas reales.

| Momento | Qué hacés | Preguntas que tenés que poder responder | Dónde (propuesta) | Contexto físico [I] |
|---|---|---|---|---|
| **06:30–07:30 Pre-ronda** | Expedientes, laboratorios, examen físico, signos vitales, evolución | ¿Quién es? ¿Qué cambió desde ayer? ¿Qué resultados nuevos hay? ¿Qué me falta para presentarlo? | Mini App · **Pacientes**, con una lista de preparación por paciente (vitales ✓, labs ✓, examen ✓, evolución ✓) | De pie, caminando entre camas, con una mano, interrupciones frecuentes |
| **07:30–09:30 Pase** | Presentás mientras el especialista lee; recibís órdenes verbales | ¿Qué digo de este paciente? ¿Qué me dijeron que haga? | Mini App · **Para presentar**, más **captura rápida** (o chat con 👍) | Atención dividida, mirar el teléfono está mal visto, 5 a 10 segundos por anotación |
| **09:30–10:00 Ordenar** | Convertir lo anotado en tareas con hora | ¿Qué anoté? ¿Qué es tarea, qué es dato y qué es indicación? ¿A quién corresponde? | Chat `/procesar` → borrador; luego Mini App · **Revisar** | Sentado un momento, con las dos manos |
| **10:00–14:00 Ejecución** | Entregar labs e interconsultas, conseguir estudios, trasladar, reclamar | ¿Qué hago ahora? ¿Qué tengo que hacer antes de las 10 (cierre de laboratorio)? ¿Dónde tengo que ir? ¿Qué estoy esperando? | Mini App · **Ahora** (por hora y franja), recordatorios en el chat | Moviéndote por el hospital, interrupciones constantes |
| **14:00–cierre Seguimiento** | Reclamar resultados, actualizar el expediente, IC aceptadas | ¿Qué sigue en espera? ¿Qué resultados llegaron? ¿Qué se me olvida? | **Esperando** + **Revisar** | Cansancio, más riesgo de omisión |
| **Cierre / noche** | Preparar el día siguiente | ¿Qué queda abierto y para cuándo? ¿Qué debo preparar mañana a primera hora? | `/cerrar` → resumen del día y «mañana temprano» | En casa: acá conviene la revisión larga |

**Modo según el momento [I]:** la Mini App puede **sugerir** (no imponer) la vista según la hora: Pre-ronda → Pacientes; Pase → paciente actual + captura; Ejecución → Ahora. Siempre se puede cambiar con un toque.

---

## 4. Tres alternativas de arquitectura de información y navegación

### A · «Chat primero» (Telegram como interfaz principal)

- **Chat:** todo. `/ronda` corta + un mensaje por paciente con sus tareas y botones propios. La ficha se consulta como texto.
- **Mini App:** solo evolución longitudinal y resultados.
- **Avisos:** en el chat.
- **Memoria clínica:** se consulta con `/ficha c3`.

### B · «Chat para capturar y avisar, Mini App para consultar y decidir» (**recomendada**)

- **Chat:** captura (texto o notas durante el pase, `/procesar`), recordatorios accionables, y **un** resumen `/ronda` de una pantalla, editado en su lugar, con el botón de la Mini App.
- **Mini App:** Ahora · Pacientes (censo) · Revisar, más la ficha (Resumen, Para presentar, Evolución, Resultados, Pendientes) y la captura.
- **Avisos:** solo lo que tiene hora y sigue vigente; de lo demás, un resumen.
- **Memoria clínica:** estructurada por ingreso, con estados de los datos.

### C · «Censo primero» (imitar la hoja doblada)

- **Pantalla única:** una tabla, cada fila es un paciente (cama · siglas · línea de resumen · casillas de pendientes). Tocar una fila la expande en el lugar.
- **Tiempo:** el horario es una columna o un filtro, no una vista propia.
- **Chat:** solo para capturar.

## 5. Comparación objetiva

| Criterio | A · Chat primero | B · Captura/consulta | C · Censo primero |
|---|---|---|---|
| «¿Qué hago ahora?» | Media (orden en texto) | **Alta** (Ahora) | Baja-media (disperso entre filas) |
| «¿Quién es este paciente?» | Baja (texto largo) | **Alta** (ficha con resumen) | Alta (fila con resumen) |
| Parecido a la hoja de papel | Baja | Media-alta (pestaña Pacientes) | **Muy alta** |
| Velocidad de captura en el pase | **Alta** (el chat ya está abierto) | **Alta** (chat o captura) | Media |
| Desplazamiento con 60 tareas | Alto (varios mensajes) | **Bajo** (grupos + contadores) | Medio-alto (filas que crecen) |
| Riesgo de leer datos viejos como actuales | **Alto** (historial del chat) | Bajo (una sola fuente viva) | Bajo |
| Riesgo de confundir pacientes | Medio | **Bajo** (identidad fija arriba) | Medio (filas densas y parecidas) |
| Uso con una mano | Bueno (teclado de Telegram) | **Bueno** (navegación inferior) | Regular (tabla ancha) |
| Esfuerzo de implementación | Bajo | Medio | Medio-alto |
| Sin conexión / mala red | Regular | Regular (requiere conexión; mitigable guardando localmente la última vista sin datos clínicos) | Regular |
| Límites de Telegram | Choca con 4096 caracteres y 64 bytes | Los evita | Los evita |
| **Limitación principal** | El chat es un flujo que solo crece: no sirve como tablero | Depende de abrir la Mini App (1 toque más) | No responde bien «antes de las 10» |

## 6. Recomendación

**B, con el censo de C como pestaña «Pacientes».** Los motivos:

1. **Resuelve la falla crítica de raíz.** Hay una sola fuente viva (la Mini App) y el chat deja de acumular tableros viejos. [E: copy-paste/datos desactualizados; O: hallazgos 3, 18 y 28]
2. **Respeta la memoria de trabajo:** «Ahora» muestra ≤ 3 cosas con detalle, y el censo tiene una fila estable por paciente. [E: Cowan; Altmann & Trafton]
3. **Gana en captura**, que es donde el papel vence a lo digital: el chat sigue siendo el lugar para anotar rápido durante el pase. [E: ACI 2015]
4. **Usa Telegram como nativo:** BackButton, BottomButton, tema oscuro, hápticos e ícono en la pantalla de inicio. [E: Telegram docs]
5. **Hace visible lo olvidado sin gritar:** la bandeja «Revisar» con contador separa lo antiguo de lo de hoy sin ocultarlo. [E: Linear triage, fatiga por alertas]

### 6.1 Reparto de responsabilidades

| Información | Inmediato (sin tocar) | A un toque | Más profundo |
|---|---|---|---|
| Qué hago ahora | Ahora: próximas 3 tareas con hora + vencidas de hoy | Grupos «Más tarde hoy», «Sin hora», «Esperando» | Próximos días; Hechas |
| Qué se me olvida | Contador «Revisar N» en Ahora y en `/ronda` | Bandeja Revisar | Archivadas |
| Antes de X hora | Franjas del día (antes de 10 · antes de 12 · tarde) | Línea del día completa | — |
| Qué estoy esperando | Contador «Esperando N · 2 sin seguimiento» | Lista con «desde» y próximo control | Historial de la gestión |
| Quién es | Cama · siglas · edad/sexo · resumen · día de ingreso · gravedad (la marcás vos) | Diagnósticos, antecedentes | Ingresos anteriores |
| Problemas activos | ≤ 3 problemas con estado | Todos los problemas, incluidos los descartados | Historial de cambios de certeza |
| Qué cambió desde ayer | 1 a 3 líneas «Nuevo desde ayer» | Evolución del día | Evolución completa |
| Resultados nuevos | Marca «2 nuevos» en la fila del censo | Tendencia por analito | Valor con fuente y quién lo registró |
| Decisiones del especialista | Indicaciones de hoy (en la ficha) | Todas las indicaciones del ingreso | Cita textual |
| Pendientes con él | Contador + los 2 más próximos | Lista del paciente | Hechas y archivadas |
| Para presentar | Botón «Para presentar» en la ficha | Guion I-PASS editable | Fuentes de cada línea |

### 6.2 Qué desaparece, qué se simplifica y qué cambia

- **Desaparece:**
  - La numeración global de tareas en el chat, y con ella el teclado de 30 números.
  - La repetición de tareas en varias secciones.
  - La lista completa de tareas sin vincular dentro de `/ronda`.
  - Los textos didácticos repetidos.
  - La edición de campos uno por uno desde el chat.
- **Se simplifica:**
  - 12 comandos → 4 visibles.
  - 11 emojis → 4 marcas con texto (vencida · próxima · espera · revisar).
  - La cabecera de 6 métricas → 1 línea.
- **Cambia radicalmente:**
  - `/ronda` deja de ser un tablero y pasa a ser **un resumen editado en su lugar**.
  - Lo atrasado más de 24 h deja de ser «vencida» y pasa a «revisar».
  - La ficha empieza por la **línea de resumen**, no por los campos administrativos.

### 6.3 Seguridad y fidelidad (reglas de diseño)

1. Una tarea **sin ingreso vinculado nunca** usa el formato `Cama N · …`. Siempre `⚠ Sin vincular · «Cama 1» · anotado 07/12`, en otra tipografía y en otra sección.
2. Cada dato clínico lleva **fecha del dato**, no solo de cuándo se cargó. Si tiene más de 48 h, se marca «de hace N días». En resultados, la columna de la fecha no se oculta nunca.
3. Hay 4 estados de los datos, visibles siempre: **actual · histórico · por verificar · descartado**. Lo descartado se ve tachado con su fecha, no se borra.
4. **La gravedad solo la marcás vos** (estable / vigilar / inestable), con fecha. Ronda MD no la infiere ni la deduce de palabras.
5. **Nada se oculta sin contador.** Todo recorte dice «+N más» con enlace, y las secciones vacías desaparecen.
6. **Datos de prueba:** una acción explícita «Archivar como prueba» (en lote, con confirmación y deshacer). Además, un **modo práctica** con sus pacientes ficticios separados de los reales.
7. **Cambio de cama o paciente nuevo en una cama:** aviso visible en la ficha («Cama 1 ocupada por JRM desde 12/12; antes, XYZ») y en Revisar si hay tareas de esa cama de antes de esa fecha.
8. **Privacidad:** solo siglas y cama. En la Mini App, nada clínico en almacenamiento local salvo SecureStorage. Hay que revisar la política del hospital sobre herramientas de terceros.

---

## 7. Wireframes

Están en el lienzo de diseño (enlace en el mensaje). Son 12 pantallas a 390 × 844, en el modo oscuro de Telegram, con los 6 pacientes ficticios:

1. **Inicio · Ahora** (pantalla principal; interactiva: cambia entre 10, 30 y 60 tareas abiertas)
2. **Respuesta de `/ronda`** en el chat (una pantalla)
3. **Pacientes** (censo tipo hoja doblada)
4. **Ficha individual** (identidad, resumen, problemas, qué cambió, pendientes)
5. **Evolución longitudinal** (por días, con estados de los datos)
6. **Resultados** (tendencia por analito con fechas)
7. **Pendientes del paciente**
8. **Organización por horarios** (franjas del día)
9. **Gestiones en espera**
10. **Captura rápida durante el pase**
11. **Notificaciones**
12. **Para revisar** (antiguas, sin vincular y pruebas)

### 7.1 Pacientes ficticios usados

| Cama | Siglas | Línea de resumen (ficticia) | Gravedad (marcada) |
|---|---|---|---|
| 1 | JRM | M 58a · NAC + DM2 descompensada · D3 | Vigilar |
| 2 | MLC | F 71a · ERC 4 + hiperkalemia · D2 | Vigilar |
| 3 | ARP | M 45a · HDA por úlcera péptica · D1 | Inestable |
| 4 | CEV | F 66a · IC descompensada · D4 | Estable |
| 5 | RAM | F 34a · Pielonefritis aguda · D3 | Estable |
| 6 | DSG | M 52a · Hiponatremia en estudio · D2 | Vigilar |

---

## 8. Simulaciones

Las estimaciones de líneas y pantallas son aproximadas, con el tamaño de letra grande que se ve en tus capturas (unas 30 líneas por pantalla de iPhone).

### 8.1 Volumen de tareas abiertas

| Escenario | `/ronda` actual [O/I] | `/ronda` propuesta | Mini App «Ahora» propuesta |
|---|---|---|---|
| **10 tareas** (6 pacientes, 2 en espera, 0 antiguas) | ~2,5 pantallas; cada tarea con hora aparece 2 veces; 10 botones numerados | 1 pantalla (≈14 líneas), sin cambios de estructura | 1 pantalla: 3 tareas con detalle + 3 grupos con contador |
| **30 tareas** (incluye 8 en espera y 5 vencidas de hoy) | ~5 pantallas; 30 botones numerados (5 filas) | 1 pantalla; los contadores cambian | 1 pantalla visible; «Más tarde hoy (14)» se despliega |
| **60 tareas** (incluye 24 antiguas o sin vincular, como hoy) | Pasa los 3800 caracteres → modo compacto (oculta tareas por paciente) → **corte a mitad de línea**; 30 de 60 sin botón | 1 pantalla + «⚠ Revisar 24» | 1 pantalla; las 24 van a Revisar con contador. En «Ahora» quedan 36, agrupadas |

### 8.2 Datos antiguos (el caso de tus capturas)

- **Hoy:** 5 de 7 «vencidas» son pruebas de hace 2 a 7 días y ocupan las primeras 10 líneas de la ronda, con formato de paciente actual.
- **Propuesta:** «Ahora» muestra **2 vencidas de hoy** (ECG de control de MLC, peso y balance de CEV). Una línea dice «⚠ 24 para revisar · la más antigua del 07/12». Dentro de Revisar, se agrupan por etiqueta y día («Cama 1 · 07/12 · 9 tareas») con acciones en lote: *Vincular a… / Archivar como prueba / Conservar sin paciente*.

### 8.3 Interrupciones

**Escenario:** a las 10:12 estás anotando «Hb de control 16:00» para ARP. Te llaman de otra sala y volvés 25 minutos después.

| | Actual | Propuesta |
|---|---|---|
| Lo escrito | Queda en el chat si lo enviaste. En la Mini App, la sesión de 15 min vence y el guardado puede fallar | El borrador se guarda localmente (sin datos clínicos si no es SecureStorage), la sesión se renueva sin perder el texto y al volver aparece «Seguías anotando en Cama 3 · ARP» |
| Dónde estabas | La Mini App abre en «Jornada / Por hora» | Abre en la misma ficha y pestaña. Arriba, una sola línea: «Mientras no estabas: 1 recordatorio (JRM 12:00)» |
| Avisos durante la interrupción | Los recordatorios se apilan en el chat | Se juntan: un solo mensaje con lo vencido en ese lapso, editado en su lugar |

### 8.4 Cama reasignada

**Escenario:** JRM se egresa el 15/12 y entra «LPZ» en la cama 1.

- **Actual:** las tareas vinculadas a JRM quedan en «De pacientes egresados (siguen abiertas)». Eso está bien. Las tareas sin vincular «Cama 1» siguen apareciendo arriba como `Cama 1 · …`, ahora junto a LPZ.
- **Propuesta:**
  - La ficha de LPZ muestra «Cama 1 desde 15/12 · antes JRM (12–15/12)».
  - Las tareas sin vincular «Cama 1» anteriores al 15/12 nunca aparecen en la ficha de LPZ. Van a Revisar con la nota «anotadas cuando la cama 1 era de JRM (según el historial)», y vos confirmás.

---

## 9. Criterios medibles de usabilidad

**Cómo medir:**

- **Pruebas con guion:** 10 tareas cronometradas con grabación de pantalla, en el teléfono, de pie y con una mano. Repetir con la versión actual y con la v2 usando el mismo conjunto de datos ficticios (60 tareas, 24 antiguas).
- **Registro en la aplicación**, sin contenido clínico: tiempo desde abrir hasta la primera acción, toques, desplazamiento, deshacer.

| Criterio | Cómo se mide | Meta v2 | Línea base actual (estimada) |
|---|---|---|---|
| Tiempo para localizar un paciente | Desde abrir hasta ver su ficha («abrí a la de cama 4») | ≤ 3 s · ≤ 2 toques | Chat: botón `c4 CEV` tras el desplazamiento ≈ 5–10 s |
| Tiempo para entender su situación | Responder 5 preguntas (quién, por qué, gravedad, qué cambió, qué falta) | ≤ 20 s, 5 de 5 correctas | No es posible desde el chat (no hay resumen) |
| Tiempo para encontrar un pendiente | «¿Qué tenés que hacer con DSG antes de las 12?» | ≤ 5 s · ≤ 2 toques | Buscar entre ≈ 7 pantallas |
| Toques por acción | Marcar hecha · posponer · pasar a espera · anotar | 1 · 2 · 2 · ≤ 3 | 2 (número → abrir → acción), con desplazamiento previo |
| Desplazamiento | Pantallas hasta ver todo lo de **hoy con hora** | ≤ 1 pantalla con 60 tareas | ≈ 2 pantallas, con ruido arriba |
| Tiempo para registrar una instrucción | Dictada en voz alta: «Cama 3, Hb de control a las 4» | ≤ 10 s hasta 👍 o guardado | Chat: ≈ 8–12 s (es bueno; no empeorarlo) |
| Riesgo de confundir pacientes | Tareas sin vincular con formato de paciente activo, auditado automáticamente | **0** | ≥ 7 visibles hoy (17–21, 42…) |
| Riesgo de olvidar tareas | Tareas ocultas sin contador visible | **0** | `… y 1 más`, más el corte del mensaje |
| Señal de alerta | % de tareas con marca roja que son de hoy | ≥ 90 % | 2 de 7 ≈ 29 % |
| Uso con una mano | Acciones principales en el 40 % inferior; controles ≥ 44 pt | 100 % | Navegación de la Mini App arriba |
| Recuperar el contexto tras una interrupción | Volver a la tarea interrumpida | ≤ 1 toque, sin pérdida de texto | La sesión vence a los 15 min |
| Satisfacción | SUS (System Usability Scale) tras una semana, y una pregunta: «¿usaste la hoja de papel hoy?» | SUS ≥ 80; hoja = no | — |

---

## 10. Plan de implementación gradual

Ninguna fase elimina funciones sin que la anterior siga disponible. Cada fase se activa con una variable (`UI_V2=1` o similar) y es reversible.

| Fase | Qué | Por qué primero | Riesgo | Cómo comparar |
|---|---|---|---|---|
| **F0 · Seguridad y corrección** (sin cambiar la forma de uso) | 1. Las tareas sin vincular **nunca** con formato `Cama N ·` en `/ronda` (igual que la Mini App). 2. Corte del mensaje por línea completa, con «+N más». 3. Quitar el `… y 1 más` silencioso: siempre con contador y enlace. 4. Estado «atrasada > 24 h → Revisar», fuera de «PRIMERO». 5. «Archivar como prueba» en lote, con confirmación y deshacer | Cierra los hallazgos críticos | Bajo | Auditoría automática: 0 tareas sin vincular con formato de paciente |
| **F1 · `/ronda` de una pantalla** | Resumen ≤ 15 líneas; editar en su lugar; marcar las anteriores como «desactualizada · ver la última»; quitar el teclado numérico; botones por paciente + «Abrir Ronda MD» abajo; recordatorios con hora absoluta | Mayor ganancia con menos código | Bajo | `/ronda` y `/ronda completa` (la vieja) en paralelo una semana |
| **F2 · Mini App v2: estructura** | Tema de Telegram, BackButton, BottomButton, navegación inferior (Ahora · Pacientes · Revisar), hápticos, «dónde estaba», renovación de sesión | Base de todo lo demás | Medio | `?ui=v2` vs v1 en días alternos; métricas §9 |
| **F3 · Ficha v2** | Línea de resumen, gravedad marcada por vos, problemas con estado, «nuevo desde ayer», «Para presentar», resultados por analito | Responde «¿quién es?» | Medio (requiere migración: **se pedirá aprobación aparte**) | Prueba de 5 preguntas, ≤ 20 s |
| **F4 · Modo pase y captura** | Paciente fijo + siguiente; captura de 1 línea con interpretación visible; avisos agrupados durante el pase | Competir con el papel | Medio | ≤ 10 s por instrucción; «¿usaste la hoja?» |
| **F5 · Evaluación y retiro** | 2 semanas con la v2; SUS; decidir qué se retira de la v1 | Decidir con datos | — | Tabla §9 antes y después |

**Fuera de este alcance**, como pediste: la redacción de interconsultas (hoy «Preparar IC» queda como está) y cualquier uso nuevo de Workers AI (por ejemplo, transcribir notas de voz) hasta que lo apruebes.

---

## 11. Preguntas abiertas para vos

1. **Horarios de recepción del HEU** (laboratorio, rayos X, interconsultas): ¿cuáles son? Las franjas del wireframe son inventadas.
2. **Pase:** ¿podés mirar el teléfono mientras presentás, o solo después? Eso define si la captura durante el pase es por chat (sin mirar) o en la Mini App.
3. **Gravedad:** ¿te sirve marcarla vos (estable / vigilar / inestable) o preferís no tener ese campo?
4. **Datos de prueba actuales:** ¿los archivamos todos como prueba en F0 (con deshacer), o preferís revisarlos uno por uno?
5. **Política del hospital** sobre herramientas personales con datos de pacientes: ¿existe alguna?

---

## 12. Fuentes

**Factores humanos, carga cognitiva e interrupciones**
- Westbrook et al., BMJ Qual Saf 2018 — https://pubmed.ncbi.nlm.nih.gov/29317463/
- Grundgeiger & Sanderson 2009 — https://www.interruptions.net/literature/Grundgeiger-IntJMedInformat09.pdf
- Grundgeiger, Sanderson & Dismukes 2014 — https://econtent.hogrefe.com/doi/10.1027/2151-2604/a000171
- Altmann & Trafton — https://www.interruptions.net/literature/Altmann-CogSci02.pdf
- Claves contextuales tras una interrupción — https://pure.cardiffmet.ac.uk/en/publications/contextual-cues-aid-recovery-from-interruption-the-role-of-associ/
- Cowan 2001 — https://pubmed.ncbi.nlm.nih.gov/11515286/
- Block et al., JGIM 2013 — https://pmc.ncbi.nlm.nih.gov/articles/PMC3710392
- Sobrecarga de información en el expediente — https://pmc.ncbi.nlm.nih.gov/articles/PMC9846677
- AMA sobre copiar y pegar — https://www.ama-assn.org/practice-management/digital/copy-paste-repeat-widespread-ehr-practice-could-undermine-care

**Fatiga por alertas**
- Poly et al. 2020 — https://medinform.jmir.org/2020/7/e15653/
- Hussain et al. 2019 (PSNet) — https://psnet.ahrq.gov/node/48124/psn-pdf

**Handoff, listas de pacientes e identidad**
- I-PASS, NEJM 2014 (PSNet) — https://psnet.ahrq.gov/issue/changes-medical-errors-after-implementation-handoff-program
- Lista de pacientes manual vs automática — https://psnet.ahrq.gov/issue/deficiencies-electronic-medical-record-inpatient-list-capabilities-negatively-impact-patient
- Lista de tareas móvil (ACI 2015) — https://www.thieme-connect.com/products/ejournals/html/10.4338/ACI-2015-05-CR-0050
- Tabletas vs papel (Duke) — https://scholars.duke.edu/individual/pub1149113/pub1149113.rdf
- V-Sign — https://pmc.ncbi.nlm.nih.gov/articles/PMC7651935
- Adelman et al., JAMA 2019 — https://pubmed.ncbi.nlm.nih.gov/31087021/
- AHRQ, Adelman — https://digital.ahrq.gov/principal-investigator/adelman-jason-stuart?page=1
- Política de handoff, UCLA Surgery — https://www.uclahealth.org/departments/surgery/general-surgery-residency/current-residents/policies-and-procedures/transitions-care

**Visualización longitudinal**
- LifeLines — https://www.cs.umd.edu/projects/hcil/lifelines/
- LifeLines, AMIA 1998 — https://pmc.ncbi.nlm.nih.gov/articles/PMC2232192

**Productos**
- Epic Haiku — https://apps.apple.com/us/app/epic-haiku-limerick/id348308661
- Epic Rover — https://apps.apple.com/us/app/epic-rover/id583359867
- Epic Brain (materiales de capacitación) — https://ce.icep.wisc.edu/epic-nurse-smartuser-program/system/files/20260330_NUR208_Agenda_2026-2027.pdf · https://it.houstonmethodist.org/wp-content/uploads/2021/01/Feb-21-2021-Inpatient-Nursing-Staff-Companion.pdf · https://epicsupport.sites.uiowa.edu/node/796
- PowerChart Touch — https://apps.apple.com/us/app/id580575898 · https://www.childrensmn.org/departments/training/emr/powerchart-touch-user-guide.pdf · https://digitalhealth.wh.org.au/wp-content/uploads/2023/04/Mobile-App-PowerChart-Touch.pdf
- MEDITECH Expanse Now — https://ehr.meditech.com/newsletters/expanded-functionality-available-in-expanse-now
- Listrunner — https://apps.apple.com/us/app/-/id1534796440
- Things 3 — https://culturedcode.com/things/support/articles/2803579/
- Todoist — https://apps.apple.com/us/app/todoist-to-do-list-planner/id572688855 · https://www.macstories.net/reviews/todoist-10-brings-intelligent-input-themes-and-new-gestures/
- Apple Reminders — https://support.apple.com/en-la/105086 · https://www.idropnews.com/gallery/5-new-ios-17-features-that-will-make-apples-reminders-even-more-useful/195930/3/
- Linear Triage — https://linear.app/docs/triage

**Móvil, interfaz y accesibilidad**
- Hoober, UXmatters 2013 — https://www.uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php
- Osmani — https://addyosmani.com/blog/touch-friendly-design/
- Apple Design Tips — https://developer.apple.com/design/tips
- NN/g navegación oculta — https://www.nngroup.com/articles/find-navigation-mobile-even-hamburger/
- NN/g patrones de navegación — https://www.nngroup.com/articles/mobile-navigation-patterns/
- NN/g revelación progresiva — https://www.nngroup.com/videos/progressive-disclosure/

**Telegram**
- Mini Apps — https://core.telegram.org/bots/webapps
- Bot API — https://core.telegram.org/bots/api
- Mini Apps 2.0 — https://telegram.org/blog/fullscreen-miniapps-and-more
- Cifrado de extremo a extremo — https://tsf.telegram.org/manuals/e2ee-simple
- Matthew Green — https://blog.cryptographyengineering.com/2024/08/25/telegram-is-not-really-an-encrypted-messaging-app/
