// Ways past the gate that a skeptical reviewer found, and honest work it used to refuse.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { classifySource } from "./credibility.mjs";
import { statedNumbers } from "./figures.mjs";
import { numberIssues } from "./numbers.mjs";
import { sourceHash, verifySources } from "./source-proof.mjs";
import { markChecked, traceReport } from "./trace.mjs";
import { validateEvidence } from "./validate.mjs";

const read = name => JSON.parse(readFileSync(resolve(import.meta.dirname, "../../examples/specs", name + ".spec.json"), "utf8"));
const kind = s => classifySource({ id: "s", title: "T", location: "whole", ...s }).status;
const declared = { type: "textbook", publisher: "MIT Press", why: "The standard textbook on this subject, third edition." };

test("a saved file has to say what it is, who published it and why it can be trusted", () => {
  assert.equal(kind({ title: "Introduction to Algorithms", revision: "3rd ed." }), "undeclared");
  assert.equal(kind({ title: "Introduction to Algorithms", revision: "3rd ed.", type: "textbook" }), "undeclared");
  assert.equal(kind({ title: "Introduction to Algorithms", revision: "3rd ed.", ...declared }), "credible");
});

test("a saved AI answer, encyclopedia or forum page is background, even when it is declared as something else", () => {
  for (const s of [{ title: "Claude answer about CPU caches" }, { title: "Gemini Deep Research report" }, { title: "ChatGPT export" }, { title: "Caches", publisher: "Perplexity AI answer" },
    { title: "Encyclopaedia Britannica, Cache memory" }, { title: "r/hardware thread", publisher: "Reddit" }, { title: "Caches", publisher: "Stack Overflow" },
    { title: "CPU cache", location: "https://en.wikipedia.org/wiki/CPU_cache" }, { title: "CPU cache", revision: "en.wikipedia.org/wiki/CPU_cache, 2026" }]) {
    assert.equal(kind({ ...declared, ...s }), "background", JSON.stringify(s));
  }
  for (const title of ["Claude E. Shannon, A Mathematical Theory of Communication", "GPT-4 Technical Report", "Project Gemini summary, NASA", "Perplexity as a measure of language models"]) {
    assert.equal(kind({ title, ...declared }), "credible", title);
  }
});

test("a library's copy of a page is judged as the page it copies", () => {
  assert.equal(kind({ url: "https://en-wikipedia-org.ezproxy.mit.edu/wiki/CPU_cache" }), "background");
  assert.equal(kind({ url: "https://en.wikipedia.org.libproxy.berkeley.edu/wiki/CPU_cache" }), "background");
  assert.equal(kind({ url: "https://www-somebody-com.ezproxy.mit.edu/page" }), "undeclared");
  assert.equal(kind({ url: "https://dl-acm-org.ezproxy.mit.edu/doi/10.1145/x" }), "credible");
});

test("where a link was copied from does not matter", () => {
  for (const url of ["https://arxiv.org/abs/1706.03762?utm_source=chatgpt.com", "https://www.nist.gov/x?ref=en.wikipedia.org", "https://www.nist.gov/x?utm_source=x.com&utm_medium=social"]) assert.equal(kind({ url }), "credible", url);
  assert.equal(kind({ url: "https://proxy.example.edu/login?url=https://en.wikipedia.org/wiki/X" }), "background");
});

test("numbers are read the way books and pages write them", () => {
  for (const [text, value] of [["a speed of 1\u202f500 m", 1500], ["1\u00a0500 metres", 1500], ["½ of the mass", 0.5], ["about 2½ times", 2.5], ["a million people", 1e6], ["three trillion cells", 3e12],
    ["6.02×10²³ per mole", 6.02e23], ["1.6 × 10⁻¹⁹ C", 1.6e-19], ["twenty-five beats", 25], ["thirty seconds", 30], ["two hundred thousand", 2e5], ["a hundred cycles", 100], ["fifteen litres", 15]]) {
    assert.ok(statedNumbers(text).some(v => Math.abs(v - value) <= 1e-9 * value), text + " gives " + statedNumbers(text));
  }
  assert.deepEqual(statedNumbers("an area of 5 m² each"), [5]);
});

const issue = (value, origin) => numberIssues({ version: 2, sources: [{ id: "nasa", title: "A", url: "https://nasa.gov/x" }], numbers: { [String(value)]: origin } }, { model: `const x = ${value};` }).join(" ");
const why = "Turns one unit into another.";

test("ordinary unit changes and negative readings are not refused", () => {
  for (const [value, calculated] of [[3e9, "3 * 1e9"], [80e-9, "80 * 1e-9"], [1609.344, "5280 * 0.3048"], [31557600, "365.25 * 24 * 60 * 60"]]) assert.equal(issue(value, { calculated, why }), "", calculated);
  assert.equal(issue(183.95, { source: "nasa", passage: "The low was −89.2 °C at Vostok", calculated: "273.15 - 89.2", why }), "");
});

test("a calculation that only dresses up the number is refused", () => {
  for (const calculated of ["6371", "(6371)", "6371 * 1", "6371 + 0", "1 * 6371 / 1"]) assert.match(issue(6371, { calculated, why }), /only repeats/, calculated);
});

test("a claim may write a figure differently from its passage", () => {
  const says = (text, passage) => {
    const e = { version: 2, limits: ["Toy."], cases: [], sources: [{ id: "s", title: "T", location: "p", url: "https://nist.gov/x", accessed: "2026-01-02", recheckBy: "2099-01-01", sha256: "a".repeat(64) }],
      claims: [{ id: "c", kind: "sourced", text, basis: "Read there.", steps: [0], sources: ["s"], passages: { s: passage } }], coverage: [{ title: ["c"], narration: ["c"] }] };
    try { validateEvidence({ evidence: e, steps: [{ title: "One", narration: "It does." }] }); return "ok"; } catch (err) { return err.message; }
  };
  for (const [a, b] of [["Water boils at 100 degrees Celsius.", "it boils at 100 °C at sea level"], ["It takes 10 milliseconds.", "a delay of 10 ms was seen"], ["It has 6 switches.", "each cell has six switches"],
    ["Light goes 299,792 km/s.", "a speed of 299 792 km/s exactly"], ["It takes 10 ms.", "a delay of ten milliseconds"]]) assert.equal(says(a, b), "ok", a);
  for (const [a, b] of [["It takes 10 milliseconds.", "a delay of 10 seconds was seen"], ["It has 7 switches.", "each cell has six switches"]]) assert.match(says(a, b), /missing from the cited text/, a);
});

test("a quotation with other quotation marks or hyphens is refused with the reason", () => {
  const dir = mkdtempSync(join(tmpdir(), "quote-"));
  try {
    const saved = "The ball’s fall is “fast” at 60–70 beats, and the exper-\niment ended.";
    writeFileSync(join(dir, "s.txt"), saved);
    const check = quote => verifySources({ sources: [{ id: "s", title: "T", sha256: sourceHash(saved) }], claims: [{ id: "c", sources: ["s"], passages: { s: quote } }] }, dir);
    assert.throws(() => check("The ball's fall is \"fast\" at 60-70 beats"), /only its quotation marks, hyphens or capitals differ/);
    assert.throws(() => check("The ball rises quickly"), e => !/only its/.test(e.message));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a setting that changes while the voice speaks puts its line up for a check", () => {
  const doc = read("cache");
  markChecked(doc, traceReport(doc).due.map(l => l.id));
  const step = doc.steps.find(s => s.cues?.some(c => c.set?.items === 5)), i = doc.steps.indexOf(step);
  step.cues.find(c => c.set?.items === 5).set.items = 3;
  assert.ok(traceReport(doc).due.some(l => l.id === `step.${i}.narration`));
});

test("the lesson's name, its links and its constants are lines too", () => {
  const due = edit => { const doc = read("cache"); markChecked(doc, traceReport(doc).due.map(l => l.id)); edit(doc); const r = traceReport(doc); return [...r.due, ...r.reworded].map(l => l.id); };
  assert.ok(due(d => { d.title = "Caches Are 5000 Times Faster"; }).includes("about"));
  assert.ok(due(d => { d.model.constants[0].label = "Something else"; }).length);
  const linked = read("web-request");
  assert.ok(linked.relationships.some(r => r.label));
  markChecked(linked, traceReport(linked).due.map(l => l.id));
  linked.relationships.find(r => r.label).label = "Never happens";
  assert.ok(traceReport(linked).reworded.some(l => l.id === "parts"));
});

test("a tidier source title or a comment in the model leaves the evidence as it was", () => {
  const doc = read("cache");
  markChecked(doc, traceReport(doc).due.map(l => l.id));
  doc.evidence.sources[0].title += ".";
  const report = traceReport(doc);
  assert.deepEqual(report.due.map(l => l.id), []);
  assert.ok(report.reworded.length);
  const own = { version: 2, sources: [], coverage: [{ title: ["a"], narration: ["a"] }], cases: [], claims: [{ id: "a", kind: "illustrative", text: "Falls.", basis: "Drawn.", steps: [0] }] };
  const steps = [{ title: "Drop", narration: "Let go of 3 balls." }], model = "const g = 3;\nexport const f = x => x * g;\n";
  markChecked(own, traceReport(own, { steps, model }).due.map(l => l.id), { steps, model });
  assert.deepEqual(traceReport(own, { steps, model: "// Gravity here.\r\nconst g = 3;\r\nexport const f = x => x * g;\r\n" }).due, []);
  assert.ok(traceReport(own, { steps, model: model.replace("x * g", "x / g") }).due.length);
});
