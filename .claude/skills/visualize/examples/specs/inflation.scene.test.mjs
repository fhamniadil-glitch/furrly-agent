import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateModelEquations } from "../../src/spec/expr.mjs";
import { priceAt, slide } from "./inflation.scene.mjs";

const { model, parameters } = JSON.parse(readFileSync(new URL("./inflation.spec.json", import.meta.url), "utf8"));
const defaults = Object.fromEntries(parameters.map(p => [p.id, p.default]));
const run = (params) => evaluateModelEquations(model.equations, { ...defaults, ...params }, model.constants);

test("the bars show the same price as the page, in every year", () => {
  for (let growth = 1; growth <= 8; growth++) for (let years = 0; years <= 30; years++) for (const calm of [0, 1]) for (const more of [0, 1]) {
    const said = run({ growth, years, calm, more }), drawn = priceAt(years, { growth, calm, breadPct: said.breadPct });
    assert.ok(Math.abs(said.priceNow - drawn) <= 0.0051, `${growth}% for ${years} years: ${said.priceNow} on the page, ${drawn} in the bars`);
  }
});

test("lower inflation never means a lower price", () => {
  for (let growth = 1; growth <= 8; growth++) for (let years = 1; years <= 30; years++) {
    assert.ok(priceAt(years, { growth, calm: 1 }) > priceAt(years - 1, { growth, calm: 1 }));
  }
});

test("everything drawn fits on the stall and the shelf", () => {
  for (let growth = 1; growth <= 8; growth++) for (const years of [0, 12, 30]) for (const calm of [0, 1]) for (const more of [0, 1]) for (const faster of [0, 1]) for (const bank of [0, 1]) {
    const { breadTimes, buys, savedCoins, payCoins } = run({ growth, years, calm, more, faster, bank });
    assert.ok(4 * breadTimes <= 12 && buys <= 30 && savedCoins <= 40 && payCoins <= 420, JSON.stringify({ growth, years, breadTimes, buys, savedCoins, payCoins }));
  }
});

test("the last bar rises by the inflation that the page names, even when people suddenly spend faster", () => {
  for (let growth = 1; growth <= 8; growth++) for (let years = 1; years <= 30; years++) for (const calm of [0, 1]) for (const more of [0, 1]) for (const faster of [0, 1]) {
    const said = run({ growth, years, calm, more, faster }), before = priceAt(years - 1, { growth, calm, breadPct: said.breadPct });
    assert.ok(Math.abs((said.ratio / before - 1) * 100 - said.inflationPct) <= 0.051, JSON.stringify({ growth, years, calm, more, faster, said: said.inflationPct }));
  }
});

test("a jar that is a crumb short of 15 loaves does not count as 15", () => {
  assert.equal(run({ growth: 1, years: 29 }).buys, 14.9);
  assert.equal(run({ growth: 4, years: 30, more: 1 }).buys, 14.9);
  assert.equal(run({ growth: 1, years: 28 }).buys, 15.1);
  assert.equal(run({ years: 0 }).buys, 20);
});

test("spending faster sends the same coins round, all the way through the change", () => {
  for (let growth = 1; growth <= 8; growth++) for (const years of [0, 12, 24, 30]) for (const calm of [0, 1]) for (const more of [0, 1]) {
    const usual = run({ growth, years, calm, more }), faster = run({ growth, years, calm, more, faster: 1 }), coins = (shown) => Math.round(4 * shown.money);
    let shown = slide(null, usual, 0);
    const start = coins(shown);
    assert.equal(start, Math.round(4 * usual.moneyTimes), "one coin in the air for each coin in town");
    for (const next of [faster, usual]) for (let t = 0; t < 3; t += 1 / 60) {
      shown = slide(shown, next, 1 / 60);
      assert.equal(coins(shown), start, JSON.stringify({ growth, years, calm, more, faster: next.faster, t }));
    }
  }
});
