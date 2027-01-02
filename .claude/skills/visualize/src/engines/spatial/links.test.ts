import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { linkArc, tile } from "./links.ts";

const matrices = (g: THREE.Group): THREE.InstancedMesh => g.children.find((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh)!;

test("an arc starts and ends where it is told, and rises to its lift", () => {
  const arc = linkArc({ color: 0xff8800 }), p = new THREE.Vector3();
  arc.set({ from: [-2, 1, 0], to: [4, 1, 0], lift: 3, width: 0.1 });
  assert.ok(arc.at(0, p).distanceTo(new THREE.Vector3(-2, 1, 0)) < 1e-9);
  assert.ok(arc.at(1, p).distanceTo(new THREE.Vector3(4, 1, 0)) < 1e-9);
  assert.ok(Math.abs(arc.at(0.5, p).y - 4) < 1e-9);
  // Every point of the tube is one radius away from the middle line, so its width can be trusted.
  const tube = arc.group.children[0] as THREE.Mesh, position = tube.geometry.getAttribute("position");
  for (let i = 0; i <= 56; i++) for (let j = 0; j <= 10; j++) {
    const q = new THREE.Vector3().fromBufferAttribute(position, i * 11 + j);
    assert.ok(Math.abs(q.distanceTo(arc.at(i / 56, p)) - 0.1) < 1e-6);
  }
});

test("beads stay on the arc in both directions", () => {
  for (const speed of [1.6, -1.6]) {
    const arc = linkArc({ color: 1, beads: 6 }), m = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
    arc.set({ from: [0, 0, 0], to: [6, 0, 0], lift: 2, width: 0.04 });
    for (let i = 0; i < 200; i++) {
      arc.update(0.05, speed);
      const beads = matrices(arc.group);
      for (let k = 0; k < beads.count; k++) {
        beads.getMatrixAt(k, m); m.decompose(at, turn, size);
        assert.ok(at.x >= -1e-6 && at.x <= 6 + 1e-6 && at.y >= -1e-6 && at.y <= 2 + 1e-6, `bead at ${at.toArray()}`);
        assert.ok(size.x >= 0 && size.x <= 0.08);
      }
    }
  }
});

test("an arc that carries nothing is not drawn", () => {
  const arc = linkArc({ color: 1 });
  arc.set({ from: [0, 0, 0], to: [1, 0, 0], lift: 1, width: 0 });
  assert.equal(arc.group.visible, false);
});

test("a tile has the size it is given, and keeps the colour it is painted", () => {
  const t = tile({ text: "dog", width: 1.4, height: 1, depth: 0.4, color: 0x555555 });
  t.body.geometry.computeBoundingBox();
  const size = t.body.geometry.boundingBox!.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 1.4) < 0.01 && Math.abs(size.y - 1) < 0.01 && Math.abs(size.z - 0.4) < 0.01);
  t.paint(0xff0000);
  const material = t.body.material as THREE.MeshStandardMaterial;
  assert.equal((material.userData.liveColor as THREE.Color).getHex(), 0xff0000);
  t.write("cat"); // Works without a page to draw on.
});
