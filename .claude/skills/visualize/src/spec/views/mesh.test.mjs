import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { evaluateModelEquations } from "../expr.mjs";
import { meshPose, outline, halfToothAngle, TIME_SCALE } from "./mesh-profile.mjs";
import { enableInspection } from "./pick.mjs";

const tau = 2 * Math.PI;
const spec = JSON.parse(readFileSync(new URL("../../../examples/specs/gear-pair.spec.json", import.meta.url)));
const close = (a,b) => assert.ok(Math.abs(a - b) < 1e-9, a + " ≠ " + b);

test("the pitch circles touch and the follower turns exactly one gap per driver tooth", () => {
  for (const n of [12,16,20,24,35,96]) for (const m of [12,23,24,36,48,96]) {
    const start = meshPose(n,m,0);
    const next = meshPose(n,m,tau/n);
    close(start.centerDistance, start.driverPitchRadius + start.drivenPitchRadius);
    close(start.driverPitchRadius / start.drivenPitchRadius,n/m);
    close((Math.PI - start.drivenAngle) * m / tau, 0.5);
    close(next.drivenAngle - start.drivenAngle,-tau/m);
    close(halfToothAngle(n,1),Math.PI / (2 * n));
  }
  for (const invalid of [0,11,12.5,97,NaN,Infinity]) {
    assert.throws(() => meshPose(invalid,36,0),/teeth/);
    assert.throws(() => meshPose(16,invalid,0),/teeth/);
  }
});

test("motion uses the unrounded ratio across the control grid, including after many turns", () => {
  const values = Object.fromEntries(spec.parameters.map(p => [p.id,
    Array.from({ length: 1 + Math.floor((p.max-p.min)/p.step) }, (_,i) => p.min + i*p.step)]));
  for (const driverTeeth of values.driverTeeth) for (const drivenTeeth of values.drivenTeeth)
    for (const inputRpm of values.inputRpm) for (const inputTorqueNm of values.inputTorqueNm) {
      const params = { driverTeeth, drivenTeeth, inputRpm, inputTorqueNm };
      const { outputRpm, outputTorqueNm } = evaluateModelEquations(spec.model.equations, params);
      const turns = inputRpm * TIME_SCALE;
      const begin = meshPose(driverTeeth,drivenTeeth,tau * 1000);
      const end = meshPose(driverTeeth,drivenTeeth,tau * (1000 + turns));
      const rpm = (end.drivenAngle - begin.drivenAngle) / tau / TIME_SCALE;
      assert.ok(Math.abs(rpm - outputRpm) < 0.0051);
      close(rpm * drivenTeeth / driverTeeth,-inputRpm);
      assert.ok(Math.abs(outputTorqueNm - inputTorqueNm * inputRpm / -rpm) < 0.0051);
    }
});

test("every mesh profile has the requested tooth count, distinct tips, and clearance for the bore and holes", () => {
  for (let n = 12; n <= 96; ++n) {
    const points = outline(n);
    let tips = 0;
    let angle = -Math.PI;
    for (const [x,y] of points) {
      const r = Math.hypot(x,y);
      const a = Math.atan2(y,x);
      const unwrapped = a < -Math.PI / n - 1e-8 ? a + tau : a;
      assert.ok(unwrapped >= angle - 1e-9);
      angle = unwrapped;
      assert.ok(r > 0.78 && r < 1 + 2 / n);
      if (Math.abs(r - (1 + 1.88/n)) < 1e-9) ++tips;
    }
    assert.equal(tips,3*n);
  }
});

test("profile samples inside the follower tip circle fall between teeth throughout a mesh cycle", () => {
  for (const [n,m] of [[12,48],[48,12],[16,36],[36,16],[24,24],[13,21],[96,12]]) {
    const points = outline(n);
    let samples = 0;
    for (let i = 0; i < 32; ++i) {
      const a = i * tau / (32 * n);
      const b = meshPose(n,m,a).drivenAngle;
      // Transform the driver's polygon to the follower's coordinates,
      // using a shared module of two and radii n and m.
      for (const [x,y] of points) {
        const u = n * (x*Math.cos(a) - y*Math.sin(a)) - n - m;
        const v = n * (x*Math.sin(a) + y*Math.cos(a));
        const radius = Math.hypot(u,v) / m;
        if (radius > 1 + 1.88/m) continue;
        const tooth = (Math.atan2(v,u) - b) * m;
        const offset = Math.abs(Math.atan2(Math.sin(tooth),Math.cos(tooth)));
        assert.ok(radius > 1 - 2.4/m && offset > halfToothAngle(m,radius) * m);
        ++samples;
      }
    }
    assert.ok(samples > 0);
  }
});

test("a click inspects the visible entity but a returning camera drag does not", t => {
  const canvas = new EventTarget();
  canvas.getBoundingClientRect = () => ({ left:0,top:0,width:100,height:100 });
  const root = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(40,1,0.1,100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  for (const name of ["pinion","hidden"]) {
    const part = new THREE.Group();
    part.userData.entity = name;
    part.visible = name !== "hidden";
    part.position.z = part.visible ? 0 : 2;
    part.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial()));
    root.add(part);
  }
  root.updateMatrixWorld(true);
  const edits = [];
  const old = globalThis.__studio;
  t.after(() => { if (old === undefined) delete globalThis.__studio; else globalThis.__studio = old; });
  globalThis.__studio = { session: {edit: e => edits.push(e), open: () => edits.push("open")} };
  enableInspection(canvas,{root,camera});
  const emit = (event,x = 50) => canvas.dispatchEvent(Object.assign(new Event(event), {
    button:0,clientX:x,clientY:50,isPrimary:true,
  }));
  emit("pointerdown");
  emit("pointermove",80);
  emit("click");
  emit("pointerdown");
  emit("pointercancel");
  emit("click");
  assert.deepEqual(edits,[]);
  emit("pointerdown");
  emit("click");
  assert.deepEqual(edits,[{op:"set_view",focusEntity:"pinion"},"open"]);
});
