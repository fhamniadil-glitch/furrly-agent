import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateSpec } from "./schema.mjs";
import { checkSpecDimensions } from "../evidence/dimensions.mjs";
import { evaluateSpecModel, simulatePidResponse } from "./integrators.mjs";
import { answerFollowUp } from "./followup.mjs";
import { evaluateExpr } from "./expr.mjs";

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const pid = read("../../examples/specs/pid-control.spec.json");

test("PID direct answers and deltas report measured outputs and stability", () => {
  const session = { view: { params: { kp: 1, ki: 4, kd: 1, target: 1 } },
    baseline: { label: "Default", params: pid.variants[0].defaults } };
  for (const q of ["What is the overshoot?", "overshootPct?"]) {
    const result = answerFollowUp(pid, q, { session });
    assert.match(result.answer, /202\.1%/);
    assert.equal(result.citations[0].output, "overshootPct");
  }
  assert.match(answerFollowUp(pid, "What is Settling?", { session }).answer, /Unsettled/);
  assert.match(answerFollowUp(pid, "Is the loop stable?", { session }).answer, /unstable.*-2\.6/);
  assert.match(answerFollowUp(pid, "What changed?", { session }).answer, /stable.*unstable.*202\.1%/);
  session.view.params = { kp: 5, ki: 2, kd: 0, target: 1 };
  assert.match(answerFollowUp(pid, "Is the loop stable?", { session }).answer, /marginal.*0/);
  assert.equal(simulatePidResponse(5, 2, 0, 1).divergent, false);
});

test("PID outputs follow the domain units and use the RK4 boundary evaluator", () => {
  const units = read("../../domains/pid-control/domain.json").units;
  const report = checkSpecDimensions(pid);
  assert.ok(report.ok, JSON.stringify(report.issues));
  for (const f of [...pid.parameters, ...pid.model.equations]) assert.equal(f.unit, units[f.id] ?? "");
  for (const eq of pid.model.equations) {
    assert.equal(eq.output, eq.id);
    assert.equal(eq.expr, undefined);
    assert.equal(eq.definedWhen, undefined);
  }
  for (const mutate of [
    p => p.model.constants = [{ id: "timeScale", unit: "s", value: 1 }],
    p => p.model.equations[1].expr = "0",
    p => p.model.equations[2].output = "damping",
    p => p.parameters[1].unit = "N/m",
    p => p.model.equations[3].unit = "ms",
  ]) {
    const copy = structuredClone(pid);
    mutate(copy);
    assert.throws(() => validateSpec(copy));
    assert.equal(checkSpecDimensions(copy).ok, false);
  }
  const bad = structuredClone(pid);
  bad.parameters[0].min = 0;
  assert.ok(checkSpecDimensions(bad).issues.some(i => i.code === "BOUNDARY_EVAL_ERROR"));
});

test("the exact guided recipe passes the displayed PID challenge", () => {
  const params = Object.fromEntries([...pid.learningLoop.manipulate.matchAll(/(Kp|Ki|Kd|target)\s*=\s*([\d.]+)\b/g)]
    .map(([, id, n]) => [id.toLowerCase(), Number(n)]));
  const result = evaluateSpecModel(pid, params);
  assert.equal(evaluateExpr(pid.steps[1].tryOut.expr, result), true);
  assert.match(answerFollowUp(pid, "What is Settling?", { session: { view: { params } } }).answer, /2\.06 s/);
});
