// A short piece of zip lying flat, with the front of the slider made clear. The
// two rows follow one curve that the slider sets, so the teeth, the cloth, the
// walls and the wedge always fit each other. One unit is about 4.2 mm.
import * as THREE from "three";
import { cloth, createStudioStage } from "../../src/studio/engine-a.ts";

// EDGE is from the middle to the tape, and REACH is how long a tooth is.
export const EDGE = 0.34, REACH = 0.56;
const PITCH = 0.6, MM = 0.24, START = -6, END = 6.6, MOUTH = 0.66, SPREAD = 0.2, CLOTH = 2.0, BUTTONS = 7.4;
const skin = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.05, ...more }); m.userData.lockColor = m.userData.glows = true; return m; };
const add = (group, geometry, material, [x, y, z] = [0, 0, 0]) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; group.add(m); return m; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * How far each row stands from the middle at `x`, for a slider at `at`. Closed
 * behind the slider, then along its walls, then spreading as loose cloth.
 */
export function rowShape({ at, slope, slack = 0, lost = null }) {
  const long = MOUTH / slope;
  const wall = (u) => slope * (Math.sqrt(u * u + 0.02) - Math.sqrt(0.02)), mouth = wall(long), leave = (slope * long) / Math.sqrt(long * long + 0.02);
  const offset = (x) => {
    const u = x - at, past = u - long;
    // Past the slider the cloth carries on in the same direction, then eases off. It never jumps.
    let f = u <= 0 ? 0 : past < 0 ? wall(u) : mouth + SPREAD * past - 0.012 * past ** 2 + (leave - SPREAD) * 0.3 * (1 - Math.exp(-past / 0.3));
    // Rows that were never locked drift apart again behind the slider.
    if (slack) f = Math.max(f, slack * (0.55 + 0.45 * Math.min(1, Math.max(0, -u) / 1.6)) * (1 + 0.16 * Math.sin(x * 1.9)));
    if (lost !== null) f += 0.1 * Math.exp(-(((x - lost) / 0.5) ** 2));
    return f;
  };
  // Cloth is stiff, so away from the teeth it follows the bends more gently.
  const eased = (x, reach) => { let sum = 0; for (let i = -4; i <= 4; i++) sum += offset(x + (i / 4) * reach) * (5 - Math.abs(i)); return sum / 25; };
  return { long, offset, eased, slopeAt: (x) => (offset(x + 0.01) - offset(x - 0.01)) / 0.02 };
}

/** Walk along the row, so teeth keep their spacing when it bends. */
function placeTeeth(shape, count, first) {
  const out = []; let x = START + first;
  for (let i = 0; i < count; i++) {
    const m = shape.slopeAt(x), z = shape.offset(x);
    out.push({ x, z, turn: Math.atan(m) });
    let left = PITCH;
    while (left > 1e-6) { const ds = Math.min(0.06, left); x += ds / Math.hypot(1, shape.slopeAt(x)); left -= ds; }
  }
  return out;
}

/** A narrow neck with a wider head, a nib on top and rounded corners. */
function toothGeometry() {
  const s = new THREE.Shape(), n = 0.1, h = 0.15, a = REACH - 0.2, t = REACH;
  s.moveTo(-0.17, -0.12); s.lineTo(0.17, -0.12); s.lineTo(0.17, 0.05); s.quadraticCurveTo(n, 0.07, n, 0.14);
  s.lineTo(n, a - 0.05); s.quadraticCurveTo(n, a, h, a + 0.02); s.lineTo(h, t - 0.06); s.quadraticCurveTo(h, t, h - 0.06, t);
  s.lineTo(-h + 0.06, t); s.quadraticCurveTo(-h, t, -h, t - 0.06); s.lineTo(-h, a + 0.02); s.quadraticCurveTo(-n, a, -n, a - 0.05); s.lineTo(-n, 0.14); s.quadraticCurveTo(-n, 0.07, -0.17, 0.05);
  // Lying flat, reaching towards -z.
  return new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 5 }).rotateX(-Math.PI / 2).translate(0, -0.1, 0);
}

/** A strip between two curves in the ground plane, `low` to `high`. */
function strip(inner, outer, x0, x1, low, high) {
  const s = new THREE.Shape(), n = 28, xs = Array.from({ length: n + 1 }, (_, i) => x0 + ((x1 - x0) * i) / n);
  xs.forEach((x, i) => s[i ? "lineTo" : "moveTo"](x, inner(x))); [...xs].reverse().forEach((x) => s.lineTo(x, outer(x)));
  return new THREE.ExtrudeGeometry(s, { depth: high - low, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 }).rotateX(Math.PI / 2).translate(0, high, 0);
}

function buildZip() {
  const steel = skin(0xb9c0c9, { metalness: 0.75, roughness: 0.26 }), count = Math.floor((END - START) / PITCH), last = count * 2;
  const rows = [new THREE.Group(), new THREE.Group()], teeth = rows.map((g, i) => {
    const m = new THREE.InstancedMesh(toothGeometry(), skin(i ? 0xd9a441 : 0xe7c069, { metalness: 0.55, roughness: 0.32 }), count);
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; g.add(m); return m;
  });
  const fabric = new THREE.Group(), sheets = [0, 1].map(() => { const tape = cloth({ along: 90, across: 4, color: 0x222c40, thread: 0x35435e, repeat: [60, 3], thickness: 0.05 }), denim = cloth({ along: 90, across: 10, color: 0x35517f, thread: 0x8fa9cf, repeat: [40, 7], thickness: 0.1 }); fabric.add(tape.mesh, denim.mesh); return { tape, denim }; });
  const stitchMaterial = skin(0xe0a24a, { roughness: 0.7 }), stitches = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.022, 0.13, 3, 6).rotateZ(Math.PI / 2), stitchMaterial, 200);
  stitches.frustumCulled = false; fabric.add(stitches);
  const slider = new THREE.Group(), walls = new THREE.Group(), wedge = new THREE.Group(), tab = new THREE.Group();
  const wallSkin = steel, wedgeSkin = skin(0xf0762f, { metalness: 0.35, roughness: 0.32 }), clear = skin(0xdfe8f0, { transparent: true, opacity: 0.2, roughness: 0.08, metalness: 0.2, depthWrite: false });
  const pin = { x: 0, z: 0, wedge: 0 };
  let built = "", place = new THREE.Matrix4(), turn = new THREE.Matrix4(), shape = null;
  // The slider is rebuilt only when its angle or its wear changes.
  const rebuild = (slope, loose) => {
    const key = slope.toFixed(3) + loose.toFixed(2); if (key === built) return; built = key;
    for (const g of [slider, walls, wedge]) for (const c of [...g.children]) { if (c.userData.keep) continue; g.remove(c); c.geometry.dispose(); }
    const { long, offset } = rowShape({ at: 0, slope }), tail = -1.5, inner = (x) => offset(x) + EDGE + 0.03 + loose, outer = (x) => inner(x) + 0.17;
    for (const s of [-1, 1]) for (const [lo, hi] of [[0.05, 0.24], [-0.24, -0.05]]) add(walls, strip((x) => s * inner(x), (x) => s * outer(x), tail, long, lo, hi), wallSkin);
    // The group starts at a point on the far wall, so a label pinned to it rides along when the slope changes.
    pin.x = 0.7 * long; pin.z = -(inner(pin.x) + outer(pin.x)) / 2;
    for (const c of walls.children) c.position.set(-pin.x, 0, -pin.z);
    const whole = (lo, hi, m) => add(slider, strip((x) => -outer(x), outer, tail, long, lo, hi), m);
    whole(-0.32, -0.25, steel); const lid = whole(0.25, 0.31, clear); lid.castShadow = false; lid.renderOrder = 5; lid.userData.isGlass = true;
    // The wedge fills the space between the tips of the two rows.
    const half = (x) => Math.max(0.004, offset(x) + EDGE - REACH - 0.045);
    let x0 = 0; while (offset(x0) + EDGE - REACH - 0.045 < 0.004 && x0 < long) x0 += 0.01;
    add(wedge, strip((x) => -half(x), half, x0, long + 0.05, -0.25, 0.33), wedgeSkin);
    pin.wedge = x0 + 0.7 * (long - x0);
    for (const c of wedge.children) c.position.x -= pin.wedge;
  };
  const ring = add(tab, new THREE.TorusGeometry(0.17, 0.045, 12, 32), steel, [0, 0.42, 0]);
  const pull = new THREE.Shape(); pull.absarc(0, 0, 0.22, Math.PI / 2, 1.5 * Math.PI); pull.lineTo(1.5, -0.3); pull.absarc(1.5, 0, 0.3, -Math.PI / 2, Math.PI / 2); pull.lineTo(0, 0.22);
  const eye = new THREE.Path(); eye.absarc(0.02, 0, 0.1, 0, 2 * Math.PI, true); pull.holes.push(eye);
  const handle = add(tab, new THREE.ExtrudeGeometry(pull, { depth: 0.07, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }).rotateX(-Math.PI / 2), steel, [0.08, 0.46, 0]);
  handle.rotation.z = 0.1;
  // It rests to one side, so the wedge stays in view.
  tab.rotation.y = -2.2;
  const arrows = new THREE.Group(), arrowSkin = skin(0xf0762f, { emissive: 0xf0762f, emissiveIntensity: 0.3 }), shafts = [];
  for (const s of [-1, 1]) for (const x of [-4.6, -2.6, -0.6]) { const g = new THREE.Group(); const rod = add(g, new THREE.CylinderGeometry(0.05, 0.05, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5), arrowSkin), tip = add(g, new THREE.ConeGeometry(0.14, 0.32, 20).rotateX(Math.PI / 2), arrowSkin); g.position.set(x, 0.18, s * 1.25); g.rotation.y = s < 0 ? Math.PI : 0; arrows.add(g); shafts.push({ rod, tip }); }
  // The push of the walls on each row, at right angles to the slope.
  const push = new THREE.Group(), pushSkin = skin(0x2f6bff, { emissive: 0x2f6bff, emissiveIntensity: 0.35 }), pushes = [];
  for (const s of [-1, 1]) for (const along of [0.3, 0.75]) { const g = new THREE.Group(), rod = add(g, new THREE.CylinderGeometry(0.055, 0.055, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5), pushSkin), tip = add(g, new THREE.ConeGeometry(0.15, 0.3, 20).rotateX(-Math.PI / 2).translate(0, 0, 0.15), pushSkin); rod.position.z = 0.26; push.add(g); pushes.push({ g, rod, s, along }); }
  return { rows, fabric, slider, walls, wedge, tab, arrows, push, set({ at, slope, slack, loose, lost, tug, force, from, to, wide }) {
    rebuild(slope, loose);
    push.position.x = at;
    for (const { g, rod, s, along } of pushes) {
      const { long, offset } = rowShape({ at: 0, slope }), x = along * long;
      g.position.set(x, 0.34, s * (offset(x) + EDGE + 0.12)); g.rotation.y = s > 0 ? -Math.atan(slope) : Math.PI + Math.atan(slope);
      rod.scale.z = Math.max(0.02, force * 0.11);
    }
    // The missing tooth sits in the closed part, near the left.
    const gone = 5, hole = lost ? START + gone * PITCH : null;
    shape = rowShape({ at, slope, slack, lost: hole });
    wedge.position.x = at + pin.wedge; walls.position.set(at + pin.x, 0, pin.z);
    tab.position.x = -1.05;
    teeth.forEach((m, r) => {
      const s = r ? 1 : -1;
      placeTeeth(shape, count, r ? PITCH / 2 : 0).forEach((t, i) => {
        const size = (lost && r === 1 && i === gone) || t.x < from + 0.2 || t.x > to - 0.2 ? 0.0001 : 1;
        // Local -z points to the middle for the near row, and is mirrored for the far one.
        place.makeRotationY(-s * t.turn + (r ? 0 : Math.PI)).setPosition(t.x, 0, s * (t.z + EDGE));
        m.setMatrixAt(i, place.multiply(turn.makeScale(size, size, size)));
      });
      m.instanceMatrix.needsUpdate = true;
      const lay = (near, far, high) => (u, v, out) => {
        const x = from + u * (to - from), w = near + v * (far - near), reach = 0.06 + 0.75 * clamp(w, 0, 2), m2 = (shape.eased(x + 0.05, reach) - shape.eased(x - 0.05, reach)) / 0.1, c = 1 / Math.hypot(1, m2), z = shape.eased(x, reach) + EDGE;
        const strain = tug * 0.12 * clamp((w - 0.3) / 2, 0, 1);
        out.set(x - m2 * c * w * 0.55, high + 0.05 * Math.sin(x * 0.9 + r * 2) * clamp((w - 0.9) / 1.4, 0, 1) * (1 - tug), s * (z + c * w + strain));
        // Mirror one side, so both face up.
        if (!r) out.z = -(z + c * w + strain);
      };
      sheets[r].tape.lay(lay(-0.1, 0.95, 0)); sheets[r].denim.lay(lay(0.72, wide, 0.07));
      // The weave keeps its size when the piece is cut shorter.
      for (const s2 of [sheets[r].tape, sheets[r].denim]) for (const map of [s2.mesh.material.map, s2.mesh.material.bumpMap]) map?.repeat.set((to - from) / (END - START), 1);
      const at2 = lay(0.86, 0.86, 0.14), p = new THREE.Vector3(), q = new THREE.Vector3();
      const seam = lay(1.06, 1.06, 0.14), long = to - from;
      for (let i = 0; i < 100; i++) {
        const x = START + ((i % 50) + 0.5) * 0.255, u = (x - from) / long, on = u > 0.01 && u < 0.99 ? 1 : 0.0001, line = i < 50 ? at2 : seam;
        line(u, 0, p); line(u + 0.02, 0, q);
        stitches.setMatrixAt(r * 100 + i, place.makeRotationY(-Math.atan2(q.z - p.z, q.x - p.x)).setPosition(p).multiply(turn.makeScale(on, on, on)));
      }
    });
    stitches.instanceMatrix.needsUpdate = true;
    for (const { rod, tip } of shafts) { const long = 0.3 + 0.9 * tug; rod.scale.z = long; tip.position.z = long + 0.14; }
    return shape;
  } };
}

/** The same two edges held by buttons. Between them the cloth is free to gape. */
function buildButtons() {
  const group = new THREE.Group(), denim = { along: 90, across: 10, color: 0x35517f, thread: 0x8fa9cf, repeat: [40, 7], thickness: 0.1 };
  const far = cloth(denim), near = cloth({ ...denim, color: 0x3d5b8c }), xs = [-4.5, 0.3, 5.1], buttons = new THREE.Group();
  for (const x of xs) {
    const b = new THREE.Group(), face = skin(0xc98b4a, { metalness: 0.5, roughness: 0.3 });
    add(b, new THREE.CylinderGeometry(0.4, 0.42, 0.1, 40), face, [0, 0.27, 0]); add(b, new THREE.TorusGeometry(0.34, 0.05, 12, 40).rotateX(Math.PI / 2), face, [0, 0.32, 0]);
    for (const [i, j] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) add(b, new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), skin(0x3a2a1a), [i * 0.1, 0.33, j * 0.1]);
    b.position.x = x; buttons.add(b);
  }
  group.add(far.mesh, near.mesh, buttons);
  return { group, set(tug) {
    const gape = (x) => tug * 1.15 * Math.sin((Math.PI * (x + 4.5)) / 4.8) ** 2;
    far.lay((u, v, out) => { const x = START - 0.35 + u * (END - START + 0.7); out.set(x, 0, -(-0.45 + gape(x) * (1 - 0.6 * v) + v * 2.4)); });
    near.lay((u, v, out) => { const x = START - 0.35 + u * (END - START + 0.7); out.set(x, 0.13, -0.45 + gape(x) * (1 - 0.6 * v) + v * 2.4); });
  } };
}

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme === "dark" ? "dark" : "light", frustumSize: 8.8, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: {
      hero: { position: [-1.4, 13, 9.5], target: [0.2, 0, 0.1], zoom: 1 },
      slider: { position: [-0.6, 13, 7.5], target: [0.7, 0, 0], zoom: 1.35 },
      teeth: { position: [-4.2, 11, 8.5], target: [-3.8, 0, 0], zoom: 1.6 },
      versus: { position: [-1.4, 15, 11 + BUTTONS / 2], target: [0.2, 0, BUTTONS / 2], zoom: 0.62 },
    },
  });
  const zip = buildZip(), pair = buildButtons();
  pair.group.position.z = BUTTONS;
  const parts = { upper_teeth: zip.rows[0], lower_teeth: zip.rows[1], walls: zip.walls, wedge: zip.wedge, slider: new THREE.Group(), cloth: zip.fabric, pull: zip.arrows, buttons: pair.group };
  parts.slider.add(zip.slider, zip.tab);
  stage.root.add(zip.push);
  const anchors = { upper_teeth: [[-3.0, 0.15, 0.1], "gold"], lower_teeth: [[-5.1, 0.15, -0.1], "gold"], walls: [[0, 0.25, 0], "cobalt"], wedge: [[0, 0.35, 0], "ember"], slider: [[-1.4, 0.3, -0.45], "slate"], cloth: [[-3.4, 0.2, 1.9], "cobalt"], pull: [[-2.6, 0.2, -2.3], "ember"], buttons: [[-4, 0.4, 0.3], "gold"] };
  for (const [id, [anchor, accent]] of Object.entries(anchors)) stage.registerPart(id, parts[id], { anchor, accent: accent === "slate" ? "cobalt" : accent });
  const show = (id, on) => { parts[id].userData.hiddenBySim = !on; };
  let at = null, slack = 0, tug = 0, angle = null, force = null, cut = null;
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
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016, k = step > 0 ? 1 - Math.exp(-step * 5) : 1, ease = (now, to) => now === null ? to : Math.abs(to - now) < 1e-4 ? to : now + (to - now) * k;
      const goal = START + ((sim.closedMm ?? 24) * MM);
      at = ease(at, goal); angle = ease(angle, sim.wallDeg ?? 25); slack = ease(slack, sim.worn > 0 ? 0.42 : 0); tug = ease(tug, clamp((sim.tugN ?? 0) / 100, 0, 1));
      force = ease(force, sim.rowPushN ?? 5.4); zip.push.visible = (sim.view === 2 || sim.view === 4) && !(sim.buttons > 0);
      // Close views show a shorter piece, cut off on both sides.
      // It is long enough for the gentlest slope, so it stays in frame when the slope changes.
      const near = { from: at - 2.2, to: at + 4.1, wide: 1.35 }, piece = [{ from: START - 0.35, to: END + 0.35, wide: CLOTH }, near, near, { from: START - 0.35, to: -1.4, wide: 1.35 }, near][sim.view ?? 0];
      cut = cut ? Object.fromEntries(Object.entries(piece).map(([key, to]) => [key, ease(cut[key], to)])) : piece;
      zip.set({ ...cut, force, at, slope: Math.tan((angle * Math.PI) / 180), slack, loose: slack * 0.45, lost: sim.lost > 0, tug });
      parts.slider.position.x = at;
      const two = sim.buttons > 0;
      show("pull", tug > 0.02 && !two); show("buttons", two);
      for (const id of ["slider", "walls", "wedge"]) show(id, sim.view !== 3);
      // To compare slopes, leave only the teeth and the slider.
      show("cloth", sim.view !== 4);
      if (two) pair.set(Math.max(tug, 0.75));
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
