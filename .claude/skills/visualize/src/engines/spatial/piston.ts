import * as THREE from "three";
import {
  type MonochromeKey,
  createClayMaterial,
  configureSolidMesh,
} from "./materials.ts";
import { spring } from "./mechanics.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 11: pistonPlunger                                               */
/* -------------------------------------------------------------------------- */

export interface PistonPlungerOptions {
  r: number;
  headLength?: number;
  rodLength?: number;
  springTurns?: number;
  withSpring?: boolean;
  axis?: "x" | "y";
  tone?: MonochromeKey;
  rodTone?: MonochromeKey;
}

export interface PistonPlungerHandle {
  group: THREE.Group;
  setStroke(offset: number): void;
}

/**
 * Machined 3D horizontal or vertical piston head + dual sealing O-rings +
 * connecting rod + optional rear push cap & coaxial helical return spring
 * (set `withSpring: false` for IC-engine / hydraulic pistons with wrist-pin rod).
 */
export function pistonPlunger(opts: PistonPlungerOptions): PistonPlungerHandle {
  const group = new THREE.Group();
  group.name = "pistonPlunger";

  const r = Math.max(0.04, opts.r);
  const headLength = Math.max(0.06, opts.headLength ?? r * 0.65);
  const rodLength = Math.max(0.25, opts.rodLength ?? r * 2.0);
  const springTurns = Math.max(2, Math.round(opts.springTurns ?? 6));
  const withSpring = opts.withSpring !== false;
  const tone = opts.tone ?? "clayDark";
  const rodTone = opts.rodTone ?? "graphite";

  const axisGroup = new THREE.Group();
  axisGroup.name = "pistonPlunger_axis";
  if (opts.axis === "y") {
    axisGroup.rotation.z = Math.PI / 2;
  }
  group.add(axisGroup);

  // Moving assembly: piston head + sealing rings + connecting rod (+ cap or wrist-pin boss)
  const movingGroup = new THREE.Group();
  movingGroup.name = "pistonPlunger_moving";
  axisGroup.add(movingGroup);

  // Machined piston head cylinder along X centered at x = 0
  const headGeo = new THREE.CylinderGeometry(r, r, headLength, 32);
  headGeo.rotateZ(Math.PI / 2);
  const headMat = createClayMaterial(tone, { roughness: 0.56, metalness: 0.2 });
  const headMesh = new THREE.Mesh(headGeo, headMat);
  headMesh.name = "pistonPlunger_head";
  configureSolidMesh(headMesh, 22);
  movingGroup.add(headMesh);

  // Dual machined sealing O-rings around piston head
  const sealGeo = new THREE.CylinderGeometry(r * 1.035, r * 1.035, headLength * 0.14, 32);
  sealGeo.rotateZ(Math.PI / 2);
  const sealMat = createClayMaterial(rodTone, { roughness: 0.42, metalness: 0.34 });
  for (const [idx, sign] of [
    [0, -1],
    [1, 1],
  ] as const) {
    const seal = new THREE.Mesh(sealGeo, sealMat);
    seal.name = `pistonPlunger_seal_${idx}`;
    seal.position.x = sign * headLength * 0.27;
    configureSolidMesh(seal, 24);
    movingGroup.add(seal);
  }

  // Front chamfered piston crown boss
  const crownGeo = new THREE.CylinderGeometry(r * 0.74, r * 0.88, headLength * 0.14, 28);
  crownGeo.rotateZ(Math.PI / 2);
  const crownMesh = new THREE.Mesh(crownGeo, headMat);
  crownMesh.name = "pistonPlunger_crown";
  crownMesh.position.x = headLength * 0.56;
  configureSolidMesh(crownMesh, 22);
  movingGroup.add(crownMesh);

  // Connecting rod extending toward -X from back of piston head
  const rodR = Math.max(0.02, r * 0.2);
  const rodGeo = new THREE.CylinderGeometry(rodR, rodR, rodLength, 24);
  rodGeo.rotateZ(Math.PI / 2);
  const rodMat = createClayMaterial(rodTone, { roughness: 0.42, metalness: 0.36 });
  const rodMesh = new THREE.Mesh(rodGeo, rodMat);
  rodMesh.name = "pistonPlunger_rod";
  rodMesh.position.x = -headLength / 2 - rodLength / 2;
  configureSolidMesh(rodMesh, 22);
  movingGroup.add(rodMesh);

  let springObj: THREE.Group | null = null;
  let springAnchorX = 0;
  let springRestLen = 1;

  if (withSpring) {
    // Rear tactile push-flange / thumb cap at x = -headLength/2 - rodLength
    const capThick = Math.max(0.05, r * 0.2);
    const capGeo = new THREE.CylinderGeometry(r * 0.64, r * 0.68, capThick, 28);
    capGeo.rotateZ(Math.PI / 2);
    const capMesh = new THREE.Mesh(capGeo, headMat);
    capMesh.name = "pistonPlunger_cap";
    capMesh.position.x = -headLength / 2 - rodLength - capThick * 0.4;
    configureSolidMesh(capMesh, 22);
    movingGroup.add(capMesh);

    // Fixed spring seat collar behind the piston head
    const seatX = -headLength / 2 - rodLength * 0.22;
    const seatThick = Math.max(0.035, rodR * 0.55);
    const seatGeo = new THREE.CylinderGeometry(r * 0.56, r * 0.56, seatThick, 24);
    seatGeo.rotateZ(Math.PI / 2);
    const seatMesh = new THREE.Mesh(seatGeo, rodMat);
    seatMesh.name = "pistonPlunger_springSeat";
    seatMesh.position.x = seatX;
    configureSolidMesh(seatMesh, 22);
    axisGroup.add(seatMesh);

    // Coaxial helical return spring spanning from moving rear push-cap to fixed seat
    springAnchorX = seatX - seatThick * 0.5;
    const capFaceX0 = -headLength / 2 - rodLength + capThick * 0.1;
    springRestLen = Math.max(0.14, springAnchorX - capFaceX0);

    springObj = spring({
      r: Math.max(rodR * 1.6, r * 0.44),
      length: springRestLen,
      turns: springTurns,
      wireR: Math.max(0.014, Math.min(r * 0.068, springRestLen / (springTurns * 3.8))),
      axis: "x",
      tone: rodTone,
    });
    springObj.name = "pistonPlunger_spring";
    springObj.position.x = springAnchorX - springRestLen * 0.5;
    axisGroup.add(springObj);
  } else {
    // Machined transverse wrist-pin / crank-pin boss at rear of connecting rod
    const pinR = Math.max(rodR * 1.4, r * 0.28);
    const pinLen = Math.max(rodR * 2.2, r * 0.58);
    const pinGeo = new THREE.CylinderGeometry(pinR, pinR, pinLen, 24);
    pinGeo.rotateX(Math.PI / 2);
    const pinMesh = new THREE.Mesh(pinGeo, rodMat);
    pinMesh.name = "pistonPlunger_wristPin";
    pinMesh.position.x = -headLength / 2 - rodLength;
    configureSolidMesh(pinMesh, 22);
    movingGroup.add(pinMesh);
  }

  const setStroke = (offset: number): void => {
    const safeOffset = Number.isFinite(offset) ? offset : 0;
    movingGroup.position.x = safeOffset;
    if (springObj) {
      // Pushing rightward (+offset) compresses spring cleanly between moving cap & fixed seat
      const nextLen = Math.max(springRestLen * 0.22, springRestLen - safeOffset);
      springObj.scale.x = nextLen / springRestLen;
      springObj.position.x = springAnchorX - nextLen * 0.5;
    }
  };

  setStroke(0);

  group.userData.movingGroup = movingGroup;
  group.userData.springGroup = springObj;
  group.userData.setStroke = setStroke;

  return { group, setStroke };
}
