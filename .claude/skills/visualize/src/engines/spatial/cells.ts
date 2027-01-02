import * as THREE from "three";

/* -------------------------------------------------------------------------- */
/*  Cell stream: particles placed by volume, so the picture conserves flow    */
/* -------------------------------------------------------------------------- */

export interface CellStreamOptions {
  /** In flow order. Points are [x, y, z, radius]. Volume is what the section holds at the start. */
  sections: { points: [number, number, number, number][]; volume: number }[];
  /** Volume that one cell stands for. */
  perCell: number;
  color: number;
  size?: number;
  /** Colour for cells that slipped back through a gate they had already passed, until the next slip. */
  backColor?: number;
  /** Upper bound on the volume in the stream. */
  capacity: number;
}

export interface CellStream {
  mesh: THREE.InstancedMesh;
  /** Volume that crossed each gate: into the first section, between sections, out of the last. Negative runs backwards. */
  advance(crossed: number[]): void;
  /** Give every marked cell its own colour back. */
  clearMarks(): void;
  /** Volume inside each section now. */
  volumes(): number[];
  /** Place the cells. displace moves a point with the walls around it. */
  place(seconds: number, displace?: (p: [number, number, number]) => void): void;
}

const STEPS = 72;
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/** A red blood cell: round, with a dimple on both sides. */
export function bloodCellGeometry(radius: number): THREE.BufferGeometry {
  const profile = [[0, 0.1], [0.3, 0.12], [0.62, 0.2], [0.86, 0.19], [1, 0.06], [1, -0.06], [0.86, -0.19], [0.62, -0.2], [0.3, -0.12], [0, -0.1]];
  const g = new THREE.LatheGeometry(profile.reverse().map(([r, y]) => new THREE.Vector2(r! * radius, y! * radius * 1.25)), 14);
  g.computeVertexNormals();
  return g;
}

export function cellStream(o: CellStreamOptions): CellStream {
  // Equal steps along each table hold equal volume, so cells spread evenly.
  const tables = o.sections.map(({ points }) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, "centripetal");
    const fine = 240, raw: number[][] = [], held = [0];
    for (let i = 0; i <= fine; i++) {
      const t = i / fine, k = Math.min(points.length - 2, Math.floor(t * (points.length - 1))), u = t * (points.length - 1) - k;
      const c = curve.getPoint(t), r = points[k]![3] + (points[k + 1]![3] - points[k]![3]) * u * u * (3 - 2 * u);
      raw.push([c.x, c.y, c.z, r]);
      if (i) held.push(held[i - 1]! + Math.hypot(c.x - raw[i - 1]![0]!, c.y - raw[i - 1]![1]!, c.z - raw[i - 1]![2]!) * r * r);
    }
    const table: number[][] = [];
    for (let s = 0, i = 0; s <= STEPS; s++) {
      const want = (held[fine]! * s) / STEPS;
      while (i < fine - 1 && held[i + 1]! < want) i++;
      const u = Math.min(1, (want - held[i]!) / (held[i + 1]! - held[i]! || 1));
      table.push(raw[i]!.map((v, n) => v + (raw[i + 1]![n]! - v) * u));
    }
    return table;
  });

  // gate[k] counts all the volume that has entered section k.
  const gate = [0];
  for (let k = o.sections.length - 1; k >= 0; k--) gate.unshift(gate[0]! + o.sections[k]!.volume);
  const furthest = [...gate];
  // The volume that slipped back through each gate last time. It keeps its colour until the next slip.
  const slipped = gate.map(() => [0, 0] as [number, number]), slipping = gate.map(() => false);
  const seats = Math.ceil(o.capacity / o.perCell);
  const material = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.42, metalness: 0.02 });
  material.userData.lockColor = true;
  const mesh = new THREE.InstancedMesh(bloodCellGeometry(o.size ?? 0.08), material, seats);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  // Instance colours multiply the material, so highlighting and dimming still reach every cell.
  const mark = new THREE.Color(o.backColor ?? o.color), normal = new THREE.Color(1, 1, 1), back = new THREE.Color();
  if (o.backColor !== undefined) for (let n = 0; n < seats; n++) mesh.setColorAt(n, normal);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), one = new THREE.Vector3();
  const p: [number, number, number] = [0, 0, 0];
  return {
    mesh,
    advance(crossed) {
      for (let k = 0; k < gate.length; k++) {
        gate[k]! += crossed[k]!;
        furthest[k] = Math.max(furthest[k]!, gate[k]!);
        if (crossed[k]! < 0) {
          if (!slipping[k]) slipped[k] = [gate[k]!, furthest[k]!];
          slipped[k]![0] = Math.min(slipped[k]![0], gate[k]!);
        }
        if (crossed[k]) slipping[k] = crossed[k]! < 0;
      }
    },
    clearMarks: () => slipped.forEach((range) => range.fill(0)),
    volumes: () => o.sections.map((_, k) => gate[k]! - gate[k + 1]!),
    place(seconds, displace) {
      // A marked cell keeps its own colour, also while the rest of the blood is dimmed.
      const now = (mesh.material as THREE.MeshStandardMaterial).color;
      back.setRGB(mark.r / Math.max(0.004, now.r), mark.g / Math.max(0.004, now.g), mark.b / Math.max(0.004, now.b));
      const last = gate.length - 1, first = Math.ceil(gate[last]! / o.perCell), count = Math.min(seats, Math.floor(gate[0]! / o.perCell) - first + 1);
      for (let n = 0; n < seats; n++) {
        const id = first + ((((n - first) % seats) + seats) % seats);
        if (id >= first + count) { m.makeScale(0, 0, 0); mesh.setMatrixAt(n, m); continue; }
        const volume = id * o.perCell;
        let k = 0;
        while (k < last - 1 && volume <= gate[k + 1]!) k++;
        if (o.backColor !== undefined) mesh.setColorAt(n, slipped.some(([from, to], g) => g > 0 && g < last && volume > from && volume <= to) ? back : normal);
        const share = Math.max(0, Math.min(1, 1 - (volume - gate[k + 1]!) / Math.max(1e-6, gate[k]! - gate[k + 1]!)));
        const table = tables[k], i = Math.min(STEPS - 1, Math.floor(share * STEPS)), u = share * STEPS - i, a = table![i], b = table![i + 1];
        const dx = b![0]! - a![0]!, dy = b![1]! - a![1]!, len = Math.hypot(dx, dy) || 1, r = a![3]! + (b![3]! - a![3]!) * u;
        const angle = Math.PI * hash(n), out = Math.sqrt(hash(n + 0.37)) * 0.8 * r, sway = 0.05 * Math.sin(seconds * (1.4 + hash(n + 3)) + n);
        const side = Math.cos(angle) * out + sway * r;
        p[0] = a![0]! + dx * u - (dy / len) * side;
        p[1] = a![1]! + dy * u + (dx / len) * side;
        p[2] = a![2]! + (b![2]! - a![2]!) * u - Math.sin(angle) * out * 0.9;
        displace?.(p);
        e.set(seconds * (0.5 + hash(n + 5)) + n, seconds * 0.6 * hash(n + 7) + n * 2, n);
        // New cells fade in by size at the inlet, and out at the end.
        const edge = Math.min(1, (k === 0 ? share * 8 : 1), (k === last - 1 ? (1 - share) * 8 : 1));
        mesh.setMatrixAt(n, m.compose(at.set(p[0], p[1], p[2]), q.setFromEuler(e), one.setScalar(Math.max(0, edge) * (0.86 + 0.28 * hash(n + 9)))));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
