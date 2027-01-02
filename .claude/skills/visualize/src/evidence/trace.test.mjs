import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { normalizeStudioConfig } from "../contracts/studio.mjs";
import { researchReport } from "./research.mjs";
import { lessonLines, markChecked, traceReport } from "./trace.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = join(ROOT, "examples/specs/cache.spec.json");
const read = file => JSON.parse(readFileSync(file, "utf8"));
const due = patch => { const doc = read(CACHE); patch(doc); return traceReport(doc).due.map(l => l.id); };

test("a finished lesson has nothing due", () => {
  assert.deepEqual(due(() => {}), []);
});

test("changing a source reaches every line that rests on it, and no other", () => {
  const ids = due(d => { d.evidence.sources.find(s => s.id === "ostep").sha256 = "0".repeat(64); });
  assert.ok(ids.includes("step.4.narration") && ids.includes("engineer.step.4.narration"), "every reading depth is reached");
  assert.ok(ids.includes("guide"));
  assert.ok(!ids.includes("step.0.narration") && !ids.includes("answer.cells") && !ids.includes("number.memNs"));
  assert.ok(due(d => { d.evidence.sources.find(s => s.id === "memory").sha256 = "0".repeat(64); }).includes("number.memNs"));
});

test("changing a claim, a passage, a number or a formula makes its lines due", () => {
  const claim = (d, id) => d.claims.find(c => c.id === id);
  assert.ok(due(d => { claim(d, "lru").text += " Usually."; }).includes("step.3.narration"));
  assert.ok(due(d => { claim(d, "habit").passages.memory = "another passage"; }).includes("step.5.narration"));
  const number = due(d => { d.model.constants.find(c => c.id === "memNs").value = 100; });
  assert.ok(number.includes("step.0.narration") && number.includes("step.6.narration") && number.includes("answer.off"));
  assert.ok(!number.includes("step.3.narration"), "a line about something else stays checked");
  assert.ok(due(d => { d.model.equations.find(e => e.id === "avgNs").expr += " + 1"; }).includes("step.6.success"));
});

test("new wording is a reminder, and a new number in it stops the build", () => {
  const twelve = d => d.depths.find(x => x.id === "twelve").steps[1];
  const doc = read(CACHE);
  twelve(doc).narration += " Easy.";
  assert.deepEqual(traceReport(doc).due, []);
  assert.deepEqual(traceReport(doc).reworded.map(l => l.id), ["twelve.step.1.narration"]);
  const report = researchReport(doc);
  assert.equal(report.ready, true, report.problems.join(" "));
  assert.match(report.warnings.join(" "), /Reworded since it was last read.*twelve\.step\.1\.narration/);
  markChecked(doc, ["twelve.step.1.narration"]);
  assert.deepEqual(traceReport(doc).reworded, []);
  assert.deepEqual(due(d => { twelve(d).narration += " It takes 7 steps."; }), ["twelve.step.1.narration"]);
  assert.deepEqual(due(d => { d.evidence.coverage[1].narration = ["lru"]; }).filter(id => !id.endsWith("step.1.narration")), []);
});

test("a line nobody has read stops the build", () => {
  assert.deepEqual(due(d => { delete d.evidence.trace.checked["step.0.narration"]; }), ["step.0.narration"]);
});

test("a block that names no claims rests on all of them", () => {
  const doc = read(CACHE);
  delete doc.evidence.uses.about;
  assert.equal(lessonLines(doc).find(l => l.id === "about").claims.length, doc.claims.length);
});

test("only the named line is recorded", () => {
  const doc = read(CACHE);
  doc.evidence.sources.find(s => s.id === "ostep").sha256 = "0".repeat(64);
  const before = traceReport(doc).due.map(l => l.id);
  markChecked(doc, ["guide"]);
  assert.deepEqual(traceReport(doc).due.map(l => l.id), before.filter(id => id !== "guide"));
  assert.throws(() => markChecked(doc, ["step.99.narration"]), /no line step\.99/);
});

test("the build stops and names the lines", () => {
  const doc = read(CACHE);
  doc.evidence.sources[0].sha256 = "0".repeat(64);
  assert.match(researchReport(doc).problems.join(" "), /lines are due for a check against the evidence: step\.0/);
});

test("a Studio lesson is traced once its steps and model are known", () => {
  const doc = { version: 2, sources: [{ id: "book", sha256: "1".repeat(64) }], coverage: [{ title: ["a"], narration: ["a"] }],
    claims: [{ id: "a", kind: "sourced", text: "It falls.", basis: "Seen.", steps: [0], sources: ["book"], passages: { book: "the ball falls" }, checks: [{ field: "y", max: 1 }] }], cases: [] };
  const work = { steps: [{ title: "Drop", narration: "Let go and it falls." }], model: "const g = 9.81;" };
  assert.deepEqual(traceReport(doc, work).due.map(l => l.id), ["step.0.labels", "step.0.narration"]);
  markChecked(doc, ["step.0.labels", "step.0.narration"], work);
  assert.equal(traceReport(doc, work).due.length, 0);
  assert.equal(traceReport(doc, { ...work, model: "const g = 1.62;" }).due.length, 2);
});

// The build reads settings as the author typed them. --recheck reads them from the finished page.
test("the way an author writes the settings never leaves a line due for good", () => {
  const doc = { version: 2, sources: [], coverage: [{ title: ["a"], narration: ["a"], prompt: ["a"], success: ["a"] }], cases: [],
    claims: [{ id: "a", kind: "illustrative", text: "It falls.", basis: "Drawn so.", steps: [0] }] };
  const typed = {
    steps: [{ title: "Drop", narration: "Let go of 3 balls.", sim: { balls: 3 }, tryOut: { prompt: "Use 5.", successText: "Done.", check: s => s.balls >= 5 } }],
    variants: [{ defaults: { balls: 3 }, name: "few" }],
    controls: [{ step: 1, max: 9, min: 1, label: "Balls", id: "balls" }, { id: "size", values: [5, 1, 3] }, { id: "slow" }],
    telemetry: [{ format: s => String(s.balls), id: "balls" }],
  };
  const page = normalizeStudioConfig(typed), built = { page, steps: page.steps, model: "const g = 1;" };
  markChecked(doc, traceReport(doc, built).due.map(l => l.id), built);
  const report = traceReport(doc, { steps: typed.steps, page: typed, model: "const g = 1;" });
  assert.deepEqual([...report.due, ...report.reworded].map(l => l.id), []);
});

test("every line of every lesson here has been read, with no exceptions", () => {
  const dir = join(ROOT, "examples/specs");
  const unread = readdirSync(dir).filter(f => f.endsWith(".spec.json")).flatMap(f => {
    const doc = read(join(dir, f));
    if (!doc.evidence) { assert.ok(doc.selfContained, f + " cites nothing and has to say why"); return []; }
    const { due, reworded } = traceReport(doc);
    return [...due, ...reworded].map(l => f + " " + l.id);
  });
  assert.deepEqual(unread, []);
});

test("the command shows due lines and changes nothing else in the file", t => {
  const dir = mkdtempSync(join(tmpdir(), "viz-trace-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "black-hole.spec.json");
  const run = (...args) => execFileSync(process.execPath, [join(ROOT, "scripts/evidence-sources.mjs"), "--recheck", file, ...args], { encoding: "utf8", stdio: "pipe" });
  const doc = read(join(ROOT, "examples/specs/black-hole.spec.json"));
  delete doc.evidence.trace.checked["step.0.narration"];
  writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
  const before = readFileSync(file, "utf8");
  assert.match(run(), /step\.0\.narration \(new\)/);
  assert.equal(readFileSync(file, "utf8"), before, "looking records nothing");
  assert.match(run("--line", "step.0.narration"), /Recorded 1 checked line\. 0 still due/);
  const strip = text => text.replace(/"trace":\s*\{(?:[^{}]|\{[^{}]*\})*\},?/, "");
  assert.equal(strip(readFileSync(file, "utf8")), strip(before));
  assert.throws(() => run("--all"), /--line <id>/);
});
