import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { atDepth } from "../../src/spec/depth.mjs";
import { answerFollowUp } from "../../src/spec/followup.mjs";
import { evaluateSpecModel } from "../../src/spec/integrators.mjs";
import { validateSpec } from "../../src/spec/schema.mjs";
import * as THREE from "three";
import { mountScene } from "../../test/fixtures/scene.mjs";
import { mount } from "./electricity.scene.mjs";

const spec = JSON.parse(readFileSync(new URL("./electricity.spec.json", import.meta.url), "utf8"));
const base = Object.fromEntries(spec.parameters.map(p => [p.id, p.default]));
const run = set => evaluateSpecModel(spec, { ...base, ...set });

test("with the switch open nothing flows and no bulb glows, with one bulb or two", () => {
  for (const { defaults } of spec.variants) {
    const said = run({ ...defaults, open: 1 });
    for (const id of ["bulbW", "totalW"]) assert.ok(Object.is(said[id], 0), `${id} is ${said[id]} with ${JSON.stringify(defaults)}`);
  }
});

test("two bulbs: a quarter of the light in one loop, all of it on branches, and nothing with the switch open", () => {
  for (let cells = 2; cells <= 4; cells++) for (const bulbOhm of [5, 10, 40]) {
    const said = run({ two: 1, cells, bulbOhm }), alone = (1.5 * cells) ** 2 / bulbOhm;
    assert.ok(Math.abs(said.branchW - alone) <= 0.0051 && Math.abs(said.chainW - alone / 4) <= 0.0051, `${cells} cells, ${bulbOhm} ohm`);
    const off = run({ two: 1, cells, bulbOhm, open: 1 });
    for (const id of ["branchV", "chainV", "chainA", "chainW", "branchA", "branchAllA", "branchW"]) assert.ok(Object.is(off[id], 0), `${id} is ${off[id]}`);
  }
});

test("only a bulb that really takes 3 watts meets the challenge", () => {
  for (let cells = 2; cells <= 4; cells++) for (let bulbOhm = 5; bulbOhm <= 40; bulbOhm++) {
    assert.equal(run({ cells, bulbOhm }).bulbW >= 3, (1.5 * cells) ** 2 / bulbOhm >= 3, `${cells} cells, ${bulbOhm} ohm`);
  }
});

test("every stop of a switch can have a name, and a unit that is left out leaves its slider too", () => {
  const circuit = () => structuredClone(spec);
  assert.doesNotThrow(() => validateSpec(circuit()));
  for (const states of [["Closed"], ["Closed", ""], ["Closed", "Open for a long time"], "Closed"]) {
    const changed = circuit(); changed.parameters.find(p => p.id === "open").states = states;
    assert.throws(() => validateSpec(changed), /INVALID_STATES/, JSON.stringify(states));
  }
  const plain = atDepth(circuit(), "twelve").parameters;
  assert.equal(plain.find(p => p.id === "bulbOhm").plain, true);
  assert.equal(plain.find(p => p.id === "open").plain, undefined);
});

test("a question about the switch gets the part, and one about its setting gets the name of the stop", () => {
  assert.match(answerFollowUp(spec, "What does the switch do?").answer, /gap in the loop/);
  assert.match(answerFollowUp(spec, "What is the switch set to?").answer, /currently Closed \(Closed or Open\)/);
});

/** The beads of every loop that is shown, in world units. `drawn` is false for one that is hidden. */
const beads = ({ root, shown }) => {
  const loops = [], m = new THREE.Matrix4(), size = new THREE.Vector3();
  root.traverse((o) => { if (o.isInstancedMesh && shown(o)) loops.push(Array.from({ length: o.count }, (_, i) => { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); return { at: new THREE.Vector3().setFromMatrixPosition(m), drawn: size.setFromMatrixScale(m).x > 0.5 }; })); });
  return loops;
};

test("two branches: the shared wire carries the beads of both, one into each in turn", () => {
  const scene = mountScene(mount), sim = run({ two: 1 }), SECOND = 6.3, middle = SECOND + 0.75;
  scene.update(sim);
  let before = beads(scene);
  assert.equal(before.length, 3, "one loop on the first board and two on the second");
  const passed = { chain: 0, shared: [], near: 0, far: 0 }, held = [new Set(), new Set()];
  let closest = Infinity, hidden = 0;
  for (let frame = 0; frame < 60 * 12; frame++) {
    scene.update(sim);
    const now = beads(scene);
    now.forEach((loop, l) => loop.forEach(({ at }, i) => {
      // Count at a line across the wires that run to the back on the left, and to the front bulbs on the right.
      const line = l === 0 ? 0 : middle, was = before[l][i].at;
      if (at.z < line === was.z < line || at.y > 0.2) return;
      if (at.x < 0) { if (l === 0) passed.chain++; else passed.shared.push(l); } else if (l > 0) passed[at.x < 2.4 ? "near" : "far"]++;
    }));
    const [a, b] = now.slice(1);
    for (const p of a) for (const q of b) closest = Math.min(closest, p.at.distanceTo(q.at));
    // Shared wire along the front, from the corner to well before the fork.
    [a, b].forEach((loop, l) => held[l].add(loop.filter(({ at }) => at.z > SECOND + 1.35 && at.x > -3.7 && at.x < 1).length));
    hidden += now.flat().filter(({ drawn }) => !drawn).length;
    before = now;
  }
  assert.ok(Math.abs(passed.near - passed.far) <= 1 && passed.near > 30, `${passed.near} and ${passed.far} in the branches`);
  assert.ok(Math.abs(passed.shared.length - passed.near - passed.far) <= 2, `${passed.shared.length} in the shared wire`);
  assert.ok(passed.shared.every((l, i) => i === 0 || l !== passed.shared[i - 1]), "the two streams take turns");
  // Four times the current of the single loop, 0.6 against 0.15 amperes.
  assert.ok(Math.abs(passed.shared.length / passed.chain - sim.branchAllA / sim.chainA) < 0.25, `${passed.shared.length} against ${passed.chain}`);
  assert.ok(closest > 0.09, `two beads come within ${closest} of each other`);
  assert.equal(hidden, 0, "no bead is hidden while the switch is closed");
  for (const counts of held) assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, [...counts].join());
});

test("a burnt out bulb shows an empty gap from the camera of the lesson", () => {
  const scene = mountScene(mount);
  scene.update(run({}), 2); scene.update(run({ burnt: 1 }), 2);
  const seen = (p) => p.applyMatrix4(scene.camera.matrixWorldInverse), ends = [];
  scene.root.traverse((o) => {
    if (o.geometry?.type !== "TubeGeometry" || o.geometry.parameters.radius !== 0.013 || !scene.shown(o)) return;
    const at = o.geometry.attributes.position, xs = Array.from({ length: at.count }, (_, i) => seen(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld)).x);
    ends.push([Math.min(...xs), Math.max(...xs)]);
  });
  ends.sort((a, b) => a[0] - b[0]);
  assert.equal(ends.length, 2, "two ends of the thin wire are left");
  const [[from, left], [right, to]] = ends;
  assert.ok(right - left > 0.25 * (to - from), `a gap of ${(right - left).toFixed(3)} in a wire of ${(to - from).toFixed(3)}`);
  const inside = beads(scene).flat().filter(({ at, drawn }) => { if (!drawn || at.x < 2.9 || at.y < 1.25) return false; const { x } = seen(at); return x > left && x < right; });
  assert.equal(inside.length, 0, "no electron sits in the gap");
});

test("the whole thin wire glows, not one end of it", () => {
  const scene = mountScene(mount), glow = [];
  scene.update(run({}), 2);
  scene.root.traverse((o) => { if (o.geometry?.type === "TubeGeometry" && o.geometry.parameters.radius === 0.013 && scene.shown(o)) glow.push(o.material.emissiveIntensity); });
  assert.equal(glow.length, 3);
  assert.ok(glow[0] > 1 && glow.every((g) => g === glow[0]), glow.join());
});
