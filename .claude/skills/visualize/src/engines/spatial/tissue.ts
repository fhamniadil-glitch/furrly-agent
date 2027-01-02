import * as THREE from "three";
import { triTable } from "three/examples/jsm/objects/MarchingCubes.js";

/* -------------------------------------------------------------------------- */
/*  Tissue: organic solids from distance fields, cut open at z = 0            */
/* -------------------------------------------------------------------------- */

/** Signed distance to a shape. Negative inside. */
export type Field = (x: number, y: number, z: number) => number;
type Vec3 = [number, number, number];
/** Adds a displacement for the point p to out. */
export type Displace = (p: Vec3, out: Vec3) => void;

export function ellipsoidField(center: Vec3, radii: Vec3, tiltDeg = 0): Field {
  const c = Math.cos((tiltDeg * Math.PI) / 180), s = Math.sin((tiltDeg * Math.PI) / 180);
  const [a, b, d] = radii;
  return (x, y, z) => {
    const dx = x - center[0], dy = y - center[1], dz = z - center[2];
    const u = (dx * c + dy * s) / a, v = (-dx * s + dy * c) / b, w = dz / d;
    const k0 = Math.hypot(u, v, w);
    if (k0 < 1e-6) return -Math.min(a, b, d);
    return (k0 * (k0 - 1)) / Math.hypot(u / a, v / b, w / d);
  };
}

/** A tube through points of [x, y, z, radius]. */
export function tubeField(points: [number, number, number, number][], grow = 0): Field {
  return (x, y, z) => {
    let best = Infinity;
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i];
      const bx = q![0] - p![0], by = q![1] - p![1], bz = q![2] - p![2];
      const t = Math.max(0, Math.min(1, ((x - p![0]) * bx + (y - p![1]) * by + (z - p![2]) * bz) / (bx * bx + by * by + bz * bz || 1)));
      const d = Math.hypot(x - p![0] - bx * t, y - p![1] - by * t, z - p![2] - bz * t) - (p![3] + (q![3] - p![3]) * t) - grow;
      if (d < best) best = d;
    }
    return best;
  };
}

/** Union whose seam is rounded over the distance k. */
export function blendFields(k: number, ...fields: Field[]): Field {
  return (x, y, z) => {
    let d = fields[0]!(x, y, z);
    for (let i = 1; i < fields.length; i++) {
      const e = fields[i]!(x, y, z), h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  };
}
export const grown = (field: Field, by: number): Field => (x, y, z) => field(x, y, z) - by;
export const without = (field: Field, hole: Field, k = 0): Field => (x, y, z) => {
  const d = field(x, y, z), e = -hole(x, y, z);
  if (k <= 0) return Math.max(d, e);
  const h = Math.max(k - Math.abs(d - e), 0) / k;
  return Math.max(d, e) + h * h * k * 0.25;
};

/**
 * Shrink an ellipsoid of blood and move the tissue around it as real muscle
 * moves: the hollow scales by `to`, and the wall keeps its own volume, so it
 * thickens as the hollow shrinks.
 */
export function squeezeAround(center: Vec3, radii: Vec3, tiltDeg: number, to: number, reach?: (p: Vec3) => number): Displace {
  const c = Math.cos((tiltDeg * Math.PI) / 180), s = Math.sin((tiltDeg * Math.PI) / 180), lost = 1 - to ** 3;
  return (p, out) => {
    const dx = p[0] - center[0], dy = p[1] - center[1], dz = p[2] - center[2];
    const r = Math.hypot((dx * c + dy * s) / radii[0], (-dx * s + dy * c) / radii[1], dz / radii[2]);
    if (r < 1e-6) return;
    const k = ((r < 1 ? r * to : Math.cbrt(Math.max(to ** 3, r ** 3 - lost))) / r - 1) * (reach ? reach(p) : 1);
    out[0] += dx * k; out[1] += dy * k; out[2] += dz * k;
  };
}

/**
 * How much of a hollow is left at each weight of a morph, measured from the
 * shape itself. Returns the weight that leaves a given share of its volume.
 */
export function weightForVolume(hollow: Field, displace: Displace, min: Vec3, max: Vec3, step = 0.12): (share: number) => number {
  const h = 1e-3, sum = [0, 0, 0, 0];
  for (let x = min[0]; x < max[0]; x += step) for (let y = min[1]; y < max[1]; y += step) for (let z = min[2]; z < max[2]; z += step) {
    if (hollow(x, y, z) > 0) continue;
    // Volume scales by det(I + wG), a cubic in w, where G is the gradient of the displacement.
    const g: number[][] = [0, 1, 2].map((axis) => {
      const a: Vec3 = [x, y, z], b: Vec3 = [x, y, z], da: Vec3 = [0, 0, 0], db: Vec3 = [0, 0, 0];
      a[axis]! -= h; b[axis]! += h;
      displace(a, da); displace(b, db);
      return db.map((v, i) => (v - da[i]!) / (2 * h));
    });
    const [a, b, c] = g;
    sum[0]! += 1;
    sum[1]! += a![0]! + b![1]! + c![2]!;
    sum[2]! += a![0]! * b![1]! - a![1]! * b![0]! + a![0]! * c![2]! - a![2]! * c![0]! + b![1]! * c![2]! - b![2]! * c![1]!;
    sum[3]! += a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) - a![1]! * (b![0]! * c![2]! - b![2]! * c![0]!) + a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!);
  }
  const share = (w: number) => (sum[0]! + w * (sum[1]! + w * (sum[2]! + w * sum[3]!))) / sum[0]!;
  return (wanted) => {
    let low = -1.2, high = 1.2;
    for (let i = 0; i < 30; i++) { const mid = (low + high) / 2; if (share(mid) > wanted) low = mid; else high = mid; }
    return (low + high) / 2;
  };
}

export interface TissueOptions {
  solid: Field;
  hollow: Field;
  min: [number, number, number];
  /** The solid is cut at z = 0, so only the part behind it is built. */
  max: [number, number];
  cell?: number;
  /** Each triangle goes to the region with the smallest distance. */
  regions: { id: string; near: Field; color?: number }[];
  /** Distance over which neighbouring region colours fade into each other. */
  fade?: number;
  /** One morph target each, in this order. */
  morphs?: Displace[];
  /** Moves the finished shape, for example to lift the cut plane locally. */
  warp?: (p: Vec3) => void;
}
export interface TissuePiece { wall: THREE.BufferGeometry; face: THREE.BufferGeometry }

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];

/** Build the walls and the flat cut face of a hollow solid, split by region. */
export function buildTissue(o: TissueOptions): Record<string, TissuePiece> {
  const size = o.cell ?? 0.06, block = 5;
  const nx = Math.ceil((o.max[0] - o.min[0]) / size), ny = Math.ceil((o.max[1] - o.min[1]) / size), nz = Math.ceil(-o.min[2] / size);
  const field: Field = (x, y, z) => Math.max(o.solid(x, y, z), -o.hollow(x, y, z));
  const X = (i: number) => o.min[0] + i * size, Y = (j: number) => o.min[1] + j * size, Z = (k: number) => (k - nz) * size;
  const sx = nx + 1, sy = ny + 1, values = new Float32Array(sx * sy * (nz + 1)).fill(NaN);
  const at = (i: number, j: number, k: number) => {
    const n = i + sx * (j + sy * k);
    return Number.isNaN(values[n]) ? (values[n] = field(X(i), Y(j), Z(k)) || 1e-9) : values[n]!;
  };

  const wall = { points: [] as number[], tris: [] as number[] }, face = { points: [] as number[], tris: [] as number[] };
  const welded = new Map<number, number>();
  const cross = (i0: number, j0: number, k0: number, i1: number, j1: number, k1: number, to: typeof wall, map: Map<number, number>) => {
    const a = i0 + sx * (j0 + sy * k0), b = i1 + sx * (j1 + sy * k1), lo = Math.min(a, b);
    const key = lo * 4 + (i0 !== i1 ? 0 : j0 !== j1 ? 1 : 2), known = map.get(key);
    if (known !== undefined) return known;
    const d0 = at(i0, j0, k0), d1 = at(i1, j1, k1), t = d0 / (d0 - d1);
    to.points.push(X(i0 + (i1 - i0) * t), Y(j0 + (j1 - j0) * t), Z(k0 + (k1 - k0) * t));
    map.set(key, to.points.length / 3 - 1);
    return to.points.length / 3 - 1;
  };

  const far = Math.sqrt(3) * block * size * 0.5 * 1.35;
  for (let K = 0; K < nz; K += block) for (let J = 0; J < ny; J += block) for (let I = 0; I < nx; I += block) {
    const h = block / 2;
    if (Math.abs(field(X(I + h), Y(J + h), Z(K + h))) > far) continue;
    for (let k = K; k < Math.min(nz, K + block); k++) for (let j = J; j < Math.min(ny, J + block); j++) for (let i = I; i < Math.min(nx, I + block); i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) if (at(i + CORNERS[c]![0]!, j + CORNERS[c]![1]!, k + CORNERS[c]![2]!) < 0) mask |= 1 << c;
      if (mask === 0 || mask === 255) continue;
      for (let e = mask * 16; triTable[e] !== -1; e += 3) {
        const ids = [0, 1, 2].map((v) => {
          const [a, b] = EDGES[triTable[e + v]!]!, p = CORNERS[a!]!, q = CORNERS[b!]!;
          return cross(i + p[0]!, j + p[1]!, k + p[2]!, i + q[0]!, j + q[1]!, k + q[2]!, wall, welded);
        });
        if (ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2]) wall.tris.push(...ids);
      }
    }
  }

  // The cut face, from the same grid values, so it meets the walls exactly.
  const corners = new Map<number, number>(), rims = new Map<number, number>();
  const corner = (i: number, j: number) => {
    const n = i + sx * j, known = corners.get(n);
    if (known !== undefined) return known;
    face.points.push(X(i), Y(j), 0);
    corners.set(n, face.points.length / 3 - 1);
    return face.points.length / 3 - 1;
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const ring: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], polygon: number[] = [];
    for (let c = 0; c < 4; c++) {
      const [a, b] = ring[c]!, [p, q] = ring[(c + 1) % 4]!, here = at(a, b, nz) < 0, next = at(p, q, nz) < 0;
      if (here) polygon.push(corner(a, b));
      if (here !== next) polygon.push(cross(a, b, nz, p, q, nz, face, rims));
    }
    for (let v = 2; v < polygon.length; v++) face.tris.push(polygon[0]!, polygon[v - 1]!, polygon[v]!);
  }

  const wallOwner = divide(wall, o.regions.map((r) => r.near)), faceOwner = divide(face, o.regions.map((r) => r.near));
  const wallAll = finish(wall, o), faceAll = finish(face, o);
  const out: Record<string, TissuePiece> = {};
  const split = (g: THREE.BufferGeometry, owner: number[]) => {
    const lists: number[][] = o.regions.map(() => []);
    for (let t = 0; t < g.index!.count / 3; t++) lists[owner[t]!]!.push(g.index!.getX(t * 3), g.index!.getX(t * 3 + 1), g.index!.getX(t * 3 + 2));
    return lists.map((list) => compact(g, list));
  };
  const paint = (g: THREE.BufferGeometry, source: number[]) => {
    if (o.regions.some((r) => r.color === undefined)) return;
    const palette = o.regions.map((r) => new THREE.Color(r.color)), colors = new Float32Array(source.length), fade = o.fade ?? 0.25;
    for (let i = 0; i < source.length; i += 3) {
      const near = o.regions.map((r) => r.near(source[i]!, source[i + 1]!, source[i + 2]!)), least = Math.min(...near);
      let total = 0;
      near.forEach((d, r) => {
        const w = Math.max(0, 1 - (d - least) / fade) ** 2;
        total += w;
        colors[i]! += palette[r]!.r * w; colors[i + 1]! += palette[r]!.g * w; colors[i + 2]! += palette[r]!.b * w;
      });
      for (let a = 0; a < 3; a++) colors[i + a]! /= total;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  };
  paint(wallAll, wall.points);
  paint(faceAll, face.points);
  const walls = split(wallAll, wallOwner), faces = split(faceAll, faceOwner);
  o.regions.forEach((r, i) => { out[r.id] = { wall: walls[i]!, face: faces[i]! }; });
  return out;
}

// Give each triangle to its nearest region. A triangle on a border is cut along
// it, so neighbouring regions meet in a smooth line and not a ragged one.
function divide(mesh: { points: number[]; tris: number[] }, near: Field[]): number[] {
  const { points, tris } = mesh, count = points.length / 3, far: number[][] = [], own: number[] = [], made = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const d = near.map((f) => f(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!));
    far.push(d);
    own.push(d.indexOf(Math.min(...d)));
  }
  const out: number[] = [], owner: number[] = [];
  const cut = (p: number, q: number, a: number, b: number) => {
    const key = p < q ? `${p} ${q}` : `${q} ${p}`, known = made.get(key);
    if (known !== undefined) return known;
    const fp = far[p]![a]! - far[p]![b]!, fq = far[q]![a]! - far[q]![b]!, t = Math.max(0.02, Math.min(0.98, fp / (fp - fq)));
    for (let k = 0; k < 3; k++) points.push(points[p * 3 + k]! + (points[q * 3 + k]! - points[p * 3 + k]!) * t);
    made.set(key, points.length / 3 - 1);
    return points.length / 3 - 1;
  };
  for (let t = 0; t < tris.length; t += 3) {
    const v: [number, number, number] = [tris[t]!, tris[t + 1]!, tris[t + 2]!], owners = v.map((n) => own[n!]), distinct = new Set(owners).size;
    if (distinct !== 2) { out.push(...v); owner.push(owners[0]!); continue; }
    const alone = [0, 1, 2].find((i) => owners.filter((x) => x === owners[i]).length === 1)!;
    const p = v[alone]!, q = v[(alone + 1) % 3]!, r = v[(alone + 2) % 3]!, a = own[p]!, b = own[q]!, pq = cut(p, q, a, b), pr = cut(p, r, a, b);
    out.push(p, pq, pr, pq, q, r, pq, r, pr);
    owner.push(a!, b, b);
  }
  mesh.tris = out;
  return owner;
}

function finish(mesh: { points: number[]; tris: number[] }, o: TissueOptions) {
  const count = mesh.points.length / 3, g = new THREE.BufferGeometry();
  const place = (displace?: Displace) => {
    const moved = new Float32Array(count * 3), p: Vec3 = [0, 0, 0], d: Vec3 = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      p[0] = mesh.points[i * 3]!; p[1] = mesh.points[i * 3 + 1]!; p[2] = mesh.points[i * 3 + 2]!;
      d[0] = d[1] = d[2] = 0;
      o.warp?.(p);
      displace?.(p, d);
      moved[i * 3] = p[0] + d[0]; moved[i * 3 + 1] = p[1] + d[1]; moved[i * 3 + 2] = p[2] + d[2];
    }
    return moved;
  };
  g.setIndex(mesh.tris);
  g.setAttribute("position", new THREE.BufferAttribute(place(), 3));
  g.computeVertexNormals();
  if (o.morphs?.length) {
    const base = g.attributes.position!.array, normal = g.attributes.normal!.array;
    g.morphAttributes.position = [];
    g.morphAttributes.normal = [];
    for (const displace of o.morphs) {
      const moved = place(displace), other = new THREE.BufferGeometry();
      other.setIndex(g.index);
      other.setAttribute("position", new THREE.BufferAttribute(moved, 3));
      other.computeVertexNormals();
      const turned = other.attributes.normal!.array;
      g.morphAttributes.position.push(new THREE.BufferAttribute(moved.map((v, i) => v - base[i]!), 3));
      g.morphAttributes.normal.push(new THREE.BufferAttribute(Float32Array.from(turned, (v, i) => v - normal[i]!), 3));
    }
    g.morphTargetsRelative = true;
  }
  return g;
}

function compact(source: THREE.BufferGeometry, index: number[]) {
  const seat = new Map<number, number>(), order: number[] = [];
  const own = index.map((n) => { let k = seat.get(n); if (k === undefined) { seat.set(n, (k = order.length)); order.push(n); } return k; });
  const pick = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    const out = new Float32Array(order.length * 3);
    order.forEach((n, i) => { out[i * 3] = a.getX(n); out[i * 3 + 1] = a.getY(n); out[i * 3 + 2] = a.getZ(n); });
    return new THREE.BufferAttribute(out, 3);
  };
  const g = new THREE.BufferGeometry();
  g.setIndex(own);
  g.setAttribute("position", pick(source.attributes.position!));
  g.setAttribute("normal", pick(source.attributes.normal!));
  if (source.attributes.color) g.setAttribute("color", pick(source.attributes.color));
  for (const key of ["position", "normal"] as const) if (source.morphAttributes[key]) g.morphAttributes[key] = source.morphAttributes[key]!.map((a) => pick(a as THREE.BufferAttribute));
  g.morphTargetsRelative = source.morphTargetsRelative;
  return g;
}

/** Give any geometry the same morph targets, so it rides along with the tissue. */
export function rideTissue(source: THREE.BufferGeometry, morphs: Displace[]): THREE.BufferGeometry {
  const g = source, p = g.attributes.position;
  const points: number[] = [], tris: number[] = [];
  for (let i = 0; i < p!.count; i++) points.push(p!.getX(i), p!.getY(i), p!.getZ(i));
  for (let i = 0; i < (g.index?.count ?? p!.count); i++) tris.push(g.index ? g.index.getX(i) : i);
  return finish({ points, tris }, { morphs } as TissueOptions);
}
