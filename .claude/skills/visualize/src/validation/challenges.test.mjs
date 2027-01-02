import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auditChallenges } from "./challenges.mjs";
import { compileSpecToStudio } from "../spec/compile.mjs";

const load = name => JSON.parse(readFileSync(new URL("../../examples/specs/" + name + ".spec.json", import.meta.url)));
for (const name of ["gear-pair", "queue-latency", "compound-growth", "orbital-escape"]) {
  test(name + " requires both a solution and a counterexample without evidence", () => {
    const spec = load(name);
    delete spec.evidence;
    for (const expr of ["1 > 0", "1 < 0"]) {
      spec.steps.at(-1).tryOut.expr = expr;
      assert.throws(() => compileSpecToStudio(spec, { strictVisual: true }), /challenge/i);
    }
  });
}

test("each challenge needs separate reachable witnesses on the slider grid", () => {
  const spec = load("queue-latency");
  spec.steps[0].tryOut = { expr: "arrival == 11" };
  spec.steps[0].sim = { arrival: 11 }; // not a stop on the 5-unit grid
  assert.throws(() => auditChallenges(spec), /step 1 has no passing/);
  spec.steps[0].tryOut.expr = "arrival == 15";
  auditChallenges(spec);
  spec.steps[1].tryOut.expr = "arrival >= 10";
  assert.throws(() => auditChallenges(spec), /step 2 has no failing/);
});

test("a rare solution on a large grid must be demonstrated", () => {
  const spec = load("compound-growth");
  spec.parameters[0].max = 1e12;
  spec.steps.at(-1).tryOut.expr = "principalUsd == 111111000";
  assert.throws(() => auditChallenges(spec), /sample/);
  spec.steps.at(-1).sim = { principalUsd: 111111000 };
  auditChallenges(spec);
});

test("rare solutions can use mixed corners or declared scenarios before sampling",()=>{
  const spec = load("orbital-escape");
  Object.assign(spec.parameters[0],{min:.01,max:20,step:.01});
  Object.assign(spec.parameters[1],{min:.21,max:5,step:.01});
  spec.steps.at(-1).tryOut.expr = "escapeKmS <= 0.5";
  auditChallenges(spec);
  spec.steps.at(-1).tryOut.expr = "massEarth == 3.75 && radiusEarth == 4.13";
  assert.throws(()=>auditChallenges(spec),/inconclusive/);
  spec.learningChecks={version:1,scenarios:[{params:{massEarth:3.75,radiusEarth:4.13}}]};
  auditChallenges(spec);
});
