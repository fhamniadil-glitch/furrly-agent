import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHeart, heartMoves, LEFT_WALL, RIGHT_WALL, signalLegs } from "./heartbeat.scene.mjs";
import { evaluateExpr } from "../../src/spec/expr.mjs";
import { evaluateSpecModel } from "../../src/spec/integrators.mjs";

const spec = JSON.parse(readFileSync(new URL("./heartbeat.spec.json", import.meta.url), "utf8"));
const base = Object.fromEntries(spec.parameters.map(p => [p.id, p.default]));

test("the challenge is met only by a heart that really moves more than 15 litres", () => {
  const { expr } = spec.steps.find(s => s.tryOut).tryOut;
  for (let heartRate = 60; heartRate <= 100; heartRate += 5) for (let effortPct = 0; effortPct <= 100; effortPct += 5) for (const leakPct of [0, 10]) {
    const said = evaluateSpecModel(spec, { ...base, heartRate, effortPct, leakPct });
    if (evaluateExpr(expr, said)) assert.ok(said.beatMl * said.beatsPerMin / 1000 > 15, JSON.stringify({ heartRate, effortPct, leakPct }));
  }
});

test("the signal always waits between the two halves of the heart", () => {
  // The start of the squeeze, from the fastest heart to a resting one.
  for (const start of [0.045, 0.065, 0.1, 0.18]) {
    const [atria, middle, sides] = signalLegs(start);
    assert.ok(atria[1] < middle[0] && middle[0] < sides[0] && middle[1] < start, `start ${start}`);
    assert.ok(middle[0] - atria[1] > 0.35 * start, "the pause can be seen");
  }
});

// The heart without its walls. The squeezes stay at zero, so points keep their places.
const heart = () => createHeart(heartMoves(), {}, [0, 0, 0, 0].map(() => () => 0));
const resting = { rate: 75, squeeze: 0.27, full: 130, kept: 60, leak: 0 };
const MS = 0.001;

test("the spark reaches both atria, then waits 100 ms at the node before it goes down", () => {
  const { parts, update } = heart(), seen = [];
  const sparks = parts.pacemaker.children.filter(m => m.material.type === "MeshBasicMaterial");
  for (let ms = 1; ms < 320; ms++) { update(MS, resting); seen.push(sparks.filter(s => s.visible).map(s => s.position.toArray())); }
  const inside = (p, [x, y], r) => Math.hypot(p[0] - x, p[1] - y) < r;
  const first = (at, r) => seen.findIndex(points => points.some(p => inside(p, at, r)));
  const node = [-0.42, 0.42], waiting = seen.filter(points => points.some(p => inside(p, node, 0.02))).length;
  const [leftAtrium, down, leftVentricle] = [first([1.58, 1.42], 0.5), first([-0.26, -0.6], 0.3), first([2.1, -1.8], 0.4)];
  assert.ok(leftAtrium > 0, "the spark reaches the left atrium");
  assert.ok(waiting >= 95 && waiting <= 108, `waits ${waiting} ms`);
  assert.ok(leftAtrium < down && down < leftVentricle, "atria, middle, ventricles");
  assert.ok(seen.slice(0, leftVentricle).every(points => points.length), "the spark never goes missing on the way");
});

test("no cell stays yellow once the leak has gone", () => {
  const { parts, update } = heart(), cells = parts.red_blood.children[0];
  const yellow = () => { let n = 0; for (let i = 0; i < cells.count; i++) if (cells.instanceColor.getY(i) > 1.5) n++; return n; };
  for (let i = 0; i < 160; i++) update(0.005, { ...resting, leak: 0.4 });
  assert.ok(yellow() > 5, "a leak marks the cells that went back");
  update(0.005, resting);
  assert.equal(yellow(), 0);
});

test("the left wall is drawn about three times as thick as the right", () => {
  assert.ok(Math.abs(LEFT_WALL / RIGHT_WALL - 3) < 0.1, `${LEFT_WALL / RIGHT_WALL}`);
});
