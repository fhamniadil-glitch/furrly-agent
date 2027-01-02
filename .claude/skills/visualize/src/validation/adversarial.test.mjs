import assert from "node:assert/strict";
import { test } from "node:test";
import { runAdversarialSuite, ADVERSARIAL_SCHEMA } from "./adversarial.mjs";
import { simModel as lruModel } from "../../examples/lru-studio/model.mjs";
import { simModel as schwarzschildModel } from "../../examples/schwarzschild/model.mjs";
import { simulateEngine as turbofanSimulate, VARIANTS as TURBOFAN_VARIANTS } from "../../examples/turbofan/model.mjs";

test("adversarial suite achieves 100% seeded-defect detection with zero false positives", () => {
  const report = runAdversarialSuite({
    models: {
      lru: lruModel,
      schwarzschild: schwarzschildModel,
      turbofan: p => turbofanSimulate(TURBOFAN_VARIANTS.airliner, p.throttlePct, p.bypassRatio),
    },
  });
  assert.equal(report.schema, ADVERSARIAL_SCHEMA);
  assert.equal(report.falsePositives, 0, "clean baselines failed: " + JSON.stringify(report.baselineResults.filter(b => !b.passed)));
  assert.equal(report.escaped, 0, "escaped defects: " + JSON.stringify(report.results.filter(r => !r.detected)));
  assert.equal(report.detected, report.totalPlanted);
  assert.equal(report.detectionRate, 1);
  assert.ok(report.totalPlanted >= 22);
  for (const cat of ["numerical", "dimensional", "benchmark", "coverage", "semantic", "trust", "freshness", "concurrency", "security"]) {
    assert.ok(report.byCategory[cat]?.planted >= 1, "missing category " + cat);
    assert.equal(report.byCategory[cat].escaped, 0, "escaped defect in category " + cat);
  }
});
