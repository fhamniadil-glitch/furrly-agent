// The Earth as a ball with its land in dots, and routes that follow its surface.
// Places are given in degrees, so distances along a route are real kilometres.
import * as THREE from "three";
import { LAND, LAND_COLUMNS, LAND_ROWS } from "./land.ts";

export const EARTH_KM = 6371;
const RAD = Math.PI / 180;
export interface Place { lat: number; lon: number }

/** A direction from the middle of the Earth to a place. North is up, and longitude 0 faces +z. */
export function toward({ lat, lon }: Place, out = new THREE.Vector3()): THREE.Vector3 {
  const c = Math.cos(lat * RAD);
  return out.set(c * Math.sin(lon * RAD), Math.sin(lat * RAD), c * Math.cos(lon * RAD));
}
/** Kilometres along the ground between two places. */
export function groundKm(a: Place, b: Place): number {
  return EARTH_KM * toward(a).angleTo(toward(b));
}
/** The direction reached after so many kilometres along the shortest way from a towards b. */
export function along(a: Place, b: Place, km: number, out = new THREE.Vector3()): THREE.Vector3 {
  const from = toward(a), side = toward(b);
  side.addScaledVector(from, -side.dot(from)).normalize();
  const t = km / EARTH_KM;
  return out.copy(from).multiplyScalar(Math.cos(t)).addScaledVector(side, Math.sin(t));
}
let bits: string | null = null;
/** Is there land at this place? Good to about 1.5 degrees. */
export function isLand({ lat, lon }: Place): boolean {
  bits ??= atob(LAND);
  const row = Math.min(LAND_ROWS - 1, Math.max(0, Math.floor((90 - lat) / 180 * LAND_ROWS)));
  const col = Math.floor((((lon + 180) % 360 + 360) % 360) / 360 * LAND_COLUMNS) % LAND_COLUMNS;
  const i = row * LAND_COLUMNS + col;
  return (bits.charCodeAt(i >> 3) & (128 >> (i & 7))) !== 0;
}

export interface GlobeOptions { radius?: number; ocean?: number; land?: number; spacing?: number }

/** A ball with dotted land. `face(direction)` turns the group so that a direction looks at +z. */
export function globe({ radius = 2.4, ocean = 0x2f5f8f, land = 0xdfe8d8, spacing = 2 }: GlobeOptions = {}) {
  const group = new THREE.Group();
  const water = new THREE.MeshStandardMaterial({ color: ocean, roughness: 0.55, metalness: 0.05 });
  water.userData.lockColor = true;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 72, 48), water);
  ball.castShadow = ball.receiveShadow = true;
  // Rows of dots, with fewer dots near the poles so that they keep their distance.
  const spots: THREE.Vector3[] = [];
  if (!(spacing > 0)) throw new RangeError("A globe needs a spacing above zero.");
  for (let lat = -84; lat <= 84; lat += spacing) {
    const n = Math.max(1, Math.round(360 * Math.cos(lat * RAD) / spacing));
    for (let i = 0; i < n; i++) { const p = { lat, lon: -180 + (i + 0.5) * 360 / n }; if (isLand(p)) spots.push(toward(p)); }
  }
  const ink = new THREE.MeshStandardMaterial({ color: land, roughness: 0.8 });
  ink.userData.lockColor = true;
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(radius * spacing * RAD * 0.4, 8), ink, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1);
  spots.forEach((s, i) => dots.setMatrixAt(i, m.compose(s.clone().multiplyScalar(radius * 1.004), q.setFromUnitVectors(z, s), one)));
  dots.frustumCulled = false;
  group.add(ball, dots);
  const right = new THREE.Vector3(), up = new THREE.Vector3(), basis = new THREE.Matrix4();
  return {
    group, radius, dots: spots.length,
    /** Turn the globe: `front` looks at +z, and `toRight` lies to the right of it. */
    face(front: THREE.Vector3, toRight: THREE.Vector3) {
      right.copy(toRight).addScaledVector(front, -toRight.dot(front)).normalize();
      up.crossVectors(front, right);
      basis.makeBasis(right, up, front).transpose();
      group.quaternion.setFromRotationMatrix(basis);
    },
  };
}

/** A cable on the surface. `set` gives it a start, a heading and a length in kilometres. */
export function route({ radius = 2.4, color = 0xf2a33a, width = 0.03 }: { radius?: number; color?: number; width?: number } = {}) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.4 });
  material.userData.lockColor = material.userData.glows = true;
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  let start: Place = { lat: 0, lon: 0 }, end: Place = { lat: 0, lon: 90 }, length = 0;
  const at = (u: number, out = new THREE.Vector3(), lift = 1.012) => along(start, end, length * u, out).multiplyScalar(radius * lift);
  return {
    mesh, at,
    set(from: Place, to: Place, km: number) {
      if (from === start && to === end && Math.abs(km - length) < 0.5) return;
      start = from; end = to; length = km;
      const points = Array.from({ length: 49 }, (_, i) => at(i / 48));
      mesh.geometry.dispose();
      mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 96, width, 8);
    },
  };
}
