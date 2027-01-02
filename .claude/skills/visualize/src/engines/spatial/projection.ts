import * as THREE from "three";
import {
  type ScreenBounds,
  type ProjectedAnchor,
} from "./types.ts";

const _anchorProjVec = new THREE.Vector3();
const _anchorTmpBox = new THREE.Box3();

/**
 * Project a registered part's local anchor (or bounding-box center) into screen
 * pixel coordinates using the part object's own world matrix so callouts track
 * moving/animated parts automatically.
 */
export function projectObjectAnchor(
  object: THREE.Object3D,
  anchor: THREE.Vector3 | undefined,
  camera: THREE.Camera,
  width: number,
  height: number,
  isRevealed = true,
): ProjectedAnchor {
  object.updateWorldMatrix(true, false);
  camera.updateMatrixWorld(true);

  if (anchor) {
    _anchorProjVec.copy(anchor).applyMatrix4(object.matrixWorld);
  } else {
    _anchorTmpBox.setFromObject(object);
    if (_anchorTmpBox.isEmpty()) {
      object.getWorldPosition(_anchorProjVec);
    } else {
      _anchorTmpBox.getCenter(_anchorProjVec);
    }
  }

  _anchorProjVec.project(camera);
  const x = (_anchorProjVec.x * 0.5 + 0.5) * width;
  const y = (-_anchorProjVec.y * 0.5 + 0.5) * height;
  const visible =
    object.visible &&
    isRevealed &&
    _anchorProjVec.z >= -1 &&
    _anchorProjVec.z <= 1 &&
    x >= -48 &&
    x <= width + 48 &&
    y >= -48 &&
    y <= height + 48;

  return { x, y, visible };
}


export function measureSubjectBounds(
  root: THREE.Object3D,
  camera: THREE.Camera,
  parts: Iterable<{ object: THREE.Object3D; revealAlpha: number }>,
  viewport: { width: number; height: number },
  _cornerVec: THREE.Vector3,
): ScreenBounds | null {
  root.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const { width, height } = viewport;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let found = false;

  const walk = (node: THREE.Object3D): void => {
    if (!node.visible) return;
    if (node.userData.isAirVolume || node.userData.isFlowRibbon || node.userData.isJetPlume) return;
    if (node instanceof THREE.Mesh && node.geometry) {
      const geo = node.geometry as THREE.BufferGeometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const bb = geo.boundingBox;
      if (bb && !bb.isEmpty()) {
        const xs = [bb.min.x, bb.max.x];
        const ys = [bb.min.y, bb.max.y];
        const zs = [bb.min.z, bb.max.z];
        for (const x of xs) {
          for (const y of ys) {
            for (const z of zs) {
              _cornerVec.set(x, y, z).applyMatrix4(node.matrixWorld).project(camera);
              if (_cornerVec.z < -1 || _cornerVec.z > 1) continue;
              const sx = (_cornerVec.x * 0.5 + 0.5) * width;
              const sy = (-_cornerVec.y * 0.5 + 0.5) * height;
              if (sx < minX) minX = sx;
              if (sx > maxX) maxX = sx;
              if (sy < minY) minY = sy;
              if (sy > maxY) maxY = sy;
              found = true;
            }
          }
        }
      }
    }
    for (const child of node.children) walk(child);
  };

  for (const part of parts) {
    if (!part.object.visible || part.revealAlpha <= 0.05) continue;
    walk(part.object);
  }
  if (!found || !Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const left = Math.round(minX);
  const right = Math.round(maxX);
  const top = Math.round(minY);
  const bottom = Math.round(maxY);
  return { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top), left, right, top, bottom };
}
