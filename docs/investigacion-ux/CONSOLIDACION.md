# Consolidación del repositorio: una sola rama de referencia

Estado al 14/12/2026 (`git fetch --prune`). **Es una propuesta: no moví ni borré ninguna rama.**

## Qué hay

| Rama | Último commit | Relación con lo desplegado | Contenido |
|---|---|---|---|
| `claude/friendly-cray-hpg2f3` | 1d91435 · 14/12 | **Es lo desplegado** (Worker `ronda-md`, versión bdf1dfed, v0.6.1) | Código integrado: bot, /ronda, Mini App |
| `claude/relaxed-fermi-3x5gzo` (esta) | 4b3c6a3 + docs | friendly-cray + investigación UX + F0 (v0.6.2, **sin desplegar**) | — |
| `codex/miniapp-jornada-sync` | 3fdf075 | contenida en friendly-cray | Integración de la Mini App |
| `claude/intelligent-mayer-2uoh2h` | 8a7be43 | contenida | v0.6 /ronda |
| `claude/hopeful-einstein-it96su` | ddcc858 | contenida | registro v0.4.3 |
| `codex/ronda-md-validacion-052` | dba3a4e | contenida | controles de fidelidad v0.5.2 |
| `main` | 33df7e7 | contenida (solo README) | — |
| `claude/determined-euler-o4b6sx` | 8153f73 · 30/11 | **No contenida:** 12 commits propios, historia original v0.1–v0.2 | Tiene archivos que **no están** en la referencia: `CLAUDE.md`, `docs/spec-v0.2.md`, `evals/` (pase-01 dev/holdout, grade, run), `test/` de v0.2 (harness, sqlite-d1, worker, bot, ai), configs de vitest |
| `feat/core-v0` | c1154d0 · 28/10 | No contenida; otro proyecto (Vite, «internado» 0.0.1, 25 commits) | Prototipo anterior, distinto de Ronda MD |

friendly-cray empezó con «Rescatar código de Ronda MD desde el Worker desplegado». Por eso la historia v0.1–v0.2 quedó en una línea paralela, y sus evaluaciones y la spec no se trajeron.

## Propuesta

1. **`main` como única rama de referencia** = lo que está desplegado o aprobado para desplegar.
   - Avanzar `main` por fast-forward a `1d91435` (v0.6.1, lo desplegado). Es posible porque `main` es ancestro.
   - Etiquetas: `v0.6.1` en 1d91435. Cuando apruebes desplegar F0: fusionar esta rama y etiquetar `v0.6.2`.
2. **Rescatar lo que solo vive en determined-euler** antes de archivarla. Un commit en `main` que copie:
   - `CLAUDE.md` (revisado contra el código actual)
   - `docs/spec-v0.2.md` → `docs/historico/`
   - `evals/` (para que el conjunto holdout no se pierda)

   Los tests de v0.2 con vitest se archivan como referencia, sin ejecutarlos: la suite actual es `node --test` con 294 tests.
3. **Archivar en vez de borrar.** Una etiqueta por rama: `archivo/<nombre>` para determined-euler, feat/core-v0, intelligent-mayer, hopeful-einstein, codex/*, friendly-cray. Después se borran las ramas. Nada se pierde, porque las etiquetas conservan los commits.
4. **Convención de ahora en adelante:**
   - Una rama corta por cambio, que sale de `main`.
   - PR hacia `main`.
   - Se despliega solo desde `main` y se registra en `docs/VERSIONES.md` con el commit.

## Qué necesito de vos

Empujar a `main`, crear etiquetas y borrar ramas remotas cambia el repositorio fuera de mi rama de trabajo. Lo hago solo con tu autorización explícita, paso por paso: primero 1 y 2, después 3.
