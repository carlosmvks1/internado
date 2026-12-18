# Claude como orquestador, Codex como efector

Esta guía resume cómo trabajar en este proyecto con **Claude Code** como orquestador y **Codex** (el agente de código de OpenAI) como efector.

- **Claude (orquestador):** entiende el pedido, planifica, divide el trabajo en pasos, le da instrucciones a Codex, elige el modelo y revisa el resultado.
- **Codex (efector):** ejecuta las instrucciones: escribe o modifica código, revisa y propone.

> **Dónde funciona:** solo en Claude Code **local** (en la computadora donde está instalado Codex con la sesión de ChatGPT iniciada). Las sesiones de Claude Code en la nube no tienen Codex, salvo que se configure el entorno (ver al final).

---

## 1. Instalación (una sola vez, en la computadora)

Requisitos: Node.js 18 o más nuevo y una cuenta de ChatGPT (o una clave de la API de OpenAI).

```bash
npm install -g @openai/codex
```

```bash
codex login
```

Comprobar que funciona sin modo interactivo:

```bash
codex exec --help
```

### Nota sobre el modo MCP

Las versiones viejas de Codex traían `codex mcp-server`, y con eso se podía registrar Codex como servidor MCP (`claude mcp add codex -- codex mcp-server`). **La versión instalada (0.179.0) ya no trae ese comando:**

- `codex mcp` hace lo contrario: le conecta servidores MCP **a** Codex.
- `codex app-server` usa un protocolo propio, no MCP, así que no se registra directo en Claude.

Por eso Claude llama a Codex **directo desde la terminal** con `codex exec` (ver la sección 2).

Alternativa opcional: el plugin oficial de OpenAI, `openai/codex-plugin-cc`, que usa `codex app-server` por debajo. Se instala dentro de Claude Code:

```
/plugin marketplace add openai/codex-plugin-cc
/plugin install codex@openai-codex
/reload-plugins
/codex:setup
```

Agrega comandos como `/codex:review`, `/codex:adversarial-review` y `/codex:rescue`. No hace falta para el flujo de esta guía.

---

## 2. Cómo llama Claude a Codex

Receta probada en Windows (por eso `codex.cmd`; en macOS o Linux es `codex`). **La instrucción va en un archivo y entra por la entrada estándar (`-`)**: en Windows, `codex.cmd` corta un argumento de varias líneas en la primera.

```
codex.cmd exec -m <modelo> -c model_reasoning_effort=<nivel> --sandbox read-only --skip-git-repo-check --ephemeral -o <archivo> - < instruccion.md
```

| Opción | Para qué sirve |
|---|---|
| `exec` | Ejecuta Codex sin modo interactivo: recibe la instrucción, trabaja y termina. |
| `--sandbox read-only` | **Por defecto**: Codex solo puede leer archivos, no modifica nada. |
| `--sandbox workspace-write` | Codex puede editar archivos del proyecto. **Solo cuando el usuario pide cambios.** |
| `--skip-git-repo-check` | Permite correrlo aunque la carpeta no sea un repositorio git. |
| `--ephemeral` | Cada llamada empieza de cero, sin conversaciones anteriores. |
| `-o <archivo>` | Guarda la respuesta final de Codex en un archivo para que Claude la lea completa. |
| `-m <modelo>` | Elige el modelo de Codex. |
| `-c model_reasoning_effort="high"` | Ajusta cuánto razona el modelo (por ejemplo `low`, `medium` o `high`). |

Codex usa la sesión de ChatGPT que se inició con `codex login`; la terminal de Claude la ve igual.

Prueba hecha: Claude le mandó una instrucción a Codex y este respondió exactamente `Codex is reachable from Claude.`

### Elegir el modelo

**La cuota de Codex es limitada.** Una revisión amplia con el modelo más potente y razonamiento alto,
pidiéndole leer todo el repositorio, consumió cerca del 10% de la cuota el 17-12-2026. Por eso Claude
siempre elige el modelo y el razonamiento a propósito, y nunca deja los valores por defecto.

Los modelos dependen de la cuenta y cambian seguido. Para ver el catálogo actual: `codex.cmd debug models`,
o `/model` dentro de `codex`. El valor por defecto está en `%USERPROFILE%\.codex\config.toml`; al
17-12-2026 es `gpt-6.3-astra` con razonamiento `medium`.

| Tipo de tarea | Modelo | Razonamiento |
|---|---|---|
| Preguntas puntuales y cambios chicos en un archivo | `gpt-6-luna` | `low` |
| Trabajo normal: funciones, arreglos, pruebas | `gpt-6.2-sol` | `low` o `medium` |
| Cambios difíciles en varios archivos o bugs sutiles | `gpt-6.3-astra` | `medium`; `high` solo avisando antes al usuario |

Reglas:
- Indicarle a Codex los **archivos exactos**. No pedirle que lea todo el repositorio.
- No usar `xhigh`, `max`, `ultra` ni `persistent` salvo que el usuario lo pida.
- No llamar a Codex para revisiones que Claude puede hacer solo, salvo que el usuario lo pida.
- Ejemplo: `codex.cmd exec -m gpt-6.2-sol -c model_reasoning_effort=medium --sandbox read-only --skip-git-repo-check --ephemeral -o <archivo> "<instrucción>"`.
  Codex marca `-c` como obsoleto, pero sigue funcionando.

---

## 3. El flujo de trabajo

1. **Entender y planificar (Claude).** Leer el pedido y el código relevante, y dividir el trabajo en pasos chicos y verificables.
2. **Instruir (Claude → Codex).** Por cada paso, armar una instrucción concreta: qué archivos tocar, qué hacer, qué criterios cumplir y qué no tocar.
3. **Ejecutar (Codex).** Con `--sandbox read-only` para revisar u opinar, o con `--sandbox workspace-write` para implementar.
4. **Revisar (Claude).**
   - Ver los cambios con `git diff`.
   - Correr los tests (`npm test`) y comprobar que funcione.
   - Comparar con lo que se pidió.
5. **Corregir.** Si algo está mal, devolverle a Codex instrucciones de corrección o arreglarlo Claude directamente.
6. **Resumir.** Al final, contarle al usuario qué se hizo, qué se verificó y qué quedó pendiente.

### Reglas de seguridad

- **Git limpio antes de escribir:** antes de darle permiso de escritura a Codex, el trabajo tiene que estar commiteado, así un mal resultado se descarta fácil.
- **Solo lectura por defecto:** `workspace-write` únicamente cuando el usuario pidió cambios.
- **Nada se da por terminado sin revisión:** cada cambio de Codex pasa por `git diff` y tests antes de aceptarse.
- **Tiempo de espera:** las tareas de Codex pueden tardar varios minutos; darles tiempo suficiente antes de asumir que fallaron.

---

## 4. Cómo pedirlo (ejemplos)

Para revisar u opinar (solo lectura):
- "Pedile a Codex que revise este script."
- "Pedile a Codex una segunda opinión sobre este plan."
- "Que Codex escriba X y comparalo con lo mío."

Para implementar (orquestador + efector):

> "Quiero agregar [función X]. Planificalo y dividilo en pasos. Cada paso dáselo a Codex con permiso de escritura, usando el modelo más potente para lo difícil. Después de cada paso revisá el diff y corré los tests. Si algo falla, pedile a Codex que lo corrija. Al final mostrame un resumen de lo que se hizo."

---

## 5. Usar Codex desde sesiones en la nube (opcional, no configurado)

Para que las sesiones de Claude Code en la nube también usen Codex, hay que configurar su entorno:

- permitir en la red el acceso a los servidores de OpenAI,
- guardar una clave de la API de OpenAI como credencial del entorno (no en el repo),
- instalar Codex en el script de inicio del entorno (`npm install -g @openai/codex`).

Por ahora el flujo se usa solo en local.
