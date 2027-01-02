import * as THREE from "three";
import {
  type AccentKey,
  DEG2RAD,
  addArchitecturalEdges,
  resolveAccentHex,
} from "./materials.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 9: glassVessel                                                  */
/* -------------------------------------------------------------------------- */

export interface GlassVesselOptions {
  height: number;
  rOuter: number;
  rInner: number;
  rOuterTop?: number;
  rInnerTop?: number;
  y0?: number;
  openDeg?: number;
  startDeg?: number;
  neckHeight?: number;
  neckROuter?: number;
  neckRInner?: number;
  shoulderHeight?: number;
  baseThick?: number;
  opacity?: number;
  segments?: number;
  axis?: "y" | "x";
  color?: number;
  edgeThresholdDeg?: number;
}

/**
 * Build a watertight, thick-walled cutaway vessel along the Y-axis with solid
 * base disc, cylindrical or tapered body wall, optional tapered shoulder + neck,
 * and closed longitudinal cut faces. Cutaway opening defaults to facing +Z/+X.
 */
export function buildGlassVesselGeometry(
  opts: GlassVesselOptions,
): THREE.BufferGeometry {
  const height = Math.max(0.05, opts.height);
  const y0 = opts.y0 ?? 0;
  const rOuter = Math.max(0.04, opts.rOuter);
  const rInner = Math.max(0.01, Math.min(rOuter - 0.005, opts.rInner));
  const rOuterTop = Math.max(0.04, opts.rOuterTop ?? rOuter);
  const rInnerTop = Math.max(0.01, Math.min(rOuterTop - 0.005, opts.rInnerTop ?? rInner));
  const baseThick = Math.max(0.01, Math.min(height * 0.45, opts.baseThick ?? 0.14));

  const hasNeck = typeof opts.neckHeight === "number" && opts.neckHeight > 1e-3;
  const neckHeight = hasNeck ? opts.neckHeight! : 0;
  const neckROuter = hasNeck
    ? Math.max(0.03, Math.min(rOuterTop, opts.neckROuter ?? rOuterTop * 0.42))
    : rOuterTop;
  const neckRInner = hasNeck
    ? Math.max(
        0.01,
        Math.min(neckROuter - 0.005, opts.neckRInner ?? neckROuter * 0.72),
      )
    : rInnerTop;

  const openDeg = Math.max(0, Math.min(359, opts.openDeg ?? 125));
  const isCutaway = openDeg > 0.01;
  const sweepRad = (360 - openDeg) * DEG2RAD;
  const segs = Math.max(12, Math.round(opts.segments ?? 48));

  // Center cutaway opening at +15° in XZ (+Z/+X toward hero 3/4 cameras)
  const thetaStart =
    opts.startDeg !== undefined
      ? opts.startDeg * DEG2RAD
      : isCutaway
        ? (15 + openDeg / 2) * DEG2RAD
        : 0;

  const thetas: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const frac = i / segs;
    thetas.push(
      isCutaway
        ? thetaStart + frac * sweepRad
        : thetaStart + (i === segs ? 0 : frac * Math.PI * 2),
    );
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushVertex = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
  ): number => {
    const idx = positions.length / 3;
    positions.push(px, py, pz);
    normals.push(nx, ny, nz);
    uvs.push(u, v);
    return idx;
  };

  // Helper: add a revolved conical/cylindrical wall strip around Y
  // Cross-section: x = r * sin(t), z = r * cos(t). Outward normal when outward=true.
  const addRevolvedStrip = (
    yA: number,
    rA: number,
    yB: number,
    rB: number,
    outward: boolean,
  ): void => {
    const dy = yB - yA;
    const dr = rB - rA;
    const len = Math.hypot(dy, dr) || 1;
    // Outward normal for ascending wall (yA -> yB): nr = dy/len, ny = -dr/len
    const sign = outward ? 1 : -1;
    const nr = (sign * dy) / len;
    const ny = (-sign * dr) / len;

    const startIdx = positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = thetas[i] ?? 0;
      const s = Math.sin(t);
      const c = Math.cos(t);
      const u = i / segs;
      pushVertex(rA * s, yA, rA * c, nr * s, ny, nr * c, u, 0);
      pushVertex(rB * s, yB, rB * c, nr * s, ny, nr * c, u, 1);
    }
    for (let i = 0; i < segs; i++) {
      const a = startIdx + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (outward) {
        indices.push(a, c, d, a, d, b);
      } else {
        indices.push(a, d, c, a, b, d);
      }
    }
  };

  // Helper: add a flat horizontal sector disc around Y at height y (r = 0..rMax)
  const addSectorDisc = (y: number, rMax: number, normalY: 1 | -1): void => {
    const centerIdx = pushVertex(0, y, 0, 0, normalY, 0, 0.5, 0.5);
    const rimStart = positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = thetas[i] ?? 0;
      const s = Math.sin(t);
      const c = Math.cos(t);
      pushVertex(rMax * s, y, rMax * c, 0, normalY, 0, 0.5 + 0.5 * s, 0.5 + 0.5 * c);
    }
    for (let i = 0; i < segs; i++) {
      const r0 = rimStart + i;
      const r1 = rimStart + i + 1;
      if (normalY > 0) {
        indices.push(centerIdx, r0, r1);
      } else {
        indices.push(centerIdx, r1, r0);
      }
    }
  };

  // Helper: add a flat horizontal annular rim at height y (rIn..rOut)
  const addAnnularRim = (
    y: number,
    rIn: number,
    rOut: number,
    normalY: 1 | -1,
  ): void => {
    const rimStart = positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = thetas[i] ?? 0;
      const s = Math.sin(t);
      const c = Math.cos(t);
      const u = i / segs;
      pushVertex(rIn * s, y, rIn * c, 0, normalY, 0, u, 0);
      pushVertex(rOut * s, y, rOut * c, 0, normalY, 0, u, 1);
    }
    for (let i = 0; i < segs; i++) {
      const in0 = rimStart + i * 2;
      const out0 = in0 + 1;
      const in1 = in0 + 2;
      const out1 = in0 + 3;
      if (normalY > 0) {
        indices.push(in0, out0, out1, in0, out1, in1);
      } else {
        indices.push(in0, out1, out0, in0, in1, out1);
      }
    }
  };

  // Helper: add a longitudinal cut-face quad in the radial half-plane at angle t
  // Quad corners in (r, y): (rA0, yA), (rA1, yA), (rB1, yB), (rB0, yB) with rA1 > rA0
  const addCutQuad = (
    t: number,
    isStartFace: boolean,
    rA0: number,
    rA1: number,
    yA: number,
    rB0: number,
    rB1: number,
    yB: number,
  ): void => {
    const s = Math.sin(t);
    const c = Math.cos(t);
    // Tangent along +theta is (c, 0, -s).
    // At thetaStart, outward normal points in -theta = (-c, 0, s).
    // At thetaEnd, outward normal points in +theta = (c, 0, -s).
    const nx = isStartFace ? -c : c;
    const nz = isStartFace ? s : -s;
    const v0 = pushVertex(rA0 * s, yA, rA0 * c, nx, 0, nz, 0, 0);
    const v1 = pushVertex(rA1 * s, yA, rA1 * c, nx, 0, nz, 1, 0);
    const v2 = pushVertex(rB1 * s, yB, rB1 * c, nx, 0, nz, 1, 1);
    const v3 = pushVertex(rB0 * s, yB, rB0 * c, nx, 0, nz, 0, 1);
    if (isStartFace) {
      indices.push(v0, v1, v2, v0, v2, v3);
    } else {
      indices.push(v0, v2, v1, v0, v3, v2);
    }
  };

  // Helper: watertight 3-triangle base cut face avoiding T-junction at (rInner, yBase)
  const addBaseCutFace = (t: number, isStartFace: boolean): void => {
    const s = Math.sin(t);
    const c = Math.cos(t);
    const nx = isStartFace ? -c : c;
    const nz = isStartFace ? s : -s;
    const b0 = pushVertex(0, y0, 0, nx, 0, nz, 0, 0);
    const b1 = pushVertex(rOuter * s, y0, rOuter * c, nx, 0, nz, 1, 0);
    const tOut = pushVertex(rOuter * s, yBase, rOuter * c, nx, 0, nz, 1, 1);
    const tIn = pushVertex(rInner * s, yBase, rInner * c, nx, 0, nz, rInner / rOuter, 1);
    const t0 = pushVertex(0, yBase, 0, nx, 0, nz, 0, 1);
    if (isStartFace) {
      indices.push(b0, b1, tIn, b0, tIn, t0, b1, tOut, tIn);
    } else {
      indices.push(b0, tIn, b1, b0, t0, tIn, b1, tIn, tOut);
    }
  };

  // Build section ring stack: [y, rInner, rOuter] from yBase up to yTop
  const yBase = y0 + baseThick;
  const yBodyTop = y0 + height;

  interface WallSection {
    yA: number;
    yB: number;
    rInA: number;
    rInB: number;
    rOutA: number;
    rOutB: number;
  }
  const sections: WallSection[] = [];

  if (hasNeck) {
    const availH = Math.max(0.05, yBodyTop - yBase);
    const defaultShoulderH = Math.max(0.16, (rOuterTop - neckROuter) * 0.48);
    const shoulderH = Math.min(
      availH * 0.34,
      Math.max(0.04, opts.shoulderHeight ?? defaultShoulderH),
    );
    const yShoulderStart = yBodyTop - shoulderH;

    // Straight / gently tapered main body below shoulder
    sections.push({
      yA: yBase,
      yB: yShoulderStart,
      rInA: rInner,
      rInB: rInnerTop,
      rOutA: rOuter,
      rOutB: rOuterTop,
    });
    // Tapered shoulder into bottle neck
    sections.push({
      yA: yShoulderStart,
      yB: yBodyTop,
      rInA: rInnerTop,
      rInB: neckRInner,
      rOutA: rOuterTop,
      rOutB: neckROuter,
    });
    // Cylindrical neck
    sections.push({
      yA: yBodyTop,
      yB: yBodyTop + neckHeight,
      rInA: neckRInner,
      rInB: neckRInner,
      rOutA: neckROuter,
      rOutB: neckROuter,
    });
  } else {
    sections.push({
      yA: yBase,
      yB: yBodyTop,
      rInA: rInner,
      rInB: rInnerTop,
      rOutA: rOuter,
      rOutB: rOuterTop,
    });
  }

  // 1. Solid bottom base disc (y0 .. yBase)
  addSectorDisc(y0, rOuter, -1);
  addRevolvedStrip(y0, rOuter, yBase, rOuter, true);
  addSectorDisc(yBase, rInner, 1);

  // 2. Wall sections (outer wall + inner cavity wall)
  for (const sec of sections) {
    addRevolvedStrip(sec.yA, sec.rOutA, sec.yB, sec.rOutB, true);
    addRevolvedStrip(sec.yA, sec.rInA, sec.yB, sec.rInB, false);
  }

  // 3. Top annular rim
  const topSec = sections[sections.length - 1]!;
  addAnnularRim(topSec.yB, topSec.rInB, topSec.rOutB, 1);

  // 4. Longitudinal cutaway wall faces (base + every wall section)
  if (isCutaway) {
    const t0 = thetas[0] ?? thetaStart;
    const t1 = thetas[segs] ?? thetaStart + sweepRad;
    for (const [t, isStart] of [
      [t0, true],
      [t1, false],
    ] as const) {
      // Watertight base cross-section connecting (0..rOuter, y0) to (0..rInner..rOuter, yBase)
      addBaseCutFace(t, isStart);
      // Wall section cross-section quads from rInner to rOuter
      for (const sec of sections) {
        addCutQuad(
          t,
          isStart,
          sec.rInA,
          sec.rOutA,
          sec.yA,
          sec.rInB,
          sec.rOutB,
          sec.yB,
        );
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Translucent architectural frosted-glass cutaway bottle/vessel along the Y-axis
 * (or X-axis) with thick glass walls, solid bottom disc, optional shoulder & neck,
 * and crisp architectural contour lines.
 */
export function glassVessel(opts: GlassVesselOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "glassVessel";
  group.userData.isGlass = true;

  const opacity = opts.opacity ?? 0.34;
  const geo = buildGlassVesselGeometry(opts);

  const mat = new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xeef3f6,
    roughness: 0.18,
    metalness: 0.08,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  mat.userData.isGlass = true;
  mat.userData.baseColorHex = opts.color ?? 0xeef3f6;
  mat.userData.baseOpacity = opacity;
  mat.userData.baseTransparent = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "glassVessel_shell";
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 5;
  mesh.userData.isGlass = true;
  addArchitecturalEdges(mesh, opts.edgeThresholdDeg ?? 20, { opacity: 0.44 });

  if (opts.axis === "x") {
    const orient = new THREE.Group();
    orient.name = "glassVessel_axisX";
    orient.rotation.z = -Math.PI / 2;
    orient.add(mesh);
    group.add(orient);
  } else {
    group.add(mesh);
  }

  group.userData.shellMesh = mesh;
  return group;
}

/* -------------------------------------------------------------------------- */
/*  Primitive 10: liquidVolume                                                */
/* -------------------------------------------------------------------------- */

export interface LiquidVolumeOptions {
  height: number;
  radius: number;
  y0?: number;
  openDeg?: number;
  startDeg?: number;
  color?: AccentKey | number;
  opacity?: number;
  segments?: number;
}

/**
 * Build a watertight cutaway solid cylinder of liquid along the Y-axis with
 * flat cutaway faces and top meniscus surface.
 */
export function buildLiquidVolumeGeometry(
  opts: LiquidVolumeOptions,
): THREE.BufferGeometry {
  const height = Math.max(0.01, opts.height);
  const radius = Math.max(0.01, opts.radius);
  const y0 = opts.y0 ?? 0;
  const y1 = y0 + height;
  const openDeg = Math.max(0, Math.min(359, opts.openDeg ?? 125));
  const isCutaway = openDeg > 0.01;
  const sweepRad = (360 - openDeg) * DEG2RAD;
  const segs = Math.max(12, Math.round(opts.segments ?? 48));

  const thetaStart =
    opts.startDeg !== undefined
      ? opts.startDeg * DEG2RAD
      : isCutaway
        ? (15 + openDeg / 2) * DEG2RAD
        : 0;

  const thetas: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const frac = i / segs;
    thetas.push(
      isCutaway
        ? thetaStart + frac * sweepRad
        : thetaStart + (i === segs ? 0 : frac * Math.PI * 2),
    );
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushVertex = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
  ): number => {
    const idx = positions.length / 3;
    positions.push(px, py, pz);
    normals.push(nx, ny, nz);
    uvs.push(u, v);
    return idx;
  };

  // 1. Outer cylindrical wall
  const wallStart = positions.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = thetas[i] ?? 0;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const u = i / segs;
    pushVertex(radius * s, y0, radius * c, s, 0, c, u, 0);
    pushVertex(radius * s, y1, radius * c, s, 0, c, u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = wallStart + i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, d, a, d, b);
  }

  // 2. Bottom disc (-Y)
  const botCenter = pushVertex(0, y0, 0, 0, -1, 0, 0.5, 0.5);
  const botRim = positions.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = thetas[i] ?? 0;
    const s = Math.sin(t);
    const c = Math.cos(t);
    pushVertex(radius * s, y0, radius * c, 0, -1, 0, 0.5 + 0.5 * s, 0.5 + 0.5 * c);
  }
  for (let i = 0; i < segs; i++) {
    indices.push(botCenter, botRim + i + 1, botRim + i);
  }

  // 3. Top meniscus disc (+Y)
  const topCenter = pushVertex(0, y1, 0, 0, 1, 0, 0.5, 0.5);
  const topRim = positions.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = thetas[i] ?? 0;
    const s = Math.sin(t);
    const c = Math.cos(t);
    pushVertex(radius * s, y1, radius * c, 0, 1, 0, 0.5 + 0.5 * s, 0.5 + 0.5 * c);
  }
  for (let i = 0; i < segs; i++) {
    indices.push(topCenter, topRim + i, topRim + i + 1);
  }

  // 4. Flat radial cutaway faces
  if (isCutaway) {
    const t0 = thetas[0] ?? thetaStart;
    const s0 = Math.sin(t0);
    const c0 = Math.cos(t0);
    const f1a = pushVertex(0, y0, 0, -c0, 0, s0, 0, 0);
    const f1b = pushVertex(radius * s0, y0, radius * c0, -c0, 0, s0, 1, 0);
    const f1c = pushVertex(radius * s0, y1, radius * c0, -c0, 0, s0, 1, 1);
    const f1d = pushVertex(0, y1, 0, -c0, 0, s0, 0, 1);
    indices.push(f1a, f1b, f1c, f1a, f1c, f1d);

    const t1 = thetas[segs] ?? thetaStart + sweepRad;
    const s1 = Math.sin(t1);
    const c1 = Math.cos(t1);
    const f2a = pushVertex(0, y0, 0, c1, 0, -s1, 0, 0);
    const f2b = pushVertex(radius * s1, y0, radius * c1, c1, 0, -s1, 1, 0);
    const f2c = pushVertex(radius * s1, y1, radius * c1, c1, 0, -s1, 1, 1);
    const f2d = pushVertex(0, y1, 0, c1, 0, -s1, 0, 1);
    indices.push(f2a, f2c, f2b, f2a, f2d, f2c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Sculpted cutaway liquid column along the Y-axis with warm/cool translucent
 * tinted material and a crisp top meniscus rim highlight.
 */
export function liquidVolume(opts: LiquidVolumeOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "liquidVolume";
  group.userData.isLiquid = true;

  const baseHex = resolveAccentHex(opts.color ?? "gold");
  const opacity = opts.opacity ?? 0.72;
  const geo = buildLiquidVolumeGeometry(opts);

  const mat = new THREE.MeshStandardMaterial({
    color: baseHex,
    emissive: baseHex,
    emissiveIntensity: 0.16,
    roughness: 0.16,
    metalness: 0.04,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  mat.userData.isLiquid = true;
  mat.userData.baseColorHex = baseHex;
  mat.userData.baseOpacity = opacity;
  mat.userData.baseTransparent = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "liquidVolume_body";
  mesh.renderOrder = 3;
  mesh.userData.isLiquid = true;
  group.add(mesh);

  // Crisp top meniscus rim highlight catching studio key light
  const yTop = (opts.y0 ?? 0) + Math.max(0.01, opts.height);
  const radius = Math.max(0.01, opts.radius);
  const openDeg = Math.max(0, Math.min(359, opts.openDeg ?? 125));
  const isCutaway = openDeg > 0.01;
  const sweepRad = (360 - openDeg) * DEG2RAD;
  const segs = Math.max(12, Math.round(opts.segments ?? 48));
  const thetaStart =
    opts.startDeg !== undefined
      ? opts.startDeg * DEG2RAD
      : isCutaway
        ? (15 + openDeg / 2) * DEG2RAD
        : 0;

  const rimPts: THREE.Vector3[] = [];
  if (isCutaway) {
    rimPts.push(new THREE.Vector3(0, yTop + 0.004, 0));
  }
  for (let i = 0; i <= segs; i++) {
    const frac = i / segs;
    const t = isCutaway ? thetaStart + frac * sweepRad : thetaStart + frac * Math.PI * 2;
    rimPts.push(new THREE.Vector3(radius * Math.sin(t), yTop + 0.004, radius * Math.cos(t)));
  }
  if (isCutaway) {
    rimPts.push(new THREE.Vector3(0, yTop + 0.004, 0));
  }

  const meniscusGeo = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(rimPts, false, "centripetal", 0.05),
    Math.max(24, segs + 8),
    Math.max(0.008, radius * 0.015),
    8,
    false,
  );
  const meniscusColor = new THREE.Color(baseHex).lerp(new THREE.Color(0xffffff), 0.45);
  const meniscusMat = new THREE.MeshStandardMaterial({
    color: meniscusColor,
    emissive: meniscusColor,
    emissiveIntensity: 0.35,
    roughness: 0.14,
    metalness: 0.06,
    transparent: true,
    opacity: Math.min(0.95, opacity + 0.16),
    depthWrite: false,
  });
  meniscusMat.userData.isLiquid = true;
  meniscusMat.userData.baseColorHex = meniscusColor.getHex();
  meniscusMat.userData.baseOpacity = meniscusMat.opacity;
  meniscusMat.userData.baseTransparent = true;

  const meniscusMesh = new THREE.Mesh(meniscusGeo, meniscusMat);
  meniscusMesh.name = "liquidVolume_meniscus";
  meniscusMesh.renderOrder = 4;
  meniscusMesh.userData.isLiquid = true;
  group.add(meniscusMesh);

  group.userData.liquidMesh = mesh;
  group.userData.meniscusMesh = meniscusMesh;
  return group;
}
