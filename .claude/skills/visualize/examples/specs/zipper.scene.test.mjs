import { test } from "node:test";
import assert from "node:assert/strict";
import { REACH, EDGE, rowShape } from "./zipper.scene.mjs";

const slope = deg => Math.tan((deg * Math.PI) / 180);

test("behind the slider the heads overlap, and ahead of it they are clear of each other", () => {
  for (const deg of [10, 25, 35]) {
    const row = rowShape({ at: 0, slope: slope(deg) });
    assert.equal(row.offset(-1), 0);
    // Tips reach past the middle when closed. At the mouth they no longer do.
    assert.ok(REACH - EDGE > 0.1);
    assert.ok(row.offset(row.long) + EDGE - REACH > 0.05, `open at the mouth for ${deg} degrees`);
    for (let x = -1; x < 8; x += 0.1) assert.ok(row.offset(x + 0.1) >= row.offset(x) - 1e-9, "the rows never cross back");
  }
});

test("a gentler slope makes a longer slider, by the same rule as the model", () => {
  const steep = rowShape({ at: 0, slope: slope(28) }).long, gentle = rowShape({ at: 0, slope: slope(14) }).long;
  assert.ok(Math.abs(gentle / steep - slope(28) / slope(14)) < 1e-9);
});

test("a worn slider leaves the heads out of reach of each other", () => {
  const row = rowShape({ at: 0, slope: slope(25), slack: 0.42 });
  for (let x = -5; x < -1.6; x += 0.2) assert.ok(row.offset(x) + EDGE - REACH > 0, "the tips do not pass the middle");
});

test("the row is one unbroken line, with no step where the slider ends", () => {
  for (const deg of [12, 25, 35]) {
    const row = rowShape({ at: 0, slope: slope(deg) });
    for (let x = -1; x < 8; x += 0.005) {
      const rise = (row.offset(x + 0.005) - row.offset(x)) / 0.005;
      assert.ok(rise < slope(deg) + 0.01, `a jump of ${rise} at ${x} for ${deg} degrees`);
    }
  }
});
