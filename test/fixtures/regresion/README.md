# Pruebas de regresión con respuestas reales

Cada archivo guarda una respuesta real del modelo (`responses`) a notas **ficticias**
(`scripts/eval/scenarios.ts`) y la medición de referencia (`score`). `test/regresion.test.ts` vuelve a
procesar la respuesta con el código actual y falla si alguna métrica empeora.

- `piloto-*.json`, `prueba-corta-*.json`: 23 respuestas de `@cf/openai/gpt-oss-120b` del 2026-12-12.
- Las corridas futuras con errores se agregan acá (`scripts/eval-procesar.ts`). Revisalas antes de
  versionarlas.

Si una corrección mejora una métrica, actualizá la referencia. Nunca la bajes para que pase una prueba.

**Re-mediciones (`remediciones`).** Si cambia el evaluador y no la respuesta, la referencia se vuelve
a medir de forma explícita. El archivo conserva la medición anterior (`antes`) y el motivo. Nunca se
hace en silencio. v0.5.4 re-midió dos referencias:
- `piloto-expediente`: el hecho «crea» exige 2.1 y 1.6. Antes contaba como omisión; ahora se
  recupera sin error, porque la pieza guarda la frase con sus valores.
- `piloto-indicaciones`: «Solicitar furosemida» antes contaba como omisión más una pieza adicional;
  ahora cuenta como error de acción señalado. `piecesWithErrors` pasa de 0 a 1, y
  `actionUnflagged = 0` es el límite que no puede empeorar.

Las otras 21 referencias ganaron las métricas nuevas (`values`, `action`, `valuesUnflagged`,
`actionUnflagged`), todas en 0.
