# Pruebas de regresión con respuestas reales

Cada archivo guarda una respuesta real del modelo (`responses`) a notas **ficticias**
(`scripts/eval/scenarios.ts`) y la medición de referencia (`score`). `test/regresion.test.ts` vuelve a
procesar la respuesta con el código actual y falla si alguna métrica empeora.

- `piloto-*.json`, `prueba-corta-*.json`: 23 respuestas de `@cf/openai/gpt-oss-120b` del 2026-12-12.
- Las corridas futuras con errores se agregan acá (`scripts/eval-procesar.ts`). Revisalas antes de
  versionarlas.

Si una corrección mejora una métrica, actualizá la referencia. Nunca la bajes para que pase una prueba.
