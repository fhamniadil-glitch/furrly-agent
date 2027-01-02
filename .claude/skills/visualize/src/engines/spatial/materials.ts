import * as THREE from "three";

/* -------------------------------------------------------------------------- */
/*  Color Lock & Material Tokens                                              */
/* -------------------------------------------------------------------------- */

export const MONOCHROME_TOKENS = {
  clayLight: 0xf1f0ea,
  clayMid: 0xd6d4cc,
  clayDark: 0x9b9991,
  graphite: 0x4b4e54,
} as const;

export const ACCENT_TOKENS = {
  orange: 0xe05a1e,
  cobalt: 0x2563eb,
  ember: 0xef4444,
  teal: 0x0d9488,
  gold: 0xd69624,
} as const;

export type MonochromeKey = keyof typeof MONOCHROME_TOKENS;
export type AccentKey = keyof typeof ACCENT_TOKENS;
export type StudioTheme = "light" | "dark";

export const ARCHITECTURAL_EDGE_COLOR = 0x2d3036;
export const ARCHITECTURAL_EDGE_OPACITY = 0.22;
export const ARCHITECTURAL_EDGE_DIM_OPACITY = 0.08;
export const ARCHITECTURAL_EDGE_FOCUS_OPACITY = 0.38;

export const DEG2RAD = Math.PI / 180;

export function resolveAccentHex(color: AccentKey | number): number {
  return typeof color === "number" ? color : ACCENT_TOKENS[color];
}

export interface ClayMaterialOptions {
  roughness?: number;
  metalness?: number;
  side?: THREE.Side;
}

/**
 * Create a matte-clay or satin-metal architectural PBR material locked to the
 * 4 strict monochrome structural tokens.
 */
export function createClayMaterial(
  tone: MonochromeKey = "clayLight",
  opts: ClayMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const isGraphite = tone === "graphite";
  const roughness = opts.roughness ?? (isGraphite ? 0.56 : 0.78);
  const metalness = opts.metalness ?? (isGraphite ? 0.22 : 0.06);
  const hex = MONOCHROME_TOKENS[tone];

  const mat = new THREE.MeshStandardMaterial({
    color: hex,
    roughness,
    metalness,
    side: opts.side ?? THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  mat.userData.baseColorHex = hex;
  mat.userData.baseOpacity = 1;
  mat.userData.baseTransparent = false;
  mat.userData.tone = tone;
  return mat;
}

/**
 * Attach crisp thin architectural contour lines (`EdgesGeometry`) in muted
 * architectural charcoal to a structural mesh.
 */
export function addArchitecturalEdges(
  mesh: THREE.Mesh,
  thresholdDeg = 18,
  opts: { color?: number; opacity?: number } = {},
): THREE.LineSegments {
  const edgeGeo = new THREE.EdgesGeometry(mesh.geometry, thresholdDeg);
  const baseOpacity = opts.opacity ?? ARCHITECTURAL_EDGE_OPACITY;
  const lineMat = new THREE.LineBasicMaterial({
    color: opts.color ?? ARCHITECTURAL_EDGE_COLOR,
    transparent: true,
    opacity: baseOpacity,
    depthWrite: false,
  });
  lineMat.userData.isArchitecturalEdge = true;
  lineMat.userData.baseOpacity = baseOpacity;

  const lines = new THREE.LineSegments(edgeGeo, lineMat);
  lines.name = `${mesh.name || "solid"}_edges`;
  lines.userData.isArchitecturalEdge = true;
  lines.renderOrder = 2;
  mesh.add(lines);
  return lines;
}

export function configureSolidMesh(
  mesh: THREE.Mesh,
  thresholdDeg = 18,
): THREE.Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  addArchitecturalEdges(mesh, thresholdDeg);
  return mesh;
}
