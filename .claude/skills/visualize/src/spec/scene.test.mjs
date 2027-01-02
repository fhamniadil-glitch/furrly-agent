import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { simulateEngine, VARIANTS } from "../../examples/turbofan/model.mjs";
import { evaluateVisualQuality } from "../validation/visual-quality.mjs";
import { compileSpecToStudio } from "./compile.mjs";
import { evaluateSpecModel } from "./integrators.mjs";
import { assessVisualFeasibility } from "./planning.mjs";
import { adaptScene } from "./scene.mjs";
import { validateSpec } from "./schema.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const scenePath = join(ROOT, "examples/specs/jet-engine.scene.mjs");
const load = () => JSON.parse(readFileSync(join(ROOT, "examples/specs/jet-engine.spec.json"), "utf8"));
const reason = change => { const spec = load(); change(spec); return assessVisualFeasibility(spec).reason; };

test("the jet engine spec matches the original engine model at every slider position", () => {
  const spec = load();
  for (let throttlePct = 20; throttlePct <= 100; throttlePct++) for (let bypassRatio = 1; bypassRatio <= 10; bypassRatio++) {
    const actual = evaluateSpecModel(spec, { throttlePct, bypassRatio, inletBlockedPct: 0, turbineJamPct: 0, turboprop: 0, flightKmh: 500 });
    const expected = simulateEngine(VARIANTS.airliner, throttlePct, bypassRatio);
    for (const { id, readout } of spec.model.equations) {
      if (!Object.hasOwn(expected, id)) continue; // Added by the blocked intake what-if.
      const at = `${id} at ${throttlePct}%, ${bypassRatio}:1`;
      // Values that only drive the animation may round a half the other way.
      if (readout === false) assert.ok(Math.abs(actual[id] - expected[id]) < 0.0101, at);
      else assert.equal(actual[id], expected[id], at);
    }
  }
});

test("a custom scene passes strict checks, builds the same bytes and asks for a review", () => {
  const spec = validateSpec(load());
  const quality = evaluateVisualQuality(spec);
  assert.deepEqual(quality.blockers, []);
  assert.ok(quality.advisories.some(a => a.code === "CUSTOM_SCENE"));
  const html = compileSpecToStudio(spec, { strictVisual: true, scenePath });
  assert.equal(html, compileSpecToStudio(spec, { strictVisual: true, scenePath }));
  assert.match(html, /"sceneSha256":"[a-f0-9]{64}"/);
  assert.ok(!html.includes(ROOT), "no local path in the page");
  assert.doesNotMatch(html, /"label":"Burner glow","formatSrc"/);
});

test("the spec cannot supply or smuggle in scene code", t => {
  assert.throws(() => compileSpecToStudio(load()), /Supply its scene module/);
  const gear = JSON.parse(readFileSync(join(ROOT, "examples/specs/gear-pair.spec.json"), "utf8"));
  assert.throws(() => compileSpecToStudio(gear, { scenePath }), /Only a spec with visual.view "scene"/);
  assert.match(reason(s => { s.visual.scene.path = "./evil.mjs"; }), /cameras and the model values/);
  const dir = mkdtempSync(join(tmpdir(), "scene-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bad = join(dir, "bad.mjs");
  writeFileSync(bad, `import { installModel } from ${JSON.stringify(join(ROOT, "src/spec/model.mjs"))}; installModel({}); export const mount = () => {};`);
  assert.throws(() => compileSpecToStudio(load(), { scenePath: bad }), /may import src\/studio\/engine-a.ts only/);
});

test("steps can only use declared cameras, parts and model values", () => {
  assert.match(reason(s => { s.steps[0].camera = { preset: "moon" }; }), /declared camera/);
  assert.match(reason(s => { s.steps[4].reveal = ["compressor", "ghost"]; }), /existing parts/);
  assert.match(reason(s => { s.steps[4].reveal = ["compressor"]; }), /which it hides in step 5/);
  assert.match(reason(s => { s.visual.scene.reads.push("horsepower"); }), /unknown model value, horsepower/);
  assert.match(reason(s => { s.visual.experiment.observe = "squeezeFactor"; }), /the scene reads/);
  assert.match(reason(s => { s.model.equations.find(e => e.id === "burnerGlow").expr = "bypassRatio > 3"; }), /finite value for burnerGlow|probe failed/);
  assert.match(reason(s => { s.requiredCapabilities = ["visual-plan-v1"]; }), /custom-scene-v1/);
  assert.equal(assessVisualFeasibility({ ...load(), mechanism: undefined }).status, "legacy");
});

test("the page stops when the scene and spec disagree", () => {
  const spec = load();
  const scene = (over = {}) => ({
    getRegisteredIds: () => spec.entities.map(e => e.id), getCameraPresets: () => ["iso", ...spec.visual.scene.cameras],
    update(dt, sim, params) { this.seen = [sim.fanSpeed, params.fanSpeed]; }, resize() { return this === undefined; }, ...over,
  });
  const run = over => adaptScene(() => scene(over), spec).mount({ dataset: {} }, {});
  const page = run();
  page.update(0.1, { fanSpeed: 0.9, secret: 1 }, { bypassRatio: 8 });
  assert.deepEqual(page.seen, [0.9, undefined]);
  assert.throws(() => run({ getRegisteredIds: () => ["fan", "wing"] }), /Missing: nacelle.*Undeclared: wing/);
  assert.throws(() => run({ getCameraPresets: () => ["hero"] }), /cameras differ/);
  assert.throws(() => run({ update: (dt, sim) => sim.secret }).update(0, {}, {}), /read sim\.secret/);
  assert.throws(() => run({ update: (dt, sim, params) => params.secret }).update(0, {}, {}), /read params\.secret/);
});
