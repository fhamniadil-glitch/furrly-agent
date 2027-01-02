// A sentence as solid tiles, with arcs into the word "it". Each arc is as wide
// as the share that "it" takes from that word. The numbers under the tiles come
// from the lesson's model.
import * as THREE from "three";
import { createStudioStage, lettering, linkArc, tile } from "../../src/studio/engine-a.ts";

const LIVING = 0xf07a2c, PLACE = 0x3b82f6, PLAIN = 0x5d6673, DARK = 0x262c36, INK = 0xffffff, GAP = 0.2, TALL = 1.05;
const WORDS = [["The", 1.0], ["dog", 1.1], ["left", 1.0], ["the", 0.95], ["pond", 1.35], ["because", 1.95], ["it", 1.1], ["was", 1.05], ["tired", 1.35]];
const DOG = 1, POND = 4, IT = 6, LAST = 8, RELAY = -4.3;
const skin = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.4, ...more }); m.userData.lockColor = m.userData.glows = true; return m; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k);

/** Where each tile stands, centred on the sentence. */
export function layout(scale = 1) {
  const total = WORDS.reduce((sum, [, w]) => sum + w, 0) + GAP * (WORDS.length - 1);
  let x = -total / 2;
  return WORDS.map(([text, w]) => { const at = { text, w: w * scale, x: (x + w / 2) * scale }; x += w + GAP; return at; });
}
/** The radius of an arc. Its area grows with the share, so twice the share is twice as much arc. */
export const arcWidth = (pct) => 0.0232 * Math.sqrt(Math.max(0, pct));

/** The tile for "it": clear, and filled in layers by what it has taken. */
function buildIt(w) {
  const group = new THREE.Group(), glass = tile({ text: "it", width: w, height: TALL, depth: 0.5, color: 0x8fa3ba, letters: 0.56, ink: INK });
  Object.assign(glass.body.material, { transparent: true, opacity: 0.42, depthWrite: false, roughness: 0.08 }); glass.body.castShadow = false; glass.body.renderOrder = 5; glass.body.userData.isGlass = true;
  const layers = [LIVING, PLACE, 0x8b94a1].map((color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w - 0.12, 1, 0.505), skin(color)); group.add(m); return m; });
  group.add(glass.group);
  return { group, glass, fill(shares) {
    let y = -TALL / 2 + 0.09; const room = TALL - 0.18;
    layers.forEach((m, i) => { const h = Math.max(0.0001, room * shares[i]); m.scale.y = h; m.position.y = y + h / 2; m.visible = shares[i] > 0.004; y += h; });
  } };
}

/** The same sentence read one word at a time. What is known of the dog fades at every hand-over. */
function buildRelay() {
  const group = new THREE.Group(), spots = layout(0.82), hops = [], notes = [];
  spots.forEach((s, i) => {
    const on = i >= DOG && i <= IT, kept = on ? 0.7 ** (i - DOG) : 0;
    const t = tile({ text: s.text, width: s.w, height: 0.86, depth: 0.36, color: on ? mix(PLAIN, LIVING, kept) : PLAIN, letters: 0.42 });
    t.group.position.x = s.x; group.add(t.group);
    if (on) { const note = lettering({ text: Math.round(100 * kept) + "%", width: 1.1, height: 0.4, letters: 0.3, ink: LIVING }); note.mesh.position.set(s.x, -0.72, 0.2); group.add(note.mesh); notes.push(note); }
    if (on && i < IT) { const hop = linkArc({ color: LIVING, beads: 3 }); hop.set({ from: [s.x + 0.1, 0.46, 0], to: [spots[i + 1].x - 0.1, 0.46, 0], lift: 0.55, width: arcWidth(100 * kept) * 0.75 }); group.add(hop.group); hops.push(hop); }
  });
  group.position.y = RELAY;
  return { group, notes, update(dt) { for (const h of hops) h.update(dt, 1.6); } };
}

/** The rest of a long text, as small blank tiles below, each with a thin line up to "it". */
function buildMore(it) {
  const group = new THREE.Group(), blocks = new THREE.InstancedMesh(tile({ text: "", width: 0.36, height: 0.22, depth: 0.2, color: PLAIN, round: 0.07 }).body.geometry, skin(PLAIN), 81), m = new THREE.Matrix4(), ends = [];
  for (let i = 0; i < 81; i++) { const x = ((i % 27) - 13) * 0.46, y = -1.62 - Math.floor(i / 27) * 0.36; blocks.setMatrixAt(i, m.makeTranslation(x, y, 0)); ends.push(it.x + it.w / 2 + GAP / 2, -1.24, 0, x, y + 0.12, 0); }
  // One stem comes down beside the number of “it”, then spreads out.
  const beside = it.x + it.w / 2 + GAP / 2;
  ends.push(it.x + it.w / 2, -0.3, 0, beside, -0.42, 0, beside, -0.42, 0, beside, -1.24, 0);
  blocks.frustumCulled = false; blocks.castShadow = true;
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(ends, 3)), new THREE.LineBasicMaterial({ color: 0x9aa7b8, transparent: true, opacity: 0.45 }));
  lines.material.userData.lockColor = true;
  group.add(blocks, lines); return group;
}

/** Each word as a small skyline of numbers. The first bar means living and the second means a place. */
export function numbersOf(i) {
  const small = Array.from({ length: 7 }, (_, j) => 0.14 + 0.42 * Math.abs((Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1));
  // “It” says nothing yet about living things or places.
  if (i === IT) return [0.001, 0.001, ...small];
  return [i === DOG ? 1.5 : i === LAST ? 1.2 : 0.12, i === POND ? 1.5 : 0.12, ...small];
}

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme === "dark" ? "dark" : "light", frustumSize: 8.6, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: {
      hero: { position: [-4.2, 4.6, 14], target: [0, 0.9, 0], zoom: 1 },
      versus: { position: [-3.4, 3.4, 15], target: [0, -1.4, 0], zoom: 0.8 },
    },
  });
  let theme = ctx.theme === "dark" ? "dark" : "light";
  const spots = layout(), group = () => new THREE.Group();
  const parts = { words: group(), dog_arc: group(), pond_arc: group(), dog: group(), pond: group(), last: group(), it: group(), links: group(), web: group(), hidden: group(), more: buildMore(spots[IT]), relay: group() };
  const it = buildIt(spots[IT].w), relay = buildRelay(); parts.relay.add(relay.group);
  const tiles = spots.map((s, i) => i === IT ? null : tile({ text: s.text, width: s.w, height: TALL, color: PLAIN, letters: 0.5 }));
  const owner = (i) => ({ [DOG]: "dog", [POND]: "pond", [LAST]: "last", [IT]: "it" })[i] ?? "words";
  const notes = spots.map((s, i) => { const n = lettering({ text: "", width: 1.5, height: 0.5, letters: 0.36, ink: INK }); n.mesh.position.set(s.x, -0.92, 0.2); parts[owner(i)].add(n.mesh); return n; });
  it.group.position.x = spots[IT].x; parts.it.add(it.group);
  tiles.forEach((t, i) => { if (!t) return; t.group.position.x = spots[i].x; parts[owner(i)].add(t.group); });
  // One arc from every other word into "it".
  const arcs = spots.map((s, i) => { if (i === IT) return null; const a = linkArc({ color: PLAIN, beads: 9 }); parts[i === DOG ? "dog_arc" : i === POND ? "pond_arc" : "links"].add(a.group); return a; });
  const bars = spots.map((s, i) => { const g = group(), w = (s.w - 0.2) / 9; numbersOf(i).forEach((h, j) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, h, 0.16), skin(j === 0 ? LIVING : j === 1 ? PLACE : 0x8b94a1)); m.position.set(s.x - s.w / 2 + 0.1 + (j + 0.5) * w, TALL / 2 + 0.1 + h / 2, 0); m.castShadow = true; g.add(m); }); parts[owner(i)].add(g); return g; });
  // Every pair of words, for the step where they all look at once.
  const web = []; for (let i = 0; i < WORDS.length; i++) for (let j = i + 1; j < WORDS.length; j++) { const a = linkArc({ color: 0x9fb2c9, beads: 2, segments: 36, sides: 6 }); parts.web.add(a.group); web.push({ a, i, j }); }
  // A screen in front of the words that come later.
  const from = spots[IT].x + spots[IT].w / 2 + GAP / 2, to = spots[LAST].x + spots[LAST].w / 2 + 0.2;
  const screen = new THREE.Mesh(new THREE.BoxGeometry(to - from, 1.7, 0.08), skin(DARK, { transparent: true, opacity: 0.97, roughness: 0.3 })); screen.position.set((from + to) / 2, 0, 0.42); screen.renderOrder = 8;
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.1, 0.9), skin(0xdfe5ec)); edge.position.set(from, 0.1, 0.05);
  const word = lettering({ text: "not read yet", width: to - from, height: 0.6, letters: 0.34, ink: 0xc9d2de }); word.mesh.position.set((from + to) / 2, 0, 0.48); word.mesh.renderOrder = 9; parts.hidden.add(screen, edge, word.mesh);
  const top = TALL / 2, rise = (i) => 0.5 + Math.abs(spots[i].x - spots[IT].x) * 0.42, crown = (i) => [(spots[i].x + spots[IT].x) / 2, TALL / 2 + rise(i), 0.1];
  const anchors = { words: [[spots[2].x, -top, 0.2], "cobalt"], dog: [[spots[DOG].x - 0.1, -top + 0.05, 0.25], "ember"], pond: [[spots[POND].x - 0.1, -top + 0.05, 0.25], "cobalt"], last: [[spots[LAST].x + 0.35, -top + 0.05, 0.25], "gold"], dog_arc: [crown(DOG), "ember"], pond_arc: [crown(POND), "cobalt"], it: [[spots[IT].x + 0.3, -top + 0.05, 0.25], "gold"], links: [crown(0), "cobalt"], web: [[0, 3.4, 0], "cobalt"], hidden: [[to - 0.3, 0.85, 0.45], "cobalt"], more: [[-5.6, -2.2, 0.1], "cobalt"], relay: [[(layout(0.82)[DOG].x + layout(0.82)[DOG + 1].x) / 2, RELAY + 1.02, 0], "ember"] };
  for (const [id, [anchor, accent]] of Object.entries(anchors)) stage.registerPart(id, parts[id], { anchor, accent });
  const show = (id, on) => { parts[id].userData.hiddenBySim = !on; };
  const now = {};
  const slow = (key, to, k) => { now[key] = now[key] === undefined ? to : Math.abs(to - now[key]) < 1e-3 ? to : now[key] + (to - now[key]) * k; return now[key]; };
  return {
    engineKind: "A",
    getRegisteredIds: () => stage.getRegisteredIds(),
    getCameraPresets: () => stage.getCameraPresets(),
    setFocus: (ids, accents) => stage.setFocus(ids ?? null, accents || undefined),
    setReveal: (ids) => stage.setReveal(ids ?? null),
    setCamera: (preset, zoom) => stage.goToCamera(preset || "hero", zoom),
    resetCamera: () => stage.resetCamera(),
    setTheme: (next) => { theme = next === "dark" ? "dark" : "light"; stage.setTheme(theme); },
    resize: () => stage.resize(),
    getCalloutPos: (id) => stage.projectAnchor(id),
    update(dt, sim = {}) {
      const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0.016, k = step > 0 ? 1 - Math.exp(-step * 4.5) : 1;
      const changed = sim.deep > 0 || sim.mask > 0 || sim.more > 0 || sim.relay > 0 || Math.abs((sim.sharp ?? 3) - 3) > 0.01;
      // A change always shows its result, whichever step it is made from.
      const view = changed ? 3 : sim.view ?? 3;
      const deep = sim.deep > 0, masked = sim.mask > 0, share = [sim.dogPct ?? 91.2, sim.pondPct ?? 4.5, sim.otherPct ?? 0.6];
      const paint = slow("paint", view >= 1 ? 1 : 0, k), pick = slow("deep", deep ? 1 : 0, k);
      tiles[DOG].paint(mix(PLAIN, LIVING, paint)); tiles[POND].paint(mix(PLAIN, PLACE, paint));
      tiles[LAST].paint(mix(PLAIN, mix(0xb06a3c, 0x3f62a8, pick), paint)); tiles[LAST].write(deep ? "deep" : "tired");
      const ink = theme === "dark" ? 0xe8edf4 : 0x2a313c, numbers = view === 3;
      const of = (i) => i === DOG ? share[0] : i === POND ? share[1] : i > IT && masked ? 0 : share[2];
      arcs.forEach((a, i) => {
        if (!a) return;
        // In the first round "it" looks for a word that describes it.
        const want = view === 2 ? (i === LAST ? 70 : 0.05) : view === 3 ? of(i) : view === 0 && (i === DOG || i === POND) ? 14 : 0, now2 = slow("arc" + i, want, k); 
        const tint = view === 0 ? (theme === "dark" ? 0xc3cfdd : 0x7f90a6) : i === DOG ? LIVING : i === POND ? PLACE : i === LAST && view === 2 ? LIVING : 0x8b94a1;
        a.set({ from: [spots[i].x, top, 0], to: [spots[IT].x + clamp((spots[i].x - spots[IT].x) * 0.05, -0.28, 0.28), top, 0], lift: rise(i), width: arcWidth(now2), color: tint });
        // While it is still searching, the beads leave “it” instead of arriving.
        a.update(step, view === 0 ? -1.6 : 1.6);
      });
      bars.forEach((g) => { g.visible = view === 1; });
      notes.forEach((n, i) => { const on = numbers && !(masked && i > IT); n.mesh.visible = on; if (on) n.write(of(i) + "%", i === DOG ? LIVING : i === POND ? (theme === "dark" ? 0x6ea5ff : 0x2563eb) : ink); });
      // "it" fills up with what it takes. After the first round it holds only a hint.
      const fill = view >= 3 ? [share[0] / 100, share[1] / 100, 1 - (share[0] + share[1]) / 100] : view === 2 ? [0.25, 0, 0] : [0, 0, 0];
      it.fill(fill.map((v, i) => slow("fill" + i, Math.max(0, v), k)));
      it.glass.body.material.opacity = theme === "light" ? 0.62 : 0.42;
      it.glass.write("it", theme === "light" && view < 3 ? 0x2a313c : INK);
      for (const { a, i, j } of web) {
        const far = Math.abs(spots[i].x - spots[j].x), strong = [[DOG, IT], [IT, LAST], [DOG, LAST], [DOG, 2], [2, POND]].some(([p, q]) => p === i && q === j);
        a.set({ from: [spots[i].x, top, 0], to: [spots[j].x, top, 0], lift: 0.35 + far * 0.36, width: strong ? 0.07 : 0.022, color: strong ? (i === 2 ? PLACE : LIVING) : 0x66758a });
        a.update(step, strong ? 1.6 : 0.9);
      }
      relay.update(step);
      show("links", view === 2 || view === 3); for (const id of ["dog_arc", "pond_arc"]) show(id, view === 0 || view === 2 || view === 3); show("web", view === 4); show("hidden", masked); show("more", sim.more > 0); show("relay", sim.relay > 0);
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
