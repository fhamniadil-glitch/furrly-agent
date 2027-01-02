import assert from "node:assert/strict";
import { test } from "node:test";
import { pidPlantBenchmarks } from "./cases.mjs";
import { referencePid } from "./reference.mjs";

test("Taylor solution reproduces the tabulated PID observations", () => {
  for (const { params: { kp, ki, kd, target }, expected } of pidPlantBenchmarks()) {
    const actual = referencePid(kp, ki, kd, target);
    for (const [field, value] of Object.entries(expected)) {
      assert.equal(actual[field], value, [kp, ki, kd, target, field].join(" "));
    }
  }
});

test("a triple pole at -1 agrees with the closed-form tracking error", () => {
  // e''' + 3e'' + 3e' + e = 0 with e(0)=1, e'(0)=0, e''(0)=-2.85.
  const errors = Array.from({ length: 601 }, (_, i) => {
    const t = i / 100;
    return (1 + t - 0.925 * t ** 2) * Math.exp(-t);
  });
  assert.deepEqual(referencePid(3, 1, 2.6, 1), {
    overshootPct: Number((-100 * Math.min(...errors)).toFixed(1)),
    steadyError: Number(Math.abs(errors.at(-1)).toFixed(3)),
    settlingS: null,
    stable: true,
  });
});

test("the Routh boundary is excluded", () => {
  assert.equal(referencePid(2, 4, 1.6, 1).stable, false);
  assert.equal(referencePid(2, 3.99, 1.6, 1).stable, true);
});
