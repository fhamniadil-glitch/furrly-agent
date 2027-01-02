import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { sweep } from "./curve.mjs";
import { paths } from "./orbit.mjs";
import { assertVisualState } from "../planning.mjs";

test("equal-time launches have a common origin, constant circular radius and a parabolic escape path", () => {
  const start = paths(0);
  assert.deepEqual(start.circular, [0,-1]);
  assert.deepEqual(start.circular, start.escape);
  const dt = 0.00001;
  assert.ok(Math.abs(paths(dt).escape[0] / paths(dt).circular[0] - Math.SQRT2) < 1e-8);
  for (const angle of [0.2, 1, Math.PI, 2*Math.PI]) {
    const { circular, escape: [x,y] } = paths(angle);
    assert.ok(Math.abs(Math.hypot(...circular) - 1) < 1e-10);
    assert.ok(Math.abs(Math.hypot(x,y) - (y+2)) < 1e-10);
    assert.ok(Math.abs((x+x**3/12) / Math.SQRT2 - angle) < 1e-10);
  }
});

test("a sweep preserves purchasing power when inflation equals nominal return, including interior years", () => {
  const spec = JSON.parse(readFileSync(new URL("../../../examples/specs/compound-growth.spec.json", import.meta.url)));
  const flat = sweep(spec, { principalUsd: 10000, returnPct: 7, inflationPct: 7 });
  assert.deepEqual(flat.map(p => p.x), [5,10,15,20,25,30,35,40]);
  assert.ok(flat.every(p => p.z === 10000));
  assert.equal(flat[3].y, 38697);
  const falling = sweep(spec, { principalUsd: 10000, returnPct: 3, inflationPct: 7 });
  assert.ok(falling.at(-1).z < falling[0].z);
});

test("the live guard also rejects a wrong reading on a joint input change", () => {
  const spec = JSON.parse(readFileSync(new URL("../../../examples/specs/queue-latency.spec.json", import.meta.url)));
  const state = { arrival: 80, capacity: 40, rho: 2, waitMs: null };
  assert.doesNotThrow(() => assertVisualState(spec.visual, state));
  for (const waitMs of [9999, 0, NaN, undefined]) {
    assert.throws(() => assertVisualState(spec.visual, { ...state, waitMs }), /saturation/);
  }
});
