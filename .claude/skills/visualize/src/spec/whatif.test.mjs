import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateSpecModel } from "./integrators.mjs";
import { validateSpec } from "./schema.mjs";
import { activeWhatIfs, formatReading, readChain } from "./whatif.mjs";

const load = () => JSON.parse(readFileSync(new URL("../../examples/specs/jet-engine.spec.json", import.meta.url), "utf8"));
const engine = { throttlePct: 85, bypassRatio: 8, inletBlockedPct: 0, turbineJamPct: 0, turboprop: 0, flightKmh: 500 };
const run = params => evaluateSpecModel(load(), { ...engine, ...params });

test("a blocked intake follows NASA's burner equation, worked out separately here", () => {
  for (const throttlePct of [20, 50, 85, 100]) for (let blocked = 0; blocked <= 60; blocked += 5) {
    const at = `${throttlePct}% throttle, ${blocked}% blocked`;
    const out = run({ throttlePct, inletBlockedPct: blocked });
    const air = 1 - blocked / 100, heat = 0.99 * 43e6 / 1148;
    const entry = 288.15 * (1 + (Math.max(6, Math.round(0.3 * throttlePct)) ** (0.4 / 1.4) - 1) / 0.87);
    const mix = 0.0245 * (0.4 + 0.006 * throttlePct) / air;
    // Tt4 / Tt3 = (1 + f nb Q / (cp Tt3)) / (1 + f)
    const gas = entry * (1 + mix * heat / entry) / (1 + mix);
    assert.ok(Math.abs(out.gasUncutK - gas) < 3, `${at}: ${out.gasUncutK} K, expected ${gas}`);
    // Burning the fuel that is left must not pass the limit.
    const cut = mix * out.fuelFlowPct / 100;
    assert.ok((entry + cut * heat) / (1 + cut) < 1709, at + " stays within the turbine limit");
    assert.ok(Math.abs(out.pushPct - 100 * Math.sqrt(air * out.fuelFlowPct / 100)) <= 0.5, at);
  }
  assert.equal(run({}).pushPct, 100);
});

test("a chain compares the same settings with and without the change", () => {
  const spec = load(), evaluate = params => evaluateSpecModel(spec, params);
  assert.deepEqual(activeWhatIfs(spec, engine), []);
  const read = params => readChain(spec, activeWhatIfs(spec, params)[0], params, evaluate);
  const links = read({ ...engine, inletBlockedPct: 30 });
  assert.deepEqual(links.map(l => [l.before, l.after]), [["100%", "70%"], ["22.3 g/kg", "31.9 g/kg"], ["1,589 K", "1,919 K"], ["100%", "80%"], ["100%", "75%"]]);
  const stopped = read({ ...engine, turbineJamPct: 100 });
  assert.deepEqual(stopped.map(l => l.after), ["0%", "0%", "0%", "0%"]);
  assert.equal(read({ ...engine, turbineJamPct: 50 }).at(-1).after, "25%");
  const mild = read({ ...engine, inletBlockedPct: 10 })[3];
  assert.equal(mild.changed, false);
  assert.match(mild.text, /stays within the limit/, "an unchanged link never claims a change");
});

test("a chain the model does not support cannot be built", () => {
  const refuse = (change, pattern) => { const spec = load(); change(spec.whatIfs[0], spec); assert.throws(() => validateSpec(spec), pattern); };
  refuse(w => w.chain.reverse(), /fuelFlowPct does not depend on pushPct/);
  refuse(w => { w.chain[1].observe = "fanShare"; }, /fanShare does not depend on intakeOpenPct/);
  refuse(w => { w.chain[2].moves = "down"; }, /gasUncutK moves the other way/);
  refuse(w => { delete w.chain[3].still; }, /fuelFlowPct stays the same here/);
  refuse(w => { w.set.inletBlockedPct = 10; delete w.variant; }, /fuelFlowPct does not change when the reader asks/);
  refuse(w => { w.set.inletBlockedPct = 20; }, /preset with the same settings/);
  refuse(w => { w.set = { inletBlockedPct: 0 }; }, /away from its default/);
  refuse(w => { w.chain[0].part = "wing"; }, /a part to show/);
  refuse(w => { w.callouts = [{ target: "wing", label: "Here" }]; }, /up to 2 callouts on existing parts/);
  refuse(w => { w.html = "<b>"; }, /Unknown what-if field/);
  refuse((w, spec) => { spec.requiredCapabilities = spec.requiredCapabilities.filter(c => c !== "what-ifs-v1"); }, /Require what-ifs-v1/);
});

test("a reading is cut to two digits on the page, and small numbers keep their size", () => {
  assert.deepEqual([2.0327941, 1.0000000000000002, 25.4, 0.125, 4.9995, 0.0004321, 12345.6].map(v => formatReading(v, "x")), ["2.03x", "1x", "25.4x", "0.125x", "5x", "0.00043x", "12,346x"]);
});
