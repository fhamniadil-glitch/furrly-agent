import * as THREE from "three";
import {
  addArchitecturalEdges,
  airVolume,
  baseMount,
  boxPlate,
  createClayMaterial,
  createStudioStage,
  cutawayCylinder,
  jetPlume,
  shaft,
} from "../../src/studio/engine-a.ts";

/**
 * SpaceX Mechazilla "Chopsticks" & Super Heavy Booster Catch — 3D CAD Studio
 *
 * VERIFIED_ARCHITECTURE (Starship Flight 5 / Booster 12 Real-World Specs):
 *   - Stage 0 Mechazilla Tower (~146 m): open 4-column steel lattice truss with diagonal
 *     X-bracing, twin vertical guide rails, crown sheaves at top, return hoist cables running
 *     down the tower back to a ground-level drawworks winch house at the tower base.
 *   - Sliding Carriage & Swing Hydraulics: wraps the tower's guide rails and carries twin
 *     vertical arm hinge pins + twin hydraulic swing rams that articulate the arms horizontally.
 *   - Twin Articulating Chopstick Arms (~36 m): tapered box-girder steel arms with inner top
 *     cushion catch rails mounted on enclosed hydraulic/crush shock-absorber damper cylinders.
 *   - Super Heavy Booster (~71 m tall, 9 m dia, ~275 t landing mass): cutaway reveals full-
 *     diameter upper CH4 tank + lower LOX tank separated by an internal common bulkhead dome,
 *     central methane downcomer pipe through the LOX tank, and lower LOX landing reserve baffle.
 *   - 4 Electric Grid Fins in authentic asymmetric 120-60-120-60 paired layout (wide 120 deg
 *     clearance gaps facing tower and away from tower), with 2 opposing catch pins below/between
 *     each 60 deg fin pair.
 *   - Full 33-Engine Raptor Cluster: 20 fixed outer ring + 10 gimbaling middle ring + 3 center
 *     gimbaling Raptors (highlighted independently during 3-engine hover).
 */

function makeStrutBetween(p0, p1, r = 0.032, tone = "clayMid") {
  const v0 = new THREE.Vector3(...p0);
  const v1 = new THREE.Vector3(...p1);
  const dir = v1.clone().sub(v0);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r, r, len, 8);
  const mat = createClayMaterial(tone, { roughness: 0.62, metalness: 0.16 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(v0).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addArchitecturalEdges(mesh, 28);
  return mesh;
}

function makeGridFin(tone = "clayDark") {
  const g = new THREE.Group();
  const frameOuter = boxPlate({ w: 0.36, h: 0.045, d: 0.3, tone, roughness: 0.54, metalness: 0.24 });
  frameOuter.position.set(0.21, 0, 0);
  g.add(frameOuter);

  for (let i = 0; i < 3; i++) {
    const rib = boxPlate({ w: 0.32, h: 0.06, d: 0.022, tone: "graphite", roughness: 0.48 });
    rib.position.set(0.21, 0, -0.09 + i * 0.09);
    g.add(rib);
  }
  for (let j = 0; j < 3; j++) {
    const cross = boxPlate({ w: 0.022, h: 0.06, d: 0.26, tone: "graphite", roughness: 0.48 });
    cross.position.set(0.1 + j * 0.105, 0, 0);
    g.add(cross);
  }
  const boss = boxPlate({ w: 0.1, h: 0.088, d: 0.095, tone: "graphite", roughness: 0.44 });
  boss.position.set(0.02, 0, 0);
  g.add(boss);
  return g;
}

function makeChopstickArm(zSign) {
  const pivot = new THREE.Group();
  pivot.name = zSign > 0 ? "chopstick_front" : "chopstick_rear";

  const knuckle = cutawayCylinder({
    x0: -0.22,
    length: 0.44,
    rOuter: 0.2,
    rInner: 0.08,
    openDeg: 0,
    axis: "y",
    tone: "graphite",
    roughness: 0.48,
    metalness: 0.3,
    segments: 32,
  });
  pivot.add(knuckle);

  const rootBeam = boxPlate({ w: 2.86, h: 0.34, d: 0.28, tone: "clayLight", roughness: 0.66, metalness: 0.12 });
  rootBeam.position.set(1.48, 0, 0);
  pivot.add(rootBeam);

  const tipBeam = boxPlate({ w: 0.68, h: 0.26, d: 0.22, tone: "clayLight", roughness: 0.66, metalness: 0.12 });
  tipBeam.position.set(3.23, -0.02, 0);
  pivot.add(tipBeam);

  for (const xPos of [0.65, 1.3, 2.05, 2.88, 3.46]) {
    const rib = boxPlate({ w: 0.07, h: 0.36, d: 0.32, tone: "clayMid", roughness: 0.6 });
    rib.position.set(xPos, 0, 0);
    pivot.add(rib);
  }

  // Welded steel clevis fork + vertical hinge pin on outer arm face for hydraulic swing ram
  const clevisBase = boxPlate({ w: 0.28, h: 0.26, d: 0.05, tone: "clayMid", roughness: 0.56, metalness: 0.18 });
  clevisBase.position.set(0.85, 0, zSign * 0.165);
  pivot.add(clevisBase);
  for (const ey of [-0.085, 0.085]) {
    const ear = boxPlate({ w: 0.22, h: 0.045, d: 0.15, tone: "clayMid", roughness: 0.56, metalness: 0.18 });
    ear.position.set(0.85, ey, zSign * 0.215);
    pivot.add(ear);
  }
  const clevisPin = shaft({ x0: -0.13, length: 0.26, r: 0.032, collars: 2, tone: "graphite" });
  clevisPin.rotation.z = Math.PI / 2;
  clevisPin.position.set(0.85, 0, zSign * 0.23);
  pivot.add(clevisPin);
  const rodEye = cutawayCylinder({
    x0: -0.05,
    length: 0.1,
    rOuter: 0.058,
    rInner: 0.028,
    openDeg: 0,
    axis: "y",
    tone: "graphite",
    roughness: 0.42,
    metalness: 0.36,
    segments: 20,
  });
  rodEye.position.set(0.85, 0, zSign * 0.23);
  pivot.add(rodEye);

  // Inner top shock-absorbing cushion rail seated solidly atop full-height rootBeam (zero floating overhang)
  const cushionGroup = new THREE.Group();
  cushionGroup.name = "cushion_rail_assembly";
  pivot.add(cushionGroup);

  const innerZ = -zSign * 0.02;
  const baseTrack = boxPlate({ w: 1.62, h: 0.055, d: 0.25, tone: "clayDark", roughness: 0.56 });
  baseTrack.position.set(2.1, 0.195, innerZ);
  cushionGroup.add(baseTrack);

  // Twin end guide stanchion housings framing the hydraulic damper bay solidly into rootBeam
  for (const xEnd of [1.36, 2.84]) {
    const stanchion = boxPlate({ w: 0.11, h: 0.125, d: 0.22, tone: "clayMid", roughness: 0.56, metalness: 0.18 });
    stanchion.position.set(xEnd, 0.265, innerZ);
    cushionGroup.add(stanchion);
  }

  // 4 chunky enclosed hydraulic/crush shock-absorber damper cylinders (lower barrel + telescoping piston)
  const damperRods = [];
  for (const xOff of [1.58, 1.92, 2.28, 2.62]) {
    const barrel = cutawayCylinder({
      x0: 0,
      length: 0.095,
      rOuter: 0.068,
      rInner: 0.044,
      openDeg: 0,
      axis: "y",
      tone: "clayDark",
      roughness: 0.5,
      metalness: 0.26,
      segments: 20,
    });
    barrel.position.set(xOff, 0.205, innerZ);
    cushionGroup.add(barrel);

    const rod = cutawayCylinder({
      x0: 0,
      length: 0.115,
      rOuter: 0.046,
      rInner: 0.014,
      openDeg: 0,
      axis: "y",
      tone: "graphite",
      roughness: 0.38,
      metalness: 0.42,
      segments: 16,
    });
    rod.position.set(xOff, 0.235, innerZ);
    cushionGroup.add(rod);
    damperRods.push(rod);
  }

  // Load-bearing cushion rail seated cleanly onto the 4 damper pistons + end guide stanchions
  const railCap = new THREE.Group();
  railCap.position.set(2.1, 0.34, innerZ);
  const railBeam = boxPlate({ w: 1.64, h: 0.07, d: 0.24, tone: "graphite", roughness: 0.44, metalness: 0.32 });
  railCap.add(railBeam);
  const cradlePad = boxPlate({ w: 0.4, h: 0.04, d: 0.26, tone: "clayDark", roughness: 0.5 });
  cradlePad.position.set(0, 0.055, 0);
  railCap.add(cradlePad);
  cushionGroup.add(railCap);

  return { pivot, cushionGroup, railCap, damperRods };
}

function makeInternalDome(radius, yPos, scaleY = 0.55, tone = "clayMid") {
  const geo = new THREE.SphereGeometry(radius, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const mat = createClayMaterial(tone, { roughness: 0.54, metalness: 0.2, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(1, scaleY, 1);
  mesh.position.set(0, yPos, 0);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addArchitecturalEdges(mesh, 26);
  return mesh;
}

const CAMERA_PRESETS = {
  hero: { position: [5.8, 2.55, 12.6], target: [-0.22, -0.06, 0], zoom: 0.86 },
  tower_carriage: { position: [3.2, 2.4, 11.2], target: [-1.52, 0.42, 0], zoom: 1.04 },
  approach_burn: { position: [5.6, 2.35, 13.0], target: [0.15, 0.06, 0], zoom: 0.84 },
  tvc_gimbal: { position: [4.8, -0.25, 10.2], target: [0.85, -1.12, 0], zoom: 1.24 },
  arms_close: { position: [3.8, 4.2, 9.6], target: [0.45, 1.12, 0], zoom: 1.28 },
  pin_contact: { position: [3.6, 2.35, 8.8], target: [0.82, 1.38, 0], zoom: 1.56 },
  caught_overview: { position: [6.0, 2.6, 12.8], target: [-0.18, -0.06, 0], zoom: 0.86 },
};

export function mount(canvas, ctx = {}) {
  const stage = createStudioStage(canvas, {
    theme: ctx.theme === "dark" ? "dark" : "light",
    frustumSize: 7.4,
    cameraPresets: CAMERA_PRESETS,
    initialCamera: "hero",
    pixelRatioCap: 2,
  });

  stage.root.add(baseMount({ y: -2.42, radius: 5.2 }));

  // 1. STAGE 0 MECHAZILLA STEEL LATTICE TOWER (x = -2.25, y = -2.24 .. +2.62)
  const towerPart = new THREE.Group();
  towerPart.name = "part_tower_truss";

  const plinth = boxPlate({ w: 1.95, h: 0.22, d: 1.75, tone: "clayMid", roughness: 0.72 });
  plinth.position.set(-2.35, -2.31, 0);
  towerPart.add(plinth);

  const tx = -2.25;
  const hw = 0.5;
  const towerH = 4.86;
  const yBot = -2.24;
  const yTop = yBot + towerH;

  for (const dx of [-hw, hw]) {
    for (const dz of [-hw, hw]) {
      const col = boxPlate({ w: 0.13, h: towerH, d: 0.13, tone: "clayMid", roughness: 0.62 });
      col.position.set(tx + dx, yBot + towerH * 0.5, dz);
      towerPart.add(col);
    }
  }

  const bays = 5;
  const bayH = towerH / bays;
  for (let b = 0; b <= bays; b++) {
    const y = yBot + b * bayH;
    for (const dz of [-hw, hw]) {
      const gX = boxPlate({ w: hw * 2, h: 0.075, d: 0.08, tone: "clayDark", roughness: 0.58 });
      gX.position.set(tx, y, dz);
      towerPart.add(gX);
    }
    for (const dx of [-hw, hw]) {
      const gZ = boxPlate({ w: 0.08, h: 0.075, d: hw * 2, tone: "clayDark", roughness: 0.58 });
      gZ.position.set(tx + dx, y, 0);
      towerPart.add(gZ);
    }
    if (b < bays) {
      const yNext = y + bayH;
      for (const dz of [-hw, hw]) {
        towerPart.add(makeStrutBetween([tx - hw, y, dz], [tx + hw, yNext, dz], 0.028, "clayMid"));
        towerPart.add(makeStrutBetween([tx + hw, y, dz], [tx - hw, yNext, dz], 0.028, "clayMid"));
      }
      towerPart.add(makeStrutBetween([tx - hw, y, -hw], [tx - hw, yNext, hw], 0.028, "clayMid"));
      towerPart.add(makeStrutBetween([tx - hw, y, hw], [tx - hw, yNext, -hw], 0.028, "clayMid"));
    }
  }

  // Three vertical carriage guide rails along three tower legs (Starbase wrap-around carriage geometry!)
  const guideRailPositions = [
    [tx + hw + 0.08, 0.46],
    [tx + hw + 0.08, -0.46],
    [tx - hw - 0.08, 0.46],
  ];
  for (const [rx, rz] of guideRailPositions) {
    const rail = boxPlate({ w: 0.09, h: towerH - 0.16, d: 0.1, tone: "graphite", roughness: 0.46, metalness: 0.3 });
    rail.position.set(rx, yBot + towerH * 0.5, rz);
    towerPart.add(rail);
  }

  stage.registerPart("tower_truss", towerPart, {
    anchor: [-2.25, 1.85, 0.52],
    accent: "cobalt",
  });

  // 2. CROWN SHEAVES + RETURN CABLES + GROUND-LEVEL DRAWWORKS WINCH HOUSE (real OLIT-1 layout!)
  const drawworksPart = new THREE.Group();
  drawworksPart.name = "part_drawworks";

  const crownDeck = boxPlate({ w: 1.48, h: 0.14, d: 1.24, tone: "clayDark", roughness: 0.56 });
  crownDeck.position.set(tx + 0.06, yTop + 0.06, 0);
  drawworksPart.add(crownDeck);

  // Ground-level drawworks winch drum house bolted beside the rear tower base (-X side)
  const winchHouse = boxPlate({ w: 0.62, h: 0.48, d: 0.96, tone: "clayDark", roughness: 0.54, metalness: 0.22 });
  winchHouse.position.set(tx - hw - 0.34, yBot + 0.24, 0);
  drawworksPart.add(winchHouse);
  const winchDrum = cutawayCylinder({
    x0: -0.34,
    length: 0.68,
    rOuter: 0.18,
    rInner: 0.06,
    openDeg: 0,
    axis: "z",
    tone: "graphite",
    roughness: 0.44,
    metalness: 0.32,
    segments: 28,
  });
  winchDrum.position.set(tx - hw - 0.34, yBot + 0.36, 0);
  drawworksPart.add(winchDrum);

  // Front catch-face crown sheaves + rear return sheaves + continuous steel hoist cables
  for (const dz of [-0.34, 0.34]) {
    // Front pulley above carriage
    const frontSheave = cutawayCylinder({
      x0: -0.055,
      length: 0.11,
      rOuter: 0.17,
      rInner: 0.055,
      openDeg: 0,
      axis: "z",
      tone: "graphite",
      roughness: 0.44,
      metalness: 0.34,
      segments: 36,
    });
    frontSheave.position.set(tx + hw + 0.22, yTop + 0.22, dz);
    drawworksPart.add(frontSheave);

    const frontBracket = boxPlate({ w: 0.22, h: 0.22, d: 0.16, tone: "clayMid", roughness: 0.58 });
    frontBracket.position.set(tx + hw + 0.16, yTop + 0.16, dz);
    drawworksPart.add(frontBracket);

    // Rear crown return sheave routing cables down the back of the tower to ground drawworks!
    const rearSheave = cutawayCylinder({
      x0: -0.055,
      length: 0.11,
      rOuter: 0.15,
      rInner: 0.05,
      openDeg: 0,
      axis: "z",
      tone: "graphite",
      roughness: 0.44,
      metalness: 0.34,
      segments: 32,
    });
    rearSheave.position.set(tx - hw - 0.18, yTop + 0.2, dz);
    drawworksPart.add(rearSheave);

    // Horizontal top transfer cable between front & rear crown sheaves
    drawworksPart.add(
      makeStrutBetween(
        [tx + hw + 0.2, yTop + 0.34, dz],
        [tx - hw - 0.18, yTop + 0.32, dz],
        0.018,
        "graphite",
      ),
    );
    // Vertical return cable down the tower back into ground-level drawworks winch drum!
    drawworksPart.add(
      makeStrutBetween(
        [tx - hw - 0.28, yTop + 0.2, dz],
        [tx - hw - 0.32, yBot + 0.44, dz],
        0.018,
        "graphite",
      ),
    );
    // Dual load hoist cables down the catch face to sliding carriage yoke (y = 1.44)
    for (const dxOff of [-0.07, 0.07]) {
      drawworksPart.add(
        makeStrutBetween(
          [tx + hw + 0.22 + dxOff, yTop + 0.2, dz],
          [-1.48 + dxOff, 1.38, dz],
          0.018,
          "graphite",
        ),
      );
    }
  }

  stage.registerPart("drawworks", drawworksPart, {
    anchor: [-1.52, yTop + 0.22, 0.36],
    accent: "gold",
  });

  // 3. WRAP-AROUND SLIDING CARRIAGE (3-LEG GUIDE SKATES) & TWIN HYDRAULIC SWING ACTUATORS
  const carriagePart = new THREE.Group();
  carriagePart.name = "part_carriage";

  const carriageBody = boxPlate({ w: 0.44, h: 0.88, d: 1.48, tone: "clayDark", roughness: 0.56, metalness: 0.2 });
  carriageBody.position.set(-1.46, 1.05, 0);
  carriagePart.add(carriageBody);

  // Side wrap-around frame beam + vertical 3rd-leg tie column embracing the front (+Z) tower face
  const wrapBeam = boxPlate({ w: 1.18, h: 0.26, d: 0.16, tone: "clayDark", roughness: 0.56, metalness: 0.2 });
  wrapBeam.position.set(tx + 0.06, 1.05, 0.56);
  carriagePart.add(wrapBeam);
  const wrapColumn = boxPlate({ w: 0.22, h: 0.86, d: 0.18, tone: "clayDark", roughness: 0.56, metalness: 0.2 });
  wrapColumn.position.set(tx - hw - 0.04, 1.05, 0.52);
  carriagePart.add(wrapColumn);

  // Guide-rail grabber skates clasping all 3 tower-leg rails cleanly
  for (const dy of [-0.34, 0.34]) {
    for (const [sx, sz] of [
      [-1.66, 0.46],
      [-1.66, -0.46],
      [tx - hw - 0.08, 0.46],
    ]) {
      const shoe = boxPlate({ w: 0.24, h: 0.16, d: 0.18, tone: "graphite", roughness: 0.44 });
      shoe.position.set(sx, 1.05 + dy, sz);
      carriagePart.add(shoe);
    }
  }

  for (const zSign of [1, -1]) {
    const hingePin = shaft({ x0: -0.34, length: 0.68, r: 0.078, collars: 2, tone: "graphite" });
    hingePin.rotation.z = Math.PI / 2;
    hingePin.position.set(-1.22, 1.05, zSign * 0.66);
    carriagePart.add(hingePin);

    const outrigger = boxPlate({ w: 0.28, h: 0.22, d: 0.46, tone: "clayMid", roughness: 0.6 });
    outrigger.position.set(-1.46, 1.05, zSign * 0.86);
    carriagePart.add(outrigger);

    const rearClevisPin = shaft({ x0: -0.14, length: 0.28, r: 0.032, collars: 2, tone: "graphite" });
    rearClevisPin.rotation.z = Math.PI / 2;
    rearClevisPin.position.set(-1.46, 1.05, zSign * 0.96);
    carriagePart.add(rearClevisPin);
  }

  // Two-stage telescoping hydraulic swing rams (outer barrel + inner rod pinned at both clevises)
  const ramBarrelGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.0, 14);
  const ramBarrelMat = createClayMaterial("clayDark", { roughness: 0.48, metalness: 0.26 });
  const ramRodGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.0, 12);
  const ramRodMat = createClayMaterial("graphite", { roughness: 0.36, metalness: 0.42 });
  function makeHydraulicRam() {
    const barrel = new THREE.Mesh(ramBarrelGeo, ramBarrelMat);
    const rod = new THREE.Mesh(ramRodGeo, ramRodMat);
    addArchitecturalEdges(barrel, 26);
    addArchitecturalEdges(rod, 26);
    carriagePart.add(barrel, rod);
    return { barrel, rod };
  }
  const frontRam = makeHydraulicRam();
  const rearRam = makeHydraulicRam();

  stage.registerPart("carriage", carriagePart, {
    anchor: [-1.45, 1.48, 0.72],
    accent: "orange",
  });

  // 4 & 5. TWIN ARTICULATING CHOPSTICK ARMS + HYDRAULIC CUSHION RAILS
  const armsPart = new THREE.Group();
  armsPart.name = "part_chopstick_arms";

  const frontArm = makeChopstickArm(1);
  frontArm.pivot.position.set(-1.22, 1.05, 0.66);
  armsPart.add(frontArm.pivot);

  const rearArm = makeChopstickArm(-1);
  rearArm.pivot.position.set(-1.22, 1.05, -0.66);
  armsPart.add(rearArm.pivot);

  const cushionPart = new THREE.Group();
  cushionPart.name = "part_cushion_rails";

  const frontCushionPivot = new THREE.Group();
  frontCushionPivot.position.copy(frontArm.pivot.position);
  frontArm.pivot.remove(frontArm.cushionGroup);
  frontCushionPivot.add(frontArm.cushionGroup);
  cushionPart.add(frontCushionPivot);

  const rearCushionPivot = new THREE.Group();
  rearCushionPivot.position.copy(rearArm.pivot.position);
  rearArm.pivot.remove(rearArm.cushionGroup);
  rearCushionPivot.add(rearArm.cushionGroup);
  cushionPart.add(rearCushionPivot);

  stage.registerPart("chopstick_arms", armsPart, {
    anchor: [1.75, 1.05, 0.78],
    accent: "orange",
  });
  stage.registerPart("cushion_rails", cushionPart, {
    anchor: [1.94, 1.44, 0.64],
    accent: "teal",
  });

  // 6. SUPER HEAVY BOOSTER — AUTHENTIC INTERNAL TANK ANATOMY + 20 OUTER + 10 MIDDLE RAPTORS
  // Cutaway reveals full-diameter UPPER CH4 tank + common dome + LOWER LOX tank + central CH4 downcomer + lower LOX landing baffle!
  const boosterMotion = new THREE.Group();
  boosterMotion.name = "part_super_heavy";

  // Main stainless-steel cylinder with cutaway opening facing camera (+X, +Z)
  boosterMotion.add(
    cutawayCylinder({
      x0: -2.45,
      length: 2.58,
      rOuter: 0.455,
      rInner: 0.395,
      openDeg: 116,
      startDeg: -22,
      axis: "y",
      tone: "clayLight",
      roughness: 0.58,
      metalness: 0.18,
      segments: 72,
      edgeThresholdDeg: 26,
    }),
  );

  // Authentic Super Heavy internal bulkheads (NO Starship floating spherical header tanks!):
  // 1) Forward dome capping upper CH4 tank (y = +0.02)
  boosterMotion.add(makeInternalDome(0.392, -0.08, 0.48, "clayMid"));
  // 2) Full-diameter Common Bulkhead Dome separating UPPER CH4 tank from LOWER LOX tank (y = -1.05)
  boosterMotion.add(makeInternalDome(0.392, -1.08, 0.52, "clayMid"));
  // 3) Central CH4 Downcomer transfer tube running from common dome down through LOX tank to aft thrust puck!
  const downcomer = cutawayCylinder({
    x0: -2.42,
    length: 1.48,
    rOuter: 0.085,
    rInner: 0.06,
    openDeg: 0,
    axis: "y",
    tone: "graphite",
    roughness: 0.46,
    metalness: 0.3,
    segments: 24,
  });
  boosterMotion.add(downcomer);
  // 4) Lower LOX landing reserve baffle & aft thrust dome (y = -2.28)
  boosterMotion.add(makeInternalDome(0.392, -2.3, 0.45, "clayDark"));
  const loxBaffleRing = cutawayCylinder({
    x0: -2.14,
    length: 0.22,
    rOuter: 0.34,
    rInner: 0.3,
    openDeg: 116,
    startDeg: -22,
    axis: "y",
    tone: "clayDark",
    roughness: 0.56,
    metalness: 0.2,
    segments: 48,
  });
  boosterMotion.add(loxBaffleRing);

  // Forward hot-stage interstage ring (local y = +0.13 .. +0.58)
  boosterMotion.add(
    cutawayCylinder({
      x0: 0.13,
      length: 0.44,
      rOuter: 0.458,
      rInner: 0.4,
      openDeg: 0,
      axis: "y",
      tone: "clayMid",
      roughness: 0.58,
      metalness: 0.2,
      segments: 64,
      edgeThresholdDeg: 26,
    }),
  );
  // Reinforced catch-load structural ring right at local y = 0
  boosterMotion.add(
    cutawayCylinder({
      x0: -0.09,
      length: 0.18,
      rOuter: 0.478,
      rInner: 0.41,
      openDeg: 0,
      axis: "y",
      tone: "graphite",
      roughness: 0.46,
      metalness: 0.3,
      segments: 64,
      edgeThresholdDeg: 26,
    }),
  );
  // Flush aft engine skirt housing
  boosterMotion.add(
    cutawayCylinder({
      x0: -2.68,
      length: 0.24,
      rOuter: 0.456,
      rInner: 0.39,
      openDeg: 0,
      axis: "y",
      tone: "graphite",
      roughness: 0.46,
      metalness: 0.32,
      segments: 64,
      edgeThresholdDeg: 26,
    }),
  );

  // Authentic 33-engine outer & middle rings mounted on booster thrust puck:
  //   - 20 Fixed Outer Ring Raptors (r = 0.385, never ignited during landing)
  //   - 10 Gimbaling Middle Ring Raptors (r = 0.245, active in 13-engine braking burn, off in 3-engine hover)
  // Kept inside boosterMotion so Step 3 focus on `raptor_cluster` highlights ONLY the 3 active center Raptors!
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const bell = cutawayCylinder({
      x0: -0.19,
      length: 0.19,
      rOuter: 0.052,
      rInner: 0.038,
      rOuterEnd: 0.032,
      rInnerEnd: 0.022,
      openDeg: 0,
      axis: "y",
      tone: "clayDark",
      roughness: 0.52,
      metalness: 0.26,
      segments: 14,
    });
    bell.position.set(Math.cos(a) * 0.385, -2.66, Math.sin(a) * 0.385);
    boosterMotion.add(bell);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 10;
    const bell = cutawayCylinder({
      x0: -0.22,
      length: 0.22,
      rOuter: 0.058,
      rInner: 0.042,
      rOuterEnd: 0.036,
      rInnerEnd: 0.025,
      openDeg: 0,
      axis: "y",
      tone: "clayMid",
      roughness: 0.48,
      metalness: 0.28,
      segments: 16,
    });
    bell.position.set(Math.cos(a) * 0.245, -2.66, Math.sin(a) * 0.245);
    boosterMotion.add(bell);
  }

  stage.registerPart("super_heavy", boosterMotion, {
    anchor: [0, -1.1, 0.46],
    accent: "cobalt",
  });

  // 7. 4 ELECTRIC GRID FINS — AUTHENTIC ASYMMETRIC 120-60-120-60 PAIRED LAYOUT!
  // Wide 120 deg clearance gaps face toward tower (-X, 180 deg) and away (+X, 0 deg);
  // Two 60 deg pairs straddle the +/-Z catch pins at angles: +60, +120, +240 (-120), +300 (-60) deg!
  const gridFinsMotion = new THREE.Group();
  gridFinsMotion.name = "part_grid_fins";

  const finSpecs = [
    { deg: 60, sideSign: 1 },
    { deg: 120, sideSign: 1 },
    { deg: 240, sideSign: -1 },
    { deg: 300, sideSign: -1 },
  ];
  const finPivots = [];
  for (const spec of finSpecs) {
    const rad = (spec.deg * Math.PI) / 180;
    const mountGroup = new THREE.Group();
    mountGroup.position.set(Math.cos(rad) * 0.45, 0.28, Math.sin(rad) * 0.45);
    mountGroup.rotation.y = -rad;
    const fin = makeGridFin("clayDark");
    mountGroup.add(fin);
    gridFinsMotion.add(mountGroup);
    finPivots.push({ fin, sideSign: spec.sideSign });
  }

  stage.registerPart("grid_fins", gridFinsMotion, {
    anchor: [0.36, 0.32, 0.56],
    accent: "gold",
  });

  // 8. 2 OPPOSING PROTRUDING CATCH PINS (180 deg apart at +/-Z, nested below/between the 60 deg fin pairs!)
  const catchPinsMotion = new THREE.Group();
  catchPinsMotion.name = "part_catch_pins";

  for (const zSign of [1, -1]) {
    const pinHousing = boxPlate({ w: 0.16, h: 0.14, d: 0.12, tone: "clayDark", roughness: 0.5 });
    pinHousing.position.set(0, 0, zSign * 0.46);
    catchPinsMotion.add(pinHousing);

    const pinRod = cutawayCylinder({
      x0: -0.15,
      length: 0.3,
      rOuter: 0.056,
      rInner: 0.01,
      openDeg: 0,
      axis: "z",
      tone: "graphite",
      roughness: 0.4,
      metalness: 0.36,
      segments: 28,
    });
    pinRod.position.set(0, 0, zSign * 0.61);
    catchPinsMotion.add(pinRod);
  }

  stage.registerPart("catch_pins", catchPinsMotion, {
    anchor: [-0.04, 0.04, 0.74],
    accent: "orange",
  });

  // 9. 3 CENTER GIMBALING RAPTOR ENGINES (independent highlight part!)
  const raptorMotion = new THREE.Group();
  raptorMotion.name = "part_raptor_cluster";

  const gimbalPivot = new THREE.Group();
  gimbalPivot.position.set(0, -2.62, 0);
  raptorMotion.add(gimbalPivot);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const bell = cutawayCylinder({
      x0: -0.28,
      length: 0.28,
      rOuter: 0.088,
      rInner: 0.066,
      rOuterEnd: 0.048,
      rInnerEnd: 0.034,
      openDeg: 0,
      axis: "y",
      tone: "graphite",
      roughness: 0.4,
      metalness: 0.36,
      segments: 24,
    });
    bell.position.set(Math.cos(a) * 0.115, -0.02, Math.sin(a) * 0.115);
    gimbalPivot.add(bell);
  }

  // Anchor dead-on the 3 center gimbaling Raptor bells!
  stage.registerPart("raptor_cluster", raptorMotion, {
    anchor: [0, -2.84, 0.12],
    accent: "ember",
  });

  // 10. SUPERSONIC LANDING EXHAUST PLUME
  const plumeMotion = new THREE.Group();
  plumeMotion.name = "part_landing_plume";

  const plumeGimbal = new THREE.Group();
  plumeGimbal.position.set(0, -2.86, 0);
  plumeMotion.add(plumeGimbal);

  const plumeDown = new THREE.Group();
  plumeDown.rotation.z = -Math.PI / 2;
  plumeGimbal.add(plumeDown);

  const landingJet = jetPlume({
    x0: 0,
    length: 1.48,
    rStart: 0.21,
    rEnd: 0.44,
    speed: 1.9,
    intensity: 1.05,
    opacity: 0.94,
    sparkCount: 40,
    machDiamonds: 4.5,
  });
  plumeDown.add(landingJet.group);

  const aeroStream = airVolume({
    x0: -0.9,
    length: 1.8,
    rInner: 0.55,
    rOuter: 0.92,
    rInnerEnd: 0.62,
    rOuterEnd: 0.98,
    intakeFlare: 0.14,
    color: "cobalt",
    secondaryColor: 0x60a5fa,
    opacity: 0.18,
    speed: 0.85,
    puffCount: 42,
    swirl: 0.25,
  });
  aeroStream.group.rotation.z = Math.PI / 2;
  aeroStream.group.position.set(0, 0.1, 0);
  plumeMotion.add(aeroStream.group);

  stage.registerPart("landing_plume", plumeMotion, {
    anchor: [0, -3.35, 0.22],
    accent: "ember",
  });

  const BOOSTER_CENTER_X = 0.9;
  const RAIL_TOP_Y = 1.05 + 0.34 + 0.075 + 0.056; // Pin underside rests tangent on flat cradle pad!
  let curArmOpen = 26;
  let curAltY = 0.4;
  let curLatX = 0;
  let curTilt = 0;
  let curGimbal = 0;
  let curDamper = 0;

  const vStart = new THREE.Vector3();
  const vEnd = new THREE.Vector3();
  const vDir = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);

  function positionRam(ram, zSign, armRad) {
    vStart.set(-1.46, 1.05, zSign * 0.96);
    const lx = 0.85;
    const lz = zSign * 0.23;
    const cosA = Math.cos(armRad);
    const sinA = Math.sin(armRad);
    const wx = -1.22 + lx * cosA + lz * sinA;
    const wz = zSign * 0.66 - lx * sinA + lz * cosA;
    vEnd.set(wx, 1.05, wz);
    vDir.copy(vEnd).sub(vStart);
    const len = vDir.length();
    const dirNorm = vDir.clone().normalize();
    const barrelLen = len * 0.56;
    ram.barrel.position.copy(vStart).addScaledVector(dirNorm, barrelLen * 0.5);
    ram.barrel.scale.set(1, barrelLen, 1);
    ram.barrel.quaternion.setFromUnitVectors(upY, dirNorm);
    ram.rod.position.copy(vStart).addScaledVector(dirNorm, len * 0.5);
    ram.rod.scale.set(1, len, 1);
    ram.rod.quaternion.setFromUnitVectors(upY, dirNorm);
  }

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
    update(dt, sim = {}) {
      const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016;
      const ease = safeDt > 0 ? 1 - Math.exp(-safeDt * 7.0) : 1;

      const armOpenDeg = Number(sim.armOpenDeg ?? 0);
      const altitudeM = Number(sim.altitudeM ?? 0);
      const residualOffsetM = Number(sim.residualOffsetM ?? 0);
      const boosterTiltDeg = Number(sim.boosterTiltDeg ?? 0);
      const gimbalDeg = Number(sim.gimbalDeg ?? 0);
      const gridFinDeg = Number(sim.gridFinDeg ?? 0);
      const damperPct = Number(sim.damperCompressionPct ?? 0);
      const activeEngines = Number(sim.activeEngines ?? 3);
      const plumeIntensity = Number(sim.plumeIntensity ?? 0.5);
      const descentMs = Number(sim.descentMs ?? 0);

      const targetAltWorld = Math.pow(Math.min(60, altitudeM) / 60, 0.62) * 1.15;
      const targetLatWorld = (residualOffsetM / 6) * 0.72;
      curArmOpen += (armOpenDeg - curArmOpen) * ease;
      curAltY += (targetAltWorld - curAltY) * ease;
      curLatX += (targetLatWorld - curLatX) * ease;
      curTilt += ((boosterTiltDeg * Math.PI) / 180 - curTilt) * ease;
      curGimbal += ((gimbalDeg * Math.PI) / 180 - curGimbal) * ease;
      curDamper += (damperPct / 100 - curDamper) * ease;

      // 1. Articulate chopstick arms & synced hydraulic cushion rails
      const openRad = (curArmOpen * Math.PI) / 180;
      frontArm.pivot.rotation.y = -openRad;
      rearArm.pivot.rotation.y = openRad;
      frontCushionPivot.rotation.y = -openRad;
      rearCushionPivot.rotation.y = openRad;

      positionRam(frontRam, 1, -openRad);
      positionRam(rearRam, -1, openRad);

      // 2. Compress enclosed hydraulic shock-absorber pistons smoothly under pin load
      const damperDrop = curDamper * 0.065;
      for (const arm of [frontArm, rearArm]) {
        arm.railCap.position.y = 0.34 - damperDrop;
        for (const rod of arm.damperRods) {
          rod.position.y = 0.235 - damperDrop;
        }
      }

      // 3. Synchronize booster rigid body!
      // Positive +curTilt rotates CCW (+Z), leaning the booster's nose toward -X (into recovery
      // toward the tower) while gimbalPivot (+curGimbal) vectors exhaust +X to push the booster -X!
      const pinCenterY = RAIL_TOP_Y - damperDrop + curAltY;
      const bx = BOOSTER_CENTER_X + curLatX;
      for (const m of [boosterMotion, gridFinsMotion, catchPinsMotion, raptorMotion, plumeMotion]) {
        m.position.set(bx, pinCenterY, 0);
        m.rotation.z = curTilt;
      }

      // 4. Differential grid-fin pitch steering (opposite side pairs deflect symmetrically for lateral translation!)
      const finRad = (gridFinDeg * Math.PI) / 180;
      for (const { fin, sideSign } of finPivots) {
        fin.rotation.x = finRad * sideSign;
      }

      // 5. Gimbal the 3 center Raptors & thrust plume coherently into recovery
      gimbalPivot.rotation.z = curGimbal;
      plumeGimbal.rotation.z = curGimbal;

      const burning = activeEngines > 0 && plumeIntensity > 0.02;
      landingJet.group.visible = burning;
      if (burning) {
        const is13 = activeEngines >= 10;
        const radScale = is13 ? 1.48 : 0.72 + 0.28 * plumeIntensity;
        const lenScale = is13 ? 1.05 : 0.65 + 0.42 * plumeIntensity;
        plumeDown.scale.set(lenScale, radScale, radScale);
        landingJet.update(safeDt, {
          speedScale: is13 ? 1.8 : 1.1 + 0.6 * plumeIntensity,
          intensity: is13 ? 1.35 : 0.75 + 0.6 * plumeIntensity,
          lengthScale: 1.0,
          opacityScale: 0.78 + 0.28 * Math.min(1, plumeIntensity),
        });
      }

      const aeroVis = descentMs > 6;
      aeroStream.group.visible = aeroVis;
      if (aeroVis) {
        aeroStream.update(safeDt, {
          speedScale: 0.6 + (descentMs / 40) * 1.4,
          opacityScale: Math.min(1, (descentMs - 6) / 28),
        });
      }

      stage.render(safeDt);
    },
  };
}

globalThis.STUDIO_SCENE = { mount };
