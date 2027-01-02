// A speaker, the air and an ear, cut open along the middle. One metre is drawn
// as 1.3 units, so waves, distance and timing share one scale. The speaker and
// the ear are drawn larger, and movement is exaggerated.
import * as THREE from "three";
import { blendFields, buildTissue, createStudioStage, cutRevolve, ellipsoidField, grown, liveCurve, medium, tubeField, waveSource, without } from "../../src/studio/engine-a.ts";

const METRE = 1.3, EAR = 0.86, REACH = 4.35 * METRE, HALF = 1.3;
const skin = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.02, side: THREE.DoubleSide, ...more });
const box = (material, [x0, x1], [y0, y1], [z0, z1]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const add = (group, geometry, material) => { const m = new THREE.Mesh(geometry, material); m.castShadow = m.receiveShadow = true; group.add(m); return m; };

function buildSpeaker() {
  const body = new THREE.Group(), cone = new THREE.Group();
  const wood = skin(0xb98d62, { roughness: 0.7 }), steel = skin(0x8b929c, { metalness: 0.45, roughness: 0.38 }), dark = skin(0x3b4048, { metalness: 0.2 });
  const back = -1.72, front = -0.12, t = 0.12;
  body.add(box(wood, [back, back + t], [-HALF, HALF], [-1.3, 0]), box(wood, [back + t, front], [HALF - t, HALF], [-1.3, 0]), box(wood, [back + t, front], [-HALF, -HALF + t], [-1.3, 0]));
  // The front board has a round hole for the cone.
  const board = new THREE.Shape([[1.3, HALF], [0, HALF], [0, 0.98]].map(([x, y]) => new THREE.Vector2(x, y)));
  board.absarc(0, 0, 0.98, Math.PI / 2, -Math.PI / 2, true);
  board.lineTo(0, -HALF); board.lineTo(1.3, -HALF);
  add(body, new THREE.ExtrudeGeometry(board, { depth: t, bevelEnabled: false, curveSegments: 40 }).rotateY(Math.PI / 2).translate(front, 0, 0), wood);
  // Frame, magnet and the iron that carries its field to the coil.
  add(body, cutRevolve([[-0.13, 1.06], [-0.05, 1.06], [-0.05, 0.96], [-0.16, 0.92], [-0.86, 0.5], [-0.93, 0.5], [-0.93, 0.56], [-0.88, 0.57], [-0.2, 0.98]]), dark);
  add(body, cutRevolve([[-1.24, 0.31], [-1.24, 0.66], [-1.0, 0.66], [-1.0, 0.31]]), skin(0x4b5563, { roughness: 0.45 }));
  add(body, cutRevolve([[-1.0, 0.27], [-1.0, 0.6], [-0.92, 0.6], [-0.92, 0.27]]), steel);
  add(body, cutRevolve([[-1.34, 0.001], [-1.34, 0.6], [-1.24, 0.6], [-1.24, 0.19], [-0.9, 0.19], [-0.9, 0.001]]), steel);
  // What moves: the coil, its tube, the cone, the soft edge and the cap.
  add(cone, cutRevolve([[-1.08, 0.215], [-1.08, 0.255], [-0.88, 0.255], [-0.88, 0.215]]), skin(0xc77b30, { metalness: 0.5, roughness: 0.35 }));
  add(cone, cutRevolve([[-1.08, 0.2], [-1.08, 0.216], [-0.62, 0.216], [-0.62, 0.2]]), skin(0xe6e2d8));
  add(cone, cutRevolve([[-0.66, 0.2], [-0.62, 0.17], [-0.12, 0.84], [-0.14, 0.88]]), skin(0x5d6b84, { roughness: 0.75 }));
  const roll = [], thick = 0.022;
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (i / 10); roll.push([-0.12 + (0.075 + thick) * Math.sin(a), 0.92 - (0.07 + thick) * Math.cos(a)]); }
  for (let i = 10; i >= 0; i--) { const a = Math.PI * (i / 10); roll.push([-0.12 + 0.075 * Math.sin(a), 0.92 - 0.07 * Math.cos(a)]); }
  add(cone, cutRevolve(roll), dark);
  const cap = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * 1.2; cap.push([-0.76 + 0.36 * Math.cos(a), 0.345 * Math.sin(a) + 0.001]); }
  for (let i = 8; i >= 0; i--) { const a = (i / 8) * 1.2; cap.push([-0.79 + 0.36 * Math.cos(a), 0.325 * Math.sin(a) + 0.001]); }
  add(cone, cutRevolve(cap), skin(0x46536b, { roughness: 0.6 }));
  return { body, cone };
}

// The ear, from the outer ear on the left to the inner ear on the right. The canal opens at x = 0.
const CANAL = [[-0.3, 0, 0, 0.44], [0.12, 0, 0, 0.27], [0.45, 0.05, 0, 0.17], [0.85, 0.02, 0, 0.17], [1.2, -0.02, 0, 0.29]];
let earGeometry;
function earPieces() {
  if (earGeometry) return earGeometry;
  const canal = tubeField(CANAL), cavity = ellipsoidField([1.52, 0.1, 0], [0.32, 0.44, 0.36]), stretch = (f) => (x, y, z) => f(x, y, z * 0.55);
  const flap = blendFields(0.1, stretch(tubeField([[0.42, 0.34, 0, 0.17], [0.0, 0.58, 0, 0.13], [-0.2, 0.92, 0, 0.12], [-0.08, 1.22, 0, 0.12], [0.16, 1.26, 0, 0.1]])), stretch(tubeField([[0.42, -0.34, 0, 0.18], [0.04, -0.52, 0, 0.15], [-0.1, -0.86, 0, 0.17], [0.02, -1.1, 0, 0.14]])));
  const rounded = (x, y, z) => { const q = [Math.abs(x - 1.5) - 1.02, Math.abs(y) - 1.12, Math.abs(z + 0.2) - 0.72]; return Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0) - 0.16; };
  const hollow = blendFields(0.04, canal, cavity);
  const pieces = buildTissue({
    solid: without(blendFields(0.16, rounded, flap), (x, y, z) => canal(x, y, z) - 0.0), hollow, min: [-0.6, -1.5, -1.2], max: [2.8, 1.5], cell: 0.05, fade: 0.12,
    regions: [{ id: "skin", near: (x, y) => x - 0.92 + 0.12 * Math.sin(y * 4), color: 0xe2ae97 }, { id: "bone", near: (x, y) => 0.92 - x - 0.12 * Math.sin(y * 4), color: 0xeaddc4 }],
  });
  earGeometry = pieces;
  return pieces;
}
function buildEar() {
  const pieces = earPieces(), outer = new THREE.Group(), drum = new THREE.Group(), bones = new THREE.Group(), inner = new THREE.Group();
  for (const p of Object.values(pieces)) { add(outer, p.wall, skin(0xffffff, { vertexColors: true })); add(outer, p.face, skin(0xffffff, { vertexColors: true, roughness: 0.75 })); }
  // A thin skin across the end of the canal, bulging a little inwards.
  add(drum, cutRevolve([[0.15, 0.001], [0, 0.3], [0.045, 0.315], [0.205, 0.001]]), skin(0xe2703f, { roughness: 0.4 }));
  drum.position.set(1.2, 0.0, 0); drum.rotation.z = -0.12;
  const ivory = skin(0xf7f0df, { roughness: 0.4 });
  const rod = (points, r) => add(bones, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 20, r, 10), ivory);
  const ball = ([x, y, z], r) => add(bones, new THREE.SphereGeometry(r, 18, 14).translate(x, y, z), ivory);
  rod([[1.27, -0.06, -0.02], [1.33, 0.1, -0.02], [1.4, 0.3, -0.02]], 0.035); ball([1.41, 0.32, -0.02], 0.085);
  ball([1.53, 0.31, -0.02], 0.08); rod([[1.53, 0.31, -0.02], [1.6, 0.16, -0.02], [1.63, 0.03, -0.02]], 0.034);
  rod([[1.63, 0.03, -0.02], [1.74, 0.07, -0.02], [1.84, 0.03, -0.02]], 0.022); rod([[1.63, 0.03, -0.02], [1.74, -0.03, -0.02], [1.84, -0.01, -0.02]], 0.022); ball([1.85, 0.01, -0.02], 0.05);
  // The snail of the inner ear, set into the bone.
  const turn = [];
  for (let i = 0; i <= 90; i++) { const u = i / 90, a = 2.6 - u * 2 * Math.PI * 2.4, r = 0.36 * (1 - 0.82 * u); turn.push(new THREE.Vector3(2.2 + r * Math.cos(a), -0.18 + r * Math.sin(a), 0.03 + 0.12 * u)); }
  const spiral = new THREE.CatmullRomCurve3(turn), coil = new THREE.TubeGeometry(spiral, 200, 0.085, 12), p = coil.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i <= 200; i++) { const c = spiral.getPointAt(i / 200), k = 1 - 0.55 * (i / 200); for (let j = 0; j <= 12; j++) { const n = i * 13 + j; v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k).add(c); p.setXYZ(n, v.x, v.y, v.z); } }
  coil.computeVertexNormals();
  const lilac = skin(0x9a86c8, { roughness: 0.42 });
  add(inner, coil, lilac);
  add(inner, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[1.87, 0.01, 0], [1.9, 0.02, 0.02], [1.92, 0.0, 0.03]].map((q) => new THREE.Vector3(...q))), 8, 0.075, 12), lilac);
  return { outer, drum, bones, inner };
}

const ROOM = 0.13, fade = (d) => 1 / (0.75 + (0.25 * d) / METRE);
/** How far the cone moves. A long wave would need more room than the speaker has, so there only loudness changes it. */
function coneTravel(push, frequency, airSpeed) {
  return Math.min((fade(0) * push * airSpeed * METRE) / Math.max(0.01, frequency) / (2 * Math.PI), ROOM * Math.sqrt(push / 0.9));
}

export function buildLane(color, squeezed, thin, slowest) {
  // Both waves leave together. One moves the balls as far as the cone, the other says how hard they are squeezed.
  const speaker = buildSpeaker(), ear = buildEar(), moves = waveSource(REACH, slowest), squeezes = waveSource(REACH, slowest);
  const source = { at(d) { const w = squeezes.at(d); w.shift = moves.at(d).shift; return w; } };
  const air = medium({ count: 9000, min: [0, -HALF, -1.25], max: [REACH, HALF, 0.02], size: 0.03, color, squeezed, thin });
  let near = 0;
  return {
    speaker, ear, air, source,
    update(dt, { frequency, speed, airSpeed, push, distance, present }) {
      const wave = (speed * METRE) / Math.max(0.01, frequency) / (2 * Math.PI);
      squeezes.advance(dt, { frequency, speed: speed * METRE, amplitude: push * wave });
      // The same cone moves water no further than air.
      moves.advance(dt, { frequency, speed: speed * METRE, amplitude: coneTravel(push, frequency, airSpeed) / fade(0) });
      const x = distance * METRE;
      near += (x - near) * (near ? Math.min(1, dt * 5) : 1);
      air.follow(source, { fade, present, hide: (px, y, z) => {
        const u = (px - near) / EAR; y /= EAR; z /= EAR;
        if (u < -0.35) return false;
        if (u > 1.18) return true;
        const r = u < 0.12 ? 0.3 - 0.35 * u : 0.14;
        return u > 0.02 && Math.abs(y - 0.02) > r || u > 0.02 && z < -r || u <= 0.02 && Math.abs(y) > 0.42 && Math.abs(y) < 1.36 && z > -0.5;
      } });
      const limit = (v, most) => most * Math.tanh(v / most);
      speaker.cone.position.x = source.at(0).shift * fade(0);
      for (const part of Object.values(ear)) { part.position.x = near + (part === ear.drum ? 1.17 * EAR : 0); part.scale.setScalar(EAR); }
      // With no air the cone still shakes, but nothing carries that to the ear.
      const beat = limit(source.at(near + 1.2).shift * fade(near) * 0.6 * present, 0.07);
      ear.drum.position.x += beat;
      ear.bones.position.x += beat * 0.8;
      return near;
    },
  };
}

export function mount(canvas, ctx = {}) {
  const dark = ctx.theme === "dark";
  const stage = createStudioStage(canvas, {
    theme: dark ? "dark" : "light", frustumSize: 6.7, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: {
      hero: { position: [0.7, 3.2, 13], target: [2.0, 0.15, -0.4], zoom: 1 },
      speaker: { position: [3.6, 2.8, 12.6], target: [2.0, 0.15, -0.4], zoom: 1 },
      ear: { position: [2.4, 2.2, 13], target: [3.4, 0.1, -0.3], zoom: 1.75 },
      versus: { position: [0.8, 3.4, 15], target: [2.0, -1.6, -0.4], zoom: 0.76 },
    },
  });
  const group = (id, ...children) => { const g = new THREE.Group(); g.name = "part_" + id; g.add(...children); return g; };
  const main = buildLane(0x9db4cc, 0x1f4fc4, 0xeef2f6, 0.4), water = buildLane(0x7cc4cf, 0x0b6f8c, 0xeaf6f7, 1.8);
  // One grain of air to follow, with a mark at the place it rocks about.
  const gold = skin(0xe0a326, { roughness: 0.3 }), dots = [0.75, 1.0, 1.25].map((m, i) => {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(i === 1 ? 0.105 : 0.075, 22, 16), gold), post = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.42, 0.014), skin(0x9a6d10));
    dot.position.set(m * METRE, 0.62, 0.16); post.position.set(m * METRE, 0.62, 0.1);
    dot.castShadow = true;
    return { dot, post, x: m * METRE };
  });
  const pressure = liveCurve(REACH, 0x1f4fc4, 0.05), calm = new THREE.Mesh(new THREE.BoxGeometry(REACH, 0.012, 0.012), skin(0x8a8f98));
  const curve = group("pressure", pressure.mesh, calm);
  pressure.mesh.position.y = calm.position.y = 1.9;
  calm.position.x = REACH / 2;
  // One wave, measured along the floor beside a scale with a tick every half metre.
  const ink = skin(dark ? 0xd7dbe2 : 0x3a3f47), ruler = new THREE.Group(), bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.045, 0.045), skin(0xd2452d)), ends = [0, 1].map(() => new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.22, 0.045), bar.material));
  ruler.add(box(ink, [0, REACH], [-1.62, -1.605], [0, 0.02]));
  for (let i = 0; i <= 8; i++) ruler.add(box(ink, [i * 0.5 * METRE - 0.008, i * 0.5 * METRE + 0.008], [i % 2 ? -1.68 : -1.74, -1.61], [0, 0.02]));
  const wave = group("one_wave", ruler, bar, ...ends);
  bar.position.y = -1.5; for (const e of ends) e.position.y = -1.5;
  const parts = {
    speaker: group("speaker", main.speaker.body), cone: group("cone", main.speaker.cone), air: group("air", main.air.mesh),
    tracer: group("tracer", ...dots.flatMap((d) => [d.dot, d.post])), pressure: curve, one_wave: wave,
    outer_ear: main.ear.outer, eardrum: main.ear.drum, ear_bones: main.ear.bones, inner_ear: main.ear.inner,
    water: group("water", water.speaker.body, water.speaker.cone, water.air.mesh, ...Object.values(water.ear)),
  };
  parts.water.position.y = -3.55;
  const labels = {
    speaker: [[-1.5, 1.32, 0], "ember"], cone: [[-0.3, 0.62, 0.02], "ember"], air: [[1.0, -1.05, 0.05], "cobalt"], tracer: [[METRE, 0.72, 0.2], "gold"], pressure: [[2.2, 2.05, 0], "cobalt"], one_wave: [[0.35, -1.5, 0.05], "ember"],
    outer_ear: [[-0.18, 0.95, 0], "ember"], eardrum: [[0.02, 0.3, 0], "gold"], ear_bones: [[1.48, 0.36, 0], "gold"], inner_ear: [[2.2, -0.18, 0.1], "cobalt"], water: [[-1.5, 1.32, 0], "cobalt"],
  };
  for (const [id, [anchor, accent]] of Object.entries(labels)) stage.registerPart(id, parts[id], { anchor, accent });
  const paint = (night) => { pressure.mesh.material.color.set(night ? 0x6d9bff : 0x1f4fc4); ink.color.set(night ? 0xd7dbe2 : 0x3a3f47); };
  paint(dark);
  let one = 0;
  const still = parts.water.userData;
  still.hiddenBySim = true;
  return {
    engineKind: "A",
    getRegisteredIds: () => stage.getRegisteredIds(),
    getCameraPresets: () => stage.getCameraPresets(),
    setFocus: (ids, accents) => stage.setFocus(ids ?? null, accents || undefined),
    setReveal: (ids) => stage.setReveal(ids ?? null),
    setCamera: (preset, zoom) => stage.goToCamera(preset || "hero", zoom),
    resetCamera: () => stage.resetCamera(),
    setTheme: (theme) => { paint(theme === "dark"); stage.setTheme(theme === "dark" ? "dark" : "light"); },
    resize: () => stage.resize(),
    getCalloutPos: (id) => stage.projectAnchor(id),
    update(dt, sim = {}) {
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016, slow = sim.slowX ?? 400, pitch = sim.pitchHz ?? 440, speed = sim.airSpeed ?? 343;
      const distance = sim.distanceM ?? 2, present = (sim.airPct ?? 100) / 100, push = 0.3 + (0.6 * ((sim.loudnessDb ?? 60) - 40)) / 50;
      const near = main.update(step, { frequency: pitch / slow, speed: speed / slow, airSpeed: speed / slow, push, distance, present });
      for (const d of dots) {
        d.dot.position.x = d.x + main.source.at(d.x).shift;
        d.dot.visible = d.post.visible = present > 0.05 && d.x < near - 0.35;
      }
      // Nothing is drawn past the head, where this sound does not go.
      const heard = (x) => 1 - Math.min(1, Math.max(0, (x - near - 0.8) / 0.3));
      parts.air.userData.hiddenBySim = parts.one_wave.userData.hiddenBySim = present === 0;
      pressure.draw((x) => heard(x) * present * 0.36 * Math.max(-1.1, Math.min(1.1, main.source.at(x).squeeze / (0.75 + (0.25 * x) / METRE))));
      const long = Math.min(REACH, (sim.airWaveM ?? speed / pitch) * METRE);
      one += (long - one) * (one && step > 0 ? 1 - Math.exp(-step * 6) : 1);
      bar.scale.x = one; bar.position.x = one / 2; ends[1].position.x = one;
      const wet = sim.water > 0;
      still.hiddenBySim = !wet;
      if (wet) water.update(step, { frequency: pitch / slow, speed: (sim.waterSpeedNow ?? 1480) / slow, airSpeed: speed / slow, push, distance, present: 1 });
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
