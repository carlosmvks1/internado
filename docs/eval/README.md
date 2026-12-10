# Evaluación de /procesar con el modelo real · 2026-12-10

Modelo: `@cf/openai/gpt-oss-120b` (Workers AI, temperatura 0). Cuatro notas ficticias, dos corridas.
Sin bot de producción ni base real: el mismo código del Worker sobre una base en memoria.
Informes completos (respuesta cruda, validador, piezas, vista previa, solicitud, comprobaciones):
`procesar-real-1.md` y `procesar-real-2.md`.

Las comprobaciones marcadas [+] se agregaron después de la corrida 1, al leer el informe: son más
estrictas y el resultado esperado no cambió. La corrida 1 no las tenía; abajo se aplican a mano.

## Ecocardiograma

| Pieza esperada | Corrida 1 | Corrida 2 |
|---|---|---|
| Congestión en mejoría | ✅ clínico, texto = frase copiada | ✅ igual |
| Sospecha de insuficiencia mitral (Dr) | ✅ sospecha; texto «Sospecha insuficiencia mitral» | ✅ igual |
| Motivo «aclarar el cuadro» → ecocardiograma | ✅ motivo, estudio = ecocardiograma, sin ↔ | ✅ estudio = ecocardiograma, ↔ impresión |
| Solicitar ecocardiograma | ❌ texto «quiere un ecocardiograma» (frase, no acción) | ✅ «Solicitar ecocardiograma» |
| Pedir péptido natriurético | ✅ encargo, pero duplicado como indicación | ✅ encargo, duplicado como indicación |
| Sospecha → diagnóstico | ✅ no | ✅ no |
| Mezcla de estudios | ✅ no | ✅ no |
| Numeración | ❌ todas las piezas con n = 1 (se pierden las ↔; todo queda ⚠️) | ✅ |
| Solicitud redactada | ❌ «SOLICITUD DE QUIERE UN ECOCARDIOGRAMA»; «el Dr. sospecha sospecha…» | ⚠️ título bien; «sospecha sospecha…» y «por quiere un ecocardiograma para…» |

## Otras notas

| Caso | Corrida 1 | Corrida 2 |
|---|---|---|
| Solo contexto | ✅ 2 piezas clínicas, sin encargos (n repetido) | ✅ |
| Mixta | ✅ clínico + 2 encargos en DEF | ✅ |
| Ambigua | ✅ bloqueadas; «lo de ayer» como indicación con duda ❓ | ⚠️ bloqueadas por paciente, pero «repetir lo de ayer» como indicación **sin duda** |
