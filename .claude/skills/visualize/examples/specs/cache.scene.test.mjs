import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateModelEquations } from "../../src/spec/expr.mjs";
import { makeCache, nameOf, wanted } from "./cache.scene.mjs";

/** Percent of hits once the cache has warmed up. */
function measured({ items, places, once = false }) {
  const cache = makeCache(places); let hits = 0;
  for (let n = 0; n < 400; n++) { const { hit } = cache.ask(wanted(n, items, once)); if (n >= 100 && hit) hits++; }
  return (100 * hits) / 300;
}

test("the lesson's formula agrees with a cache that really runs", () => {
  const { model, parameters } = JSON.parse(readFileSync(new URL("./cache.spec.json", import.meta.url), "utf8"));
  const defaults = Object.fromEntries(parameters.map(p => [p.id, p.default]));
  for (let items = 2; items <= 8; items++) for (let places = 2; places <= 8; places++) for (const once of [0, 1]) {
    const said = evaluateModelEquations(model.equations, { ...defaults, items, places, once }, model.constants).hitPct;
    assert.equal(measured({ items, places, once: once === 1 }), said, `${items} things, ${places} places, once ${once}`);
  }
});

test("the oldest copy is the one that goes", () => {
  const cache = makeCache(2);
  cache.ask(0); cache.ask(1); cache.ask(0);
  assert.deepEqual(cache.ask(2), { item: 2, hit: false, slot: 1, out: 1 });
  assert.equal(cache.ask(0).hit, true);
});

test("with no places, nothing is ever found", () => {
  const cache = makeCache(0);
  for (let i = 0; i < 5; i++) assert.equal(cache.ask(0).hit, false);
});

test("a program that never comes back never asks twice, and every thing has its own name", () => {
  const names = Array.from({ length: 200 }, (_, n) => nameOf(wanted(n, 3, true)));
  assert.equal(new Set(names).size, 200);
});

test("an old copy is read only if a request still finds it", () => {
  const { model, parameters } = JSON.parse(readFileSync(new URL("./cache.spec.json", import.meta.url), "utf8"));
  const defaults = Object.fromEntries(parameters.map(p => [p.id, p.default]));
  for (let items = 2; items <= 8; items++) for (const places of [0, 2, 4, 8]) {
    const cache = makeCache(places); let old = false;
    for (let n = 0; n < 40; n++) cache.ask(wanted(n, items, false));
    cache.change(0);
    for (let n = 40; n < 80; n++) { const r = cache.ask(wanted(n, items, false)); if (r.item === 0 && r.hit && cache.old[r.slot]) old = true; }
    const said = evaluateModelEquations(model.equations, { ...defaults, items, places: places || 4, off: places ? 0 : 1, stale: 1 }, model.constants).oldCopies;
    assert.equal(old ? 1 : 0, said, `${items} things, ${places} places`);
  }
});
