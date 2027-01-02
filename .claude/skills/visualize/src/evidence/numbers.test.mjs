import assert from "node:assert/strict";
import { test } from "node:test";
import { literals, modelNumbers, numberIssues, numberOrigins, sourceLiterals } from "./numbers.mjs";
import { statedNumbers } from "./figures.mjs";

const spec = (patch = () => {}) => {
  const doc = {
    schema: "visualize.spec/1",
    parameters: [{ id: "items", default: 3 }, { id: "share", unit: "%", default: 100 }, { id: "rate", label: "Rate", unit: "Hz", default: 5 }],
    variants: [{ name: "rest", defaults: { rate: 5 } }, { name: "fast", defaults: { rate: 9, share: 0 } }],
    model: { constants: [{ id: "slowNs", label: "Slow", value: 80, unit: "ns" }], equations: [{ id: "wait", label: "Wait", unit: "ns", expr: "slowNs * 7 + share / 100" }] },
    evidence: { sources: [{ id: "paper", url: "https://doi.org/10.1/x" }] },
    numbers: {
      slowNs: { source: "paper", passage: "Cache 3 cycles. Memory 240 cycles.", calculated: "240 / 3", why: "At 3 cycles a nanosecond." },
      7: { chosen: "Seven requests fit on the screen.", in: ["wait"] },
      rate: { chosen: "Slow enough to follow by eye." },
      "fast.rate": { chosen: "Nearly twice as fast, for comparison." },
    },
  };
  patch(doc);
  return doc;
};
const broken = patch => numberIssues(spec(patch)).join(" ");

test("structure needs no origin, and everything else does", () => {
  assert.deepEqual(literals("round(100 * a / 100, 3) + 2", "%"), []);
  assert.deepEqual(literals("100 * a", "ns"), [100], "a plain 100 is a measurement");
  assert.deepEqual(literals("a > 0 ? 6 : 0.5 ^ 2", ""), [6, 0.5]);
  assert.deepEqual(modelNumbers(spec()).map(r => r.key), ["slowNs", "7", "rate", "fast.rate"]);
  assert.deepEqual(numberIssues(spec()), []);
});

test("each kind of origin is checked", () => {
  assert.match(broken(d => { delete d.numbers.slowNs; }), /Slow \(constant slowNs\) is 80 ns, and nothing says where/);
  assert.match(broken(d => { d.model.constants[0].value = 100; }), /is 100, but 240 \/ 3 gives 80/);
  assert.match(broken(d => { d.numbers.slowNs = { source: "paper", passage: "Memory takes 240 cycles." }; }), /does not say so/);
  assert.match(broken(d => { d.numbers.slowNs.calculated = "160 / 2"; }), /uses no number from that passage/);
  assert.match(broken(d => { d.numbers.slowNs.source = "blog"; }), /not in the source list/);
  assert.match(broken(d => { d.numbers.slowNs.passage = ""; }), /short exact passage/);
  assert.match(broken(d => { delete d.numbers.slowNs.why; }), /Say in why/);
  assert.match(broken(d => { d.numbers.slowNs.calculated = "240 /"; }), /does not run/);
  assert.match(broken(d => { d.numbers.rate.chosen = "typical"; }), /Say why this value/);
  assert.match(broken(d => { d.numbers.rate.source = "paper"; }), /Keep one/);
  assert.match(broken(d => { d.numbers.rate = {}; }), /needs a source with its passage/);
  assert.match(broken(d => { d.numbers.rate.note = "x"; }), /unknown field note/);
});

test("a number may not hide behind another use of the same value", () => {
  assert.match(broken(d => { d.model.equations.push({ id: "other", label: "Other", expr: "7 * items" }); }), /must list the equations/);
  assert.match(broken(d => { d.numbers.gone = { chosen: "This number was removed long ago." }; }), /numbers\.gone describes a number the model does not use/);
  assert.match(broken(d => { d.numbers.slowNs.calculated = "slowNs"; }), /does not run/, "a constant cannot prove itself");
});

test("a rounded constant matches the calculation it stands for", () => {
  const one = (value, calculated) => broken(d => { d.model.constants[0].value = value; d.numbers.slowNs = { calculated, why: "Worked out here." }; });
  assert.equal(one(6.2832, "2 * 3.14159265"), "");
  assert.match(one(6.2842, "2 * 3.14159265"), /gives 6\.28319/);
});

test("passages state numbers in figures and in words", () => {
  assert.deepEqual(statedNumbers("about 4 million Suns, six transistors and 1,480 m/s"), [4e6, 6, 1480]);
});

test("a Studio model file is read without comments, text or rounding digits", () => {
  const code = 'const G = 9.81; // was 12\n/* 55 */ const name = "Apollo 11";\nexport const f = x => Number((x * G / 100).toFixed(3)) + 1.5e3;';
  assert.deepEqual(sourceLiterals(code), [9.81, 1500]);
  const doc = { version: 2, sources: [{ id: "nist", title: "Constants", url: "https://physics.nist.gov/x" }], numbers: { 9.81: { source: "nist", passage: "standard acceleration of gravity 9.80665 m/s2", calculated: "9.80665", why: "Rounded." } } };
  assert.match(numberIssues(doc, { model: code }).join(), /1500/);
  doc.numbers[1500] = { chosen: "A round starting height for the drop." };
  assert.deepEqual(numberIssues(doc, { model: code }), []);
});

test("readers see each number with its origin", () => {
  const rows = numberOrigins(spec());
  assert.deepEqual(rows[0], { label: "Slow", value: "80 ns", from: "worked out from a source", note: "240 / 3 · At 3 cycles a nanosecond.", source: "paper", passage: "Cache 3 cycles. Memory 240 cycles." });
  assert.equal(rows[1].from, "chosen for this lesson");
});
