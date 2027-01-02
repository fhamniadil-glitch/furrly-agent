// A small town shares its coins out over its bread, and a jar of saved coins stands
// beside it. The stacks at the stall are the price: what one loaf costs, in real coins.
import * as THREE from "three";
import { createStudioStage, lettering, linkArc, tile } from "../../src/studio/engine-a.ts";

const GOLD = 0xe0a92e, CRUST = 0xb9743a, SLASH = 0xf0d3a0, WOOD = 0x7b5a41, NOW = 0xe2602c, GLASS = 0x9fc4d8, EMPTY = 0xb9b2a8, SLOWER = 0x5b93bd;
const TURN = 12, YEARS = 30, STALL = -3.7, JAR = 1.0, TRAY = 4.0, FLOOR = -0.95, STRIP = -3.7, COIN = 0.1;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const skin = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...more }); m.userData.lockColor = m.userData.glows = true; return m; };
const add = (group, geometry, material, [x, y, z] = [0, 0, 0]) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; group.add(m); return m; };

/** Coins for one loaf after so many years. Every year's rise comes on top of the last one. */
export function priceAt(year, { growth, calm = 0, breadPct = 0 }) {
  const early = Math.min(year, TURN), late = year - early, slower = calm > 0 ? growth / 2 : growth;
  return ((1 + growth / 100) ** early * (1 + slower / 100) ** late) / (1 + breadPct / 100) ** year;
}

/** Slide from one state to the next, so the learner can watch the change. */
export function slide(shown, sim, step) {
  const want = { years: sim.years ?? 24, growth: sim.growth ?? 3, price: sim.priceNow ?? 1, bread: sim.breadTimes ?? 1, saved: sim.savedCoins ?? 20, buys: sim.buys ?? 20, pay: sim.payCoins ?? 20 };
  // The coins in town. Spending them faster, or baking more, changes the price and not their number.
  want.money = want.price * want.bread / (sim.faster > 0 ? 2 : 1);
  if (!shown) return want;
  for (const k in want) shown[k] = Math.abs(want[k] - shown[k]) < 0.004 ? want[k] : shown[k] + (want[k] - shown[k]) * (1 - Math.exp(-step * 4));
  return shown;
}

/** Many copies of one shape. Each frame says where they are; the rest stay hidden. */
function crowd(group, geometry, material, most) {
  const mesh = new THREE.InstancedMesh(geometry, material, most), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; group.add(mesh);
  return { mesh, start() { mesh.count = 0; }, put(x, y, z, sx = 1, sy = sx, sz = sx) { if (mesh.count < most) mesh.setMatrixAt(mesh.count++, m.compose(p.set(x, y, z), q, s.set(sx, sy, sz))); }, end() { mesh.instanceMatrix.needsUpdate = true; } };
}
const coinShape = () => { const r = 0.21, h = COIN * 0.86, b = 0.018; return new THREE.LatheGeometry([[0, 0], [r - b, 0], [r, b], [r, h - b], [r - b, h], [r - 0.05, h], [r - 0.065, h - 0.014], [0, h - 0.014]].map(([x, y]) => new THREE.Vector2(x, y)), 28); };
/** A loaf: a rounded body, and three cuts across the top. */
function bakery(group, most) {
  const body = new THREE.CapsuleGeometry(0.2, 0.3, 8, 20).rotateZ(Math.PI / 2).scale(1, 0.86, 0.95).translate(0, 0.17, 0);
  const cuts = [-0.16, 0, 0.16].map(x => new THREE.TorusGeometry(0.183, 0.024, 6, 14, Math.PI * 0.62).rotateZ(Math.PI * 0.19).rotateY(Math.PI / 2 + 0.35).scale(1, 0.86, 0.95).translate(x, 0.172, 0));
  const crust = crowd(group, body, skin(CRUST, { roughness: 0.72 }), most), pale = skin(SLASH, { roughness: 0.85 }), marks = cuts.map(g => crowd(group, g, pale, most)), all = [crust, ...marks];
  return { start: () => all.forEach(c => c.start()), put: (...a) => all.forEach(c => c.put(...a)), end: () => all.forEach(c => c.end()) };
}
/** A stack of coins. A part of a coin is drawn as a thinner one. */
function stack(coins, amount, x, y, z) {
  const whole = Math.floor(amount + 1e-6), rest = amount - whole;
  for (let i = 0; i < whole; i++) coins.put(x + 0.012 * Math.sin(i * 2.4), y + i * COIN, z + 0.012 * Math.cos(i * 1.7));
  if (rest > 0.04) coins.put(x, y + whole * COIN, z, 1, rest, 1);
}
const few = (v) => (v >= 9.95 ? String(Math.round(v)) : v.toFixed(1)).replace(/\.0$/, "");

export function mount(canvas, ctx = {}) {
  let theme = ctx.theme === "dark" ? "dark" : "light";
  const stage = createStudioStage(canvas, {
    theme, frustumSize: 8.8, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: { hero: { position: [-3.2, 5, 14], target: [0, -0.75, 0], zoom: 1 }, versus: { position: [-3.2, 5, 14], target: [0, -0.75, 0], zoom: 0.94 } },
  });
  const group = () => new THREE.Group(), parts = { stall: group(), price: group(), money: group(), jar: group(), tray: group(), years: group(), pay: group() };
  const wood = skin(WOOD, { roughness: 0.8 }), gold = () => skin(GOLD, { metalness: 0.55, roughness: 0.32 });
  // The stall: up to three steps of loaves, each loaf with the coins it costs.
  const steps = [0, 1, 2].map(i => add(parts.stall, new THREE.BoxGeometry(5, 0.16 + i * 0.5, 0.9), wood, [STALL, FLOOR - 0.08 + i * 0.25, -i * 0.9]));
  const loaves = bakery(parts.stall, 12), costs = crowd(parts.price, coinShape(), gold(), 300);
  const tag = tile({ text: "", width: 1.75, height: 0.5, depth: 0.16, color: NOW, letters: 0.27 }); parts.price.add(tag.group);
  // Money going around: coins on their way to the stall, again and again.
  const out = linkArc({ color: 0xcdbb8c, beads: 0 }); parts.money.add(out.group);
  const going = crowd(parts.money, coinShape().translate(0, -COIN * 0.43, 0).rotateX(Math.PI / 2), gold(), 48), at = new THREE.Vector3();
  // The jar, and what it buys.
  const glass = new THREE.MeshPhysicalMaterial({ color: GLASS, transparent: true, opacity: 0.24, roughness: 0.08, side: THREE.DoubleSide, depthWrite: false }); glass.userData.lockColor = true;
  const jar = add(parts.jar, new THREE.LatheGeometry([[0, 0], [0.7, 0], [0.76, 0.06], [0.76, 1.65], [0.62, 1.82], [0.62, 1.98], [0.68, 2.02]].map(([x, y]) => new THREE.Vector2(x, y)), 48), glass, [JAR, FLOOR, 0]); jar.castShadow = false;
  const saved = crowd(parts.jar, coinShape(), gold(), 40);
  add(parts.tray, new THREE.BoxGeometry(3.3, 0.12, 0.8), wood, [TRAY, FLOOR - 0.06, 0]);
  const bought = bakery(parts.tray, 30), gaps = crowd(parts.tray, new THREE.CapsuleGeometry(0.2, 0.3, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.86, 0.3), skin(EMPTY, { roughness: 1 }), 20);
  for (let r = 0; r < 4; r++) add(parts.tray, new THREE.BoxGeometry(3.3, 0.05, 0.5), wood, [TRAY, FLOOR + 0.42 * (r + 1) - 0.04, -0.02]);
  // One bar for each year. The last one is today.
  const bars = crowd(parts.years, new THREE.BoxGeometry(0.24, 1, 0.24).translate(0, 0.5, 0), gold(), YEARS + 1), slower = crowd(parts.years, new THREE.BoxGeometry(0.24, 1, 0.24).translate(0, 0.5, 0), skin(SLOWER, { roughness: 0.4 }), YEARS + 1), today = add(parts.years, new THREE.BoxGeometry(0.25, 1, 0.25).translate(0, 0.5, 0), skin(NOW));
  add(parts.years, new THREE.BoxGeometry(11.4, 0.05, 0.4), wood, [0, STRIP - 0.03, 0]);
  const barX = (y) => (y - YEARS / 2) * 0.365;
  // Pay that keeps up: many more coins, and the same bread.
  const wages = crowd(parts.pay, coinShape(), gold(), 420), fed = bakery(parts.pay, 20);
  add(parts.pay, new THREE.BoxGeometry(11.4, 0.12, 1.3), wood, [0, STRIP - 0.06, 0]);
  const words = [], say = (part, text, x, y, z = 0.5, width = 2.4) => { const l = lettering({ text, width, height: 0.36, letters: 0.25 }); l.mesh.position.set(x, y, z); parts[part].add(l.mesh); words.push([l, text]); };
  say("stall", "bread for sale", STALL, FLOOR - 0.4); say("jar", "saved coins", JAR, FLOOR - 0.4); say("tray", "what they buy", TRAY, FLOOR - 0.4); say("pay", "pay that keeps up", -2.6, STRIP - 0.34, 0.65); say("pay", "what it buys", 3.6, STRIP - 0.34, 0.65);
  for (const y of [0, 10, 20, 30]) say("years", y ? `year ${y}` : "start", barX(y), STRIP - 0.32, 0.2, 1.2);
  const anchors = { stall: [[STALL - 2.3, FLOOR + 0.1, 0.45], "ember"], price: [[STALL + 1.1, 1.62, 0.1], "ember"], money: [[STALL - 1.2, 2.2, 0], "gold"], jar: [[JAR - 0.3, FLOOR + 2.02, 0], "cobalt"], tray: [[TRAY + 1.55, FLOOR + 1.75, 0.2], "ember"], years: [[-5.6, STRIP + 0.05, 0.2], "gold"], pay: [[-5.35, STRIP + 0.2, 0.5], "gold"] };
  for (const [id, [anchor, accent]] of Object.entries(anchors)) stage.registerPart(id, parts[id], { anchor, accent });
  let shown = null, turn = 0;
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
      const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0.016;
      shown = slide(shown, sim, step);
      const { price } = shown;
      loaves.start(); costs.start();
      const baked = 4 * shown.bread;
      for (let i = 0; i < Math.ceil(baked - 0.02); i++) {
        const row = Math.floor(i / 4), x = STALL + ((i % 4) - 1.5) * 1.2, y = FLOOR + row * 0.5, size = 1.12 * Math.cbrt(Math.min(1, baked - i));
        loaves.put(x - 0.2, y, -row * 0.9 + 0.05, size); stack(costs, price * Math.min(1, baked - i), x + 0.42, y, -row * 0.9 + 0.12);
      }
      steps.forEach((s, i) => { s.visible = i === 0 || baked > 4 * i + 0.02; });
      loaves.end(); costs.end();
      tag.write(`${few(price)} ${few(price) === "1" ? "coin" : "coins"} each`); tag.group.position.set(STALL, FLOOR + Math.max(1.55 + (baked > 4.02 ? 0.45 : 0), price * COIN + 0.55), 0.1);
      out.set({ from: [STALL - 2.3, FLOOR + 0.25, -0.6], to: [STALL + 2.3, FLOOR + 0.25, -0.6], lift: 3.0, width: 0.02 });
      // One coin on the way for each coin in town. Faster spending means the same coins come by more often.
      const speed = sim.faster > 0 ? 2 : 1, many = Math.round(4 * shown.money); turn = (turn + step * 0.07 * speed) % 1;
      going.start(); for (let i = 0; i < many; i++) { out.at((turn + i / many) % 1, at); going.put(at.x, at.y, at.z + 0.06, 0.92); } going.end();
      saved.start(); for (let i = 0, left = shown.saved; left > 0.04 && i < 4; i++, left -= 10) stack(saved, Math.min(10, left), JAR + (i % 2 ? 0.27 : -0.27), FLOOR + 0.04, i < 2 ? 0.2 : -0.28); saved.end();
      const spot = (i, z = 0.05) => [TRAY + ((i % 5) - 2) * 0.62, FLOOR + Math.floor(i / 5) * 0.42, z];
      bought.start(); gaps.start();
      for (let i = 0; i < 30; i++) { const part = clamp(shown.buys - i, 0, 1); if (part > 0.04) bought.put(...spot(i), 0.92 * Math.cbrt(part)); else if (i < 20) { const [x, y] = spot(i); gaps.put(x, y + 0.16, -0.1, 0.8); } }
      bought.end(); gaps.end();
      // The bars keep one scale until they would leave the picture. Years at the lower rate are blue.
      const rule = { growth: shown.growth, calm: sim.calm ?? 0, breadPct: sim.breadPct ?? 0 }, last = Math.round(sim.years ?? 24), tall = 1.3 / Math.max(2.6, price, priceAt(last, rule));
      bars.start(); slower.start(); for (let y = 0; y < last; y++) (rule.calm > 0 && y > TURN ? slower : bars).put(barX(y), STRIP, 0, 1, priceAt(y, rule) * tall, 1); bars.end(); slower.end();
      today.position.set(barX(last), STRIP, 0); today.scale.y = price * tall;
      const pay = sim.pay > 0; parts.pay.userData.hiddenBySim = !pay; parts.years.userData.hiddenBySim = pay;
      if (pay) {
        wages.start(); for (let i = 0, left = shown.pay; left > 0.04 && i < 33; i++, left -= 14) stack(wages, Math.min(14, left), -4.5 + (i % 11) * 0.5, STRIP, 0.42 - Math.floor(i / 11) * 0.43); wages.end();
        fed.start(); for (let i = 0; i < 20; i++) fed.put(1.75 + (i % 7) * 0.62, STRIP + Math.floor(i / 7) * 0.34, 0.1, 0.92); fed.end();
      }
      const ink = theme === "dark" ? 0xe8edf4 : 0x2a313c; for (const [l, text] of words) l.write(text, ink);
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
