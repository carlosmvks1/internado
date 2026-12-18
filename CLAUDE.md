@AGENTS.md

# Claude Code en Ronda MD

Aplicá las instrucciones compartidas de la raíz. Si tu entorno no resuelve la importación, leé [AGENTS.md](AGENTS.md) directamente.

Para recuperar antecedentes propios, seguí la sección «Primera revisión de Claude» de [Colaboración](docs/COLABORACION.md). Contrastá los mensajes originales que tengas disponibles con los commits y las pruebas. Conservá las discrepancias abiertas hasta poder resolverlas con evidencia.

Para trabajar en la presentación oral, consultá la [secuencia del pase](docs/DECISIONES.md#secuencia-del-pase) antes de proponer o revisar una pantalla.

## Codex como efector

En Claude Code local, Claude trabaja como **orquestador** y Codex (OpenAI) como **efector**. La guía completa está en [docs/codex-orquestacion.md](docs/codex-orquestacion.md).

Resumen:

- Solo disponible en Claude Code local, donde Codex está instalado y con la sesión iniciada (`codex login`).
- Llamar a Codex desde la terminal (en Windows `codex.cmd`), con la instrucción en un archivo por la entrada estándar. En Windows, un argumento de varias líneas se corta en la primera:
  `codex.cmd exec -m <modelo> -c model_reasoning_effort=<nivel> --sandbox read-only --skip-git-repo-check --ephemeral -o <archivo> - < <instrucción.md>`
- Por defecto `--sandbox read-only`. Usar `--sandbox workspace-write` solo cuando el usuario pidió cambios, y con git limpio antes.
- La cuota de Codex es limitada: elegir siempre el modelo (`-m`) y el razonamiento (`-c model_reasoning_effort=...`) e indicarle los archivos exactos.
  - Tareas simples: `gpt-6-luna`, `low`.
  - Trabajo normal: `gpt-6.2-sol`, `low` o `medium`.
  - Difíciles en varios archivos: `gpt-6.3-astra`, `medium`; `high` solo avisando antes.
  - Detalle en la sección 2 de la guía.
- Claude planifica, divide en pasos, instruye a Codex y **revisa siempre** el resultado (`git diff` y `npm test`) antes de darlo por terminado. Si algo falla, pide la corrección a Codex o la hace él mismo.
