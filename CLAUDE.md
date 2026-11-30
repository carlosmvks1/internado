# Ronda MD — instrucciones de desarrollo

Leer `docs/spec-v0.2.md` antes de cambiar comportamiento.

Reglas no negociables:
- La base de datos es la fuente de verdad. La IA solo propone; nada se guarda como tarea sin confirmación humana.
- Nunca perder una nota en silencio: persistir antes de confirmar (👍); si algo no se guarda, avisarlo.
- El texto original de cada nota se conserva siempre, aunque se procese.
- El sistema debe funcionar sin IA (comandos y botones).
- Solo datos ficticios en código, tests y ejemplos. Nunca secretos en el repositorio.
- Textos para el usuario en español (voseo); identificadores de código en inglés.

Antes de commitear: `npm test` y `npm run typecheck`.
