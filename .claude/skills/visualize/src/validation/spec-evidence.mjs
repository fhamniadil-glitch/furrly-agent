import { replayGuide } from "./guided-replay.mjs";
import { evaluateSpecModel } from "../spec/integrators.mjs";
import { ExprError, evaluateExpr } from "../spec/expr.mjs";
import { auditStates, checkLesson } from "./evidence-check.mjs";

// Declarative specs are untrusted data. Supply the restricted expression
// evaluator explicitly so no author-supplied JavaScript can reach Node.
export function auditSpecEvidence(spec) {
  const defaults = Object.fromEntries(spec.parameters.map((p) => [p.id, p.default]));
  const variants = spec.variants?.length ? spec.variants : [{ name: "default" }];
  const config = {
    controls: spec.parameters.map(({ id, min, max, step }) => ({ id, min, max, step })),
    variants: variants.map((v) => ({ name: v.name, defaults: { ...defaults, ...v.defaults } })),
    steps: spec.steps,
    evidence: { ...spec.evidence, domain: spec.domain, claims: spec.claims, numbers: spec.numbers, limits: spec.model.limits },
  };
  checkLesson(config);
  if (spec.learningLoop && spec.learningChecks?.version === undefined) {
    checkLearningReferences(spec, defaults);
    replayGuide(spec, defaults);
  }
  return auditStates(
    config,
    (params) => evaluateSpecModel(spec, params),
    100000,
    ({ expr }) =>
      (sim) => {
        try {
          return Boolean(evaluateExpr(expr, sim));
        } catch (error) {
          if (error instanceof ExprError && /outside its domain/i.test(error.message)) return false;
          throw error;
        }
      },
  );
}

// Bind the numbers in the opening observation to the default state, in
// reading order. Keep a prediction's expected answer independent of its
// display order and require a replayable case for the scenario.
function checkLearningReferences(spec, defaults) {
  const loop = spec.learningLoop;
  if (!loop) return;
  const { observationFields, prediction } = spec.learningChecks ?? {};
  const values = loop.observe?.match(/[-+]?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (values.length || observationFields) {
    const state = { ...defaults, ...evaluateSpecModel(spec, defaults) };
    if (!Array.isArray(observationFields) || observationFields.length !== values.length ||
        observationFields.some((field,i) => typeof field !== "string" ||
          !Object.hasOwn(state,field) || state[field] !== values[i])) {
      throw Error("Guided observation must match learningChecks.observationFields at the default settings.");
    }
  }
  const choice = loop.predictChoice;
  if (choice && (!prediction || prediction.answer?.trim().replace(/\s+/g," ") !== choice.options[choice.correctIndex].trim().replace(/\s+/g," ") ||
      !spec.evidence.cases?.some(c => c.id === prediction.caseId && c.checks?.length))) {
    throw Error("Guided prediction must match the answer and replay case in learningChecks.prediction.");
  }
}
