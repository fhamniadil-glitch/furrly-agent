import { test } from "node:test";
import assert from "node:assert/strict";
import { mountScene } from "../../test/fixtures/scene.mjs";
import { mount as mountTurbofan } from "../turbofan-studio/scene.mjs";
import { mount } from "./jet-engine.scene.mjs";

/** How far each part of one engine turns in a second, next to its shaft. */
function turns(mountOne) {
  const { root, update } = mountScene(mountOne), before = new Map();
  update({});
  root.traverse((o) => before.set(o, o.rotation.x));
  update({}, 1);
  const by = (id) => { const list = []; root.getObjectByName("part_" + id).traverse((o) => { const d = o.rotation.x - before.get(o); if (Math.abs(d) > 1e-6) list.push(d); }); return list; };
  const [shaft] = by("shaft");
  return Object.fromEntries(["fan", "compressor", "turbine"].map((id) => [id, by(id).map((d) => +(d / shaft).toFixed(3))]));
}

test("one shaft turns the fan, the compressor and the turbine at one speed, as the lesson says", () => {
  const all = turns(mount);
  for (const [id, list] of Object.entries(all)) assert.ok(list.length > 0 && list.every((d) => d === 1), `${id}: ${list}`);
});

test("the turbofan lesson, which speaks of shafts, keeps its faster core", () => {
  const { fan, compressor, turbine } = turns(mountTurbofan);
  assert.deepEqual([fan, compressor, turbine].map((list) => [...new Set(list)]), [[1], [1.65], [1.25]]);
});
