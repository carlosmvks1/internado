# Archivo histórico v0.1–v0.2

Copia literal de archivos que solo existían en la rama `claude/determined-euler-o4b6sx`
(commit `8153f73`, «Spec: consumo medido coincide con la estimación»). Esa rama guarda la historia
original v0.1–v0.2; el código vigente (v0.6.1) se rescató más tarde desde el Worker desplegado y no
la incluye.

Se archivan aquí, fuera de `src/`, `test/` y `scripts/`, para no tocar la configuración vigente:
`tsconfig.json` no los incluye, `npm test` solo corre `test/*.test.ts` y ningún script de
`package.json` los usa. **No se ejecutan contra el código actual**: importan rutas y APIs de v0.2.

| Archivo aquí | Origen en `8153f73` | Qué es |
|---|---|---|
| `CLAUDE.md` | `CLAUDE.md` | Reglas de desarrollo de v0.2. Siguen vigentes en espíritu; promoverlo a la raíz es una decisión aparte. |
| `spec-v0.2.md` | `docs/spec-v0.2.md` | Especificación v0.2 y consumo medido de Workers AI. |
| `evals/` | `evals/` | Evaluación de la IA con conjuntos **dev** y **holdout**, calificador y casos. |
| `test-v02/` | `test/ai, bot, harness, sqlite-d1, v02, worker` | Pruebas de v0.2 con Vitest y un D1 sobre SQLite. |
| `tsconfig.test.json`, `vitest*.config.ts`, `package-v02.json` | raíz | Configuración con la que corrían. Renombrado `package.json` → `package-v02.json` para que no se confunda con el vigente. |

## Holdout

`evals/holdout/` se conserva tal cual: en `8153f73` solo contiene `.gitkeep` (ningún caso escrito
todavía). Sus reglas siguen en `evals/README.md`: los casos los escribe el usuario, se agregan sin
correr antes el modelo y no se ajusta el prompt mirándolos. Nadie miró ni modificó casos de holdout
en este rescate.

Correr estas evaluaciones consume Workers AI; no se ejecutaron.
