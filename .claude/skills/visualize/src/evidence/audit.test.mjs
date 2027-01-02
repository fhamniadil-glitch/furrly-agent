// Ways a bad lesson once got through. Each of these passed every check before it was fixed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { compileSpecToStudio } from "../spec/compile.mjs";
import { auditSpecEvidence } from "../validation/spec-evidence.mjs";
import { classifySource } from "./credibility.mjs";
import { numberIssues, sourceLiterals } from "./numbers.mjs";
import { requireResearch, researchReport } from "./research.mjs";
import { markChecked, traceReport } from "./trace.mjs";

const ROOT = join(import.meta.dirname, "../..");
const scenePath = join(ROOT, "examples/specs/cache.scene.mjs");
const cache = patch => { const d = JSON.parse(readFileSync(join(ROOT, "examples/specs/cache.spec.json"), "utf8")); patch?.(d); return d; };
const due = patch => traceReport(cache(patch)).due.map(l => l.id);

test("no spelling of an address turns an encyclopedia into a textbook", () => {
  const claimed = { id: "ref", title: "A page", type: "textbook", publisher: "Community", why: "A reference manual written by many experts." };
  for (const url of ["https://en.wikipedia.org./wiki/X", "https://EN.Wikipedia.ORG../wiki/X", "https://web.archive.org/web/2026/https://en.wikipedia.org./wiki/X",
    "https://web.archive.org/web/2026/en.wikipedia.org/wiki/X", "https://example.org/?u=https%253A%252F%252Fen.wikipedia.org%252Fwiki", "https://en-wikipedia-org.translate.goog/wiki/X"]) {
    assert.equal(classifySource({ ...claimed, url }).status, "background", url);
  }
  assert.equal(classifySource({ ...claimed, url: "https://mirror.example.org/x", title: "CPU cache - Wikipedia" }).status, "background");
});

test("a number needs a credible source as much as a claim does", () => {
  assert.match(numberIssues(cache(d => { d.evidence.sources.find(s => s.id === "memory").url = "https://en.wikipedia.org/wiki/CPU_cache"; })).join(), /encyclopedia/);
});

test("a source may be there for a number alone", () => {
  const doc = JSON.parse(readFileSync(join(ROOT, "examples/specs/black-hole.spec.json"), "utf8"));
  assert.ok(!doc.claims.some(c => c.sources?.includes("earth-facts")) && doc.numbers.gravityKmS2.source === "earth-facts");
  assert.doesNotThrow(() => auditSpecEvidence(doc));
  delete doc.numbers.gravityKmS2;
  assert.throws(() => auditSpecEvidence(doc), /earth-facts is unused/);
});

test("a strict page needs its research, whoever asks for it", () => {
  const strict = patch => compileSpecToStudio(cache(patch), { strictVisual: true, scenePath });
  assert.throws(() => strict(d => { delete d.numbers.memNs; }), /nothing says where/);
  assert.throws(() => strict(d => { delete d.picture; }), /picture note/);
  assert.throws(() => strict(d => { delete d.evidence.trace; }), /due for a check/);
  assert.match(strict(), /data-spec-build="strict"/);
});

test("an invented quotation stops the build, even once its lines are recorded", () => {
  const doc = cache(d => { d.claims.find(c => c.id === "habit").passages.memory = "Every program always reuses memory immediately."; });
  markChecked(doc, traceReport(doc).due.map(l => l.id));
  assert.throws(() => requireResearch(doc), /memory.*saved text/);
  assert.match(researchReport(doc).warnings.join(" "), /memory.*saved text/, "a draft may be read before its sources are saved");
});

test("changed settings, labels and addresses make their lines due", () => {
  assert.ok(due(d => { d.steps[4].sim.items = 6; }).includes("step.4.narration"));
  assert.ok(due(d => { d.parameters[0].label = "NASA found 99999 slots"; }).includes("controls"));
  assert.ok(due(d => { d.evidence.sources.find(s => s.id === "memory").url = "https://www.nasa.gov/"; }).includes("step.0.narration"));
});

test("a line may not rest on nothing", () => {
  const uses = value => researchReport(cache(d => { d.evidence.uses["answer.cells"] = value; })).problems.join(" ");
  assert.match(uses([]), /answer\.cells.*claim/);
  assert.match(uses(["made-up"]), /made-up/);
});

test("no lesson may carry lines that nobody has read", () => {
  const doc = cache(d => { d.evidence.trace = { checked: {}, carried: d.evidence.trace.checked }; });
  assert.equal(researchReport(doc).ready, false);
});

test("a model file is parsed, not searched", () => {
  assert.deepEqual(sourceLiterals("const a = 0b100101, b = 0.000_001, c = -5, d = `Page 37 ${7 / 8}`, e = /99/g, f = 1.5e-3; a.toFixed(4)"), [37, 0.000001, -5, 7, 8, 0.0015]);
});

test("a number cannot be worked out from itself, or lose its sign", () => {
  const one = (value, origin) => numberIssues({ version: 2, sources: [{ id: "nasa", title: "A", url: "https://nasa.gov/x" }], numbers: { [value]: origin } }, { model: `const x = ${value};` }).join(" ");
  assert.match(one(37, { calculated: "37", why: "Measured in the field." }), /only repeats/);
  assert.equal(one(1000, { calculated: "1000", why: "Grams in a kilogram." }), "");
  assert.match(one(-40, { source: "nasa", passage: "It reached 40 degrees that day." }), /does not say so/);
  assert.equal(one(-40, { source: "nasa", passage: "It reached minus 40 degrees that day." }), "");
  assert.match(one(6371.0088, { calculated: "6371.0088 * 1000 / 1000", why: "The mean radius of the Earth." }), /only repeats/);
  assert.match(one(6371008.8, { calculated: "6371.0088 * 1000", why: "The mean radius of the Earth." }), /measured/);
});
