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
/*  3. loftedShell — Multi-Station Smooth Compound CAD Shell + Cutaway        */
/* -------------------------------------------------------------------------- */

export interface LoftStation {
  /** Longitudinal coordinate along X. */
  x: number;
  /** Ordered cross-section points [y, z] (same count at every station). */
  points: Array<[number, number]>;
}

export interface LoftedShellOptions {
  stations: LoftStation[];
  /** Number of Catmull-Rom interpolation subdivisions per span (default 4). */
  subdivisions?: number;
  /** Whether cross-section loops wrap around (default false = open cutaway arc). */
  closed?: boolean;
  /** Wall thickness along inward normal (default 0.04; 0 = thin single-sided skin). */
  wallThickness?: number;
  /** Cap front and rear ends (default true). */
  capEnds?: boolean;
  tone?: MonochromeKey;
  finish?: SurfaceFinish;
  repeat?: [number, number];
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  glass?: boolean;
  tintHex?: number;
  opacity?: number;
  edgeThresholdDeg?: number;
  /** Optional custom material override. */
  material?: THREE.MeshStandardMaterial;
}

function catmullRom1D(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Build a smooth, watertight, thick-walled multi-station lofted CAD surface
 * along X using Catmull-Rom longitudinal interpolation. Supports both closed
 * fuselages/monocoques and open cutaway shells with closed longitudinal edges.
 */
export function buildLoftedShellGeometry(
  opts: LoftedShellOptions,
): THREE.BufferGeometry {
  const raw = opts.stations;
  if (!raw || raw.length < 2) {
    throw new RangeError("loftedShell requires at least 2 stations");
  }
  const ringCount = raw[0]!.points.length;
  if (ringCount < 2) {
    throw new RangeError("loftedShell requires at least 2 points per station");
  }
  for (let i = 1; i < raw.length; i++) {
    if (raw[i]!.points.length !== ringCount) {
      throw new RangeError(
        `loftedShell station ${i} has ${raw[i]!.points.length} points; expected ${ringCount}`,
      );
    }
  }

  const closed = Boolean(opts.closed);
  const subs = Math.max(1, Math.round(opts.subdivisions ?? 4));
  const thickness = Math.max(0, opts.wallThickness ?? 0.04);
  const capEnds = opts.capEnds ?? true;

  // 1. Subdivide longitudinally via Catmull-Rom spline for glass-smooth flow
  const rings: Array<{ x: number; pts: Array<[number, number]> }> = [];
  const nRaw = raw.length;
  for (let i = 0; i < nRaw - 1; i++) {
    const s0 = raw[Math.max(0, i - 1)]!;
    const s1 = raw[i]!;
    const s2 = raw[i + 1]!;
    const s3 = raw[Math.min(nRaw - 1, i + 2)]!;
    const steps = i === nRaw - 2 ? subs : subs - 1;
    for (let k = 0; k <= steps; k++) {
      const t = k / subs;
      const x = s1.x + (s2.x - s1.x) * t;
      const pts: Array<[number, number]> = [];
      for (let j = 0; j < ringCount; j++) {
        const y = catmullRom1D(
          s0.points[j]![0],
          s1.points[j]![0],
          s2.points[j]![0],
          s3.points[j]![0],
          t,
        );
        const z = catmullRom1D(
          s0.points[j]![1],
          s1.points[j]![1],
          s2.points[j]![1],
          s3.points[j]![1],
          t,
        );
        pts.push([y, z]);
      }
      rings.push({ x, pts });
    }
  }

  const nRings = rings.length;
  const cols = closed ? ringCount + 1 : ringCount;
  const xMin = rings[0]!.x;
  const xSpan = Math.max(1e-4, rings[nRings - 1]!.x - xMin);

  // Compute approximate centroid per ring to guarantee outward-facing normals
  const outerPos: THREE.Vector3[][] = [];
  const outerNorm: THREE.Vector3[][] = [];
  for (let r = 0; r < nRings; r++) {
    const ring = rings[r]!;
    const row: THREE.Vector3[] = [];
    for (let c = 0; c < cols; c++) {
      const p = ring.pts[c % ringCount]!;
      row.push(new THREE.Vector3(ring.x, p[0], p[1]));
    }
    outerPos.push(row);
  }

  // Compute smooth surface normals via central differences
  for (let r = 0; r < nRings; r++) {
    const rowN: THREE.Vector3[] = [];
    const rPrev = Math.max(0, r - 1);
    const rNext = Math.min(nRings - 1, r + 1);
    for (let c = 0; c < cols; c++) {
      const cPrev = closed
        ? (c - 1 + ringCount) % ringCount
        : Math.max(0, c - 1);
      const cNext = closed
        ? (c + 1) % ringCount
        : Math.min(cols - 1, c + 1);
      const dU = outerPos[rNext]![c]!.clone().sub(outerPos[rPrev]![c]!);
      const dV = outerPos[r]![cNext]!.clone().sub(outerPos[r]![cPrev]!);
      const n = new THREE.Vector3().crossVectors(dV, dU);
      if (n.lengthSq() < 1e-10) n.set(0, 1, 0);
      else n.normalize();
      rowN.push(n);
    }
    outerNorm.push(rowN);
  }

  // Verify average normal points away from ring centroids; flip winding if inverted
  let outwardDot = 0;
  for (let r = 0; r < nRings; r++) {
    let cy = 0;
    let cz = 0;
    for (let c = 0; c < ringCount; c++) {
      cy += outerPos[r]![c]!.y;
      cz += outerPos[r]![c]!.z;
    }
    cy /= ringCount;
    cz /= ringCount;
    for (let c = 0; c < ringCount; c++) {
      const p = outerPos[r]![c]!;
      const n = outerNorm[r]![c]!;
      outwardDot += (p.y - cy) * n.y + (p.z - cz) * n.z;
    }
  }
  const flipOuter = outwardDot < 0;
  if (flipOuter) {
    for (let r = 0; r < nRings; r++) {
      for (let c = 0; c < cols; c++) {
        outerNorm[r]![c]!.negate();
      }
    }
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushV = (v: THREE.Vector3, u: number, w: number): number => {
    const id = positions.length / 3;
    positions.push(v.x, v.y, v.z);
    uvs.push(u, w);
    return id;
  };

  const pushQuad = (
    a: number,
    b: number,
    c: number,
    d: number,
    flip = false,
  ): void => {
    if (flip) {
      indices.push(a, d, b, b, d, c);
    } else {
      indices.push(a, b, d, b, c, d);
    }
  };

  // Outer surface
  const outerGrid: number[][] = [];
  for (let r = 0; r < nRings; r++) {
    const u = (rings[r]!.x - xMin) / xSpan;
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      const w = c / Math.max(1, cols - 1);
      row.push(pushV(outerPos[r]![c]!, u, w));
    }
    outerGrid.push(row);
  }
  for (let r = 0; r < nRings - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      pushQuad(
        outerGrid[r]![c]!,
        outerGrid[r + 1]![c]!,
        outerGrid[r + 1]![c + 1]!,
        outerGrid[r]![c + 1]!,
        !flipOuter,
      );
    }
  }

  // Thick inner shell + closed longitudinal rims + end caps
  if (thickness > 1e-4) {
    const innerPos: THREE.Vector3[][] = [];
    const innerGrid: number[][] = [];
    for (let r = 0; r < nRings; r++) {
      const u = (rings[r]!.x - xMin) / xSpan;
      const pRow: THREE.Vector3[] = [];
      const iRow: number[] = [];
      for (let c = 0; c < cols; c++) {
        const p = outerPos[r]![c]!
          .clone()
          .addScaledVector(outerNorm[r]![c]!, -thickness);
        pRow.push(p);
        iRow.push(pushV(p, u, c / Math.max(1, cols - 1)));
      }
      innerPos.push(pRow);
      innerGrid.push(iRow);
    }

    // Inner wall (opposite winding)
    for (let r = 0; r < nRings - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        pushQuad(
          innerGrid[r]![c]!,
          innerGrid[r + 1]![c]!,
          innerGrid[r + 1]![c + 1]!,
          innerGrid[r]![c + 1]!,
          flipOuter,
        );
      }
    }

    // Close longitudinal cutaway rims when open (c = 0 and c = cols - 1)
    if (!closed) {
      for (const edgeCol of [0, cols - 1]) {
        const isFirst = edgeCol === 0;
        const rimOut: number[] = [];
        const rimIn: number[] = [];
        for (let r = 0; r < nRings; r++) {
          const u = (rings[r]!.x - xMin) / xSpan;
          rimOut.push(pushV(outerPos[r]![edgeCol]!, u, 0));
          rimIn.push(pushV(innerPos[r]![edgeCol]!, u, 1));
        }
        for (let r = 0; r < nRings - 1; r++) {
          pushQuad(
            rimOut[r]!,
            rimOut[r + 1]!,
            rimIn[r + 1]!,
            rimIn[r]!,
            isFirst ? flipOuter : !flipOuter,
          );
        }
      }
    }

    // Close front & rear annular end rims
    if (capEnds) {
      for (const endIdx of [0, nRings - 1]) {
        const isStart = endIdx === 0;
        const capOut: number[] = [];
        const capIn: number[] = [];
        for (let c = 0; c < cols; c++) {
          const w = c / Math.max(1, cols - 1);
          capOut.push(pushV(outerPos[endIdx]![c]!, 0, w));
          capIn.push(pushV(innerPos[endIdx]![c]!, 1, w));
        }
        for (let c = 0; c < cols - 1; c++) {
          pushQuad(
            capOut[c]!,
            capOut[c + 1]!,
            capIn[c + 1]!,
            capIn[c]!,
            isStart ? !flipOuter : flipOuter,
          );
        }
      }
    }
  } else if (capEnds && closed) {
    // Solid end-cap fans for closed zero-thickness bodies (e.g., canopies/pods)
    for (const endIdx of [0, nRings - 1]) {
      const isStart = endIdx === 0;
      let cy = 0;
      let cz = 0;
      for (let c = 0; c < ringCount; c++) {
        cy += outerPos[endIdx]![c]!.y;
        cz += outerPos[endIdx]![c]!.z;
      }
      const centerIdx = pushV(
        new THREE.Vector3(rings[endIdx]!.x, cy / ringCount, cz / ringCount),
        0.5,
        0.5,
      );
      const ringVerts: number[] = [];
      for (let c = 0; c < cols; c++) {
        ringVerts.push(pushV(outerPos[endIdx]![c]!, 0, c / ringCount));
      }
      for (let c = 0; c < ringCount; c++) {
        if (isStart ? !flipOuter : flipOuter) {
          indices.push(centerIdx, ringVerts[c + 1]!, ringVerts[c]!);
        } else {
          indices.push(centerIdx, ringVerts[c]!, ringVerts[c + 1]!);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a smooth multi-station lofted 3D CAD shell mesh with optional
 * clearcoat/carbon/glass finish and crisp architectural crease lines.
 */
export function loftedShell(opts: LoftedShellOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "lofted_shell";

  const geo = buildLoftedShellGeometry(opts);
  const mat =
    opts.material ??
    createSurfaceMaterial(opts.tone ?? "clayLight", {
      finish: opts.finish,
      repeat: opts.repeat,
      roughness: opts.roughness,
      metalness: opts.metalness,
      clearcoat: opts.clearcoat,
      clearcoatRoughness: opts.clearcoatRoughness,
      glass: opts.glass,
      tintHex: opts.tintHex,
      opacity: opts.opacity,
      side: (opts.wallThickness ?? 0.04) <= 1e-4 ? THREE.DoubleSide : THREE.FrontSide,
    });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = !opts.glass;
  mesh.receiveShadow = !opts.glass;
  addArchitecturalEdges(mesh, opts.edgeThresholdDeg ?? 22);
  group.add(mesh);
  return group;
}

/* -------------------------------------------------------------------------- */
/*  4. airfoilWing — Analytical NACA 4-Digit Swept/Tapered Wing or Spoiler    */
/* -------------------------------------------------------------------------- */

export interface AirfoilWingOptions {
  /** Span along Z (from z = 0 to z = span, or symmetric if centered: true). */
  span: number;
  rootChord: number;
  tipChord?: number;
  /** NACA 4-digit code (e.g. "2412" cambered wing, "0012" symmetric fin). */
  naca?: string;
  /** Sweep back along +X at tip (default 0). */
  sweep?: number;
  /** Dihedral rise along +Y at tip (default 0). */
  dihedral?: number;
  /** Tip geometric washout twist in degrees (default 0). */
  twistDeg?: number;
  /** Center span across [-span/2, +span/2] (default true). */
  centered?: boolean;
  /** Chordwise resolution per surface (default 14). */
  chordSegments?: number;
  tone?: MonochromeKey;
  finish?: SurfaceFinish;
  clearcoat?: number;
  roughness?: number;
  metalness?: number;
  edgeThresholdDeg?: number;
}

function sampleNaca4(naca: string, samplesPerSide: number): Array<[number, number]> {
  const clean = /^\d{4}$/.test(naca) ? naca : "2412";
  const m = Number(clean[0]) / 100;
  const p = Number(clean[1]) / 10;
  const t = Number(clean.slice(2)) / 100;

  const upper: Array<[number, number]> = [];
  const lower: Array<[number, number]> = [];

  for (let i = 0; i <= samplesPerSide; i++) {
    // Cosine spacing concentrates detail at the curved leading edge
    const beta = (i / samplesPerSide) * Math.PI;
    const xc = 0.5 * (1 - Math.cos(beta));
    const yt =
      5 *
      t *
      (0.2969 * Math.sqrt(xc) -
        0.126 * xc -
        0.3516 * xc * xc +
        0.2843 * xc * xc * xc -
        0.1036 * xc * xc * xc * xc);

    let yc = 0;
    let dyc = 0;
    if (m > 0 && p > 0) {
      if (xc < p) {
        yc = (m / (p * p)) * (2 * p * xc - xc * xc);
        dyc = ((2 * m) / (p * p)) * (p - xc);
      } else {
        yc = (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * xc - xc * xc);
        dyc = ((2 * m) / ((1 - p) * (1 - p))) * (p - xc);
      }
    }
    const theta = Math.atan(dyc);
    upper.push([xc - yt * Math.sin(theta), yc + yt * Math.cos(theta)]);
    lower.push([xc + yt * Math.sin(theta), yc - yt * Math.cos(theta)]);
  }

  // Closed CCW perimeter: trailing -> upper -> leading -> lower -> trailing
  const loop: Array<[number, number]> = [];
  for (let i = samplesPerSide; i >= 0; i--) loop.push(upper[i]!);
  for (let i = 1; i < samplesPerSide; i++) loop.push(lower[i]!);
  return loop;
}

/**
 * Create a solid analytical NACA 4-digit swept, tapered, twisted wing, fin,
 * canard, or active rear spoiler oriented with chord along +X and span along Z.
 */
export function airfoilWing(opts: AirfoilWingOptions): THREE.Group {
  const span = Math.max(0.05, opts.span);
  const rootC = Math.max(0.04, opts.rootChord);
  const tipC = Math.max(0.02, opts.tipChord ?? rootC);
  const sweep = opts.sweep ?? 0;
  const dihedral = opts.dihedral ?? 0;
  const twistRad = ((opts.twistDeg ?? 0) * Math.PI) / 180;
  const centered = opts.centered ?? true;
  const segs = Math.max(6, Math.round(opts.chordSegments ?? 12));
  const unitAirfoil = sampleNaca4(opts.naca ?? "2412", segs);

  const zStart = centered ? -span * 0.5 : 0;
  const zEnd = centered ? span * 0.5 : span;
  const zStops = centered ? [zStart, 0, zEnd] : [zStart, zEnd];

  // Build loft along Z by temporarily lofting along X then rotating -90 deg Y
  const stations: LoftStation[] = zStops.map((zVal) => {
    const frac = centered ? Math.abs(zVal) / (span * 0.5) : zVal / span;
    const chord = rootC + (tipC - rootC) * frac;
    const dx = sweep * frac;
    const dy = dihedral * frac;
    const tw = twistRad * frac;
    const ct = Math.cos(tw);
    const st = Math.sin(tw);
    const pts: Array<[number, number]> = unitAirfoil.map(([ux, uy]) => {
      const cx = (ux - 0.25) * chord;
      const cy = uy * chord;
      const rx = cx * ct + cy * st + dx;
      const ry = -cx * st + cy * ct + dy;
      return [ry, -rx];
    });
    return { x: zVal, points: pts };
  });

  const group = new THREE.Group();
  group.name = "airfoil_wing";

  const geo = buildLoftedShellGeometry({
    stations,
    subdivisions: 2,
    closed: true,
    wallThickness: 0,
    capEnds: true,
  });
  geo.rotateY(Math.PI / 2);

  const mat = createSurfaceMaterial(opts.tone ?? "clayLight", {
    finish: opts.finish,
    clearcoat: opts.clearcoat,
    roughness: opts.roughness ?? 0.52,
    metalness: opts.metalness ?? 0.18,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addArchitecturalEdges(mesh, opts.edgeThresholdDeg ?? 24);
  group.add(mesh);
  return group;
}

/**
 * Turn a closed outline half way round the x axis, and close the cut at z = 0.
 * Each point is [along, radius]. Use it for speakers, bells, nozzles and lenses.
 */
export function cutRevolve(outline: [number, number][], segments = 48): THREE.BufferGeometry {
  const ring = [...outline, outline[0]!], position: number[] = [], index: number[] = [];
  // Each edge keeps its own points, so corners stay sharp.
  for (let e = 0; e < outline.length; e++) {
    const first = position.length / 3;
    for (let s = 0; s <= segments; s++) {
      const a = Math.PI * (s / segments);
      for (const [x, r] of [ring[e]!, ring[e + 1]!]) position.push(x, r * Math.cos(a), -r * Math.sin(a));
    }
    for (let s = 0; s < segments; s++) { const k = first + s * 2; index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const flat = outline.map(([x, r]) => new THREE.Vector2(x, r)), faces = THREE.ShapeUtils.triangulateShape(flat, []);
  for (const side of [1, -1]) {
    const first = position.length / 3;
    for (const p of flat) position.push(p.x, p.y * side, 0);
    for (const f of faces) index.push(first + f[0]!, first + f[1]!, first + f[2]!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
