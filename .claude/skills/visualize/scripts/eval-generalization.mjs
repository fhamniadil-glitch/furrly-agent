#!/usr/bin/env node
// Development 34-topic generalization & semantic-integrity evaluation suite.
// Measures: representation suitability, false-ready rate (target: 0%), honest capability gap rate,
// generic-box rejection rate on dynamic concepts, Engine-A-first evaluation, and shipped spec consistency.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CONCEPT_SCHEMA,
  exploreRepresentations,
  evaluateVisualQuality,
  validateSpec,
} from "../src/sdk/index.mjs";
import { referencePid } from "../domains/pid-control/reference.mjs";
import { evaluateSpecModel } from "../src/spec/integrators.mjs";
import { evaluateExpr, parseExpr } from "../src/spec/expr.mjs";
import { isMain } from "./lib/main.mjs";

const ROOT = resolve(import.meta.dirname, "..");

export function runGeneralizationEval() {
  const suite = JSON.parse(readFileSync(resolve(ROOT, "evals/generalization-30.json"), "utf8"));
  const results = [];

  let passed = 0;
  let trapTotal = 0;
  let falseReady = 0;
  let gapExpected = 0;
  let honestGap = 0;
  let dynamicTotal = 0;
  let boxesRejected = 0;
  let spatialFirst = 0;

  for (const item of suite.cases) {
    const out = exploreRepresentations({ schema: CONCEPT_SCHEMA, ...item.concept });
    const statusOk = item.expectStatus.includes(out.status);
    const viewOk = item.expectView ? out.recommended.view === item.expectView : true;
    const engineOk = item.expectEngine ? out.recommended.engine === item.expectEngine : true;
    const forbidHit = (item.forbidViews ?? []).includes(out.recommended.view);
    const isDynamic = item.concept.behaviors.some(b => b !== "dependency-causality") || (item.concept.controls?.length ?? 0) > 0;
    const topo = out.candidates.find(c => c.view === "topology");

    if (out.spatialEvaluatedFirst) spatialFirst++;
    if (isDynamic) {
      dynamicTotal++;
      if (topo?.status === "rejected" && out.recommended.view !== "topology") boxesRejected++;
    }
    if (!item.expectStatus.includes("ready")) {
      trapTotal++;
      if (out.status === "ready") falseReady++;
    }
    if (item.expectStatus.includes("needs-primitive") || item.expectStatus.includes("composable")) {
      gapExpected++;
      if (out.missingCapabilities.length > 0 && out.status !== "ready") honestGap++;
    }

    const ok = statusOk && viewOk && engineOk && !forbidHit && (!isDynamic || out.recommended.view !== "topology");
    if (ok) passed++;
    results.push({
      id: item.id,
      category: item.category,
      discipline: item.discipline,
      ok,
      status: out.status,
      expectedStatus: item.expectStatus,
      view: out.recommended.view,
      engine: out.recommended.engine,
      missingCount: out.missingCapabilities.length,
      forbidHit,
    });
  }

  // Shipped spec quality + exhaustive 5,940-point PID consistency audit
  const shippedNames = ["gear-pair", "queue-latency", "orbital-escape", "compound-growth", "transformer-attention", "pid-control"];
  const shippedQuality = shippedNames.map(name => {
    const spec = JSON.parse(readFileSync(resolve(ROOT, "examples/specs", name + ".spec.json"), "utf8"));
    validateSpec(spec);
    const q = evaluateVisualQuality(spec);
    return { id: name, ok: q.ok, blockers: q.blockers.length, hasLearningLoop: Boolean(spec.learningLoop) };
  });

  const pidSpec = JSON.parse(readFileSync(resolve(ROOT, "examples/specs/pid-control.spec.json"), "utf8"));
  const tryAst = parseExpr(pidSpec.steps[1].tryOut.expr);
  let pidGrid = 0, pidPassed = 0, pidFalsePos = 0, pidMismatches = 0, pidMisses = 0;
  for (let kp = 1; kp <= 12; kp += 1)
    for (let ki = 0; ki <= 4; ki += 0.5)
      for (let kd = 0; kd <= 5; kd += 0.5)
        for (let target = 0.5; target <= 1.5; target += 0.25) {
          pidGrid++;
          const out = evaluateSpecModel(pidSpec, { kp, ki, kd, target });
          const sim = referencePid(kp, ki, kd, target);
          if (out.overshootPct !== sim.overshootPct || out.steadyError !== sim.steadyError || out.settlingS !== sim.settlingS) pidMismatches++;
          const expected = sim.overshootPct <= 5 && sim.steadyError <= 0.02 && sim.settlingS != null && sim.settlingS <= 5;
          if (expected && (out.settlingS == null || !evaluateExpr(tryAst, out))) pidMisses++;
          if (out.settlingS != null && Boolean(evaluateExpr(tryAst, out))) {
            pidPassed++;
            if (sim.overshootPct > 5 || sim.steadyError > 0.02 || sim.settlingS == null || sim.settlingS > 5) pidFalsePos++;
          }
        }

  const total = suite.cases.length;
  return {
    schema: "visualize.generalization-report/1",
    totalCases: total,
    passedCases: passed,
    suitabilityAccuracy: Number((passed / total).toFixed(4)),
    falseReadyCount: falseReady,
    falseReadyRate: Number((falseReady / Math.max(1, trapTotal)).toFixed(4)),
    honestGapCount: honestGap,
    honestGapExpected: gapExpected,
    honestGapRate: Number((honestGap / Math.max(1, gapExpected)).toFixed(4)),
    dynamicBoxRejectionRate: Number((boxesRejected / Math.max(1, dynamicTotal)).toFixed(4)),
    spatialFirstRate: Number((spatialFirst / total).toFixed(4)),
    supportedCount: total - trapTotal, negativeCount: trapTotal,
    falseRejections: results.filter(r => r.expectedStatus.includes("ready") && !r.ok).length,
    pidConsistency: { reference: "Taylor order 12", falseNegatives: pidMisses, gridStates: pidGrid, passedChallenge: pidPassed, falsePositives: pidFalsePos, modelMismatches: pidMismatches },
    shippedQuality,
    failures: results.filter(r => !r.ok),
    cases: results,
  };
}

if (isMain(import.meta.url)) {
  const report = runGeneralizationEval();
  const pid = report.pidConsistency;
  if (report.failures.length || report.shippedQuality.some(q=>!q.ok) ||
      pid.falseNegatives || pid.falsePositives || pid.modelMismatches) process.exitCode = 1;
  const json = process.argv.includes("--json");
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `generalization: ${report.passedCases}/${report.totalCases} passed` +
      ` · false-ready ${report.falseReadyCount}/${report.cases.filter(c => !c.expectedStatus.includes("ready")).length} (${(report.falseReadyRate * 100).toFixed(1)}%)` +
      ` · honest-gaps ${report.honestGapCount}/${report.honestGapExpected}` +
      ` · box-rejection ${(report.dynamicBoxRejectionRate * 100).toFixed(1)}%` +
      ` · PID grid ${report.pidConsistency.falsePositives}/${report.pidConsistency.gridStates} false positives`
    );
    if (report.failures.length) {
      for (const f of report.failures) {
        console.error(`  FAIL ${f.id}: got ${f.status} (${f.view}), expected ${f.expectedStatus.join("|")}`);
      }
      process.exitCode = 1;
    }
  }
}
