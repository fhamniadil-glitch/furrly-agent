import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { blackHole, CATCH, lightBeam, lightPath, traceLight } from "./lensing.ts";
// @ts-expect-error The spec runtime is plain JavaScript.
import { evaluateSpecModel } from "../../spec/integrators.mjs";

const degrees = (aim: number): number => (traceLight(aim, () => {}).turned * 180) / Math.PI;

test("light turns by the amount general relativity gives", () => {
  // Far away the turn is 2/b, plus the known next term 15π/16 / b², in horizon radii.
  for (const aim of [60, 200]) {
    const series = 2 / aim + (15 * Math.PI) / 16 / aim ** 2;
    assert.ok(Math.abs((degrees(aim) * Math.PI) / 180 / series - 1) < 0.004, `aim ${aim}`);
  }
  // Exactly half the square root of 27 separates rays that fall in from rays that escape.
  assert.equal(traceLight(CATCH - 0.002, () => {}).caught, true);
  assert.equal(traceLight(CATCH + 0.002, () => {}).caught, false);
});

test("the lesson's formula stays within half a degree of the traced path", () => {
  const spec = JSON.parse(readFileSync(new URL("../../../examples/specs/black-hole.spec.json", import.meta.url), "utf8"));
  const settings = Object.fromEntries(spec.parameters.map((p: { id: string; default: number }) => [p.id, p.default]));
  for (let aim = 2.7; aim <= 6; aim += 0.1) {
    const { turnRad } = evaluateSpecModel(spec, { ...settings, aimX: Number(aim.toFixed(1)) }) as { turnRad: number };
    assert.ok(Math.abs((turnRad * 180) / Math.PI - degrees(Number(aim.toFixed(1)))) < 0.5, `aim ${aim.toFixed(1)}`);
  }
});

test("a drawn beam follows the ray, and ends at the edge when it is caught", () => {
  const past = lightPath(5, 8), into = lightPath(-2, 8);
  assert.equal(past.caught, false);
  assert.ok(past.points.every(([x, y]) => Math.hypot(x, y) > 1 && Math.hypot(x, y) < 8.05));
  assert.ok(past.points[0]![0] < 0 && past.points.at(-1)![0] > 0 && past.points.at(-1)![1] < 5, "it bends towards the hole");
  assert.equal(into.caught, true);
  assert.ok(Math.abs(Math.hypot(...into.points.at(-1)!) - 1) < 0.03);
  assert.ok(into.points[0]![1] < 0, "a beam aimed below stays below");
  const beam = lightBeam({ color: 0xffffff, width: 0.05, points: 40, pulses: 2 });
  beam.draw(past.points, 0.1);
  const p = (beam.mesh.children[0] as THREE.Mesh).geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) assert.ok(Number.isFinite(p.getX(i)) && Number.isFinite(p.getY(i)));
});

test("the page can tell how big the hole is, even on a frame that is not drawn", () => {
  const hole = blackHole({ outer: 7.5 }), part = new THREE.Group(), camera = new THREE.OrthographicCamera(-5, 5, 3, -3);
  camera.position.set(0, 0, 10); camera.updateMatrixWorld(true);
  part.position.set(1, 2, 0); part.add(hole.extent); part.updateMatrixWorld(true);
  hole.update(0, { size: 0.5, gas: 0.8, camera });
  const wide = hole.extent.scale.x;
  assert.ok(wide > 7.4 && wide < 8, "dimmed gas is as wide as bright gas");
  assert.ok(Math.abs(hole.extent.position.x + 1) < 1e-9, "it stays on the hole when its part moves");
  hole.update(10, { gas: 0, camera });
  assert.ok(hole.extent.scale.x < 2.7, "with no gas only the dark patch is left");
});
