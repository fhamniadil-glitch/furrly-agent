import { test } from "node:test";
import assert from "node:assert/strict";
import { adjustPose, diagramPose } from "./navigation.ts";
import { viewportToLogical } from "./motion.ts";

const logical = { width: 1120, height: 640 };
const view = { width: 1280, height: 720 };
const unit = 720 / 640;
const zero = { x: 0, y: 0 };
const pose = { x: 443, y: 220, zoom: 1.25 };

test("keyboard navigation picks up a manually moved camera", () => {
  const scale = unit * pose.zoom;
  const matrix = { a: scale, e: view.width / 2 - pose.x * scale, f: view.height / 2 - pose.y * scale };
  assert.deepEqual(diagramPose(view, logical, matrix), pose);
  assert.equal(diagramPose(view, logical, { ...matrix, a: 0 }), null);
  assert.equal(diagramPose({ ...view, width: 0 }, logical, matrix), null);
  const moved = adjustPose(pose, unit, { x: 48, y: -24 }, 1, zero);
  assert.ok(Math.abs((moved.x - pose.x) * scale - 48) < 1e-8);
  assert.ok(Math.abs((moved.y - pose.y) * scale + 24) < 1e-8);
});

test("cursor zoom is reversible inside its limits and never moves the anchor at a limit", () => {
  const cursor = { x: -287, y: 49 };
  const pixel = { x: cursor.x + view.width / 2, y: cursor.y + view.height / 2 };
  const initial = viewportToLogical(pixel, pose, view, logical);
  let next = pose;
  for (const factor of [1.12, 1 / 1.12, 0.001, 0.1, 1000, 1.5]) {
    next = adjustPose(next, unit, zero, factor, cursor);
    const end = viewportToLogical(pixel, next, view, logical);
    assert.ok(Math.abs(end.x - initial.x) < 1e-8 && Math.abs(end.y - initial.y) < 1e-8);
    if (factor === 1 / 1.12) assert.deepEqual(next, pose);
    if (factor < 0.5) assert.equal(next.zoom, 0.55);
    if (factor > 1.2) assert.equal(next.zoom, 2.4);
  }
});
