// A sheet of woven cloth that you lay out point by point, for fabric, tape,
// straps and flags whose shape changes while the reader watches.
import * as THREE from "three";

/** Fine diagonal weave, as a colour and a bump. `thread` is the second colour. */
function weave(base: number, thread: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null {
  if (typeof document === "undefined" && typeof OffscreenCanvas === "undefined") return null;
  const size = 64, make = (): HTMLCanvasElement | OffscreenCanvas => typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: size, height: size }) : new OffscreenCanvas(size, size);
  const paint = (at: (x: number, y: number) => [number, number, number]): THREE.CanvasTexture => {
    const canvas = make(), c = canvas.getContext("2d") as CanvasRenderingContext2D, image = c.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) image.data.set([...at(x, y), 255], (y * size + x) * 4);
    c.putImageData(image, 0, 0);
    const t = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  };
  const a = new THREE.Color(base), b = new THREE.Color(thread);
  a.convertLinearToSRGB(); b.convertLinearToSRGB();
  // Each thread passes over three and under one, one step along in every row.
  const over = (x: number, y: number): number => ((x >> 2) + (y >> 2)) % 4 === 0 ? 1 : 0;
  const map = paint((x, y) => { const k = 0.8 * over(x, y), grain = 0.94 + 0.06 * Math.sin(x * 12.9 + y * 78.2); return [a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k].map((v) => Math.round(255 * Math.min(1, v * grain))) as [number, number, number]; });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bump: paint((x, y) => { const v = over(x, y) ? 220 : 90 + 40 * ((y >> 1) % 2); return [v, v, v]; }) };
}

export interface ClothOptions {
  /** Points along the sheet, and across it. */
  along: number; across: number;
  color: number; thread?: number;
  /** How many weave tiles along and across. */
  repeat?: [number, number];
  thickness?: number;
}
export interface Cloth {
  mesh: THREE.Mesh;
  /** Put every point where you want it. `u` runs along the sheet and `v` across, both from 0 to 1. */
  lay(at: (u: number, v: number, out: THREE.Vector3) => void): void;
}
/** One sheet with two faces and closed edges, so it has a real thickness. */
export function cloth(opts: ClothOptions): Cloth {
  const nu = Math.max(1, Math.round(opts.along)), nv = Math.max(1, Math.round(opts.across)), row = nv + 1, side = (nu + 1) * row, thick = opts.thickness ?? 0.04;
  const position = new Float32Array(side * 6), uv = new Float32Array(side * 4), index: number[] = [], [ru, rv] = opts.repeat ?? [1, 1];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) for (const f of [0, 1]) uv.set([(i / nu) * ru, (j / nv) * rv], (f * side + i * row + j) * 2);
  const quad = (a: number, b: number, c: number, d: number): void => { index.push(a, b, c, b, d, c); };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * row + j; quad(a, a + 1, a + row, a + row + 1); quad(side + a, side + a + row, side + a + 1, side + a + row + 1); }
  for (let i = 0; i < nu; i++) for (const j of [0, nv]) { const a = i * row + j, b = a + row; if (j) quad(a, side + a, b, side + b); else quad(a, b, side + a, side + b); }
  for (let j = 0; j < nv; j++) for (const i of [0, nu]) { const a = i * row + j, b = a + 1; if (i) quad(a, b, side + a, side + b); else quad(a, side + a, b, side + b); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3)); geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); geometry.setIndex(index);
  const woven = weave(opts.color, opts.thread ?? opts.color), material = new THREE.MeshStandardMaterial({ color: woven ? 0xffffff : opts.color, map: woven?.map ?? null, bumpMap: woven?.bump ?? null, bumpScale: 0.6, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  material.userData.lockColor = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  const points = Array.from({ length: side }, () => new THREE.Vector3()), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  return {
    mesh,
    lay(at) {
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) at(i / nu, j / nv, points[i * row + j]!);
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
        const k = i * row + j, p = points[k]!;
        a.subVectors(points[Math.min(nu, i + 1) * row + j]!, points[Math.max(0, i - 1) * row + j]!);
        b.subVectors(points[i * row + Math.min(nv, j + 1)]!, points[i * row + Math.max(0, j - 1)]!);
        n.crossVectors(b, a).normalize().multiplyScalar(thick / 2);
        position.set([p.x + n.x, p.y + n.y, p.z + n.z], k * 3); position.set([p.x - n.x, p.y - n.y, p.z - n.z], (side + k) * 3);
      }
      geometry.attributes.position!.needsUpdate = true; geometry.computeVertexNormals();
      // The page frames the subject by this box, so it has to follow the cloth.
      geometry.computeBoundingBox();
    },
  };
}
