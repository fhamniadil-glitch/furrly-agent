import * as THREE from "three";
import { boxPlate, createStudioStage } from "../../src/studio/engine-a.ts";
import { recencyFrame } from "./recency-frame.mjs";

// Fixed key positions make a lookup stable while the linked order changes.
// The curving strands are references, not physical pathways or elapsed time.
const KEYS = [..."ABCDEF"];
const keyX = i => (i - 2.5) * 1.52;
const BACK = -1.93;
const FRONT = 1.45;
const INK = "#192235", ICE = "#f7fbff", BLUE = "#2455ee", RUST = "#b94218";

function add(parent, object, x, y, z) {
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

function plate(parent, x, y, z, w, h, d, tintHex, bevel = 0.08) {
  return add(parent, boxPlate({ w, h, d, bevel, tintHex, metalness: 0.38, roughness: 0.4, lockColor: true }), x, y, z);
}
function disk(parent, radius, height, y, color) {
  return add(parent, new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 56),
    new THREE.MeshStandardMaterial({ color, metalness: 0.56, roughness: 0.29 }),
  ), 0, y, 0);
}

// A single texture per surface. Redraw only on state changes, including undo.
function dial(parent, y, z, width, depth, circular = false) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * 180);
  canvas.height = Math.ceil(depth * 180);
  const ctx = canvas.getContext("2d");
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const geometry = circular ? new THREE.CircleGeometry(width / 2, 56) : new THREE.PlaneGeometry(width, depth);
  const face = add(parent, new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map, toneMapped: false, transparent: !circular, depthWrite: circular,
  })), 0, y, z);
  face.rotation.x = -Math.PI / 2;
  const w = canvas.width, h = canvas.height;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  return (text, background, color, value = null, size = 0.58) => {
    ctx.clearRect(0, 0, w, h);
    if (background) {
      ctx.fillStyle = background;
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, h * 0.15);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.font = "bold " + Math.round(size * h) + "px Arial";
    ctx.fillText(text, w / 2, h * (value === null ? 0.54 : 0.35), w * 0.94);
    if (value !== null) {
      ctx.font = "bold " + Math.round(h * 0.24) + "px monospace";
      ctx.fillText(String(value), w / 2, h * 0.74);
    }
    map.needsUpdate = true;
  };
}

function keyUnit(index, x) {
  const unit = add(index, new THREE.Group(), x, 0.19, BACK);
  plate(unit, 0, 0.04, 0, 1.32, 0.13, 1.06, 0x212b39);
  const cap = add(unit, new THREE.Group(), 0, 0, 0);
  plate(cap, 0, 0.20, 0, 1.24, 0.29, 0.99, 0xcbd2e1, 0.1);
  const print = dial(cap, 0.349, 0, 1.12, 0.87);
  const socket = add(unit, new THREE.Group(), 0, 0, 0.63);
  disk(socket, 0.089, 0.033, 0.009, 0x273143);
  disk(socket, 0.061, 0.047, 0.018, 0xd7dde4);
  return { cap, print };
}

function entry(rail) {
  const unit = add(rail, new THREE.Group(), 0, 0, FRONT);
  disk(unit, 0.67, 0.19, 0.28, 0x141e2b);
  disk(unit, 0.69, 0.13, 0.41, 0xb4bfce);
  disk(unit, 0.67, 0.08, 0.51, 0x435268);
  disk(unit, 0.69, 0.09, 0.59, 0xd8dfeb);
  const print = dial(unit, 0.64, 0, 1.27, 1.27, true);
  return { unit, print };
}

function strand(threads, i) {
  const start = new THREE.Vector3(keyX(i), 0.22, BACK + 0.63);
  const path = new THREE.CubicBezierCurve3(start,
    new THREE.Vector3(start.x, 0.51 + i * 0.07, -0.14),
    new THREE.Vector3(0, 0.51 + i * 0.07, -0.32), new THREE.Vector3());
  const cable = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
    metalness: 0.15, roughness: 0.48,
  }));
  threads.add(cable);
  const dot = add(threads, new THREE.Mesh(new THREE.SphereGeometry(0.088, 20, 12),
    new THREE.MeshBasicMaterial({ color: 0x53d9ff, toneMapped: false })), 0, 0, 0);
  let last;
  return (unit, active, pulse) => {
    cable.visible = Boolean(unit);
    dot.visible = active && pulse > 0 && pulse < 1;
    if (!unit) return;
    const { x, y } = unit.position;
    if (x !== path.v3.x || y + 0.42 !== path.v3.y || active !== last) {
      path.v2.x = x;
      path.v3.set(x, y + 0.42, FRONT - 0.65);
      path.v2.y = y + 0.45;
      cable.geometry.dispose();
      cable.geometry = new THREE.TubeGeometry(path, 28, active ? 0.045 : 0.023, 8);
      cable.material.color.setHex(active ? 0x164cf9 : 0x647f9f);
      cable.material.emissive.setHex(active ? 0x0b38e9 : 0x253145);
      last = active;
    }
    if (dot.visible) path.getPoint(pulse, dot.position);
  };
}

function mount(canvas, opts) {
  canvas.dataset.visual = "recency";
  const camera = { position: [0.9, 10.1, 6.5], target: [0, 0.1, 0] };
  const stage = createStudioStage(canvas, {
    theme: opts.theme, frustumSize: 8.9, initialCamera: "overview",
    cameraPresets: {
      overview: camera,
      strip_focus: { position: [1.25, 10.6, 6.0], target: [0, 0.1, -0.10] },
      rail_focus: { position: [-1.1, 10.4, 6.7], target: [0, 0.1, 0.18] },
      evict_focus: { position: [1.7, 9.9, 6.4], target: [0, 0.1, 0] },
    },
  });
  // Keep top-face lettering legible throughout the permitted range of orbit.
  stage.controls.maxPolarAngle = 1.04;
  stage.controls.minAzimuthAngle = -0.82;
  stage.controls.maxAzimuthAngle = 0.82;
  const index = new THREE.Group(), rail = new THREE.Group(), threads = new THREE.Group();
  for (const [group, z, depth] of [[index, BACK, 1.5], [rail, FRONT + 0.35, 2.44]]) {
    plate(group, 0, -0.16, z, 9.86, 0.22, depth - 0.06, 0x273040);
    plate(group, 0, 0.04, z, 9.94, 0.28, depth, 0x9daaba, 0.11);
  }
  // Small recessed end fasteners give the two planes a readable thickness.
  for (const side of [-1, 1]) {
    for (const [group, z] of [[index, BACK], [rail, FRONT]]) {
      const socket = add(group, new THREE.Group(), side * 4.70, 0.18, z);
      disk(socket, 0.106, 0.012, 0.006, 0x37435a);
      disk(socket, 0.077, 0.019, 0.012, 0xd3dce8);
      plate(socket, 0, 0.022, 0, 0.104, 0.005, 0.018, 0x384250, 0).rotation.y = 0.75;
    }
  }
  const badges = KEYS.map((_, i) => keyUnit(index, keyX(i)));
  const sockets = Array.from({ length: 5 }, () => {
    const socket = add(rail, new THREE.Group(), 0, 0, FRONT);
    disk(socket, 0.79, 0.06, 0.19, 0x465268);
    disk(socket, 0.735, 0.05, 0.205, 0x131e30);
    const rank = dial(socket, 0.236, 0, 1.26, 1.26, true);
    return { socket, rank };
  });
  const strip = dial(rail, 0.19, FRONT + 1.155, 9.42, 0.60);
  stage.registerPart("hashmap", index);
  stage.registerPart("recency_rail", rail);
  stage.registerPart("threads", threads);
  // Dynamic meshes keep their own state colors and move within the registered groups.
  const discs = KEYS.map(() => entry(rail));
  const wires = KEYS.map((_, i) => strand(threads, i));
  const anchors = {};
  for (const id of ["lookup_key", "recency_head", "recency_rail_evict"]) {
    const anchor = new THREE.Object3D();
    stage.registerPart(id, anchor);
    anchors[id] = anchor;
  }

  let last, frame, prior, elapsed;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function refresh(sim) {
    frame = recencyFrame(sim);
    // Seeking straight to an eviction still shows the actual preceding operation.
    prior = sim.accessStep > 0 ? recencyFrame(opts.simModel({
      capacity: sim.capacity, accessStep: sim.accessStep - 1,
    })) : null;
    elapsed = !last || reduce.matches ? 1 : 0;
    last = sim;
    strip("MRU      " + frame.orderText + "      LRU", INK, ICE, null, 0.49);
    canvas.setAttribute("aria-label", frame.operation + ". Most to least recent: " + frame.orderText);
    sockets.forEach(({ socket, rank }, i) => {
      socket.visible = i < sim.capacity;
      if (!socket.visible) return;
      socket.position.x = frame.positions[i];
      rank("FREE", INK, "#a7b5cd", null, 0.19);
    });
    KEYS.forEach((key, i) => {
      const occupied = Object.hasOwn(sim.values, key);
      const active = key === sim.lastOp.key, rejected = active && sim.lastOp.kind === "GET" && !occupied;
      const evicted = key === frame.evicted;
      const bg = rejected || evicted ? RUST : active ? BLUE : occupied ? ICE : "#c0c8d4";
      badges[i].cap.position.y = active ? -0.095 : 0;
      badges[i].print(key, bg, rejected || evicted || active ? ICE : occupied ? INK : "#636c7d",
        evicted ? "OUT" : rejected ? "MISS" : null, rejected || evicted ? 0.48 : 0.58);
      if (occupied || evicted) discs[i].print(key, evicted ? RUST : active ? BLUE : INK, ICE,
        evicted ? sim.lastEvictedValue : sim.values[key], 0.41);
    });
    anchors.lookup_key.position.set(keyX(KEYS.indexOf(sim.lastOp.key)), 0.51, BACK - 0.46);
    anchors.recency_rail_evict.position.set(frame.positions.at(-1) + 0.68, 0.47, FRONT);
    anchors.recency_head.position.set(frame.positions[0] - 0.68, 0.47, FRONT);
  }

  function update(dt, sim) {
    if (!last || last.accessStep !== sim.accessStep || last.capacity !== sim.capacity) refresh(sim);
    elapsed = reduce.matches ? 1 : Math.min(1, elapsed + Math.max(0, Math.min(dt, 0.1)));
    const travel = THREE.MathUtils.smoothstep(elapsed, 0.18, 0.88);
    for (const [i, key] of KEYS.entries()) {
      const { unit } = discs[i];
      const source = prior?.entries.find(e => e.key === key);
      const target = frame.entries.find(e => e.key === key);
      const leaving = key === frame.evicted;
      const active = sim.lastOp.key === key;
      unit.visible = !!target || (leaving && travel < 1);
      if (unit.visible) {
        const x = source?.x ?? (target.x - 1.3);
        const end = leaving ? x + 1.88 : target.x;
        const lift = active ? 1.25 * (source ? Math.sin(travel * Math.PI) : 1 - travel) : 0;
        unit.position.set(THREE.MathUtils.lerp(x, end, travel), lift - (leaving ? travel * travel : 0), FRONT);
        unit.scale.setScalar(leaving ? 1 - travel : 1);
      }
      wires[i](target ? unit : null, active && !!target, elapsed / 0.24);
    }
    stage.render(dt);
  }

  return {
    engineKind: "A", update,
    getRegisteredIds: stage.getRegisteredIds, getCameraPresets: stage.getCameraPresets,
    resetCamera: stage.resetCamera, resize: stage.resize, setTheme: stage.setTheme,
    setCamera: (preset, zoom) => stage.goToCamera(preset || "overview", zoom),
    setFocus: stage.setFocus,
    setReveal: ids => stage.setReveal(ids ? [...ids, ...Object.keys(anchors)] : null),
    getCalloutPos: stage.projectAnchor,
    inspectVisual: () => last && ({
      capacity: last.capacity, accessStep: last.accessStep, order: [...last.order], values: { ...last.values },
      operation: frame.operation, evicted: frame.evicted, links: frame.links, settled: elapsed === 1,
    }),
  };
}

globalThis.STUDIO_SCENE = { mount };
