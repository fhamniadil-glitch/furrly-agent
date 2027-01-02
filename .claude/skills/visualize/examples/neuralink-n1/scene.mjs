/*
 * VERIFIED_ARCHITECTURE — Neuralink N1 Brain-Computer Interface Implant (KeyShot 3D Cutaway)
 * - Scale: 1.0 scene unit = 10 mm (1 cm).
 * - N1 Titanium Coin: 23.5 mm dia (r = 1.18) x 8.0 mm tall (y = 0.42..1.22), seated completely flush
 *   inside a 24.2 mm cranial opening in a curved 3-layer skull vault (outer cortical table, spongy
 *   diploe layer, inner cortical table) + flush dura mater ring beneath a peel-back translucent scalp.
 * - Internal 128 deg front cutaway stack (top -> bottom):
 *     1. Sapphire/ceramic RF-transparent top window (y = 1.16..1.22) + hermetic gold seal ring
 *     2. Flat spiral copper inductive charging coil (7 capped concentric windings, y = 1.065..1.125)
 *     3. Solid sintered ferrite eddy-current shield (y = 1.015..1.055) blocking battery heating
 *     4. Solid rechargeable Li-ion coin battery cell (y = 0.84..1.01) on precision standoffs
 *     5. Custom N1 ultra-low-power silicon brain chip + gold wire-bond PCB (y = 0.64..0.79)
 *     6. Hermetic sapphire feedthrough disk, 24 vertical gold pins, & thread bonding collar (y = 0.42..0.65)
 * - Sculpted folded motor cortex (gyri & sulci, y = -0.78..+0.12) with a translucent front-quadrant
 *   gray-matter anatomical window exposing cortical layers II-V so ALL gold electrode sensor pads and
 *   firing neurons visibly sit INSIDE living brain tissue (zero electrodes floating in CSF space!).
 * - Flexible hair-thin polyimide threads (64 in Gen 1 / 128 slimmer wider-spreading threads in Gen 2)
 *   carrying 1,024 microscopic gold listening pads, curving smoothly past tapering cortical arterioles.
 */

import * as THREE from "three";
import {
  ACCENT_TOKENS,
  addArchitecturalEdges,
  baseMount,
  boxPlate,
  createStudioStage,
  createSurfaceMaterial,
  cutawayCylinder,
  finArray,
  flowRibbon,
  strutBatch,
} from "../../src/studio/engine-a.ts";

// Deterministic PRNG for organic thread layout & neuron clusters
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deeply folded anatomical human cerebral cortex (plump winding gyri ridges + crisp dark sulci valleys)
function cortexFoldField(x, z) {
  const wx = x + 0.42 * Math.sin(z * 1.9 + 0.4) + 0.22 * Math.cos(x * 2.2 - z * 1.5);
  const wz = z + 0.40 * Math.cos(x * 1.85 - 0.3) + 0.20 * Math.sin(z * 2.3 + x * 1.3);
  const s1 = Math.sin(wx * 2.85 + wz * 1.15);
  const s2 = Math.sin(wz * 2.95 - wx * 1.35 + 1.1);
  const g1 = 1 - Math.exp(-6.0 * s1 * s1);
  const g2 = 1 - Math.exp(-5.5 * s2 * s2);
  return Math.max(0, Math.min(1, 0.58 * g1 + 0.42 * g2 - 0.16 * (1 - g1) * (1 - g2)));
}

function cortexSurfaceY(x, z) {
  const r2 = x * x + z * z;
  const dome = 0.16 - 0.044 * r2;
  const fold = cortexFoldField(x, z);
  return dome + 0.24 * fold - 0.17;
}

// Skull arch dome droop so the bone section reads unmistakably as a curved human cranial vault
function skullDomeOffset(r) {
  return -0.036 * Math.max(0, r * r - 1.44);
}

// Build a watertight cutaway curved cranial layer (outer/diploe/inner bone, dura, or scalp)
function buildCurvedVaultRing({
  rInner,
  rOuter,
  yBot,
  yTop,
  startRad,
  sweepRad,
  segTheta = 48,
  segRad = 4,
  material,
  edgeOpacity = 0.2,
}) {
  const group = new THREE.Group();
  const positions = [];
  const uvs = [];
  const indices = [];

  const stride = (segRad + 1) * (segTheta + 1);
  for (let side = 0; side < 2; side++) {
    const baseY = side === 0 ? yTop : yBot;
    for (let ir = 0; ir <= segRad; ir++) {
      const fr = ir / segRad;
      const r = rInner + (rOuter - rInner) * fr;
      const dy = skullDomeOffset(r);
      for (let it = 0; it <= segTheta; it++) {
        const ft = it / segTheta;
        const a = startRad + sweepRad * ft;
        positions.push(Math.cos(a) * r, baseY + dy, Math.sin(a) * r);
        uvs.push(ft * 2, fr);
      }
    }
  }

  const idx = (side, ir, it) => side * stride + ir * (segTheta + 1) + it;
  for (let ir = 0; ir < segRad; ir++) {
    for (let it = 0; it < segTheta; it++) {
      const a0 = idx(0, ir, it);
      const b0 = idx(0, ir + 1, it);
      const c0 = idx(0, ir + 1, it + 1);
      const d0 = idx(0, ir, it + 1);
      indices.push(a0, d0, c0, a0, c0, b0);
      const a1 = idx(1, ir, it);
      const b1 = idx(1, ir + 1, it);
      const c1 = idx(1, ir + 1, it + 1);
      const d1 = idx(1, ir, it + 1);
      indices.push(a1, b1, c1, a1, c1, d1);
    }
  }

  const addQuad = (p0, p1, p2, p3) => {
    const base = positions.length / 3;
    positions.push(...p0, ...p1, ...p2, ...p3);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let it = 0; it < segTheta; it++) {
    const a0 = startRad + (sweepRad * it) / segTheta;
    const a1 = startRad + (sweepRad * (it + 1)) / segTheta;
    const dyOut = skullDomeOffset(rOuter);
    const dyIn = skullDomeOffset(rInner);
    addQuad(
      [Math.cos(a0) * rOuter, yBot + dyOut, Math.sin(a0) * rOuter],
      [Math.cos(a0) * rOuter, yTop + dyOut, Math.sin(a0) * rOuter],
      [Math.cos(a1) * rOuter, yTop + dyOut, Math.sin(a1) * rOuter],
      [Math.cos(a1) * rOuter, yBot + dyOut, Math.sin(a1) * rOuter],
    );
    addQuad(
      [Math.cos(a0) * rInner, yTop + dyIn, Math.sin(a0) * rInner],
      [Math.cos(a0) * rInner, yBot + dyIn, Math.sin(a0) * rInner],
      [Math.cos(a1) * rInner, yBot + dyIn, Math.sin(a1) * rInner],
      [Math.cos(a1) * rInner, yTop + dyIn, Math.sin(a1) * rInner],
    );
  }

  if (sweepRad < Math.PI * 1.999) {
    for (let ir = 0; ir < segRad; ir++) {
      const r0 = rInner + ((rOuter - rInner) * ir) / segRad;
      const r1 = rInner + ((rOuter - rInner) * (ir + 1)) / segRad;
      const d0 = skullDomeOffset(r0);
      const d1 = skullDomeOffset(r1);
      const ca0 = Math.cos(startRad);
      const sa0 = Math.sin(startRad);
      addQuad(
        [ca0 * r0, yBot + d0, sa0 * r0],
        [ca0 * r1, yBot + d1, sa0 * r1],
        [ca0 * r1, yTop + d1, sa0 * r1],
        [ca0 * r0, yTop + d0, sa0 * r0],
      );
      const aEnd = startRad + sweepRad;
      const ca1 = Math.cos(aEnd);
      const sa1 = Math.sin(aEnd);
      addQuad(
        [ca1 * r1, yBot + d1, sa1 * r1],
        [ca1 * r0, yBot + d0, sa1 * r0],
        [ca1 * r0, yTop + d0, sa1 * r0],
        [ca1 * r1, yTop + d1, sa1 * r1],
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (edgeOpacity > 0) addArchitecturalEdges(mesh, 28, { opacity: edgeOpacity });
  group.add(mesh);
  return group;
}

// Build the sculpted folded cerebral motor cortex specimen slice (sleek 8 mm cortical block)
// with a recessed central translucent gray-matter window (r < 1.25) so buried electrodes & neurons
// are 100% INSIDE living cortical tissue while remaining clearly visible in macro views!
function buildFoldedCortex(opaqueGrayMat, glassGrayMat, whiteCoreMat) {
  const group = new THREE.Group();
  const radius = 2.44;
  const yFloor = -0.78;
  const segR = 28;
  const segT = 76;

  // 1. Solid outer & sub-cortical bed (recesses gently by 0.36 inside r < 1.26 so the upper
  //    gray-matter layers II-V over the thread zone can render as a translucent anatomical window!)
  const solidPos = [];
  const solidCol = [];
  const solidUv = [];
  const solidIdx = [];

  const pushColor = (arr, foldFactor, deeper = false) => {
    const f = Math.max(0, Math.min(1, foldFactor));
    const shade = (deeper ? 0.54 : 0.46) + (deeper ? 0.40 : 0.54) * Math.pow(f, 0.75);
    arr.push(shade, shade * 0.87, shade * 0.86);
  };

  // Smooth pocket blend: 1 inside thread implantation zone (r <= 1.05), smoothly 0 by r >= 1.32
  const pocketBlend = (r) => {
    if (r <= 1.05) return 1;
    if (r >= 1.32) return 0;
    const t = (r - 1.05) / 0.27;
    return 1 - t * t * (3 - 2 * t);
  };

  const cFold0 = cortexFoldField(0, 0);
  solidPos.push(0, cortexSurfaceY(0, 0) - 0.36, 0);
  pushColor(solidCol, cFold0, true);
  solidUv.push(0.5, 0.5);

  for (let ir = 1; ir <= segR; ir++) {
    const fr = ir / segR;
    const r = radius * fr;
    const pb = pocketBlend(r);
    for (let it = 0; it < segT; it++) {
      const a = (it / segT) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const fold = cortexFoldField(x, z);
      const shoulder = fr > 0.84 ? Math.pow((fr - 0.84) / 0.16, 1.8) * 0.24 : 0;
      const y = cortexSurfaceY(x, z) - shoulder - pb * 0.36;
      solidPos.push(x, y, z);
      pushColor(solidCol, fr > 0.9 ? 0.72 + 0.28 * fold : fold, pb > 0.5);
      solidUv.push(0.5 + x / (radius * 2), 0.5 + z / (radius * 2));
    }
  }

  for (let it = 0; it < segT; it++) {
    const next = (it + 1) % segT;
    solidIdx.push(0, 1 + next, 1 + it);
  }
  for (let ir = 1; ir < segR; ir++) {
    const row0 = 1 + (ir - 1) * segT;
    const row1 = 1 + ir * segT;
    for (let it = 0; it < segT; it++) {
      const next = (it + 1) % segT;
      solidIdx.push(row0 + it, row0 + next, row1 + next);
      solidIdx.push(row0 + it, row1 + next, row1 + it);
    }
  }

  const outerRingStart = 1 + (segR - 1) * segT;
  const floorRingStart = solidPos.length / 3;
  for (let it = 0; it < segT; it++) {
    const a = (it / segT) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    solidPos.push(x, yFloor, z);
    solidCol.push(0.86, 0.80, 0.79);
    solidUv.push(it / segT, 0);
  }
  for (let it = 0; it < segT; it++) {
    const next = (it + 1) % segT;
    solidIdx.push(outerRingStart + it, outerRingStart + next, floorRingStart + next);
    solidIdx.push(outerRingStart + it, floorRingStart + next, floorRingStart + it);
  }

  const botCenter = solidPos.length / 3;
  solidPos.push(0, yFloor, 0);
  solidCol.push(0.86, 0.80, 0.79);
  solidUv.push(0.5, 0.5);
  for (let it = 0; it < segT; it++) {
    const next = (it + 1) % segT;
    solidIdx.push(botCenter, floorRingStart + it, floorRingStart + next);
  }

  const solidGeo = new THREE.BufferGeometry();
  solidGeo.setAttribute("position", new THREE.Float32BufferAttribute(solidPos, 3));
  solidGeo.setAttribute("color", new THREE.Float32BufferAttribute(solidCol, 3));
  solidGeo.setAttribute("uv", new THREE.Float32BufferAttribute(solidUv, 2));
  solidGeo.setIndex(solidIdx);
  solidGeo.computeVertexNormals();

  const solidMesh = new THREE.Mesh(solidGeo, opaqueGrayMat);
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  group.add(solidMesh);

  // 2. Translucent pial / upper cortical gray-matter canopy spanning r = 0..1.34 so the folded
  //    brain surface stays visually continuous while exposing all buried electrodes & neurons inside!
  const capR = 1.34;
  const capSegR = 14;
  const capSegT = 56;
  const capPos = [];
  const capCol = [];
  const capUv = [];
  const capIdx = [];
  capPos.push(0, cortexSurfaceY(0, 0), 0);
  pushColor(capCol, cFold0, false);
  capUv.push(0.5, 0.5);

  for (let ir = 1; ir <= capSegR; ir++) {
    const r = (capR * ir) / capSegR;
    for (let it = 0; it < capSegT; it++) {
      const a = (it / capSegT) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      capPos.push(x, cortexSurfaceY(x, z), z);
      pushColor(capCol, cortexFoldField(x, z), false);
      capUv.push(0.5 + x / (capR * 2), 0.5 + z / (capR * 2));
    }
  }
  for (let it = 0; it < capSegT; it++) {
    const next = (it + 1) % capSegT;
    capIdx.push(0, 1 + next, 1 + it);
  }
  for (let ir = 1; ir < capSegR; ir++) {
    const row0 = 1 + (ir - 1) * capSegT;
    const row1 = 1 + ir * capSegT;
    for (let it = 0; it < capSegT; it++) {
      const next = (it + 1) % capSegT;
      capIdx.push(row0 + it, row0 + next, row1 + next);
      capIdx.push(row0 + it, row1 + next, row1 + it);
    }
  }
  const capGeo = new THREE.BufferGeometry();
  capGeo.setAttribute("position", new THREE.Float32BufferAttribute(capPos, 3));
  capGeo.setAttribute("color", new THREE.Float32BufferAttribute(capCol, 3));
  capGeo.setAttribute("uv", new THREE.Float32BufferAttribute(capUv, 2));
  capGeo.setIndex(capIdx);
  capGeo.computeVertexNormals();

  const canopyMesh = new THREE.Mesh(capGeo, glassGrayMat);
  canopyMesh.renderOrder = 2;
  group.add(canopyMesh);

  // Clean recessed architectural white-matter specimen base collar
  const specimenRim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.003, radius * 0.992, 0.16, 72),
    whiteCoreMat,
  );
  specimenRim.position.y = yFloor + 0.08;
  specimenRim.receiveShadow = true;
  addArchitecturalEdges(specimenRim, 32, { opacity: 0.16 });
  group.add(specimenRim);

  return group;
}

// Smooth high-segment tapering anatomical blood vessel tube (with closed rounded tip cap)
function buildTaperedVesselGeometry(curve, rStart, rEnd, tubularSegs = 36, radialSegs = 8) {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const pos = [];
  const norm = [];
  const idx = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, p);
    // Smoothly taper BOTH ends into the brain margin so there is NEVER a blunt cylinder cap!
    const rootFade = u < 0.10 ? Math.sin((u / 0.10) * (Math.PI / 2)) : 1;
    const tipFade = u > 0.86 ? Math.cos(((u - 0.86) / 0.14) * (Math.PI / 2)) : 1;
    const r = (rStart + (rEnd - rStart) * Math.pow(u, 0.85)) * rootFade * tipFade;
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= radialSegs; j++) {
      const v = (j / radialSegs) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);
      n.set(
        cos * N.x + sin * B.x,
        cos * N.y + sin * B.y,
        cos * N.z + sin * B.z,
      ).normalize();
      pos.push(p.x + r * n.x, p.y + r * n.y, p.z + r * n.z);
      norm.push(n.x, n.y, n.z);
    }
  }
  const ring = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ring + j;
      const b = (i + 1) * ring + j;
      const c = (i + 1) * ring + (j + 1);
      const d = i * ring + (j + 1);
      idx.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setIndex(idx);
  return geo;
}

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme,
    frustumSize: 5.7,
    cameraMode: "telephoto",
    fov: 26,
    gtao: true,
    gtaoIntensity: 0.52,
    gtaoRadius: 0.28,
    cameraPresets: {
      // Lifted vertical target (-0.18) + pulled-back zoom (0.80) keeps brain base 100% clear above subtitle bar!
      hero: { position: [7.05, 4.05, 7.75], target: [0, -0.14, 0], zoom: 0.80 },
      skull: { position: [6.55, 3.95, 6.25], target: [0, 0.24, 0], zoom: 0.94 },
      threads: { position: [5.45, 2.35, 6.25], target: [0, -0.04, 0], zoom: 0.92 },
      // Balanced framing keeps BOTH top Bluetooth arcs clear of top pills AND bottom brain base clear of subtitle card!
      sparks: { position: [6.55, 3.25, 7.35], target: [0, -0.08, 0], zoom: 0.85 },
      chip: { position: [3.55, 1.65, 3.95], target: [0, 0.68, 0], zoom: 1.44 },
      wireless: { position: [7.15, 4.15, 7.75], target: [0, 0.28, 0], zoom: 0.78 },
    },
    initialCamera: "hero",
  });

  stage.root.add(baseMount({ y: -0.80, radius: 3.25 }));

  // Shared cutaway angular window facing dead-center toward hero camera (+45 deg in +X/+Z!)
  const CUT_OPEN_DEG = 128;
  const CUT_START_DEG = 15 + CUT_OPEN_DEG / 2;
  const SOLID_START_RAD = ((45 + CUT_OPEN_DEG / 2) * Math.PI) / 180;
  const SOLID_SWEEP_RAD = ((360 - CUT_OPEN_DEG) * Math.PI) / 180;

  // Key vertical dimensions (1 unit = 10 mm)
  const COIN_R = 1.18;
  const COIN_Y_BOT = 0.42;
  const COIN_Y_TOP = 1.22;

  /* ------------------------------------------------------------------------ */
  /*  1. brain_cortex — Folded Motor Cortex, Tapering Arterioles & Neurons    */
  /* ------------------------------------------------------------------------ */
  const cortexGroup = new THREE.Group();
  cortexGroup.name = "brain_cortex";

  const grayMatterMat = createSurfaceMaterial("clayLight", {
    finish: "felt",
    repeat: [6, 6],
    bumpScale: 0.012,
    roughness: 0.66,
    metalness: 0.02,
    tintHex: 0xe6b9b1,
    darkTintHex: 0xdfa9a0,
    lockColor: true,
  });
  grayMatterMat.vertexColors = true;

  // Translucent upper cortical window over the thread entry patch (exposes buried electrodes inside tissue!)
  const glassGrayMat = createSurfaceMaterial("clayLight", {
    roughness: 0.42,
    metalness: 0.02,
    tintHex: 0xe9beb7,
    darkTintHex: 0xe0aba2,
    opacity: 0.38,
    lockColor: true,
    side: THREE.DoubleSide,
  });
  glassGrayMat.transparent = true;
  glassGrayMat.depthWrite = false;
  glassGrayMat.vertexColors = true;

  const whiteBaseMat = createSurfaceMaterial("clayMid", {
    finish: "panelSeams",
    roughness: 0.55,
    metalness: 0.05,
    tintHex: 0xe4ddd4,
    darkTintHex: 0xc8c2b9,
  });

  cortexGroup.add(buildFoldedCortex(grayMatterMat, glassGrayMat, whiteBaseMat));

  // 6 smooth tapering cortical arterioles nestled flush onto the folded brain surface (zero kinks, zero crossings!)
  const vesselMat = createSurfaceMaterial("clayDark", {
    roughness: 0.36,
    metalness: 0.06,
    clearcoat: 0.45,
    clearcoatRoughness: 0.28,
    tintHex: 0x9f2830,
    darkTintHex: 0xba3640,
    lockColor: true,
  });
  const vesselAngles = [0.24, 1.28, 2.34, 3.40, 4.46, 5.50];
  for (let v = 0; v < vesselAngles.length; v++) {
    const a0 = vesselAngles[v];
    const pts = [];
    for (let s = 0; s <= 18; s++) {
      const f = s / 18;
      const r = 2.16 - f * 1.56;
      const ang = a0 + 0.14 * Math.sin(f * Math.PI * 1.4 + v);
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      // Embedded flush along the pial surface (slightly nestled in at tips so zero floating!)
      pts.push(new THREE.Vector3(x, cortexSurfaceY(x, z) + 0.004 * (1 - f * 0.6), z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    cortexGroup.add(new THREE.Mesh(buildTaperedVesselGeometry(curve, 0.016, 0.0045, 36, 8), vesselMat));

    const branchPts = [];
    const midP = curve.getPoint(0.45);
    const midAng = Math.atan2(midP.z, midP.x);
    const midR = Math.hypot(midP.x, midP.z);
    for (let b = 0; b <= 12; b++) {
      const bf = b / 12;
      const angB = midAng + (v % 2 === 0 ? 0.24 : -0.24) * bf;
      const rB = midR - bf * 0.56;
      const bx = Math.cos(angB) * rB;
      const bz = Math.sin(angB) * rB;
      branchPts.push(new THREE.Vector3(bx, cortexSurfaceY(bx, bz) + 0.003 * (1 - bf * 0.7), bz));
    }
    cortexGroup.add(
      new THREE.Mesh(
        buildTaperedVesselGeometry(new THREE.CatmullRomCurve3(branchPts), 0.0095, 0.003, 20, 7),
        vesselMat,
      ),
    );
  }

  // Living firing neuron soma clusters strictly INSIDE cortical gray-matter layers II-V (y = surfY - 0.07..-0.30!)
  const neuronCount = 44;
  const neuronRand = mulberry32(4219);
  const neuronGeo = new THREE.SphereGeometry(0.020, 10, 8);
  const neuronMat = new THREE.MeshStandardMaterial({
    color: ACCENT_TOKENS.cobalt,
    emissive: ACCENT_TOKENS.cobalt,
    emissiveIntensity: 0.78,
    roughness: 0.22,
    metalness: 0.0,
    transparent: true,
    opacity: 0.88,
  });
  const neuronMesh = new THREE.InstancedMesh(neuronGeo, neuronMat, neuronCount);
  const neuronData = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < neuronCount; i++) {
    const r = 0.14 + Math.sqrt(neuronRand()) * 0.92;
    const ang = neuronRand() * Math.PI * 2;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    // Buried 0.8..2.8 mm INSIDE gray matter below the translucent pial canopy!
    const depth = 0.08 + neuronRand() * 0.20;
    const y = cortexSurfaceY(x, z) - depth;
    neuronData.push({ x, y, z, phase: neuronRand() * Math.PI * 2, speed: 2.8 + neuronRand() * 4.5 });
    dummy.position.set(x, y, z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    neuronMesh.setMatrixAt(i, dummy.matrix);
  }
  neuronMesh.instanceMatrix.needsUpdate = true;
  cortexGroup.add(neuronMesh);

  stage.registerPart("brain_cortex", cortexGroup, {
    anchor: [-0.52, -0.08, 0.66],
    accent: "ember",
  });

  /* ------------------------------------------------------------------------ */
  /*  2. skull_section — 3-Layer Cranial Bone Vault + Flush Dura + Scalp      */
  /* ------------------------------------------------------------------------ */
  const skullGroup = new THREE.Group();
  skullGroup.name = "skull_section";

  const corticalBoneMat = createSurfaceMaterial("clayLight", {
    finish: "panelSeams",
    repeat: [4, 4],
    roughness: 0.54,
    metalness: 0.02,
    tintHex: 0xeee9dc,
    darkTintHex: 0xded8c9,
    side: THREE.DoubleSide,
  });
  const diploeBoneMat = createSurfaceMaterial("clayMid", {
    finish: "hexMesh",
    repeat: [12, 6],
    bumpScale: 0.024,
    roughness: 0.76,
    metalness: 0.02,
    tintHex: 0xd6c5ae,
    darkTintHex: 0xbfa98f,
    lockColor: true,
    side: THREE.DoubleSide,
  });

  // Outer dense cortical bone table (flush with coin top y = 1.22!)
  skullGroup.add(
    buildCurvedVaultRing({
      rInner: 1.21,
      rOuter: 2.54,
      yBot: 1.05,
      yTop: 1.22,
      startRad: SOLID_START_RAD,
      sweepRad: SOLID_SWEEP_RAD,
      material: corticalBoneMat,
      edgeOpacity: 0.22,
    }),
  );
  // Middle spongy trabecular diploe layer
  skullGroup.add(
    buildCurvedVaultRing({
      rInner: 1.21,
      rOuter: 2.53,
      yBot: 0.57,
      yTop: 1.05,
      startRad: SOLID_START_RAD,
      sweepRad: SOLID_SWEEP_RAD,
      material: diploeBoneMat,
      edgeOpacity: 0.14,
    }),
  );
  // Inner dense cortical bone table
  skullGroup.add(
    buildCurvedVaultRing({
      rInner: 1.21,
      rOuter: 2.54,
      yBot: 0.42,
      yTop: 0.57,
      startRad: SOLID_START_RAD,
      sweepRad: SOLID_SWEEP_RAD,
      material: corticalBoneMat,
      edgeOpacity: 0.2,
    }),
  );

  // Flush opaque-pearl dura mater lining directly against inner skull underside (same 128 deg cutaway, zero front bridge!)
  const duraMat = createSurfaceMaterial("clayLight", {
    roughness: 0.48,
    metalness: 0.02,
    tintHex: 0xe3e1e8,
    darkTintHex: 0xd2cfda,
    lockColor: true,
    side: THREE.DoubleSide,
  });
  skullGroup.add(
    buildCurvedVaultRing({
      rInner: 1.20,
      rOuter: 2.52,
      yBot: 0.37,
      yTop: 0.415,
      startRad: SOLID_START_RAD,
      sweepRad: SOLID_SWEEP_RAD,
      segRad: 3,
      material: duraMat,
      edgeOpacity: 0.12,
    }),
  );

  // Peel-back translucent scalp layer covering the skull + flush implant
  const scalpOpenGroup = new THREE.Group();
  const scalpFullGroup = new THREE.Group();
  const scalpMat = createSurfaceMaterial("clayLight", {
    finish: "felt",
    repeat: [6, 6],
    roughness: 0.62,
    metalness: 0.0,
    tintHex: 0xe6c8b6,
    darkTintHex: 0xd4b29f,
    opacity: 0.78,
    lockColor: true,
    side: THREE.DoubleSide,
  });
  scalpMat.transparent = true;

  // Rear cutaway scalp arch (matches the exact 128 deg skull cutaway)
  scalpOpenGroup.add(
    buildCurvedVaultRing({
      rInner: 1.18,
      rOuter: 2.56,
      yBot: 1.23,
      yTop: 1.39,
      startRad: SOLID_START_RAD + 0.08,
      sweepRad: SOLID_SWEEP_RAD - 0.16,
      segRad: 4,
      material: scalpMat,
      edgeOpacity: 0.14,
    }),
  );

  // Translucent healed-skin dome flap that glides smoothly closed over the implant when cutawayPct < 60%
  const scalpCoverMat = createSurfaceMaterial("clayLight", {
    roughness: 0.58,
    metalness: 0.0,
    tintHex: 0xe8cab8,
    darkTintHex: 0xd7b6a3,
    opacity: 0.74,
    lockColor: true,
  });
  scalpCoverMat.transparent = true;
  const scalpCap = new THREE.Mesh(
    new THREE.CylinderGeometry(2.52, 2.56, 0.15, 56, 1, false),
    scalpCoverMat,
  );
  const scPos = scalpCap.geometry.attributes.position;
  for (let i = 0; i < scPos.count; i++) {
    const x = scPos.getX(i);
    const y = scPos.getY(i);
    const z = scPos.getZ(i);
    const r = Math.hypot(x, z);
    scPos.setY(i, y + 1.31 + skullDomeOffset(r));
  }
  scalpCap.geometry.computeVertexNormals();
  scalpFullGroup.add(scalpCap);

  skullGroup.add(scalpOpenGroup);
  skullGroup.add(scalpFullGroup);

  stage.registerPart("skull_section", skullGroup, {
    anchor: [-1.85, 0.98, 0.35],
    accent: "gold",
  });

  /* ------------------------------------------------------------------------ */
  /*  3. titanium_shell — 23.5 mm x 8 mm Hermetically Sealed Titanium Coin    */
  /* ------------------------------------------------------------------------ */
  const shellGroup = new THREE.Group();
  shellGroup.name = "titanium_shell";

  const titaniumOuter = cutawayCylinder({
    axis: "y",
    x0: COIN_Y_BOT,
    length: COIN_Y_TOP - COIN_Y_BOT,
    rOuter: COIN_R,
    rInner: 1.04,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayMid",
    metalness: 0.72,
    roughness: 0.28,
    segments: 72,
    edgeThresholdDeg: 28,
  });
  shellGroup.add(titaniumOuter);

  const flushLip = cutawayCylinder({
    axis: "y",
    x0: COIN_Y_TOP - 0.085,
    length: 0.085,
    rOuter: 1.265,
    rInner: COIN_R - 0.02,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayLight",
    metalness: 0.76,
    roughness: 0.24,
    segments: 72,
    edgeThresholdDeg: 28,
  });
  shellGroup.add(flushLip);

  // 7 precision titanium cranial micro-fasteners seated ONLY along the solid flange arc
  const boltCount = 7;
  const boltGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.026, 6);
  const boltMat = createSurfaceMaterial("graphite", { finish: "brushed", metalness: 0.78, roughness: 0.28 });
  const anchorBolts = new THREE.InstancedMesh(boltGeo, boltMat, boltCount);
  const bDummy = new THREE.Object3D();
  for (let i = 0; i < boltCount; i++) {
    const f = (i + 0.5) / boltCount;
    const ang = SOLID_START_RAD + 0.14 + f * (SOLID_SWEEP_RAD - 0.28);
    bDummy.position.set(Math.cos(ang) * 1.215, COIN_Y_TOP + 0.006, Math.sin(ang) * 1.215);
    bDummy.rotation.y = -ang;
    bDummy.updateMatrix();
    anchorBolts.setMatrixAt(i, bDummy.matrix);
  }
  anchorBolts.instanceMatrix.needsUpdate = true;
  shellGroup.add(anchorBolts);

  // Hermetic titanium bottom floor with central feedthrough aperture (r = 0.36)
  const bottomFloor = cutawayCylinder({
    axis: "y",
    x0: COIN_Y_BOT,
    length: 0.075,
    rOuter: 1.08,
    rInner: 0.36,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayDark",
    metalness: 0.72,
    roughness: 0.3,
    segments: 64,
  });
  shellGroup.add(bottomFloor);

  // Laser-welded gold-titanium hermetic seal ring (watertight capped cutawayCylinder!)
  const sealRingMat = createSurfaceMaterial("clayMid", {
    metalness: 0.86,
    roughness: 0.22,
    tintHex: 0xc9a35b,
    darkTintHex: 0xd4b06b,
    lockColor: true,
  });
  const sealRing = cutawayCylinder({
    axis: "y",
    x0: COIN_Y_TOP - 0.032,
    length: 0.032,
    rOuter: 1.09,
    rInner: 1.045,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayMid",
    segments: 64,
    edgeThresholdDeg: 35,
  });
  sealRing.traverse((o) => {
    if (o.isMesh && !o.isLineSegments) o.material = sealRingMat;
  });
  shellGroup.add(sealRing);

  // RF-transparent sapphire/ceramic top window
  const sapphireLidMat = createSurfaceMaterial("clayLight", {
    glass: true,
    roughness: 0.08,
    tintHex: 0xdfe9f2,
    opacity: 0.32,
    lockColor: true,
  });
  const sapphireLid = cutawayCylinder({
    axis: "y",
    x0: COIN_Y_TOP - 0.044,
    length: 0.038,
    rOuter: 1.045,
    rInner: 0.004,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayLight",
    segments: 56,
    edgeThresholdDeg: 34,
  });
  sapphireLid.traverse((o) => {
    if (o.isMesh && !o.isLineSegments) {
      o.material = sapphireLidMat;
      o.castShadow = false;
    }
  });
  shellGroup.add(sapphireLid);

  stage.registerPart("titanium_shell", shellGroup, {
    anchor: [-1.18, 1.18, -0.22],
    accent: "cobalt",
  });

  /* ------------------------------------------------------------------------ */
  /*  4. power_stack — Capped Copper Coil, Ferrite Shield, Solid Li-Ion Cell  */
  /* ------------------------------------------------------------------------ */
  const powerGroup = new THREE.Group();
  powerGroup.name = "power_stack";

  // 7 clean watertight capped concentric flat copper windings (zero open Torus overhang artifacts!)
  const copperMat = createSurfaceMaterial("clayMid", {
    finish: "brushed",
    metalness: 0.86,
    roughness: 0.22,
    tintHex: 0xc9743e,
    darkTintHex: 0xd9854e,
    lockColor: true,
  });
  for (let i = 0; i < 7; i++) {
    const rMid = 0.36 + i * 0.095;
    const turn = cutawayCylinder({
      axis: "y",
      x0: 1.068,
      length: 0.048,
      rOuter: rMid + 0.026,
      rInner: rMid - 0.026,
      openDeg: CUT_OPEN_DEG,
      startDeg: CUT_START_DEG,
      tone: "clayMid",
      segments: 56,
      edgeThresholdDeg: 34,
    });
    turn.traverse((o) => {
      if (o.isMesh && !o.isLineSegments) o.material = copperMat;
    });
    powerGroup.add(turn);
  }

  // Solid sintered ferrite eddy-current shield between copper coil and metallic Li-ion battery can!
  const ferriteMat = createSurfaceMaterial("graphite", {
    finish: "brushed",
    metalness: 0.22,
    roughness: 0.58,
    tintHex: 0x3b3f47,
    darkTintHex: 0x4b505a,
    lockColor: true,
  });
  const ferriteShield = cutawayCylinder({
    axis: "y",
    x0: 1.015,
    length: 0.044,
    rOuter: 0.985,
    rInner: 0.002,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "graphite",
    segments: 56,
  });
  ferriteShield.traverse((o) => {
    if (o.isMesh && !o.isLineSegments) o.material = ferriteMat;
  });
  powerGroup.add(ferriteShield);

  // SOLID rechargeable Li-ion coin battery cell (y = 0.84..1.01, distinct brushed silver so layers stay separate!)
  const batteryMat = createSurfaceMaterial("clayLight", {
    finish: "brushed",
    metalness: 0.62,
    roughness: 0.30,
    tintHex: 0xd9dce0,
    darkTintHex: 0xc5c9cf,
    lockColor: true,
  });
  const batteryCell = cutawayCylinder({
    axis: "y",
    x0: 0.84,
    length: 0.17,
    rOuter: 0.96,
    rInner: 0.002,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayLight",
    segments: 56,
  });
  batteryCell.traverse((o) => {
    if (o.isMesh && !o.isLineSegments) o.material = batteryMat;
  });
  powerGroup.add(batteryCell);

  // Machined standoffs mechanically linking solid battery cell down to the PCB layer
  const standoffs = strutBatch({
    segments: [
      { from: [-0.82, 0.70, 0.0], to: [-0.82, 0.845, 0.0], r: 0.028 },
      { from: [0.0, 0.70, -0.82], to: [0.0, 0.845, -0.82], r: 0.028 },
      { from: [-0.58, 0.70, -0.58], to: [-0.58, 0.845, -0.58], r: 0.028 },
      { from: [0.58, 0.70, -0.58], to: [0.58, 0.845, -0.58], r: 0.028 },
    ],
    tone: "graphite",
    finish: "brushed",
  });
  powerGroup.add(standoffs);

  // External wireless magnetic charging puck (wide r = 1.44 resting directly on scalp arch,
  // with matching 128 deg front cutaway so the copper coil & inductive waves underneath stay 100% visible!)
  const chargerPuckGroup = new THREE.Group();
  const puckBodyMat = createSurfaceMaterial("clayLight", {
    finish: "lacquer",
    clearcoat: 0.85,
    roughness: 0.18,
    metalness: 0.06,
    tintHex: 0xf4f3ef,
    darkTintHex: 0xe4e3de,
    lockColor: true,
  });
  const puckRingMat = createSurfaceMaterial("clayMid", {
    finish: "brushed",
    metalness: 0.78,
    roughness: 0.24,
    lockColor: true,
  });
  const puckDisk = cutawayCylinder({
    axis: "y",
    x0: -0.075,
    length: 0.15,
    rOuter: 1.44,
    rOuterEnd: 1.38,
    rInner: 0.002,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayLight",
    segments: 56,
    edgeThresholdDeg: 30,
  });
  puckDisk.traverse((o) => {
    if (o.isMesh && !o.isLineSegments) o.material = puckBodyMat;
  });
  chargerPuckGroup.add(puckDisk);

  const puckRim = cutawayCylinder({
    axis: "y",
    x0: -0.075,
    length: 0.036,
    rOuter: 1.455,
    rInner: 1.41,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "clayMid",
    segments: 56,
    edgeThresholdDeg: 32,
  });
  puckRim.traverse((o) => {
    if (o.isMesh && !o.isLineSegments) o.material = puckRingMat;
  });
  chargerPuckGroup.add(puckRim);

  chargerPuckGroup.position.set(0, 1.95, 0);
  chargerPuckGroup.visible = false;
  powerGroup.add(chargerPuckGroup);

  // Pulsing inductive magnetic power rings traveling from puck down into copper coil
  const chargeRings = [];
  const chargeRingMat = new THREE.MeshStandardMaterial({
    color: ACCENT_TOKENS.gold,
    emissive: ACCENT_TOKENS.gold,
    emissiveIntensity: 0.7,
    transparent: true,
    opacity: 0.68,
    roughness: 0.2,
  });
  const chargeWavesGroup = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const rm = new THREE.Mesh(new THREE.TorusGeometry(0.74 - i * 0.06, 0.014, 10, 48), chargeRingMat.clone());
    rm.rotation.x = Math.PI / 2;
    chargeWavesGroup.add(rm);
    chargeRings.push(rm);
  }
  chargeWavesGroup.visible = false;
  powerGroup.add(chargeWavesGroup);

  stage.registerPart("power_stack", powerGroup, {
    anchor: [0.84, 1.09, -0.14],
    accent: "gold",
  });

  /* ------------------------------------------------------------------------ */
  /*  5. n1_chip — Custom Silicon Chip, PCB, Sapphire Feedthrough & Collar    */
  /* ------------------------------------------------------------------------ */
  const chipGroup = new THREE.Group();
  chipGroup.name = "n1_chip";

  const pcbDisk = cutawayCylinder({
    axis: "y",
    x0: 0.64,
    length: 0.06,
    rOuter: 0.98,
    rInner: 0.002,
    openDeg: CUT_OPEN_DEG,
    startDeg: CUT_START_DEG,
    tone: "graphite",
    metalness: 0.25,
    roughness: 0.45,
    segments: 56,
  });
  chipGroup.add(pcbDisk);

  const n1Die = boxPlate({
    w: 0.66,
    h: 0.082,
    d: 0.66,
    tone: "graphite",
    finish: "panelSeams",
    repeat: [6, 6],
    metalness: 0.82,
    roughness: 0.16,
    tintHex: 0x262c38,
    darkTintHex: 0x3b4456,
    lockColor: true,
    bevel: 0.015,
  });
  n1Die.position.set(0, 0.74, 0);
  chipGroup.add(n1Die);

  const capBankL = finArray({
    count: 8,
    spacing: 0.075,
    w: 0.08,
    h: 0.036,
    d: 0.032,
    axis: "z",
    tone: "clayLight",
    finish: "brushed",
  });
  capBankL.position.set(-0.48, 0.715, 0);
  chipGroup.add(capBankL);

  const capBankBack = finArray({
    count: 8,
    spacing: 0.075,
    w: 0.032,
    h: 0.036,
    d: 0.08,
    axis: "x",
    tone: "clayLight",
    finish: "brushed",
  });
  capBankBack.position.set(0, 0.715, -0.48);
  chipGroup.add(capBankBack);

  const chipPulseMat = new THREE.MeshStandardMaterial({
    color: ACCENT_TOKENS.orange,
    emissive: ACCENT_TOKENS.orange,
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });
  const chipCoreGlow = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.012, 0.40), chipPulseMat);
  chipCoreGlow.position.set(0, 0.785, 0);
  chipGroup.add(chipCoreGlow);

  // Hermetic sapphire feedthrough disk sealing bottom aperture (y = 0.45..0.52)
  const feedthroughDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 0.075, 48),
    sapphireLidMat,
  );
  feedthroughDisc.position.y = 0.485;
  chipGroup.add(feedthroughDisc);

  // Machined gold hermetic thread-bonding collar bridging feedthrough pins cleanly into thread bundle!
  const bondCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.30, 0.042, 48), sealRingMat);
  bondCollar.position.y = 0.44;
  addArchitecturalEdges(bondCollar, 30, { opacity: 0.2 });
  chipGroup.add(bondCollar);

  // 24 vertical gleaming gold feedthrough pins connecting PCB straight into the bonding collar
  const pinSegs = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    pinSegs.push({
      from: [Math.cos(a) * 0.26, 0.45, Math.sin(a) * 0.26],
      to: [Math.cos(a) * 0.26, 0.65, Math.sin(a) * 0.26],
      r: 0.012,
    });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    pinSegs.push({
      from: [Math.cos(a) * 0.13, 0.45, Math.sin(a) * 0.13],
      to: [Math.cos(a) * 0.13, 0.65, Math.sin(a) * 0.13],
      r: 0.012,
    });
  }
  const feedthroughPins = strutBatch({ segments: pinSegs, tone: "clayLight", finish: "brushed" });
  feedthroughPins.traverse((o) => {
    if (o.isMesh) o.material = sealRingMat;
  });
  chipGroup.add(feedthroughPins);

  stage.registerPart("n1_chip", chipGroup, {
    anchor: [0.36, 0.78, 0.36],
    accent: "orange",
  });

  /* ------------------------------------------------------------------------ */
  /*  6. neural_threads — 64 (Gen 1) vs 128 (Gen 2) Smooth Polyimide Threads  */
  /* ------------------------------------------------------------------------ */
  const threadsRoot = new THREE.Group();
  threadsRoot.name = "neural_threads";

  const threadPolyimideMat = createSurfaceMaterial("clayMid", {
    roughness: 0.32,
    metalness: 0.48,
    tintHex: 0xd9a84e,
    darkTintHex: 0xe8bc66,
    lockColor: true,
  });
  const electrodePadMat = new THREE.MeshStandardMaterial({
    color: 0xf7d06b,
    emissive: 0x996515,
    emissiveIntensity: 0.45,
    metalness: 0.85,
    roughness: 0.2,
  });

  function mergeIndexedGeometries(geos) {
    let totalVerts = 0;
    let totalIdx = 0;
    for (const g of geos) {
      totalVerts += g.attributes.position.count;
      totalIdx += g.index.count;
    }
    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    const idx = new Uint32Array(totalIdx);
    let vOff = 0;
    let iOff = 0;
    for (const g of geos) {
      const p = g.attributes.position.array;
      const n = g.attributes.normal.array;
      const id = g.index.array;
      pos.set(p, vOff * 3);
      norm.set(n, vOff * 3);
      for (let k = 0; k < id.length; k++) idx[iOff + k] = id[k] + vOff;
      vOff += g.attributes.position.count;
      iOff += id.length;
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
    merged.setIndex(new THREE.BufferAttribute(idx, 1));
    return merged;
  }

  // Build silky-smooth thread bundle where ALL gold electrode sensor pads sit STRICTLY INSIDE
  // the inserted gray-matter segment (y < cortexSurfaceY) — visible through the translucent pial canopy!
  function buildThreadBundle(count, radiusScale, spreadRadius, seed) {
    const bundle = new THREE.Group();
    const rand = mulberry32(seed);
    const threadCurves = [];
    const padPositions = [];
    const tubeGeos = [];

    for (let i = 0; i < count; i++) {
      let ang = i * 2.3999632 + (rand() - 0.5) * 0.12;
      for (const va of vesselAngles) {
        const diff = Math.atan2(Math.sin(ang - va), Math.cos(ang - va));
        if (Math.abs(diff) < 0.12) {
          ang += diff >= 0 ? 0.13 : -0.13;
        }
      }

      const frac = Math.sqrt((i + 0.5) / count);
      const rExit = 0.05 + frac * 0.24;
      const rTarget = 0.14 + frac * spreadRadius;
      const tx = Math.cos(ang) * rTarget;
      const tz = Math.sin(ang) * rTarget;
      const surfY = cortexSurfaceY(tx, tz);

      // Smooth 5-point curve: p0 (bonding collar) -> p1 (fluid slack arc) -> p2 (cortical surface entry!)
      // -> p3 (mid gray matter, surfY - 0.15) -> p4 (deep layer V, surfY - 0.31)
      const p0 = new THREE.Vector3(Math.cos(ang) * rExit, 0.43, Math.sin(ang) * rExit);
      const p1 = new THREE.Vector3(
        Math.cos(ang + 0.06) * (rExit + (rTarget - rExit) * 0.55),
        0.24 + (rand() - 0.5) * 0.025,
        Math.sin(ang + 0.06) * (rExit + (rTarget - rExit) * 0.55),
      );
      const p2 = new THREE.Vector3(tx, surfY, tz);
      const p3 = new THREE.Vector3(tx * 1.015, surfY - 0.16, tz * 1.015);
      const p4 = new THREE.Vector3(tx * 1.025, surfY - 0.32, tz * 1.025);

      const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3, p4]);
      threadCurves.push(curve);
      tubeGeos.push(new THREE.TubeGeometry(curve, 20, 0.0082 * radiusScale, 5, false));

      // Place ALL 4 gold sensor pads STRICTLY INSIDE cortical gray matter (between p2 and p4: u = 0.62..0.95)!
      // Double-check every sampled point is strictly below cortexSurfaceY(x, z) - 0.03!
      for (let p = 0; p < 4; p++) {
        const pt = curve.getPoint(0.60 + p * 0.115);
        const localSurf = cortexSurfaceY(pt.x, pt.z);
        if (pt.y > localSurf - 0.035) pt.y = localSurf - 0.035 - p * 0.02;
        padPositions.push(pt);
      }
    }

    const mergedTubes = new THREE.Mesh(mergeIndexedGeometries(tubeGeos), threadPolyimideMat);
    bundle.add(mergedTubes);

    const padGeo = new THREE.SphereGeometry(0.013 * radiusScale, 6, 5);
    const padInst = new THREE.InstancedMesh(padGeo, electrodePadMat, padPositions.length);
    const dObj = new THREE.Object3D();
    for (let i = 0; i < padPositions.length; i++) {
      dObj.position.copy(padPositions[i]);
      dObj.updateMatrix();
      padInst.setMatrixAt(i, dObj.matrix);
    }
    padInst.instanceMatrix.needsUpdate = true;
    bundle.add(padInst);

    return { bundle, curves: threadCurves };
  }

  const bundle64 = buildThreadBundle(64, 1.0, 0.92, 1024);
  const bundle128 = buildThreadBundle(128, 0.72, 1.04, 2048);
  bundle128.bundle.visible = false;
  threadsRoot.add(bundle64.bundle);
  threadsRoot.add(bundle128.bundle);

  // Live ascending electrical neural spark pulses gliding UP threads from buried pads -> N1 chip!
  const sparkCount = 48;
  const sparkGeo = new THREE.SphereGeometry(0.018, 8, 6);
  const sparkMat = new THREE.MeshStandardMaterial({
    color: ACCENT_TOKENS.teal,
    emissive: ACCENT_TOKENS.teal,
    emissiveIntensity: 1.1,
    roughness: 0.15,
    transparent: true,
    opacity: 0.95,
  });
  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCount);
  const sparkSeeds = Array.from({ length: sparkCount }, (_, i) => ({
    threadIdx: i,
    phase: (i * 0.37) % 1,
    speed: 0.42 + (i % 7) * 0.06,
  }));
  threadsRoot.add(sparkInst);

  // Variant-matched ascending signal ribbons (64 vs 128 spread)
  const makeRibbon = (curves) =>
    flowRibbon({
      curves: [0, 11, 23, 37, 49].map((idx) => {
        const c = curves[idx % curves.length];
        return [0.95, 0.72, 0.48, 0.24, 0.02].map((u) => {
          const pt = c.getPoint(u);
          return [pt.x, pt.y, pt.z];
        });
      }),
      radius: 0.022,
      color: "teal",
      colorStops: { start: "cobalt", mid: "teal", end: "orange", midAt: 0.55 },
      speed: 0.75,
      particleCount: 16,
      opacity: 0.55,
    });
  const neuralRibbon64 = makeRibbon(bundle64.curves);
  const neuralRibbon128 = makeRibbon(bundle128.curves);
  neuralRibbon128.group.visible = false;
  threadsRoot.add(neuralRibbon64.group);
  threadsRoot.add(neuralRibbon128.group);

  // Anchored cleanly on the outermost front-right thread so the horizontal leader NEVER crosses inner threads!
  stage.registerPart("neural_threads", threadsRoot, {
    anchor: [0.88, 0.06, 0.38],
    accent: "teal",
  });

  /* ------------------------------------------------------------------------ */
  /*  7. wireless_link — Clean Bluetooth Data Waves Rising Above the Scalp    */
  /* ------------------------------------------------------------------------ */
  const wirelessGroup = new THREE.Group();
  wirelessGroup.name = "wireless_link";

  const btRings = [];
  const btRingBaseMat = new THREE.MeshStandardMaterial({
    color: ACCENT_TOKENS.cobalt,
    emissive: ACCENT_TOKENS.cobalt,
    emissiveIntensity: 0.75,
    transparent: true,
    opacity: 0.65,
    roughness: 0.25,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 4; i++) {
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.24 + i * 0.16, 0.013, 10, 48),
      btRingBaseMat.clone(),
    );
    arc.rotation.x = Math.PI / 2;
    arc.position.y = 1.36 + i * 0.18;
    wirelessGroup.add(arc);
    btRings.push(arc);
  }

  const wirelessRibbon = flowRibbon({
    curves: [
      [[0.0, 1.24, 0.0], [0.10, 1.62, 0.06], [0.03, 1.98, -0.05]],
      [[0.0, 1.24, 0.0], [-0.11, 1.64, -0.05], [-0.04, 2.02, 0.06]],
    ],
    radius: 0.026,
    color: "cobalt",
    colorStops: { start: "orange", mid: "cobalt", end: "teal", midAt: 0.45 },
    speed: 0.9,
    particleCount: 14,
    opacity: 0.5,
  });
  wirelessGroup.add(wirelessRibbon.group);

  // Anchored cleanly on the outer right rim of the rising Bluetooth wave ring (well ABOVE the seated charging puck!)
  stage.registerPart("wireless_link", wirelessGroup, {
    anchor: [0.72, 2.08, -0.18],
    accent: "cobalt",
  });

  /* ------------------------------------------------------------------------ */
  /*  Live Physics-Driven Animation Loop                                      */
  /* ------------------------------------------------------------------------ */
  let simTime = 0;
  let smoothThought = 0.72;
  let smoothCharge = 0;
  let smoothCutaway = 0.75;
  const sparkDummy = new THREE.Object3D();
  const neuronDummy = new THREE.Object3D();

  return {
    setFocus: (ids, acc) => stage.setFocus(ids ?? null, acc || undefined),
    setReveal: (ids) => stage.setReveal(ids ?? null),
    setCamera: (preset, zoom) => stage.goToCamera(preset || "hero", zoom),
    resetCamera: () => stage.resetCamera(),
    setTheme: (theme) => stage.setTheme(theme),
    resize: () => stage.resize(),
    getCalloutPos: (id) => stage.projectAnchor(id),
    update(dt, sim = {}) {
      const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016;
      simTime += safeDt;
      const k = 1 - Math.exp(-safeDt * 10);

      const targetThought = sim.thoughtFrac ?? 0.72;
      const targetCharge = sim.chargeFrac ?? 0;
      const targetCutaway = sim.cutawayFrac ?? 0.75;

      smoothThought += (targetThought - smoothThought) * k;
      smoothCharge += (targetCharge - smoothCharge) * k;
      smoothCutaway += (targetCutaway - smoothCutaway) * k;

      // 1. Toggle 64-thread (Gen 1) vs 128-thread (Gen 2) child bundles & ribbons cleanly
      const isGen2 = sim.variant === "gen2";
      bundle64.bundle.visible = !isGen2;
      bundle128.bundle.visible = isGen2;
      neuralRibbon64.group.visible = !isGen2;
      neuralRibbon128.group.visible = isGen2;
      const activeCurves = isGen2 ? bundle128.curves : bundle64.curves;

      // 2. Peel-back scalp cover: hidden cleanly when cutaway >= 60%, visibly drapes over coin on Step 1 (35%) & 0%!
      const coverAlpha = Math.max(0, 1 - smoothCutaway / 0.60);
      scalpFullGroup.visible = coverAlpha > 0.02;
      scalpCoverMat.opacity = 0.78 * coverAlpha;
      scalpOpenGroup.visible = smoothCutaway > 0.15;

      // 3. Living cortical neurons inside gray matter pulsing with thought intent
      neuronMat.emissiveIntensity = 0.30 + smoothThought * 1.35;
      neuronMat.opacity = 0.28 + smoothThought * 0.68;
      for (let i = 0; i < neuronCount; i++) {
        const nd = neuronData[i];
        const blink = 0.45 + 0.55 * Math.sin(simTime * nd.speed * (0.5 + smoothThought) + nd.phase);
        const s = (0.45 + smoothThought * 0.85) * (0.55 + 0.65 * Math.pow(blink, 2));
        neuronDummy.position.set(nd.x, nd.y, nd.z);
        neuronDummy.scale.setScalar(s);
        neuronDummy.updateMatrix();
        neuronMesh.setMatrixAt(i, neuronDummy.matrix);
      }
      neuronMesh.instanceMatrix.needsUpdate = true;

      // 4. Electrical neural sparks gliding UPWARD along threads from buried electrodes -> N1 chip
      const sparkSpeed = 0.28 + smoothThought * 1.15;
      sparkMat.opacity = 0.18 + smoothThought * 0.82;
      sparkMat.emissiveIntensity = 0.45 + smoothThought * 1.1;
      for (let i = 0; i < sparkCount; i++) {
        const sd = sparkSeeds[i];
        sd.phase = (sd.phase + safeDt * sd.speed * sparkSpeed) % 1;
        const u = 0.96 - sd.phase * 0.94;
        const curve = activeCurves[(sd.threadIdx * (isGen2 ? 2 : 1)) % activeCurves.length];
        const pt = curve.getPoint(u);
        const fade = Math.sin(sd.phase * Math.PI);
        sparkDummy.position.copy(pt);
        sparkDummy.scale.setScalar((0.35 + smoothThought * 0.85) * fade);
        sparkDummy.updateMatrix();
        sparkInst.setMatrixAt(i, sparkDummy.matrix);
      }
      sparkInst.instanceMatrix.needsUpdate = true;

      const activeRibbon = isGen2 ? neuralRibbon128 : neuralRibbon64;
      activeRibbon.update(safeDt, {
        speedScale: 0.35 + smoothThought * 1.45,
        opacityScale: 0.14 + smoothThought * 0.72,
      });

      // 5. N1 chip die live processing glow
      chipPulseMat.emissiveIntensity =
        0.25 + smoothThought * (0.65 + 0.35 * Math.sin(simTime * (4 + smoothThought * 6)));

      // 6. External magnetic charging puck & strictly-below downward inductive power rings (synced at >= 10%)
      const showCharger = smoothCharge >= 0.095;
      chargerPuckGroup.visible = showCharger;
      chargeWavesGroup.visible = showCharger;
      if (showCharger) {
        // Rests directly onto the scalp arch (bottom face at y = 1.395 when chargingPct = 80% -> 100%!)
        chargerPuckGroup.position.y = 1.72 - Math.min(1, smoothCharge * 1.25) * 0.25;
        const puckBottomY = chargerPuckGroup.position.y - 0.085;
        for (let i = 0; i < chargeRings.length; i++) {
          const phase = (simTime * 0.95 + i * 0.25) % 1;
          const ring = chargeRings[i];
          ring.position.y = puckBottomY - 0.03 - phase * Math.max(0.16, puckBottomY - 1.12);
          const sc = 0.96 - phase * 0.22;
          ring.scale.setScalar(sc);
          ring.material.opacity = Math.sin(phase * Math.PI) * 0.78 * smoothCharge;
        }
      }

      // 7. Rising Bluetooth wireless signal arcs (cleanly lifted ABOVE seated charging puck when charging!)
      const btVis = Math.max(0.32, 0.25 + smoothThought * 0.75);
      const btBaseY = showCharger ? 1.74 : 1.32;
      for (let i = 0; i < btRings.length; i++) {
        const phase = (simTime * (0.55 + smoothThought * 0.65) + i * 0.25) % 1;
        const arc = btRings[i];
        arc.position.y = btBaseY + phase * 0.58;
        arc.scale.setScalar(0.42 + phase * 0.86);
        arc.material.opacity = Math.sin(phase * Math.PI) * 0.68 * btVis;
      }
      wirelessRibbon.update(safeDt, {
        speedScale: 0.45 + smoothThought * 1.25,
        opacityScale: btVis * (showCharger ? 0.22 : 0.65),
      });

      stage.render(safeDt);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
