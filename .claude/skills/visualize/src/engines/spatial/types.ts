import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  type AccentKey,
  type StudioTheme,
} from "./materials.ts";

/* -------------------------------------------------------------------------- */
/*  createStudioStage — Orthographic Museum Studio & Director Bridge          */
/* -------------------------------------------------------------------------- */

export interface CameraPresetConfig {
  position: [number, number, number];
  target: [number, number, number];
  zoom?: number;
}

export type StudioCameraMode = "ortho" | "telephoto";

export interface StudioStageOptions {
  theme?: StudioTheme;
  frustumSize?: number;
  /** "ortho" (default technical axonometric) or "telephoto" (26° studio product lens with natural depth). */
  cameraMode?: StudioCameraMode;
  /** Vertical field of view in degrees when cameraMode === "telephoto" (default 26°). */
  fov?: number;
  /** Enable real-time Ground-Truth Ambient Occlusion (GTAO) crevice shading (default true on WebGL2). */
  gtao?: boolean;
  /** GTAO blend intensity in light mode (default 0.54; dark mode automatically scales to 0.78×). */
  gtaoIntensity?: number;
  /** GTAO world-space sampling radius (default 0.30). */
  gtaoRadius?: number;
  cameraPresets?: Record<string, CameraPresetConfig>;
  initialCamera?: string;
  pixelRatioCap?: number;
}

export interface RegisterPartOptions {
  anchor?: [number, number, number];
  accent?: AccentKey;
  /** Visual honesty flag: renders this part as a translucent frosted conceptual reconstruction. */
  inferred?: boolean;
}

export interface ScreenBounds {
  x: number;
  y: number;
  w: number;
  h: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface ProjectedAnchor {
  x: number;
  y: number;
  visible: boolean;
}

export interface StudioStage {
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  root: THREE.Group;
  registerPart(
    id: string,
    obj: THREE.Object3D,
    opts?: RegisterPartOptions,
  ): void;
  setFocus(
    ids: string[] | null,
    accentOverrides?: Record<string, AccentKey>,
  ): void;
  setReveal(ids: string[] | null): void;
  goToCamera(preset: string, zoom?: number): void;
  resetCamera(): void;
  /** Glide to a view that fits these parts, keeping the current viewing direction. */
  frameParts(ids: string[]): void;
  /** Glide every solid part to bare steel, or back to its authored colours. */
  setFinish(finish: "steel" | null): void;
  /** Draw the model as moving outlines while an answer is prepared, then build it back. */
  setWorking(on: boolean): void;
  setCameraPreset(name: string, config: CameraPresetConfig): void;
  getRegisteredIds(): string[];
  getInferredIds(): string[];
  getAbsentIds(): string[];
  getCameraPresets(): string[];
  getSubjectBounds(): ScreenBounds | null;
  projectAnchor(id: string): ProjectedAnchor | null;
  setTheme(theme: StudioTheme): void;
  render(dt: number): void;
  resize(): void;
  dispose(): void;
}
