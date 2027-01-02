import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { chargeFlow, conductor, wirePath } from "./currents.ts";

const places = (mesh: THREE.InstancedMesh): THREE.Vector3[] => {
  const m = new THREE.Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => { mesh.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixPosition(m); });
};
const sizeOf = (mesh: THREE.InstancedMesh, i: number): number => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixScale(m).x; };
const square = (): THREE.CurvePath<THREE.Vector3> => wirePath([[-2, 0, 1], [2, 0, 1], [2, 0, -1], [-2, 0, -1]], 0.3, true);

test("a wire bends round its corners without a break", () => {
  const path = square();
  assert.ok(path.getPoint(0).distanceTo(path.getPoint(1)) < 1e-6, "a closed wire ends where it starts");
  for (let i = 1; i < path.curves.length; i++) assert.ok(path.curves[i - 1]!.getPoint(1).distanceTo(path.curves[i]!.getPoint(0)) < 1e-9);
  assert.ok(path.getSpacedPoints(400).every((p) => p.distanceTo(new THREE.Vector3(2, 0, 1)) > 0.1), "corners are rounded");
  const open = wirePath([[0, 0, 0], [1, 0, 0], [1, 1, 0]], 5);
  assert.deepEqual(open.getPoint(0).toArray(), [0, 0, 0]);
  assert.deepEqual(open.getPoint(1).toArray(), [1, 1, 0], "a bend never eats more than half a run");
  assert.throws(() => wirePath([[0, 0, 0]]), RangeError);
});

test("beads keep their spacing and move at the speed they are given", () => {
  const flow = chargeFlow(square(), { spacing: 0.25, size: 0.05, color: 0x4aa3ff });
  const before = places(flow.mesh), length = square().getLength();
  assert.equal(before.length, Math.round(length / 0.25));
  const gaps = before.map((p, i) => p.distanceTo(before[(i + 1) % before.length]!));
  assert.ok(Math.max(...gaps) < 0.26 && Math.min(...gaps) > 0.2, "evenly spread, a little closer across a bend");
  const straight = before.findIndex((p) => p.z === 1 && Math.abs(p.x) < 0.5);
  flow.update(0.5, 0.4);
  assert.ok(Math.abs(places(flow.mesh)[straight]!.x - before[straight]!.x - 0.2) < 0.01);
  flow.update(1, 0);
  assert.ok(places(flow.mesh)[straight]!.x - before[straight]!.x < 0.21, "no current, no movement");
  flow.update(0, 0, (at) => at.x > 0);
  places(flow.mesh).forEach((p, i) => assert.equal(sizeOf(flow.mesh, i), p.x > 0 ? 1 : 0));
});

test("a run with half the beads for its length has beads twice as fast and twice as far apart", () => {
  const path = square(), length = path.getLength(), out = 3, spacing = out / 2 / 6, beads = Math.round((length - out) / spacing);
  const flow = (first: number): ReturnType<typeof chargeFlow> => chargeFlow(path, { spacing, size: 0.05, color: 1, first, runs: [{ length: out, beads: 6 }, { length: length - out, beads }] });
  const one = flow(0), other = flow(0.5), front = places(one.mesh).filter((p) => p.z === 1 && p.x > -1.6 && p.x < 1).map((p) => p.x);
  assert.equal(one.mesh.count, 6 + beads);
  front.slice(1).forEach((x, i) => assert.ok(Math.abs(x - front[i]! - 2 * spacing) < 0.01));
  const between = places(other.mesh).filter((p) => p.z === 1 && p.x > front[0]! && p.x < front[1]!);
  assert.equal(between.length, 1, "a second loop fits its beads in between");
  assert.ok(Math.abs(between[0]!.x - front[0]! - spacing) < 0.01);
  const at = places(one.mesh).findIndex((p) => p.x === front[1]), back = places(one.mesh).findIndex((p) => p.z === -1 && Math.abs(p.x) < 0.5), was = places(one.mesh);
  one.update(0.2, 0.5);
  assert.ok(Math.abs(places(one.mesh)[at]!.x - was[at]!.x - 0.2) < 0.01, "twice the speed it is given");
  assert.ok(Math.abs(was[back]!.x - places(one.mesh)[back]!.x - 0.1) < 0.01);
});

test("electrons stay in the wire and drift only when pushed", () => {
  const run = (drift: number): number => {
    const wire = conductor({ length: 4, radius: 0.7, atom: 1, electron: 2, sheath: 3, electrons: 200 });
    let moved = 0, last = places(wire.electrons);
    for (let i = 0; i < 300; i++) {
      wire.update(1 / 60, { drift, heat: 0 });
      const now = places(wire.electrons);
      now.forEach((p, k) => {
        const d = p.x - last[k]!.x;
        // An electron that leaves one end comes back at the other.
        moved += Math.abs(d) > 2 ? d - 4 * Math.sign(d) : d;
        assert.ok(Math.abs(p.x) <= 2 && Math.hypot(p.y, p.z) < 0.7);
      });
      last = now;
    }
    return moved / 200 / 5;
  };
  assert.ok(Math.abs(run(0)) < 0.12, "random darting goes nowhere");
  assert.ok(Math.abs(run(0.5) - 0.5) < 0.12, "a push adds a drift to all of them");
});

test("atoms glow when the wire is hot, and the stage is told to leave that glow alone", () => {
  const wire = conductor({ length: 4, radius: 0.7, atom: 1, electron: 2, sheath: 3 }), m = wire.atoms.material as THREE.MeshStandardMaterial;
  wire.update(0.1, { drift: 0, heat: 0 }); assert.equal(m.emissiveIntensity, 0);
  wire.update(0.1, { drift: 0, heat: 1 }); assert.ok(m.emissiveIntensity > 0.5);
  assert.equal(m.userData.glows, true);
});
