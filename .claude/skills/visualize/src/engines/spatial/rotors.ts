import * as THREE from "three";
import {
  type MonochromeKey,
  DEG2RAD,
  createClayMaterial,
  configureSolidMesh,
} from "./materials.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 1: cutawayCylinder                                              */
/* -------------------------------------------------------------------------- */

export interface CutawayCylinderOptions {
  length: number;
  rOuter: number;
  rInner: number;
  rOuterEnd?: number;
  rInnerEnd?: number;
  openDeg?: number;
  startDeg?: number;
  x0?: number;
  axis?: "x" | "y" | "z";
  tone?: MonochromeKey;
  metalness?: number;
  roughness?: number;
  segments?: number;
  edgeThresholdDeg?: number;
}

/**
 * Build a watertight, thick-walled revolved cutaway cylinder or tapered cone
 * along the X-axis, with closed outer wall, inner wall, front/back annular end
 * rims, and closed longitudinal cut faces.
 */
export function buildCutawayCylinderGeometry(
  opts: CutawayCylinderOptions,
): THREE.BufferGeometry {
  const length = Math.max(1e-4, opts.length);
  const xA = opts.x0 ?? -length / 2;
  const xB = xA + length;

  const roA = Math.max(1e-4, opts.rOuter);
  const riA = Math.max(0, Math.min(roA - 1e-4, opts.rInner));
  const roB = Math.max(1e-4, opts.rOuterEnd ?? roA);
  const riB = Math.max(0, Math.min(roB - 1e-4, opts.rInnerEnd ?? riA));

  const openDeg = Math.max(0, Math.min(359, opts.openDeg ?? 135));
  const isCutaway = openDeg > 0.01;
  const sweepRad = (360 - openDeg) * DEG2RAD;
  const segs = Math.max(8, Math.round(opts.segments ?? 84));

  // Center the cutaway opening at +45° (front-top toward +Y, +Z camera).
  const thetaStart =
    opts.startDeg !== undefined
      ? opts.startDeg * DEG2RAD
      : isCutaway
        ? (45 + openDeg / 2) * DEG2RAD
        : 0;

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

  const thetas: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const frac = i / segs;
    thetas.push(
      isCutaway
        ? thetaStart + frac * sweepRad
        : thetaStart + (i === segs ? 0 : frac * Math.PI * 2),
    );
  }

  // Helper: normalize tapered wall normal components
  const outerSlopeX = -(roB - roA);
  const outerNormLen = Math.hypot(outerSlopeX, length) || 1;
  const outerNx = outerSlopeX / outerNormLen;
  const outerNr = length / outerNormLen;

  const innerSlopeX = riB - riA;
  const innerNormLen = Math.hypot(innerSlopeX, length) || 1;
  const innerNx = innerSlopeX / innerNormLen;
  const innerNr = -length / innerNormLen;

  // 1. Outer curved wall (outward normal)
  const outerStartIdx = positions.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = thetas[i] ?? 0;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const u = i / segs;
    pushVertex(xA, roA * s, roA * c, outerNx, outerNr * s, outerNr * c, u, 0);
    pushVertex(xB, roB * s, roB * c, outerNx, outerNr * s, outerNr * c, u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = outerStartIdx + i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, d, a, d, c);
  }

  // 2. Inner curved wall (inward normal)
  const innerStartIdx = positions.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = thetas[i] ?? 0;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const u = i / segs;
    pushVertex(xA, riA * s, riA * c, innerNx, innerNr * s, innerNr * c, u, 0);
    pushVertex(xB, riB * s, riB * c, innerNx, innerNr * s, innerNr * c, u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = innerStartIdx + i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, d, b, a, c, d);
  }

  // 3. Start annular end rim at x = xA (normal = -X)
  const startRimIdx = positions.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = thetas[i] ?? 0;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const u = i / segs;
    pushVertex(xA, riA * s, riA * c, -1, 0, 0, u, 0);
    pushVertex(xA, roA * s, roA * c, -1, 0, 0, u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const in0 = startRimIdx + i * 2;
    const out0 = in0 + 1;
    const in1 = in0 + 2;
    const out1 = in0 + 3;
    indices.push(in0, out0, out1, in0, out1, in1);
  }

  // 4. End annular end rim at x = xB (normal = +X)
  const endRimIdx = positions.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = thetas[i] ?? 0;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const u = i / segs;
    pushVertex(xB, riB * s, riB * c, 1, 0, 0, u, 0);
    pushVertex(xB, roB * s, roB * c, 1, 0, 0, u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const in0 = endRimIdx + i * 2;
    const out0 = in0 + 1;
    const in1 = in0 + 2;
    const out1 = in0 + 3;
    indices.push(in0, out1, out0, in0, in1, out1);
  }

  // 5 & 6. Closed longitudinal cut faces if cutaway is open
  if (isCutaway) {
    // Cut face 1 at thetaStart: outward normal points in -theta = (0, -cos, sin)
    const t0 = thetas[0] ?? thetaStart;
    const s0 = Math.sin(t0);
    const c0 = Math.cos(t0);
    const f1aIn = pushVertex(xA, riA * s0, riA * c0, 0, -c0, s0, 0, 0);
    const f1bIn = pushVertex(xB, riB * s0, riB * c0, 0, -c0, s0, 1, 0);
    const f1bOut = pushVertex(xB, roB * s0, roB * c0, 0, -c0, s0, 1, 1);
    const f1aOut = pushVertex(xA, roA * s0, roA * c0, 0, -c0, s0, 0, 1);
    indices.push(f1aIn, f1bIn, f1bOut, f1aIn, f1bOut, f1aOut);

    // Cut face 2 at thetaEnd: outward normal points in +theta = (0, cos, -sin)
    const t1 = thetas[segs] ?? thetaStart + sweepRad;
    const s1 = Math.sin(t1);
    const c1 = Math.cos(t1);
    const f2aIn = pushVertex(xA, riA * s1, riA * c1, 0, c1, -s1, 0, 0);
    const f2bIn = pushVertex(xB, riB * s1, riB * c1, 0, c1, -s1, 1, 0);
    const f2bOut = pushVertex(xB, roB * s1, roB * c1, 0, c1, -s1, 1, 1);
    const f2aOut = pushVertex(xA, roA * s1, roA * c1, 0, c1, -s1, 0, 1);
    indices.push(f2aIn, f2bOut, f2bIn, f2aIn, f2aOut, f2bOut);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  const axis = opts.axis ?? "x";
  if (axis === "y") {
    // Rotate +X -> +Y and align cutaway opening to +15° in XZ (+Z/+X toward hero camera,
    // matching glassVessel, liquidVolume, and gasVolume cut planes).
    geo.rotateZ(Math.PI / 2);
    geo.rotateY(Math.PI / 3);
  } else if (axis === "z") {
    // Rotate +X -> +Z with cutaway opening facing +X/+Y toward the hero camera.
    geo.rotateY(-Math.PI / 2);
    geo.rotateZ(-Math.PI / 2);
  }

  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function cutawayCylinder(opts: CutawayCylinderOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "cutawayCylinder";

  const geo = buildCutawayCylinderGeometry(opts);
  const mat = createClayMaterial(opts.tone ?? "clayLight", {
    metalness: opts.metalness,
    roughness: opts.roughness,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "cutawayCylinder_shell";
  configureSolidMesh(mesh, opts.edgeThresholdDeg ?? 26);

  group.add(mesh);
  group.userData.shellMesh = mesh;
  return group;
}

/* -------------------------------------------------------------------------- */
/*  Primitive 2: bladeRing                                                    */
/* -------------------------------------------------------------------------- */

export interface BladeRingOptions {
  rHub: number;
  rTip: number;
  blades: number;
  chord?: number;
  thick?: number;
  twistDeg?: number;
  pitchDeg?: number;
  noseLen?: number;
  x?: number;
  hubLength?: number;
  tone?: MonochromeKey;
  hubTone?: MonochromeKey;
}

/**
 * Build a single 3D twisted airfoil blade geometry extending radially along +Y
 * from `rRoot` to `rTip`, with closed root and tip caps.
 */
function buildTwistedAirfoilBladeGeometry(
  rRoot: number,
  rTip: number,
  chord: number,
  thick: number,
  pitchDeg: number,
  twistDeg: number,
): THREE.BufferGeometry {
  const spanSteps = 8;
  const halfProfile = 7; // 14-point closed loop around airfoil
  const ringPts = halfProfile * 2;

  // Build normalized airfoil cross-section coordinates (u in [-0.5, 0.5], v thickness)
  const profU: number[] = [];
  const profV: number[] = [];

  const nacaHalfThickness = (tNorm: number): number => {
    const x = Math.max(0, Math.min(1, tNorm));
    return (
      5 *
      (0.2969 * Math.sqrt(x) -
        0.126 * x -
        0.3516 * x * x +
        0.2843 * x * x * x -
        0.1015 * x * x * x * x)
    );
  };
  const camberLine = (tNorm: number): number => {
    const x = Math.max(0, Math.min(1, tNorm));
    return 0.065 * 4 * x * (1 - x);
  };

  // Upper surface from leading edge (0) to trailing edge (1)
  for (let j = 0; j < halfProfile; j++) {
    const frac = j / halfProfile;
    const tNorm = 0.5 * (1 - Math.cos(Math.PI * frac)); // cosine spacing for crisp LE/TE
    const halfT = Math.max(0.08, nacaHalfThickness(tNorm));
    profU.push(tNorm - 0.5);
    profV.push(camberLine(tNorm) + halfT * 0.5);
  }
  // Lower surface from trailing edge (1) back to leading edge (0)
  for (let j = 0; j < halfProfile; j++) {
    const frac = j / halfProfile;
    const tNorm = 0.5 * (1 + Math.cos(Math.PI * frac));
    const halfT = Math.max(0.08, nacaHalfThickness(tNorm));
    profU.push(tNorm - 0.5);
    profV.push(camberLine(tNorm) - halfT * 0.5);
  }

  const positions: number[] = [];
  const indices: number[] = [];

  const sampleStation = (u: number): [number, number, number][] => {
    const r = rRoot + (rTip - rRoot) * u;
    const localChord = chord * (0.86 + 0.2 * Math.sin(u * Math.PI) - 0.06 * u);
    const localThick = thick * (1.15 - 0.5 * u);
    const angle = (pitchDeg + twistDeg * u) * DEG2RAD;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const pts: [number, number, number][] = [];

    for (let j = 0; j < ringPts; j++) {
      const lx = (profU[j] ?? 0) * localChord;
      const lz = (profV[j] ?? 0) * localThick;
      const wx = lx * cosA - lz * sinA;
      const wz = lx * sinA + lz * cosA;
      pts.push([wx, r, wz]);
    }
    return pts;
  };

  const rings: number[][] = [];
  for (let i = 0; i <= spanSteps; i++) {
    const u = i / spanSteps;
    const pts = sampleStation(u);
    const row: number[] = [];
    for (const pt of pts) {
      row.push(positions.length / 3);
      positions.push(pt[0], pt[1], pt[2]);
    }
    rings.push(row);
  }

  // Stitch side loft quads
  for (let i = 0; i < spanSteps; i++) {
    const rowA = rings[i];
    const rowB = rings[i + 1];
    if (!rowA || !rowB) continue;
    for (let j = 0; j < ringPts; j++) {
      const jNext = (j + 1) % ringPts;
      const a = rowA[j]!;
      const b = rowA[jNext]!;
      const c = rowB[j]!;
      const d = rowB[jNext]!;
      indices.push(a, c, d, a, d, b);
    }
  }

  // Cap root (normal -Y)
  const rootPts = sampleStation(0);
  const rootCenterIdx = positions.length / 3;
  let rcx = 0;
  let rcz = 0;
  for (const pt of rootPts) {
    rcx += pt[0];
    rcz += pt[2];
  }
  positions.push(rcx / ringPts, rRoot, rcz / ringPts);
  const rootRingStart = positions.length / 3;
  for (const pt of rootPts) {
    positions.push(pt[0], pt[1], pt[2]);
  }
  for (let j = 0; j < ringPts; j++) {
    const jNext = (j + 1) % ringPts;
    indices.push(rootCenterIdx, rootRingStart + j, rootRingStart + jNext);
  }

  // Cap tip (normal +Y)
  const tipPts = sampleStation(1);
  const tipCenterIdx = positions.length / 3;
  let tcx = 0;
  let tcz = 0;
  for (const pt of tipPts) {
    tcx += pt[0];
    tcz += pt[2];
  }
  positions.push(tcx / ringPts, rTip, tcz / ringPts);
  const tipRingStart = positions.length / 3;
  for (const pt of tipPts) {
    positions.push(pt[0], pt[1], pt[2]);
  }
  for (let j = 0; j < ringPts; j++) {
    const jNext = (j + 1) % ringPts;
    indices.push(tipCenterIdx, tipRingStart + jNext, tipRingStart + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Create a 3D pitched, twisted airfoil-profiled bladed rotor around the X-axis,
 * complete with turned hub and optional aerodynamic spinner nose cone.
 */
export function bladeRing(opts: BladeRingOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "bladeRing";
  group.position.x = opts.x ?? 0;

  const rHub = Math.max(0.04, opts.rHub);
  const rTip = Math.max(rHub + 0.05, opts.rTip);
  const bladeCount = Math.max(1, Math.round(opts.blades));
  const span = rTip - rHub;
  const chord = opts.chord ?? span * 0.42;
  const thick = opts.thick ?? chord * 0.14;
  const twistDeg = opts.twistDeg ?? 32;
  const pitchDeg = opts.pitchDeg ?? 22;
  const hubLength = opts.hubLength ?? chord * 1.15;

  // Turned hub along X-axis
  const hubGeo = new THREE.CylinderGeometry(rHub, rHub, hubLength, 32);
  hubGeo.rotateZ(Math.PI / 2);
  const hubMat = createClayMaterial(opts.hubTone ?? "clayDark", {
    roughness: 0.52,
    metalness: 0.26,
  });
  const hubMesh = new THREE.Mesh(hubGeo, hubMat);
  hubMesh.name = "bladeRing_hub";
  configureSolidMesh(hubMesh, 22);
  group.add(hubMesh);

  // Optional aerodynamic ogive spinner nose cone pointing toward -X
  let spinnerMesh: THREE.Mesh | null = null;
  if (opts.noseLen && opts.noseLen > 0) {
    const noseLen = opts.noseLen;
    const lathePts: THREE.Vector2[] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps; // 0 = tip, 1 = hub base
      const y = t * noseLen;
      // Smooth aerodynamic tangent-ogive / parabolic profile
      const radius = rHub * Math.pow(t, 0.62);
      lathePts.push(new THREE.Vector2(Math.max(0.001, radius), y));
    }
    const spinnerGeo = new THREE.LatheGeometry(lathePts, 32);
    // LatheGeometry revolves around +Y (tip at y=0, base at y=noseLen).
    // Rotate -90° around Z so tip is at x = -noseLen and base sits flush at x = 0.
    spinnerGeo.rotateZ(-Math.PI / 2);
    spinnerGeo.translate(-hubLength / 2 - noseLen, 0, 0);
    // Wait: let's verify coordinates!
    // Under rotateZ(-PI/2): (x, y, z) -> (y, -x, z).
    // So y=0 (tip) -> x=0, and y=noseLen (base) -> x=+noseLen!
    // Translating by x = -hubLength/2 - noseLen puts tip at -hubLength/2 - noseLen
    // and base at -hubLength/2 (flush with front of hub!).
    spinnerGeo.computeVertexNormals();
    const spinnerMat = createClayMaterial(opts.hubTone ?? "clayDark", {
      roughness: 0.44,
      metalness: 0.3,
    });
    spinnerMesh = new THREE.Mesh(spinnerGeo, spinnerMat);
    spinnerMesh.name = "bladeRing_spinner";
    configureSolidMesh(spinnerMesh, 24);
    group.add(spinnerMesh);
  }

  // Twisted airfoil blades
  const bladeGeo = buildTwistedAirfoilBladeGeometry(
    rHub * 0.94,
    rTip,
    chord,
    thick,
    pitchDeg,
    twistDeg,
  );
  const bladeMat = createClayMaterial(opts.tone ?? "clayLight", {
    roughness: 0.68,
    metalness: 0.14,
  });

  const bladeMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < bladeCount; i++) {
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.name = `bladeRing_blade_${i}`;
    blade.rotation.x = (i / bladeCount) * Math.PI * 2;
    configureSolidMesh(blade, 24);
    group.add(blade);
    bladeMeshes.push(blade);
  }

  group.userData.bladeMeshes = bladeMeshes;
  group.userData.hubMesh = hubMesh;
  group.userData.spinnerMesh = spinnerMesh;
  return group;
}
