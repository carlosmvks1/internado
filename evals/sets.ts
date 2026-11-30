import type { EvalCase } from "./grade";
import { pase01 } from "./dev/pase-01";

/**
 * Desarrollo: casos usados para ajustar el prompt y el validador. Se pueden mirar en detalle.
 * Validación (holdout): casos inéditos para medir generalización. NO se ajusta el prompt mirándolos.
 * Ver evals/README.md.
 */
export const DEV: EvalCase[] = [pase01];

// Se cargan dinámicamente: el conjunto de validación puede estar vacío.
const holdoutModules = import.meta.glob<{ default: EvalCase }>("./holdout/*.ts", { eager: true });
export const HOLDOUT: EvalCase[] = Object.values(holdoutModules).map((m) => m.default);
