import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateModelEquations } from "../../src/spec/expr.mjs";
import { groundKm } from "../../src/studio/engine-a.ts";
import { journey } from "./web-request.scene.mjs";

const { model, parameters } = JSON.parse(readFileSync(new URL("./web-request.spec.json", import.meta.url), "utf8"));
const defaults = Object.fromEntries(parameters.map(p => [p.id, p.default]));
const run = (params) => evaluateModelEquations(model.equations, { ...defaults, ...params }, model.constants);
const range = (id) => { const p = parameters.find(x => x.id === id); return Array.from({ length: Math.round((p.max - p.min) / p.step) + 1 }, (_, i) => p.min + i * p.step); };

test("the blocks on the clock add up to the time on the page, at every setting", () => {
  let tried = 0;
  for (const distance of range("distance")) for (const asks of range("asks")) for (const line of [0, 1]) for (const open of [0, 1]) for (const lost of [0, 1]) for (const both of [0, 1]) {
    const said = run({ distance, asks, line, open, lost, both }), { list, total } = journey(said);
    assert.ok(Math.abs(said.totalMs - total) <= 1, `${JSON.stringify({ distance, asks, line, open, lost, both })}: ${said.totalMs} on the page, ${total} on the clock`);
    assert.equal(list.filter(s => ["setup", "ask", "lost"].includes(s.kind)).length, said.trips, "and there is one block for every trip");
    assert.ok(total <= 1700, "the clock is long enough");
    tried++;
  }
  assert.ok(tried > 1000);
});

test("a second clock shows the time of the nearby copy", () => {
  const said = run({ both: 1 }), near = journey({ ...said, rttMs: said.nearRttMs });
  assert.ok(Math.abs(near.total - said.nearTotalMs) <= 1, `${near.total} and ${said.nearTotalMs}`);
});

test("the longest route in the lesson really reaches from Sydney to New York", () => {
  const km = groundKm({ lat: -33.87, lon: 151.21 }, { lat: 40.71, lon: -74.01 });
  assert.ok(Math.abs(km - defaults.distance) < 100, `${km}`);
});

test("the server works after a question arrives and before its answer leaves", () => {
  const { list } = journey({});
  const first = list.findIndex(s => s.kind === "ask"), [ask, work, reply] = list.slice(first, first + 3);
  assert.deepEqual([ask, work, reply].map(s => [s.kind, s.at, s.at + s.ms]), [["ask", 340, 420], ["work", 420, 440], ["reply", 440, 520]]);
});
