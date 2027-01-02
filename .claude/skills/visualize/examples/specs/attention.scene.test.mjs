import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateSpecModel } from "../../src/spec/integrators.mjs";
import { evaluateExpr } from "../../src/spec/expr.mjs";
import { arcWidth, layout, numbersOf } from "./attention.scene.mjs";

const spec = JSON.parse(readFileSync(new URL("./attention.spec.json", import.meta.url)));
const at = set => evaluateSpecModel(spec, { ...Object.fromEntries(spec.parameters.map(p => [p.id, p.default])), ...set });

test("an arc's area grows exactly with its share", () => {
  for (const pct of [0.6, 4.5, 37.4, 91.2]) assert.ok(Math.abs((arcWidth(2 * pct) / arcWidth(pct)) ** 2 - 2) < 1e-9);
  assert.equal(arcWidth(0), 0);
});

test("the numbers under the words add up to all of it, “it” included", () => {
  const words = layout().length;
  for (const set of [{}, { sharp: 0 }, { sharp: 1 }, { sharp: 6 }, { deep: 1 }, { mask: 1 }]) {
    const { dogPct, pondPct, otherPct } = at(set), seen = set.mask ? 7 : words;
    assert.ok(Math.abs(dogPct + pondPct + (seen - 2) * otherPct - 100) < 0.5, JSON.stringify(set));
    assert.ok(otherPct > 0, "a softmax never gives exactly nothing");
  }
});

test("shares are shown only from the look that they describe", () => {
  assert.equal(at({ view: 0 }).dogNow, null);
  assert.equal(at({ view: 2 }).dogNow, null);
  assert.equal(at({ view: 3 }).dogNow, 91.2);
  assert.equal(at({ view: 0, deep: 1 }).dogNow, 4.5, "a change always shows its result");
});

test("“it” starts with no sign of a living thing or a place", () => {
  const [living, place] = numbersOf(6);
  assert.ok(living < 0.01 && place < 0.01);
});

test("a share that only rounds up to 95% does not meet the challenge", () => {
  const { expr } = spec.steps.find(s => s.tryOut).tryOut, solved = set => Boolean(evaluateExpr(expr, at(set)));
  assert.equal(solved({ more: 1, sharp: 5.5 }), false);
  assert.equal(solved({ sharp: 4 }), true);
  assert.equal(solved({ sharp: 4, relay: 1 }), false);
});
