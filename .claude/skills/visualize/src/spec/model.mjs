// Browser model installer backed by the single authoritative evaluator in src/spec/integrators.mjs.
import { assertVisualState } from "./planning.mjs";
import { ExprError, evaluateExpr } from "./expr.mjs";
import { evaluateSpecModel } from "./integrators.mjs";

export { evaluateSpecModel };

export function installModel(spec) {
  globalThis.__specEvalModel = params => {
    const state = evaluateSpecModel(spec, params);
    assertVisualState(spec.visual, state);
    return state;
  };
  globalThis.__specEvalExpr = (expr, sim) => {
    try {
      return Boolean(evaluateExpr(expr, sim));
    } catch (err) {
      if (err instanceof ExprError && /outside its domain/i.test(err.message)) return false;
      throw err;
    }
  };
}
