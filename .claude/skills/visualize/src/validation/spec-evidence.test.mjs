import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileSpecToStudio } from "../spec/compile.mjs";
import { evaluateSpecModel } from "../spec/integrators.mjs";
import { evaluateExpr } from "../spec/expr.mjs";

const pilot = (name) =>
  JSON.parse(
    readFileSync(
      new URL("../../examples/specs/" + name + ".spec.json", import.meta.url),
    ),
  );

for (const [name, change] of [
  ["wrong reference value", (s) => (s.evidence.cases[0].checks[0].eq = 0)],
  ["always true", (s) => (s.steps[1].tryOut.expr = "kp > 0")],
  [
    "weak challenge",
    (s) =>
      (s.steps[1].tryOut.expr = "overshootPct <= 5 && steadyError <= 0.02"),
  ],
]) {
  test("strict build rejects " + name, () => {
    const spec = pilot("pid-control");
    change(spec);
    assert.throws(
      () => compileSpecToStudio(spec, { strictVisual: true }),
      /SPEC_EVIDENCE_MISMATCH/,
    );
  });
}

test("attention challenge agrees with full-precision probabilities across the entire control grid", () => {
  const spec = pilot("transformer-attention");
  let count = 0,
    mismatches = 0,
    entropyFlips = 0;
  for (let queryFocus = 0; queryFocus <= 3; queryFocus += 0.5)
    for (let temperature = 0.25; temperature <= 3; temperature += 0.25)
      for (let affinity = 0.5; affinity <= 4; affinity += 0.5) {
        const scores = [0, 1, 2, 3].map((i) =>
          Math.exp(
            (affinity * Math.exp(-((i - queryFocus) ** 2) / 1.15)) /
              temperature,
          ),
        );
        const sum = scores.reduce((a, b) => a + b);
        const p = scores.map((x) => x / sum);
        const entropy = -p.reduce((acc, x) => acc + x * Math.log2(x), 0);
        const sim = evaluateSpecModel(spec, {
          queryFocus,
          temperature,
          affinity,
        });
        if (entropy < 0.9 !== sim.entropy < 0.9) entropyFlips++;
        if (
          (Math.max(...p) >= 0.85 && entropy < 0.9) !==
          Boolean(evaluateExpr(spec.steps[1].tryOut.expr, sim))
        )
          mismatches++;
        count++;
      }
  assert.deepEqual(
    { count, mismatches, entropyFlips },
    { count: 672, mismatches: 0, entropyFlips: 0 },
  );
});

test("strict builds reject stale observations and answer keys", () => {
  for (const name of ["pid-control", "transformer-attention"]) {
    const s = pilot(name);
    s.learningLoop.observe = "The response is 40% with zero error.";
    assert.throws(
      () => compileSpecToStudio(s, { strictVisual: true }),
      /observation/i,
    );
    const wrong = pilot(name);
    wrong.learningLoop.predictChoice.correctIndex = 0;
    assert.throws(
      () => compileSpecToStudio(wrong, { strictVisual: true }),
      /prediction/i,
    );
  }
});

test("every guided stage and both answer keys are bound to external replay references", () => {
  const changes = [
    (s) => (s.learningLoop.transferChoice.correctIndex = 1),
    (s) => (s.learningLoop.transferChoice.explanation = "1.4 > 4, stable."),
    (s) => (s.learningLoop.discover = "Kp=1, Ki=4, Kd=1 settles in 2 seconds."),
    (s) => (s.learningLoop.explain = "40% overshoot and zero final error"),
    (s) =>
      (s.learningLoop.manipulate = s.learningLoop.manipulate.replace(
        "4.5",
        "4",
      )),
    (s) => (s.learningChecks.prediction.caseId = "tracking-pass"),
    (s) => {
      s.learningLoop.predictChoice.correctIndex = 0;
      s.learningChecks.prediction.answer =
        s.learningLoop.predictChoice.options[0];
    },
  ];
  for (const change of changes) {
    const s = pilot("pid-control");
    change(s);
    assert.throws(
      () => compileSpecToStudio(s, { strictVisual: true }),
      /SPEC_EVIDENCE_MISMATCH/,
    );
  }
});

test("guide references reject changed stage text and altered replay scenarios", () => {
  for (const id of ["pid-control", "transformer-attention"]) {
    for (const key of Object.keys(pilot(id).learningLoop)) {
      const spec = pilot(id);
      if (typeof spec.learningLoop[key] === "string")
        spec.learningLoop[key] += " Incorrect.";
      else spec.learningLoop[key].options[0] += " Incorrect.";
      assert.throws(
        () => compileSpecToStudio(spec, { strictVisual: true }),
        /Guided replay failed/,
      );
    }
    const spec = pilot(id);
    const prediction = spec.evidence.cases.find(
      (c) => c.id === spec.learningChecks.prediction.caseId,
    );
    Object.assign(prediction.params, spec.variants[0].defaults);
    assert.throws(
      () => compileSpecToStudio(spec, { strictVisual: true }),
      /Guided replay failed/,
    );
  }
});
