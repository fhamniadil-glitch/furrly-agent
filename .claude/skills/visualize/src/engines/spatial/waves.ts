// Sound and other travelling waves. Nothing here assumes a perfect sine: each
// bit of air repeats what the source did a moment ago, so a change at the
// source travels outward at the wave's own speed.
import * as THREE from "three";

export interface WaveSource {
  /** Move time on. Frequency in cycles and speed in lengths, both per second of this clock. Amplitude is the push at the source, as a length. */
  advance(dt: number, wave: { frequency: number; speed: number; amplitude: number }): void;
  /** How far the medium has moved at this distance from the source, and how squeezed it is there. 0 is calm, above 0 is squeezed. */
  at(distance: number): { shift: number; squeeze: number };
}

export function waveSource(reach: number, slowest: number, rate = 240): WaveSource {
  const size = Math.ceil((reach / slowest) * rate) + 4, shift = new Float32Array(size), slope = new Float32Array(size);
  let head = 0, clock = 0, phase = 0, speed = slowest, size0 = 0;
  const out = { shift: 0, squeeze: 0 };
  return {
    advance(dt, wave) {
      speed = Math.max(slowest, wave.speed);
      for (clock += dt; clock > 0; clock -= 1 / rate) {
        phase = (phase + wave.frequency / rate) % 1;
        // A new amplitude eases in, so the air never jumps.
        size0 += (wave.amplitude - size0) * Math.min(1, 6 / rate);
        head = (head + 1) % size;
        const angle = 2 * Math.PI * phase;
        shift[head] = size0 * Math.sin(angle);
        slope[head] = size0 * 2 * Math.PI * wave.frequency * Math.cos(angle);
      }
    },
    at(distance) {
      const ago = Math.min(size - 3, (Math.max(0, distance) / speed - clock) * rate), k = Math.max(0, Math.floor(ago)), u = Math.max(0, ago - k);
      const a = (head - k + size * 2) % size, b = (a - 1 + size) % size;
      out.shift = shift[a]! + (shift[b]! - shift[a]!) * u;
      // The medium is squeezed where the bit behind has moved further than the bit ahead.
      out.squeeze = (slope[a]! + (slope[b]! - slope[a]!) * u) / speed;
      return out;
    },
  };
}

export interface MediumOptions {
  /** Drawn grains. More looks smoother and costs more. */
  count: number;
  min: [number, number, number];
  max: [number, number, number];
  size?: number;
  color: number;
  /** Colour where the medium is squeezed. */
  squeezed: number;
  /** Colour where it is stretched thin. */
  thin?: number;
}

export interface Medium {
  mesh: THREE.InstancedMesh;
  /** Move every grain along x with the wave. present is the share of grains left. hide drops grains inside another part. */
  follow(source: WaveSource, o?: { fade?: (distance: number) => number; present?: number; hide?: (x: number, y: number, z: number) => boolean }): void;
}

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export function medium(o: MediumOptions): Medium {
  // A jittered grid spreads grains evenly, so any bunching the reader sees is the wave.
  const span = [0, 1, 2].map((a) => o.max[a]! - o.min[a]!), gap = Math.cbrt((span[0]! * span[1]! * span[2]!) / o.count);
  const n = span.map((s) => Math.max(1, Math.round(s / gap))), total = n[0]! * n[1]! * n[2]!, home = new Float32Array(total * 3), keep = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const cell = [i % n[0]!, Math.floor(i / n[0]!) % n[1]!, Math.floor(i / (n[0]! * n[1]!))];
    for (let a = 0; a < 3; a++) home[i * 3 + a] = o.min[a]! + ((cell[a]! + 0.5 + 0.8 * (hash(i * 3 + a) - 0.5)) / n[a]!) * span[a]!;
    keep[i] = hash(i + 0.5);
  }
  const material = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.5, metalness: 0 });
  material.userData.lockColor = true;
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(o.size ?? 0.03, 1), material, total);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  // Instance colours multiply the material, so highlighting and dimming still reach every grain.
  const own = new THREE.Color(o.color), over = (hex: number) => { const c = new THREE.Color(hex); return [c.r / Math.max(0.004, own.r), c.g / Math.max(0.004, own.g), c.b / Math.max(0.004, own.b)]; };
  const dense = over(o.squeezed), thin = over(o.thin ?? o.color), m = new THREE.Matrix4(), c = new THREE.Color(1, 1, 1);
  for (let i = 0; i < total; i++) { mesh.setMatrixAt(i, m.makeTranslation(home[i * 3]!, home[i * 3 + 1]!, home[i * 3 + 2]!)); mesh.setColorAt(i, c); }
  const at = mesh.instanceMatrix.array, colors = mesh.instanceColor!.array;
  return {
    mesh,
    follow(source, { fade, present = 1, hide } = {}) {
      for (let i = 0; i < total; i++) {
        const x = home[i * 3]!, y = home[i * 3 + 1]!, z = home[i * 3 + 2]!, w = source.at(x - o.min[0]), f = fade ? fade(x - o.min[0]) : 1;
        const size = keep[i]! > present || hide?.(x, y, z) ? 0 : 1, k = i * 16;
        at[k] = at[k + 5] = at[k + 10] = size;
        at[k + 12] = x + w.shift * f;
        const s = Math.max(-1, Math.min(1, w.squeeze * f * 1.15)), to = s > 0 ? dense : thin, t = Math.abs(s);
        for (let a = 0; a < 3; a++) colors[i * 3 + a] = 1 + (to[a]! - 1) * t;
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    },
  };
}

/** A flat line that redraws from a function each frame, such as pressure along the wave. */
export function liveCurve(length: number, color: number, width = 0.045, points = 220) {
  const position = new Float32Array((points + 1) * 6), index: number[] = [];
  for (let i = 0; i < points; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  g.setIndex(index);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(length, 0.4, 0));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
  mesh.frustumCulled = false;
  return {
    mesh,
    draw(height: (x: number) => number) {
      const step = length / points;
      for (let i = 0; i <= points; i++) {
        const x = i * step, y = height(x), rise = (height(x + step * 0.5) - height(x - step * 0.5)) / step, half = width / 2 / Math.hypot(1, rise);
        position.set([x - rise * half, y + half, 0, x + rise * half, y - half, 0], i * 6);
      }
      g.attributes.position!.needsUpdate = true;
    },
  };
}
