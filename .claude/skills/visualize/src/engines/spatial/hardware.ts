import * as THREE from "three";
import {
  ACCENT_TOKENS,
  type MonochromeKey,
  type AccentKey,
  createClayMaterial,
  addArchitecturalEdges,
} from "./materials.ts";
import {
  type SurfaceFinish,
  createSurfaceMaterial,
} from "./surfaces.ts";

/* -------------------------------------------------------------------------- */
/*  5. InstancedMesh High-Density Detail Helpers (1 Draw Call Each!)          */
/* -------------------------------------------------------------------------- */

export interface FastenerRingOptions {
  radius: number;
  count?: number;
  boltRadius?: number;
  boltHeight?: number;
  axis?: "x" | "y" | "z";
  tone?: MonochromeKey;
}

/**
 * Render N hex-head fasteners arranged in a bolt circle in a SINGLE GPU draw call.
 */
export function fastenerRing(opts: FastenerRingOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "fastener_ring";
  const count = Math.max(3, Math.round(opts.count ?? 8));
  const rBolt = Math.max(0.004, opts.boltRadius ?? 0.014);
  const hBolt = Math.max(0.004, opts.boltHeight ?? 0.016);

  const hexGeo = new THREE.CylinderGeometry(rBolt, rBolt, hBolt, 6);
  const mat = createClayMaterial(opts.tone ?? "graphite", {
    roughness: 0.36,
    metalness: 0.58,
  });
  const inst = new THREE.InstancedMesh(hexGeo, mat, count);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const ca = Math.cos(a) * opts.radius;
    const sa = Math.sin(a) * opts.radius;
    dummy.rotation.set(0, 0, 0);
    if (opts.axis === "x") {
      dummy.position.set(0, ca, sa);
      dummy.rotation.z = Math.PI / 2;
    } else if (opts.axis === "y") {
      dummy.position.set(ca, 0, sa);
    } else {
      dummy.position.set(ca, sa, 0);
      dummy.rotation.x = Math.PI / 2;
    }
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = true;
  group.add(inst);
  return group;
}

export interface FinArrayOptions {
  count: number;
  spacing: number;
  w: number;
  h: number;
  d: number;
  axis?: "x" | "y" | "z";
  tiltRad?: number;
  tone?: MonochromeKey;
  finish?: SurfaceFinish;
}

/**
 * Render an array of N cooling fins, louver blades, or diffuser strakes in a
 * SINGLE GPU draw call via InstancedMesh.
 */
export function finArray(opts: FinArrayOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "fin_array";
  const count = Math.max(2, Math.round(opts.count));
  const geo = new THREE.BoxGeometry(opts.w, opts.h, opts.d);
  const mat = createSurfaceMaterial(opts.tone ?? "graphite", {
    finish: opts.finish,
    roughness: 0.44,
    metalness: 0.36,
  });
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const half = ((count - 1) * opts.spacing) / 2;
  const tilt = opts.tiltRad ?? 0;

  for (let i = 0; i < count; i++) {
    const offset = i * opts.spacing - half;
    dummy.position.set(
      opts.axis === "x" || !opts.axis ? offset : 0,
      opts.axis === "y" ? offset : 0,
      opts.axis === "z" ? offset : 0,
    );
    dummy.rotation.set(0, 0, tilt);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = true;
  group.add(inst);
  return group;
}

/* -------------------------------------------------------------------------- */
/*  6. forgedWheel — Supercar Sculpted Tire + Y-Spoke Rim + Drilled Rotor     */
/* -------------------------------------------------------------------------- */

export interface ForgedWheelOptions {
  radius?: number;
  width?: number;
  spokes?: number;
  /** Outward face direction along Z (+1 for right/front-facing, -1 for far side). */
  faceSign?: 1 | -1;
  caliperAngleRad?: number;
  caliperAccent?: AccentKey;
}

export interface ForgedWheelHandle {
  group: THREE.Group;
  spinGroup: THREE.Group;
}

/**
 * High-craft automotive supercar wheel assembly:
 * - Lathe-profiled sculpted tire with rounded shoulders + procedural tread
 * - Deep-dish forged rim with split Y-spokes + instanced center lug bolts
 * - Cross-drilled ventilated ceramic brake rotor
 * - Stationary 6-piston monoblock brake caliper (stays fixed while spinGroup turns!)
 */
export function forgedWheel(opts: ForgedWheelOptions = {}): ForgedWheelHandle {
  const R = opts.radius ?? 0.38;
  const W = opts.width ?? 0.28;
  const halfW = W * 0.5;
  const rimR = R * 0.72;
  const face = opts.faceSign ?? 1;
  const spokes = Math.max(5, Math.round(opts.spokes ?? 5));

  const group = new THREE.Group();
  group.name = "forged_wheel";
  const spinGroup = new THREE.Group();
  spinGroup.name = "forged_wheel_spin";
  group.add(spinGroup);

  // 1. Sculpted rounded-shoulder performance tire (Lathe around Y, rotated to Z)
  const tireProfile = [
    new THREE.Vector2(rimR * 0.96, -halfW * 0.84),
    new THREE.Vector2(rimR + (R - rimR) * 0.35, -halfW * 0.99),
    new THREE.Vector2(R * 0.955, -halfW * 0.96),
    new THREE.Vector2(R, -halfW * 0.78),
    new THREE.Vector2(R, halfW * 0.78),
    new THREE.Vector2(R * 0.955, halfW * 0.96),
    new THREE.Vector2(rimR + (R - rimR) * 0.35, halfW * 0.99),
    new THREE.Vector2(rimR * 0.96, halfW * 0.84),
    new THREE.Vector2(rimR * 0.92, halfW * 0.76),
    new THREE.Vector2(rimR * 0.92, -halfW * 0.76),
    new THREE.Vector2(rimR * 0.96, -halfW * 0.84),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfile, 40);
  tireGeo.rotateX(Math.PI / 2);
  const tireMat = createSurfaceMaterial("graphite", {
    finish: "tread",
    repeat: [2, 10],
    bumpScale: 0.014,
    roughness: 0.76,
    metalness: 0.08,
    tintHex: 0x2e3138,
    lockColor: true,
  });
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  addArchitecturalEdges(tireMesh, 36, { opacity: 0.24 });
  spinGroup.add(tireMesh);

  // 2. Deep-dish forged metallic barrel + stepped rim lip
  const barrelProfile = [
    new THREE.Vector2(rimR * 0.95, -halfW * 0.8),
    new THREE.Vector2(rimR * 0.95, halfW * 0.8),
    new THREE.Vector2(rimR * 0.86, halfW * 0.82),
    new THREE.Vector2(rimR * 0.84, halfW * 0.54),
    new THREE.Vector2(rimR * 0.84, -halfW * 0.76),
    new THREE.Vector2(rimR * 0.95, -halfW * 0.8),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelProfile, 36);
  barrelGeo.rotateX(Math.PI / 2);
  const alloyMat = createSurfaceMaterial("clayLight", {
    finish: "brushed",
    repeat: [3, 3],
    roughness: 0.28,
    metalness: 0.64,
    clearcoat: 0.35,
  });
  const barrelMesh = new THREE.Mesh(barrelGeo, alloyMat);
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  addArchitecturalEdges(barrelMesh, 26, { opacity: 0.34 });
  spinGroup.add(barrelMesh);

  // 3. Sculpted concave split Y-spokes (5 pairs = 10 razor-sharp forged spokes)
  const spokeLen = rimR * 0.72;
  const spokeGeo = new THREE.BoxGeometry(spokeLen, R * 0.056, W * 0.09);
  const spokeInst = new THREE.InstancedMesh(spokeGeo, alloyMat, spokes * 2);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < spokes; i++) {
    const baseAngle = (i / spokes) * Math.PI * 2;
    for (let s = 0; s < 2; s++) {
      const sign = s === 0 ? -1 : 1;
      const a = baseAngle + sign * 0.16;
      const midR = rimR * 0.46;
      dummy.position.set(
        Math.cos(a) * midR,
        Math.sin(a) * midR,
        face * halfW * 0.44,
      );
      dummy.rotation.set(0, 0, baseAngle + sign * 0.24);
      dummy.updateMatrix();
      spokeInst.setMatrixAt(i * 2 + s, dummy.matrix);
    }
  }
  spokeInst.instanceMatrix.needsUpdate = true;
  spokeInst.castShadow = true;
  spinGroup.add(spokeInst);

  // 4. Center hub cap + 5 forged lug bolts
  const hubGeo = new THREE.CylinderGeometry(rimR * 0.24, rimR * 0.28, W * 0.44, 24);
  hubGeo.rotateX(Math.PI / 2);
  const hubMesh = new THREE.Mesh(
    hubGeo,
    createClayMaterial("graphite", { roughness: 0.36, metalness: 0.56 }),
  );
  hubMesh.position.z = face * halfW * 0.26;
  addArchitecturalEdges(hubMesh, 28);
  spinGroup.add(hubMesh);

  const lugs = fastenerRing({
    radius: rimR * 0.155,
    count: 5,
    boltRadius: R * 0.024,
    boltHeight: W * 0.14,
    axis: "z",
    tone: "clayLight",
  });
  lugs.position.z = face * halfW * 0.48;
  spinGroup.add(lugs);

  // 5. Cross-drilled carbon-ceramic brake rotor
  const rotorR = rimR * 0.78;
  const rotorGeo = new THREE.CylinderGeometry(rotorR, rotorR, W * 0.1, 32);
  rotorGeo.rotateX(Math.PI / 2);
  const rotorMat = createSurfaceMaterial("clayDark", {
    finish: "brushed",
    repeat: [4, 4],
    roughness: 0.34,
    metalness: 0.72,
    tintHex: 0xa4a8b0,
  });
  const rotorMesh = new THREE.Mesh(rotorGeo, rotorMat);
  rotorMesh.position.z = face * halfW * 0.04;
  addArchitecturalEdges(rotorMesh, 28, { opacity: 0.35 });
  spinGroup.add(rotorMesh);

  // Instanced radial brake cooling drill holes (1 draw call)
  const holeCount = 24;
  const holeGeo = new THREE.CylinderGeometry(R * 0.013, R * 0.013, W * 0.115, 6);
  holeGeo.rotateX(Math.PI / 2);
  const holeInst = new THREE.InstancedMesh(
    holeGeo,
    createClayMaterial("graphite", { roughness: 0.85, metalness: 0.1 }),
    holeCount,
  );
  for (let i = 0; i < holeCount; i++) {
    const a = (i / holeCount) * Math.PI * 2;
    const hr = rotorR * (i % 2 === 0 ? 0.68 : 0.84);
    dummy.position.set(Math.cos(a) * hr, Math.sin(a) * hr, face * halfW * 0.04);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    holeInst.setMatrixAt(i, dummy.matrix);
  }
  holeInst.instanceMatrix.needsUpdate = true;
  spinGroup.add(holeInst);

  // 6. Stationary 6-piston monoblock brake caliper (attached to group, NOT spinGroup)
  const calAngle = opts.caliperAngleRad ?? Math.PI * 0.82;
  const calR = rotorR * 0.82;
  const calGeo = new THREE.BoxGeometry(R * 0.19, R * 0.36, W * 0.24);
  const calMat = createSurfaceMaterial("graphite", {
    roughness: 0.3,
    metalness: 0.4,
    clearcoat: 0.65,
    tintHex: opts.caliperAccent ? ACCENT_TOKENS[opts.caliperAccent] : 0xb83227,
    lockColor: true,
  });
  const caliper = new THREE.Mesh(calGeo, calMat);
  caliper.position.set(
    Math.cos(calAngle) * calR,
    Math.sin(calAngle) * calR,
    face * halfW * 0.06,
  );
  caliper.rotation.z = calAngle;
  addArchitecturalEdges(caliper, 22);
  group.add(caliper);

  return { group, spinGroup };
}

/* -------------------------------------------------------------------------- */
/*  7. strut & strutBatch — Single-Call Structural Linkages / Suspension Arms */
/* -------------------------------------------------------------------------- */

export interface StrutOptions {
  from: [number, number, number];
  to: [number, number, number];
  r?: number;
  tone?: MonochromeKey;
  finish?: SurfaceFinish;
  segments?: number;
}

/**
 * Create a single cylindrical structural rod / linkage / brace connecting `from` to `to`.
 */
export function strut(opts: StrutOptions): THREE.Mesh {
  const v0 = new THREE.Vector3(...opts.from);
  const v1 = new THREE.Vector3(...opts.to);
  const dir = v1.clone().sub(v0);
  const len = Math.max(1e-3, dir.length());
  const geo = new THREE.CylinderGeometry(
    opts.r ?? 0.03,
    opts.r ?? 0.03,
    len,
    Math.max(6, opts.segments ?? 10),
  );
  const mat = createSurfaceMaterial(opts.tone ?? "clayMid", {
    finish: opts.finish ?? "brushed",
    roughness: 0.42,
    metalness: 0.46,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "strut";
  mesh.position.copy(v0).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addArchitecturalEdges(mesh, 26);
  return mesh;
}

export interface StrutSegment {
  from: [number, number, number];
  to: [number, number, number];
  r?: number;
}

export interface StrutBatchOptions {
  segments: StrutSegment[];
  r?: number;
  tone?: MonochromeKey;
  finish?: SurfaceFinish;
  radialSegments?: number;
}

/**
 * Render an entire truss, suspension wishbone set, roll cage, or pylon array
 * in a SINGLE WebGL draw call via InstancedMesh.
 */
export function strutBatch(opts: StrutBatchOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "strut_batch";
  const segs = opts.segments;
  if (!segs || segs.length === 0) return group;

  const baseR = Math.max(1e-3, opts.r ?? 0.025);
  const geo = new THREE.CylinderGeometry(
    1,
    1,
    1,
    Math.max(6, opts.radialSegments ?? 10),
  );
  const mat = createSurfaceMaterial(opts.tone ?? "clayMid", {
    finish: opts.finish ?? "brushed",
    roughness: 0.42,
    metalness: 0.46,
  });
  const inst = new THREE.InstancedMesh(geo, mat, segs.length);
  const up = new THREE.Vector3(0, 1, 0);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const mtx = new THREE.Matrix4();

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    v0.set(...s.from);
    v1.set(...s.to);
    dir.copy(v1).sub(v0);
    const len = Math.max(1e-3, dir.length());
    mid.copy(v0).addScaledVector(dir, 0.5);
    quat.setFromUnitVectors(up, dir.divideScalar(len));
    const r = Math.max(1e-3, s.r ?? baseR);
    scale.set(r, len, r);
    mtx.compose(mid, quat, scale);
    inst.setMatrixAt(i, mtx);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = true;
  group.add(inst);
  return group;
}
