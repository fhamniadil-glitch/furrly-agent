// Things that stream along a path: charge in a wire, or anything else that
// keeps its spacing as it flows. Also a wire cut open to show what is inside.
import * as THREE from "three";
import { cutRevolve } from "./shells.ts";

type Vec3 = [number, number, number];

/** Straight runs with rounded corners, the way a wire is bent. Closed paths join end to start. */
export function wirePath(points: readonly Vec3[], bend = 0.25, closed = false): THREE.CurvePath<THREE.Vector3> {
  const at = points.map((p) => new THREE.Vector3(...p)), n = at.length, path = new THREE.CurvePath<THREE.Vector3>();
  if (n < 2) throw new RangeError("A path needs at least two points.");
  const corner = (i: number): [THREE.Vector3, THREE.Vector3] => {
    const p = at[i]!, before = at[(i - 1 + n) % n]!, after = at[(i + 1) % n]!;
    if (!closed && (i === 0 || i === n - 1)) return [p, p];
    const r = Math.min(bend, p.distanceTo(before) / 2, p.distanceTo(after) / 2);
    return [p.clone().add(before.clone().sub(p).setLength(r)), p.clone().add(after.clone().sub(p).setLength(r))];
  };
  const corners = at.map((_, i) => corner(i));
  for (let i = 0; i < n; i++) {
    const [into, out] = corners[i]!;
    if (into !== out) path.add(new THREE.QuadraticBezierCurve3(into, at[i]!, out));
    if (i < n - 1 || closed) path.add(new THREE.LineCurve3(out, corners[(i + 1) % n]![0]));
  }
  return path;
}

export interface ChargeFlow {
  mesh: THREE.InstancedMesh;
  /** Move every bead along by `speed` in drawn units a second. `keep` hides beads where it is false. */
  update(dt: number, speed: number, keep?: (at: THREE.Vector3) => boolean): void;
}
/** Beads at even spacing along a closed path. They all move together, as charge in a loop does.
 *  Where loops share a wire, `runs` splits the path into lengths that hold a given number of this loop's beads.
 *  A run with fewer beads for its length has faster ones, so as many pass every point. `first` moves all beads on, in beads. */
export function chargeFlow(path: THREE.Curve<THREE.Vector3>, opts: { spacing: number; size: number; color: number; glow?: number; wobble?: number; runs?: readonly { length: number; beads: number }[]; first?: number }): ChargeFlow {
  const length = path.getLength(), { runs, first = 0 } = opts, count = runs ? Math.round(runs.reduce((n, r) => n + r.beads, 0)) : Math.max(2, Math.round(length / opts.spacing));
  const samples = path.getSpacedPoints(Math.max(200, count * 4)), step = runs ? opts.spacing : length / count;
  // How far along the path a bead is, from 0 to 1, when `u` of all beads are behind it.
  const reach = (u: number): number => {
    if (!runs) return u;
    let left = u * count, from = 0;
    for (const r of runs) { if (left < r.beads) return (from + (left / r.beads) * r.length) / length; left -= r.beads; from += r.length; }
    return 1;
  };
  const material = new THREE.MeshStandardMaterial({ color: opts.color, emissive: opts.color, emissiveIntensity: opts.glow ?? 0.6, roughness: 0.4 });
  // The stage recolours parts when they are pointed out. These keep their own colour and glow.
  material.userData.lockColor = material.userData.glows = true;
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(opts.size, 14, 10), material, count);
  mesh.frustumCulled = false;
  const place = new THREE.Matrix4(), p = new THREE.Vector3(), wobble = opts.wobble ?? 0;
  let along = 0, clock = 0;
  const lay = (keep?: (at: THREE.Vector3) => boolean): void => {
    for (let i = 0; i < count; i++) {
      const u = ((((i + first + along / step) / count) % 1) + 1) % 1, k = reach(u) * (samples.length - 1), j = Math.min(samples.length - 2, Math.floor(k));
      p.lerpVectors(samples[j]!, samples[j + 1]!, k - j);
      const size = !keep || keep(p) ? 1 : 0;
      p.x += wobble * Math.sin(clock * 9 + i * 2.4); p.y += wobble * Math.sin(clock * 11 + i * 4.1); p.z += wobble * Math.sin(clock * 10 + i * 1.7);
      mesh.setMatrixAt(i, place.makeScale(size, size, size).setPosition(p));
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  lay();
  return { mesh, update(dt, speed, keep) { along = (along + dt * speed) % (step * count); clock += dt; lay(keep); } };
}

export interface Conductor {
  shell: THREE.Mesh; atoms: THREE.InstancedMesh; electrons: THREE.InstancedMesh;
  /** `drift` is the slow overall movement along x. `heat` from 0 to 1 shakes the atoms and makes them glow. */
  update(dt: number, state: { drift: number; heat: number }): void;
}
/** A length of wire along x, cut open along its middle. Electrons dart about at random
 *  between fixed atoms, and a push adds a slow drift to all of them. */
export function conductor(opts: { length: number; radius: number; atom: number; electron: number; sheath: number; electrons?: number; tilt?: number }): Conductor {
  const { length, radius } = opts, inner = radius * 0.86, gap = radius * 0.5, tilt = opts.tilt ?? -Math.PI / 4;
  const skin = (color: number, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, side: THREE.DoubleSide, ...more }); m.userData.lockColor = m.userData.glows = true; return m; };
  const shell = new THREE.Mesh(cutRevolve([[0, inner], [0, radius], [length, radius], [length, inner]]).translate(-length / 2, 0, 0).rotateX(tilt), skin(opts.sheath));
  shell.castShadow = shell.receiveShadow = true;
  const home: THREE.Vector3[] = [], turn = new THREE.Matrix4().makeRotationX(tilt);
  for (let x = -length / 2 + gap / 2; x < length / 2 - gap * 0.8; x += gap) for (let a = -2; a <= 2; a++) for (let b = 0; b <= 2; b++) {
    const y = a * gap + (b % 2 ? gap / 2 : 0), z = -b * gap * 0.8 - 0.02;
    if (Math.hypot(y, z) < inner - gap * 0.32) home.push(new THREE.Vector3(x + (b % 2 ? gap / 2 : 0), y, z));
  }
  const hot = new THREE.Color(0xff5a1f), copper = skin(opts.atom, { metalness: 0.35, roughness: 0.38, emissive: hot, emissiveIntensity: 0 });
  const atoms = new THREE.InstancedMesh(new THREE.SphereGeometry(gap * 0.32, 18, 14), copper, home.length);
  const count = opts.electrons ?? 80, electrons = new THREE.InstancedMesh(new THREE.SphereGeometry(gap * 0.17, 14, 10), skin(opts.electron, { emissive: new THREE.Color(opts.electron), emissiveIntensity: 0.35 }), count);
  atoms.frustumCulled = electrons.frustumCulled = false;
  // The same start every time, so pictures can be compared.
  let seed = 7;
  const random = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const inside = (p: THREE.Vector3): void => { const a = Math.PI * random(), r = (inner - gap * 0.2) * Math.sqrt(random()); p.y = r * Math.cos(a); p.z = -r * Math.sin(a); };
  const free = Array.from({ length: count }, () => { const p = new THREE.Vector3((random() - 0.5) * length, 0, 0); inside(p); return { p, v: new THREE.Vector3(), left: 0 }; });
  const place = new THREE.Matrix4(), q = new THREE.Vector3();
  let clock = 0;
  const lay = (heat: number): void => {
    home.forEach((h, i) => { const s = gap * (0.015 + 0.09 * heat); q.set(h.x + s * Math.sin(clock * 21 + i * 2.1), h.y + s * Math.sin(clock * 24 + i * 3.7), h.z + s * Math.sin(clock * 19 + i * 5.3)).applyMatrix4(turn); atoms.setMatrixAt(i, place.makeTranslation(q.x, q.y, q.z)); });
    free.forEach(({ p }, i) => { q.copy(p).applyMatrix4(turn); electrons.setMatrixAt(i, place.makeTranslation(q.x, q.y, q.z)); });
    atoms.instanceMatrix.needsUpdate = electrons.instanceMatrix.needsUpdate = true;
  };
  lay(0);
  return {
    shell, atoms, electrons,
    update(dt, { drift, heat }) {
      clock += dt;
      copper.emissiveIntensity = 0.9 * heat;
      for (const e of free) {
        e.left -= dt;
        // A bump sends the electron off in a new direction.
        if (e.left <= 0) { e.left = 0.08 + 0.2 * random(); const a = 2 * Math.PI * random(), up = 2 * random() - 1, s = 1.5 * gap * 2; e.v.set(Math.cos(a) * Math.sqrt(1 - up * up), Math.sin(a) * Math.sqrt(1 - up * up), up).multiplyScalar(s); }
        e.p.addScaledVector(e.v, dt); e.p.x += drift * dt;
        const r = Math.hypot(e.p.y, e.p.z), most = inner - gap * 0.2;
        if (r > most) { e.p.y *= most / r; e.p.z *= most / r; e.left = 0; }
        if (e.p.z > 0) { e.p.z = 0; e.left = 0; }
        if (e.p.x > length / 2) e.p.x -= length; else if (e.p.x < -length / 2) e.p.x += length;
      }
      lay(heat);
    },
  };
}
