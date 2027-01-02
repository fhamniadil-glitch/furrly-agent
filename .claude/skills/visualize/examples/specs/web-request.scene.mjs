// A page fetched from the far side of the Earth. The cable has its real length, messages
// cross it at the speed of light in glass, slowed down, and each trip adds a bar below.
import * as THREE from "three";
import { along, createStudioStage, globe, lettering, route, tile } from "../../src/studio/engine-a.ts";

const HOME = { lat: -33.87, lon: 151.21 }, AWAY = { lat: 40.71, lon: -74.01 }, R = 2.35, MID = 1.08, SIDE = 4.55, TRACK = -2.62, NEAR = -1.86, LEFT = -5.6;
const ASK = 0xe2602c, REPLY = 0x22a06b, SETUP = 0x3472d8, NAME = 0x8a94a3, WORK = 0xd9a520, SEND = 0x8f62c9, LOST = 0xc23b3b, COPY = 0x17a3a3, DARK = 0x262c36;
const SLOWER = 8, ADDRESS_KM = 900, WIDTH = 11.1, FULL = 1700, REST = 1.6;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const skin = (color, more = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.45, ...more }); m.userData.lockColor = m.userData.glows = true; return m; };
const add = (group, geometry, material, [x, y, z] = [0, 0, 0]) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; group.add(m); return m; };

/** Everything that happens between the click and the page, one after another, in milliseconds. */
export function journey({ nameMs = 20, setupTrips = 2, asks = 3, lostTrips = 0, rttMs = 160, serverMs = 20, sendMs = 80 }) {
  const list = [], put = (kind, ms, out = "", back = "") => { if (ms > 0) list.push({ kind, ms, out, back }); };
  put("name", nameMs, "where?", "there");
  for (let i = 0; i < setupTrips; i++) put("setup", rttMs, i ? "a key" : "hello", i ? "my key" : "hello");
  for (let i = 0; i < asks; i++) {
    if (i === 0) for (let k = 0; k < lostTrips; k++) put("lost", rttMs, "page?", "");
    // The server can only start once the question is there, and the answer only leaves once it is done.
    put("ask", rttMs / 2, i ? `part ${i + 1}?` : "page?"); put("work", serverMs); put("reply", rttMs / 2, "", i ? `part ${i + 1}` : "page");
  }
  put("send", sendMs);
  let t = 0; for (const s of list) { s.at = t; t += s.ms; }
  return { list, total: t };
}
export const COLOR = { name: NAME, setup: SETUP, ask: ASK, reply: ASK, work: WORK, send: SEND, lost: LOST };

export function mount(canvas, ctx = {}) {
  let theme = ctx.theme === "dark" ? "dark" : "light";
  const stage = createStudioStage(canvas, {
    theme, frustumSize: 9, initialCamera: "hero", pixelRatioCap: 2,
    cameraPresets: { hero: { position: [-1.6, 2.6, 14], target: [0, -0.35, 0], zoom: 1 } },
  });
  const group = () => new THREE.Group(), parts = { laptop: group(), server: group(), earth: group(), cable: group(), message: group(), clock: group(), copy: group() };
  // The Earth, turned so that the route runs from left to right.
  const earth = globe({ radius: R }), cable = route({ radius: R }), ground = new THREE.Group(); earth.group.add(ground);
  parts.earth.add(earth.group); parts.earth.position.y = parts.cable.position.y = MID;
  const wire = new THREE.Group(); wire.add(cable.mesh); parts.cable.add(wire);
  const dot = (color) => add(parts.cable, new THREE.SphereGeometry(0.1, 24, 16), skin(color)), here = dot(SETUP), there = dot(ASK);
  // The two ends stand beside the globe, each joined to its place by a thin line.
  const laptop = new THREE.Group(); parts.laptop.add(laptop); laptop.position.set(-SIDE, MID, 0);
  const shell = skin(0xaeb6c2, { metalness: 0.45, roughness: 0.35 });
  add(laptop, new THREE.BoxGeometry(1.7, 0.09, 1.05), shell, [0, -0.56, 0.35]);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) add(laptop, new THREE.BoxGeometry(0.115, 0.03, 0.115), skin(0x3b434f), [(c - 4.5) * 0.145, -0.505, 0.06 + r * 0.145]);
  const lid = tile({ text: "", width: 1.7, height: 1.12, depth: 0.09, color: DARK, round: 0.06 }); lid.group.position.set(0, 0.02, -0.18); laptop.add(lid.group);
  const lines = Array.from({ length: 6 }, (_, i) => add(laptop, new THREE.BoxGeometry(i ? 1.24 : 0.8, i ? 0.07 : 0.13, 0.02), skin(i ? 0xb8c4d4 : 0xf2f5f9), [i ? 0 : -0.22, 0.4 - i * 0.155 - (i ? 0.03 : 0), -0.12]));
  const rack = new THREE.Group(); parts.server.add(rack); rack.position.set(SIDE, MID, 0);
  add(rack, new THREE.BoxGeometry(1.25, 1.75, 0.9), skin(DARK), [0, 0.05, -0.1]);
  const lamps = []; for (let i = 0; i < 5; i++) { add(rack, new THREE.BoxGeometry(1.08, 0.25, 0.06), skin(0x434d5c), [0, 0.7 - i * 0.325, 0.36]); for (let k = 0; k < 3; k++) lamps.push(add(rack, new THREE.SphereGeometry(0.04, 12, 8), skin(REPLY), [-0.4 + k * 0.14, 0.7 - i * 0.325, 0.4])); }
  const threads = [parts.laptop, parts.server].map(part => add(part, new THREE.BufferGeometry(), skin(0x8b95a3)));
  threads.forEach(l => { l.castShadow = false; });
  /** A thin line that passes in front of the globe. */
  const thread = (mesh, from, to) => { mesh.geometry.dispose(); mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, new THREE.Vector3((from.x + to.x) / 2, (from.y + to.y) / 2 + 0.35, Math.max(from.z, to.z) * 0.62 + 0.75 * (to.z > 1 ? 1 : 0.2)), to]), 40, 0.014, 6); };
  const note = tile({ text: "", width: 1.05, height: 0.44, depth: 0.14, color: ASK, letters: 0.24 }); parts.message.add(note.group);
  // A clock: every trip and every pause lies in a row, as long as it takes. What is still to come lies flat.
  const clock = (part, y) => {
    const steel = skin(0x59636f), box = new THREE.BoxGeometry(1, 1, 0.42).translate(0.5, 0.5, 0);
    add(part, new THREE.BoxGeometry(WIDTH, 0.06, 0.5), steel, [LEFT + WIDTH / 2, y - 0.06, 0]);
    add(part, new THREE.BoxGeometry(0.06, 0.7, 0.5), steel, [LEFT - 0.03, y + 0.26, 0]);
    const flat = Array.from({ length: 26 }, () => add(part, box, skin(ASK))), risen = Array.from({ length: 26 }, () => add(part, box, skin(ASK)));
    return (list, ms) => [flat, risen].forEach((row, k) => row.forEach((m, i) => {
      const s = list[i], long = s ? (k ? (s.rest ? 0 : clamp((ms - s.at) / s.ms, 0, 1)) : 1) * s.ms / FULL * WIDTH : 0;
      m.visible = long > 0.004; if (!m.visible) return;
      m.position.set(LEFT + s.at / FULL * WIDTH + 0.01, y - 0.03, 0); m.scale.set(Math.max(0.006, long - 0.02), k ? 0.46 : 0.1, 1);
      m.material.color.set(COLOR[s.kind]); m.material.userData.liveColor = m.material.color;
    }));
  };
  const far = clock(parts.clock, TRACK), near = clock(parts.copy, NEAR);
  // Where a row ends, it says how long that took.
  const ends = [["clock", TRACK], ["copy", NEAR]].map(([part, y]) => { const l = lettering({ text: "", width: 1.3, height: 0.36, letters: 0.27 }); l.mesh.position.set(0, y + 0.24, 0.3); parts[part].add(l.mesh); return l; });
  const second = add(parts.copy, new THREE.SphereGeometry(0.13, 24, 16), skin(COPY));
  const words = [], say = (part, text, x, y, z = 0.4, width = 2.2) => { const l = lettering({ text, width, height: 0.36, letters: 0.25 }); l.mesh.position.set(x, y, z); parts[part].add(l.mesh); words.push([l, text]); return l; };
  say("laptop", "Sydney", -SIDE, MID - 0.98); const city = say("server", "", SIDE, MID - 1.16), length = lettering({ text: "", width: 2.2, height: 0.34, letters: 0.25, ink: 0xffffff }), desk = lettering({ text: "", width: 2.2, height: 0.34, letters: 0.25, ink: 0xffffff }); parts.cable.add(length.mesh, desk.mesh); say("copy", "nearby copy", 4.3, NEAR + 0.24, 0.3); say("copy", "far server", LEFT + 0.75, TRACK - 0.38, 0.3);
  for (const s of [0.5, 1, 1.5]) say("clock", `${s} s`, LEFT + (s * 1000 / FULL) * WIDTH, TRACK - 0.38, 0.3, 1);
  const click = say("clock", "click", LEFT + 0.12, TRACK + 0.9, 0.3, 1);
  const anchors = { laptop: [[-SIDE - 0.5, MID + 0.6, 0], "cobalt"], server: [[SIDE + 0.4, MID + 0.95, 0], "ember"], earth: [[1.35, 2.05, 0], "teal"], cable: [[-1.15, -0.19, 2.04], "gold"], message: [[1.2, MID - 0.19, 2.02], "ember"], clock: [[LEFT - 0.03, TRACK - 0.12, 0.2], "cobalt"], copy: [[LEFT + WIDTH - 0.1, NEAR, 0.2], "teal"] };
  for (const [id, [anchor, accent]] of Object.entries(anchors)) stage.registerPart(id, parts[id], { anchor, accent });
  const front = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), q0 = new THREE.Quaternion(), spun = new THREE.Quaternion();
  let km = null, drawn = null, t = 0, key = "";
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
      // A step may show one part of the journey. Any what-if shows all of it.
      const plain = sim.setupTrips === 2 && !(sim.lostTrips > 0) && sim.sendMs > 50 && !(sim.both > 0), view = plain ? sim.view ?? 1 : 1, address = view === 2, want = address ? ADDRESS_KM : sim.pathKm ?? 16000;
      const visit = (rttMs) => journey({ nameMs: sim.nameMs, setupTrips: sim.setupTrips, asks: sim.asks, lostTrips: sim.lostTrips, sendMs: sim.sendMs, rttMs });
      const { list, total } = visit(sim.rttMs), state = JSON.stringify([view, sim.pathKm, total, list.length]);
      const part = list.filter(s => view === 1 || (address ? s.kind === "name" : view === 3 ? s === list.find(x => x.kind === "setup") : view === 4 ? s.kind === "setup" : ["ask", "work", "reply"].includes(s.kind)));
      const begin = part[0].at, end = part.at(-1).at + part.at(-1).ms, slower = address ? 150 : view === 3 ? 22 : view === 4 ? 14 : SLOWER, run = (end - begin) / 1000 * slower;
      // After a change, show the whole result first. Then play it from the start.
      if (state !== key) { key = state; t = view === 1 ? run : 0; }
      km = km === null || Math.abs(want - km) < 4 ? want : km + (want - km) * (1 - Math.exp(-step * 5));
      cable.set(HOME, AWAY, km);
      // Look at the middle of the route.
      along(HOME, AWAY, km / 2, front); parts.server.userData.hiddenBySim = address; there.material.color.set(address ? NAME : ASK); there.material.userData.liveColor = there.material.color; along(HOME, AWAY, km / 2 + 3000, side); earth.face(front, side); wire.quaternion.copy(earth.group.quaternion);
      const spot = (u, out, lift) => cable.at(u, out, lift).applyQuaternion(earth.group.quaternion);
      spot(0, here.position); spot(1, there.position);
      a.copy(here.position).setY(here.position.y + MID); b.copy(there.position).setY(there.position.y + MID);
      if (km !== drawn) { thread(threads[0], new THREE.Vector3(-SIDE + 0.88, MID, 0), a); thread(threads[1], new THREE.Vector3(SIDE - 0.66, MID, 0), b); drawn = km; }
      // Whole journeys all run equally slowly, so a faster page is faster here too.
      t += step; if (t > run + REST) t = 0;
      const ms = Math.min(end, begin + t / slower * 1000), now = part.find(s => ms < s.at + s.ms) ?? null, u = now ? (ms - now.at) / now.ms : 1;
      const round = ["name", "setup", "lost"].includes(now?.kind), back = now?.kind === "reply" || (round && u > 0.5);
      // The name server is close by, so that message goes only a little way along the route.
      const reach = now?.kind === "name" ? Math.min(1, ADDRESS_KM / km) : 1, way = reach * (round ? (u > 0.5 ? 2 - 2 * u : 2 * u) : now?.kind === "ask" ? u : 1 - u);
      const gone = now?.kind === "lost" && u > 0.3;
      note.group.visible = Boolean(now) && !gone && now.kind !== "work";
      if (now) {
        spot(clamp(way, 0, 1), p, 1.13); note.group.position.set(p.x, p.y + MID, p.z + 0.12);
        const text = now.kind === "send" ? "the rest" : back ? now.back : now.out; note.write(text); note.paint(now.kind === "lost" ? LOST : now.kind === "send" ? SEND : back ? REPLY : COLOR[now.kind]);
      }
      const done = list.filter(s => s.kind === "reply" && view !== 2 && view !== 3 && view !== 4 && ms >= s.at + s.ms).length, asked = list.filter(s => s.kind === "ask").length, full = view === 1 && ms >= total;
      lines.forEach((l, i) => { l.visible = full || i < Math.ceil(5 * done / Math.max(1, asked)); });
      lamps.forEach((l, i) => { l.material.color.set(now?.kind === "work" && (Math.floor(t * 9) + i) % 2 ? WORK : REPLY); l.material.userData.liveColor = l.material.color; });
      far(list.map(s => part.includes(s) ? s : { ...s, at: s.at, rest: true }), ms);
      [sim.totalMs ?? total, sim.nearTotalMs ?? 0].forEach((v, i) => { ends[i].write(`${Math.round(v)} ms`, theme === "dark" ? 0xe8edf4 : 0x2a313c); ends[i].mesh.position.x = LEFT + v / FULL * WIDTH + 0.62; });
      // The same visit, answered by a copy close by, on a second clock.
      const both = sim.both > 0; parts.copy.userData.hiddenBySim = !both; click.mesh.position.y = (both ? NEAR : TRACK) + 0.9;
      if (both) { near(visit(sim.nearRttMs).list, ms); along(HOME, AWAY, sim.nearKm ?? 500, second.position).multiplyScalar(R * 1.03).applyQuaternion(earth.group.quaternion); second.position.y += MID; }
      spot(0.5, p); length.mesh.position.set(0, p.y - 0.5, p.z + 0.16); length.write(address || want < 3000 ? "" : `${Math.round(want).toLocaleString("en-US")} km`, 0xffffff);
      desk.mesh.position.set(there.position.x + 0.1, there.position.y - 0.92, there.position.z + 0.3); desk.write(address ? "name server" : "", 0xffffff);
      const ink = theme === "dark" ? 0xe8edf4 : 0x2a313c, name = want > 15800 ? "New York" : "server"; for (const [l, text] of words) l.write(l === city ? name : text, ink);
      stage.render(step);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
