import * as THREE from "three";
import {
  type AccentKey,
  resolveAccentHex,
} from "./materials.ts";
import { buildLiquidVolumeGeometry } from "./vessels.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 14: gasVolume                                                   */
/* -------------------------------------------------------------------------- */

export interface GasVolumeOptions {
  height: number;
  radius: number;
  y0?: number;
  openDeg?: number;
  startDeg?: number;
  color?: AccentKey | number;
  opacity?: number;
  segments?: number;
}

export interface GasVolumeHandle {
  group: THREE.Group;
  setHeight(h: number): void;
  setColor(hexOrAccent: AccentKey | number): void;
  setOpacity(o: number): void;
}

/**
 * Live compressible combustion / pneumatic cutaway gas cylinder along the Y-axis
 * with smooth dynamic height, color (e.g. cool intake blue -> fiery combustion
 * red), and opacity control without geometry reallocation.
 */
export function gasVolume(opts: GasVolumeOptions): GasVolumeHandle {
  const group = new THREE.Group();
  group.name = "gasVolume";
  group.userData.isGas = true;

  const initHeight = Math.max(0.01, opts.height);
  const radius = Math.max(0.01, opts.radius);
  const y0 = opts.y0 ?? 0;
  const openDeg = opts.openDeg ?? 132;
  const baseHex = resolveAccentHex(opts.color ?? "cobalt");
  const initOpacity = opts.opacity ?? 0.55;

  const geo = buildLiquidVolumeGeometry({
    height: 1,
    radius,
    y0: 0,
    openDeg,
    startDeg: opts.startDeg,
    segments: opts.segments,
  });

  const mat = new THREE.MeshStandardMaterial({
    color: baseHex,
    emissive: baseHex,
    emissiveIntensity: 0.28,
    roughness: 0.28,
    metalness: 0.02,
    transparent: true,
    opacity: initOpacity,
    depthWrite: false,
  });
  mat.userData.isGas = true;
  mat.userData.baseColorHex = baseHex;
  mat.userData.baseOpacity = initOpacity;
  mat.userData.baseTransparent = true;

  const scaleGroup = new THREE.Group();
  scaleGroup.name = "gasVolume_scale";
  scaleGroup.position.y = y0;
  group.add(scaleGroup);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "gasVolume_body";
  mesh.renderOrder = 3;
  mesh.userData.isGas = true;
  scaleGroup.add(mesh);

  const setHeight = (h: number): void => {
    const safeH = Number.isFinite(h) ? Math.max(0.01, h) : initHeight;
    scaleGroup.scale.y = safeH;
    group.userData.currentHeight = safeH;
  };

  const setColor = (hexOrAccent: AccentKey | number): void => {
    const hex = resolveAccentHex(hexOrAccent);
    mat.color.setHex(hex);
    mat.emissive.setHex(hex);
    mat.userData.baseColorHex = hex;
  };

  const setOpacity = (o: number): void => {
    const clamped = Number.isFinite(o) ? Math.max(0, Math.min(1, o)) : initOpacity;
    mat.userData.baseOpacity = clamped;
    mat.opacity = clamped;
  };

  setHeight(initHeight);

  group.userData.gasMesh = mesh;
  group.userData.scaleGroup = scaleGroup;
  group.userData.setHeight = setHeight;
  group.userData.setColor = setColor;
  group.userData.setOpacity = setOpacity;

  return { group, setHeight, setColor, setOpacity };
}
