import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  type CameraPresetConfig,
  type StudioCameraMode,
  type StudioStageOptions,
} from "./types.ts";

export const DEFAULT_CAMERA_PRESETS: Record<string, CameraPresetConfig> = {
  hero: { position: [8.5, 4.8, 9.2], target: [0, 0, 0], zoom: 1.0 },
  iso: { position: [8.5, 4.8, 9.2], target: [0, 0, 0], zoom: 1.0 },
  side: { position: [0, 0.7, 12.5], target: [0, 0, 0], zoom: 1.05 },
  front: { position: [-11.0, 2.2, 5.5], target: [0, 0, 0], zoom: 1.05 },
  intake: { position: [-10.5, 2.6, 6.2], target: [-1.4, 0, 0], zoom: 1.25 },
  rear: { position: [11.0, 2.2, 5.5], target: [0, 0, 0], zoom: 1.05 },
  exhaust: { position: [10.5, 2.4, 6.0], target: [1.6, 0, 0], zoom: 1.25 },
  top: { position: [0, 12.5, 2.4], target: [0, 0, 0], zoom: 1.0 },
  closeup: { position: [2.4, 2.2, 7.2], target: [0, 0, 0], zoom: 1.45 },
};

export interface CameraTransition {
  targetPos: THREE.Vector3;
  targetLookAt: THREE.Vector3;
  targetZoom: number;
}

export function createCamera(canvas: HTMLCanvasElement, opts: StudioStageOptions, frustumSize: number) {
  // Studio Camera (Orthographic technical axonometric OR 26° telephoto studio lens)
  const getViewportSize = (): { width: number; height: number } => {
    const w = canvas.clientWidth || canvas.width || 800;
    const h = canvas.clientHeight || canvas.height || 600;
    return { width: Math.max(1, w), height: Math.max(1, h) };
  };

  const { width: initW, height: initH } = getViewportSize();
  const initAspect = initW / initH;
  const cameraMode: StudioCameraMode = opts.cameraMode ?? "ortho";
  const camera: THREE.OrthographicCamera | THREE.PerspectiveCamera =
    cameraMode === "telephoto"
      ? new THREE.PerspectiveCamera(opts.fov ?? 26, initAspect, 0.2, 120)
      : new THREE.OrthographicCamera(
          (-frustumSize * initAspect) / 2,
          (frustumSize * initAspect) / 2,
          frustumSize / 2,
          -frustumSize / 2,
          0.2,
          120,
        );
  return { camera, getViewportSize, initW, initH };
}

export function createOrbitControls(camera: THREE.Camera, canvas: HTMLCanvasElement) {
  // Smooth damped OrbitControls
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minZoom = 0.45;
  controls.maxZoom = 4.2;
  if (camera instanceof THREE.PerspectiveCamera) {
    controls.minDistance = 2.0;
    controls.maxDistance = 42.0;
  }
  controls.maxPolarAngle = Math.PI * 0.88;
  controls.minPolarAngle = Math.PI * 0.06;
  return controls;
}
