# Ronda MD — Especificación v0.2

Estado: aprobada · 30 de noviembre de 2026 · reemplaza al plan maestro v0.1.

**Función central:** transformar anotaciones desordenadas en una lista de trabajo organizada, sin interrumpir el pase de visita.

## 1. Experiencia de usuario

Durante el pase, el usuario escribe notas breves en Telegram ("A hemograma y crea", "B IC cirugía antes 11").
El bot no responde con texto: solo reacciona con 👍 cuando la nota quedó guardada.

Al terminar el pase, `/procesar` (v0.2) interpreta las notas con IA y propone tareas agrupadas, con botones
**Confirmar / Editar / Descartar**. La IA marca la incertidumbre (p. ej. "A hemograma": ¿solicitar, tomar, reclamar o revisar?)
en lugar de resolverla en silencio.

## 2. Infraestructura (US$0, sin computadora encendida)

| Pieza | Servicio | Cuota gratuita (verificada nov-2026) |
|---|---|---|
| Bot | Cloudflare Workers (webhook) | 100 000 solicitudes/día |
| Datos | Cloudflare D1 (SQLite) | 5 M filas leídas/día · 100 000 escritas/día · 5 GB |
| IA | Workers AI (candidato: Llama 3.3 70B, salida JSON) | 10 000 Neurons/día |
| Cola | Queues | 10 000 operaciones/día |
| Recordatorios | Cron Triggers | incluidos |

Estimación IA: 15 procesamientos/día × (3 000 tokens de entrada + 1 500 de salida) ≈ 5 800 Neurons/día (58 % de la cuota).
El rendimiento con abreviaturas hospitalarias hondureñas debe evaluarse experimentalmente.

Descartados del diseño inicial: Sign in with ChatGPT, Electron, Ollama local, alojamiento doméstico.
Gemini API: solo pruebas sintéticas (sus términos restringen el uso clínico).

## 3. Conectividad irregular

1. Sin conexión: Telegram retiene el mensaje en el iPhone. **Todavía no está en Ronda MD.**
2. Conexión recuperada: Telegram lo envía y Cloudflare lo recibe.
3. Persistencia confirmada: el bot guarda y **solo entonces** reacciona con 👍.

Se guardan la hora de envío (Telegram) y la de recepción (bot). Ninguna indica cuándo se empezó a escribir sin conexión.
Protecciones: deduplicación, reintentos (error → HTTP 500 → Telegram reintenta), notas tardías, `/bandeja` como verificación.

## 4. Bandeja y lista de trabajo

Dos entidades separadas:

- **Bandeja:** texto original sin procesar. No es una lista de tareas.
- **Lista de trabajo:** tareas interpretadas y confirmadas.

Flujo: `Anotación → Guardado → Procesamiento → Borrador → Confirmación → Tarea`.
Si la IA se equivoca, el original sigue disponible. Si se agota la cuota, las notas siguen guardadas.

## 5. Diccionario hospitalario (editable)

| Abreviatura | Interpretación |
|---|---|
| IC | Interconsulta |
| BH | Biometría hemática |
| HMG | Hemograma |
| Crea | Creatinina |
| EGO | Examen general de orina |
| PFH | Pruebas de función hepática |
| Rx | Radiografía |
| R1 | Residente de primer año |
| SV | Signos vitales |
| QS | Química sanguínea |
| Px | Paciente |

La IA no resuelve silenciosamente abreviaturas ambiguas ni inventa acciones no anotadas.

## 6. Comandos de la primera versión

| Comando | Función | Versión |
|---|---|---|
| `/pase` | Iniciar jornada / captura silenciosa | v0.1 |
| `/bandeja` | Ver anotaciones sin procesar | v0.1 |
| `/cerrar` | Finalizar jornada (no borra notas) | v0.1 |
| `/ayuda` | Consultar funciones | v0.1 |
| `/procesar` | Interpretar anotaciones con IA | v0.2 |
| `/pendientes` | Tareas activas | v0.3 |
| `/espera` | Tareas en espera | v0.3 |
| `/entrega` | Resumen de pendientes para entrega | v0.3 |

El resto de las operaciones, mediante botones.

## 7. Seguridad del paciente y control humano

- Ninguna decisión clínica autónoma. P0 (comunicación inmediata con el equipo) nunca se delega al bot.
- La IA propone; el programa valida (Zod/JSON schema); el usuario confirma; recién entonces se escribe.
- Ronda MD apoya la *Action List* de I-PASS, pero no reemplaza la entrega formal entre profesionales.

## 8. Privacidad y uso hospitalario

Cloudflare declara no entrenar modelos con el contenido de Workers AI. Aun así, Telegram, Cloudflare y Workers AI
son servicios externos, y los chats con bots no tienen cifrado de extremo a extremo. Usar A, B, C o número de cama
no garantiza por sí solo una anonimización suficiente.

Antes del uso asistencial real: verificar autorización institucional, condiciones de los proveedores y medidas de protección.
La discreción de la interfaz sirve para no interrumpir el pase, no para eludir las normas del servicio.

Medidas técnicas: un único usuario autorizado (ID de Telegram), webhook con secreto, solo chats privados,
sin secretos en el repositorio, retención limitada de datos (v0.4).

## 9. Evaluación de la IA (v0.2)

Caso de referencia `pase-01`: 20 notas ficticias escritas por el usuario. Pone a prueba:

| Fenómeno | Nota | Resultado esperado |
|---|---|---|
| Corrección posterior | 19 corrige la 2 | IC nefro de B antes de las **10:00**, no 11:00 |
| Actualización de estado | 13 ("BH ya salió, falta crea") | BH de A **hecha**; crea sigue pendiente |
| Tarea hecha que genera otra | 18 ("epicrisis hecha, falta firma") | epicrisis hecha + nueva tarea de firma |
| Negación | 16 ("IC infecto, no neuro") | solo infectología; **ninguna** tarea de neuro |
| En espera | 9 ("ya solicitada, esperar") | IC cardio en estado **en espera** |
| Sin pendientes | 15 ("L nada pendiente") | ninguna tarea; va a `no_action` |
| Dependencia | 10 ("avisar R1 cuando salgan") | avisar depende de reclamar electrolitos |
| Ambigüedad | 3, 11 ("pendiente EGO/USG") | acción neutra + pregunta de aclaración |
| Varios estudios | 17 ("VIH y VDRL") | dos tareas separadas |
| Hora coloquial | 6 ("10 am según R1") | 10:00, a las |
| No es de un paciente | 20 ("exposición de dengue para mañana") | académico, plazo "mañana", sin paciente |

Además, un validador determinista revisa cada borrador en producción: horas y pacientes que no estén en las notas citadas,
notas sin interpretar (se muestran con su texto original) y dependencias inválidas.

## 10. Decisiones de la v0.2

- **Cola de procesamiento.** La IA tarda ~1 min y Telegram reintenta si el webhook no responde rápido:
  `/procesar` reserva las notas, encola y responde; el consumidor de la cola interpreta y envía el borrador.
- **Reserva de notas.** Al empezar se reservan las notas disponibles; las que lleguen después quedan en la bandeja.
  Si la IA falla o no interpreta una nota, vuelve a la bandeja. Las notas pasan a "procesadas" solo cuando
  todas las propuestas del borrador fueron confirmadas o descartadas.
- **Edición por respuesta.** Para cambiar un texto, el bot pide responder a un mensaje concreto. Un mensaje que no
  responde a ese pedido sigue siendo una nota: nunca se "traga" una anotación del pase.
- **Prioridad por reglas** (§7 del plan maestro), no por la IA, para no alterar el prompt evaluado. Corregible siempre.
- **"Confirmar todo"** excluye propuestas con duda, alerta del validador o corrección automática.
- **Evaluación**: conjunto de desarrollo (`evals/dev/`) separado del de validación (`evals/holdout/`).
- **Cuota**: cada `/procesar` de ~20 notas usa ~400 Neurons medidos (la estimación previa de ~5 800 era excesiva) de 10 000 diarios gratuitos: ~25 procesamientos por día. En el plan gratuito, superar
  la cuota produce un error (no un cobro); las notas quedan en la bandeja.

## 11. Hoja de ruta

| Versión | Entregable | Estado |
|---|---|---|
| v0.1 | Captura silenciosa: Workers, D1, reacciones, bandeja, jornadas | Desplegada y probada en iPhone (incl. modo avión) |
| v0.2 | `/procesar`, diccionario, validación y confirmación de tareas, `/pendientes` | Desplegada; pendiente de prueba en iPhone y de validación con casos inéditos |
| v0.3 | Estados, prioridades explícitas, filtros, entregas | — |
| v0.4 | Resiliencia: duplicados, reintentos, recuperación, límites de consumo, retención | — |
| v0.5 | Recordatorios no críticos y notas de voz | — |
| v1.0 | Simulaciones completas de jornada y revisión de seguridad | — |

Pendiente de validar: rendimiento del modelo, comportamiento de Telegram sin conexión en el iPhone, condiciones de uso hospitalario.
