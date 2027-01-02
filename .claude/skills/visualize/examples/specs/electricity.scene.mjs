// A battery, a switch and a bulb on a board, joined in one loop. One wire is
// also drawn cut open and enlarged, to show what moves inside it. Electrons are
// drawn far larger and faster than life.
import * as THREE from "three";
import { chargeFlow, conductor, createStudioStage, wirePath } from "../../src/studio/engine-a.ts";

const CHARGE = 0x4aa3ff, FRONT = 1.45, BACK = -1.35, LEFT = -4.05, RIGHT = 3.25, WIRE = 0.1, SECOND = 6.3, SPACING = 0.23;
const skin = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05, ...more }); m.userData.lockColor = m.userData.glows = true; return m; };
const add = (group, geometry, material, [x, y, z] = [0, 0, 0]) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; group.add(m); return m; };
const slab = (w, h, d, r) => { const s = new THREE.Shape(), x = w / 2 - r, z = d / 2 - r; s.absarc(x, z, r, 0, Math.PI / 2); s.absarc(-x, z, r, Math.PI / 2, Math.PI); s.absarc(-x, -z, r, Math.PI, 1.5 * Math.PI); s.absarc(x, -z, r, 1.5 * Math.PI, 2 * Math.PI); return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 12 }).rotateX(-Math.PI / 2); };
const brass = () => skin(0xc9a24a, { metalness: 0.75, roughness: 0.3 }), copper = () => skin(0xc56f3c, { metalness: 0.6, roughness: 0.35 });

/** Four places for cells. An empty place is bridged by a bar. */
function buildBattery() {
  const group = new THREE.Group(), cells = [];
  add(group, slab(4.35, 0.1, 0.78, 0.1), skin(0x2a2f38), [0, 0.02, 0]);
  for (let i = 0; i < 4; i++) {
    const cell = new THREE.Group(), bar = new THREE.Group(), x = 1.56 - i * 1.04, lie = (g) => g.rotateZ(-Math.PI / 2);
    add(cell, lie(new THREE.CylinderGeometry(0.29, 0.29, 0.62, 40)), skin(0x2f6b4f, { roughness: 0.35 }), [-0.16, 0, 0]);
    add(cell, lie(new THREE.CylinderGeometry(0.291, 0.291, 0.3, 40)), skin(0xd98a34, { metalness: 0.45, roughness: 0.3 }), [0.3, 0, 0]);
    add(cell, lie(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 40)), skin(0xc8ccd2, { metalness: 0.8, roughness: 0.25 }), [0.46, 0, 0]);
    add(cell, lie(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 24)), skin(0xd8dbe0, { metalness: 0.8, roughness: 0.22 }), [0.49, 0, 0]);
    const plus = skin(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.25 });
    add(cell, new THREE.BoxGeometry(0.16, 0.012, 0.04), plus, [0.3, 0.292, 0]); add(cell, new THREE.BoxGeometry(0.04, 0.012, 0.16), plus, [0.3, 0.292, 0]); add(cell, new THREE.BoxGeometry(0.16, 0.012, 0.04), plus, [-0.32, 0.29, 0]);
    add(bar, new THREE.BoxGeometry(1.0, 0.05, 0.16), copper(), [0, -0.16, 0]);
    cell.position.set(x, 0.42, 0); bar.position.set(x, 0.42, 0);
    group.add(cell, bar); cells.push({ cell, bar });
  }
  for (const s of [-1, 1]) add(group, new THREE.BoxGeometry(0.05, 0.42, 0.42), brass(), [s * 2.12, 0.34, 0]);
  let turned = 0;
  return { group, fill(n, flipped, k) {
    cells.forEach(({ cell, bar }, i) => { cell.visible = i < n; bar.visible = i >= n; });
    turned += ((flipped ? Math.PI : 0) - turned) * k;
    // It lifts a little as it swings round, so it clears its neighbours.
    cells[1].cell.rotation.y = turned; cells[1].cell.position.y = 0.42 + 0.7 * Math.sin(turned);
  } };
}

function buildSwitch() {
  const group = new THREE.Group(), lever = new THREE.Group();
  add(group, slab(1.25, 0.09, 0.56, 0.08), skin(0xe9e5da), [0, 0.02, 0]);
  for (const x of [-0.4, 0.4]) { add(group, new THREE.BoxGeometry(0.14, 0.2, 0.05), brass(), [x, 0.2, 0.09]); add(group, new THREE.BoxGeometry(0.14, 0.2, 0.05), brass(), [x, 0.2, -0.09]); }
  add(lever, new THREE.BoxGeometry(1.0, 0.09, 0.05), copper(), [0.4, 0, 0]);
  add(lever, new THREE.CylinderGeometry(0.075, 0.06, 0.3, 24).rotateZ(-Math.PI / 2), skin(0xc93f2b, { roughness: 0.35 }), [1.02, 0, 0]);
  lever.position.set(-0.4, 0.24, 0); group.add(lever);
  let up = 0;
  return { group, set(open, k) { up += ((open ? 1 : 0) - up) * k; lever.rotation.z = up * 0.85; } };
}

/** A glass bulb with a coiled wire inside. `glow` runs from 0 to about 1.6. */
function buildBulb() {
  const group = new THREE.Group(), profile = [[0.2, 0.62], [0.22, 0.8], [0.36, 1.04], [0.5, 1.34], [0.52, 1.6], [0.42, 1.86], [0.24, 2.02], [0.001, 2.07]].map(([r, y]) => new THREE.Vector2(r, y));
  add(group, new THREE.CylinderGeometry(0.36, 0.4, 0.2, 40), skin(0xe9e5da), [0, 0.12, 0]);
  add(group, new THREE.CylinderGeometry(0.21, 0.21, 0.42, 40), skin(0xb9bec6, { metalness: 0.8, roughness: 0.28 }), [0, 0.42, 0]);
  for (let i = 0; i < 4; i++) add(group, new THREE.TorusGeometry(0.215, 0.022, 8, 40).rotateX(Math.PI / 2), skin(0xa4a9b1, { metalness: 0.8, roughness: 0.28 }), [0, 0.3 + i * 0.09, 0]);
  const glass = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(40), 48), skin(0xdfeaf2, { transparent: true, opacity: 0.17, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }));
  glass.userData.isGlass = true; glass.renderOrder = 5; group.add(glass);
  const post = skin(0x8b929c, { metalness: 0.6, roughness: 0.35 });
  const filament = new THREE.Group();
  for (const s of [-1, 1]) { const m = add(filament, new THREE.CylinderGeometry(0.014, 0.014, 0.82, 10), post, [s * 0.15, 1.0, 0]); m.rotation.z = -s * 0.16; }
  const coil = []; for (let i = 0; i <= 160; i++) { const u = i / 160, a = u * 2 * Math.PI * 11; coil.push(new THREE.Vector3(-0.21 + 0.42 * u, 1.4 + 0.1 * Math.sin(Math.PI * u) + 0.042 * Math.cos(a), 0.042 * Math.sin(a))); }
  const wire = skin(0x6b6660, { emissive: 0xffa040, emissiveIntensity: 0, roughness: 0.5 });
  const [left, middle, right] = [[0, 44], [43, 118], [117, 161]].map(([a, b]) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil.slice(a, b)), (b - a) * 2, 0.013, 8), wire));
  // Each end turns about the tip of its own post, so a broken wire hangs down on both sides of the gap.
  for (const [end, tip] of [[left, coil[0]], [right, coil[160]]]) { end.geometry.translate(-tip.x, -tip.y, 0); end.position.set(tip.x, tip.y, 0); }
  filament.add(left, middle, right); group.add(filament);
  const spot = new OffscreenCanvas(128, 128), c = spot.getContext("2d"), fade = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  // Falls off smoothly, so the glow has no visible rim.
  for (let i = 0; i <= 20; i++) { const u = i / 20; fade.addColorStop(u, `rgba(255,${Math.round(214 - 60 * u)},${Math.round(140 - 90 * u)},${(0.62 * Math.exp(-5.5 * u * u) * (1 - u * u)).toFixed(3)})`); }
  c.fillStyle = fade; c.fillRect(0, 0, 128, 128);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(spot), transparent: true, depthWrite: false, blending: THREE.NormalBlending }));
  halo.position.set(0, 1.45, 0); halo.renderOrder = 6; group.add(halo);
  const light = new THREE.PointLight(0xffc070, 0, 7, 1.6); light.position.set(0, 1.45, 0); group.add(light);
  const holder = new THREE.Group(); holder.add(group);
  let now = 0;
  return { group: holder, snap(broken) {
    middle.visible = !broken; left.rotation.z = broken ? -0.55 : 0; right.rotation.z = -left.rotation.z;
    // The dot of a label sits on the wire. It moves up the glass so it does not cover the gap. The bulb stays put.
    holder.position.y = broken ? 0.36 : 0; group.position.y = -holder.position.y;
  }, set(glow, k) {
    now += (glow - now) * k;
    // The stage gives each piece its own copy of the material, so all three are lit.
    for (const { material } of [left, middle, right]) { material.emissiveIntensity = 7 * now; material.emissive.setHSL(0.045 + 0.075 * Math.min(1, now), 1, 0.5 + 0.2 * Math.min(1, now)); }
    halo.scale.setScalar(0.6 + 2.3 * Math.sqrt(now)); halo.material.opacity = Math.min(0.95, now * 1.1); light.intensity = 15 * now;
  } };
}

// Up one side of a bulb, along its glowing wire and down the other. The coil
// always runs left to right, so it faces the camera whichever way the loop runs.
const through = (x, z, along) => {
  const foot = (a) => along === "x" ? [x + a, WIRE, z] : [x, WIRE, z + a], up = (a, y) => [x + a, y, z];
  return [foot(0.32), up(0.1, 0.24), up(0.086, 0.6), up(0.214, 1.4), up(-0.214, 1.4), up(-0.086, 0.6), up(-0.1, 0.24), foot(-0.32)];
};

/** Where two loops share a wire, that wire has the current of both. The electrons run twice as fast there and
 *  leave in turn, one into each branch. Every branch holds a whole number of them, so none is lost or added. */
const forked = (paths, bead) => {
  const [a, b] = paths.map((path) => ({ long: path.getLength(), at: (s) => path.getPoint(s / path.getLength()) }));
  const apart = (from) => { let s = 0; while (from(a, s).distanceTo(from(b, s)) < bead) s += 0.01; return s; };
  const out = apart((p, s) => p.at(s)), home = apart((p, s) => p.at(p.long - s));
  const spacing = (out + home) / 2 / Math.round((out + home) / 2 / SPACING);
  return [a, b].map(({ long }, i) => {
    const alone = long - out - home;
    return { spacing, first: i / 2, runs: [{ length: out, beads: out / 2 / spacing }, { length: alone, beads: Math.round(alone / spacing) }, { length: home, beads: home / 2 / spacing }] };
  });
};

/** kind: "one" bulb, two "chain" bulbs in one loop, or "branch" with a loop for each. */
function buildBoard(kind) {
  const board = new THREE.Group(), wires = new THREE.Group(), charges = new THREE.Group(), flows = [], bulbs = [];
  const battery = buildBattery(), key = buildSwitch();
  add(board, slab(9.1, 0.2, 4.2, 0.28), skin(0x39404b, { roughness: 0.75 }), [-0.3, -0.24, 0]);
  battery.group.position.set(-1.25, 0, BACK); key.group.position.set(-2.4, 0, FRONT);
  // The electrons leave the minus end on the left and come back to the plus end on the right.
  const cells = [[0.95, WIRE, BACK], [0.95, 0.42, BACK], [-3.45, 0.42, BACK], [-3.45, WIRE, BACK]];
  const front = [[LEFT, WIRE, BACK], [LEFT, WIRE, FRONT], [-3.0, WIRE, FRONT], [-2.8, 0.24, FRONT], [-2.0, 0.24, FRONT], [-1.8, WIRE, FRONT]];
  const bulbAt = (x, z) => { const b = buildBulb(); b.group.position.set(x, 0, z); bulbs.push(b); return b; };
  const loops = (...routes) => {
    const paths = routes.map((points) => wirePath(points, 0.22, true)), shared = paths.length > 1 ? forked(paths, 0.124) : [];
    paths.forEach((path, i) => loop(path, shared[i]));
  };
  const loop = (path, shared) => {
    const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 420, 0.082, 12, true), skin(0xbfd6ea, { transparent: true, opacity: 0.15, roughness: 0.15, depthWrite: false }));
    tube.renderOrder = 4; wires.add(tube);
    const flow = chargeFlow(path, { spacing: SPACING, size: 0.062, color: CHARGE, glow: 0.35, wobble: 0.012, ...shared });
    charges.add(flow.mesh); flows.push(flow);
  };
  const main = bulbAt(RIGHT, 0.05), right = [[RIGHT, WIRE, FRONT], ...through(RIGHT, 0.05, "z"), [RIGHT, WIRE, BACK]];
  let short = null;
  if (kind === "chain") { bulbAt(1.2, FRONT); loops([...front, ...through(1.2, FRONT, "x").reverse(), ...right, ...cells]); }
  else if (kind === "branch") { bulbAt(1.55, 0.05); loops([...front, ...right, ...cells], [...front, [1.55, WIRE, FRONT], ...through(1.55, 0.05, "z"), [1.55, WIRE, BACK], ...cells]); }
  else loops([...front, ...right, ...cells]);
  if (kind === "one") {
    short = new THREE.Group();
    const bare = skin(0xb8552a, { metalness: 0.5, roughness: 0.4, emissive: 0xff3a10, emissiveIntensity: 1.4 });
    add(short, new THREE.CylinderGeometry(0.036, 0.036, FRONT - BACK, 20).rotateX(Math.PI / 2), bare, [1.75, WIRE, (FRONT + BACK) / 2]);
    for (const z of [FRONT, BACK]) add(short, new THREE.SphereGeometry(0.11, 20, 16), bare, [1.75, WIRE, z]);
    const flow = chargeFlow(wirePath([...front, [1.75, WIRE, FRONT], [1.75, WIRE, BACK], ...cells], 0.22, true), { spacing: SPACING, size: 0.07, color: CHARGE, glow: 0.35, wobble: 0.012 });
    short.userData.flow = flow; short.userData.bare = bare; short.add(flow.mesh);
  }
  return { board, wires, charges, flows, battery, key, bulbs, main, short };
}

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme === "light" ? "light" : "dark", frustumSize: 7.4, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: {
      hero: { position: [-3.6, 8.2, 13], target: [-0.3, 0.35, 0.9], zoom: 1 },
      wire: { position: [-3.2, 7, 13], target: [-0.6, 0.1, 2.2], zoom: 1.75 },
      bulb: { position: [-0.6, 3.5, 13], target: [2.7, 0.62, 0.05], zoom: 1.9 },
      versus: { position: [-3.6, 10.5, 16], target: [-1.5, 0.3, SECOND / 2], zoom: 0.59 },
    },
  });
  const group = (...children) => { const g = new THREE.Group(); g.add(...children); return g; };
  const one = buildBoard("one"), chain = buildBoard("chain"), branch = buildBoard("branch");
  const big = conductor({ length: 4.6, radius: 0.72, atom: 0xc9793f, electron: CHARGE, sheath: 0x5b6472, electrons: 90, tilt: -0.72 });
  const cut = group(big.shell, big.atoms), inside = group(big.electrons);
  cut.position.set(-0.4, 0.1, 3.6); inside.position.copy(cut.position);
  // A ring on the real wire, joined to its enlarged copy.
  const mark = skin(0xf0762f, { emissive: 0xf0762f, emissiveIntensity: 0.35 }), lens = new THREE.Group();
  add(lens, new THREE.TorusGeometry(0.17, 0.022, 12, 40).rotateY(Math.PI / 2), mark, [0.1, WIRE, FRONT]);
  for (const s of [-1, 1]) { const a = new THREE.Vector3(0.1, WIRE, FRONT + 0.16), b = new THREE.Vector3(-0.4 + s * 2.28, 0.62, 3.16), m = add(lens, new THREE.CylinderGeometry(0.01, 0.01, a.distanceTo(b), 8), mark, a.clone().add(b).multiplyScalar(0.5).toArray()); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); m.castShadow = false; }
  const parts = { battery: one.battery.group, switch: one.key.group, bulb: one.main.group, wire: group(one.wires, one.board), electrons: one.charges, inside, cut_wire: group(cut, lens), shortcut: one.short, chain: group(chain.board, chain.wires, chain.charges, chain.battery.group, chain.key.group, ...chain.bulbs.map((b) => b.group)), branch: group(branch.board, branch.wires, branch.charges, branch.battery.group, branch.key.group, ...branch.bulbs.map((b) => b.group)) };
  parts.branch.position.z = SECOND;
  const look = { battery: [[0.52, 0.74, 0], "moss"], switch: [[0.1, 0.0, 0.32], "ember"], bulb: [[0.12, 1.45, 0.05], "gold"], wire: [[LEFT, WIRE + 0.1, 0.3], "cobalt"], electrons: [[2.35, WIRE + 0.08, FRONT], "cobalt"], inside: [[1.9, 0.1, 0.5], "cobalt"], cut_wire: [[-2.62, 0.05, 4.05], "ember"], shortcut: [[1.75, 0.25, 0], "ember"], chain: [[-3.6, 0.2, 1.9], "cobalt"], branch: [[-3.6, 0.2, 1.9], "cobalt"] };
  for (const [id, [anchor, accent]] of Object.entries(look)) stage.registerPart(id, parts[id], { anchor, accent });
  const show = (id, on) => { parts[id].userData.hiddenBySim = !on; };
  // More power always looks brighter, right up to the most this lesson can give.
  const glowOf = (watts) => 2 * (1 - Math.exp(-((Math.max(0, watts) / 1.4) ** 0.75) / 1.6)), pace = (amps) => Math.min(4.5, 2.7 * amps);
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
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016, k = step > 0 ? 1 - Math.exp(-step * 9) : 1;
      const cells = sim.cells ?? 2, amps = sim.currentA ?? 0.3, watts = sim.bulbW ?? 0.9, shorted = sim.shorted > 0, two = sim.two > 0;
      for (const b of [one, chain, branch]) { b.battery.fill(cells, b === one && sim.flipped > 0, k); b.key.set(sim.open > 0, k); }
      one.main.set(glowOf(watts), k); one.main.snap(sim.burnt > 0);
      // Nothing sits in the gap of an open switch, or between the ends of a snapped wire. In a short circuit almost nothing passes through the bulb, so its beads stand still.
      const joined = (p) => !(sim.open > 0) || p.z < FRONT - 0.2 || p.x < -2.74 || p.x > -2.06;
      const whole = (p) => !(sim.burnt > 0) || p.x < RIGHT - 0.3 || p.y < 1.33;
      one.flows[0].update(step, shorted ? 0 : pace(amps), (p) => joined(p) && whole(p) && (!shorted || p.x > 1.95));
      show("shortcut", shorted);
      if (shorted) {
        one.short.userData.flow.update(step, pace(amps), joined);
        const { bare } = one.short.userData;
        // It glows only while current heats it.
        bare.emissiveIntensity += (1.4 * Math.min(1, amps / 7.5) - bare.emissiveIntensity) * k;
      }
      big.update(step, { drift: 0.55 * pace(amps), heat: Math.min(1, amps / 4) });
      for (const id of ["battery", "switch", "bulb", "wire", "electrons"]) show(id, !two);
      for (const id of ["inside", "cut_wire"]) show(id, !two && sim.view > 0);
      show("chain", two); show("branch", two);
      if (two) {
        for (const b of chain.bulbs) b.set(glowOf(sim.chainW ?? 0.23), k);
        for (const b of branch.bulbs) b.set(glowOf(sim.branchW ?? 0.9), k);
        // The shared wire of the branches is the fastest. If it reaches the limit, every wire slows by the same share.
        const chainA = sim.chainA ?? 0.15, branchA = sim.branchA ?? 0.3, most = pace(2 * branchA), share = branchA > 0 ? most / (2 * branchA) : 0;
        chain.flows[0].update(step, share * chainA, joined);
        for (const f of branch.flows) f.update(step, share * branchA, joined);
      }
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
