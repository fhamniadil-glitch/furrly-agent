import * as THREE from "three";
import {
  type MonochromeKey,
  addArchitecturalEdges,
} from "./materials.ts";
import {
  type SurfaceFinish,
  createSurfaceMaterial,
} from "./surfaces.ts";

/* -------------------------------------------------------------------------- */
/*  8. curvedRim — Parametric Sweeping Curved Case / Acoustic Grand Rim       */
/* -------------------------------------------------------------------------- */

export interface CurvedRimOptions {
  /** Ordered 2D contour points [x, z] along the rim centerline/outer perimeter. */
  contour: Array<[number, number]>;
  height: number;
  wallThickness?: number;
  y0?: number;
  closed?: boolean;
  subdivisions?: number;
  tone?: MonochromeKey;
  finish?: SurfaceFinish;
  repeat?: [number, number];
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  tintHex?: number;
  lockColor?: boolean;
  edgeThresholdDeg?: number;
  material?: THREE.MeshStandardMaterial;
}

/**
 * Build a smooth, thick-walled, beveled curved rim or enclosure wall extruded
 * vertically along Y from a 2D [x, z] Catmull-Rom contour (ideal for grand piano
 * S-curve cases, speaker cabinets, watches, and rounded architectural cowls).
 */
export function curvedRim(opts: CurvedRimOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "curved_rim";

  const raw = opts.contour;
  if (!raw || raw.length < 3) {
    throw new RangeError("curvedRim requires at least 3 contour points");
  }
  const closed = opts.closed ?? true;
  const height = Math.max(0.02, opts.height);
  const thick = Math.max(0.015, opts.wallThickness ?? 0.08);
  const y0 = opts.y0 ?? 0;
  const subs = Math.max(2, Math.round(opts.subdivisions ?? 6));

  const curvePts = raw.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(curvePts, closed, "centripetal", 0.5);
  const totalSamples = raw.length * subs;
  const nPts = closed ? totalSamples : totalSamples + 1;
  const outerPts2D: THREE.Vector2[] = [];
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < nPts; i++) {
    const t = i / totalSamples;
    const p = curve.getPoint(closed ? t % 1 : t);
    outerPts2D.push(new THREE.Vector2(p.x, p.z));
    cx += p.x;
    cz += p.z;
  }
  cx /= nPts;
  cz /= nPts;

  // Compute centroid-relative signed area for translation-invariant inward normal
  let area2 = 0;
  for (let i = 0; i < nPts; i++) {
    const a = outerPts2D[i]!;
    const b = outerPts2D[(i + 1) % nPts]!;
    if (!closed && i === nPts - 1) break;
    area2 += (a.x - cx) * (b.y - cz) - (b.x - cx) * (a.y - cz);
  }
  const inwardSign = area2 >= 0 ? 1 : -1;

  // Offset inner contour inward by wallThickness
  const innerPts2D: THREE.Vector2[] = [];
  for (let i = 0; i < nPts; i++) {
    const prev = outerPts2D[i === 0 ? (closed ? nPts - 1 : 0) : i - 1]!;
    const next = outerPts2D[i === nPts - 1 ? (closed ? 0 : nPts - 1) : i + 1]!;
    const tx = next.x - prev.x;
    const tz = next.y - prev.y;
    const len = Math.hypot(tx, tz) || 1;
    // Left normal (-tz, tx) scaled by inwardSign
    const nx = (-tz / len) * inwardSign;
    const nz = (tx / len) * inwardSign;
    const cur = outerPts2D[i]!;
    innerPts2D.push(new THREE.Vector2(cur.x + nx * thick, cur.y + nz * thick));
  }

  // Build 2D Shape in (x, -z) plane -> Extrude along +Z -> rotateX(-PI/2) maps shapeY to -Z (so use y = -z!)
  const shape = new THREE.Shape();
  if (closed) {
    shape.moveTo(outerPts2D[0]!.x, -outerPts2D[0]!.y);
    for (let i = 1; i < nPts; i++) {
      shape.lineTo(outerPts2D[i]!.x, -outerPts2D[i]!.y);
    }
    shape.closePath();

    const hole = new THREE.Path();
    hole.moveTo(innerPts2D[0]!.x, -innerPts2D[0]!.y);
    for (let i = nPts - 1; i >= 1; i--) {
      hole.lineTo(innerPts2D[i]!.x, -innerPts2D[i]!.y);
    }
    hole.closePath();
    shape.holes.push(hole);
  } else {
    shape.moveTo(outerPts2D[0]!.x, -outerPts2D[0]!.y);
    for (let i = 1; i < nPts; i++) {
      shape.lineTo(outerPts2D[i]!.x, -outerPts2D[i]!.y);
    }
    for (let i = nPts - 1; i >= 0; i--) {
      shape.lineTo(innerPts2D[i]!.x, -innerPts2D[i]!.y);
    }
    shape.closePath();
  }

  const bevel = Math.min(thick * 0.22, height * 0.08, 0.016);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: bevel > 0.002,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y0, 0);

  const mat =
    opts.material ??
    createSurfaceMaterial(opts.tone ?? "graphite", {
      finish: opts.finish ?? "lacquer",
      repeat: opts.repeat ?? [4, 2],
      roughness: opts.roughness ?? 0.14,
      metalness: opts.metalness ?? 0.12,
      clearcoat: opts.clearcoat ?? 0.92,
      clearcoatRoughness: opts.clearcoatRoughness ?? 0.06,
      tintHex: opts.tintHex,
      lockColor: opts.lockColor,
    });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addArchitecturalEdges(mesh, opts.edgeThresholdDeg ?? 28, { opacity: 0.2 });
  group.add(mesh);
  return group;
}

/* -------------------------------------------------------------------------- */
/*  9. tunedStrings — High-Tension Vibrating Acoustic Strings + Tuning Pins   */
/* -------------------------------------------------------------------------- */

export interface StringSpec {
  from: [number, number, number];
  to: [number, number, number];
  radius?: number;
  copper?: boolean;
}

export interface TunedStringsOptions {
  strings: StringSpec[];
  showPins?: boolean;
  pinHeight?: number;
}

export interface TunedStringsHandle {
  group: THREE.Group;
  update(
    dt: number,
    opts?: {
      activeIndices?: number[];
      amplitude?: number;
      freqHz?: number;
    },
  ): void;
}

/**
 * Render an array of stretched steel/copper-wound acoustic strings with brass
 * tuning pins & bridge agraffes, plus live sinusoidal standing-wave vibration
 * on any struck string indices!
 */
export function tunedStrings(opts: TunedStringsOptions): TunedStringsHandle {
  const group = new THREE.Group();
  group.name = "tuned_strings";
  const specs = opts.strings;
  if (!specs || specs.length === 0) {
    return { group, update: () => {} };
  }

  const steelMat = createSurfaceMaterial("clayLight", {
    finish: "brushed",
    roughness: 0.22,
    metalness: 0.85,
    tintHex: 0xd8dce4,
    lockColor: true,
  });
  const copperMat = createSurfaceMaterial("clayMid", {
    finish: "brushed",
    roughness: 0.26,
    metalness: 0.78,
    tintHex: 0xc87d4b,
    lockColor: true,
  });
  const brassMat = createSurfaceMaterial("clayMid", {
    finish: "brushed",
    roughness: 0.24,
    metalness: 0.82,
    tintHex: 0xd4af37,
    lockColor: true,
  });

  const segsPerString = 20;
  interface StringEntry {
    from: THREE.Vector3;
    to: THREE.Vector3;
    line: THREE.Line;
    mesh: THREE.Mesh;
    baseMid: THREE.Vector3;
    quat: THREE.Quaternion;
    len: number;
    radius: number;
  }
  const entries: StringEntry[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  // Brass tuning pins & bridge pins in single InstancedMesh (1 draw call!)
  const showPins = opts.showPins !== false;
  const pinH = opts.pinHeight ?? 0.085;
  const pinGeo = new THREE.CylinderGeometry(0.011, 0.013, pinH, 8);
  const pinInst = showPins
    ? new THREE.InstancedMesh(pinGeo, brassMat, specs.length * 2)
    : null;
  const dummy = new THREE.Object3D();

  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 6);

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const v0 = new THREE.Vector3(...s.from);
    const v1 = new THREE.Vector3(...s.to);
    const dir = v1.clone().sub(v0);
    const len = Math.max(0.02, dir.length());
    const mid = v0.clone().addScaledVector(dir, 0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      up,
      dir.clone().divideScalar(len),
    );
    const rad = s.radius ?? (s.copper ? 0.01 : 0.006);

    // Solid metallic string cylinder (visible when resting)
    const mesh = new THREE.Mesh(unitCyl, s.copper ? copperMat : steelMat);
    mesh.position.copy(mid);
    mesh.quaternion.copy(quat);
    mesh.scale.set(rad, len, rad);
    mesh.castShadow = true;
    group.add(mesh);

    // Standing-wave vibrating highlight line (visible & glowing softly when struck!)
    const pts = new Float32Array((segsPerString + 1) * 3);
    for (let k = 0; k <= segsPerString; k++) {
      const f = k / segsPerString;
      pts[k * 3] = v0.x + (v1.x - v0.x) * f;
      pts[k * 3 + 1] = v0.y + (v1.y - v0.y) * f;
      pts[k * 3 + 2] = v0.z + (v1.z - v0.z) * f;
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: s.copper ? 0xf59e0b : 0x38bdf8,
      transparent: true,
      opacity: 0.0,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    group.add(line);

    entries.push({
      from: v0,
      to: v1,
      line,
      mesh,
      baseMid: mid,
      quat,
      len,
      radius: rad,
    });

    if (pinInst) {
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(v0.x, v0.y - pinH * 0.25, v0.z);
      dummy.updateMatrix();
      pinInst.setMatrixAt(i * 2, dummy.matrix);
      dummy.position.set(v1.x, v1.y - pinH * 0.25, v1.z);
      dummy.updateMatrix();
      pinInst.setMatrixAt(i * 2 + 1, dummy.matrix);
    }
  }
  if (pinInst) {
    pinInst.instanceMatrix.needsUpdate = true;
    pinInst.castShadow = true;
    group.add(pinInst);
  }

  let phase = 0;

  const update = (
    dt: number,
    uOpts: {
      activeIndices?: number[];
      amplitude?: number;
      freqHz?: number;
    } = {},
  ): void => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016;
    const amp = Math.max(0, uOpts.amplitude ?? 0);
    const activeSet = new Set(uOpts.activeIndices ?? []);
    // Visualized standing-wave beat frequency (scaled to readable 24–55 rad/s)
    const omega = 28 + Math.min(32, (uOpts.freqHz ?? 440) * 0.04);
    phase += safeDt * omega;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      const isAct = amp > 0.001 && activeSet.has(i);
      const lMat = e.line.material as THREE.LineBasicMaterial;
      if (!isAct) {
        lMat.opacity = 0;
        e.mesh.position.copy(e.baseMid);
        continue;
      }
      lMat.opacity = Math.min(0.95, 0.35 + amp * 12);
      const attr = e.line.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let k = 0; k <= segsPerString; k++) {
        const f = k / segsPerString;
        // Fundamental + 2nd harmonic standing wave (pinned at nodes f=0 and f=1!)
        const disp =
          Math.sin(Math.PI * f) * Math.sin(phase + i * 0.7) * amp +
          0.32 * Math.sin(2 * Math.PI * f) * Math.sin(phase * 2.0 + i) * amp;
        attr.setXYZ(
          k,
          e.from.x + (e.to.x - e.from.x) * f,
          e.from.y + (e.to.y - e.from.y) * f + disp,
          e.from.z + (e.to.z - e.from.z) * f + disp * 0.45,
        );
      }
      attr.needsUpdate = true;
      // Subtle rapid shimmer on the metallic string cylinder itself
      e.mesh.position.set(
        e.baseMid.x,
        e.baseMid.y + Math.sin(phase + i) * amp * 0.35,
        e.baseMid.z,
      );
    }
  };

  return { group, update };
}
