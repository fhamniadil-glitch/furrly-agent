import type { EditorialStage } from "./types.ts";
import type { CameraState, Point2D, Size2D } from "./motion.ts";

// Decode the camera actually on screen, including any gesture made since
// the authored preset. The world group has a uniform scale and translation.
export function diagramPose(view: Size2D, logical: Size2D, matrix: Pick<DOMMatrix, "a" | "e" | "f">) {
  const unit = Math.min(view.width / logical.width, view.height / logical.height);
  if (!(unit > 0 && matrix.a > 0)) return null;
  return {
    x: (view.width / 2 - matrix.e) / matrix.a,
    y: (view.height / 2 - matrix.f) / matrix.a,
    zoom: matrix.a / unit,
  };
}

export function adjustPose(pose: CameraState, unit: number, pan: Point2D, factor: number, cursor: Point2D) {
  const zoom = Math.min(2.4, Math.max(0.55, pose.zoom * factor));
  // The point under the pointer should project to the same screen pixel
  // before and after zoom, including at the zoom limits.
  const shift = (1 / pose.zoom - 1 / zoom) / unit;
  return {
    x: pose.x + pan.x / (unit * pose.zoom) + cursor.x * shift,
    y: pose.y + pan.y / (unit * pose.zoom) + cursor.y * shift,
    zoom,
  };
}

// Opt in without changing the Engine C interface or the embedded v4 runtime.
export function enableDiagramNavigation(stage: EditorialStage) {
  const { svg, logicalSize } = stage;
  const world = svg.querySelector<SVGGElement>(".ec-world");
  if (!world) return;
  let pending: CameraState | null = null;
  let previous = -Infinity;
  const clear = () => { pending = null; };
  function move(dx: number, dy: number, factor: number, x = 0, y = 0) {
    const matrix = world?.getCTM();
    const view = { width: svg.clientWidth, height: svg.clientHeight };
    if (!matrix) return;
    const pose = diagramPose(view, logicalSize, matrix);
    if (!pose) return;
    const now = performance.now();
    // Accumulate a fast trackpad burst against its target while the spring
    // is catching up. A new gesture starts at the current visible pose.
    const start = pending && now - previous < 180 ? pending : pose;
    previous = now;
    pending = adjustPose(start, matrix.a / pose.zoom, { x: dx, y: dy }, factor, { x, y });
    stage.setCamera(pending);
  }
  Object.assign(svg, { __studioNavigation: { move, clear } });
}
