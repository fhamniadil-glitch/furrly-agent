import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { installFraming, planFrame } from "./framing.mjs";

const middle = { left: 400, right: 900, top: 130, bottom: 475 };
const wide = { left: 180, right: 1050, top: 75, bottom: 612 };
const natural = { scale: 1, x: 0, y: 0 };
const point = (n, size, scale, move) => (n - size / 2) * scale + size / 2 + move;

test("fit safe overviews minimally and preserve named detail at full magnification", () => {
  assert.deepEqual(planFrame(1280, 720, middle), natural);
  assert.deepEqual(planFrame(1280, 720, { ...middle, bottom: NaN }), natural);
  const panel = { top: 111, bottom: 290, right: 254 };
  const fit = planFrame(1280, 720, wide, [], panel);
  assert.ok(fit.scale >= 0.8 && fit.scale < 1);
  assert.ok(point(wide.left, 1280, fit.scale, fit.x) >= panel.right + 13);
  assert.ok(point(wide.bottom, 720, fit.scale, fit.y) <= 559);
  assert.ok(point(wide.top, 720, fit.scale, fit.y) >= 91);
  const longer = planFrame(1280, 720, wide, [], panel, 180);
  assert.ok(point(wide.bottom, 720, longer.scale, longer.y) <= 541);
  const detail = { left: -800, right: 6700, top: -2500, bottom: 2200 };
  assert.deepEqual(planFrame(1280, 720, detail, [{ x: 93, y: 674, visible: false }]), natural);
  const shift = planFrame(1280, 720, detail, [{ x: 220, y: 595, visible: true }], panel);
  assert.equal(shift.scale, 1);
  assert.ok(shift.x > 40 && shift.y < -32);
});

test("text beside the model is never covered when the model cannot fit", () => {
  const wide = { left: -41, right: 1200, top: 100, bottom: 688 }, panel = { right: 312, top: 90, bottom: 420 };
  const left = f => 640 + (wide.left - 640) * f.scale + f.x;
  assert.ok(left(planFrame(1280, 800, wide, [], panel)) < 312, "without the rule the model covers it");
  assert.ok(left(planFrame(1280, 800, wide, [], panel, 162, null, true)) >= 312);
});

test("existing phone and short landscape projections remain independent of the model", () => {
  assert.equal(planFrame(390, 844, middle).scale, 390 / (1.35 * 844));
  assert.deepEqual(planFrame(844, 390, wide), { x: 0, y: -16, scale: 280 / 390 });
  assert.deepEqual(planFrame(0, 0, wide), natural);
});

test("a model that reaches under the depth buttons starts below them", () => {
  const tall = { left: 40, right: 1000, top: 80, bottom: 560 }, top = ceiling => {
    const { scale, y } = planFrame(1280, 800, tall, [], null, 162, null, false, ceiling);
    return 400 + (tall.top - 400) * scale + y;
  };
  assert.ok(top(118) >= 118);
  assert.ok(top(92) < 118);
});

for (const kind of ["orthographic", "perspective"]) {
  test(kind + " framing is bounded, ignores manual navigation and never accumulates", () => {
    const w = 1280, h = 720;
    const camera = kind === "orthographic"
      ? new THREE.OrthographicCamera(-w/2, w/2, h/2, -h/2, 0.1, 1000)
      : new THREE.PerspectiveCamera(26, w/h, 0.1, 1000);
    camera.position.z = 30;
    camera.zoom = 1.25;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const p = new THREE.Vector3(1.5, 1, 0);
    const screen = () => {
      const v = p.clone().project(camera);
      return [(1 + v.x) * w / 2, (1 - v.y) * h / 2];
    };
    const initial = screen();
    let reads = 0;
    const stage = {
      camera, controls: new EventTarget(), render: () => {},
      getSubjectBounds() {
        assert.ok(!camera.view?.enabled);
        reads++;
        return wide;
      },
    };
    const canvas = { clientWidth: w, clientHeight: h, __studioStage: stage };
    const reset = new EventTarget();
    const nodes = { "studio-canvas": canvas, "sd-reset-btn": reset };
    const studio = { steps: [{}, {}], currentStep: 0 };
    const previous = { window: globalThis.window, document: globalThis.document };
    try {
      globalThis.window = new EventTarget();
      globalThis.document = { getElementById: id => nodes[id], querySelector: () => null };
      installFraming(studio, planFrame);
      const settle = () => { for (let i = 0; i < 48; i++) stage.render(0.08); };
      settle();
      assert.equal(reads, 4);
      const fit = planFrame(w, h, wide);
      const final = screen();
      assert.ok(Math.abs(final[0] - point(initial[0], w, fit.scale, fit.x)) < 1e-5);
      assert.ok(Math.abs(final[1] - point(initial[1], h, fit.scale, fit.y)) < 1e-5);
      stage.controls.dispatchEvent(new Event("start"));
      settle();
      assert.equal(reads, 4);
      assert.deepEqual(screen(), final);
      reset.dispatchEvent(new Event("click"));
      settle();
      assert.deepEqual(screen(), final);
      assert.equal(reads, 8);
      studio.currentStep = 1;
      settle();
      assert.equal(reads, 12);
      assert.equal(camera.zoom, 1.25);
      assert.deepEqual(screen(), final);
      assert.equal(camera.position.z, 30);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      }
    }
  });
}
