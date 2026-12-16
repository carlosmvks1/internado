# Colaboración entre Astra y Claude Code

[Inicio](../README.md) · [Reglas compartidas](../AGENTS.md) · [Estado](ESTADO.md)

**Objetivo.** El responsable del producto da una instrucción a Astra, recibe una recomendación fundamentada y conserva el control de producción. El repositorio registra lo que hace falta para reanudar el trabajo en otra sesión.

## Plan y estado

| Etapa | Entrega | Cómo se cierra |
|---|---|---|
| 1. Memoria inicial | README, reglas de agentes, visión, decisiones, arquitectura, estado y aceptación. | Revisar el cambio documental y sus enlaces en GitHub. |
| 2. Contraste de Claude | Aportes de sus sesiones, recuperación de decisiones faltantes y correcciones con evidencia. | Astra contrasta cada diferencia. Las discrepancias sin evidencia quedan abiertas. |
| 3. Piloto de delegación | Un encargo documental con datos ficticios, un cambio y un dictamen. | Verificar quién lo ejecuta, qué cuota usa, dónde aparece la respuesta y cómo evitar una segunda ejecución. |
| 4. Automatización limitada | Solo tras validar el piloto, elegir mecanismo de entrega y revisión. | Confirmar permisos, límite de una corrección, condición de parada y comportamiento ante fallos. |

Al 15 de diciembre se completó una primera revisión cruzada con [cobertura parcial](DECISIONES.md#alcance-de-la-reconstrucción). Para completar la etapa 2, revisar las sesiones del 9 al 15 de diciembre por bloques, anotando qué fechas se cubrieron y qué decisiones cambiaron. Las etapas 3 y 4 siguen pendientes. El ensayo con respuesta simulada no acreditó una llamada real a Claude. Ningún archivo Markdown activa agentes por sí solo.

## Primera revisión de Claude

En una segunda pasada, conservar los aportes validados y concentrarse en los intervalos pendientes. Leer esta rama documental y consultar por separado la base de producto indicada en [Estado](ESTADO.md). Si las referencias cambiaron, actualizar el diagnóstico con su nueva evidencia. No mezclar los cambios de otros PR en el cambio documental.

1. Inventariar las sesiones propias accesibles sobre Ronda MD. Recorrer solicitudes, correcciones y respuestas completas, incluidos los cambios de criterio. Identificar por separado lo que solo se conoce por traspasos o informes. No presumir acceso a otras sesiones.
2. Contrastar la historia de captura, manejo de identidad, procesamiento, pruebas, presupuesto, Mini App, experiencia nativa y diseño de la ficha. Consultar especialmente los periodos de noviembre y principios de diciembre y la historia v0.1–v0.2. Identificar qué quedó acordado y qué era una sugerencia.
3. Verificar los commits y los resultados citados. Distinguir despliegue informado, versión observada y prototipo. Revisar si alguna incidencia tuvo una corrección posterior que esta memoria no recoja. No repetir investigaciones existentes ni realizar llamadas al bot, modelos de evaluación o infraestructura remota.
4. Proponer cambios puntuales a los documentos correspondientes en una rama independiente basada en la versión más reciente de esta memoria. No sustituir el trabajo existente por otro resumen. No incluir chats, capturas, nombres de pacientes, datos personales, URLs privadas ni secretos.
5. Entregar una tabla con documento, afirmación previa, aporte, evidencia pública y estado de verificación. Añadir vacíos y conflictos al final. Si no hay evidencia suficiente, explicarlo. Limitar el cambio a documentación. Sin fusión ni despliegue.

## Cómo decide Astra qué delegar

Resolver directamente las preguntas sencillas. Delegar cuando una segunda investigación, un cambio aislable o una prueba independiente tenga un beneficio claro. Escribir antes los criterios de aceptación y mantener el juicio de revisión independiente. Si falta una capacidad o se alcanza una cuota, detener el intento y registrar el bloqueo.

### Plantilla de encargo

- Objetivo del usuario y resultado observable.
- Repositorio, rama, commit completo y versión de la memoria.
- Contexto mínimo, archivos permitidos y acciones excluidas.
- Casos sintéticos, criterios de aceptación y comandos de validación.
- Entrega esperada, evidencia, límite de gasto y condición de parada.

### Plantilla de dictamen

Explicar en lenguaje sencillo qué se hizo, qué funciona, qué riesgo queda, qué se verificó independientemente y qué falta demostrar. Vincular cada afirmación con la versión revisada. Indicar si acerca el producto al flujo del interno y recomendar aceptar, corregir o detener. Si hay corrección, dejar el encargo concreto. Aceptar técnicamente una propuesta y autorizar producción son decisiones separadas.

## Opciones de conexión, sin configurar

- **Mismo entorno.** Codex puede invocar la [CLI oficial de Claude Code](https://code.claude.com/docs/en/headless) con `claude -p` cuando esté instalada y autenticada. Permite recoger la respuesta en el mismo trabajo. Comprobar credenciales activas, herramientas, alcance, consumo y directorio de trabajo. Un servidor MCP que expone herramientas no garantiza delegación al modelo.
- **Nube.** Una [tarea de Claude Code](https://code.claude.com/docs/en/routines) puede reaccionar a un PR filtrado de GitHub. Para revisar, Astra puede seguir el encargo durante una sesión activa o usar [eventos de ChatGPT](https://learn.chatgpt.com/docs/automations) donde estén disponibles. Verificar el modelo y el chat de retorno mediante un piloto. El repositorio es público, por lo que un título, una etiqueta o texto de terceros nunca bastan para autorizar ejecución.
- **Seguridad del piloto.** Restringir el actor y la rama de origen, excluir aportes de forks, trabajar sin secretos de producción y evitar disparadores recíprocos. Registrar el identificador de tarea y el commit ya procesado. Si el control de permisos no es demostrable, usar una copia aislada con material ficticio.

La sesión principal conserva el diálogo. GitHub conserva decisiones verificables. Cada agente recibe únicamente el contexto necesario y explica los límites de lo que consiguió revisar.

## Retomar desde un chat nuevo

En Codex, abrí una copia confiable del proyecto que incluya [la Skill ronda-md](../.agents/skills/ronda-md/SKILL.md). Invocala con `$ronda-md` o elegila en la lista de habilidades. La detección automática depende del entorno. Con un conector de GitHub sin copia local, seleccioná la versión privada si está disponible o pedí leer el archivo de la Skill desde el repositorio.

Ejemplo de consulta inicial

> Retomá Ronda MD. Comprobá la rama de memoria, la de producto y la última entrega de Claude. Decime qué se verificó y cuál es la próxima decisión. Solo lectura.

La memoria dura mientras se mantengan actualizados los archivos. Las decisiones privadas que solo se mencionen en un chat pueden quedar fuera de la próxima sesión. La Skill no activa Claude, no selecciona modelo y no programa tareas. Si cambia el procedimiento, mantener alineadas la versión del repositorio y la del plugin privado. No ejecutar dos copias del mismo flujo en paralelo.
