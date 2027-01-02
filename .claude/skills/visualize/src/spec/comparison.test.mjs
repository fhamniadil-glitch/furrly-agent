import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateSpecModel } from "./integrators.mjs";
import { validateSpec } from "./schema.mjs";
import { activeComparison, readComparison } from "./comparison.mjs";

const load = () => JSON.parse(readFileSync(new URL("../../examples/specs/jet-engine.spec.json", import.meta.url), "utf8"));
const engine = { throttlePct: 85, bypassRatio: 8, inletBlockedPct: 0, turbineJamPct: 0, turboprop: 1, flightKmh: 500 };

test("both engines follow NASA's momentum theory, worked out separately here", () => {
  for (let kmh = 200; kmh <= 900; kmh += 50) {
    const out = evaluateSpecModel(load(), { ...engine, flightKmh: kmh });
    for (const [side, metres] of [["fan", 1.3], ["prop", 3.9]]) {
      // Solve F = m (Ve - V0) with m = rho A (V0 + Ve) / 2 by bisection.
      const v0 = kmh / 3.6, flow = ve => 0.59 * Math.PI * metres ** 2 / 4 * (v0 + ve) / 2;
      let low = v0, high = v0 + 2000;
      for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (flow(mid) * (mid - v0) < 12000) low = mid; else high = mid; }
      const useful = 100 * 12000 * v0 / (flow(low) * (low ** 2 - v0 ** 2) / 2);
      assert.ok(Math.abs(out[side + "AirKgS"] - flow(low)) < 1, `${side} air at ${kmh}`);
      assert.ok(Math.abs(out[side + "GainKmh"] - 3.6 * (low - v0)) < 1, `${side} speed at ${kmh}`);
      assert.ok(Math.abs(out[side + "UsefulPct"] - useful) < 1, `${side} power at ${kmh}`);
    }
  }
});

test("the table stops claiming a win where the propeller loses it", () => {
  const spec = load(), at = flightKmh => {
    const params = { ...engine, flightKmh };
    return readComparison(spec, activeComparison(spec, params), params, p => evaluateSpecModel(spec, p));
  };
  assert.equal(activeComparison(spec, { ...engine, turboprop: 0 }), null);
  assert.deepEqual([at(500).rows[2].a, at(500).rows[2].b, at(500).rows[2].wins], ["77%", "96%", "b"]);
  assert.deepEqual([at(850).rows[2].a, at(850).rows[2].b, at(850).rows[2].wins], ["89%", "shock losses", null]);
  assert.match(at(500).verdict, /less power/);
  assert.match(at(850).verdict, /casing/);
  // The change comes at the flight speed NASA gives, slightly over Mach 0.6.
  assert.notEqual(at(650).verdict, at(700).verdict);
});

test("a comparison the model does not support is refused", () => {
  const refused = (change, words) => { const spec = load(); change(spec.comparisons[0], spec); assert.throws(() => validateSpec(spec), words); };
  assert.doesNotThrow(() => validateSpec(load()));
  refused(c => { c.rows[2].wins = "a"; }, /does not favour Turbofan/);
  refused(c => { c.rows[2].holds = "propTipPct < 500"; }, /always holds/);
  refused(c => { c.rows[0].b = "propGainKmh"; }, /same unit/);
  refused(c => { delete c.rows[3].none; }, /say why/);
  refused(c => { c.verdicts[0].when = "propTipPct < 5"; }, /No setting reaches/);
  refused(c => { c.set.turboprop = 0; }, /away from its default/);
  refused(c => { c.camera = "orbit"; }, /declared camera/);
  refused(c => { c.id = "restricted-air"; }, /unique id/);
  refused((c, spec) => { spec.requiredCapabilities = spec.requiredCapabilities.filter(x => x !== "comparisons-v1"); }, /comparisons-v1/);
});
