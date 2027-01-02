// Compatibility for unversioned pilot guides. Resolve the reference by model,
// never by lesson slug. New author-defined guides use guided-scenarios.mjs.
import references from "./guided-references.json" with { type: "json" };
import { referencePid } from "../../domains/pid-control/reference.mjs";
import { onGrid } from "../evidence/validate.mjs";
import { evaluateSpecModel } from "../spec/integrators.mjs";
import { evaluateExpr } from "../spec/expr.mjs";

function requireMatch(condition, description) {
  if (!condition) throw Error("Guided replay failed for " + description);
}

function matches(expected, actual) {
  return Object.entries(expected).every(([k, v]) => actual?.[k] === v);
}

// The text template prevents simultaneous edits to a choice and its local
// key. The independent scenarios below also catch a changed underlying model.
export function replayGuide(spec, defaults) {
  const template = Object.hasOwn(references, spec.model.id) && references[spec.model.id];
  const canonical = text => text?.trim().replace(/\s+/g," ");
  requireMatch(
    template,
    "unknown legacy guide. Supply learningChecks.version 1 scenarios",
  );
  for (const [stage, expected] of Object.entries(template)) {
    const actual = spec.learningLoop[stage];
    if (typeof expected === "string") requireMatch(canonical(actual) === canonical(expected), stage);
    else
      requireMatch(
        canonical(actual?.prompt) === canonical(expected.prompt) &&
          canonical(actual.explanation) === canonical(expected.explanation) &&
          actual.options?.length === expected.options.length &&
          expected.options.every((text, i) => canonical(text) === canonical(actual.options[i])) &&
          actual.correctIndex === expected.correctIndex,
        stage,
      );
  }
  const challenges = spec.steps.filter(step=>step.tryOut);
  requireMatch(challenges.length === 1, "single legacy challenge");
  const challenge = challenges[0].tryOut.expr;
  requireMatch(challenge, "test challenge");

  function run(params, { preset, example } = {}) {
    requireMatch(
      spec.parameters.every((p) => onGrid(p, params[p.id])),
      "control range",
    );
    if (preset) {
      const variant = spec.variants?.find((v) => v.name === preset);
      requireMatch(
        variant && matches(params, { ...defaults, ...variant.defaults }),
        preset,
      );
    }
    if (example) {
      const c = spec.evidence.cases.find((c) => c.id === example);
      requireMatch(matches(params, c?.params), example);
    }
    return evaluateSpecModel(spec, params);
  }

  if (spec.model.integrator === "pid-second-order-v1") {
    const pid = (kp, ki, kd, options) => {
      const state = run({ kp, ki, kd, target: 1 }, options);
      const ref = referencePid(kp, ki, kd, 1);
      requireMatch(
        ["overshootPct", "steadyError", "settlingS"].every(
          (id) => ref[id] === state[id],
        ),
        "PID response",
      );
      return state;
    };
    requireMatch(
      matches({ kp: 4, ki: 0, kd: 1.5, target: 1 }, defaults),
      "PID observation",
    );
    pid(4, 0, 1.5, { preset: "damped" });
    requireMatch(
      spec.learningChecks?.prediction?.caseId === "ringing-motion",
      "PID prediction case",
    );
    const ringing = pid(10, 0, 0, {
      preset: "ringing",
      example: "ringing-motion",
    });
    requireMatch(
      ringing.overshootPct > 0 && ringing.settlingS === null,
      "PID prediction",
    );
    const braked = pid(10, 0, 4.5);
    const tuned = pid(10, 0.5, 4.5);
    requireMatch(
      braked.overshootPct < ringing.overshootPct &&
        tuned.steadyError < braked.steadyError &&
        evaluateExpr(challenge, tuned) &&
        tuned.overshootPct <= 5 &&
        tuned.steadyError <= 0.02 &&
        tuned.settlingS !== null &&
        tuned.settlingS <= 5,
      "PID Try and test",
    );
    const unstable = pid(1, 4, 1, { example: "unstable-response" });
    requireMatch(
      !referencePid(1, 4, 1, 1).stable &&
        unstable.overshootPct > 200 &&
        unstable.settlingS === null,
      "PID transfer",
    );
    return;
  }

  requireMatch(spec.visual.view === "weights", "unregistered guide");
  requireMatch(
    matches({ queryFocus: 1, temperature: 1, affinity: 2 }, defaults),
    "attention observation",
  );
  requireMatch(
    spec.learningChecks?.prediction?.caseId === "peak-pass",
    "attention prediction case",
  );
  function attention(temperature, options) {
    const state = run({ queryFocus: 1, temperature, affinity: 2 }, options);
    // Compute full-precision probabilities independently of the expression tree.
    const raw = [0, 1, 2, 3].map((i) =>
      Math.exp((2 * Math.exp(-((i - 1) ** 2) / 1.15)) / temperature),
    );
    const sum = raw.reduce((a, b) => a + b);
    const weights = raw.map((v) => v / sum);
    const entropy = -weights.reduce((a, p) => a + p * Math.log2(p), 0);
    // w3 is the residual after three independently rounded weights.
    requireMatch(
      weights.every(
        (w, i) => Math.abs(w - state["w" + i]) <= (i === 3 ? 0.0015 : 0.0005),
      ) &&
        state.peakWeight === state.w1 &&
        Math.abs(state.entropy - entropy) <= 0.01,
      "softmax",
    );
    return state;
  }
  const balanced = attention(1, { preset: "balanced", example: "peak-fail" });
  const sharp = attention(1 / Math.sqrt(16), {
    preset: "sharp",
    example: "peak-pass",
  });
  const soft = attention(3);
  requireMatch(
    sharp.peakWeight === 0.981 &&
      balanced.peakWeight === 0.565 &&
      soft.peakWeight < balanced.peakWeight &&
      evaluateExpr(challenge, sharp) &&
      !evaluateExpr(challenge, balanced),
    "attention test and transfer",
  );
}
