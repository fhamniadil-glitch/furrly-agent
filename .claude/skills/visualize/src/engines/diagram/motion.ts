/* -------------------------------------------------------------------------- */
/*  Pure Math, Grid Snapping & Spring Physics                                 */
/* -------------------------------------------------------------------------- */

export interface Point2D {
  x: number;
  y: number;
}

export interface Rect2D {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpringState {
  value: number;
  velocity: number;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface Size2D {
  width: number;
  height: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  scale: number;
  visible: boolean;
}

/**
 * Deterministically snap a coordinate value to the nearest grid increment.
 */
export function snapToGrid(value: number, grid = 16): number {
  if (!Number.isFinite(value)) return 0;
  if (!Number.isFinite(grid) || grid <= 0) return value;
  const snapped = Math.round(value / grid) * grid;
  return snapped === 0 ? 0 : snapped;
}

/**
 * Exact closed-form damped harmonic spring integrator.
 * Defaults to critical damping (`damping = 2 * sqrt(stiffness)`), guaranteeing
 * monotonic convergence without overshoot, oscillation blowup, or NaN for any `dt >= 0`.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  dt: number,
  stiffness = 220,
  damping?: number,
): SpringState {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const val0 = Number.isFinite(state.value) ? state.value : safeTarget;
  const vel0 = Number.isFinite(state.velocity) ? state.velocity : 0;
  const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;

  if (safeDt === 0) {
    return { value: val0, velocity: vel0 };
  }

  const k = Number.isFinite(stiffness) && stiffness > 0 ? stiffness : 220;
  const omega = Math.sqrt(k);
  const c =
    damping != null && Number.isFinite(damping) && damping >= 0
      ? damping
      : 2 * omega;
  const zeta = c / (2 * omega);

  const x0 = val0 - safeTarget;
  const v0 = vel0;

  let x: number;
  let v: number;

  if (Math.abs(zeta - 1) < 1e-4) {
    // Critically damped closed form
    const exp = Math.exp(-omega * safeDt);
    const b = v0 + omega * x0;
    x = (x0 + b * safeDt) * exp;
    v = (v0 - omega * b * safeDt) * exp;
  } else if (zeta < 1) {
    // Underdamped closed form
    const wd = omega * Math.sqrt(Math.max(1e-9, 1 - zeta * zeta));
    const exp = Math.exp(-zeta * omega * safeDt);
    const cos = Math.cos(wd * safeDt);
    const sin = Math.sin(wd * safeDt);
    const A = x0;
    const B = (v0 + zeta * omega * x0) / wd;
    x = exp * (A * cos + B * sin);
    v =
      exp *
      ((-zeta * omega * A + wd * B) * cos + (-zeta * omega * B - wd * A) * sin);
  } else {
    // Overdamped closed form
    const s = omega * Math.sqrt(Math.max(1e-9, zeta * zeta - 1));
    const r1 = -zeta * omega + s;
    const r2 = -zeta * omega - s;
    const denom = r1 - r2;
    const c1 = (v0 - r2 * x0) / denom;
    const c2 = x0 - c1;
    const e1 = Math.exp(r1 * safeDt);
    const e2 = Math.exp(r2 * safeDt);
    x = c1 * e1 + c2 * e2;
    v = c1 * r1 * e1 + c2 * r2 * e2;
  }

  if (!Number.isFinite(x) || !Number.isFinite(v)) {
    return { value: safeTarget, velocity: 0 };
  }

  if (Math.abs(x) < 1e-4 && Math.abs(v) < 1e-4) {
    return { value: safeTarget, velocity: 0 };
  }

  return { value: safeTarget + x, velocity: v };
}

/**
 * Project a logical diagram point into viewport pixel coordinates.
 */
export function logicalToViewport(
  point: Point2D,
  camera: CameraState,
  viewport: Size2D,
  logicalSize: Size2D = { width: 1120, height: 640 },
): ProjectedPoint {
  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);
  const lw = Math.max(1, logicalSize.width);
  const lh = Math.max(1, logicalSize.height);
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0.05 ? camera.zoom : 1;

  const baseScale = Math.min(vw / lw, vh / lh);
  const scale = baseScale * zoom;
  const x = vw * 0.5 + (point.x - camera.x) * scale;
  const y = vh * 0.5 + (point.y - camera.y) * scale;
  const visible = x >= -40 && x <= vw + 40 && y >= -40 && y <= vh + 40;
  return { x, y, scale, visible };
}

/**
 * Inverse projection from viewport pixel coordinates back to logical diagram coordinates.
 */
export function viewportToLogical(
  point: Point2D,
  camera: CameraState,
  viewport: Size2D,
  logicalSize: Size2D = { width: 1120, height: 640 },
): Point2D {
  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);
  const lw = Math.max(1, logicalSize.width);
  const lh = Math.max(1, logicalSize.height);
  const zoom = Number.isFinite(camera.zoom) && camera.zoom > 0.05 ? camera.zoom : 1;

  const baseScale = Math.min(vw / lw, vh / lh);
  const scale = Math.max(1e-6, baseScale * zoom);
  return {
    x: camera.x + (point.x - vw * 0.5) / scale,
    y: camera.y + (point.y - vh * 0.5) / scale,
  };
}
