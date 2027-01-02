/*
 * VERIFIED_ARCHITECTURE — Exotic Concert Grand Piano (Steinway Model D-274 / Érard Double-Escapement)
 * - Authentic grand piano handedness: pianist at -X facing +X; straight bass spine along -Z (left),
 *   sweeping S-curve treble bentside along +Z (right, facing hero camera), lid hinged on straight bass spine
 *   and propped open at 38 deg on a solid brass stick seated directly in a brass socket on the treble bentside rim.
 * - Full 88-key concert keyboard (52 white keys A0-C8 + 36 black keys = 88 exact) with centered 3-pedal lyre.
 * - Real overstrung (cross-strung) scale: steel treble/tenor strings at y = 0.485 bearing across a maple
 *   treble bridge (y_top = 0.478) onto the cast-iron perimeter hitch-pin flange; elevated copper-wound bass
 *   strings at y = 0.545 crossing diagonally OVER the tenor strings across the bass bridge (y_top = 0.538).
 * - Bronze-lacquered cast-iron harp plate with 4 radiating structural struts, 3 circular soundholes, and
 *   perimeter bolts carrying 184 kN (~18.8 metric tons) above a crowned Sitka spruce soundboard.
 * - Front-right treble cutaway exposes the complete Érard double-escapement action with millimeter clearances:
 *   hammer tip reaches y = 0.479 at 47 mm strike (kissing y = 0.485 A4 tight 3-string trichord with zero
 *   penetration), crimson let-off button suspended from a solid regulating rail bracket above the jack toe,
 *   brass repetition spring seated cleanly between wippen & repetition lever, and Single-Escapement physically
 *   hiding the repetition lever while locking the jack out at 26 deg during partial release.
 */

import * as THREE from "three";
import {
  addArchitecturalEdges,
  baseMount,
  boxPlate,
  createStudioStage,
  createSurfaceMaterial,
  curvedRim,
  fastenerRing,
  finArray,
  flowRibbon,
  spring,
  strut,
  strutBatch,
  tunedStrings,
} from "../../src/studio/engine-a.ts";

// Continuous laminated maple outer rim in (x, z) — pianist at -X facing +X,
// straight bass spine along z = -1.30, sweeping S-curve treble bentside along +Z.
const GRAND_OUTER_CONTOUR = [
  [-1.08, 1.18], // Front-right cutaway start (exposes treble action bay cleanly!)
  [-0.55, 0.92],
  [0.05, 0.52],
  [0.78, 0.34],
  [1.62, 0.28],
  [2.26, -0.06],
  [2.32, -0.68],
  [1.92, -1.16],
  [1.22, -1.30],
  [-0.25, -1.30],
  [-1.88, -1.30], // Front-left bass cheek
];

const GRAND_LID_PTS = [
  [-1.82, 1.24],
  [-1.06, 1.16],
  [-0.54, 0.90],
  [0.05, 0.50],
  [0.76, 0.32],
  [1.58, 0.26],
  [2.20, -0.06],
  [2.26, -0.66],
  [1.88, -1.12],
  [1.20, -1.26],
  [-0.25, -1.26],
  [-1.82, -1.26],
];

// Interior belly contour starting behind hammer-strike line (x >= -1.12)
const GRAND_BELLY_PTS = [
  [-1.12, 1.00],
  [-0.56, 0.78],
  [0.04, 0.40],
  [0.74, 0.22],
  [1.54, 0.16],
  [2.12, -0.10],
  [2.18, -0.64],
  [1.82, -1.06],
  [1.16, -1.18],
  [-0.25, -1.18],
  [-1.12, -1.18],
];

// Cast-iron perimeter hitch-pin arc (every treble & tenor string terminates squarely ON the solid bronze flange!)
const HITCH_ARC_PTS = [
  [-0.56, 0.72],
  [-0.08, 0.41],
  [0.45, 0.24],
  [1.08, 0.16],
  [1.64, 0.08],
  [2.02, -0.22],
  [2.04, -0.68],
  [1.76, -1.00],
];

function makeContourShape(pts, inset = 0) {
  const curvePts = pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(curvePts, true, "centripetal", 0.5);
  const samples = curve.getPoints(72);
  let cx = 0;
  let cz = 0;
  for (const p of samples) {
    cx += p.x;
    cz += p.z;
  }
  cx /= samples.length;
  cz /= samples.length;

  const shape = new THREE.Shape();
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i];
    const dx = p.x - cx;
    const dz = p.z - cz;
    const len = Math.hypot(dx, dz) || 1;
    const sx = p.x - (dx / len) * inset;
    const sz = p.z - (dz / len) * inset;
    if (i === 0) shape.moveTo(sx, -sz);
    else shape.lineTo(sx, -sz);
  }
  shape.closePath();
  return shape;
}

function createTurnedLeg(x, z, topY, floorY, lacquerMat, brassMat) {
  const leg = new THREE.Group();
  const totalH = topY - floorY;

  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.22), lacquerMat);
  cap.position.set(x, topY - 0.07, z);
  cap.castShadow = true;
  cap.receiveShadow = true;
  addArchitecturalEdges(cap, 28, { opacity: 0.16 });
  leg.add(cap);

  const shaftH = totalH - 0.28;
  const shaftGeo = new THREE.CylinderGeometry(0.088, 0.052, shaftH, 16);
  const shaftMesh = new THREE.Mesh(shaftGeo, lacquerMat);
  shaftMesh.position.set(x, topY - 0.14 - shaftH * 0.5, z);
  shaftMesh.castShadow = true;
  shaftMesh.receiveShadow = true;
  addArchitecturalEdges(shaftMesh, 30, { opacity: 0.16 });
  leg.add(shaftMesh);

  const ferrule = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.048, 0.075, 16),
    brassMat,
  );
  ferrule.position.set(x, floorY + 0.105, z);
  ferrule.castShadow = true;
  leg.add(ferrule);

  const casterWheel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.046, 0.036, 16),
    brassMat,
  );
  casterWheel.rotation.x = Math.PI / 2;
  casterWheel.position.set(x, floorY + 0.046, z);
  casterWheel.castShadow = true;
  leg.add(casterWheel);

  return leg;
}

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme,
    cameraMode: "telephoto",
    fov: 26,
    gtao: true,
    gtaoIntensity: 0.50,
    gtaoRadius: 0.26,
    cameraPresets: {
      // Lifted target.y = -0.62 ensures all 3 legs, casters & pedals sit cleanly ABOVE the bottom subtitle card!
      hero: { position: [-7.0, 4.7, 10.4], target: [0.05, -0.62, -0.05], zoom: 0.94 },
      harp: { position: [-1.1, 6.4, 6.4], target: [0.32, 0.05, -0.18], zoom: 1.22 },
      wippen: { position: [-1.52, 0.62, 3.25], target: [-1.56, 0.24, 0.94], zoom: 1.78 },
      // Clean eye-level macro angle keeps top-left HUD 100% on pure light studio paper AND hammer->string sightline clear!
      letoff: { position: [-1.14, 0.45, 3.12], target: [-1.45, 0.28, 0.94], zoom: 1.72 },
      double: { position: [-1.70, 0.56, 3.15], target: [-1.54, 0.26, 0.94], zoom: 1.88 },
      // Shifted right & lifted slightly so propped lid clears left Challenge card AND legs clear subtitle!
      sustain: { position: [-6.9, 4.6, 11.2], target: [-0.42, -0.58, -0.05], zoom: 0.88 },
    },
    initialCamera: "hero",
  });

  const FLOOR_Y = -1.35;
  stage.root.add(baseMount({ y: FLOOR_Y, radius: 4.1 }));

  const ebonyColorLight = 0x1b1e23;
  const ebonyColorDark = 0x383f4e;
  const ebonyLacquerMat = createSurfaceMaterial("graphite", {
    finish: "lacquer",
    repeat: [4, 2],
    roughness: 0.12,
    metalness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    tintHex: ebonyColorLight,
    lockColor: true,
  });
  ebonyLacquerMat.userData.darkTintHex = ebonyColorDark;

  const brassMat = createSurfaceMaterial("clayMid", {
    finish: "brushed",
    repeat: [3, 3],
    roughness: 0.22,
    metalness: 0.86,
    tintHex: 0xd8b24c,
    lockColor: true,
  });
  const spruceMat = createSurfaceMaterial("clayLight", {
    finish: "woodGrain",
    repeat: [7, 3],
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.24,
    clearcoatRoughness: 0.28,
    tintHex: 0xdec08b,
    lockColor: false,
  });
  const mapleWoodMat = createSurfaceMaterial("clayLight", {
    finish: "woodGrain",
    repeat: [4, 2],
    roughness: 0.48,
    metalness: 0.02,
    tintHex: 0xe6cfa4,
    lockColor: false,
  });
  const mahoganyMat = createSurfaceMaterial("clayDark", {
    finish: "woodGrain",
    repeat: [3, 2],
    roughness: 0.44,
    metalness: 0.04,
    tintHex: 0x6f2d22,
    lockColor: true,
  });
  const woolFeltMat = createSurfaceMaterial("clayLight", {
    finish: "felt",
    repeat: [4, 4],
    roughness: 0.92,
    metalness: 0.0,
    tintHex: 0xf4efe4,
    lockColor: false,
  });
  const crimsonFeltMat = createSurfaceMaterial("clayDark", {
    finish: "felt",
    repeat: [4, 4],
    roughness: 0.9,
    metalness: 0.0,
    tintHex: 0xb91c1c,
    lockColor: true,
  });
  const leatherMat = createSurfaceMaterial("clayMid", {
    finish: "felt",
    repeat: [3, 3],
    roughness: 0.82,
    metalness: 0.02,
    tintHex: 0xc99c6e,
    lockColor: true,
  });

  const makeEbonyBox = (w, h, d) => {
    const b = boxPlate({
      w,
      h,
      d,
      tone: "graphite",
      finish: "lacquer",
      clearcoat: 0.95,
      tintHex: ebonyColorLight,
      lockColor: true,
    });
    const m = b.userData.plateMesh?.material;
    if (m) m.userData.darkTintHex = ebonyColorDark;
    return b;
  };

  /* ------------------------------------------------------------------------ */
  /*  1. rim_case — Sweeping Gloss-Ebony S-Curve Rim, Legs, Pedal Lyre & Lid  */
  /* ------------------------------------------------------------------------ */
  const rimCase = new THREE.Group();
  rimCase.name = "rim_case";

  const outerRim = curvedRim({
    contour: GRAND_OUTER_CONTOUR,
    height: 0.62,
    wallThickness: 0.11,
    y0: 0.0,
    closed: false,
    subdivisions: 7,
    material: ebonyLacquerMat,
    edgeThresholdDeg: 28,
  });
  rimCase.add(outerRim);

  const bezelVert = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.62, 0.116), brassMat);
  bezelVert.position.set(-1.08, 0.31, 1.13);
  bezelVert.castShadow = true;
  rimCase.add(bezelVert);

  const keybed = makeEbonyBox(1.44, 0.12, 2.60);
  keybed.position.set(-1.74, 0.04, -0.02);
  rimCase.add(keybed);

  const bassCheek = makeEbonyBox(0.68, 0.36, 0.11);
  bassCheek.position.set(-2.14, 0.24, -1.28);
  rimCase.add(bassCheek);

  const cutawaySill = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.036, 0.042), brassMat);
  cutawaySill.position.set(-1.50, 0.115, 1.19);
  cutawaySill.castShadow = true;
  rimCase.add(cutawaySill);

  const fallboard = makeEbonyBox(0.18, 0.24, 1.52);
  fallboard.position.set(-1.82, 0.42, -0.54);
  rimCase.add(fallboard);

  // Three grounded turned legs with brass ferrules & casters
  rimCase.add(createTurnedLeg(-1.98, -1.10, 0.0, FLOOR_Y, ebonyLacquerMat, brassMat));
  rimCase.add(createTurnedLeg(-1.98, 1.06, 0.0, FLOOR_Y, ebonyLacquerMat, brassMat));
  rimCase.add(createTurnedLeg(1.78, -0.48, 0.04, FLOOR_Y, ebonyLacquerMat, brassMat));

  // Pedal Lyre centered squarely under the keyboard midpoint (z = -0.02)!
  const lyreGroup = new THREE.Group();
  const lyreBox = makeEbonyBox(0.16, 0.16, 0.56);
  lyreBox.position.set(-1.74, FLOOR_Y + 0.14, -0.02);
  lyreGroup.add(lyreBox);

  lyreGroup.add(
    strutBatch({
      segments: [
        { from: [-1.74, 0.02, -0.22], to: [-1.74, FLOOR_Y + 0.20, -0.22], r: 0.028 },
        { from: [-1.74, 0.02, 0.18], to: [-1.74, FLOOR_Y + 0.20, 0.18], r: 0.028 },
        { from: [-1.74, FLOOR_Y + 0.20, -0.18], to: [-1.05, 0.05, -0.18], r: 0.018 },
        { from: [-1.74, FLOOR_Y + 0.20, 0.14], to: [-1.05, 0.05, 0.14], r: 0.018 },
      ],
      tone: "graphite",
      finish: "lacquer",
    }),
  );

  lyreGroup.add(
    strutBatch({
      segments: [
        { from: [-1.72, FLOOR_Y + 0.22, -0.14], to: [-1.72, 0.04, -0.14], r: 0.009 },
        { from: [-1.72, FLOOR_Y + 0.22, -0.02], to: [-1.72, 0.04, -0.02], r: 0.009 },
        { from: [-1.72, FLOOR_Y + 0.22, 0.10], to: [-1.72, 0.04, 0.10], r: 0.009 },
      ],
      tone: "clayMid",
      finish: "brushed",
    }),
  );

  const pedalOffsets = [-0.14, -0.02, 0.10];
  let sustainPedalPivot = null;
  for (let i = 0; i < 3; i++) {
    const pPivot = new THREE.Group();
    pPivot.position.set(-1.74, FLOOR_Y + 0.14, pedalOffsets[i]);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.045), brassMat);
    arm.position.set(-0.14, 0, 0);
    arm.castShadow = true;
    pPivot.add(arm);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.022, 12), brassMat);
    pad.position.set(-0.26, 0, 0);
    pad.scale.set(1.3, 1, 0.85);
    pad.castShadow = true;
    pPivot.add(pad);
    lyreGroup.add(pPivot);
    if (i === 2) sustainPedalPivot = pPivot;
  }
  rimCase.add(lyreGroup);

  // Propped Acoustic Lid hinged cleanly along straight bass spine (z = -1.30, y = 0.63)
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.63, -1.30);
  const lidShape = makeContourShape(GRAND_LID_PTS, -0.04);
  const lidGeo = new THREE.ExtrudeGeometry(lidShape, {
    depth: 0.048,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 14,
  });
  lidGeo.rotateX(-Math.PI / 2);
  lidGeo.translate(0, 0, 1.30);
  const lidMesh = new THREE.Mesh(lidGeo, ebonyLacquerMat);
  lidMesh.castShadow = true;
  lidMesh.receiveShadow = true;
  addArchitecturalEdges(lidMesh, 30, { opacity: 0.18 });
  lidPivot.add(lidMesh);
  const LID_ANGLE = 38 * (Math.PI / 180);
  lidPivot.rotation.x = -LID_ANGLE;
  rimCase.add(lidPivot);

  for (const hx of [-1.25, 0.05, 1.25]) {
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 10), brassMat);
    hinge.rotation.z = Math.PI / 2;
    hinge.position.set(hx, 0.635, -1.30);
    rimCase.add(hinge);
  }

  // Brass lid prop stick seated squarely in a solid brass cup ON TOP of the curved treble bentside rim!
  // At x = -0.35, outer bentside rim centerline sits at z = 0.75, y_top = 0.625 (100% OUTSIDE all strings!).
  const propBase = [-0.35, 0.625, 0.74];
  const propCup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.032, 14), brassMat);
  propCup.position.set(propBase[0], propBase[1] + 0.008, propBase[2]);
  propCup.castShadow = true;
  rimCase.add(propCup);

  const localZ = 2.02;
  const propTop = [
    propBase[0],
    0.63 + Math.sin(LID_ANGLE) * localZ - 0.02,
    -1.30 + Math.cos(LID_ANGLE) * localZ,
  ];
  const lidStick = strut({
    from: propBase,
    to: propTop,
    r: 0.019,
    tone: "clayMid",
    finish: "brushed",
  });
  lidStick.material = brassMat;
  rimCase.add(lidStick);

  stage.registerPart("rim_case", rimCase, {
    anchor: [0.35, 0.52, 0.52],
    accent: "gold",
  });

  /* ------------------------------------------------------------------------ */
  /*  2. soundboard — Quartersawn Sitka Spruce Board, Ribs & Maple Bridges    */
  /* ------------------------------------------------------------------------ */
  const soundboardGroup = new THREE.Group();
  soundboardGroup.name = "soundboard";

  const sbShape = makeContourShape(GRAND_BELLY_PTS, 0.06);
  const sbGeo = new THREE.ExtrudeGeometry(sbShape, {
    depth: 0.065,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  sbGeo.rotateX(-Math.PI / 2);
  sbGeo.translate(0, 0.14, 0);
  const sbMesh = new THREE.Mesh(sbGeo, spruceMat);
  sbMesh.castShadow = true;
  sbMesh.receiveShadow = true;
  addArchitecturalEdges(sbMesh, 28, { opacity: 0.16 });
  soundboardGroup.add(sbMesh);

  const ribs = finArray({
    count: 8,
    spacing: 0.25,
    w: 0.042,
    h: 0.052,
    d: 0.96,
    axis: "x",
    tone: "clayLight",
    finish: "woodGrain",
  });
  ribs.position.set(0.32, 0.11, -0.46);
  ribs.rotation.y = 0.18;
  soundboardGroup.add(ribs);

  // Curved Maple Treble Bridge extending from under the hero cutaway trichord ([-0.86, 0.85])
  // cleanly across mainOpening (ending at x = 1.18 < 1.36 so zero cast-iron overlap!)
  const trebleBridgePts = [
    [-0.86, 0.85],
    [-0.38, 0.52],
    [0.16, 0.24],
    [0.74, -0.04],
    [1.18, -0.44],
  ];
  const trebleBridge = curvedRim({
    contour: trebleBridgePts,
    height: 0.278,
    wallThickness: 0.055,
    y0: 0.20,
    closed: false,
    subdivisions: 5,
    material: mapleWoodMat,
    edgeThresholdDeg: 28,
  });
  soundboardGroup.add(trebleBridge);

  // Elevated Maple Bass Bridge spanning the entire diagonal overstrung bass band (all 10 bass strings bear across it!)
  const bassBridge = boxPlate({
    w: 0.96,
    h: 0.338,
    d: 0.080,
    tone: "clayLight",
    finish: "woodGrain",
    tintHex: 0xdfb97a,
    lockColor: false,
  });
  bassBridge.position.set(1.30, 0.369, -0.26);
  bassBridge.rotation.y = -0.96;
  soundboardGroup.add(bassBridge);

  // Refined warm golden acoustic projection waves (only visible when sustain pedal opens!)
  const acousticWave = flowRibbon({
    curves: [
      [
        [0.18, 0.42, -0.28],
        [0.20, 0.88, -0.12],
        [0.20, 1.28, 0.28],
        [0.18, 1.44, 0.86],
      ],
      [
        [0.72, 0.42, -0.42],
        [0.74, 0.86, -0.22],
        [0.74, 1.22, 0.18],
        [0.72, 1.38, 0.76],
      ],
    ],
    radius: 0.026,
    color: "gold",
    colorStops: { start: "gold", mid: "gold", end: "orange", midAt: 0.62 },
    speed: 0.75,
    particleCount: 18,
    opacity: 0.38,
  });
  soundboardGroup.add(acousticWave.group);

  stage.registerPart("soundboard", soundboardGroup, {
    anchor: [0.62, 0.32, -0.58],
    accent: "gold",
  });

  /* ------------------------------------------------------------------------ */
  /*  3. harp_plate — Bronze-Lacquered Cast-Iron Harp Plate (184 kN Load!)    */
  /* ------------------------------------------------------------------------ */
  const harpGroup = new THREE.Group();
  harpGroup.name = "harp_plate";

  const harpMat = createSurfaceMaterial("clayMid", {
    finish: "castBronze",
    repeat: [5, 5],
    roughness: 0.34,
    metalness: 0.72,
    clearcoat: 0.28,
    clearcoatRoughness: 0.24,
    tintHex: 0xc99c49,
    lockColor: false,
  });

  // Wide perimeter cast-iron flange so EVERY string hitch pin seats squarely in solid bronze!
  const harpOuter = makeContourShape(GRAND_BELLY_PTS, 0.06);
  const mainOpening = new THREE.Path();
  mainOpening.moveTo(-0.88, 0.80);
  mainOpening.lineTo(0.72, 0.82);
  mainOpening.quadraticCurveTo(1.30, 0.72, 1.36, 0.28);
  mainOpening.quadraticCurveTo(1.12, 0.02, 0.42, -0.02);
  mainOpening.quadraticCurveTo(-0.28, -0.18, -0.88, -0.52);
  mainOpening.closePath();
  harpOuter.holes.push(mainOpening);

  for (const [hx, hzNeg, hr] of [
    [1.76, 0.56, 0.13],
    [1.52, 0.08, 0.12],
    [1.08, -0.02, 0.10],
  ]) {
    const hole = new THREE.Path();
    hole.absarc(hx, hzNeg, hr, 0, Math.PI * 2, true);
    harpOuter.holes.push(hole);
  }

  const harpGeo = new THREE.ExtrudeGeometry(harpOuter, {
    depth: 0.072,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  harpGeo.rotateX(-Math.PI / 2);
  harpGeo.translate(0, 0.36, 0);
  const harpMesh = new THREE.Mesh(harpGeo, harpMat);
  harpMesh.castShadow = true;
  harpMesh.receiveShadow = true;
  addArchitecturalEdges(harpMesh, 26, { opacity: 0.20 });
  harpGroup.add(harpMesh);

  // Front Pinblock / Wrestplank Deck sitting cleanly above the action bay (y = 0.435..0.475)
  const pinblockPlate = boxPlate({
    w: 0.36,
    h: 0.044,
    d: 1.98,
    tone: "clayMid",
    finish: "castBronze",
    roughness: 0.34,
    metalness: 0.72,
    tintHex: 0xc99c49,
    lockColor: false,
  });
  pinblockPlate.position.set(-1.58, 0.445, -0.18);
  harpGroup.add(pinblockPlate);

  // Front-right narrow bronze treble bridge nose supporting the A4 hero trichord tuning pins cleanly above shank
  const heroPinNose = boxPlate({
    w: 0.22,
    h: 0.032,
    d: 0.22,
    tone: "clayMid",
    finish: "castBronze",
    roughness: 0.34,
    metalness: 0.72,
    tintHex: 0xc99c49,
    lockColor: false,
  });
  heroPinNose.position.set(-1.60, 0.464, 0.94);
  harpGroup.add(heroPinNose);

  // 4 Radiating Cast-Iron Tension Struts (kept below treble string plane & clear of hero cutaway sightline!)
  const harpStruts = strutBatch({
    segments: [
      { from: [-1.42, 0.41, -1.04], to: [1.86, 0.40, -0.90], r: 0.038 },
      { from: [-1.42, 0.41, -0.52], to: [2.00, 0.40, -0.46], r: 0.042 },
      { from: [-1.42, 0.41, 0.12], to: [1.58, 0.40, 0.06], r: 0.040 },
      { from: [-1.42, 0.37, 0.54], to: [0.32, 0.37, 0.22], r: 0.032 },
      { from: [-1.42, 0.41, -1.08], to: [-1.42, 0.41, 0.62], r: 0.026 },
    ],
    tone: "clayMid",
    finish: "castBronze",
  });
  for (const c of harpStruts.children) {
    if (c instanceof THREE.Mesh) c.material = harpMat;
  }
  harpGroup.add(harpStruts);

  const boltRingTail = fastenerRing({
    radius: 0.34,
    count: 8,
    boltRadius: 0.018,
    boltHeight: 0.024,
    axis: "y",
    tone: "graphite",
  });
  boltRingTail.position.set(1.74, 0.44, -0.52);
  harpGroup.add(boltRingTail);

  stage.registerPart("harp_plate", harpGroup, {
    anchor: [0.92, 0.45, -0.22],
    accent: "orange",
  });

  /* ------------------------------------------------------------------------ */
  /*  4. keyboard — Full Exact 88-Key Concert Keyboard (52 white + 36 black)  */
  /* ------------------------------------------------------------------------ */
  const keyboardGroup = new THREE.Group();
  keyboardGroup.name = "keyboard";

  const ivoryMat = createSurfaceMaterial("clayLight", {
    finish: "lacquer",
    roughness: 0.18,
    metalness: 0.02,
    clearcoat: 0.75,
    tintHex: 0xf7f4eb,
    lockColor: false,
  });
  const ebonyKeyMat = createSurfaceMaterial("graphite", {
    finish: "lacquer",
    roughness: 0.24,
    metalness: 0.05,
    clearcoat: 0.55,
    tintHex: 0x202328,
    lockColor: true,
  });

  // Exact 88-key layout: 52 white keys (A0..C8) + 36 black keys (A#0..A#7)
  const whiteCount = 52;
  const kbSpan = 2.38;
  const keyPitch = kbSpan / whiteCount;
  // Place hero cutaway key at index 46 (E7, naturally adjacent to F7 with no black key between!)
  // so ALL 36 black keys stay 100% present!
  const HERO_KEY_IDX = 46;
  const HERO_Z = -1.18 + HERO_KEY_IDX * keyPitch; // ≈ +0.925

  const whiteGeo = new THREE.BoxGeometry(0.56, 0.052, keyPitch * 0.88);
  const whiteInst = new THREE.InstancedMesh(whiteGeo, ivoryMat, whiteCount - 1);
  // Note-in-octave index starting at A0 (i=0 -> note 5=A, i=1 -> 6=B, i=2 -> 0=C, ... i=51 -> 0=C8)
  const sharpAfterNotes = new Set([0, 1, 3, 4, 5]); // C, D, F, G, A have a black key to their right
  const blackPositions = [];
  const dummy = new THREE.Object3D();

  let wIdx = 0;
  for (let i = 0; i < whiteCount; i++) {
    const z = -1.18 + i * keyPitch;
    if (i !== HERO_KEY_IDX) {
      dummy.position.set(-2.14, 0.135, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      whiteInst.setMatrixAt(wIdx++, dummy.matrix);
    }
    const noteInOctave = (i + 5) % 7;
    if (i < whiteCount - 1 && sharpAfterNotes.has(noteInOctave)) {
      blackPositions.push(z + keyPitch * 0.5);
    }
  }
  whiteInst.instanceMatrix.needsUpdate = true;
  whiteInst.castShadow = true;
  whiteInst.receiveShadow = true;
  keyboardGroup.add(whiteInst);

  const blackGeo = new THREE.BoxGeometry(0.35, 0.044, keyPitch * 0.56);
  const blackInst = new THREE.InstancedMesh(blackGeo, ebonyKeyMat, blackPositions.length);
  for (let i = 0; i < blackPositions.length; i++) {
    dummy.position.set(-2.03, 0.175, blackPositions[i]);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    blackInst.setMatrixAt(i, dummy.matrix);
  }
  blackInst.instanceMatrix.needsUpdate = true;
  blackInst.castShadow = true;
  blackInst.receiveShadow = true;
  keyboardGroup.add(blackInst);

  const nameboardFelt = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.025, 2.40),
    crimsonFeltMat,
  );
  nameboardFelt.position.set(-1.86, 0.172, -0.01);
  keyboardGroup.add(nameboardFelt);

  stage.registerPart("keyboard", keyboardGroup, {
    anchor: [-2.18, 0.18, -0.25],
    accent: "cobalt",
  });

  /* ------------------------------------------------------------------------ */
  /*  5. strings — Tight A4 Trichord + Grounded Hitch-Pin Fan + Overstrung    */
  /* ------------------------------------------------------------------------ */
  const TREBLE_Y = 0.485;
  const BASS_Y = 0.545;
  const hitchCurve = new THREE.CatmullRomCurve3(
    HITCH_ARC_PTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    "centripetal",
    0.5,
  );

  const stringSpecs = [];
  const heroA4Indices = [];

  // Tight 3-string demonstration trichord centered squarely over HERO_Z, visibly crossing trebleBridge!
  for (const dz of [-0.014, 0, 0.014]) {
    heroA4Indices.push(stringSpecs.length);
    stringSpecs.push({
      from: [-1.58, TREBLE_Y, HERO_Z + dz],
      to: [-0.54, TREBLE_Y, 0.72 + dz * 0.6],
      radius: 0.0068,
      copper: false,
    });
  }

  // 20 Steel treble & tenor strings terminating squarely on the cast-iron hitch-pin perimeter arc!
  for (let i = 0; i < 20; i++) {
    const u = i / 19;
    const zStart = 0.78 - u * 1.28;
    const hPt = hitchCurve.getPoint(0.04 + u * 0.94);
    stringSpecs.push({
      from: [-1.58, TREBLE_Y, zStart],
      to: [hPt.x, TREBLE_Y, hPt.z],
      radius: 0.0058,
      copper: false,
    });
  }

  // 10 Overstrung Copper-Wound Bass Strings angling diagonally OVER the tenor fan & across bassBridge!
  for (let i = 0; i < 10; i++) {
    const u = i / 9;
    const zStart = -0.58 - u * 0.48;
    const xEnd = 1.48 + Math.sin(u * Math.PI) * 0.46;
    const zEnd = 0.06 - u * 0.62;
    stringSpecs.push({
      from: [-1.56, BASS_Y, zStart],
      to: [xEnd, BASS_Y, zEnd],
      radius: 0.0115 + u * 0.0025,
      copper: true,
    });
  }

  const stringsHandle = tunedStrings({
    strings: stringSpecs,
    showPins: true,
    pinHeight: 0.044,
  });

  stage.registerPart("strings", stringsHandle.group, {
    anchor: [-0.22, 0.53, 0.16],
    accent: "cobalt",
  });

  /* ------------------------------------------------------------------------ */
  /*  6. HERO CUTAWAY ÉRARD DOUBLE-ESCAPEMENT ACTION (Zero Clipping / Float!) */
  /* ------------------------------------------------------------------------ */
  const keyWippenGroup = new THREE.Group();
  keyWippenGroup.name = "key_wippen";

  // Solid hardwood balance rail fulcrum beam + crimson balance felt washer seated on keybed!
  const balanceRail = boxPlate({
    w: 0.14,
    h: 0.036,
    d: 2.38,
    tone: "clayMid",
    finish: "woodGrain",
    tintHex: 0xc29e68,
    lockColor: true,
  });
  balanceRail.position.set(-1.90, 0.102, -0.02);
  keyWippenGroup.add(balanceRail);

  const balanceFelt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.024, 0.012, 12),
    crimsonFeltMat,
  );
  balanceFelt.position.set(-1.90, 0.118, HERO_Z);
  keyWippenGroup.add(balanceFelt);

  const balancePin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.010, 0.010, 0.092, 10),
    brassMat,
  );
  balancePin.position.set(-1.90, 0.140, HERO_Z);
  keyWippenGroup.add(balancePin);

  // Articulating Hero Key Lever pivoting cleanly on the balance rail fulcrum at x = -1.90
  const heroKeyPivot = new THREE.Group();
  heroKeyPivot.position.set(-1.90, 0.130, HERO_Z);
  const keyFront = boxPlate({
    w: 0.56,
    h: 0.048,
    d: keyPitch * 0.90,
    tone: "clayLight",
    finish: "lacquer",
    clearcoat: 0.85,
    tintHex: 0xf7f4eb,
  });
  keyFront.position.set(-0.24, 0, 0);
  heroKeyPivot.add(keyFront);

  const keyTail = boxPlate({
    w: 0.72,
    h: 0.038,
    d: 0.052,
    tone: "clayLight",
    finish: "woodGrain",
    tintHex: 0xe6cfa4,
  });
  keyTail.position.set(0.36, 0, 0);
  heroKeyPivot.add(keyTail);

  // Brass capstan screw sized to kiss the underside of wippenBeam cleanly (zero penetration!)
  const capstan = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.0085, 0.044, 10),
    brassMat,
  );
  capstan.position.set(0.28, 0.038, 0);
  heroKeyPivot.add(capstan);

  // Leather-faced Backcheck angled forward-left INTO the hammer tail's rebound swing arc!
  // Clears the raised hammer tail cleanly at let-off (83%) and catches it squarely on rebound (95%).
  const backcheckWire = strut({
    from: [0.655, 0.018, 0],
    to: [0.630, 0.105, 0],
    r: 0.008,
    tone: "clayMid",
    finish: "brushed",
  });
  backcheckWire.material = brassMat;
  heroKeyPivot.add(backcheckWire);
  const backcheckHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.036, 0.062, 0.050),
    leatherMat,
  );
  backcheckHead.position.set(0.626, 0.122, 0);
  backcheckHead.rotation.z = 0.22;
  backcheckHead.castShadow = true;
  heroKeyPivot.add(backcheckHead);
  keyWippenGroup.add(heroKeyPivot);

  // Solid Action Bracket Rail grounded in keybed; regulating arm stops at z = HERO_Z - 0.024 (clear behind shank!)
  const actionRail = strutBatch({
    segments: [
      { from: [-1.78, 0.09, HERO_Z - 0.068], to: [-1.78, 0.378, HERO_Z - 0.068], r: 0.016 },
      { from: [-1.78, 0.205, HERO_Z - 0.068], to: [-1.78, 0.205, HERO_Z + 0.036], r: 0.014 },
      { from: [-1.78, 0.340, HERO_Z - 0.068], to: [-1.78, 0.340, HERO_Z + 0.036], r: 0.014 },
      { from: [-1.78, 0.378, HERO_Z - 0.068], to: [-1.46, 0.378, HERO_Z - 0.068], r: 0.013 },
      { from: [-1.46, 0.378, HERO_Z - 0.068], to: [-1.46, 0.378, HERO_Z - 0.024], r: 0.012 },
    ],
    tone: "graphite",
    finish: "brushed",
  });
  keyWippenGroup.add(actionRail);

  // Crimson Let-Off Regulating Button positioned directly ABOVE & kissing the rising jack toe at x = -1.46!
  const letoffScrew = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.096, 8),
    brassMat,
  );
  letoffScrew.position.set(-1.46, 0.330, HERO_Z - 0.024);
  keyWippenGroup.add(letoffScrew);
  const letoffButton = new THREE.Mesh(
    new THREE.CylinderGeometry(0.020, 0.020, 0.022, 12),
    crimsonFeltMat,
  );
  letoffButton.position.set(-1.46, 0.282, HERO_Z - 0.024);
  letoffButton.castShadow = true;
  keyWippenGroup.add(letoffButton);

  // Articulating Wippen Beam + Solid Jack Pivot Clevis + L-Shaped Escapement Jack
  const wippenPivot = new THREE.Group();
  wippenPivot.position.set(-1.78, 0.205, HERO_Z);
  const wippenBeam = boxPlate({
    w: 0.34,
    h: 0.034,
    d: 0.048,
    tone: "clayLight",
    finish: "woodGrain",
    tintHex: 0xe6cfa4,
  });
  wippenBeam.position.set(0.17, 0, 0);
  wippenPivot.add(wippenBeam);

  // Jack pivot sits slightly rightward of knuckle (x_local = 0.236 vs knuckle 0.210) so at 0..82%
  // the tilted tender sits squarely under the knuckle, and on escape (-32 deg) it swings cleanly RIGHTWARD
  // completely past the right edge of the knuckle (ZERO impaling at strike OR rebound)!
  const jackClevis = boxPlate({
    w: 0.034,
    h: 0.024,
    d: 0.034,
    tone: "clayMid",
    finish: "woodGrain",
    tintHex: 0xd9b37c,
  });
  jackClevis.position.set(0.236, 0.018, -0.006);
  wippenPivot.add(jackClevis);
  const jackPin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.046, 10),
    brassMat,
  );
  jackPin.rotation.x = Math.PI / 2;
  jackPin.position.set(0.236, 0.020, -0.006);
  wippenPivot.add(jackPin);

  const jackPivot = new THREE.Group();
  jackPivot.position.set(0.236, 0.020, -0.006);
  // Crisp upright L-shaped jack blade clearly reaching up to the leather knuckle underside!
  const jackTender = boxPlate({
    w: 0.020,
    h: 0.060,
    d: 0.022,
    tone: "clayMid",
    finish: "woodGrain",
    tintHex: 0xd9b37c,
  });
  jackTender.position.set(0, 0.030, 0);
  jackPivot.add(jackTender);
  // Horizontal jack toe extends solidly right underneath & engaging the crimson let-off button!
  const jackToe = boxPlate({
    w: 0.142,
    h: 0.018,
    d: 0.036,
    tone: "clayMid",
    finish: "woodGrain",
    tintHex: 0xd9b37c,
  });
  jackToe.position.set(0.068, 0.008, -0.012);
  jackPivot.add(jackToe);
  wippenPivot.add(jackPivot);

  keyWippenGroup.add(wippenPivot);

  stage.registerPart("key_wippen", keyWippenGroup, {
    anchor: [-1.58, 0.22, HERO_Z + 0.05],
    accent: "cobalt",
  });

  /* ------------------------------------------------------------------------ */
  /*  6b. repetition_lever — Érard Spring-Loaded Lever Seated on Wippen!      */
  /* ------------------------------------------------------------------------ */
  const repetitionGroup = new THREE.Group();
  repetitionGroup.name = "repetition_lever";
  const repMount = new THREE.Group();
  repMount.position.set(-1.78, 0.205, HERO_Z);
  repetitionGroup.add(repMount);

  // Seated squarely ON TOP OF wippenBeam (z_local = +0.014 inside +/-0.024 beam width, bottom y = +0.012 embedded in +0.017 top!)
  const repPost = boxPlate({
    w: 0.024,
    h: 0.044,
    d: 0.018,
    tone: "clayLight",
    finish: "woodGrain",
    tintHex: 0xe6cfa4,
  });
  repPost.position.set(0.105, 0.034, 0.014);
  repMount.add(repPost);

  const repPin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0055, 0.0055, 0.026, 10),
    brassMat,
  );
  repPin.rotation.x = Math.PI / 2;
  repPin.position.set(0.105, 0.052, 0.014);
  repMount.add(repPin);

  const springSeat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.015, 0.010, 12),
    brassMat,
  );
  springSeat.position.set(0.160, 0.020, 0.014);
  repMount.add(springSeat);

  const repSpring = spring({
    r: 0.011,
    length: 0.034,
    turns: 5,
    wireR: 0.0030,
    axis: "y",
    tone: "clayMid",
  });
  repSpring.position.set(0.160, 0.039, 0.014);
  repSpring.traverse((c) => {
    if (c instanceof THREE.Mesh) c.material = brassMat;
  });
  repMount.add(repSpring);

  // Compact Érard balancier arm cradling the knuckle underside while keeping the upright jack blade 100% visible!
  const repLeverPivot = new THREE.Group();
  repLeverPivot.position.set(0.105, 0.052, 0.014);
  const repArm = boxPlate({
    w: 0.165,
    h: 0.014,
    d: 0.016,
    tone: "clayLight",
    finish: "woodGrain",
    tintHex: 0xebd4a6,
  });
  repArm.position.set(0.040, 0.006, 0);
  repLeverPivot.add(repArm);
  repMount.add(repLeverPivot);

  stage.registerPart("repetition_lever", repetitionGroup, {
    anchor: [-1.58, 0.28, HERO_Z + 0.05],
    accent: "teal",
  });

  /* ------------------------------------------------------------------------ */
  /*  6c. hammer_assembly — Precision Tip Clearance + Solid Knuckle Saddle    */
  /* ------------------------------------------------------------------------ */
  const hammerGroup = new THREE.Group();
  hammerGroup.name = "hammer_assembly";

  const hammerPivot = new THREE.Group();
  hammerPivot.position.set(-1.78, 0.340, HERO_Z);

  // Solid mahogany knuckle saddle + buckskin roller bonded directly into underside of hammer shank!
  const knuckleSaddle = new THREE.Mesh(
    new THREE.BoxGeometry(0.030, 0.018, 0.030),
    mahoganyMat,
  );
  knuckleSaddle.position.set(0.210, -0.010, 0);
  hammerPivot.add(knuckleSaddle);

  const knuckle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 0.042, 14),
    leatherMat,
  );
  knuckle.rotation.x = Math.PI / 2;
  knuckle.position.set(0.210, -0.019, 0);
  knuckle.castShadow = true;
  hammerPivot.add(knuckle);

  // Tapered maple hammer shank (length 0.42)
  const shank = strut({
    from: [0, 0, 0],
    to: [0.42, 0, 0],
    r: 0.013,
    tone: "clayLight",
    finish: "woodGrain",
  });
  shank.material = mapleWoodMat;
  hammerPivot.add(shank);

  // Sculpted teardrop Merino wool felt hammer head (top at y_local = +0.092 -> kisses y=0.485 at strike!)
  const hammerHeadGroup = new THREE.Group();
  hammerHeadGroup.position.set(0.42, 0, 0);

  const feltShape = new THREE.Shape();
  feltShape.moveTo(-0.042, -0.018);
  feltShape.quadraticCurveTo(-0.056, 0.030, -0.016, 0.076);
  feltShape.quadraticCurveTo(0.0, 0.092, 0.016, 0.076);
  feltShape.quadraticCurveTo(0.056, 0.030, 0.042, -0.018);
  feltShape.closePath();

  const feltGeo = new THREE.ExtrudeGeometry(feltShape, {
    depth: 0.058,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  feltGeo.translate(0, 0, -0.029);
  const feltMesh = new THREE.Mesh(feltGeo, woolFeltMat);
  feltMesh.castShadow = true;
  feltMesh.receiveShadow = true;
  addArchitecturalEdges(feltMesh, 30, { opacity: 0.16 });
  hammerHeadGroup.add(feltMesh);

  // Mahogany hardwood under-molding + protruding rear catch tail (engages backcheck on rebound!)
  const coreMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.042, 0.056, 0.060),
    mahoganyMat,
  );
  coreMesh.position.set(0, 0.006, 0);
  coreMesh.castShadow = true;
  hammerHeadGroup.add(coreMesh);

  const catchTail = new THREE.Mesh(
    new THREE.BoxGeometry(0.052, 0.020, 0.042),
    mahoganyMat,
  );
  catchTail.position.set(0.042, -0.024, 0);
  catchTail.rotation.z = -0.32;
  catchTail.castShadow = true;
  hammerHeadGroup.add(catchTail);

  hammerPivot.add(hammerHeadGroup);
  hammerGroup.add(hammerPivot);

  // Neighboring background hammer bank aligned cleanly along hammer-strike line (below strings!)
  const hammerBank = finArray({
    count: 14,
    spacing: 0.11,
    w: 0.078,
    h: 0.082,
    d: 0.040,
    axis: "z",
    tone: "clayLight",
    finish: "felt",
  });
  hammerBank.position.set(-1.36, 0.36, -0.10);
  hammerGroup.add(hammerBank);

  stage.registerPart("hammer_assembly", hammerGroup, {
    anchor: [-1.36, 0.45, HERO_Z + 0.05],
    accent: "orange",
  });

  /* ------------------------------------------------------------------------ */
  /*  6d. damper_assembly — Two-Tier Dampers Clearing Elevated Bass Strings!  */
  /* ------------------------------------------------------------------------ */
  const damperGroup = new THREE.Group();
  damperGroup.name = "damper_assembly";

  // Hero A4 crimson felt damper resting squarely ON TOP of the y = 0.485 A4 trichord
  const heroDamperPivot = new THREE.Group();
  heroDamperPivot.position.set(-1.14, TREBLE_Y + 0.024, HERO_Z);
  const damperWood = makeEbonyBox(0.14, 0.032, 0.056);
  damperWood.position.set(0, 0.024, 0);
  heroDamperPivot.add(damperWood);
  const damperFelt = new THREE.Mesh(
    new THREE.BoxGeometry(0.135, 0.028, 0.052),
    crimsonFeltMat,
  );
  damperFelt.position.set(0, -0.002, 0);
  damperFelt.castShadow = true;
  heroDamperPivot.add(damperFelt);
  const damperWire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.29, 8),
    brassMat,
  );
  damperWire.position.set(0, -0.145, 0);
  heroDamperPivot.add(damperWire);
  const damperUnderlever = boxPlate({
    w: 0.14,
    h: 0.020,
    d: 0.034,
    tone: "clayLight",
    finish: "woodGrain",
    tintHex: 0xe6cfa4,
  });
  damperUnderlever.position.set(-0.04, -0.29, 0);
  heroDamperPivot.add(damperUnderlever);
  damperGroup.add(heroDamperPivot);

  // Two-tier damper bank: treble/tenor dampers rest on y = 0.485; bass dampers sit ABOVE y = 0.545!
  const damperBankGroup = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const z = 0.72 - i * 0.115;
    const x = -1.12 + i * 0.012;
    const isBass = z < -0.50;
    const baseStringY = isBass ? BASS_Y : TREBLE_Y;
    const dFelt = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.026, 0.048),
      crimsonFeltMat,
    );
    dFelt.position.set(x, baseStringY + 0.020, z);
    damperBankGroup.add(dFelt);
    const dHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.125, 0.034, 0.052),
      ebonyLacquerMat,
    );
    dHead.position.set(x, baseStringY + 0.048, z);
    dHead.castShadow = true;
    damperBankGroup.add(dHead);
  }
  damperGroup.add(damperBankGroup);

  stage.registerPart("damper_assembly", damperGroup, {
    anchor: [-1.10, 0.58, 0.38],
    accent: "ember",
  });

  /* ------------------------------------------------------------------------ */
  /*  Live Physics-Driven Animation Loop                                      */
  /* ------------------------------------------------------------------------ */
  let smoothKeyFrac = 0.86;
  let smoothHammerH = 42;
  let smoothJackEsc = 18;
  let smoothDamper = 0.8;
  let smoothPedal = 0;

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
      const k = 1 - Math.exp(-safeDt * 12);

      const targetKey = (sim.keyTravelPct ?? 86) / 100;
      const targetHammer = sim.hammerHeightMm ?? 42;
      const targetJack = sim.jackEscapeDeg ?? 0;
      const targetDamper = sim.damperLiftFrac ?? 0;
      const targetPedal = (sim.sustainPedal ?? 0) / 100;

      smoothKeyFrac += (targetKey - smoothKeyFrac) * k;
      smoothHammerH += (targetHammer - smoothHammerH) * k;
      smoothJackEsc += (targetJack - smoothJackEsc) * k;
      smoothDamper += (targetDamper - smoothDamper) * k;
      smoothPedal += (targetPedal - smoothPedal) * k;

      heroKeyPivot.rotation.z = smoothKeyFrac * 0.115;
      const wippenRot = smoothKeyFrac * 0.220;
      wippenPivot.rotation.z = wippenRot;
      repMount.rotation.z = wippenRot;

      // Jack swings cleanly clockwise rightward (-34 deg) clear past the right edge of the knuckle!
      jackPivot.rotation.z = -(smoothJackEsc * 1.28 * Math.PI) / 180;

      const hasRep = sim.hasRepetitionLever !== false;
      repMount.visible = hasRep;
      if (hasRep) {
        repLeverPivot.rotation.z = (sim.repetitionLeverLiftFrac ?? 0.5) * 0.08;
      }

      // Precision kinematics: hFrac=0 -> -0.155 rad (rest), hFrac=0.972 (83% let-off) -> tip y=0.472 (< 0.478 string underside!),
      // hFrac=1.0 (85% strike) -> tip y=0.475 kissing string underside with ZERO penetration!
      const hFrac = Math.max(0, Math.min(1, smoothHammerH / 47.0));
      hammerPivot.rotation.z = -0.155 + hFrac * 0.258;

      heroDamperPivot.position.y = TREBLE_Y + 0.024 + smoothDamper * 0.105;
      damperBankGroup.position.y = smoothPedal * 0.095;
      if (sustainPedalPivot) {
        sustainPedalPivot.rotation.z = smoothPedal * 0.24;
      }

      const vib = sim.stringVibration ?? 0;
      stringsHandle.update(safeDt, {
        activeIndices: heroA4Indices,
        amplitude: vib * 0.042,
        freqHz: sim.fundamentalHz ?? 440,
      });

      const waveVisibility = smoothPedal >= 0.18 ? Math.min(1.0, vib * smoothPedal * 1.4) : 0.0;
      acousticWave.group.visible = waveVisibility > 0.02;
      acousticWave.update(safeDt, {
        speedScale: 0.65 + vib * 0.9,
        opacityScale: waveVisibility,
      });

      stage.render(safeDt);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
