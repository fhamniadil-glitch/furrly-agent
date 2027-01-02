// A black hole seen from far away. The picture follows real light paths, so the
// arch, the shadow and the bright side of the gas come from the physics. The
// beam, the near clock and the explorer are drawn on top, at true distances. The far
// clock stands for one very far away, so its place is not to scale.
import * as THREE from "three";
import { blackHole, CATCH, createStudioStage, lightBeam, lightPath } from "../../src/studio/engine-a.ts";

const SIZE = 0.465, REACH = 8, SLICE = 0.4, BELOW = -6;
export const TILT = [0.13, 0.98, 0.0];
const skin = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05, ...more }); m.userData.lockColor = true; return m; };
const add = (group, geometry, material, [x, y, z] = [0, 0, 0]) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); group.add(m); return m; };

/** A clock face that turns to the viewer. */
function buildClock(rim) {
  const clock = new THREE.Group(), ink = skin(0x20242c), face = skin(0xf6f1e4, { emissive: 0xf6f1e4, emissiveIntensity: 0.12, roughness: 0.8 });
  add(clock, new THREE.CylinderGeometry(0.4, 0.4, 0.05, 48).rotateX(Math.PI / 2), face);
  add(clock, new THREE.TorusGeometry(0.41, 0.045, 14, 60), skin(rim, { metalness: 0.55, roughness: 0.28, emissive: rim, emissiveIntensity: 0.18 }));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * Math.PI, m = add(clock, new THREE.BoxGeometry(i % 3 ? 0.012 : 0.026, i % 3 ? 0.04 : 0.07, 0.01), ink, [0.33 * Math.sin(a), 0.33 * Math.cos(a), 0.032]); m.rotation.z = -a; }
  const hand = (length, width, z, material) => { const pivot = new THREE.Group(); add(pivot, new THREE.BoxGeometry(width, length, 0.012), material, [0, length / 2 - 0.04, z]); clock.add(pivot); return pivot; };
  const hour = hand(0.21, 0.036, 0.04, ink), minute = hand(0.31, 0.022, 0.054, skin(0xd2452d, { emissive: 0xd2452d, emissiveIntensity: 0.3 }));
  add(clock, new THREE.SphereGeometry(0.03, 14, 10), ink, [0, 0, 0.06]);
  return { clock, set(hours) { minute.rotation.z = -hours * 2 * Math.PI; hour.rotation.z = (-hours * 2 * Math.PI) / 12; } };
}

/** A person in a space suit, feet down, one unit tall. */
function buildExplorer() {
  const body = new THREE.Group(), suit = skin(0xf1f3f6, { roughness: 0.6, emissive: 0xf1f3f6, emissiveIntensity: 0.1 }), dark = skin(0x4a5262), orange = skin(0xf0762f, { emissive: 0xf0762f, emissiveIntensity: 0.15 });
  const limb = (a, b, r, material = suit) => { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), m = add(body, new THREE.CapsuleGeometry(r, p.distanceTo(q), 6, 14), material, p.clone().add(q).multiplyScalar(0.5).toArray()); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize()); };
  limb([0, -0.02, 0], [0, 0.14, 0], 0.125);
  limb([-0.07, -0.42, 0.01], [-0.06, -0.14, 0], 0.056); limb([0.07, -0.42, 0.01], [0.06, -0.14, 0], 0.056);
  limb([-0.075, -0.47, 0.03], [-0.075, -0.47, 0.055], 0.05, dark); limb([0.075, -0.47, 0.03], [0.075, -0.47, 0.055], 0.05, dark);
  limb([-0.15, 0.17, 0], [-0.24, -0.04, 0.03], 0.043); limb([0.15, 0.17, 0], [0.26, 0.3, 0.03], 0.043);
  add(body, new THREE.SphereGeometry(0.135, 26, 20), suit, [0, 0.37, 0]);
  add(body, new THREE.SphereGeometry(0.108, 26, 20).scale(1, 0.82, 0.7), skin(0xe6a63a, { metalness: 0.7, roughness: 0.18 }), [0, 0.375, 0.065]);
  add(body, new THREE.BoxGeometry(0.21, 0.25, 0.09), dark, [0, 0.1, -0.13]);
  add(body, new THREE.BoxGeometry(0.11, 0.07, 0.03), orange, [0, 0.1, 0.12]);
  return body;
}

/** The pull apart that starts to stretch the drawn explorer, as a power of ten. */
const STRETCHES = 4.6;

/** Falls feet first, again and again. `pull` is how hard feet and head are pulled apart at the edge.
 *  Someone it does not stretch there crosses the edge whole, and the ball inside the edge hides them. */
export function buildFall() {
  const body = buildExplorer(), holder = new THREE.Group(), away = new THREE.Vector3(-0.88, 0.46, 0.1).normalize();
  holder.add(body);
  // Drawn before the explorer. It leaves only its depth, so the dark patch still shows.
  const within = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), new THREE.MeshBasicMaterial({ colorWrite: false }));
  within.renderOrder = -50;
  let r = 6;
  return {
    holder, within,
    update(dt, size, pull, center) {
      const whole = pull < 10 ** STRETCHES;
      r -= (dt * 1.9) / Math.sqrt(Math.max(1, r) / 3);
      if (r < (whole ? -0.8 : 0.75)) r = 6.4;
      const here = pull / Math.max(1, r) ** 3, long = 1 + 2.6 * Math.min(1, Math.max(0, (Math.log10(Math.max(here, 1e-9)) - STRETCHES) / 2.6)) ** 1.3;
      const shown = Math.min(1, whole ? 1 : Math.max(0.001, (r - 0.8) / 0.5), (6.4 - r) * 2 + 0.001);
      holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), away);
      const tall = 0.82 * (0.3 + (0.7 * size) / SIZE);
      body.scale.set(tall / Math.sqrt(long), tall * long, tall / Math.sqrt(long)).multiplyScalar(shown);
      holder.position.copy(away).multiplyScalar(r * size + 0.46 * tall * long * shown).add(center);
      within.visible = whole;
      within.position.copy(center);
      within.scale.setScalar(size);
    },
  };
}

/** Where the light from the far side of the gas reaches the viewer. Bent light brings it over the top as an arch.
 *  Straight light leaves it on the flat ring, behind the hole. In between, the first bit of bending lifts it the most. */
export function farGas(hole, bend, camera) {
  const flat = camera.getWorldDirection(new THREE.Vector3()).projectOnPlane(new THREE.Vector3(...TILT).normalize()).normalize();
  const center = hole.onScreen(0, 0, camera), size = hole.onScreen(0, 1, camera).distanceTo(center);
  return flat.multiplyScalar(5 * size).add(center).lerp(hole.onScreen(0.4, 3.75, camera), 1 - (1 - bend) ** 3);
}

export function mount(canvas, ctx = {}) {
  let night = ctx.theme !== "light";
  const stage = createStudioStage(canvas, {
    theme: night ? "dark" : "light", frustumSize: 6.7, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: {
      hero: { position: [0, 2.35, 13], target: [0, 0.05, 0], zoom: 1 },
      front: { position: [0, 0.01, 13], target: [0, 0, 0], zoom: 1 },
      versus: { position: [0, 2.35 + BELOW / 2 - 0.15, 13], target: [0, BELOW / 2 - 0.15, 0], zoom: 0.42 },
    },
  });
  const camera = stage.camera, hole = blackHole({ axis: TILT }), giant = blackHole({ axis: TILT });
  stage.root.add(hole.mesh, giant.mesh);
  giant.mesh.visible = false;
  const spot = () => new THREE.Group(), near = buildClock(0xf09a37), far = buildClock(0xc6ced9), fall = buildFall(), fall2 = buildFall();
  const beam = lightBeam({ color: 0xffb43b, width: 0.075, glow: 1.5, pulses: 5, points: 260 }), others = [];
  for (const aim of [-5.8, -4.3, -3.2, -2.3, -1.1, 1.1, 2.3, 3.2, 4.3, 5.8]) { const b = lightBeam({ color: 0x7d9cd6, width: 0.017, glow: 0.35, points: 240 }); b.draw(lightPath(aim, REACH).points); others.push(b.mesh); }
  const straight = lightBeam({ color: 0x8b93a3, width: 0.014, glow: 0.2, points: 2 });
  const holder = spot();
  holder.add(beam.mesh);
  // How big the dark patch was at 10 Suns, for when the hole shrinks.
  const before = new THREE.Group(), dash = skin(0x8f99ab, { emissive: 0x8f99ab, emissiveIntensity: 0.5 });
  for (let i = 0; i < 40; i++) { const a = (i / 40) * 2 * Math.PI, m = add(before, new THREE.BoxGeometry(0.014, 0.11, 0.01), dash, [CATCH * SIZE * Math.cos(a), CATCH * SIZE * Math.sin(a), 0]); m.rotation.z = a; }
  stage.root.add(before);
  const parts = { edge: spot(), disk: spot(), arch: spot(), shadow: spot(), beam: holder, beams: new THREE.Group(), near_clock: near.clock, far_clock: far.clock, explorer: fall.holder, giant: spot() };
  parts.disk.add(hole.extent);
  parts.beams.add(...others, straight.mesh); parts.giant.add(fall2.holder, fall2.within, giant.extent);
  const look = { edge: [[0, 0, 0], "cobalt"], disk: [[0, 0, 0], "ember"], arch: [[0, 0, 0], "cobalt"], shadow: [[0, 0, 0], "ember"], beam: [[0, 0, 0], "gold"], beams: [[-6, 4.3, 0], "cobalt"], near_clock: [[-0.3, 0.3, 0], "gold"], far_clock: [[0.3, 0.3, 0], "cobalt"], explorer: [[0, 0.3, 0], "ember"], giant: [[0, 0, 0], "cobalt"] };
  for (const [id, [anchor, accent]] of Object.entries(look)) stage.registerPart(id, parts[id], { anchor, accent });
  const show = (id, on) => { parts[id].userData.hiddenBySim = !on; };
  let focus = [], hours = 0, nearHours = 0, size = SIZE, aim = 5, nearAt = 2, bent = 1;
  const place = (id, lens, across, up) => parts[id].position.copy(lens.onScreen(across, up, camera));
  return {
    engineKind: "A",
    getRegisteredIds: () => stage.getRegisteredIds(),
    getCameraPresets: () => stage.getCameraPresets(),
    setFocus: (ids, accents) => { focus = ids ?? []; stage.setFocus(ids ?? null, accents || undefined); },
    setReveal: (ids) => stage.setReveal(ids ?? null),
    setCamera: (preset, zoom) => stage.goToCamera(preset || "hero", zoom),
    resetCamera: () => stage.resetCamera(),
    setTheme: (theme) => { night = theme === "dark"; stage.setTheme(night ? "dark" : "light"); },
    resize: () => stage.resize(),
    getCalloutPos: (id) => stage.projectAnchor(id),
    update(dt, sim = {}) {
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016, view = sim.view ?? 0, two = sim.giant > 0, light = view === 1 && !two;
      const ease = (from, to, rate = 5) => (step > 0 ? from + (to - from) * (1 - Math.exp(-step * rate)) : to);
      size = ease(size, light ? SLICE : (SIZE * (sim.massSuns ?? 10)) / 10);
      const clocks = !light && !two && (view === 4 || (sim.clockR ?? 2) !== 2), falling = two || (!light && view === 5) || (sim.massSuns ?? 10) !== 10;
      const marks = { farSide: focus.includes("arch") ? 1 : 0, edgeMark: light ? 0.6 : view === 3 || clocks || falling || focus.includes("edge") ? 1 : 0, shadowMark: focus.includes("shadow") || view === 3 ? 1 : 0 };
      const gas = light ? 0 : ((sim.gasPct ?? 100) / 100) * (clocks ? 0.8 : 1), bend = light ? 0 : (sim.bendPct ?? 100) / 100;
      hole.update(step, { size, bend, gas, night, camera, ...marks, rival: two ? [0, BELOW, 0] : null });
      giant.mesh.visible = two;
      if (two) giant.update(step, { size: SIZE, center: [0, BELOW, 0], bend: 1, gas: 1, night, camera, edgeMark: 1, rival: [0, 0, 0] });
      place("edge", hole, 0.71, -0.71); place("shadow", hole, -1.84, 1.84); place("disk", hole, 5.7, -1.0); place("giant", giant, -1.84, 1.84);
      // The light bends and straightens at the pace of the picture, and the label goes with it.
      bent = ease(bent, bend, 4.5);
      parts.arch.position.copy(farGas(hole, bent, camera));
      // The beam and the thin beams around it live in one flat slice through the middle.
      aim = ease(aim, sim.aimX ?? 5, 7);
      for (const id of ["beam", "beams"]) { show(id, light); parts[id].scale.setScalar(SLICE); }
      if (light) {
        const { points } = lightPath(aim, REACH), middle = points[Math.floor(points.length * 0.42)] ?? [0, aim];
        beam.draw(points, step);
        straight.draw(lightPath(aim, REACH, false).points);
        // The part sits at a point on the beam, so its label follows the light.
        holder.position.set(middle[0], middle[1], 0).multiplyScalar(SLICE); beam.mesh.position.set(-middle[0], -middle[1], 0);
      }
      nearAt = ease(nearAt, sim.clockR ?? 2);
      // Both clocks start together. The near one then keeps what it has counted, and only its pace changes.
      if (!clocks) hours = nearHours = 0;
      hours += step * 0.22; nearHours += step * 0.22 * Math.sqrt(1 - 1 / Math.max(1.0001, nearAt));
      far.set(hours); near.set(nearHours);
      show("near_clock", clocks); show("far_clock", clocks); show("explorer", falling); show("giant", two);
      for (const id of ["disk", "arch"]) show(id, two || gas > 0);
      parts.near_clock.position.set(-0.5, 0.866, 0).applyQuaternion(camera.quaternion).multiplyScalar(nearAt * size);
      parts.far_clock.position.set(2.95, 1.55, 0).applyQuaternion(camera.quaternion);
      for (const id of ["near_clock", "far_clock"]) { parts[id].quaternion.copy(camera.quaternion); parts[id].scale.setScalar(id === "near_clock" ? 0.8 : 1); }
      before.visible = !light && (sim.massSuns ?? 10) !== 10;
      before.quaternion.copy(camera.quaternion);
      if (falling) fall.update(step, size, sim.stretchX ?? 2.1e7, new THREE.Vector3());
      if (two) fall2.update(step, SIZE, sim.giantStretchX ?? 1e-4, new THREE.Vector3(0, BELOW, 0).sub(parts.giant.position));
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
