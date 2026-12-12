# Presupuesto y separación de las evaluaciones con el modelo real

## 1. Conciliación del consumo (Cloudflare, consultado el 2026-12-12)

Fuente: GraphQL Analytics de Cloudflare, conjunto `aiInferenceAdaptiveGroups`, con la cuenta del bot.
El campo `requestSource` separa los dos usos. `rest api` es la API REST, que usan solo las
evaluaciones. `unknown` es el binding `env.AI`, que usa solo el Worker del bot. Para repetir la
consulta: `npx tsx scripts/eval/conciliar.ts --desde 2026-12-01`.

### Por día (UTC)

| Día | Evaluación: llamadas (bloqueadas) | Evaluación: neuronas | Bot: llamadas | Bot: neuronas | Total del día | USD equivalente de la evaluación |
|---|---|---|---|---|---|---|
| 2026-12-05 | 23 | 3593 | 2 | 132 | 3725 | 0,0395 |
| 2026-12-07 | 0 | 0 | 2 | 349 | 349 | — |
| 2026-12-08 | 0 | 0 | 1 | 140 | 140 | — |
| 2026-12-10 | 9 | 946 | 0 | 0 | 946 | 0,0104 |
| 2026-12-12 | 141 (11) | 24 362 | 1 | 78 | 24 440 | 0,2680 |
| **Total** | **173** | **28 901** | **6** | **699** | | **0,3179** |

- 2026-12-05: elección del modelo. 2026-12-10: primera prueba de `/procesar` con el modelo real
  (`procesar-real-1.md` y `procesar-real-2.md`). 2026-12-12: prueba corta, piloto y corrida oficial.
- En un día normal el bot usa entre 78 y 349 neuronas: de 1 a 2 llamadas de 30 a 220 neuronas cada una.
- **Precio.** Las neuronas que contó Cloudflare coinciden con el precio por token del catálogo,
  pasado a neuronas a USD 0,011 cada 1000. El 2026-12-12 hubo 281 140 tokens de entrada a USD 0,35
  por millón y 226 117 de salida a USD 0,75 por millón: USD 0,26799 = 24 362,4 neuronas, lo mismo
  que registró Cloudflare.
- **Plata real.** Según el mensaje de error 4006 («please upgrade to Cloudflare's Workers Paid
  plan»), la cuenta está en el plan gratuito, así que no se cobró nada. El token disponible no
  tiene permiso para leer la facturación, así que no se pudo comprobar en la API.

### 2026-12-12, tramo por tramo

| Hora UTC | Qué | Llamadas según Cloudflare | Neuronas según Cloudflare | Registro local | Diferencia |
|---|---|---|---|---|---|
| 02:30 | Bot (producción) | 1 | 77,6 | — | — |
| 08:22–08:26 | Prueba corta (3 escenarios) y piloto (24 × 1) | 33 | 5372,0 | 33 llamadas: 602,1 + 4769,9 = 5372,0 | **0** |
| 08:29–08:36 | Corrida oficial (24 × 5, concurrencia 6) | 97 correctas + 11 bloqueadas (4006) | 18 990,4 | se perdió (el script escribía todo al final) | — |
| 08:36–24:00 | Bot | 0 | 0 | — | — |

**Corrida oficial.** El registro de la corrida muestra 84 corridas completas y 10 redacciones con
IA, es decir 94 llamadas. Cloudflare contó 97 llamadas correctas. Las 3 de más son segundos
intentos por JSON inválido o corridas que estaban en curso al cortar y no llegaron al registro.
Las 11 bloqueadas son la corrida vaga_resuelta #3 y los reintentos del script viejo, que reintentaba
también el error de cuota. Cloudflare las cuenta con 0 neuronas.

**Estimación frente a consumo real** (neuronas):

| Concepto | Estimado antes | Real |
|---|---|---|
| Una llamada a /procesar con respuesta normal | 130–220 | 123–222 (piloto y prueba corta, 23 llamadas) |
| Una llamada a /procesar que degenera (se queda rellenando hasta 4096 tokens) | no estimado | 351–352 (4 de 24 en el piloto) |
| Una redacción con IA | no estimado | 49–79 |
| Una corrida completa (con segundos intentos y redacción) | ~175 | **226** de promedio (18 990 / 84) |
| La evaluación completa (120 corridas) | 20 000–25 000 | ~27 000 (USD 0,30) |

**Cuota gratuita.** Cloudflare bloqueó la primera llamada a las 08:36, cuando el día ya sumaba 21 953
neuronas: 21 875 de evaluación y 78 del bot. El tope es de 10 000, así que el corte llegó con más
del doble. Por eso el bloqueo de Cloudflare no protege al bot y el presupuesto local tiene que
cortar antes. Desde las 08:36 el bot no hizo ninguna llamada a la IA, y Cloudflare no registra
errores del bot ese día.

## 2. Presupuesto acumulativo (`scripts/eval/budget.ts`)

- **Registro:** `docs/eval/presupuesto.jsonl`. Solo crece y se versiona en el repositorio, así que
  el gasto se conserva entre ejecuciones, reanudaciones (`--resume`) y contenedores. Está sembrado
  con las 28 901 neuronas conciliadas arriba, así que el gasto anterior cuenta contra el presupuesto.
- **Reserva antes de cada llamada:** el peor caso. La entrada se estima a 3 caracteres por token y
  la salida completa hasta `max_tokens`: unas 375 neuronas para /procesar. Si la reserva pasara
  alguno de los dos topes, la llamada no sale y la evaluación se detiene.
- **Cargo después de la llamada:** el uso real que informa Cloudflare.
  - Si la API respondió con error (por ejemplo, el 4006), se cobra 0, igual que Cloudflare.
  - Si hubo un corte de red o se agotó el tiempo, se cobra la reserva entera, porque no se sabe si
    llegó a gastar.
  - Si el proceso muere entre la reserva y el cargo, la reserva queda cobrada entera.
- **Tope total:** USD 1, unas 90 909 neuronas, para todas las evaluaciones juntas. Cuenta cada
  neurona como si se pagara, aunque caiga en la cuota gratuita, así que no depende del plan de la
  cuenta. Ya se usaron USD 0,318 y quedan **USD 0,682, unas 62 000 neuronas**. Alcanza para repetir
  las 120 corridas (unas 27 000) con margen.
- **Tope diario,** por día UTC: la cuota se reinicia a las 00:00 UTC, que son las 18:00 en Honduras.
  - Si la cuenta es la del bot: 4000 neuronas, y además el bot nunca queda con menos de 3000 de la
    cuota gratuita (se lee su consumo del día en Cloudflare antes de empezar).
  - Si la cuenta es propia: 9000 por defecto, para quedarse bajo la cuota gratuita. Con
    `--tope-diario` se puede cambiar.
- **Corridas completas:** una corrida solo arranca si el presupuesto alcanza para su peor caso
  (958 neuronas). Si una llamada igual queda rechazada a mitad de corrida, esa corrida no se guarda
  y `--resume` la repite entera.
- **Conciliación al empezar:** si Cloudflare registró hoy más consumo REST que el registro, se
  agrega la diferencia. Nunca se resta.
- **Un registro, una evaluación:** un archivo `.lock` impide que dos evaluaciones usen el registro
  a la vez.

## 3. Separación de producción

| Qué | Producción | Evaluación |
|---|---|---|
| Código | Worker `ronda-md` | Scripts en `scripts/eval/` que corren el mismo código fuera del Worker |
| Datos | D1 `ronda-md` | SQLite en memoria, notas ficticias, Telegram simulado. Nunca toca D1 ni el bot |
| Acceso al modelo | Binding `env.AI` (`requestSource` = unknown) | API REST (`requestSource` = rest api) |
| Credenciales | Las del Worker | `EVAL_CF_ACCOUNT_ID` y `EVAL_CF_API_TOKEN` |
| Registro de gasto | Analíticas de Cloudflare | `docs/eval/presupuesto.jsonl`, conciliado con las analíticas |

Al arrancar, la evaluación consulta si la cuenta aloja el Worker `ronda-md`. Si lo aloja, o si no
se puede saber, no arranca sin `--permitir-cuenta-del-bot`, y en ese caso aplica el tope diario de
cuenta compartida.

**Lo que falta y no puedo hacer desde acá:**

1. Crear una cuenta de Cloudflare solo para evaluar. Es la única manera de que la evaluación no
   pueda dejar sin cuota al bot.
2. Crear en esa cuenta un token con los permisos «Workers AI: Read» y «Account Analytics: Read».
3. En este entorno de Claude Code, el proxy pone la credencial para api.cloudflare.com. Si la
   cuenta de evaluación es otra, esa credencial tiene que tener acceso a ella, o hay que guardar
   el token nuevo como secreto del entorno.

Hasta entonces, la evaluación usa la cuenta del bot con los topes de cuenta compartida.
