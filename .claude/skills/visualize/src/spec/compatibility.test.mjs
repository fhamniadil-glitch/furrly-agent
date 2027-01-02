import { evaluateVisualQuality } from "../validation/visual-quality.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateSpecReport } from "../sdk/reasoning.mjs";
import { compileSpecToStudio } from "./compile.mjs";
import { planVisualWork } from "./orchestration.mjs";
import { validateSpec } from "./schema.mjs";

// The old PID integrator used RK4, but also carried ignored display equations.
const legacyModel = {
  "constants": [
    {
      "id": "timeScale",
      "value": 1,
      "unit": "s",
      "label": "Normalized simulation time unit"
    }
  ],
  "equations": [
    {
      "id": "damping",
      "label": "PD ζ ref",
      "unit": "",
      "expr": "round((0.4 + kd) / (2 * sqrt(kp)), 2)"
    },
    {
      "id": "overshootPct",
      "label": "Overshoot",
      "unit": "%",
      "expr": "damping < 1 ? round(100 * exp(-PI * damping / sqrt(1 - damping * damping)), 1) : 0"
    },
    {
      "id": "steadyError",
      "label": "Err (6 s)",
      "unit": "",
      "expr": "ki > 0 ? 0 : round(0.15 * target / kp, 3)"
    },
    {
      "id": "settlingS",
      "label": "Settling",
      "unit": "s",
      "expr": "round(4 * timeScale / (damping * sqrt(kp)), 2)",
      "definedWhen": "damping >= 0.2",
      "unavailable": "Unsettled"
    }
  ]
};

for (const name of ["compound-growth","gear-pair","orbital-escape","pid-control","queue-latency","transformer-attention"]) {
  test(name + " accepts pre-contract 1.0 for preview only", () => {
    const s = JSON.parse(readFileSync(new URL("../../examples/specs/" + name + ".spec.json", import.meta.url)));
    delete s.mechanism;
    if (s.concept) delete s.concept.mechanism;
    if (name === "pid-control") {
      s.model = { ...s.model, ...structuredClone(legacyModel) };
      s.parameters.forEach(p => p.unit = "");
    }
    const before = structuredClone(s);
    const normalized = validateSpec(s);
    const report = validateSpecReport({spec:s});
    assert.ok(report.valid, JSON.stringify(report.issues));
    assert.equal(report.visual.status, "legacy");
    const work = planVisualWork(s);
    assert.equal(work.plan.status, "legacy");
    assert.match(work.plan.reason, /missing mechanism facts/i);
    assert.deepEqual(work.jobs, []);
    assert.ok(compileSpecToStudio(s).length);
    assert.throws(() => compileSpecToStudio(s,{strictVisual:true}), /missing mechanism facts/i);
    assert.deepEqual(s,before);
    if (name === "pid-control") {
      assert.equal(normalized.model.equations[1].output, "overshootPct");
      assert.equal(normalized.parameters[0].unit,"N/m");
      s.model.equations[1].expr = s.model.equations[1].expr.replaceAll(" ", "  ");
      assert.deepEqual(validateSpec(s),normalized);
      assert.deepEqual(evaluateVisualQuality(s).blockers,evaluateVisualQuality(normalized).blockers);
      s.model.equations[1].expr = "0";
      assert.throws(() => validateSpec(s), /INVALID_INTEGRATOR/);
    }
  });
}
