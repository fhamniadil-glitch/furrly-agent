// One chip that holds a core and a small shelf of copies, and a big memory far away. A
// real least-recently-used cache runs inside: the tiles you see on the shelf are what it
// holds, and each request is a hit or a miss because of that.
import * as THREE from "three";
import { createStudioStage, lettering, linkArc, tile } from "../../src/studio/engine-a.ts";

const HIT = 0x22a06b, MISS = 0xef7b2e, USED = 0x3472d8, PLAIN = 0x5f6875, STALE = 0xb8489a, DARK = 0x262c36, PALE = 0xc9d2de;
const NAMES = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", CORE = -4.05, SHELF = -1.75, WALL = 4.25, TILE = 0.62, PITCH = 0.76, BIT = -4.6;
const FAST = 0.75, SLOW = 2.1, LOG = 15;
const skin = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.42, ...more }); m.userData.lockColor = m.userData.glows = true; m.userData.liveColor = m.color.clone(); return m; };
const add = (group, geometry, material, [x, y, z] = [0, 0, 0]) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; group.add(m); return m; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), smooth = (u) => u * u * (3 - 2 * u);
const paint = (material, color) => { material.color.set(color); material.userData.liveColor.copy(material.color); };

/** A cache that throws out whatever was used longest ago. After a change in main memory, a copy is old until it is fetched again. */
export function makeCache(places) {
  const held = Array(places).fill(null), old = Array(places).fill(false), used = Array(places).fill(-1); let clock = 0;
  return { held, old, change(item) { held.forEach((h, i) => { if (h === item) old[i] = true; }); }, ask(item) {
    clock++;
    const at = held.indexOf(item);
    if (at >= 0) { used[at] = clock; return { item, hit: true, slot: at, out: null }; }
    if (!places) return { item, hit: false, slot: -1, out: null };
    const slot = used.indexOf(Math.min(...used)), out = held[slot];
    held[slot] = item; old[slot] = false; used[slot] = clock;
    return { item, hit: false, slot, out };
  } };
}
/** What the program asks for: the same few things in turn, or something new each time. */
export const wanted = (n, items, once) => once ? n : n % items;
/** Main memory is shown one page at a time, and a program that never comes back turns the pages. */
export const nameOf = (n) => { const page = Math.floor(n / NAMES.length); return (page ? page + 1 : "") + NAMES[n % NAMES.length]; };

const slotAt = (i) => [SHELF + ((i % 2) - 0.5) * PITCH, (1.5 - Math.floor(i / 2)) * PITCH];
const wallAt = (i) => [WALL + ((i % 6) - 2.5) * 0.66, (2.5 - Math.floor(i / 6)) * 0.66];

function buildChip() {
  const group = new THREE.Group();
  // One plate under the core and the cache, because both are built into the same chip.
  const [w, h, x, y, z] = [4.8, 4.1, -2.82, -0.13, -0.62];
  const plate = tile({ text: "", width: w, height: h, depth: 0.42, color: DARK, round: 0.14 }); plate.group.position.set(x, y, z); group.add(plate.group);
  const pins = skin(0xc9a24a, { metalness: 0.75, roughness: 0.3 }), rod = new THREE.BoxGeometry(0.1, 0.24, 0.1), bar = new THREE.BoxGeometry(0.24, 0.1, 0.1);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 13; i++) add(group, rod, pins, [x + (i - 6) * 0.35, y + s * (h / 2 + 0.09), z]);
    for (let i = 0; i < 11; i++) add(group, bar, pins, [x + s * (w / 2 + 0.09), y + (i - 5) * 0.35, z]);
  }
  const core = tile({ text: "", width: 1.35, height: 1.35, depth: 0.3, color: 0x46505f, letters: 0.76 }); core.group.position.set(CORE, 0.76, -0.24); group.add(core.group);
  for (const [text, size, at] of [["core", 0.26, -0.18], ["chip", 0.34, -1.76]]) { const l = lettering({ text, width: 1.6, height: 0.46, letters: size, ink: PALE }); l.mesh.position.set(CORE, at, -0.38); group.add(l.mesh); }
  return { group, core };
}
/** One bit of each kind of memory, magnified: transistors as posts, and a store of charge as a can. */
function buildBit(posts, can) {
  const group = new THREE.Group(), base = skin(DARK), post = skin(USED, { metalness: 0.2 }), cap = skin(0xc9a24a, { metalness: 0.7, roughness: 0.3 });
  add(group, new THREE.BoxGeometry(3.1, 0.14, 1.5), base, [0, 0, 0]);
  for (let i = 0; i < posts; i++) { const x = posts === 1 ? -0.55 : ((i % 3) - 1) * 0.95, z = posts === 1 ? 0 : (Math.floor(i / 3) - 0.5) * 0.8; add(group, new THREE.BoxGeometry(0.5, 0.5, 0.42), post, [x, 0.32, z]); add(group, new THREE.BoxGeometry(0.18, 0.2, 0.44), cap, [x, 0.66, z]); }
  if (can) add(group, new THREE.CylinderGeometry(0.36, 0.36, 0.78, 32), cap, [0.6, 0.46, 0]);
  return group;
}

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme === "dark" ? "dark" : "light", frustumSize: 8.8, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: { hero: { position: [-4.4, 4.4, 14], target: [0, -0.1, 0], zoom: 1 }, versus: { position: [-3.6, 4.6, 14], target: [0, -1.7, 0], zoom: 0.78 } },
  });
  let theme = ctx.theme === "dark" ? "dark" : "light";
  const group = () => new THREE.Group(), parts = { chip: group(), cache: group(), memory: group(), fast: group(), slow: group(), history: group(), cache_bit: buildBit(6, false), memory_bit: buildBit(1, true) };
  const chip = buildChip(); parts.chip.add(chip.group);
  parts.cache_bit.position.set(-2.4, BIT, 0); parts.memory_bit.position.set(3.4, BIT, 0);
  // The shelf: up to eight trays, each with room for one copy.
  const back = add(parts.cache, new THREE.BoxGeometry(2 * PITCH + 0.2, 1, 0.12), skin(0x3d4654), [SHELF, 0, -0.32]);
  const trays = [], copies = [];
  for (let i = 0; i < 8; i++) {
    const [x, y] = slotAt(i), tray = tile({ text: "", width: 0.7, height: 0.7, depth: 0.14, color: 0x2b323d }); tray.group.position.set(x, y, -0.2); parts.cache.add(tray.group); trays.push(tray);
    const copy = tile({ text: "", width: TILE, height: TILE, depth: 0.3, color: USED, letters: 0.38 }); copy.group.position.set(x, y, 0.04); parts.cache.add(copy.group); copies.push(copy);
  }
  const caption = (text, x, y) => lettering({ text, width: 2.6, height: 0.44, letters: 0.3, ink: 0x2a313c }), names = [["cache", SHELF], ["main memory", WALL]].map(([text, x], i) => { const l = caption(text); l.mesh.position.set(x, i ? -2.28 : -1.86, i ? 0.1 : -0.38); parts[i ? "memory" : "cache"].add(l.mesh); return l; });
  // Main memory: many tiles, and the program needs only the first few.
  const wall = [...NAMES].map((text, i) => { const [x, y] = wallAt(i), t = tile({ text, width: 0.56, height: 0.56, depth: 0.28, color: PLAIN, letters: 0.32 }); t.group.position.set(x, y, 0); parts.memory.add(t.group); return t; });
  const fast = linkArc({ color: HIT, beads: 0 }), slow = linkArc({ color: MISS, beads: 0 }); parts.fast.add(fast.group); parts.slow.add(slow.group);
  const mover = tile({ text: "", width: 0.6, height: 0.6, depth: 0.3, color: MISS, letters: 0.36 }); stage.root.add(mover.group);
  const log = Array.from({ length: LOG }, (_, i) => { const t = tile({ text: "", width: 0.5, height: 0.5, depth: 0.22, color: PLAIN, letters: 0.28 }); t.group.position.set((i - (LOG - 1) / 2) * 0.62, -3.05, 0); parts.history.add(t.group); return t; });
  const anchors = { chip: [[CORE - 0.55, 1.25, 0], "cobalt"], cache: [[SHELF + 0.84, 0.76, 0], "cobalt"], memory: [[WALL - 1.65, 1.9, 0.1], "cobalt"], fast: [[(CORE + SHELF) / 2, 2.5, 0], "teal"], slow: [[(WALL + SHELF) / 2, 3.12, 0], "ember"], history: [[-4.3, -3.25, 0.1], "cobalt"], cache_bit: [[-1.2, 0.2, 0.75], "cobalt"], memory_bit: [[1, 0.75, 0.2], "gold"] };
  for (const [id, [anchor, accent]] of Object.entries(anchors)) stage.registerPart(id, parts[id], { anchor, accent });
  const show = (id, on) => { parts[id].userData.hiddenBySim = !on; };
  let key = "", cache = makeCache(4), n = 0, now = null, clock = 0, past = [], cold = false, shelf = [], changed = false;
  const next = (items, once) => { shelf = cache.held.map((item, i) => ({ item, old: cache.old[i] })); now = cache.ask(wanted(n++, items, once)); if (changed && now.item === 0) now.fresh = !(now.hit && cache.old[now.slot]); clock = 0; };
  const point = new THREE.Vector3();
  return {
    engineKind: "A",
    getRegisteredIds: () => stage.getRegisteredIds(),
    getCameraPresets: () => stage.getCameraPresets(),
    setFocus: (ids, accents) => stage.setFocus(ids ?? null, accents || undefined),
    setReveal: (ids) => stage.setReveal(ids ?? null),
    setCamera: (preset, zoom) => stage.goToCamera(preset || "hero", zoom),
    resetCamera: () => stage.resetCamera(),
    setTheme: (value) => { theme = value === "dark" ? "dark" : "light"; stage.setTheme(theme); },
    resize: () => stage.resize(),
    getCalloutPos: (id) => stage.projectAnchor(id),
    update(dt, sim = {}) {
      const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0.016, places = sim.off > 0 ? 0 : Math.round(sim.places ?? 4), items = Math.round(sim.items ?? 3), once = sim.once > 0;
      cold = sim.view === 1;
      const at = [places, items, once, cold].join();
      if (at !== key) {
        // Start again. Unless the lesson shows the very first requests, let the shelf fill up first.
        key = at; cache = makeCache(places); n = 0; past = []; now = null;
        if (!cold) for (let i = 0; i < (once ? LOG + 1 : 40); i++) { const r = cache.ask(wanted(n++, items, once)); past.push(r); }
        past = past.slice(-LOG); changed = sim.stale > 0; if (changed) cache.change(0); next(items, once);
      }
      if (changed !== sim.stale > 0) { changed = sim.stale > 0; if (changed) cache.change(0); else cache.old.fill(false); }
      clock += step;
      const long = now.hit ? FAST : SLOW;
      if (clock >= long) { past = [...past, now].slice(-LOG); if (cold && n > 14) key = ""; next(items, once); }
      const u = clamp(clock / (now.hit ? FAST : SLOW), 0, 1), stale = sim.stale > 0, name = (item, fresh) => nameOf(item) + (stale && item === 0 && fresh ? "2" : ""), letter = name(now.item, now.fresh);
      // The two ways. The far one is as wide as the share of requests that must take it.
      const miss = 100 - (sim.hitPct ?? 100), chipTop = [CORE, 1.48, 0], shelfTop = [SHELF, 1.62, 0];
      fast.set({ from: shelfTop, to: chipTop, lift: 1.0, width: places ? 0.075 : 0 });
      slow.set({ from: [WALL, 1.98, 0], to: places ? shelfTop : chipTop, lift: places ? 1.3 : 1.6, width: cold || miss > 0 ? 0.03 + 0.012 * Math.sqrt(cold ? 60 : miss) : 0.018, color: cold || miss > 0 ? MISS : 0x9aa5b3 });
      // One tile on its way. A miss first travels to the shelf, then on to the chip.
      const far = now.hit ? 0 : places ? 0.72 : 1, onFar = u < far, path = onFar ? slow : fast, w = smooth(clamp(onFar ? u / far : (u - far) / (1 - far), 0, 1));
      path.at(w, point); mover.group.position.set(point.x, point.y, 0.3); mover.group.scale.setScalar(Math.min(1, 6 * w + 0.25, 6 * (1 - w) + 0.25)); mover.write(letter); mover.paint(now.hit ? HIT : MISS);
      chip.core.write(letter); chip.core.paint(u > 0.9 ? (now.hit ? HIT : MISS) : 0x46505f);
      for (let i = 0; i < 8; i++) {
        const landed = now.hit || u >= far, seen = i === now.slot && !landed ? shelf[i] : { item: cache.held[i], old: cache.old[i] }, item = seen?.item ?? null, on = i < places;
        trays[i].group.visible = on; copies[i].group.visible = on && item !== null;
        // The copy that will be thrown out shrinks while the new one is on its way.
        copies[i].group.scale.setScalar(i === now.slot && !landed ? 1 - 0.55 * smooth(clamp(u / far, 0, 1)) : 1);
        if (item !== null) copies[i].write(name(item, !seen.old));
        copies[i].paint(stale && seen?.old ? 0x9c7d8d : i === now.slot ? (now.hit ? HIT : landed ? MISS : PLAIN) : USED);
      }
      const rows = Math.max(1, Math.ceil(places / 2)); back.scale.y = rows * PITCH + 0.12; back.position.y = (2 - rows / 2) * PITCH; names[0].mesh.position.y = (2 - rows) * PITCH - 0.34;
      const page = NAMES.length * Math.floor(now.item / NAMES.length);
      wall.forEach((t, i) => { const mine = once ? page + i === now.item : i < items; t.paint(!now.hit && page + i === now.item && u < 0.5 ? MISS : stale && i === 0 ? STALE : mine ? USED : PLAIN); t.write(name(page + i, true)); });
      log.forEach((t, i) => { const r = past[i]; t.write(r ? name(r.item, r.fresh) : ""); t.paint(r ? (r.hit ? HIT : MISS) : theme === "dark" ? 0x2b323d : 0xc4c8cd); });
      // Empty places keep their room, so the view does not jump as the strip fills.
      const ink = theme === "dark" ? 0xe8edf4 : 0x2a313c; names[0].write("cache", PALE); names[1].write("main memory", ink);
      show("cache", places > 0); show("fast", places > 0); show("cache_bit", sim.cells > 0); show("memory_bit", sim.cells > 0); show("history", !(sim.cells > 0));
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
