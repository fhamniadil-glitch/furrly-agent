// Preview compatibility for visualize.spec/1 documents predating mechanism facts.
// Never fill in mechanism facts from the chosen renderer.
import { tokenize } from "./expr.mjs";
import { PID_INPUT_UNITS, PID_OUTPUT_UNITS } from "./integrators.mjs";

export function lacksMechanism(spec) {
  return spec.mechanism === undefined && spec.concept?.mechanism === undefined;
}

// Match only the historical PID descriptor. The runtime always used the
// integrator. Remove its obsolete display expressions without executing them.
const oldOutputs = {
  damping: "round((0.4 + kd) / (2 * sqrt(kp)), 2)",
  overshootPct: "damping < 1 ? round(100 * exp(-PI * damping / sqrt(1 - damping * damping)), 1) : 0",
  steadyError: "ki > 0 ? 0 : round(0.15 * target / kp, 3)",
  settlingS: "round(4 * timeScale / (damping * sqrt(kp)), 2)",
};

function sameTokens(actual, expected) {
  if (actual === expected) return true;
  if (typeof actual !== "string" || typeof expected !== "string") return false;
  try { return JSON.stringify(tokenize(actual)) === JSON.stringify(tokenize(expected)); }
  catch { return false; }
}

export function normalizeLegacyPid(spec) {
  if (spec.model?.integrator !== "pid-second-order-v1" || !lacksMechanism(spec)) return spec;
  const { constants, equations } = spec.model;
  if (!Array.isArray(constants) || constants.length !== 1 || constants[0]?.id !== "timeScale" ||
      constants[0].value !== 1 || constants[0].unit !== "s" ||
      !Array.isArray(spec.parameters) || !spec.parameters.every(p => p?.unit === "" && Object.hasOwn(PID_INPUT_UNITS, p.id)) ||
      !Array.isArray(equations) || !equations.every(eq => eq && Object.hasOwn(oldOutputs, eq.id) &&
        sameTokens(eq.expr,oldOutputs[eq.id]) && eq.output === undefined &&
        eq.unit === (eq.id === "steadyError" ? "" : PID_OUTPUT_UNITS[eq.id]) &&
        sameTokens(eq.definedWhen,eq.id === "settlingS" ? "damping >= 0.2" : undefined))) return spec;
  return {
    ...spec,
    parameters: spec.parameters.map(p => ({ ...p, unit: PID_INPUT_UNITS[p.id] })),
    model: {
      ...spec.model, constants: [],
      equations: equations.map(({expr, definedWhen, ...eq}) => ({
        ...eq, unit: PID_OUTPUT_UNITS[eq.id], output: eq.id,
      })),
    },
  };
}
