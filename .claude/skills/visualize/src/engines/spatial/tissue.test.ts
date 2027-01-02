import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { buildTissue, ellipsoidField, grown, squeezeAround, weightForVolume, without } from "./tissue.ts";
import { cellStream } from "./cells.ts";

type V = [number, number, number];
const CENTER: V = [0, 0, 0], RADII: V = [1, 1.4, 1];
const inner = ellipsoidField(CENTER, RADII), outer = grown(inner, 0.4);

/** Volume by counting small boxes, of the points a displacement maps inside a shape. */
function volume(inside: (x: number, y: number, z: number) => boolean, step = 0.05, size = 2.4) {
  let n = 0;
  for (let x = -size; x < size; x += step) for (let y = -size; y < size; y += step) for (let z = -size; z < size; z += step) if (inside(x, y, z)) n++;
  return n * step ** 3;
}

test("a squeezed hollow loses blood while its wall keeps its own volume", () => {
  const to = 0.8, move = squeezeAround(CENTER, RADII, 0, to);
  const edge = (r: number) => { const out: V = [0, 0, 0]; move([r, 0, 0], out); return r + out[0]; };
  assert.ok(Math.abs(edge(1) - to) < 1e-9, "the hollow's edge lands on its new size");
  const before = 1.3 ** 3 - 1, after = edge(1.3) ** 3 - edge(1) ** 3;
  assert.ok(Math.abs(after - before) < 1e-9, "the wall has the same volume");
  assert.ok(edge(1.3) - edge(1) > 0.3, "so it gets thicker");
});

test("the squeeze is solved from the volume that is left", () => {
  const weight = weightForVolume(inner, squeezeAround(CENTER, RADII, 0, 0.7), [-1.2, -1.6, -1.2], [1.2, 1.6, 1.2], 0.1);
  for (const share of [1, 0.75, 60 / 130]) {
    const w = weight(share), scale = 1 + w * (0.7 - 1);
    assert.ok(Math.abs(scale ** 3 - share) < 0.01, `${share} of the blood is left, got ${scale ** 3}`);
  }
});

test("cut tissue is closed at the cut and split into its named regions", () => {
  const solid = without(outer, inner), pieces = buildTissue({
    solid, hollow: inner, min: [-1.8, -2.2, -1.8], max: [1.8, 2.2], cell: 0.12,
    regions: [{ id: "left", near: (x) => -x }, { id: "right", near: (x) => x }],
    morphs: [squeezeAround(CENTER, RADII, 0, 0.7)],
  });
  assert.deepEqual(Object.keys(pieces), ["left", "right"]);
  let face = 0;
  for (const [id, piece] of Object.entries(pieces)) for (const [part, g] of Object.entries(piece) as [string, THREE.BufferGeometry][]) {
    const p = g.getAttribute("position"), index = g.index!;
    assert.ok(index.count > 0, `${id} ${part} has triangles`);
    assert.equal(g.morphAttributes.position?.length, 1);
    assert.equal(g.morphAttributes.position[0]!.count, p.count);
    for (let i = 0; i < p.count; i++) {
      assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)));
      assert.ok(p.getZ(i) < 0.001, "nothing stands in front of the cut");
      // A border triangle is cut along the border, so no piece strays over it by a whole cell.
      assert.ok((id === "left" ? -p.getX(i) : p.getX(i)) < 0.02, `${id} ends at the border, found ${p.getX(i)}`);
      if (part === "wall" && p.getZ(i) < -0.05) assert.ok(Math.abs(solid(p.getX(i), p.getY(i), p.getZ(i))) < 0.06, "walls lie on the drawn surface");
    }
    if (part === "face") for (let t = 0; t < index.count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((v) => new THREE.Vector3().fromBufferAttribute(p, index.getX(t + v)));
      face += b!.sub(a!).cross(c!.sub(a!)).z / 2;
    }
  }
  const real = volume((x, y, z) => Math.abs(z) < 0.025 && solid(x, y, 0) < 0, 0.05) / 0.05;
  assert.ok(Math.abs(Math.abs(face) - real) / real < 0.05, `the cut face covers the wall, ${face} of ${real}`);
});

test("blood cells are counted by volume, forwards and back", () => {
  const line = (y: number): [number, number, number, number][] => [[0, y, 0, 0.3], [0, y - 1, 0, 0.3]];
  const stream = cellStream({ sections: [{ points: line(3), volume: 40 }, { points: line(2), volume: 130 }, { points: line(1), volume: 40 }], perCell: 1, color: 0xff0000, backColor: 0xffff00, capacity: 300 });
  const seen = () => {
    stream.place(0);
    const m = new THREE.Matrix4(), c = new THREE.Color(), count = [0, 0, 0];
    let back = 0;
    for (let n = 0; n < stream.mesh.count; n++) {
      stream.mesh.getMatrixAt(n, m);
      if (m.elements[0] === 0 && m.elements[5] === 0 && m.elements[10] === 0) continue;
      count[Math.min(2, Math.max(0, Math.floor(3 - m.elements[13]!)))]!++;
      stream.mesh.getColorAt(n, c);
      if (c.g > 1) back++;
    }
    return { count, back };
  };
  assert.deepEqual(stream.volumes(), [40, 130, 40]);
  assert.ok(Math.abs(seen().count[1]! - 130) <= 3);
  assert.equal(seen().back, 0);
  stream.advance([0, 0, 70, 70]);
  assert.deepEqual(stream.volumes(), [40, 60, 40], "70 mL has left the chamber");
  assert.ok(Math.abs(seen().count[1]! - 60) <= 3);
  stream.advance([0, -28, 0, 0]);
  assert.deepEqual(stream.volumes(), [68, 32, 40], "28 mL has gone back up");
  assert.ok(Math.abs(seen().back - 28) <= 1, `the cells that went back are marked, ${seen().back}`);
  stream.advance([0, 28, 0, 0]);
  assert.ok(Math.abs(seen().back - 28) <= 1, "the same cells can still be picked out once they return");
  stream.advance([0, 0, 0, 0]);
  stream.advance([0, -10, 0, 0]);
  assert.ok(Math.abs(seen().back - 10) <= 1, `a new leak marks its own cells only, ${seen().back}`);
});
