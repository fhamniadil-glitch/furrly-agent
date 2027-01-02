import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { measureSubjectBounds } from "./projection.ts";

test("projected bounds follow world transforms and exclude hidden parts and effects", () => {
  const root = new THREE.Group();
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 50);
  camera.position.z = 10;
  const subject = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  const hidden = new THREE.Group();
  hidden.visible = false;
  hidden.add(new THREE.Mesh(new THREE.BoxGeometry(8, 8, 2)));
  const plume = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 2));
  plume.userData.isJetPlume = true;
  root.add(subject, hidden, plume);
  root.position.x = 1;
  const bounds = (revealAlpha = 1) => measureSubjectBounds(root, camera, [{ object: root, revealAlpha }],
    { width: 500, height: 500 }, new THREE.Vector3());
  assert.deepEqual(bounds(), { x: 250, y: 200, w: 100, h: 100, top: 200, left: 250, bottom: 300, right: 350 });
  assert.equal(bounds(0), null);
  subject.visible = false;
  assert.equal(bounds(), null);
});
