import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateSpecModel } from "./integrators.mjs";
import { validateSpec } from "./schema.mjs";
import { atDepth, canTypeset, fillWords } from "./depth.mjs";
import { parseExpr } from "./expr.mjs";
import { readChain } from "./whatif.mjs";

const load = () => JSON.parse(readFileSync(new URL("../../examples/specs/jet-engine.spec.json", import.meta.url), "utf8"));
const engine = { throttlePct: 85, bypassRatio: 8, inletBlockedPct: 0, turbineJamPct: 0, turboprop: 0, flightKmh: 500 };

test("a depth changes words and nothing the model computes", () => {
  const spec = load();
  assert.equal(atDepth(spec, "curious"), spec);
  for (const id of ["twelve", "engineer"]) {
    const worded = atDepth(spec, id);
    for (const params of [engine, { ...engine, inletBlockedPct: 40 }, { ...engine, turboprop: 1, flightKmh: 850 }]) {
      assert.deepEqual(evaluateSpecModel(worded, params), evaluateSpecModel(spec, params), id);
    }
    assert.deepEqual(worded.steps.map(s => [s.callouts.map(c => c.target), s.sim, s.camera, s.tryOut?.expr]), spec.steps.map(s => [s.callouts.map(c => c.target), s.sim, s.camera, s.tryOut?.expr]));
    assert.deepEqual(worded.whatIfs.map(w => w.chain.map(l => [l.observe, l.part, l.moves])), spec.whatIfs.map(w => w.chain.map(l => [l.observe, l.part, l.moves])));
  }
  assert.deepEqual(spec, load(), "the lesson itself is untouched");
});

test("numbers in the words come from the model, and unfamiliar units become directions", () => {
  const spec = atDepth(load(), "twelve");
  const state = params => evaluateSpecModel(spec, { ...engine, ...params });
  assert.match(fillWords(spec, spec.steps[3].narration, state({})), /this much of the push now: 80%/);
  assert.match(fillWords(spec, spec.steps[3].narration, state({ bypassRatio: 1 })), /this much of the push now: 35%/);
  const chain = readChain(spec, spec.whatIfs[0], { ...engine, inletBlockedPct: 30 }, p => evaluateSpecModel(spec, p));
  assert.deepEqual(chain.map(l => l.after), ["70%", "goes up", "goes up", "80%", "75%"]);
});

test("a depth that states its own facts or breaks its promise is refused", () => {
  const refuse = (id, change, pattern) => { const spec = load(); change(spec.depths.find(d => d.id === id), spec); assert.throws(() => validateSpec(spec), pattern); };
  assert.doesNotThrow(() => validateSpec(load()));
  refuse("twelve", d => { d.steps[0].narration = "The engine makes 90% of its push here."; }, /does not say "90"/);
  refuse("twelve", d => { d.steps[0].narration = "It has eleven fans."; }, /does not say "eleven"/);
  refuse("twelve", d => { d.steps[1].title = "The turbines spin"; }, /a word this depth avoids/);
  refuse("twelve", d => { delete d.labels.bypassRatio; }, /a word this depth avoids/);
  refuse("twelve", d => { d.steps[0].narration = "A big fan at the front pulls air in and then sends some of it through and the rest of it around the middle."; }, /Keep sentences to 16 words/);
  refuse("twelve", d => { d.steps.pop(); }, /Word all 7 steps/);
  refuse("twelve", d => { d.answers.turboprop.rows[2].wins = "a"; }, /change words only/);
  refuse("twelve", d => { delete d.answers["restricted-air"]; }, /Word this answer/);
  refuse("twelve", d => { d.answers["stopped-turbine"].callouts.pop(); }, /Word each callout of this answer/);
  refuse("twelve", d => { d.units = ["%"]; }, /which this depth leaves out/);
  refuse("engineer", d => { d.steps[0].show = ["fuelFlowPct"]; }, /not an equation the page can typeset/);
  refuse("engineer", d => { delete d.symbols.bypassRatio; }, /Give bypassRatio a symbol/);
  refuse("engineer", d => { d.steps[2].narration = "Now {warpSpeed}."; }, /not a model value/);
  refuse("engineer", (d, spec) => { spec.requiredCapabilities = spec.requiredCapabilities.filter(c => c !== "depths-v1"); }, /depths-v1/);
  assert.equal(canTypeset(parseExpr("a > 1 ? 2 : 3")), false);
  assert.equal(canTypeset(parseExpr("cos(a) / (2 * sin(a))")), true);
});
