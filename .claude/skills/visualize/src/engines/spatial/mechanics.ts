import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  type MonochromeKey,
  ARCHITECTURAL_EDGE_COLOR,
  createClayMaterial,
  configureSolidMesh,
} from "./materials.ts";
import {
  type SurfaceFinish,
  createSurfaceMaterial,
} from "./surfaces.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 3: shaft & pipe                                                 */
/* -------------------------------------------------------------------------- */

export interface ShaftOptions {
  length: number;
  r: number;
  x0?: number;
  tone?: MonochromeKey;
  collars?: number;
  metalness?: number;
  roughness?: number;
}

/**
 * Sleek turned coaxial drive shaft along the X-axis with beveled collar rings.
 */
export function shaft(opts: ShaftOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "shaft";

  const length = Math.max(1e-3, opts.length);
  const r = Math.max(1e-3, opts.r);
  const x0 = opts.x0 ?? -length / 2;
  const xCenter = x0 + length / 2;

  const mat = createClayMaterial(opts.tone ?? "graphite", {
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.35,
  });

  const barGeo = new THREE.CylinderGeometry(r, r, length, 28);
  barGeo.rotateZ(Math.PI / 2);
  barGeo.translate(xCenter, 0, 0);
  const barMesh = new THREE.Mesh(barGeo, mat);
  barMesh.name = "shaft_core";
  configureSolidMesh(barMesh, 20);
  group.add(barMesh);

  const collarCount = Math.max(0, Math.round(opts.collars ?? 2));
  if (collarCount > 0) {
    const collarR = r * 1.38;
    const collarW = Math.min(length * 0.08, r * 1.4);
    const bevel = collarW * 0.22;
    const profile = [
      new THREE.Vector2(r * 0.98, -collarW / 2),
      new THREE.Vector2(collarR - bevel, -collarW / 2),
      new THREE.Vector2(collarR, -collarW / 2 + bevel),
      new THREE.Vector2(collarR, collarW / 2 - bevel),
      new THREE.Vector2(collarR - bevel, collarW / 2),
      new THREE.Vector2(r * 0.98, collarW / 2),
    ];
    const collarGeo = new THREE.LatheGeometry(profile, 28);
    collarGeo.rotateZ(Math.PI / 2);
    const collarMat = createClayMaterial("clayDark", {
      roughness: 0.48,
      metalness: 0.32,
    });

    for (let i = 0; i < collarCount; i++) {
      const frac =
        collarCount === 1 ? 0.5 : 0.14 + (0.72 * i) / (collarCount - 1);
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.name = `shaft_collar_${i}`;
      collar.position.x = x0 + length * frac;
      configureSolidMesh(collar, 20);
      group.add(collar);
    }
  }

  return group;
}

export interface PipeOptions {
  points: [number, number, number][];
  r: number;
  tone?: MonochromeKey;
  tubularSegments?: number;
  radialSegments?: number;
  metalness?: number;
  roughness?: number;
  flanges?: boolean;
}

/**
 * Smooth 3D TubeGeometry conduit along a Catmull-Rom curve with optional
 * machined end flanges.
 */
export function pipe(opts: PipeOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "pipe";

  if (opts.points.length < 2) {
    throw new Error("pipe() requires at least 2 control points.");
  }

  const r = Math.max(1e-3, opts.r);
  const vecs = opts.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs, false, "catmullrom", 0.35);

  const tubeGeo = new THREE.TubeGeometry(
    curve,
    Math.max(8, opts.tubularSegments ?? 48),
    r,
    Math.max(8, opts.radialSegments ?? 16),
    false,
  );
  const mat = createClayMaterial(opts.tone ?? "clayMid", {
    roughness: opts.roughness ?? 0.52,
    metalness: opts.metalness ?? 0.24,
  });

  const tubeMesh = new THREE.Mesh(tubeGeo, mat);
  tubeMesh.name = "pipe_tube";
  configureSolidMesh(tubeMesh, 28);
  group.add(tubeMesh);

  if (opts.flanges !== false) {
    const flangeGeo = new THREE.CylinderGeometry(r * 1.35, r * 1.35, r * 0.55, 16);
    const flangeMat = createClayMaterial("graphite", {
      roughness: 0.44,
      metalness: 0.34,
    });
    const up = new THREE.Vector3(0, 1, 0);

    for (const [idx, t] of [
      [0, 0],
      [1, 1],
    ] as const) {
      const pt = curve.getPoint(t);
      const tangent = curve.getTangent(t).normalize();
      const flange = new THREE.Mesh(flangeGeo, flangeMat);
      flange.name = `pipe_flange_${idx}`;
      flange.position.copy(pt);
      flange.quaternion.setFromUnitVectors(up, tangent);
      configureSolidMesh(flange, 22);
      group.add(flange);
    }
  }

  return group;
}

/* -------------------------------------------------------------------------- */
/*  Primitive 4: spring                                                       */
/* -------------------------------------------------------------------------- */

export interface SpringOptions {
  r: number;
  length: number;
  turns: number;
  wireR?: number;
  axis?: "x" | "y" | "z";
  tone?: MonochromeKey;
  tubularSegments?: number;
  radialSegments?: number;
}

class HelixCurve extends THREE.Curve<THREE.Vector3> {
  private readonly radius: number;
  private readonly length: number;
  private readonly turns: number;

  constructor(radius: number, length: number, turns: number) {
    super();
    this.radius = radius;
    this.length = length;
    this.turns = turns;
  }

  override getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const angle = t * this.turns * Math.PI * 2;
    const y = (t - 0.5) * this.length;
    const x = Math.cos(angle) * this.radius;
    const z = Math.sin(angle) * this.radius;
    return optionalTarget.set(x, y, z);
  }
}

/**
 * True 3D helical spring constructed via TubeGeometry with spherical wire caps.
 */
export function spring(opts: SpringOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "spring";

  const r = Math.max(1e-3, Number.isFinite(opts.r) ? opts.r : 0.08);
  const length = Math.max(1e-3, Number.isFinite(opts.length) ? opts.length : 0.4);
  const turns = Math.max(1, Number.isFinite(opts.turns) ? opts.turns : 5);
  const wireR =
    Number.isFinite(opts.wireR)
      ? Math.max(1e-3, opts.wireR!)
      : Math.max(1e-3, Math.min(r * 0.16, length / (turns * 3.5)));

  const curve = new HelixCurve(r, length, turns);
  const tubularSegs = Math.max(32, opts.tubularSegments ?? Math.round(turns * 28));
  const radialSegs = Math.max(8, opts.radialSegments ?? 12);

  const geo = new THREE.TubeGeometry(curve, tubularSegs, wireR, radialSegs, false);
  const mat = createClayMaterial(opts.tone ?? "graphite", {
    roughness: 0.42,
    metalness: 0.35,
  });

  const springGroup = new THREE.Group();
  const coilMesh = new THREE.Mesh(geo, mat);
  coilMesh.name = "spring_coil";
  configureSolidMesh(coilMesh, 32);
  springGroup.add(coilMesh);

  // Clean hemispherical end caps
  const capGeo = new THREE.SphereGeometry(wireR, radialSegs, 8);
  for (const [idx, t] of [
    [0, 0],
    [1, 1],
  ] as const) {
    const cap = new THREE.Mesh(capGeo, mat);
    cap.name = `spring_cap_${idx}`;
    cap.position.copy(curve.getPoint(t));
    cap.castShadow = true;
    cap.receiveShadow = true;
    springGroup.add(cap);
  }

  const axis = opts.axis ?? "y";
  if (axis === "x") {
    springGroup.rotation.z = -Math.PI / 2;
  } else if (axis === "z") {
    springGroup.rotation.x = Math.PI / 2;
  }

  group.add(springGroup);
  return group;
}

/* -------------------------------------------------------------------------- */
/*  Primitive 5: gear                                                         */
/* -------------------------------------------------------------------------- */

export interface GearOptions {
  teeth: number;
  module: number;
  thickness: number;
  boreR?: number;
  axis?: "x" | "y" | "z";
  tone?: MonochromeKey;
  bevel?: number;
}

/**
 * Extruded 3D spur gear with involute-style tooth geometry, bevels, central
 * bore hole, and crisp architectural edges.
 */
export function gear(opts: GearOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "gear";

  const teeth = Math.max(6, Math.round(opts.teeth));
  const mod = Math.max(1e-3, opts.module);
  const thickness = Math.max(1e-3, opts.thickness);

  const rPitch = (teeth * mod) / 2;
  const rOut = rPitch + mod * 0.95;
  const rRoot = Math.max(mod * 0.8, rPitch - mod * 1.2);
  const boreR = opts.boreR ?? rRoot * 0.38;

  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    // Involute-style symmetric tooth angular fractions
    const aRootStart = a0;
    const aFlankBotL = a0 + step * 0.16;
    const aPitchL = a0 + step * 0.24;
    const aTipL = a0 + step * 0.31;
    const aTipR = a0 + step * 0.49;
    const aPitchR = a0 + step * 0.56;
    const aFlankBotR = a0 + step * 0.64;
    const aRootEnd = a0 + step * 0.84;

    const pt = (r: number, a: number): [number, number] => [
      Math.cos(a) * r,
      Math.sin(a) * r,
    ];

    const p0 = pt(rRoot, aRootStart);
    if (i === 0) {
      shape.moveTo(p0[0], p0[1]);
    } else {
      shape.lineTo(p0[0], p0[1]);
    }
    const p1 = pt(rRoot, aFlankBotL);
    const p2 = pt(rPitch, aPitchL);
    const p3 = pt(rOut, aTipL);
    const p4 = pt(rOut, aTipR);
    const p5 = pt(rPitch, aPitchR);
    const p6 = pt(rRoot, aFlankBotR);
    const p7 = pt(rRoot, aRootEnd);

    shape.lineTo(p1[0], p1[1]);
    shape.lineTo(p2[0], p2[1]);
    shape.lineTo(p3[0], p3[1]);
    shape.lineTo(p4[0], p4[1]);
    shape.lineTo(p5[0], p5[1]);
    shape.lineTo(p6[0], p6[1]);
    shape.lineTo(p7[0], p7[1]);
  }
  shape.closePath();

  if (boreR > 1e-4 && boreR < rRoot * 0.9) {
    const hole = new THREE.Path();
    hole.absarc(0, 0, boreR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const bevelSize = Math.min(
    opts.bevel ?? Math.min(thickness * 0.12, mod * 0.14),
    thickness * 0.25,
    mod * 0.22,
  );
  const depth = Math.max(1e-4, thickness - bevelSize * 2);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 1e-5,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 16,
  });
  geo.translate(0, 0, -depth / 2);

  const axis = opts.axis ?? "z";
  if (axis === "x") {
    geo.rotateY(Math.PI / 2);
  } else if (axis === "y") {
    geo.rotateX(Math.PI / 2);
  }
  geo.computeVertexNormals();

  const mat = createClayMaterial(opts.tone ?? "clayMid", {
    roughness: 0.52,
    metalness: 0.28,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "gear_body";
  configureSolidMesh(mesh, 18);
  group.add(mesh);

  return group;
}

/* -------------------------------------------------------------------------- */
/*  Primitive 7: baseMount                                                    */
/* -------------------------------------------------------------------------- */

export interface BaseMountOptions {
  y: number;
  radius?: number;
}

/**
 * Invisible ShadowMaterial shadow-catching floor plane + subtle ultra-minimal
 * ground contact ring to anchor floating CAD models in the museum studio.
 */
export function baseMount(opts: BaseMountOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "baseMount";
  group.userData.isBaseMount = true;

  const radius = Math.max(0.5, opts.radius ?? 6);
  const planeSize = radius * 4.5;

  // Whisper-soft directional catch plane (avoids harsh jagged off-screen shadow)
  const shadowGeo = new THREE.PlaneGeometry(planeSize, planeSize);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.ShadowMaterial({
    color: 0x1a1c20,
    opacity: 0.04,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.name = "baseMount_shadowPlane";
  shadowPlane.position.y = opts.y;
  shadowPlane.receiveShadow = true;
  group.add(shadowPlane);

  // Soft studio Gaussian radial contact shadow directly beneath the model
  const contactGeo = new THREE.PlaneGeometry(radius * 2.25, radius * 1.45);
  contactGeo.rotateX(-Math.PI / 2);
  const contactMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x181a1f) },
      uOpacity: { value: 0.2 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r2 = dot(p, p);
        float alpha = exp(-r2 * 3.8) * smoothstep(1.0, 0.15, sqrt(r2)) * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(contactGeo, contactMat);
  contactShadow.name = "baseMount_contactShadow";
  contactShadow.position.y = opts.y + 0.001;
  contactShadow.renderOrder = 1;
  group.add(contactShadow);

  // Subtle architectural ground contact ring
  const ringPts: THREE.Vector3[] = [];
  const ringSegs = 96;
  for (let i = 0; i < ringSegs; i++) {
    const a = (i / ringSegs) * Math.PI * 2;
    ringPts.push(
      new THREE.Vector3(
        Math.cos(a) * radius,
        opts.y + 0.002,
        Math.sin(a) * radius,
      ),
    );
  }
  const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
  const ringMat = new THREE.LineBasicMaterial({
    color: ARCHITECTURAL_EDGE_COLOR,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
  });
  const ring = new THREE.LineLoop(ringGeo, ringMat);
  ring.name = "baseMount_ring";
  group.add(ring);

  group.userData.shadowMaterial = shadowMat;
  group.userData.contactMaterial = contactMat;
  group.userData.ringMaterial = ringMat;
  return group;
}

/* -------------------------------------------------------------------------- */
/*  Primitive 13: boxPlate                                                    */
/* -------------------------------------------------------------------------- */

export interface BoxPlateOptions {
  w: number;
  h: number;
  d: number;
  tone?: MonochromeKey;
  finish?: SurfaceFinish;
  repeat?: [number, number];
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  tintHex?: number;
  lockColor?: boolean;
  /** Physical chamfer/bevel radius. Omit for automatic KeyShot micro-bevel; pass 0 for sharp BoxGeometry. */
  bevel?: number;
  bevelSegments?: number;
  edgeThresholdDeg?: number;
}

/**
 * Crisp architectural solid plate, block, wall, or cap with automatic physical
 * chamfered edges (`RoundedBoxGeometry`), optional procedural PBR finish, and
 * hairline architectural contour lines.
 */
export function boxPlate(opts: BoxPlateOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "boxPlate";

  const w = Math.max(1e-3, opts.w);
  const h = Math.max(1e-3, opts.h);
  const d = Math.max(1e-3, opts.d);
  const minDim = Math.min(w, h, d);
  const rawBevel =
    opts.bevel !== undefined
      ? opts.bevel
      : Math.max(0.0025, Math.min(minDim * 0.095, 0.024));
  const bevelRadius = Math.max(0, Math.min(rawBevel, minDim * 0.42));
  const useBevel = bevelRadius > 0.0005;

  const geo: THREE.BufferGeometry = useBevel
    ? new RoundedBoxGeometry(
        w,
        h,
        d,
        Math.max(1, Math.round(opts.bevelSegments ?? 3)),
        bevelRadius,
      )
    : new THREE.BoxGeometry(w, h, d);

  const needsSurfaceMat =
    opts.finish !== undefined ||
    opts.clearcoat !== undefined ||
    opts.tintHex !== undefined ||
    opts.lockColor !== undefined;

  const mat = needsSurfaceMat
    ? createSurfaceMaterial(opts.tone ?? "clayMid", {
        finish: opts.finish,
        repeat: opts.repeat,
        roughness: opts.roughness,
        metalness: opts.metalness,
        clearcoat: opts.clearcoat,
        clearcoatRoughness: opts.clearcoatRoughness,
        tintHex: opts.tintHex,
        lockColor: opts.lockColor,
      })
    : createClayMaterial(opts.tone ?? "clayMid", {
        roughness: opts.roughness,
        metalness: opts.metalness,
      });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "boxPlate_body";
  configureSolidMesh(mesh, opts.edgeThresholdDeg ?? (useBevel ? 28 : 18));
  group.add(mesh);

  group.userData.plateMesh = mesh;
  group.userData.bevelRadius = useBevel ? bevelRadius : 0;
  return group;
}
