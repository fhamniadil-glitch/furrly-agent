import * as THREE from "three";
import {
  MONOCHROME_TOKENS,
  type MonochromeKey,
} from "./materials.ts";

/* -------------------------------------------------------------------------- */
/*  1. Procedural PBR Micro-Textures (Pure DataTexture, 0 KB assets, Node-OK) */
/* -------------------------------------------------------------------------- */

export type SurfaceFinish =
  | "carbon"
  | "brushed"
  | "hexMesh"
  | "panelSeams"
  | "tread"
  | "woodGrain"
  | "lacquer"
  | "felt"
  | "castBronze";

interface SurfaceTexturePair {
  bumpMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

interface RawSurfaceBufferPair {
  bump: Uint8Array;
  rough: Uint8Array;
  size: number;
}

const rawBufferCache = new Map<SurfaceFinish, RawSurfaceBufferPair>();
const textureCache = new Map<string, SurfaceTexturePair>();

function createByteTexture(
  data: Uint8Array,
  size: number,
  repeatX: number,
  repeatY: number,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function getOrSynthesizeRawBuffers(finish: SurfaceFinish): RawSurfaceBufferPair {
  const existing = rawBufferCache.get(finish);
  if (existing) return existing;

  const size = 128;
  const bump = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);

  const writePx = (
    idx: number,
    bVal: number,
    rVal: number,
  ): void => {
    const b = Math.max(0, Math.min(255, Math.round(bVal)));
    const r = Math.max(0, Math.min(255, Math.round(rVal)));
    const o = idx * 4;
    bump[o] = b;
    bump[o + 1] = b;
    bump[o + 2] = b;
    bump[o + 3] = 255;
    rough[o] = r;
    rough[o + 1] = r;
    rough[o + 2] = r;
    rough[o + 3] = 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const u = x / size;
      const v = y / size;

      if (finish === "carbon") {
        // 2x2 diagonal carbon-fiber twill weave
        const cell = 16;
        const cx = Math.floor(x / (cell / 2));
        const cy = Math.floor(y / (cell / 2));
        const fx = (x % (cell / 2)) / (cell / 2);
        const fy = (y % (cell / 2)) / (cell / 2);
        const phase = (cx + cy) % 4;
        const isWarp = phase < 2;
        const crown = isWarp
          ? Math.sin(fx * Math.PI) * (0.78 + 0.22 * Math.sin(fy * Math.PI))
          : Math.sin(fy * Math.PI) * (0.78 + 0.22 * Math.sin(fx * Math.PI));
        const bVal = 70 + crown * 175;
        // Warp and weft catch studio softboxes at opposite angles
        const rVal = isWarp ? 82 + (1 - crown) * 58 : 138 + (1 - crown) * 52;
        writePx(idx, bVal, rVal);
      } else if (finish === "brushed") {
        // Fine directional CNC / brushed satin metal streaks along U
        const rowHash =
          Math.sin(y * 12.9898 + 4.1414) * 43758.5453;
        const rowNoise = rowHash - Math.floor(rowHash);
        const fineWave =
          0.5 + 0.5 * Math.sin(u * Math.PI * 6 + rowNoise * 6.28318);
        const streak = 0.65 * rowNoise + 0.35 * fineWave;
        writePx(idx, 108 + streak * 44, 96 + (1 - streak) * 62);
      } else if (finish === "hexMesh") {
        // Perforated hexagonal intake / acoustic mesh
        const cols = 8;
        const rows = 8;
        const gx = u * cols;
        const gy = v * rows;
        const row = Math.floor(gy);
        const lx = ((gx + (row % 2 ? 0.5 : 0)) % 1) - 0.5;
        const ly = (gy % 1) - 0.5;
        const dist = Math.max(Math.abs(lx) * 1.12, Math.abs(ly) * 0.96 + Math.abs(lx) * 0.54);
        const hole = dist < 0.34 ? 0 : Math.min(1, (dist - 0.34) / 0.1);
        writePx(idx, 36 + hole * 204, 215 - hole * 110);
      } else if (finish === "panelSeams") {
        // Recessed precision automotive / aerospace panel gap lines
        const seamU = Math.min(u, 1 - u);
        const seamV = Math.min(v, 1 - v);
        const d = Math.min(seamU, seamV);
        const groove = d < 0.018 ? d / 0.018 : 1;
        // Subtle fastener dots near corners
        const cornerD = Math.hypot(
          Math.min(Math.abs(u - 0.06), Math.abs(u - 0.94)),
          Math.min(Math.abs(v - 0.06), Math.abs(v - 0.94)),
        );
        const rivet = cornerD < 0.018 ? 0.55 : 1;
        const h = groove * rivet;
        writePx(idx, 40 + h * 195, 195 - h * 75);
      } else if (finish === "woodGrain") {
        // Quartersawn Sitka spruce / fine satin walnut grain along U
        const ring = Math.sin((v * 26 + 0.14 * Math.sin(u * Math.PI * 4)) * Math.PI);
        const fineFiber = Math.sin(v * 112 + u * 6.28318) * 0.25;
        const grain = 0.5 + 0.36 * ring + 0.14 * fineFiber;
        writePx(idx, 92 + grain * 105, 132 + (1 - grain) * 66);
      } else if (finish === "lacquer") {
        // Mirror-polished piano lacquer with whisper-subtle micro-sheen
        const micro = 0.5 + 0.5 * Math.sin(u * 24 + v * 18);
        writePx(idx, 126 + micro * 4, 24 + micro * 10);
      } else if (finish === "felt") {
        // Dense compressed Merino wool hammer felt / acoustic damper cloth
        const h1 = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const n1 = h1 - Math.floor(h1);
        const h2 = Math.sin((x + 31) * 39.346 + (y + 17) * 11.135) * 24634.6345;
        const n2 = h2 - Math.floor(h2);
        const tuft = 0.6 * n1 + 0.4 * n2;
        writePx(idx, 64 + tuft * 156, 224 + (1 - tuft) * 28);
      } else if (finish === "castBronze") {
        // Sand-cast Steinway bronze/iron harp plate micro-stipple
        const h1 = Math.sin(x * 19.19 + y * 47.73) * 43758.5453;
        const grit = h1 - Math.floor(h1);
        const dimple = 0.5 + 0.5 * Math.sin(u * 38) * Math.cos(v * 38);
        const val = 0.7 * grit + 0.3 * dimple;
        writePx(idx, 96 + val * 96, 86 + (1 - val) * 62);
      } else {
        // Performance semi-slick tire tread: 3 circumferential rain channels + angled sipes
        const ch1 = Math.abs(u - 0.28) < 0.042;
        const ch2 = Math.abs(u - 0.5) < 0.036;
        const ch3 = Math.abs(u - 0.72) < 0.042;
        const diag = ((v * 10 + (u < 0.5 ? u : 1 - u) * 2.2) % 1);
        const sipe = diag < 0.14 && u > 0.08 && u < 0.92;
        const isGroove = ch1 || ch2 || ch3 || sipe;
        writePx(idx, isGroove ? 38 : 222, isGroove ? 235 : 178);
      }
    }
  }

  const pair: RawSurfaceBufferPair = { bump, rough, size };
  rawBufferCache.set(finish, pair);
  return pair;
}

/**
 * Deterministically synthesize tileable bump & roughness DataTextures for
 * industrial CAD materials (carbon twill, brushed aluminum, hex mesh, panel
 * seams, performance tire tread). Shares 1 zero-copy pixel buffer per finish
 * across all repeat combinations (zero duplicate pixel math).
 */
export function getSurfaceTextures(
  finish: SurfaceFinish,
  repeatX = 4,
  repeatY = 4,
): SurfaceTexturePair {
  const key = `${finish}:${repeatX.toFixed(2)}:${repeatY.toFixed(2)}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const raw = getOrSynthesizeRawBuffers(finish);
  const pair: SurfaceTexturePair = {
    bumpMap: createByteTexture(raw.bump, raw.size, repeatX, repeatY),
    roughnessMap: createByteTexture(raw.rough, raw.size, repeatX, repeatY),
  };
  textureCache.set(key, pair);
  return pair;
}

export interface SurfaceMaterialOptions {
  finish?: SurfaceFinish;
  repeat?: [number, number];
  bumpScale?: number;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  side?: THREE.Side;
  glass?: boolean;
  tintHex?: number;
  opacity?: number;
  /** Keep natural material color untouched during focus[] tinting (e.g., rubber tires, calipers, LEDs). */
  lockColor?: boolean;
  /** Visual honesty flag: renders part as translucent frosted conceptual reconstruction. */
  inferred?: boolean;
}

/**
 * Create a physically enhanced Engine A material (satin clay, clearcoat
 * composite bodywork, carbon twill, brushed metal, or physical tinted glass)
 * that stays 100% compatible with stage.registerPart() focus/dim/theme transitions.
 */
export function createSurfaceMaterial(
  tone: MonochromeKey = "clayLight",
  opts: SurfaceMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const isGlass = Boolean(opts.glass);
  const isInferred = Boolean(opts.inferred);
  const usePhysical = isGlass || (opts.clearcoat ?? 0) > 0;
  const hex = opts.tintHex ?? MONOCHROME_TOKENS[tone];

  const isGraphite = tone === "graphite";
  const baseRough =
    opts.roughness ?? (isGlass ? 0.08 : isGraphite ? 0.48 : 0.62);
  const roughness = isInferred ? Math.max(baseRough, 0.58) : baseRough;
  const metalness =
    opts.metalness ?? (isGlass || isInferred ? 0.05 : isGraphite ? 0.24 : 0.1);

  let bumpMap: THREE.DataTexture | null = null;
  let roughnessMap: THREE.DataTexture | null = null;
  if (opts.finish) {
    const [rx, ry] = opts.repeat ?? [4, 4];
    const pair = getSurfaceTextures(opts.finish, rx, ry);
    bumpMap = pair.bumpMap;
    roughnessMap = pair.roughnessMap;
  }

  const baseOpacity = isInferred
    ? (opts.opacity ?? 0.5)
    : isGlass
      ? (opts.opacity ?? 0.34)
      : (opts.opacity ?? 1);
  const baseTransparent = isGlass || isInferred || baseOpacity < 0.995;

  const common: THREE.MeshStandardMaterialParameters = {
    color: hex,
    roughness,
    metalness,
    bumpMap,
    bumpScale: opts.bumpScale ?? (opts.finish === "tread" ? 0.018 : 0.008),
    roughnessMap,
    side: opts.side ?? THREE.FrontSide,
    transparent: baseTransparent,
    opacity: baseOpacity,
    depthWrite: !isGlass && !isInferred,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  };

  const mat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        ...common,
        clearcoat: opts.clearcoat ?? (isGlass ? 1.0 : 0.0),
        clearcoatRoughness: opts.clearcoatRoughness ?? (isGlass ? 0.06 : 0.16),
        reflectivity: isGlass ? 0.92 : 0.72,
      })
    : new THREE.MeshStandardMaterial(common);

  mat.userData.baseColorHex = hex;
  mat.userData.baseOpacity = baseOpacity;
  mat.userData.baseTransparent = baseTransparent;
  mat.userData.tone = tone;
  if (isGlass) {
    mat.userData.isGlass = true;
  }
  if (isInferred) {
    mat.userData.isInferred = true;
  }
  if (opts.lockColor) {
    mat.userData.lockColor = true;
  }
  return mat;
}
