import { test } from "node:test";
import assert from "node:assert/strict";
import { formula, letter } from "./formula.mjs";

test("a formula uses Greek letters, and never runs a symbol into a number", () => {
  const node = tag => ({ tag, kids: [], append(...k) { this.kids.push(...k); }, setAttribute() {}, get text() { return this.kids.map(k => k.text ?? k).join(""); } });
  globalThis.document = { createElementNS: (_, tag) => node(tag) };
  try {
    assert.equal(letter("lambda"), "λ");
    assert.equal(letter("constructor"), "constructor");
    const math = formula({ id: "turn", expr: "round(angle * perRad)" }, { turn: "alpha", angle: "phi" }, [{ id: "perRad", value: 57.2958 }]);
    assert.equal(math.text, "α≈φ×57.2958");
    assert.equal(formula({ id: "f", expr: "m * a" }, { f: "F_net", m: "m", a: "a" }, []).text, "Fnet=m\u2062a");
  } finally { delete globalThis.document; }
});
