# Dónde estamos y qué sigue

**Corte de producto del 14 de diciembre de 2026, hora de Honduras.** Esta página registra evidencias fechadas. Al retomar, volver a consultar las referencias remotas. [Inicio](../README.md) · [Decisiones](DECISIONES.md) · [Revisión de Claude](COLABORACION.md)

## Corte del 18 de diciembre de 2026 · Honduras

- **`main` contiene todo lo que corre en producción.** Se fusionaron, en este orden, F0 (PR #4), F1 (PR #5), el pase oral (PR #7), los arreglos de confiabilidad, el archivo histórico (PR #3) y esta memoria (PR #6). Las ramas de trabajo viejas quedaron como etiquetas `archivo/<rama>`, sin perder ningún commit.
- **Producción:** v0.7.1, código `7458368`, versión de Cloudflare `aa121d4f-769b-47d1-bf50-06ea3fe8f295` (18 dic.). Para volver al pase oral sin los arreglos: `npx wrangler versions deploy 28efdf10-e4bf-461b-ac42-d37dd18fd9cf@100`.
- **Qué agregó v0.7.1:**
  - Consultas en lotes por el límite de 100 parámetros de D1 (`/ronda` fallaba con más de 100 tareas hechas).
  - Una vencida en espera sigue contando como vencida, marcada con ⏸.
  - Las notas «sin tareas» quedan visibles y se pueden devolver a `/bandeja`.
  - El cron recupera las notas de lotes fallidos.
  - `/rotacion` exporta en Markdown y JSON y después borra los datos del chat.
- **Verificación:** 334 pruebas locales y `tsc` limpio. Falta el recorrido en Telegram.
- **Auditoría de producto y plan:** [auditoria-producto-2026-12.md](auditoria-producto-2026-12.md). Los riesgos «En espera y vencida» y «Repositorio» de la tabla de abajo quedaron resueltos con este corte.

## Qué versión leer

| Referencia | Evidencia | Uso |
|---|---|---|
| [main al corte](https://github.com/carlosmvks1/internado/tree/1d91435ce0e1b53daca1c01e588e445d0d9e0261) | `1d91435`, v0.6.1, también punta de `claude/friendly-cray-hpg2f3` | Base de esta memoria. Contiene código, migraciones, pruebas e integración de la Mini App. Los traspasos que describían un README solitario quedaron desactualizados. |
| [PR #4](https://github.com/carlosmvks1/internado/pull/4) abierto | `1d0bd1e` incluye F0, v0.6.2, con despliegue documentado del código `36bc6da` | Evita el recorte de acciones a medias y separa tareas sin vincular. Incluido en #5 según su descripción. Verificar solapamiento antes de integrar. |
| [PR #5](https://github.com/carlosmvks1/internado/pull/5) abierto | `claude/relaxed-fermi-3x5gzo` en [998e265](https://github.com/carlosmvks1/internado/tree/998e265adaea4753d6843021cc7a8091ec9904e4) | Referencia para estudiar F1, la experiencia nativa de Telegram y la investigación posterior. El PR reporta 316 pruebas y comprobación de tipos. |
| Última publicación documentada | [Registro de la rama F1](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/docs/VERSIONES.md) informa v0.7.0, código `e5f68e7`, 14 dic. 18:29 en Honduras, 15 dic. 00:29 UTC | No se consultó Cloudflare al preparar esta memoria. La punta del PR y el código que se informa desplegado son referencias distintas. El registro en `main` termina antes. |

**Cómo elegir la base.** Para documentación compartida, partir de la rama principal vigente. Para revisar la ficha F1, partir del commit del PR que la contiene y leer la memoria de esta rama si aún no ha llegado allí. Para una incidencia en producción, contrastar primero la versión activa con su commit. No inferir qué corre por el nombre de una rama.

### Otras referencias que conviene conservar

- [PR #1](https://github.com/carlosmvks1/internado/pull/1), abierto. Experimento independiente de ciclos clínicos y abreviaturas locales en IndexedDB. No atribuir sus funciones al Worker.
- [PR #2](https://github.com/carlosmvks1/internado/pull/2), fusionado. Recuperación del Worker. [PR #3](https://github.com/carlosmvks1/internado/pull/3), abierto. Archivo histórico de v0.1 y v0.2. Mantener esas instrucciones en su contexto histórico.
- `dba3a4e`, controles de evaluación y fidelidad. `8a7be43`, jornada v0.6. `3fdf075`, integración de la Mini App. [Versiones](VERSIONES.md) y [análisis de consolidación previo](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/docs/investigacion-ux/CONSOLIDACION.md) explican su procedencia. El segundo documento precede al avance de `main`.

## Lo utilizable y sus límites

En v0.6.1 funcionan la captura, revisión de borradores, gestión de ingresos y camas, notas clínicas, resultados, indicaciones, tareas, plazos, recordatorios y jornada. La Mini App comparte D1 con el bot y cuenta con un preparador básico de interconsultas. En la copia de `main` usada para esta memoria, `npm run typecheck` terminó sin errores y `npm test` aprobó 288 pruebas locales. El recuento de 316 corresponde al informe de F1, otra base. La prueba de uso comunicada por el usuario fue favorable al flujo y señaló deficiencias en la lectura y el estilo de redacción.

En F1, `/ronda` da acceso directo por paciente y agrupa las tareas. `/pacientes` muestra el censo. `/ronda 1` abre la ficha nativa con resultados, evolución, indicaciones, pendientes y anotación. El cálculo de próximas cubre 120 minutos, incluso al cruzar medianoche. La rama mantiene `/ronda_anterior` y `/pacientes_anterior`. Consultá [código F1](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/src/f1.ts).

## Presentación oral · 15 de diciembre de 2026, Honduras

El propietario fijó la [secuencia del pase](DECISIONES.md#secuencia-del-pase) y separó la presentación oral de la consulta del expediente y de la interconsulta. La primera maqueta dejaba los datos generales en gris tenue. La revisión local los destacó y conservó el día hospitalario antes de los diagnósticos. Se comprobó la navegación de la maqueta en navegador a 320 y 390 píxeles de ancho, con un caso ficticio en dos días. Esa evidencia no acredita Telegram en iPhone ni modifica el despliegue.

### Implementación del 16 de diciembre de 2026 · Honduras

Tras revisar la maqueta, el propietario autorizó implementar el pase. El [PR #7](https://github.com/carlosmvks1/internado/pull/7) en [83a8bf1](https://github.com/carlosmvks1/internado/commit/83a8bf19aad27c5e00a5088bcb44bca7758b4c44) parte de F1 en 998e265. El botón de presentación abre el primer pase o el seguimiento del ingreso. Solo «Marcar presentado» mueve el corte. La [guía de uso](https://github.com/carlosmvks1/internado/blob/83a8bf19aad27c5e00a5088bcb44bca7758b4c44/docs/PASE.md) explica cómo anotar y comparar resultados.

**Evidencia.** En Node 24 pasaron la comprobación de tipos y las 321 pruebas locales. Wrangler empaquetó el Worker en seco. Se verificó la igualdad del árbol Git local y remoto. El 16 de diciembre de 2026 a las 17:10 de Honduras se desplegó el árbol del PR #7 en 83a8bf1. Cloudflare confirmó el 100 % del tráfico en la versión `28efdf10-e4bf-461b-ac42-d37dd18fd9cf`, con las seis migraciones existentes. Se verificó la limpieza autorizada de las tablas de trabajo de D1, sin errores de claves foráneas y conservando las secuencias para no reutilizar identificadores. La ruta de la Mini App respondió HTTP 200.

**Siguiente comprobación.** Probar en Telegram para iPhone con un ingreso ficticio, incluida la posición de la pantalla al volver del guion y el formato de las tablas. El HTTP 200 no verifica el recorrido del bot. La limpieza fue una operación puntual y no debe repetirse al retomar. La investigación de la ficha rápida que sigue es un antecedente.

## Investigación de la ficha rápida

**Revisar la candidata de ficha antes de implementar.** La navegación ya permite llegar al paciente. El problema es recuperar información sin recorrer todo el mensaje. La investigación complementaria que se pensaba pedir a Claude ya aparece en el [informe de ficha](https://github.com/carlosmvks1/internado/blob/998e265adaea4753d6843021cc7a8091ec9904e4/docs/investigacion-ux/ficha-pase/FICHA-PASE.md). No repetirla desde cero.

1. **Astra revisa** el formateador real, los datos ficticios y las conclusiones. F1 ofrece dos registros recientes de cualquier clase. Una indicación puede desplazar el resultado buscado. Si Telegram conserva la parte inferior, la identificación superior puede quedar fuera de vista.
2. **Hipótesis pendiente.** La candidata A fija lugares por tipo de información y repite la identidad junto a las acciones. En una simulación pasó de 1,28 a 1,41 pantallas y aumentó el recorrido hasta una alergia. Es un costo concreto que hay que medir. La candidata sigue en documentación, fuera de `src/`.
3. **Prueba acotada.** Comparar con el [protocolo de lectura](ACEPTACION.md) y distinguir lo que puede comprobarse con datos sintéticos de lo que exige Telegram en iPhone. Decidir una propuesta, preservar el flujo y delimitar los cambios antes de implementar. Una simulación de navegador no acredita la experiencia final.

## Riesgos y pendientes

| Área | Qué queda por demostrar |
|---|---|
| Sincronización de avisos | En `3fdf075` se reprodujo un plazo guardado sin recordatorio al fallar la segunda escritura. En `main` las operaciones siguen separadas. Reproducir sobre la base elegida y comprobar recuperación sin duplicados. |
| En espera y vencida | El contador de `buildRonda` en v0.6.1 deriva de tareas en estado pendiente. Verificar qué ve el usuario si una espera vence y decidir una señal explícita sin doble conteo. |
| Mensajes largos | El registro de F1 advierte de ediciones directas que pueden dejar texto viejo al fallar una actualización. Revisar rutas fuera de `show()` y comprobar que el usuario pueda recuperar el contenido completo. |
| Interpretación | La [candidata v0.5.7](eval/candidata-v0.5.7.md) documenta limitaciones en listas, valores, fechas, cancelaciones y verbos. No convertir el resultado del conjunto guardado en garantía general. |
| Evidencia en servicio | Faltan confirmación operativa actual, revisión de privacidad antes de uso con datos reales y evidencia de que las pruebas de escritorio representan el teléfono. Queda pendiente verificar en privado el origen del material de pruebas previo, según [la revisión del 15 de diciembre](DECISIONES.md#discrepancias-y-revisiones-abiertas). |
| Repositorio | Resolver por separado la incorporación de F1 y el archivo histórico. No fusionar #4 y #5 a ciegas ni borrar ramas como efecto de una actualización documental. |

La preparación escrita de la evolución sigue pendiente. La adaptación de interconsultas sigue a la espera de ejemplos adecuados. La automatización entre agentes tiene su [propio plan](COLABORACION.md) y no modifica el funcionamiento del bot.
