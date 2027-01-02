import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CONCEPT_SCHEMA,
  exploreRepresentations,
  evaluateVisualQuality,
  validateSpec,
  compileSpecToStudio,
  answerFollowUp,
  validateExportArtifact,
  benchmarkCases,
  runBenchmarks,
} from "../src/sdk/index.mjs";
import { evaluateSpecModel, simulatePidResponse } from "../src/spec/integrators.mjs";
import { evaluateExpr, parseExpr } from "../src/spec/expr.mjs";
import { runGeneralizationEval } from "../scripts/eval-generalization.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const loadSpec = name => JSON.parse(readFileSync(resolve(ROOT, "examples/specs", name + ".spec.json"), "utf8"));

test("Phase 5 P0-1: PID single authoritative RK4 model achieves 0/5,940 false positives and matches all 12 domain benchmarks", () => {
  const pid = loadSpec("pid-control");
  validateSpec(pid);
  const tryAst = parseExpr(pid.steps[1].tryOut.expr);

  // Reproduce Codex's exact Routh-unstable counterexample: kp=1, ki=4, kd=1, target=1
  const unstable = evaluateSpecModel(pid, { kp: 1, ki: 4, kd: 1, target: 1 });
  assert.ok(unstable.overshootPct > 200, "expected >200% simulated overshoot at kp=1, ki=4, kd=1");
  assert.ok(unstable.steadyError > 2.0, "expected large divergence error at kp=1, ki=4, kd=1");
  assert.equal(unstable.settlingS, null, "expected unsettled (null) settling time for Routh-unstable loop");

  // Exhaustive sweep over all 5,940 admissible slider combinations
  let total = 0, passed = 0, falsePos = 0, mismatches = 0;
  for (let kp = 1; kp <= 12; kp += 1) {
    for (let ki = 0; ki <= 4; ki += 0.5) {
      for (let kd = 0; kd <= 5; kd += 0.5) {
        for (let target = 0.5; target <= 1.5; target += 0.25) {
          total++;
          const out = evaluateSpecModel(pid, { kp, ki, kd, target });
          const sim = simulatePidResponse(kp, ki, kd, target);
          if (out.overshootPct !== sim.overshootPct || out.steadyError !== sim.steadyError || out.settlingS !== sim.settlingS) {
            mismatches++;
          }
          const verified = out.settlingS != null && Boolean(evaluateExpr(tryAst, out));
          if (verified) {
            passed++;
            if (sim.overshootPct > 5 || sim.steadyError > 0.02 || sim.settlingS == null || sim.settlingS > 5) {
              falsePos++;
            }
          }
        }
      }
    }
  }
  assert.equal(total, 5940);
  assert.equal(mismatches, 0, "telemetry model must never disagree with RK4 simulation");
  assert.ok(passed > 50, "challenge must remain honestly solvable across tuned gains");
  assert.equal(falsePos, 0, "zero false positives permitted against simulated overshoot/error/settling");

  // Independent domain reference pack + planted analytical-approximation fault detection
  const cases = benchmarkCases("pid-control");
  assert.equal(cases.length, 12);
  assert.equal(runBenchmarks(cases, [{ name: "default", defaults: {} }], p => evaluateSpecModel(pid, p)), 12);
  assert.throws(
    () => runBenchmarks(cases, [{ name: "default", defaults: {} }], ({ kp, kd }) => {
      const z = (0.4 + kd) / (2 * Math.sqrt(kp));
      return {
        overshootPct: z < 1 ? Number((100 * Math.exp(-Math.PI * z / Math.sqrt(1 - z * z))).toFixed(1)) : 0,
        steadyError: 0,
        settlingS: Number((4 / (z * Math.sqrt(kp))).toFixed(2)),
      };
    }),
    /Benchmark mismatch/,
    "legacy 2nd-order PD analytical approximation must be caught by pid-control benchmarks",
  );

  // Follow-up reasoning uses RK4 integrator honestly (never leaks 4.6% at kp=1, ki=4, kd=1)
  const fu = answerFollowUp(pid, "Why did overshootPct change compared to baseline?", {
    session: {
      view: { params: { kp: 1, ki: 4, kd: 1, target: 1 } },
      baseline: { label: "Start", params: { kp: 4, ki: 0, kd: 1.5, target: 1 } },
    },
  });
  assert.match(fu.answer, /pid-second-order-v1/);
  assert.match(fu.answer, /202\.1%/);
  assert.doesNotMatch(fu.answer, /4\.6%/);
});

test("Phase 5 P0-2 & P1-2: Deep semantic planner blocks false-ready traps and passes all 34 development fixtures with 0% false-ready rate", () => {
  const tank = exploreRepresentations({
    schema: CONCEPT_SCHEMA,
    question: "When does a water tank overflow?",
    learningObjective: "Predict when inflow exceeding outflow fills a tank past capacity.",
    entities: ["Water Tank", "Inflow Valve", "Drain Pipe"],
    behaviors: ["accumulation-depletion"],
    controls: ["Inflow rate", "Drain rate"],
    observables: ["waterLevel", "overflowRate"],
  });
  assert.equal(tank.status, "needs-primitive");
  assert.equal(tank.recommended.view, null);
  assert.ok(tank.missingCapabilities.length > 0);

  const heat = exploreRepresentations({
    schema: CONCEPT_SCHEMA,
    question: "How much heat moves from a hot cup to cold water?",
    learningObjective: "Predict thermal equilibrium temperature from heat capacity and conductivity.",
    entities: ["Hot Cup", "Cold Water", "Thermal Boundary"],
    behaviors: ["conservation-transfer"],
    controls: ["Initial temperature", "Thermal conductivity"],
    observables: ["heatFlux", "equilibriumTemp"],
  });
  assert.equal(heat.status, "needs-primitive");
  assert.equal(heat.recommended.view, null);
  assert.ok(heat.missingCapabilities.length > 0);

  const report = runGeneralizationEval();
  assert.ok(report.totalCases >= 30);
  assert.equal(report.passedCases, report.totalCases, JSON.stringify(report.failures));
  assert.equal(report.falseReadyCount, 0);
  assert.equal(report.falseReadyRate, 0);
  assert.equal(report.honestGapCount, report.honestGapExpected);
  assert.equal(report.dynamicBoxRejectionRate, 1);
  assert.equal(report.spatialFirstRate, 1);
  assert.equal(report.pidConsistency.falsePositives, 0);
  assert.equal(report.pidConsistency.falseNegatives, 0);
  assert.equal(report.pidConsistency.modelMismatches, 0);
});

test("Phase 5 P0-3: Strict compilation enforces full visual quality gate (including synthetic disclosure) without fabricating human grades", () => {
  const undisclosed = loadSpec("transformer-attention");
  undisclosed.model.assumptions = ["Exact softmax normalization"];
  undisclosed.model.limits = ["Single head only"];
  assert.throws(
    () => compileSpecToStudio(undisclosed, { strictVisual: true }),
    /UNGROUNDED_SYNTHETIC_DATA/,
    "strictVisual compilation must reject specs that fail evaluateVisualQuality",
  );

  // Post-build browser overlap blocker leaves human rubric ungraded
  const pid = loadSpec("pid-control");
  const blocked = evaluateVisualQuality(pid, {
    runtimeIssues: [],
    registeredIds: pid.entities.map(e => e.id),
    experimentObservedChange: true,
    overlapsDetected: 1,
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.blockers.some(b => b.code === "OCCLUDED_COMPONENTS"));
  assert.equal(blocked.humanReviewComplete, false);
  assert.equal(blocked.humanRubric.totalScore, null);
});

test("Phase 5 P1-1: Studio active learning runtime compiles cleanly for learningLoop specs, validates choices, and stays absent when omitted", () => {
  const attn = loadSpec("transformer-attention");
  const pid = loadSpec("pid-control");
  const gear = loadSpec("gear-pair");

  for (const spec of [attn, pid]) {
    const html = compileSpecToStudio(spec, { strictVisual: true });
    assert.match(html, /sd-learn-wrap/);
    assert.match(html, /predictChoice/);
    assert.match(html, /transferChoice/);
    const receipt = validateExportArtifact(html);
    assert.equal(receipt.ok, true, spec.id + ": " + JSON.stringify(receipt.errors));
    assert.equal(receipt.offlineSafe, true);
    assert.equal(receipt.privacyClean, true);
  }

  // Specs without learningLoop do not bundle the learning runtime JS
  const gearHtml = compileSpecToStudio(gear, { strictVisual: true });
  assert.doesNotMatch(gearHtml, /Guided Loop ·/);

  // Malformed choice rejected by schema validator
  const badChoice = structuredClone(attn);
  badChoice.learningLoop.predictChoice.correctIndex = 99;
  assert.throws(() => validateSpec(badChoice), /correctIndex/);
});
