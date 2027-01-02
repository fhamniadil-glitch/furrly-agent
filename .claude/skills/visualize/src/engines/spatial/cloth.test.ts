import { test } from "node:test";
import assert from "node:assert/strict";
import { cloth } from "./cloth.ts";

test("cloth goes where it is laid, has thickness, and closes at its edges", () => {
  const sheet = cloth({ along: 6, across: 3, color: 0x335577, thickness: 0.2 });
  sheet.lay((u, v, out) => { out.set(u * 6, 0, v * 3); });
  const g = sheet.mesh.geometry, p = g.getAttribute("position"), n = g.getAttribute("normal"), half = p.count / 2;
  for (let i = 0; i < half; i++) {
    assert.ok(Math.abs(p.getY(i) - 0.1) < 1e-6 && Math.abs(p.getY(half + i) + 0.1) < 1e-6);
    assert.equal(p.getX(i), p.getX(half + i));
  }
  // An inner point of the top face looks up, and the one below it looks down.
  assert.ok(n.getY(5) > 0.99 && n.getY(half + 5) < -0.99);
  // Every edge belongs to exactly two triangles, so there are no holes.
  const edges = new Map<string, number>(), index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
    const key = [index.getX(i + a), index.getX(i + b)].sort((x, y) => x - y).join("-");
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  assert.ok([...edges.values()].every((k) => k === 2));
});

test("the page sees the new size each time the cloth is laid out again", () => {
  const sheet = cloth({ along: 4, across: 2, color: 1 });
  sheet.lay((u, v, out) => { out.set(u * 4, 0, v); });
  assert.ok(Math.abs(sheet.mesh.geometry.boundingBox!.max.x - 4) < 1e-6);
  sheet.lay((u, v, out) => { out.set(u * 9, 0, v); });
  assert.ok(Math.abs(sheet.mesh.geometry.boundingBox!.max.x - 9) < 1e-6);
});
