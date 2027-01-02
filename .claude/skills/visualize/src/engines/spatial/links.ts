// Named blocks, and arcs that join them. The width of an arc shows how much
// passes along it. For words, servers, accounts or anything else that has a
// name and passes something on.
import * as THREE from "three";

type Vec3 = readonly [number, number, number];

export interface TileOptions {
  text: string; width: number; height: number; depth?: number;
  color: number; ink?: number;
  /** Height of the letters in drawn units. */
  letters?: number; round?: number;
}
export interface Tile {
  group: THREE.Group; body: THREE.Mesh; face: THREE.Mesh;
  write(text: string, ink?: number): void;
  paint(color: number | THREE.Color): void;
}
const keepColor = <M extends THREE.Material>(material: M): M => {
  // The stage recolours parts when they are pointed out. These colours carry meaning, so they stay.
  material.userData.lockColor = material.userData.glows = true;
  const { color } = material as unknown as { color?: THREE.Color };
  // The stage reads this each frame, so a tile or an arc can change colour with the model.
  if (color) material.userData.liveColor = color.clone();
  return material;
};
const tint = (material: THREE.MeshStandardMaterial, color: number | THREE.Color): void => { material.color.set(color); (material.userData.liveColor as THREE.Color).copy(material.color); };

/** Letters on a clear plane. They are drawn again once the page's own font has loaded. */
export function lettering(opts: { text: string; width: number; height: number; letters: number; ink: number }): { mesh: THREE.Mesh; write(text: string, ink?: number): void } {
  const material = keepColor(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(opts.width, opts.height), material);
  mesh.renderOrder = 7; mesh.userData.isLabel = true;
  if (typeof document === "undefined") { material.opacity = 0; return { mesh, write() {} }; }
  const scale = 160, canvas = document.createElement("canvas"), texture = new THREE.CanvasTexture(canvas);
  canvas.width = Math.round(opts.width * scale); canvas.height = Math.round(opts.height * scale);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; material.map = texture;
  let text = opts.text, ink = opts.ink;
  const draw = (): void => {
    const c = canvas.getContext("2d"); if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    let size = opts.letters * scale;
    const font = (): void => { c.font = `600 ${size}px "Studio Sans", system-ui, sans-serif`; };
    font();
    // Long words shrink to fit instead of running off the edge.
    const wide = c.measureText(text).width, room = canvas.width * 0.94;
    if (wide > room) { size *= room / wide; font(); }
    c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillStyle = "#" + new THREE.Color(ink).getHexString();
    c.fillText(text, canvas.width / 2, canvas.height / 2 + size * 0.34);
    texture.needsUpdate = true;
  };
  draw();
  document.fonts?.load('600 40px "Studio Sans"').then(draw, () => {});
  return { mesh, write(next, color = ink) { if (next === text && color === ink) return; text = next; ink = color; draw(); } };
}

/** A solid block with rounded edges and its name on the front. */
export function tile(opts: TileOptions): Tile {
  const depth = opts.depth ?? 0.4, r = Math.min(opts.round ?? 0.16, opts.width / 2, opts.height / 2), bevel = Math.min(0.05, depth / 4), group = new THREE.Group();
  const x = opts.width / 2 - bevel, y = opts.height / 2 - bevel, k = Math.max(0.01, r - bevel), shape = new THREE.Shape();
  shape.absarc(x - k, y - k, k, 0, Math.PI / 2, false); shape.absarc(-x + k, y - k, k, Math.PI / 2, Math.PI, false);
  shape.absarc(-x + k, -y + k, k, Math.PI, 1.5 * Math.PI, false); shape.absarc(x - k, -y + k, k, 1.5 * Math.PI, 2 * Math.PI, false);
  const solid = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 10 });
  solid.translate(0, 0, -(depth - 2 * bevel) / 2);
  const material = keepColor(new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.42, metalness: 0.05 }));
  const body = new THREE.Mesh(solid, material); body.castShadow = body.receiveShadow = true;
  const name = lettering({ text: opts.text, width: opts.width, height: opts.height, letters: opts.letters ?? opts.height * 0.5, ink: opts.ink ?? 0xffffff });
  name.mesh.position.z = depth / 2 + 0.012; group.add(body, name.mesh);
  return { group, body, face: name.mesh, write: (text, ink) => name.write(text, ink), paint(color) { tint(material, color); } };
}

export interface LinkArc {
  group: THREE.Group;
  /** Lay the arc again. `width` is its radius. Below 0.001 it is hidden. */
  set(state: { from: Vec3; to: Vec3; lift: number; width: number; color?: number | THREE.Color }): void;
  /** Move the beads from start to end, in drawn units a second. */
  update(dt: number, speed: number): void;
  /** The point at `u` along the arc, from 0 to 1. */
  at(u: number, out: THREE.Vector3): THREE.Vector3;
}
/** A round arc from one place to another. Beads run along it to show which way things pass. */
export function linkArc(opts: { color: number; beads?: number; segments?: number; sides?: number }): LinkArc {
  const n = opts.segments ?? 56, m = opts.sides ?? 10, count = (n + 1) * (m + 1), position = new Float32Array(count * 3), normal = new Float32Array(count * 3), index: number[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; index.push(a, b, a + 1, b, b + 1, a + 1); }
  const geometry = new THREE.BufferGeometry(); geometry.setIndex(index);
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3)); geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  const material = keepColor(new THREE.MeshStandardMaterial({ color: opts.color, emissive: opts.color, emissiveIntensity: 0.35, roughness: 0.4 }));
  const tube = new THREE.Mesh(geometry, material); tube.frustumCulled = false;
  const beadSkin = keepColor(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.4 }));
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), beadSkin, Math.max(1, opts.beads ?? 5)); beads.frustumCulled = false; beads.visible = (opts.beads ?? 5) > 0;
  const group = new THREE.Group(); group.add(tube, beads);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), across = new THREE.Vector3(), p = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3(), place = new THREE.Matrix4();
  let lift = 1, width = 0, along = 0, last = "";
  const at = (u: number, out: THREE.Vector3): THREE.Vector3 => { const w = (1 - Math.cos(Math.PI * u)) / 2; out.lerpVectors(a, b, w); out.y += lift * Math.sin(Math.PI * u); return out; };
  return {
    group, at,
    set(s) {
      if (s.color !== undefined) { tint(material, s.color); material.emissive.set(s.color); }
      group.visible = s.width > 0.001;
      const key = [...s.from, ...s.to, s.lift, s.width].map((v) => v.toFixed(4)).join();
      if (key === last) return;
      last = key; a.set(...(s.from as [number, number, number])); b.set(...(s.to as [number, number, number])); lift = s.lift; width = s.width;
      // The arc lies in one upright plane, so one direction is always at right angles to it.
      across.subVectors(b, a); across.y = 0; if (across.lengthSq() < 1e-9) across.set(1, 0, 0);
      across.normalize().cross(t.set(0, 1, 0));
      for (let i = 0; i <= n; i++) {
        const u = i / n; at(u, p); t.subVectors(b, a).multiplyScalar((Math.PI * Math.sin(Math.PI * u)) / 2); t.y += lift * Math.PI * Math.cos(Math.PI * u); t.normalize();
        side.crossVectors(across, t).normalize();
        for (let j = 0; j <= m; j++) {
          const q = (j / m) * 2 * Math.PI, c = Math.cos(q), d = Math.sin(q), k = (i * (m + 1) + j) * 3;
          normal[k] = across.x * c + side.x * d; normal[k + 1] = across.y * c + side.y * d; normal[k + 2] = across.z * c + side.z * d;
          position[k] = p.x + normal[k]! * width; position[k + 1] = p.y + normal[k + 1]! * width; position[k + 2] = p.z + normal[k + 2]! * width;
        }
      }
      geometry.attributes.position!.needsUpdate = geometry.attributes.normal!.needsUpdate = true; geometry.computeBoundingBox();
    },
    update(dt, speed) {
      if (!group.visible || !beads.visible) return;
      const long = Math.max(0.1, a.distanceTo(b) + lift); along = (((along + (dt * speed) / long) % 1) + 1) % 1;
      for (let i = 0; i < beads.count; i++) {
        const u = (i / beads.count + along) % 1, size = Math.min(0.075, width * 1.5) * Math.min(1, 8 * u, 8 * (1 - u)); at(u, p);
        // On a wide arc they ride on the side that faces the reader.
        p.z += Math.max(0, width - size * 0.4);
        beads.setMatrixAt(i, place.makeScale(size, size, size).setPosition(p));
      }
      beads.instanceMatrix.needsUpdate = true;
    },
  };
}
