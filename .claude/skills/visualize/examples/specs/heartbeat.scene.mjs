// A heart cut open from the front, so your left is the owner's right side.
// The tissue is one smooth solid. Each chamber shrinks by the volume the model
// gives it, and every blood cell is placed by the volume ahead of it.
import * as THREE from "three";
import {
  baseMount, blendFields, buildTissue, cellStream, createStudioStage, ellipsoidField, grown, rideTissue, squeezeAround, tubeField, weightForVolume, without,
} from "../../src/studio/engine-a.ts";

// Drawn sizes at rest. A ventricle is drawn holding 130 mL and an atrium 80 mL.
const FULL = 130, ATRIUM = 80, SMALL = 0.6;
// How thick the free walls are drawn. The left is about three times the right.
export const LEFT_WALL = 0.37, RIGHT_WALL = 0.123;
const LV = { c: [1.0, -0.72, 0], r: [1.06, 1.62, 1.06], tilt: 15 };
const RV = { c: [-0.62, -0.5, 0], r: [1.42, 1.5, 1.1], tilt: 12 };
const RA = { c: [-2.02, 1.12, 0], r: [0.82, 0.92, 0.85], tilt: 8 };
const LA = { c: [1.58, 1.42, 0], r: [0.92, 0.66, 0.8], tilt: 10 };
const MITRAL = { c: [1.3, 0.62], across: [0.97, 0.22], r: 0.56 };
const TRICUSPID = { c: [-1.42, 0.22], across: [0.86, 0.51], r: 0.6 };
const AORTIC = { c: [0.22, 0.82], across: [0.98, -0.18], r: 0.42 };
const PULMONARY = { c: [-0.62, 0.98], across: [0.99, -0.1], r: 0.36 };

const AORTA = [[0.3, 0.45, 0, 0.42], [0.22, 0.85, 0, 0.44], [0.1, 1.3, 0, 0.46], [0.02, 1.8, 0, 0.42], [0.12, 2.3, 0, 0.4], [0.5, 2.68, -0.06, 0.38], [1.0, 2.7, -0.2, 0.36], [1.4, 2.42, -0.5, 0.34], [1.54, 1.95, -0.9, 0.33]];
const BRANCHES = [[[0.26, 2.6, 0, 0.13], [0.1, 3.6, 0, 0.13]], [[0.64, 2.75, -0.06, 0.12], [0.6, 3.7, -0.06, 0.12]], [[1.0, 2.75, -0.12, 0.12], [1.12, 3.65, -0.12, 0.12]]];
const TOP_VEIN = [[-1.72, 3.5, 0, 0.32], [-1.74, 2.6, 0, 0.33], [-1.85, 1.75, 0, 0.36]];
const LOW_VEIN = [[-2.62, -1.7, -0.12, 0.34], [-2.55, -0.6, -0.06, 0.35], [-2.4, 0.4, 0, 0.38], [-2.3, 0.75, 0, 0.38]];
const LUNG_VEINS = [[[3.12, 1.9, 0, 0.21], [2.7, 1.78, 0, 0.23], [2.1, 1.55, 0, 0.26]], [[3.12, 1.11, 0, 0.21], [2.8, 1.12, 0, 0.23], [2.1, 1.25, 0, 0.26]]];
const OUT_RIGHT = [[-0.72, 0.1, 0, 0.42], [-0.66, 0.6, 0, 0.36], [-0.62, 1.0, 0, 0.36]];
// The lung artery passes in front of the aorta, so it is carved flat and then lifted forward.
const LUNG_ARTERY = [[-0.64, 0.86, 0, 0.36], [-0.56, 1.24, 0, 0.36], [-0.2, 1.68, 0, 0.36], [0.4, 2.02, 0, 0.35], [1.1, 2.2, 0, 0.31], [1.9, 2.42, 0, 0.27], [2.7, 2.62, 0, 0.25]];
// Round the bends of a tube drawn from a few points.
const smooth = (points, steps = 3) => {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "centripetal"), last = points.length - 1;
  return Array.from({ length: last * steps + 1 }, (_, i) => {
    const k = Math.min(last - 1, Math.floor(i / steps)), u = i / steps - k;
    return [...curve.getPoint(i / steps / last).toArray(), points[k][3] + (points[k + 1][3] - points[k][3]) * u];
  });
};
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lift = (x, y) => 0.86 * ease(0.9, 1.5, y) * (1 - 0.45 * ease(0.7, 2.4, x));

const inside = (s, grow = 0) => ellipsoidField(s.c, s.r.map((v) => v + grow), s.tilt);
const leftOuter = blendFields(0.3, inside(LV, LEFT_WALL), ellipsoidField([0.86, 0.12, 0], [1.24, 0.66, 1.1], 4));
const leftHollow = blendFields(0.3, inside(LV), ellipsoidField([0.84, 0.2, 0], [0.98, 0.5, 0.86], 4));
const ripple = (field, by) => (x, y, z) => field(x, y, z) + by * Math.sin(6.1 * x + 1.3 * y) * Math.sin(5.3 * y - 2 * z) * Math.sin(5.7 * z + 1.7 * x);
const rightHollow = without(blendFields(0.2, inside(RV), tubeField(OUT_RIGHT)), leftOuter, 0.12);

// How each region moves as its chamber empties. The tip of the heart stays put and the valves come down to it.
const TIP = [1.42, -2.35, 0];
export function heartMoves() {
  const awayFromLeft = (p) => ease(0, 0.4, leftOuter(p[0], p[1], p[2]));
  const down = (amount) => (p, out) => { out[1] -= amount * ease(-2.6, 0.5, p[1]) * (1 - ease(0.7, 2.3, p[1])); };
  const both = (...all) => (p, out) => { for (const f of all) f(p, out); };
  return [
    both(squeezeAround(LV.c, LV.r, LV.tilt, SMALL, (p) => 1 - 0.75 * ease(0.2, 1.6, p[1])), down(0.34)),
    both(squeezeAround([-0.35, -0.55, 0], RV.r, RV.tilt, SMALL, (p) => awayFromLeft(p) * (1 - 0.8 * ease(0.1, 1.2, p[1]))), down(0.12)),
    squeezeAround(LA.c, LA.r, LA.tilt, SMALL, (p) => 1 - ease(0.7, 0.2, p[1])),
    squeezeAround(RA.c, RA.r, RA.tilt, SMALL, (p) => 1 - 0.7 * ease(0.6, 0.1, p[1])),
  ];
}

const COLORS = { muscle: 0xc98d80, face: 0xe3b3a6, thin: 0xd6a498, aorta: 0xd9a08f, vein: 0x9fb0c8, lungArtery: 0x9fb0c8, valve: 0xf3e6d8, gold: 0xe0a326 };
const skin = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.02, ...more });

function buildHeart(morphs) {
  const veins = blendFields(0.12, tubeField(smooth(TOP_VEIN)), tubeField(smooth(LOW_VEIN))), lungVeins = blendFields(0.1, ...LUNG_VEINS.map(([a, ...rest]) => tubeField([[3.5, a[1] + (a[1] > 1.5 ? 0.12 : 0), 0, 0.21], a, ...rest])));
  const aorta = blendFields(0.08, tubeField(smooth(AORTA)), ...BRANCHES.map((b) => tubeField(b)));
  const papillary = [tubeField([[1.92, -1.5, -0.5, 0.2], [1.62, -0.78, -0.36, 0.12]]), tubeField([[0.72, -1.7, -0.6, 0.2], [0.95, -0.85, -0.4, 0.11]]), tubeField([[-1.7, -1.3, -0.5, 0.17], [-1.42, -0.72, -0.36, 0.1]])];
  const hollow = without(blendFields(0.1, ripple(leftHollow, 0.03), ripple(rightHollow, 0.045), inside(RA), inside(LA), veins, lungVeins, aorta,
    tubeField([[...MITRAL.c, 0, MITRAL.r], [1.24, 0.1, 0, 0.6]]), tubeField([[-1.6, 0.5, 0, 0.6], [...TRICUSPID.c, 0, TRICUSPID.r], [-1.2, -0.2, 0, 0.62]])), blendFields(0.1, ...papillary), 0.1);
  const solid = blendFields(0.22, leftOuter, without(blendFields(0.2, inside(RV, RIGHT_WALL), grown(tubeField(OUT_RIGHT), 0.13)), (x, y) => 1.02 - y), inside(RA, 0.1), inside(LA, 0.11),
    without(grown(veins, 0.1), (x, y) => (x < -2 ? y + 1.5 : 1)), grown(lungVeins, 0.1), grown(aorta, 0.12));
  return buildTissue({
    solid, hollow, min: [-3.4, -2.9, -1.75], max: [3.2, 3.36], cell: 0.056, morphs, fade: 0.3,
    regions: [
      { id: "left_ventricle", near: leftOuter, color: COLORS.muscle },
      { id: "right_ventricle", near: (x, y, z) => blendFields(0.2, inside(RV, RIGHT_WALL), tubeField(OUT_RIGHT))(x, y, z), color: COLORS.muscle },
      { id: "right_atrium", near: inside(RA, 0.1), color: COLORS.thin },
      { id: "left_atrium", near: inside(LA, 0.11), color: COLORS.thin },
      { id: "body_veins", near: (x, y, z) => veins(x, y, z) + 0.05, color: COLORS.vein },
      { id: "lung_veins", near: (x, y, z) => lungVeins(x, y, z) + 0.05, color: COLORS.aorta },
      { id: "aorta", near: (x, y, z) => aorta(x, y, z) - 0.02, color: COLORS.aorta },
    ],
  });
}

/** When the signal crosses both atria, waits, and then runs down the middle and up the sides. Seconds from the spark; the ventricles squeeze at `start`.
 *  At rest `start` is 0.18, so the wait lasts 100 ms. The left atrium is further away, so the signal gets there a little later. */
export const signalLegs = (start) => [[0, 0.25 * start], [0.806 * start, 0.98 * start], [0.866 * start, start + 0.02], [0, 0.4 * start]];

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme === "dark" ? "dark" : "light", frustumSize: 7.6, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: {
      hero: { position: [-1.6, 2.8, 13], target: [0.1, 0.55, -0.4], zoom: 0.94 },
      left: { position: [3.2, 2.2, 12.6], target: [0.2, 0.55, -0.4], zoom: 0.94 },
      valves: { position: [-1.2, 5.6, 11.6], target: [0.05, 0.55, -0.4], zoom: 0.96 },
      walls: { position: [0.3, -1.2, 13], target: [0.1, 0.55, -0.4], zoom: 0.94 },
      versus: { position: [-1, 2.4, 15], target: [3.6, 0.3, -0.4], zoom: 0.62 },
    },
  });
  const morphs = heartMoves(), pieces = buildHeart(morphs), lungTube = tubeField(smooth(LUNG_ARTERY, 4));
  pieces.lung_artery = buildTissue({ solid: grown(lungTube, 0.1), hollow: lungTube, min: [-1.2, 0.95, -0.6], max: [2.65, 3.1], cell: 0.055, morphs, regions: [{ id: "a", near: lungTube, color: COLORS.vein }], warp: (p) => { p[2] += lift(p[0], p[1]); } }).a;
  // The drawn hollow keeps exactly the share of its volume that the model asks for.
  const box = (s) => [s.c.map((v, i) => v - s.r[i] * 1.6), s.c.map((v, i) => v + s.r[i] * 1.6)];
  const solve = [
    weightForVolume(leftHollow, morphs[0], ...box(LV)), weightForVolume(rightHollow, morphs[1], ...box(RV)),
    weightForVolume(inside(LA), morphs[2], ...box(LA)), weightForVolume(inside(RA), morphs[3], ...box(RA)),
  ];
  const own = createHeart(morphs, pieces, solve), other = createHeart(morphs, pieces, solve);
  const labels = {
    left_ventricle: [[2.2, -1.1, 0.1], "ember"], right_ventricle: [[-1.3, -1.72, 0.1], "cobalt"], left_atrium: [[2.1, 0.95, 0.1], "ember"], right_atrium: [[-2.75, 1.4, 0.1], "cobalt"],
    body_veins: [[-2.95, -0.9, 0.1], "cobalt"], lung_veins: [[2.9, 2.0, 0.1], "ember"], aorta: [[-0.36, 2.2, 0.1], "ember"], lung_artery: [[1.7, 2.6, 0.6], "cobalt"],
    inlet_valves: [[1.3, 0.55, 0], "gold"], outlet_valves: [[0.22, 0.95, 0], "gold"], pacemaker: [[-1.42, 1.98, 0.1], "gold"], blue_blood: [[-1.25, -0.6, 0], "cobalt"], red_blood: [[1.4, -0.6, 0], "ember"],
  };
  for (const [id, [anchor, accent]] of Object.entries(labels)) stage.registerPart(id, own.parts[id], { anchor, accent });
  const second = new THREE.Group();
  second.name = "part_athlete_heart";
  for (const part of Object.values(other.parts)) second.add(part);
  // The parts above belong to the first heart. This one is a single part, drawn at the same scale.
  stage.registerPart("athlete_heart", second, { anchor: [0.5, 3.2, 0.1], accent: "gold" });
  let beside = 0;
  return {
    engineKind: "A",
    getRegisteredIds: () => stage.getRegisteredIds(),
    getCameraPresets: () => stage.getCameraPresets(),
    setFocus: (ids, accents) => stage.setFocus(ids ?? null, accents || undefined),
    setReveal: (ids) => stage.setReveal(ids ?? null),
    setCamera: (preset, zoom) => stage.goToCamera(preset || "hero", zoom),
    resetCamera: () => stage.resetCamera(),
    setTheme: (theme) => stage.setTheme(theme === "dark" ? "dark" : "light"),
    resize: () => stage.resize(),
    getCalloutPos: (id) => stage.projectAnchor(id),
    update(dt, sim = {}) {
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016, slow = step * (sim.playbackPct ?? 35) / 100;
      own.update(slow, { rate: sim.beatsPerMin ?? 75, squeeze: (sim.squeezeMs ?? 270) / 1000, full: sim.fullMl ?? 130, kept: sim.leftMl ?? 60, leak: (sim.leakPct ?? 0) / 100 });
      const on = sim.athlete > 0 ? 1 : 0;
      beside += Math.abs(on - beside) < 2e-3 ? on - beside : (on - beside) * (step > 0 ? 1 - Math.exp(-step * 3.4) : 1);
      second.userData.hiddenBySim = beside < 0.01;
      second.position.x = 7.5 + 8 * (1 - beside);
      if (beside >= 0.01) {
        // Everything about this heart is larger by the same factor, so its drawing holds more.
        const size = (sim.athleteFullMl ?? 217) / FULL;
        second.scale.setScalar(Math.cbrt(size));
        other.update(slow, { rate: sim.athleteBpm ?? 45, squeeze: (sim.athleteSqueezeMs ?? 350) / 1000, full: FULL, kept: (sim.athleteLeftMl ?? 100) / size, leak: 0 });
      }
      stage.render(step);
    },
  };
}

export function createHeart(morphs, pieces, solve) {
  const meshes = [];
  const group = (name) => { const g = new THREE.Group(); g.name = "part_" + name; return g; };
  const solid = (parent, geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
    if (geometry.morphAttributes.position) meshes.push(mesh);
    return mesh;
  };
  const parts = {};
  for (const [id, piece] of Object.entries(pieces)) {
    const g = parts[id] = group(id);
    solid(g, piece.wall, skin(0xffffff, { vertexColors: true }));
    // Paler where the knife went through, so the thickness of each wall reads at once.
    const face = piece.face.clone(), tint = face.attributes.color;
    for (let i = 0; i < tint.array.length; i++) tint.array[i] += (0.96 - tint.array[i]) * 0.42;
    solid(g, face, skin(0xffffff, { vertexColors: true, roughness: 0.5 }));
  }

  // Weights of the four squeezes now, and a point carried along by them.
  const weights = [0, 0, 0, 0], moved = [0, 0, 0], single = [0, 0, 0];
  const carry = (p) => {
    moved[0] = moved[1] = moved[2] = 0;
    for (let i = 0; i < 4; i++) {
      single[0] = single[1] = single[2] = 0;
      morphs[i](p, single);
      for (let a = 0; a < 3; a++) moved[a] += single[a] * weights[i];
    }
    for (let a = 0; a < 3; a++) p[a] += moved[a];
  };

  function valve(ring, flow, { length, dip, lifted = false }) {
    const U = 14, V = 8, count = 2 * (U + 1) * (V + 1), g = new THREE.BufferGeometry(), at = new Float32Array(count * 3), index = [];
    for (let s = 0; s < 2; s++) for (let u = 0; u < U; u++) for (let v = 0; v < V; v++) {
      const a = s * (U + 1) * (V + 1) + u * (V + 1) + v, b = a + V + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
    g.setIndex(index);
    g.setAttribute("position", new THREE.BufferAttribute(at, 3));
    const mesh = new THREE.Mesh(g, skin(COLORS.valve, { side: THREE.DoubleSide, roughness: 0.5 }));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const p = [0, 0, 0], tips = [];
    return { mesh, tips, update(open) {
      tips.length = 0;
      let n = 0;
      for (const side of [-1, 1]) for (let u = 0; u <= U; u++) {
        const a = (u / U) * Math.PI * 0.5, hx = side * ring.r * Math.cos(a), hz = -ring.r * Math.sin(a);
        for (let v = 0; v <= V; v++) {
          const t = v / V;
          // Shut: the leaflets meet in the middle and belly back against the pressure. Open: they hang along the flow.
          const sx = hx * (1 - t), sf = dip * t - 0.42 * ring.r * Math.sin(Math.PI * t) * (1 - 0.4 * t), ox = hx * (1 - 0.16 * t), of = length * t;
          const x = sx + (ox - sx) * open, f = sf + (of - sf) * open;
          p[0] = ring.c[0] + ring.across[0] * x + flow[0] * f;
          p[1] = ring.c[1] + ring.across[1] * x + flow[1] * f;
          p[2] = hz * (1 - 0.1 * t);
          carry(p);
          if (lifted) p[2] += lift(p[0], p[1]);
          at[n++] = p[0]; at[n++] = p[1]; at[n++] = p[2];
          if (v === V && (u === 1 || u === 6 || u === 11)) tips.push([side, p[0], p[1], p[2]]);
        }
      }
      g.attributes.position.needsUpdate = true;
      g.computeVertexNormals();
    } };
  }
  const mitral = valve(MITRAL, [-0.18, -0.98], { length: 0.72, dip: 0.2 }), tricuspid = valve(TRICUSPID, [0.42, -0.9], { length: 0.72, dip: 0.2 });
  const aortic = valve(AORTIC, [-0.15, 0.99], { length: 0.42, dip: 0.16 }), pulmonary = valve(PULMONARY, [0.12, 0.99], { length: 0.36, dip: 0.14, lifted: true });
  parts.inlet_valves = group("inlet_valves");
  parts.outlet_valves = group("outlet_valves");
  // Fine cords hold the inlet valves from below, so pressure cannot turn them inside out.
  const cords = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6), skin(COLORS.valve), 12);
  cords.frustumCulled = false;
  parts.inlet_valves.add(mitral.mesh, tricuspid.mesh, cords);
  parts.outlet_valves.add(aortic.mesh, pulmonary.mesh);
  const anchors = { mitral: { "-1": [0.95, -0.8, -0.36], 1: [1.62, -0.74, -0.32] }, tricuspid: { "-1": [-1.46, -0.68, -0.32], 1: [-1.38, -0.68, -0.32] } };
  const from = new THREE.Vector3(), to = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), turn = new THREE.Quaternion(), stretch = new THREE.Vector3(), pose = new THREE.Matrix4();
  function drawCords() {
    let n = 0;
    for (const [name, v] of [["mitral", mitral], ["tricuspid", tricuspid]]) for (const [side, x, y, z] of v.tips) {
      const foot = [...anchors[name][side]];
      carry(foot);
      from.set(x, y, z); to.set(...foot).sub(from);
      const length = to.length();
      cords.setMatrixAt(n++, pose.compose(from.addScaledVector(to, 0.5), turn.setFromUnitVectors(up, to.divideScalar(length)), stretch.set(1, length, 1)));
    }
    cords.instanceMatrix.needsUpdate = true;
  }

  // The heart's own wiring, drawn on the cut face.
  const front = (points) => points.map(([x, y, z = 0.05]) => new THREE.Vector3(x, y, z));
  const WIRE = [
    front([[-1.42, 1.98], [-1.22, 1.62], [-1.16, 1.2], [-0.98, 0.86], [-0.7, 0.62], [-0.42, 0.42]]),
    front([[-0.42, 0.42], [-0.3, 0.0], [-0.26, -0.6], [-0.1, -1.3], [0.25, -1.95], [0.9, -2.46], [1.6, -2.4], [2.1, -1.8], [2.3, -1.0], [2.25, -0.3]]),
    front([[-0.02, -1.5], [-0.4, -1.92], [-1.2, -1.85], [-1.85, -1.2], [-2.1, -0.5]]),
    // The branch to the left atrium leaves near the top and passes behind the aorta.
    front([[-1.42, 1.98], [-1.22, 1.62], [-1.12, 1.26, -0.02], [-0.6, 1.2, -0.6], [0.1, 1.36, -0.68], [0.72, 1.5], [1.2, 1.62], [1.72, 1.5]]),
  ].map((points) => new THREE.CatmullRomCurve3(points, false, "centripetal"));
  parts.pacemaker = group("pacemaker");
  const gold = skin(COLORS.gold, { roughness: 0.35 });
  for (const wire of WIRE) solid(parts.pacemaker, rideTissue(new THREE.TubeGeometry(wire, 60, 0.026, 8), morphs), gold);
  for (const [x, y, r] of [[-1.42, 1.98, 0.12], [-0.42, 0.42, 0.09]]) solid(parts.pacemaker, rideTissue(new THREE.SphereGeometry(r, 20, 14).translate(x, y, 0.04), morphs), gold);
  const spark = new THREE.MeshBasicMaterial({ color: 0xffd34d, toneMapped: false });
  const sparks = WIRE.map(() => { const s = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), spark); s.visible = false; parts.pacemaker.add(s); return s; });

  const right = cellStream({ perCell: 0.55, capacity: 420, color: 0x3f63b8, size: 0.085, sections: [
    { volume: 30, points: [[-1.72, 3.3, -0.02, 0.28], [-1.74, 2.6, -0.02, 0.28], [-1.85, 1.95, -0.02, 0.34]] },
    { volume: 60, points: [[-1.85, 1.95, -0.02, 0.34], [-2.1, 1.35, -0.02, 0.68], [-1.85, 0.8, -0.02, 0.62], [-1.42, 0.22, -0.02, 0.5]] },
    { volume: 130, points: [[-1.42, 0.22, -0.02, 0.5], [-1.3, -0.45, -0.02, 0.62], [-1.2, -1.15, -0.02, 0.5], [-0.85, -1.3, -0.02, 0.38], [-0.8, -0.6, -0.02, 0.42], [-0.72, 0.2, -0.02, 0.36], [-0.63, 0.92, -0.02, 0.32]] },
    { volume: 50, points: LUNG_ARTERY.map(([x, y, , r]) => [x, y, -0.02, r * 0.84]) },
  ] });
  const lowVein = cellStream({ perCell: 0.55, capacity: 60, color: 0x3f63b8, size: 0.085, sections: [{ volume: 34, points: [[-2.62, -1.4, -0.12, 0.34], ...LOW_VEIN.slice(1)].map(([x, y, z, r]) => [x, y, z - 0.02, r * 0.84]) }] });
  const left = cellStream({ perCell: 0.55, capacity: 420, color: 0xc8322b, backColor: 0xf0b400, size: 0.085, sections: [
    { volume: 16, points: LUNG_VEINS[0].map(([x, y, z, r]) => [x, y, z - 0.02, r * 0.82]) },
    { volume: 60, points: [[2.1, 1.55, -0.02, 0.24], [1.75, 1.5, -0.02, 0.55], [1.4, 1.2, -0.02, 0.52], [1.3, 0.62, -0.02, 0.46]] },
    { volume: 130, points: [[1.3, 0.62, -0.02, 0.46], [1.42, -0.2, -0.02, 0.56], [1.5, -1.2, -0.02, 0.48], [1.28, -1.85, -0.02, 0.34], [0.95, -1.3, -0.02, 0.44], [0.6, -0.4, -0.02, 0.46], [0.3, 0.35, -0.02, 0.4], [0.22, 0.82, -0.02, 0.38]] },
    { volume: 66, points: AORTA.slice(1).map(([x, y, z, r]) => [x, y, z - 0.02, r * 0.86]) },
  ] });
  const secondVein = cellStream({ perCell: 0.55, capacity: 40, color: 0xc8322b, size: 0.085, sections: [{ volume: 16, points: LUNG_VEINS[1].map(([x, y, z, r]) => [x, y, z - 0.02, r * 0.82]) }] });
  parts.blue_blood = group("blue_blood");
  parts.blue_blood.add(right.mesh, lowVein.mesh);
  parts.red_blood = group("red_blood");
  parts.red_blood.add(left.mesh, secondVein.mesh);

  let clock = 0, seconds = 0, last = null;
  return {
    parts,
    // slow: seconds of heart time to move on. Volumes in millilitres, times in seconds.
    update(slow, { rate, squeeze, full, kept, leak }) {
      const cycle = 60 / rate, rest = cycle - squeeze;
      seconds += slow;
      clock = (clock + slow / cycle) % 1;
      const t = clock * cycle, kick = Math.min(0.1, rest * 0.25), start = Math.min(0.18, rest * 0.34), shut = squeeze * 0.18, relax = Math.min(0.07, rest * 0.14);
      const stroke = full - kept, topUp = 0.25 * stroke;
      // Volume of a ventricle through one beat, in seconds from the spark.
      let volume, filling = 0, pumping = 0;
      if (t < start) { volume = full - topUp * (1 - ease(start * 0.3, start * 0.3 + kick, t)); filling = 0.55 + 0.45 * ease(0, kick, t) - ease(start - 0.03, start, t); }
      else if (t < start + shut) volume = full;
      else if (t < start + squeeze) { const u = (t - start - shut) / (squeeze - shut); volume = full - stroke * (1 - (1 - u) ** 1.7) * ease(-0.12, 0.2, u); volume = Math.max(kept, volume); pumping = ease(0, 0.12, u) * (1 - ease(0.9, 1, u)); }
      else if (t < start + squeeze + relax) volume = kept;
      else { const u = (t - start - squeeze - relax) / (cycle - start - squeeze - relax); volume = kept + (stroke - topUp) * (1 - Math.exp(-4 * u)) / (1 - Math.exp(-4)); filling = ease(0, 0.12, u) * (1 - 0.45 * ease(0.3, 0.8, u)); }
      // The drawn cells start as one full ventricle, so the first change has to begin there too.
      last ??= { volume: FULL, atrium: [ATRIUM * 0.75, ATRIUM * 0.75] };
      const gained = volume - last.volume, share = slow / cycle;
      last.volume = volume;
      // Right side first, then the left, which may leak backwards while it pumps.
      [right, left].forEach((stream, side) => {
        const back = side && gained < 0 ? -gained * leak : 0, through = gained > 0 ? gained : -back, outflow = gained < 0 ? -gained - back : 0;
        const returned = share * (stroke * (side ? 1 - leak : 1) + 1.5 * (52 - last.atrium[side]));
        last.atrium[side] += returned - through;
        const half = returned / 2;
        stream.advance([returned, returned, through, outflow, outflow]);
        (side ? secondVein : lowVein).advance([half, half]);
      });
      weights[0] = solve[0](volume / FULL);
      weights[1] = solve[1](volume / FULL);
      weights[2] = solve[2](last.atrium[1] / ATRIUM);
      weights[3] = solve[3](last.atrium[0] / ATRIUM);
      for (const m of meshes) for (let i = 0; i < 4; i++) m.morphTargetInfluences[i] = weights[i];
      mitral.update(Math.max(filling, leak > 0 ? 0.12 + 0.4 * leak : 0));
      tricuspid.update(Math.max(0, filling));
      aortic.update(pumping);
      pulmonary.update(pumping);
      drawCords();
      const carried = (p) => carry(p);
      // Without a leak nothing goes back, so no cell stays yellow.
      if (!leak) left.clearMarks();
      right.place(seconds, (p) => { carry(p); const h = lift(p[0], p[1]); if (p[0] > -1.1 && p[1] > 0.88) p[2] += h; });
      lowVein.place(seconds + 9, carried);
      left.place(seconds + 4, carried);
      secondVein.place(seconds + 7, carried);
      // The signal: across both atria, a pause, then down the middle and up both sides.
      const legs = signalLegs(start), leaves = legs[1][0];
      legs.forEach(([a, b], i) => {
        // The first spark swells where it waits, until the way down opens.
        const u = (t - a) / (b - a), s = sparks[i], wait = i ? 0 : ease(b, b + 0.02, t);
        s.visible = u >= 0 && (i ? u <= 1 : t < leaves);
        if (!s.visible) return;
        s.scale.setScalar(1 + 0.6 * wait);
        const p = WIRE[i].getPoint(Math.min(1, u)).toArray();
        carry(p);
        s.position.set(p[0], p[1], p[2] + 0.02);
      });
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
