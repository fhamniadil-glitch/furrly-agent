import * as THREE from "three";
import {
  ACCENT_TOKENS,
  addArchitecturalEdges,
  airVolume,
  baseMount,
  bladeRing,
  boxPlate,
  combustorRing,
  createClayMaterial,
  createStudioStage,
  cutawayCylinder,
  flowRibbon,
  jetPlume,
  pipe,
  shaft,
} from "../../src/studio/engine-a.ts";

/**
 * Authentic SpaceX Raptor 2 / Raptor Vacuum (RVac) Architectural CAD Cutaway
 * Built on Engine A (Three.js Orthographic Matte-Clay + EdgesGeometry CAD Kit).
 *
 * Verified Real-World Raptor Architecture (oriented horizontally along +X for 16:9 framing):
 *   - Compact top gimbal bearing knuckle + twin diagonal TVC actuators bracing the main chamber.
 *   - COAXIAL ON-AXIS LOX Powerhead: central LOX inlet -> LOX turbopump -> O2-rich preburner
 *     -> drive turbine -> straight inline into the Main Injector Dome.
 *   - SIDE-MOUNTED CH4 Powerhead (tucked tightly alongside at y = -1.16): CH4 turbopump ->
 *     regen cooling downcomer to aft bell -> upstream nozzle/chamber cooling channels ->
 *     Fuel-rich preburner -> drive turbine -> curving fuel-rich hot-gas transfer duct into
 *     the side of the Main Injector Manifold.
 *   - Visible LOX & CH4 cross-bleed lines feeding each preburner its minor reactant stream.
 *   - Seamless 34:1 Sea-Level regenerative bell + flush-extending 90:1 Vacuum (RVac) bell skirt.
 */

const OPEN = 148;

function makeFlangeRing(x, rInner, rOuter, length, tone = "graphite", openDeg = OPEN) {
  return cutawayCylinder({
    x0: x - length * 0.5,
    length,
    rOuter,
    rInner,
    openDeg,
    tone,
    roughness: 0.48,
    metalness: 0.28,
    segments: 72,
    edgeThresholdDeg: 26,
  });
}

function makeInjectorPlate(x, rPlate) {
  const group = new THREE.Group();
  group.name = "coaxial_injector_plate";

  group.add(
    cutawayCylinder({
      x0: x - 0.06,
      length: 0.12,
      rOuter: rPlate,
      rInner: 0.08,
      openDeg: OPEN,
      tone: "clayDark",
      roughness: 0.52,
      metalness: 0.26,
      segments: 64,
      edgeThresholdDeg: 24,
    }),
  );

  // Two concentric rings of coaxial gas-on-gas swirl injector elements
  const elemGeo = new THREE.CylinderGeometry(0.028, 0.036, 0.14, 12);
  elemGeo.rotateZ(Math.PI / 2);
  const elemMat = createClayMaterial("graphite", { roughness: 0.42, metalness: 0.34 });

  const rings = [
    { r: 0.28, count: 8 },
    { r: 0.52, count: 14 },
  ];
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const deg = (i / ring.count) * 360;
      if (deg > 20 && deg < 110) continue;
      const rad = (deg * Math.PI) / 180;
      const elem = new THREE.Mesh(elemGeo, elemMat);
      elem.position.set(x + 0.06, Math.sin(rad) * ring.r, Math.cos(rad) * ring.r);
      elem.castShadow = true;
      elem.receiveShadow = true;
      addArchitecturalEdges(elem, 24);
      group.add(elem);
    }
  }
  return group;
}

function makeBellCoolingRibs(x0, x1, r0, r1, count = 11, tone = "clayMid") {
  const group = new THREE.Group();
  group.name = "bell_cooling_ribs";
  const mat = createClayMaterial(tone, { roughness: 0.58, metalness: 0.2 });

  for (let i = 0; i < count; i++) {
    const frac = i / Math.max(1, count - 1);
    const deg = 135 + frac * 198;
    const rad = (deg * Math.PI) / 180;
    const pts = [
      [x0, Math.sin(rad) * (r0 + 0.018), Math.cos(rad) * (r0 + 0.018)],
      [
        (x0 + x1) * 0.5,
        Math.sin(rad) * ((r0 + r1) * 0.515 + 0.018),
        Math.cos(rad) * ((r0 + r1) * 0.515 + 0.018),
      ],
      [x1, Math.sin(rad) * (r1 + 0.018), Math.cos(rad) * (r1 + 0.018)],
    ];
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const geo = new THREE.TubeGeometry(curve, 16, 0.016, 6, false);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function buildRegenCurves() {
  // 5 sculpted 3D cooling channels streaming cryogenic methane UPSTREAM
  // from aft bell manifold (x=2.30) -> over scorching throat (x=0.66) -> chamber -> side CH4 preburner
  const angles = [14, -24, -64, -108, 148];
  return angles.map((deg) => {
    const a = (deg * Math.PI) / 180;
    const s = Math.sin(a);
    const c = Math.cos(a);
    return [
      [2.3, s * 1.15, c * 1.15],
      [1.58, s * 0.9, c * 0.9],
      [1.0, s * 0.64, c * 0.64],
      [0.64, s * 0.49, c * 0.49],
      [0.08, s * 0.86, c * 0.86],
      [-0.52, s * 0.88, c * 0.88],
      [-1.06, Math.min(-0.46, s * 0.82 - 0.25), c * 0.42],
      [-1.56, -1.16, c * 0.2],
    ];
  });
}

function buildPropellantCurves() {
  // Coaxial inline O2-rich hot gas stream (straight down engine centerline into main injector!)
  // Side-mounted CH4-rich hot gas stream (side preburner -> curving hot-gas transfer duct -> main injector!)
  return {
    loxCurves: [
      [
        [-3.18, 0.06, 0.1],
        [-2.52, 0.14, 0.14],
        [-1.82, 0.18, 0.16],
        [-1.32, 0.2, 0.14],
        [-0.86, 0.28, 0.14],
        [-0.44, 0.24, 0.12],
      ],
      [
        [-3.18, -0.06, -0.08],
        [-2.52, -0.14, -0.1],
        [-1.82, -0.16, -0.08],
        [-1.32, -0.16, -0.06],
        [-0.86, -0.18, -0.04],
        [-0.44, -0.12, -0.02],
      ],
    ],
    ch4Curves: [
      [
        [-3.12, -1.24, -0.12],
        [-2.38, -1.16, 0.1],
        [-1.64, -1.14, 0.14],
        [-1.08, -1.14, 0.1],
        [-0.84, -0.74, 0.12],
        [-0.64, -0.44, 0.14],
        [-0.24, -0.26, 0.1],
      ],
      [
        [-3.12, -1.22, -0.2],
        [-2.32, -1.06, -0.08],
        [-1.58, -1.06, -0.06],
        [-1.04, -1.08, -0.06],
        [-0.86, -0.68, -0.06],
        [-0.62, -0.34, -0.04],
        [-0.22, -0.18, -0.02],
      ],
    ],
  };
}

const CAMERA_PRESETS = {
  hero: { position: [-3.2, 3.1, 12.0], target: [0.42, -0.34, 0], zoom: 0.96 },
  powerheads: { position: [-4.1, 2.25, 10.2], target: [-1.52, -0.52, 0], zoom: 1.24 },
  regen_side: { position: [0.15, 1.95, 11.4], target: [0.35, -0.34, 0], zoom: 1.12 },
  core_macro: { position: [-1.4, 2.45, 9.0], target: [-0.2, -0.24, 0], zoom: 1.46 },
  throat_bell: { position: [2.2, 2.75, 10.4], target: [1.22, -0.26, 0], zoom: 1.18 },
  plume_view: { position: [4.8, 2.35, 11.4], target: [2.38, -0.28, 0], zoom: 1.02 },
  compare: { position: [-3.0, 2.95, 12.6], target: [0.68, -0.36, 0], zoom: 0.88 },
};

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme === "dark" ? "dark" : "light",
    frustumSize: 6.8,
    cameraPresets: CAMERA_PRESETS,
    initialCamera: "hero",
    pixelRatioCap: 2,
  });

  // Ground studio contact shadow
  stage.root.add(baseMount({ y: -2.26, radius: 4.8 }));

  // 1. COMPACT TOP GIMBAL BEARING & TWIN DIAGONAL TVC ACTUATORS (authentic Raptor mount)
  const gimbalPart = new THREE.Group();
  gimbalPart.name = "part_gimbal_mount";

  // Compact machined gimbal yoke collar at top (-X) of the coaxial LOX inlet
  gimbalPart.add(
    cutawayCylinder({
      x0: -3.44,
      length: 0.24,
      rOuter: 0.56,
      rInner: 0.24,
      openDeg: 118,
      tone: "clayMid",
      roughness: 0.62,
      metalness: 0.18,
      segments: 64,
      edgeThresholdDeg: 26,
    }),
  );
  // Spherical gimbal pivot knuckle housing
  const knuckleGeo = new THREE.SphereGeometry(0.32, 32, 20);
  const knuckleMat = createClayMaterial("graphite", { roughness: 0.44, metalness: 0.34 });
  const knuckle = new THREE.Mesh(knuckleGeo, knuckleMat);
  knuckle.position.set(-3.16, 0, 0);
  knuckle.castShadow = true;
  knuckle.receiveShadow = true;
  addArchitecturalEdges(knuckle, 26);
  gimbalPart.add(knuckle);

  // Twin diagonal TVC hydraulic actuator struts bracing gimbal yoke to upper chamber collar
  gimbalPart.add(
    pipe({
      points: [
        [-3.26, 0.42, -0.28],
        [-1.92, 0.72, -0.38],
        [-0.58, 0.84, -0.28],
      ],
      r: 0.062,
      tone: "graphite",
      flanges: true,
    }),
  );
  gimbalPart.add(
    pipe({
      points: [
        [-3.26, -0.18, -0.44],
        [-1.94, 0.06, -0.62],
        [-0.58, 0.22, -0.78],
      ],
      r: 0.062,
      tone: "graphite",
      flanges: true,
    }),
  );

  stage.registerPart("gimbal_mount", gimbalPart, {
    anchor: [-3.22, 0.52, 0.18],
    accent: "orange",
  });

  // 2. COAXIAL ON-AXIS LOX TURBOPUMP & OXYGEN-RICH PREBURNER (dead-center on y = 0!)
  const loxPart = new THREE.Group();
  loxPart.name = "part_lox_turbopump";

  // Central cryogenic LOX downcomer inlet collar entering from gimbal knuckle
  loxPart.add(
    cutawayCylinder({
      x0: -3.02,
      length: 0.34,
      rOuter: 0.34,
      rInner: 0.24,
      openDeg: OPEN,
      tone: "clayMid",
      roughness: 0.6,
      metalness: 0.18,
      segments: 60,
      edgeThresholdDeg: 26,
    }),
  );
  // LOX centrifugal pump volute casing (coaxial)
  loxPart.add(
    cutawayCylinder({
      x0: -2.68,
      length: 0.54,
      rOuter: 0.52,
      rInner: 0.42,
      openDeg: OPEN,
      tone: "clayLight",
      roughness: 0.62,
      metalness: 0.14,
      segments: 72,
      edgeThresholdDeg: 26,
    }),
  );
  const loxImpeller = bladeRing({
    x: -2.42,
    rHub: 0.12,
    rTip: 0.39,
    blades: 16,
    chord: 0.17,
    thick: 0.024,
    twistDeg: 26,
    pitchDeg: 24,
    hubLength: 0.24,
    tone: "clayLight",
    hubTone: "graphite",
  });
  loxPart.add(loxImpeller);

  // Inter-stage purge seal separating cryogenic LOX from hot O2-rich preburner gas
  loxPart.add(
    cutawayCylinder({
      x0: -2.14,
      length: 0.22,
      rOuter: 0.36,
      rInner: 0.24,
      openDeg: OPEN,
      tone: "graphite",
      roughness: 0.46,
      metalness: 0.32,
      segments: 60,
      edgeThresholdDeg: 26,
    }),
  );
  // Coaxial Oxygen-Rich Preburner casing
  loxPart.add(
    cutawayCylinder({
      x0: -1.92,
      length: 0.66,
      rOuter: 0.5,
      rInner: 0.4,
      openDeg: OPEN,
      tone: "clayDark",
      roughness: 0.56,
      metalness: 0.22,
      segments: 72,
      edgeThresholdDeg: 26,
    }),
  );
  const loxPreburner = combustorRing({
    x: -1.64,
    rInner: 0.14,
    rOuter: 0.38,
    length: 0.44,
    cans: 8,
    tone: "clayDark",
    openDeg: OPEN,
  });
  loxPart.add(loxPreburner);

  // Coaxial O2-rich drive turbine
  const loxTurbine = bladeRing({
    x: -1.3,
    rHub: 0.12,
    rTip: 0.38,
    blades: 20,
    chord: 0.14,
    thick: 0.022,
    twistDeg: -22,
    pitchDeg: -26,
    hubLength: 0.2,
    tone: "clayMid",
    hubTone: "graphite",
  });
  loxPart.add(loxTurbine);

  // Coaxial high-speed LOX turboshaft
  const loxShaft = shaft({
    x0: -2.58,
    length: 1.44,
    r: 0.082,
    collars: 3,
    tone: "graphite",
  });
  loxPart.add(loxShaft);

  // Inline O2-rich hot-gas collector collar joining directly into the Main Injector Dome
  loxPart.add(
    cutawayCylinder({
      x0: -1.26,
      length: 0.22,
      rOuter: 0.52,
      rInner: 0.4,
      rOuterEnd: 0.68,
      rInnerEnd: 0.54,
      openDeg: OPEN,
      tone: "clayMid",
      roughness: 0.58,
      metalness: 0.2,
      segments: 72,
      edgeThresholdDeg: 26,
    }),
  );
  loxPart.add(makeFlangeRing(-1.24, 0.4, 0.58, 0.09, "graphite", OPEN));

  stage.registerPart("lox_turbopump", loxPart, {
    anchor: [-1.86, 0.56, 0.26],
    accent: "cobalt",
  });

  // 3. SIDE-MOUNTED CH4 TURBOPUMP & FUEL-RICH PREBURNER (authentic off-axis side pod at y = -1.16!)
  const ch4Part = new THREE.Group();
  ch4Part.name = "part_ch4_turbopump";
  const ch4Y = -1.16;

  const ch4Unit = new THREE.Group();
  ch4Unit.position.set(0, ch4Y, 0);
  ch4Part.add(ch4Unit);

  // Cryogenic liquid CH4 feed pipe from vehicle tank
  ch4Part.add(
    pipe({
      points: [
        [-3.22, -1.24, -0.18],
        [-2.86, -1.22, -0.1],
        [-2.58, ch4Y, -0.02],
        [-2.42, ch4Y, 0],
      ],
      r: 0.1,
      tone: "clayMid",
      flanges: true,
    }),
  );

  // Side-mounted CH4 centrifugal pump volute
  ch4Unit.add(
    cutawayCylinder({
      x0: -2.46,
      length: 0.52,
      rOuter: 0.43,
      rInner: 0.34,
      openDeg: OPEN,
      tone: "clayLight",
      roughness: 0.62,
      metalness: 0.14,
      segments: 64,
      edgeThresholdDeg: 26,
    }),
  );
  const ch4Impeller = bladeRing({
    x: -2.2,
    rHub: 0.11,
    rTip: 0.32,
    blades: 14,
    chord: 0.15,
    thick: 0.022,
    twistDeg: -26,
    pitchDeg: -24,
    hubLength: 0.22,
    tone: "clayLight",
    hubTone: "graphite",
  });
  ch4Unit.add(ch4Impeller);

  // Inter-stage seal
  ch4Unit.add(
    cutawayCylinder({
      x0: -1.94,
      length: 0.2,
      rOuter: 0.31,
      rInner: 0.22,
      openDeg: OPEN,
      tone: "graphite",
      roughness: 0.48,
      metalness: 0.3,
      segments: 56,
      edgeThresholdDeg: 26,
    }),
  );
  // Side-mounted Fuel-Rich Preburner
  ch4Unit.add(
    cutawayCylinder({
      x0: -1.74,
      length: 0.6,
      rOuter: 0.42,
      rInner: 0.33,
      openDeg: OPEN,
      tone: "clayDark",
      roughness: 0.58,
      metalness: 0.22,
      segments: 64,
      edgeThresholdDeg: 26,
    }),
  );
  const ch4Preburner = combustorRing({
    x: -1.5,
    rInner: 0.12,
    rOuter: 0.31,
    length: 0.4,
    cans: 6,
    tone: "clayDark",
    openDeg: OPEN,
  });
  ch4Unit.add(ch4Preburner);

  // CH4-rich drive turbine
  const ch4Turbine = bladeRing({
    x: -1.18,
    rHub: 0.11,
    rTip: 0.31,
    blades: 18,
    chord: 0.13,
    thick: 0.02,
    twistDeg: 22,
    pitchDeg: 26,
    hubLength: 0.18,
    tone: "clayMid",
    hubTone: "graphite",
  });
  ch4Unit.add(ch4Turbine);

  // Coaxial CH4 turboshaft
  const ch4Shaft = shaft({
    x0: -2.34,
    length: 1.32,
    r: 0.07,
    collars: 3,
    tone: "graphite",
  });
  ch4Unit.add(ch4Shaft);
  ch4Unit.add(makeFlangeRing(-1.08, 0.14, 0.38, 0.14, "clayMid", OPEN));

  // Iconic curving Fuel-Rich Hot-Gas Transfer Duct into side of Main Injector Dome
  ch4Part.add(
    pipe({
      points: [
        [-1.06, ch4Y, 0],
        [-0.86, ch4Y * 0.9, 0],
        [-0.82, -0.78, 0],
        [-0.82, -0.56, 0],
      ],
      r: 0.155,
      tone: "clayMid",
      flanges: true,
    }),
  );

  // Authentic FFSC Cross-Bleed Pipes:
  // (a) Small LOX bleed tapped from coaxial LOX pump -> lower Fuel-Rich Preburner
  ch4Part.add(
    pipe({
      points: [
        [-2.38, -0.44, -0.18],
        [-2.06, -0.66, -0.22],
        [-1.66, -0.82, -0.14],
      ],
      r: 0.044,
      tone: "clayLight",
      flanges: true,
    }),
  );
  // (b) Small warmed CH4 bleed tapped from regen return -> upper coaxial O2-Rich Preburner
  ch4Part.add(
    pipe({
      points: [
        [-1.56, -0.82, 0.16],
        [-1.66, -0.62, 0.2],
        [-1.78, -0.44, 0.16],
      ],
      r: 0.044,
      tone: "clayLight",
      flanges: true,
    }),
  );

  // Tight structural saddle webs bolting side-mounted CH4 powerhead to coaxial LOX powerhead
  const webA = boxPlate({ w: 0.16, h: 0.42, d: 0.14, tone: "clayDark", roughness: 0.62 });
  webA.position.set(-2.22, -0.64, -0.12);
  ch4Part.add(webA);

  const webB = boxPlate({ w: 0.16, h: 0.42, d: 0.14, tone: "clayDark", roughness: 0.62 });
  webB.position.set(-1.46, -0.64, -0.12);
  ch4Part.add(webB);

  stage.registerPart("ch4_turbopump", ch4Part, {
    anchor: [-1.32, -1.26, 0.34],
    accent: "teal",
  });

  // 4. MAIN INJECTOR DOME & COAXIAL GAS-ON-GAS SWIRL FACEPLATE
  const injectorPart = new THREE.Group();
  injectorPart.name = "part_main_injector";

  injectorPart.add(
    cutawayCylinder({
      x0: -1.06,
      length: 0.52,
      rOuter: 0.68,
      rInner: 0.54,
      rOuterEnd: 0.88,
      rInnerEnd: 0.7,
      openDeg: OPEN,
      tone: "clayMid",
      roughness: 0.6,
      metalness: 0.18,
      segments: 84,
      edgeThresholdDeg: 26,
    }),
  );
  injectorPart.add(makeFlangeRing(-0.54, 0.7, 0.96, 0.12, "graphite", OPEN));
  injectorPart.add(makeInjectorPlate(-0.58, 0.69));

  stage.registerPart("main_injector", injectorPart, {
    anchor: [-0.6, 0.56, 0.34],
    accent: "gold",
  });

  // 5. 300-BAR MAIN COMBUSTION CHAMBER & CONVERGING SONIC THROAT
  const chamberPart = new THREE.Group();
  chamberPart.name = "part_combustion_chamber";

  chamberPart.add(
    cutawayCylinder({
      x0: -0.54,
      length: 0.66,
      rOuter: 0.86,
      rInner: 0.7,
      openDeg: OPEN,
      tone: "clayDark",
      roughness: 0.56,
      metalness: 0.22,
      segments: 84,
      edgeThresholdDeg: 26,
    }),
  );
  chamberPart.add(makeFlangeRing(-0.3, 0.85, 0.93, 0.08, "graphite", OPEN));
  chamberPart.add(makeFlangeRing(-0.02, 0.85, 0.93, 0.08, "graphite", OPEN));

  chamberPart.add(
    cutawayCylinder({
      x0: 0.12,
      length: 0.54,
      rOuter: 0.86,
      rInner: 0.7,
      rOuterEnd: 0.5,
      rInnerEnd: 0.36,
      openDeg: OPEN,
      tone: "clayDark",
      roughness: 0.54,
      metalness: 0.24,
      segments: 84,
      edgeThresholdDeg: 26,
    }),
  );
  chamberPart.add(makeFlangeRing(0.66, 0.36, 0.55, 0.12, "graphite", OPEN));

  const mainCombustor = combustorRing({
    x: -0.14,
    rInner: 0.16,
    rOuter: 0.65,
    length: 0.74,
    cans: 10,
    tone: "clayDark",
    openDeg: OPEN,
  });
  const mainFlames = mainCombustor.userData.flameMeshes || [];
  chamberPart.add(mainCombustor);

  stage.registerPart("combustion_chamber", chamberPart, {
    anchor: [0.16, 0.84, 0.36],
    accent: "ember",
  });

  // 6. REGENERATIVELY COOLED DE LAVAL BELL (34:1 SL -> 90:1 RAPTOR VACUUM)
  const bellPart = new THREE.Group();
  bellPart.name = "part_bell_nozzle";

  bellPart.add(
    cutawayCylinder({
      x0: 0.66,
      length: 0.92,
      rOuter: 0.5,
      rInner: 0.36,
      rOuterEnd: 0.92,
      rInnerEnd: 0.8,
      openDeg: OPEN,
      tone: "clayLight",
      roughness: 0.64,
      metalness: 0.12,
      segments: 88,
      edgeThresholdDeg: 26,
    }),
  );
  bellPart.add(
    cutawayCylinder({
      x0: 1.58,
      length: 0.76,
      rOuter: 0.92,
      rInner: 0.8,
      rOuterEnd: 1.18,
      rInnerEnd: 1.07,
      openDeg: OPEN,
      tone: "clayLight",
      roughness: 0.66,
      metalness: 0.1,
      segments: 88,
      edgeThresholdDeg: 26,
    }),
  );
  bellPart.add(makeFlangeRing(1.18, 0.72, 0.82, 0.08, "clayMid", OPEN));
  bellPart.add(makeFlangeRing(1.6, 0.82, 0.97, 0.09, "clayMid", OPEN));
  bellPart.add(makeFlangeRing(2.34, 1.07, 1.25, 0.11, "graphite", OPEN));
  bellPart.add(makeBellCoolingRibs(0.7, 2.32, 0.5, 1.18, 11, "clayMid"));

  // Flush-bolted Raptor Vacuum (RVac) regenerative bell extension (scales purely axially from x = 2.34!)
  const vacSkirtAnchor = new THREE.Group();
  vacSkirtAnchor.name = "vac_skirt_anchor";
  vacSkirtAnchor.position.set(2.34, 0, 0);
  bellPart.add(vacSkirtAnchor);

  vacSkirtAnchor.add(
    cutawayCylinder({
      x0: 0,
      length: 0.72,
      rOuter: 1.18,
      rInner: 1.07,
      rOuterEnd: 1.4,
      rInnerEnd: 1.3,
      openDeg: OPEN,
      tone: "clayMid",
      roughness: 0.62,
      metalness: 0.16,
      segments: 88,
      edgeThresholdDeg: 26,
    }),
  );
  vacSkirtAnchor.add(
    cutawayCylinder({
      x0: 0.72,
      length: 0.68,
      rOuter: 1.4,
      rInner: 1.3,
      rOuterEnd: 1.56,
      rInnerEnd: 1.46,
      openDeg: OPEN,
      tone: "clayDark",
      roughness: 0.58,
      metalness: 0.2,
      segments: 88,
      edgeThresholdDeg: 26,
    }),
  );
  vacSkirtAnchor.add(makeFlangeRing(0.72, 1.3, 1.45, 0.08, "graphite", OPEN));
  vacSkirtAnchor.add(makeFlangeRing(1.38, 1.46, 1.62, 0.09, "graphite", OPEN));
  vacSkirtAnchor.add(makeBellCoolingRibs(0.04, 1.36, 1.18, 1.56, 12, "clayDark"));

  stage.registerPart("bell_nozzle", bellPart, {
    anchor: [1.92, 1.12, 0.42],
    accent: "orange",
  });

  // 7. REGENERATIVE METHANE COOLING JACKET & DOWNCOMER MANIFOLD
  const regenPart = new THREE.Group();
  regenPart.name = "part_regen_cooling";

  // High-pressure liquid CH4 downcomer from side CH4 pump to aft bell manifold
  regenPart.add(
    pipe({
      points: [
        [-2.04, -1.24, -0.34],
        [-1.28, -1.16, -0.38],
        [-0.2, -0.96, -0.32],
        [0.66, -0.78, -0.26],
        [1.56, -0.96, -0.22],
        [2.32, -1.18, -0.16],
      ],
      r: 0.062,
      tone: "clayLight",
      flanges: true,
    }),
  );

  const regenFlow = flowRibbon({
    curves: buildRegenCurves(),
    radius: 0.038,
    color: "cobalt",
    colorStops: {
      start: ACCENT_TOKENS.cobalt,
      mid: ACCENT_TOKENS.teal,
      end: ACCENT_TOKENS.gold,
      midAt: 0.48,
    },
    speed: 0.95,
    particleCount: 46,
    opacity: 0.9,
    swirlAmp: 0.014,
    swirlFreq: 2.2,
  });
  regenPart.add(regenFlow.group);

  stage.registerPart("regen_cooling", regenPart, {
    anchor: [1.14, -0.86, 0.36],
    accent: "cobalt",
  });

  // 8. FULL-FLOW PROPELLANT GAS STREAMS (Coaxial LOX -> O2-rich + Side CH4 -> Fuel-rich)
  const propellantPart = new THREE.Group();
  propellantPart.name = "part_propellant_flow";

  const { loxCurves, ch4Curves } = buildPropellantCurves();
  const loxFlow = flowRibbon({
    curves: loxCurves,
    radius: 0.052,
    color: "cobalt",
    colorStops: {
      start: ACCENT_TOKENS.cobalt,
      mid: ACCENT_TOKENS.gold,
      end: ACCENT_TOKENS.orange,
      midAt: 0.54,
    },
    speed: 1.05,
    particleCount: 28,
    opacity: 0.84,
    swirlAmp: 0.015,
    swirlFreq: 2.6,
  });
  const ch4Flow = flowRibbon({
    curves: ch4Curves,
    radius: 0.052,
    color: "teal",
    colorStops: {
      start: ACCENT_TOKENS.teal,
      mid: ACCENT_TOKENS.gold,
      end: ACCENT_TOKENS.orange,
      midAt: 0.56,
    },
    speed: 1.05,
    particleCount: 28,
    opacity: 0.84,
    swirlAmp: 0.015,
    swirlFreq: 2.6,
  });
  propellantPart.add(loxFlow.group);
  propellantPart.add(ch4Flow.group);

  stage.registerPart("propellant_flow", propellantPart, {
    anchor: [-0.95, -0.58, 0.25],
    accent: "gold",
  });

  // 9. SUPERSONIC MACH-DIAMOND EXHAUST PLUME + SEA-LEVEL ATMOSPHERIC SQUEEZE AIR
  const plumePart = new THREE.Group();
  plumePart.name = "part_exhaust_plume";

  const plumeMorph = new THREE.Group();
  plumeMorph.name = "plume_morph";
  plumeMorph.position.set(0.62, 0, 0);
  plumePart.add(plumeMorph);

  const mainJet = jetPlume({
    x0: 0,
    length: 4.35,
    rStart: 0.34,
    rEnd: 0.92,
    speed: 1.85,
    intensity: 1.12,
    opacity: 0.94,
    sparkCount: 54,
    machDiamonds: 5.5,
  });
  plumeMorph.add(mainJet.group);

  // Subtle ambient sea-level squeeze air right past the bell exit (vanishes cleanly in vacuum!)
  const ambientAir = airVolume({
    x0: 2.3,
    length: 2.4,
    rInner: 0.92,
    rOuter: 1.22,
    rInnerEnd: 0.74,
    rOuterEnd: 1.04,
    intakeFlare: 0.14,
    color: "cobalt",
    secondaryColor: 0x60a5fa,
    opacity: 0.16,
    speed: 0.64,
    puffCount: 52,
    swirl: 0.3,
  });
  plumePart.add(ambientAir.group);

  stage.registerPart("exhaust_plume", plumePart, {
    anchor: [3.48, 0.28, 0.26],
    accent: "ember",
  });

  // Live smooth morph state
  let curVacSkirtLen = 0.001;
  let curPlumeRad = 0.76;
  let curPlumeLen = 1.02;
  let elapsed = 0;

  return {
    engineKind: "A",
    getRegisteredIds() {
      return stage.getRegisteredIds();
    },
    getCameraPresets() {
      return stage.getCameraPresets();
    },
    setFocus(ids, accents) {
      stage.setFocus(ids ?? null, accents || undefined);
    },
    setReveal(ids) {
      stage.setReveal(ids ?? null);
    },
    setCamera(preset, zoom) {
      stage.goToCamera(preset || "hero", zoom);
    },
    resetCamera() {
      stage.resetCamera();
    },
    setTheme(theme) {
      stage.setTheme(theme === "dark" ? "dark" : "light");
    },
    resize() {
      stage.resize();
    },
    getCalloutPos(targetId) {
      return stage.projectAnchor(targetId);
    },
    update(dt, sim = {}, params = {}) {
      const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016;
      elapsed += safeDt;

      const throttlePct = Number(sim.throttlePct ?? params.throttlePct ?? 100);
      const pumpSpeed = Number(sim.pumpSpeed ?? 1.4);
      const burnerIntensity = Number(sim.burnerIntensity ?? 1.1);
      const nozzleMorph = Number(sim.nozzleMorph ?? 0);
      const vacuumFrac = Number(sim.vacuumFrac ?? 0);
      const plumeSpread = Number(sim.plumeSpread ?? 0.82);
      const machStrength = Number(sim.machDiamondStrength ?? 1.05);

      // Smooth axial extension of the flush-bolted RVac bell extension (34:1 SL -> 90:1 Vacuum)
      const ease = safeDt > 0 ? 1 - Math.exp(-safeDt * 6.5) : 1;
      const targetVacLen = nozzleMorph <= 0.05 ? 0.001 : 0.14 + (nozzleMorph - 0.05) * 1.08;
      curVacSkirtLen += (targetVacLen - curVacSkirtLen) * ease;
      vacSkirtAnchor.visible = curVacSkirtLen > 0.04;
      if (vacSkirtAnchor.visible) {
        vacSkirtAnchor.scale.set(curVacSkirtLen, 1.0, 1.0);
      }

      // Smooth altitude-reactive exhaust plume bloom
      const targetPlumeRad = 0.7 + (plumeSpread - 0.74) * 0.74 + (nozzleMorph > 0.4 ? 0.16 : 0);
      const targetPlumeLen = 0.94 + (throttlePct / 100) * 0.16 + nozzleMorph * 0.2;
      curPlumeRad += (targetPlumeRad - curPlumeRad) * ease;
      curPlumeLen += (targetPlumeLen - curPlumeLen) * ease;
      plumeMorph.scale.set(curPlumeLen, curPlumeRad, curPlumeRad);

      // Spin coaxial LOX and side-mounted CH4 turbopumps
      const omega = (3.4 + 4.8 * pumpSpeed) * safeDt;
      loxImpeller.rotation.x += omega;
      loxTurbine.rotation.x += omega;
      loxShaft.rotation.x += omega;
      ch4Impeller.rotation.x -= omega;
      ch4Turbine.rotation.x -= omega;
      ch4Shaft.rotation.x -= omega;

      // Live volumetric flames inside both preburners & 300-bar main chamber
      const updateFlames = (meshes, baseScale, boost) => {
        for (let i = 0; i < meshes.length; i++) {
          const flame = meshes[i];
          const flicker = 0.9 + 0.16 * Math.sin(elapsed * 13.5 + i * 1.9);
          const inten = (0.68 + 1.45 * burnerIntensity) * boost * flicker;
          flame.scale.set(
            baseScale * (0.76 + 0.44 * burnerIntensity * flicker),
            0.88 + 0.24 * burnerIntensity,
            0.88 + 0.24 * burnerIntensity,
          );
          if (flame.material?.uniforms?.uIntensity) {
            flame.material.uniforms.uIntensity.value = inten;
          }
          if (flame.material?.uniforms?.uTime) {
            flame.material.uniforms.uTime.value = elapsed;
          }
        }
      };
      updateFlames(loxPreburner.userData.flameMeshes || [], 0.88, 0.84);
      updateFlames(ch4Preburner.userData.flameMeshes || [], 0.85, 0.82);
      updateFlames(mainFlames, 1.0, 1.24);

      // Regenerative wall cooling & dual full-flow gas transfer streams
      const flowSpeed = 0.72 + 0.85 * pumpSpeed;
      regenFlow.update(safeDt, {
        speedScale: flowSpeed,
        opacityScale: 0.78 + 0.32 * (throttlePct / 100),
      });
      loxFlow.update(safeDt, {
        speedScale: flowSpeed * 1.1,
        opacityScale: 0.74 + 0.34 * (throttlePct / 100),
      });
      ch4Flow.update(safeDt, {
        speedScale: flowSpeed * 1.1,
        opacityScale: 0.74 + 0.34 * (throttlePct / 100),
      });

      // Supersonic jet plume + Mach shock diamonds
      const jetIntensity = (0.76 + 0.82 * burnerIntensity) * (0.86 + 0.38 * machStrength);
      mainJet.update(safeDt, {
        speedScale: 0.95 + 1.15 * pumpSpeed,
        intensity: jetIntensity,
        lengthScale: 0.88 + 0.28 * (throttlePct / 100),
        opacityScale: 0.82 + 0.28 * (throttlePct / 100) * (1 - 0.16 * vacuumFrac),
      });

      // Sea-level atmospheric squeeze air (vanishes cleanly in vacuum!)
      const airStrength = Math.max(0, 1 - vacuumFrac * 1.25);
      ambientAir.group.visible = airStrength > 0.03;
      if (ambientAir.group.visible) {
        ambientAir.update(safeDt, {
          speedScale: 0.7 + 0.6 * pumpSpeed,
          opacityScale: 0.9 * airStrength,
        });
      }

      stage.render(safeDt);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
