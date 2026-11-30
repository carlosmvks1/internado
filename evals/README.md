# Evaluaciones de la IA

Dos conjuntos separados:

| Conjunto | Carpeta | Uso |
|---|---|---|
| Desarrollo | `evals/dev/` | Ajustar prompt y validador. Se puede mirar el detalle de cada fallo. |
| Validación | `evals/holdout/` | Medir generalización con anotaciones inéditas. **No se ajusta el prompt mirando estos casos.** |

## Reglas del conjunto de validación

1. Los casos los escribe el usuario y se agregan **sin** correr antes el modelo sobre ellos.
2. Se ejecutan con el prompt congelado (`promptVersion` queda registrado en el resultado).
3. La consola solo muestra aprobado/fallo y cantidad de fallos. El detalle queda en `evals/results/` para el análisis final.
4. Si después de ver resultados se cambia el prompt para corregir un fallo de un caso de validación,
   ese caso pasa a `evals/dev/` y se necesitan casos nuevos para volver a medir.

## Formato de un caso

Cada archivo de `evals/holdout/` exporta por defecto un `EvalCase` (ver `evals/grade.ts` y `evals/dev/pase-01.ts`):
las notas, las tareas esperadas, las notas sin tareas y las tareas prohibidas.

## Ejecución

```bash
EVAL_SET=dev EVAL_RUNS=3 npm run eval
EVAL_SET=holdout EVAL_RUNS=3 npm run eval
```

Requiere `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN`. Gasta cuota gratuita de Workers AI
(~400 Neurons por corrida de 20 notas medidos en Cloudflare; el límite diario gratuito es 10 000).
