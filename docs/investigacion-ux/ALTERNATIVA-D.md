# Alternativa D · chat para capturar y consultar; Mini App para profundizar

Estado: **propuesta para aprobar antes de F1**. No hay código de D implementado. Todos los datos de los wireframes son ficticios.

> **14/12:** aprobada la arquitectura de D; el tablero D2 y la ficha de este documento **no** están aprobados. Los reemplaza la iteración D3 (`D3.md`). En F1, «🆕 Desde ayer» pasa a llamarse «Registros desde ayer»: filtrar por fecha no es una comparación clínica. Los botones de colores y el texto gris de estos wireframes no existen en Telegram; D3 no los usa.

D combina las ventajas de las alternativas del informe:
- **A (chat primero):** capturar sin abrir nada.
- **B (tablero + Mini App):** un tablero que responde «qué hago ahora».
- **C (paciente primero):** todo lo de un paciente a dos toques.

El reparto de papeles es este:

| Lugar | Para qué | Qué no hace |
|---|---|---|
| **Chat** | Capturar texto libre. Consultar rápido con mensajes que se editan en el lugar: tablero, paciente, resultados, evolución, indicaciones y pendientes. Marcar hecha, en espera o posponer. | Gráficas, edición de varios campos, documentos largos. |
| **Mini App** | Profundizar: tendencias de resultados, línea de tiempo completa, editar los datos del ingreso, revisar y vincular en lote, preparar documentos complejos. | No es obligatoria para nada del pase. |
| **Notificaciones** | Recordatorios con hora absoluta y el texto completo de la tarea, con su paciente inequívoco (F0). | No ocultan ni silencian una tarea por su antigüedad. |
| **Memoria estructurada** | Ingresos, anotaciones con fecha, fuente y certeza, y tareas. Es lo mismo que ya existe en D1. | No infiere vínculos ni urgencias. |

## 1. Reglas de D (no negociables)

1. **Fidelidad semántica.** El texto de cada tarea, indicación, resultado, diagnóstico y antecedente se muestra completo y tal como se anotó. Nunca se acorta para que quepa en una línea o en un botón. Los botones llevan **números**, no textos clínicos. Se conservan las condiciones («si persiste…»), los responsables («con el residente»), las negaciones («niega alergias», «suspender…»), la temporalidad («del 12/12», «a las 24 h») y la certeza («preliminar», «Sospecha (Dr)»).
   - Error corregido: los wireframes anteriores acortaban «Ajustar esquema de insulina con el residente» a «Ajustar insulina». También acortaban «Registrar peso y balance hídrico de 24 h», «Endoscopia digestiva alta: confirmar hora con Gastroenterología» y «Ecocardiograma transtorácico: pendiente de cupo». Todo eso quedó corregido en el canvas.
2. **Identidad siempre visible.** Toda tarea muestra «Cama N · SIGLAS» o «⚠️ Sin vincular «lo que escribiste»» (F0). En las pantallas largas la identidad se repite **al final del mensaje**, junto a los botones (ver evaluación).
3. **Nada se oculta sin decirlo.** Cada sección lleva su conteo. Lo que no está en una pantalla está a un toque, con su número. La antigüedad no decide la visibilidad: una tarea vencida hace 7 días sigue en «Vencidas».
4. **No se inventa urgencia.** El orden es por hora anotada, no por prioridad clínica, y se dice.
5. **No se vinculan tareas solas.** Si «Cama 1» se anotó antes del ingreso de quien hoy ocupa la cama 1, se dice y se pide confirmación.
6. **Solo datos del modelo actual.**

   | Lo que muestran las pantallas | De dónde sale |
   |---|---|
   | Diagnósticos | `episodes.diagnoses` |
   | Antecedentes | `patients.background` |
   | Impresiones con certeza | `entries` `impresion` |
   | Resultados | `entries` `resultado` |
   | Indicaciones | `entries` `indicacion` |
   | Evolución | `entries` `clinico` / `impresion` / `motivo`, por día |
   | Pendientes | `tasks` |

   «Cambios desde ayer» son las anotaciones con `observed_at` desde las 07:00 del día anterior. La hora de corte es una propuesta y debe ser configurable. Ronda MD **no interpreta valores**: las tendencias numéricas necesitan campos nuevos y se proponen solo para la Mini App.

## 2. Navegación

Mapa: `chat-d/png/00-mapa.png`.

- **Un solo mensaje que se edita en el lugar** (`editMessageText`). Navegar no llena el chat de mensajes.
- Cada pantalla tiene **⬅ nivel anterior** y **🗂 Ronda**.
- En el paciente, **◀ ▶** pasan a la cama anterior o siguiente sin volver al tablero.
- La miga de pan («Ronda › Cama 1 · JRM › Resultados») es solo texto, porque Telegram no permite callbacks en enlaces.

| Pantalla | Archivo | Contenido | Botones |
|---|---|---|---|
| 1b /ronda (D2) | `01b-ronda-d2.png` | Conteos · por cama (pend., ⏸, 🆕 desde ayer) · próximas 4 h · **vencidas al final, junto a los botones** | números · 🛏 camas · ⚠️ Sin vincular (24) · 📋 Todos · 🔄 · 📱 |
| 2 Paciente | `02-paciente.png` | Identidad e ingreso · diagnósticos consignados · impresión con certeza · antecedentes completos · 🆕 desde ayer · pendientes · identidad repetida al final | números · 🧪 Resultados (n) · 📈 Evolución · 💊 Indicaciones (n) · 📋 Pendientes (n) · 📝 Anotar · ➕ Pendiente · ◀ 🗂 ▶ · 📱 |
| 3 Resultados | `03-resultados.png` | Agrupados por día, más reciente primero, texto tal cual, 📁 = del expediente | 📱 Tendencias · ⬅ · 🗂 |
| 4 Evolución | `04-evolucion.png` | Un día por pantalla, con fuente y certeza | ◀ día ▶ · 🆕 solo cambios · 📱 · ⬅ · 🗂 |
| 5 Indicaciones | `05-indicaciones.png` | Registradas, con fecha y fuente; la vigencia se confirma en el expediente | 📝 · ⬅ · 🗂 |
| 6 Pendientes del paciente | `06-pendientes.png` | Abiertas y en espera con texto completo · aviso de «Cama 1» sin vincular con fechas respecto del ingreso | números · ⚠️ Revisar «Cama 1» · ✓ Hechos · ➕ · ⬅ · 🗂 |
| 7 Ficha de tarea | `07-tarea.png` | Texto completo en negrita · paciente · hora · estado · fuente | ✓ Hecha · ⏸ · ⏰ +1 h · ⏰ Otra hora · ✏️ · 📝 · ⬅ · 🗂 |
| 8 Regreso | `08-regreso.png` | El tablero actualizado y **la confirmación al final** («✅ Hecha 11:47: Cama 1 · JRM · …») | ↩ Deshacer (primer botón) + tablero |
| 9 Captura | `09-captura.png` | Texto tal cual en negrita · «c3» → ¿Cama 3 · ARP? (pregunta, no supone) | ✓ Guardar en Cama 3 · ARP · Otro paciente · Hora · Sin vincular · Descartar |
| 1 /ronda (D1) | `01-ronda.png` | Orden de F0. **Descartado** por la evaluación | — |

Cada pantalla tiene dos capturas: `NN-*.png` es lo que se ve al llegar y `NN-*-completo.png` es el mensaje entero.

## 3. Evaluación visual en iPhone (390 × 844 pt, @2x)

Medí cada pantalla renderizada (`chat-d/metricas.json`) y revisé las capturas una por una. El área útil del chat es 844 − 95 (barra y cabecera) − 84 (barra de escritura) = **665 pt**.

| Pantalla | Alto del mensaje + teclado | Pantallas | Botones | Botón más chico |
|---|---|---|---|---|
| 1 /ronda D1 | 1575 pt | **2,37** | 21 | 54 × 42 |
| 1b /ronda D2 | 1140 pt | 1,71 | 21 | 54 × 42 |
| 2 Paciente | 1096 pt | 1,65 | 13 | 111 × 42 |
| 3 Resultados | 586 pt | 0,88 | 3 | 169 × 42 |
| 4 Evolución | 601 pt | 0,90 | 7 | 111 × 42 |
| 5 Indicaciones | 521 pt | 0,78 | 3 | 169 × 42 |
| 6 Pendientes | 656 pt | 0,99 | 8 | 111 × 42 |
| 7 Tarea | 395 pt | 0,59 | 8 | 169 × 42 |
| 8 Regreso | 1218 pt | 1,83 | 21 | 54 × 42 |
| 9 Captura | 371 pt | 0,56 | 5 | 169 × 42 |

### Hallazgos de las capturas

1. **En un mensaje largo se ve el final, no el principio.** Telegram deja a la vista el final del mensaje y su teclado.
   - En D1 eso eran las líneas «Por cama» y las vencidas quedaban 2 pantallas arriba.
   - **Cambio:** D2 invierte el orden. Conteos y por cama van arriba; próximas y **vencidas al final, pegadas a los botones de número**. Además, cada tarea ocupa una sola línea con la hora atenuada, en vez de dos.
   - Resultado: de 2,37 a 1,71 pantallas, y lo que se ve al llegar son las 7 vencidas completas.
2. **Pendiente para decidir: «próximas» queda fuera de la vista al llegar.** En D2 el aviso de la insulina (en 15 min) está justo arriba de las 7 vencidas, de las cuales 5 son tareas «Cama N» de prueba del 07–12/12.
   - No las escondí ni las bajé de prioridad, porque eso sería decidir por antigüedad.
   - Lo que más ayuda aquí es que revisés y vincules o cierres esas 24 tareas desde ⚠️ Sin vincular. Con ellas resueltas, el tablero baja a ~1,2 pantallas.
3. **Identidad fuera de la vista en el paciente.** Al llegar a la pantalla del paciente, «Cama 1 · JRM» quedaba arriba y fuera de la vista, justo cuando los botones actúan sobre él.
   - **Cambio:** una línea final «🛏 Cama 1 · JRM · los botones de abajo son de este paciente».
   - Además, ◀ ▶ llevan la cama y las siglas del paciente de destino.
4. **La confirmación de ✓ Hecha también quedaba oculta.** En la primera versión de la pantalla 8 estaba arriba del mensaje y quedaba fuera de la vista.
   - **Cambio:** va al final, junto a «↩ Deshacer ✓ Cama 1 · JRM», que es el primer botón.
   - Esa primera versión también abreviaba («3–6 sin cambios», «17–21 igual que antes»), lo que viola la regla 3. Ahora repite el tablero completo.
5. **Las subpantallas caben en una pantalla:** resultados, evolución, indicaciones, pendientes, tarea y captura (0,56–0,99). Es el nivel de consulta rápida que pediste.
6. **Botones.**
   - Todos miden 42 pt de alto. Telegram iOS los dibuja de ~40–44 pt.
   - Los más angostos son los de número, 6 por fila, a ~54 pt de ancho. Es por encima del mínimo de 44 pt de Apple.
   - Ningún texto de botón se recorta. Se detecta con `scrollWidth`; «⚠️ Guardar sin vincular» se recortaba y pasó a «⚠️ Sin vincular».
7. **Alcance con el pulgar.** El teclado ocupa la franja inferior (y ≈ 470–750 pt), que es la zona cómoda con una mano. Los botones de navegación (⬅ 🗂 ◀ ▶) quedan en la última o penúltima fila. La miga de pan está arriba, pero es solo lectura.
8. **Legibilidad.** El texto de 16,5 pt se lee bien. El texto atenuado (#a1a1a6 sobre #1f1f21) tiene un contraste de ≈ 6,4:1 (WCAG AA pide 4,5:1).
9. **Límites técnicos que aplican.**
   - Mensajes de hasta 4096 caracteres: D2 con las 40 tareas del escenario usa ~1100, porque solo lista completas las vencidas y las próximas; si esas dos secciones superan el límite, aplica el corte por líneas completas de F0.
   - `callback_data` de hasta 64 bytes: el esquema `p:<op>:<id>:<arg>` alcanza.
   - Hasta 100 botones por teclado: aquí hay 21.

### Limitaciones de esta evaluación

- Inter sustituye a SF Pro, que es un poco más estrecha. En el iPhone real los mensajes serán ~3–5 % más cortos.
- El comportamiento de scroll al editar un mensaje en el lugar no se puede simular. Asumo el caso más exigente: que se ve el final.
- Conviene validarlo en tu iPhone con un bot de prueba antes de F1.

## 4. Formato: decisión para F1

Hoy el bot manda **texto plano, sin `parse_mode`**. Los wireframes usan negritas y texto atenuado; en Telegram el atenuado no existe y se reemplazaría por la línea con sangría actual.

Propongo **`parse_mode: HTML`**, solo con `<b>`, que se puede probar fácilmente, para encabezados y para el texto de la tarea en la ficha. Requiere escapar `<`, `>` y `&` en todo texto del usuario. Ejemplo: «Hb <8» rompería el mensaje si no se escapa. Eso implica una función única de escape y tests.

El `<blockquote expandable>` (Bot API 7.4) **no lo propongo** para texto clínico: colapsado, puede esconder una negación a mitad de frase. Un texto clínico se muestra entero o se mueve detrás de un botón con su conteo.

## 5. Qué cambiaría F1 (a aprobar)

1. **/ronda D2:** nuevo orden, una línea por tarea y la confirmación con ↩ al final.
   - **Cambio respecto de F0 que necesita tu visto bueno:** las tareas **sin hora** ya no se listan en el tablero. Quedan en el conteo de su cama, a un toque (🛏 n o 📋 Todos), y nunca desaparecen del conteo. Las vencidas y las próximas se siguen listando completas, sin importar su antigüedad.
2. **Pantalla de paciente:**
   - Resumen nuevo con diagnósticos, impresiones con certeza, antecedentes, 🆕 desde ayer y pendientes, más la identidad al final.
   - Los botones de edición de campos pasan a «✏️ Datos» o a la Mini App. Hoy ocupan 4 filas.
3. **Subpantallas nuevas:** 🧪 Resultados, 📈 Evolución por día, 💊 Indicaciones y 📋 Pendientes del paciente. Son vistas de lectura sobre `entries` y `tasks`, sin migraciones.
4. **Navegación:** ◀ ▶ entre camas y ⬅ / 🗂 en todas las pantallas.
5. **Formato:** `parse_mode` HTML con escape.
6. **Tests:**
   - Fidelidad: ningún texto se acorta.
   - Identidad al final.
   - Ancho máximo de los botones.
   - Escape de HTML.

Nada de esto requiere migraciones, Workers AI ni archivar datos.
