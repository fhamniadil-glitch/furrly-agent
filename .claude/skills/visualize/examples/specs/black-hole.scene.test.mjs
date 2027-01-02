import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { blackHole } from "../../src/studio/engine-a.ts";
import { buildFall, farGas, TILT } from "./black-hole.scene.mjs";

const SIZE = 0.465, center = new THREE.Vector3();

/** One fall, frame by frame: how far feet and head are from the centre in edge distances, and how large and long the body is. */
function fall(pull) {
  const { holder, within, update } = buildFall(), body = holder.children[0], frames = [];
  for (let i = 0; i < 600; i++) {
    update(1 / 60, SIZE, pull, center);
    holder.updateMatrixWorld(true);
    const along = (y) => new THREE.Vector3(0, y, 0).applyMatrix4(body.matrixWorld).dot(new THREE.Vector3(0, 1, 0).applyQuaternion(holder.quaternion)) / SIZE;
    frames.push({ feet: along(-0.52), head: along(0.505), wide: body.scale.x, long: body.scale.y / body.scale.x, hidden: within?.visible });
  }
  return frames;
}

test("at the giant's edge the explorer crosses whole, at full size and not stretched", () => {
  const frames = fall(1e-4), full = Math.max(...frames.map(f => f.wide)), crossing = frames.filter(f => f.feet < 1 && f.head > 1);
  assert.ok(crossing.length > 10, "the crossing can be seen");
  for (const f of crossing) assert.ok(f.wide > 0.99 * full && Math.abs(f.long - 1) < 1e-6, JSON.stringify(f));
  assert.ok(frames.some(f => f.head < 1 && f.feet > -1), "in the end all of the body is inside the edge");
});

test("at the small hole the explorer is still stretched, and nothing hides the body", () => {
  const frames = fall(2.1e7);
  assert.ok(Math.max(...frames.map(f => f.long)) > 3);
  assert.ok(frames.every(f => !f.hidden));
});

test("the label for the gas behind the hole stays on the ring when light flies straight", () => {
  const camera = new THREE.OrthographicCamera(), hole = blackHole({ axis: TILT }), axis = new THREE.Vector3(...TILT).normalize();
  camera.position.set(0, 2.35, 13); camera.lookAt(0, 0.05, 0); camera.updateMatrixWorld();
  hole.update(0, { size: SIZE, bend: 0, camera });
  const flat = farGas(hole, 0, camera), arch = farGas(hole, 1, camera), across = flat.length() / SIZE;
  assert.ok(Math.abs(flat.dot(axis)) < 1e-6 && across > 3 && across < 7.5, "on the flat ring of gas");
  assert.ok(flat.dot(camera.getWorldDirection(new THREE.Vector3())) > 0, "behind the hole");
  assert.ok(arch.distanceTo(hole.onScreen(0.4, 3.75, camera)) < 1e-6, "on the arch when light bends");
});
