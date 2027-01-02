import {
  type Point2D,
  type Rect2D,
} from "./motion.ts";

/* -------------------------------------------------------------------------- */
/*  Zero-Overlap Orthogonal Router & Polyline Sampling                        */
/* -------------------------------------------------------------------------- */

export type PortSide = "left" | "right" | "top" | "bottom" | "auto";
export type ResolvedPortSide = "left" | "right" | "top" | "bottom";

export interface RouteOrthogonalOptions {
  fromSide?: PortSide;
  toSide?: PortSide;
  radius?: number;
  padding?: number;
  stub?: number;
  bendOffset?: number;
}

export interface RoutedOrthogonalPath {
  points: Point2D[];
  path: string;
  length: number;
  midpoint: Point2D;
  fromSide: ResolvedPortSide;
  toSide: ResolvedPortSide;
}

function toRect(input: Rect2D | Point2D): Rect2D {
  if ("w" in input && "h" in input) {
    return { x: input.x, y: input.y, w: Math.max(0, input.w), h: Math.max(0, input.h) };
  }
  return { x: input.x, y: input.y, w: 0, h: 0 };
}

function rectCenter(r: Rect2D): Point2D {
  return { x: r.x + r.w * 0.5, y: r.y + r.h * 0.5 };
}

function inflateRect(r: Rect2D, pad: number): Rect2D {
  return {
    x: r.x - pad,
    y: r.y - pad,
    w: r.w + pad * 2,
    h: r.h + pad * 2,
  };
}

function rectsNearlyEqual(a: Rect2D, b: Rect2D): boolean {
  return (
    Math.abs(a.x - b.x) < 1 &&
    Math.abs(a.y - b.y) < 1 &&
    Math.abs(a.w - b.w) < 1 &&
    Math.abs(a.h - b.h) < 1
  );
}

function pointInsideRect(p: Point2D, r: Rect2D, eps = 1e-4): boolean {
  return p.x > r.x + eps && p.x < r.x + r.w - eps && p.y > r.y + eps && p.y < r.y + r.h - eps;
}

/**
 * Exact intersection check between an orthogonal (or axis-aligned) segment [a, b]
 * and an axis-aligned rectangle `r` (open interior to permit touching perimeter lanes).
 */
export function segmentIntersectsRect(a: Point2D, b: Point2D, r: Rect2D): boolean {
  const eps = 1e-3;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);

  // Quick AABB reject
  if (maxX <= r.x + eps || minX >= r.x + r.w - eps) return false;
  if (maxY <= r.y + eps || minY >= r.y + r.h - eps) return false;

  // Horizontal segment
  if (Math.abs(a.y - b.y) <= eps) {
    return a.y > r.y + eps && a.y < r.y + r.h - eps && maxX > r.x + eps && minX < r.x + r.w - eps;
  }
  // Vertical segment
  if (Math.abs(a.x - b.x) <= eps) {
    return a.x > r.x + eps && a.x < r.x + r.w - eps && maxY > r.y + eps && minY < r.y + r.h - eps;
  }

  // Fallback Liang-Barsky for general segments
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const checks: [number, number][] = [
    [-dx, a.x - (r.x + eps)],
    [dx, r.x + r.w - eps - a.x],
    [-dy, a.y - (r.y + eps)],
    [dy, r.y + r.h - eps - a.y],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function resolvePortSide(
  from: Rect2D,
  to: Rect2D,
  side: PortSide | undefined,
  isTarget: boolean,
): ResolvedPortSide {
  if (side && side !== "auto") return side;
  const fc = rectCenter(from);
  const tc = rectCenter(to);
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    if (!isTarget) return dx >= 0 ? "right" : "left";
    return dx >= 0 ? "left" : "right";
  }
  if (!isTarget) return dy >= 0 ? "bottom" : "top";
  return dy >= 0 ? "top" : "bottom";
}

function portAnchor(rect: Rect2D, side: ResolvedPortSide): Point2D {
  switch (side) {
    case "left":
      return { x: rect.x, y: rect.y + rect.h * 0.5 };
    case "right":
      return { x: rect.x + rect.w, y: rect.y + rect.h * 0.5 };
    case "top":
      return { x: rect.x + rect.w * 0.5, y: rect.y };
    case "bottom":
      return { x: rect.x + rect.w * 0.5, y: rect.y + rect.h };
  }
}

function sideNormal(side: ResolvedPortSide): Point2D {
  switch (side) {
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
    case "top":
      return { x: 0, y: -1 };
    case "bottom":
      return { x: 0, y: 1 };
  }
}

function simplifyOrthogonalPoints(raw: Point2D[]): Point2D[] {
  const dedup: Point2D[] = [];
  for (const pt of raw) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.5) {
      dedup.push({ x: pt.x, y: pt.y });
    }
  }
  if (dedup.length <= 2) return dedup;

  const out: Point2D[] = [dedup[0]!];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = dedup[i]!;
    const c = dedup[i + 1]!;
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) {
      out.push(b);
    }
  }
  out.push(dedup[dedup.length - 1]!);
  return out;
}

function pathHitsAnyRect(pts: Point2D[], rects: Rect2D[]): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    for (const r of rects) {
      if (segmentIntersectsRect(a, b, r)) return true;
    }
  }
  return false;
}

function polylineLength(pts: Point2D[]): number {
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

function countBends(pts: Point2D[]): number {
  return Math.max(0, pts.length - 2);
}

/**
 * Build a crisp rounded-corner SVG path string `d` from an orthogonal polyline.
 */
export function buildRoundedOrthogonalPath(points: Point2D[], radius = 10): string {
  if (points.length === 0) return "";
  const p0 = points[0]!;
  if (points.length === 1) return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)}`;

  const rMax = Math.max(0, radius);
  const parts: string[] = [`M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)}`];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const next = points[i + 1]!;

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    if (len1 < 1e-4 || len2 < 1e-4 || rMax <= 0.1) {
      parts.push(`L ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`);
      continue;
    }

    const r = Math.min(rMax, len1 * 0.45, len2 * 0.45);
    const inX = curr.x - (dx1 / len1) * r;
    const inY = curr.y - (dy1 / len1) * r;
    const outX = curr.x + (dx2 / len2) * r;
    const outY = curr.y + (dy2 / len2) * r;

    parts.push(`L ${inX.toFixed(2)} ${inY.toFixed(2)}`);
    parts.push(
      `Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${outX.toFixed(2)} ${outY.toFixed(2)}`,
    );
  }

  const last = points[points.length - 1]!;
  parts.push(`L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`);
  return parts.join(" ");
}

/**
 * Sample an exact position and heading angle along a polyline at normalized `t ∈ [0..1]`.
 */
export function samplePolyline(
  points: Point2D[],
  t: number,
): { x: number; y: number; angle: number } {
  if (points.length === 0) return { x: 0, y: 0, angle: 0 };
  if (points.length === 1) return { x: points[0]!.x, y: points[0]!.y, angle: 0 };

  const clamped = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  const lengths: number[] = [];
  let total = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    lengths.push(len);
    total += len;
  }

  if (total <= 1e-6) {
    const first = points[0]!;
    return { x: first.x, y: first.y, angle: 0 };
  }

  const targetDist = clamped * total;
  let accum = 0;

  for (let i = 0; i < lengths.length; i++) {
    const segLen = lengths[i]!;
    const a = points[i]!;
    const b = points[i + 1]!;
    if (accum + segLen >= targetDist || i === lengths.length - 1) {
      const localT = segLen > 1e-6 ? Math.max(0, Math.min(1, (targetDist - accum) / segLen)) : 0;
      return {
        x: a.x + (b.x - a.x) * localT,
        y: a.y + (b.y - a.y) * localT,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    accum += segLen;
  }

  const last = points[points.length - 1]!;
  const prev = points[points.length - 2]!;
  return {
    x: last.x,
    y: last.y,
    angle: Math.atan2(last.y - prev.y, last.x - prev.x),
  };
}

/* -------------------------------------------------------------------------- */
/*  Smooth Cubic Bézier Threads & Kinetic Lift-Arc Pure Math                  */
/* -------------------------------------------------------------------------- */

export interface CubicBezierCurve {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  p3: Point2D;
  d: string;
  midpoint: Point2D;
}

/**
 * Sample an exact position and tangent heading angle along a cubic Bézier curve
 * at normalized `t ∈ [0..1]`.
 */
export function sampleCubicBezier(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number,
): { x: number; y: number; angle: number } {
  const u = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  const inv = 1 - u;
  const inv2 = inv * inv;
  const inv3 = inv2 * inv;
  const u2 = u * u;
  const u3 = u2 * u;

  const x = inv3 * p0.x + 3 * inv2 * u * p1.x + 3 * inv * u2 * p2.x + u3 * p3.x;
  const y = inv3 * p0.y + 3 * inv2 * u * p1.y + 3 * inv * u2 * p2.y + u3 * p3.y;

  const dx =
    3 * inv2 * (p1.x - p0.x) +
    6 * inv * u * (p2.x - p1.x) +
    3 * u2 * (p3.x - p2.x);
  const dy =
    3 * inv2 * (p1.y - p0.y) +
    6 * inv * u * (p2.y - p1.y) +
    3 * u2 * (p3.y - p2.y);

  const angle = Math.abs(dx) < 1e-7 && Math.abs(dy) < 1e-7 ? 0 : Math.atan2(dy, dx);
  return { x, y, angle };
}

/**
 * Build a vertical-tangent S-curve cubic Bézier arc between two points.
 * Zero right-angle zigzags, crisp vertical arrival and departure tangents.
 */
export function buildArcBezier(
  from: Point2D,
  to: Point2D,
  curveDip?: number,
): CubicBezierCurve {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const sign = dy >= 0 ? 1 : -1;
  const handle =
    curveDip != null && Number.isFinite(curveDip) && curveDip > 0
      ? curveDip
      : Math.max(38, Math.min(132, Math.abs(dy) * 0.52 + Math.abs(dx) * 0.08));

  const p0: Point2D = { x: from.x, y: from.y };
  const p1: Point2D = { x: from.x, y: from.y + sign * handle };
  const p2: Point2D = { x: to.x, y: to.y - sign * handle };
  const p3: Point2D = { x: to.x, y: to.y };

  const d = `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} C ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}, ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`;
  const mid = sampleCubicBezier(p0, p1, p2, p3, 0.5);
  return { p0, p1, p2, p3, d, midpoint: { x: mid.x, y: mid.y } };
}

/**
 * Parabolic/sinusoidal vertical lift offset for a tile arcing over neighbors.
 * Returns `0` at travel endpoints (`0` and `1`) and `-peakHeight` at midpoint (`0.5`).
 */
export function computeLiftArcOffset(travelProgress: number, peakHeight = 32): number {
  if (!Number.isFinite(travelProgress) || !Number.isFinite(peakHeight) || peakHeight <= 0) {
    return 0;
  }
  const u = Math.max(0, Math.min(1, travelProgress));
  const lift = -peakHeight * Math.sin(Math.PI * u);
  return Math.abs(lift) < 1e-6 ? 0 : lift;
}

export interface FlowPipeGeometry {
  start: Point2D;
  p1: Point2D;
  p2: Point2D;
  end: Point2D;
  d: string;
  midpoint: Point2D;
  normal: Point2D;
  labelPos: Point2D;
  endAngle: number;
  arrowPath: string;
}

/**
 * Preserves the caller's exact casing for FlowPipe labels (e.g. "SYN", "ACK 2", "seq=1").
 */
export function formatFlowPipeLabel(label: string | undefined): string {
  return label ?? "";
}

/**
 * Computes cubic Bézier curve, canonical perpendicular lane offset (so bidirectional
 * pipes between the same two endpoints using +offset / -offset run in parallel lanes
 * separated by 2*|offset| and never overlap), outward label placement, and directional
 * arrival chevron path for a FlowPipe.
 */
export function computeFlowPipeGeometry(
  from: Point2D,
  to: Point2D,
  laneOffset = 0,
): FlowPipeGeometry {
  const rawDx = to.x - from.x;
  const rawDy = to.y - from.y;
  const dist = Math.hypot(rawDx, rawDy);
  const safeOffset = Number.isFinite(laneOffset) ? laneOffset : 0;

  // Canonical undirected axis so (A->B, -14) and (B->A, +14) map to opposite sides
  let cdx = rawDx;
  let cdy = rawDy;
  if (cdx < -1e-6 || (Math.abs(cdx) <= 1e-6 && cdy < 0)) {
    cdx = -cdx;
    cdy = -cdy;
  }
  const normal: Point2D =
    dist > 1e-6 ? { x: -cdy / dist, y: cdx / dist } : { x: 0, y: 1 };

  const start: Point2D = {
    x: from.x + normal.x * safeOffset,
    y: from.y + normal.y * safeOffset,
  };
  const end: Point2D = {
    x: to.x + normal.x * safeOffset,
    y: to.y + normal.y * safeOffset,
  };

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  let p1: Point2D;
  let p2: Point2D;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const h = Math.max(30, Math.abs(dx) * 0.42);
    const s = dx >= 0 ? 1 : -1;
    p1 = { x: start.x + s * h, y: start.y };
    p2 = { x: end.x - s * h, y: end.y };
  } else {
    const h = Math.max(30, Math.abs(dy) * 0.42);
    const s = dy >= 0 ? 1 : -1;
    p1 = { x: start.x, y: start.y + s * h };
    p2 = { x: end.x, y: end.y - s * h };
  }

  const d = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} C ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}, ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  const midSample = sampleCubicBezier(start, p1, p2, end, 0.5);
  const midpoint: Point2D = { x: midSample.x, y: midSample.y };

  let labelPos: Point2D;
  if (Math.abs(safeOffset) < 1e-6) {
    labelPos = { x: midpoint.x, y: midpoint.y - 10 };
  } else {
    const dir = safeOffset > 0 ? 1 : -1;
    const ox = normal.x * dir;
    const oy = normal.y * dir;
    if (Math.abs(oy) >= Math.abs(ox)) {
      labelPos = { x: midpoint.x, y: midpoint.y + (oy > 0 ? 15 : -10) };
    } else {
      labelPos = { x: midpoint.x + ox * 16, y: midpoint.y + 3 };
    }
  }

  const nearEnd = sampleCubicBezier(start, p1, p2, end, 0.995);
  const endAngle =
    dist > 1e-6
      ? Math.hypot(end.x - nearEnd.x, end.y - nearEnd.y) > 1e-6
        ? nearEnd.angle
        : Math.atan2(dy, dx)
      : 0;
  const arrowLen = 7.5;
  const arrowWing = 4.2;
  const cos = Math.cos(endAngle);
  const sin = Math.sin(endAngle);
  const lx = end.x - cos * arrowLen - sin * arrowWing;
  const ly = end.y - sin * arrowLen + cos * arrowWing;
  const rx = end.x - cos * arrowLen + sin * arrowWing;
  const ry = end.y - sin * arrowLen - cos * arrowWing;
  const arrowPath = `M ${lx.toFixed(2)} ${ly.toFixed(2)} L ${end.x.toFixed(2)} ${end.y.toFixed(2)} L ${rx.toFixed(2)} ${ry.toFixed(2)}`;

  return { start, p1, p2, end, d, midpoint, normal, labelPos, endAngle, arrowPath };
}

function dedupeSorted(values: number[], tol = 1.5): number[] {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    const prev = out[out.length - 1];
    if (prev === undefined || Math.abs(v - prev) > tol) {
      out.push(v);
    }
  }
  return out;
}

/**
 * Deterministic A* shortest-bend Manhattan pathfinder on the obstacle visibility grid.
 */
function routeOrthogonalVisibilityAStar(
  start: Point2D,
  end: Point2D,
  inflatedObstacles: Rect2D[],
  fromRect: Rect2D,
  toRect: Rect2D,
  margin: number,
): Point2D[] | null {
  const rawXs: number[] = [start.x, end.x, (start.x + end.x) * 0.5];
  const rawYs: number[] = [start.y, end.y, (start.y + end.y) * 0.5];

  let minX = Math.min(start.x, end.x, fromRect.x, toRect.x);
  let maxX = Math.max(start.x, end.x, fromRect.x + fromRect.w, toRect.x + toRect.w);
  let minY = Math.min(start.y, end.y, fromRect.y, toRect.y);
  let maxY = Math.max(start.y, end.y, fromRect.y + fromRect.h, toRect.y + toRect.h);

  for (const r of inflatedObstacles) {
    rawXs.push(r.x, r.x + r.w);
    rawYs.push(r.y, r.y + r.h);
    minX = Math.min(minX, r.x);
    maxX = Math.max(maxX, r.x + r.w);
    minY = Math.min(minY, r.y);
    maxY = Math.max(maxY, r.y + r.h);
  }

  rawXs.push(minX - margin, maxX + margin);
  rawYs.push(minY - margin, maxY + margin);

  const xs = dedupeSorted(rawXs);
  const ys = dedupeSorted(rawYs);

  const findNearest = (arr: number[], v: number): number => {
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < arr.length; i++) {
      const d = Math.abs(arr[i]! - v);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const sx = findNearest(xs, start.x);
  const sy = findNearest(ys, start.y);
  const gx = findNearest(xs, end.x);
  const gy = findNearest(ys, end.y);

  // State key: (ix, iy, dir) where dir = 0 (none), 1 (horiz), 2 (vert)
  const strideY = xs.length;
  const strideD = xs.length * ys.length;
  const encode = (ix: number, iy: number, d: number): number => d * strideD + iy * strideY + ix;

  const gScore = new Map<number, number>();
  const fScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const openSet: number[] = [];
  const inOpen = new Set<number>();
  const closed = new Set<number>();

  const startKey = encode(sx, sy, 0);
  gScore.set(startKey, 0);
  const h0 = Math.abs(xs[gx]! - xs[sx]!) + Math.abs(ys[gy]! - ys[sy]!);
  fScore.set(startKey, h0);
  openSet.push(startKey);
  inOpen.add(startKey);

  const BEND_PENALTY = 28;
  const dirs: [number, number, number][] = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 2],
    [0, -1, 2],
  ];

  let foundKey = -1;
  let iter = 0;
  const maxIter = Math.min(12000, strideD * 6 + 200);

  while (openSet.length > 0 && iter++ < maxIter) {
    // Pick lowest fScore deterministically
    let bestPos = 0;
    let bestF = fScore.get(openSet[0]!) ?? Infinity;
    for (let i = 1; i < openSet.length; i++) {
      const f = fScore.get(openSet[i]!) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        bestPos = i;
      }
    }
    const currKey = openSet.splice(bestPos, 1)[0]!;
    inOpen.delete(currKey);
    if (closed.has(currKey)) continue;
    closed.add(currKey);

    const d = Math.floor(currKey / strideD);
    const rem = currKey % strideD;
    const iy = Math.floor(rem / strideY);
    const ix = rem % strideY;

    if (ix === gx && iy === gy) {
      foundKey = currKey;
      break;
    }

    const currPt: Point2D = { x: xs[ix]!, y: ys[iy]! };
    const currG = gScore.get(currKey) ?? Infinity;

    for (const [dx, dy, nextDir] of dirs) {
      const nx = ix + dx;
      const ny = iy + dy;
      if (nx < 0 || nx >= xs.length || ny < 0 || ny >= ys.length) continue;

      const nextPt: Point2D = { x: xs[nx]!, y: ys[ny]! };

      // Ensure segment stays strictly outside every inflated obstacle
      let blocked = false;
      for (const obs of inflatedObstacles) {
        if (segmentIntersectsRect(currPt, nextPt, obs)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const nextKey = encode(nx, ny, nextDir);
      if (closed.has(nextKey)) continue;

      const dist = Math.abs(nextPt.x - currPt.x) + Math.abs(nextPt.y - currPt.y);
      const bendCost = d !== 0 && d !== nextDir ? BEND_PENALTY : 0;
      const tentativeG = currG + dist + bendCost;

      if (tentativeG < (gScore.get(nextKey) ?? Infinity)) {
        cameFrom.set(nextKey, currKey);
        gScore.set(nextKey, tentativeG);
        const h = Math.abs(xs[gx]! - nextPt.x) + Math.abs(ys[gy]! - nextPt.y);
        fScore.set(nextKey, tentativeG + h);
        if (!inOpen.has(nextKey)) {
          openSet.push(nextKey);
          inOpen.add(nextKey);
        }
      }
    }
  }

  if (foundKey < 0) return null;

  const rev: Point2D[] = [];
  let k: number | undefined = foundKey;
  while (k !== undefined) {
    const rem = k % strideD;
    const iy = Math.floor(rem / strideY);
    const ix = rem % strideY;
    rev.push({ x: xs[ix]!, y: ys[iy]! });
    k = cameFrom.get(k);
  }
  rev.reverse();
  return rev;
}

/**
 * Pure deterministic zero-overlap orthogonal router.
 * Computes a clean Manhattan path with rounded corners (`radius = 10`) that
 * routes around all obstacle bounding boxes with `padding`.
 */
export function routeOrthogonal(
  fromBox: Rect2D | Point2D,
  toBox: Rect2D | Point2D,
  obstacles: Rect2D[] = [],
  opts: RouteOrthogonalOptions = {},
): RoutedOrthogonalPath {
  const fromRect = toRect(fromBox);
  const toRectBox = toRect(toBox);

  const radius = opts.radius ?? 10;
  const padding = opts.padding ?? 12;
  const stub = opts.stub ?? 18;
  const bendOffset = opts.bendOffset ?? 0;

  const fromSide = resolvePortSide(fromRect, toRectBox, opts.fromSide, false);
  const toSide = resolvePortSide(fromRect, toRectBox, opts.toSide, true);

  const pStart = portAnchor(fromRect, fromSide);
  const pEnd = portAnchor(toRectBox, toSide);
  const nStart = sideNormal(fromSide);
  const nEnd = sideNormal(toSide);

  // Filter out source/target boxes themselves from obstacle list, then inflate
  const rawObstacles = obstacles.filter(
    (o) =>
      o.w > 0 &&
      o.h > 0 &&
      !rectsNearlyEqual(o, fromRect) &&
      !rectsNearlyEqual(o, toRectBox) &&
      !pointInsideRect(pStart, o) &&
      !pointInsideRect(pEnd, o),
  );
  const inflated = rawObstacles.map((o) => inflateRect(o, padding));

  // Choose stub distance carefully so stubs stay clear when boxes are very close
  const rawGap = Math.hypot(pEnd.x - pStart.x, pEnd.y - pStart.y);
  const effStub = Math.min(stub, Math.max(6, rawGap * 0.35));

  const sStart: Point2D = {
    x: pStart.x + nStart.x * effStub,
    y: pStart.y + nStart.y * effStub,
  };
  const sEnd: Point2D = {
    x: pEnd.x + nEnd.x * effStub,
    y: pEnd.y + nEnd.y * effStub,
  };

  // Build clean candidate orthogonal paths first (fast path for unobstructed diagrams)
  const midX = (sStart.x + sEnd.x) * 0.5 + bendOffset;
  const midY = (sStart.y + sEnd.y) * 0.5 + bendOffset;

  const candidates: Point2D[][] = [];

  // Straight alignment if collinear and facing each other cleanly
  if (Math.abs(pStart.x - pEnd.x) < 1 && (fromSide === "bottom" || fromSide === "top")) {
    candidates.push([pStart, pEnd]);
  }
  if (Math.abs(pStart.y - pEnd.y) < 1 && (fromSide === "left" || fromSide === "right")) {
    candidates.push([pStart, pEnd]);
  }

  // Standard 2-bend Z/S routes (preferred for Stripe/Linear orthogonal symmetry)
  if (fromSide === "top" || fromSide === "bottom") {
    candidates.push([pStart, sStart, { x: sStart.x, y: midY }, { x: sEnd.x, y: midY }, sEnd, pEnd]);
    candidates.push([pStart, sStart, { x: sEnd.x, y: sStart.y }, sEnd, pEnd]);
    candidates.push([pStart, sStart, { x: sStart.x, y: sEnd.y }, sEnd, pEnd]);
    candidates.push([pStart, sStart, { x: midX, y: sStart.y }, { x: midX, y: sEnd.y }, sEnd, pEnd]);
  } else {
    candidates.push([pStart, sStart, { x: midX, y: sStart.y }, { x: midX, y: sEnd.y }, sEnd, pEnd]);
    candidates.push([pStart, sStart, { x: sStart.x, y: sEnd.y }, sEnd, pEnd]);
    candidates.push([pStart, sStart, { x: sEnd.x, y: sStart.y }, sEnd, pEnd]);
    candidates.push([pStart, sStart, { x: sStart.x, y: midY }, { x: sEnd.x, y: midY }, sEnd, pEnd]);
  }

  // Evaluate unobstructed candidates by weighted length + bend count
  let bestPoints: Point2D[] | null = null;
  let bestScore = Infinity;

  for (const cand of candidates) {
    const simplified = simplifyOrthogonalPoints(cand);
    if (pathHitsAnyRect(simplified, inflated)) continue;
    const score = polylineLength(simplified) + countBends(simplified) * 26;
    if (score < bestScore) {
      bestScore = score;
      bestPoints = simplified;
    }
  }

  // If all direct candidates intersect an obstacle, invoke deterministic visibility A*!
  if (!bestPoints) {
    // Ensure A* endpoints are outside inflated obstacles if a stub landed inside one
    const aStar = routeOrthogonalVisibilityAStar(
      sStart,
      sEnd,
      inflated,
      fromRect,
      toRectBox,
      Math.max(padding + 12, 24),
    );
    if (aStar && aStar.length >= 2) {
      const full = simplifyOrthogonalPoints([pStart, ...aStar, pEnd]);
      if (!pathHitsAnyRect(full, inflated)) {
        bestPoints = full;
      }
    }
  }

  // Perimeter detour fallback if stubs themselves sit tight against an obstacle
  if (!bestPoints) {
    let minX = Math.min(pStart.x, pEnd.x, fromRect.x, toRectBox.x);
    let maxX = Math.max(pStart.x, pEnd.x, fromRect.x + fromRect.w, toRectBox.x + toRectBox.w);
    let minY = Math.min(pStart.y, pEnd.y, fromRect.y, toRectBox.y);
    let maxY = Math.max(pStart.y, pEnd.y, fromRect.y + fromRect.h, toRectBox.y + toRectBox.h);
    for (const r of inflated) {
      minX = Math.min(minX, r.x);
      maxX = Math.max(maxX, r.x + r.w);
      minY = Math.min(minY, r.y);
      maxY = Math.max(maxY, r.y + r.h);
    }
    const padOut = Math.max(20, padding + 10);
    const detours: Point2D[][] = [
      [pStart, sStart, { x: sStart.x, y: minY - padOut }, { x: sEnd.x, y: minY - padOut }, sEnd, pEnd],
      [pStart, sStart, { x: sStart.x, y: maxY + padOut }, { x: sEnd.x, y: maxY + padOut }, sEnd, pEnd],
      [pStart, sStart, { x: minX - padOut, y: sStart.y }, { x: minX - padOut, y: sEnd.y }, sEnd, pEnd],
      [pStart, sStart, { x: maxX + padOut, y: sStart.y }, { x: maxX + padOut, y: sEnd.y }, sEnd, pEnd],
    ];
    for (const d of detours) {
      const sim = simplifyOrthogonalPoints(d);
      if (!pathHitsAnyRect(sim, inflated)) {
        const score = polylineLength(sim) + countBends(sim) * 26;
        if (score < bestScore) {
          bestScore = score;
          bestPoints = sim;
        }
      }
    }
  }

  // Absolute fallback if no obstacle-free corridor exists (e.g. completely enclosed)
  if (!bestPoints) {
    bestPoints = simplifyOrthogonalPoints([
      pStart,
      sStart,
      { x: sStart.x, y: midY },
      { x: sEnd.x, y: midY },
      sEnd,
      pEnd,
    ]);
  }

  const length = polylineLength(bestPoints);
  const mid = samplePolyline(bestPoints, 0.5);

  return {
    points: bestPoints,
    path: buildRoundedOrthogonalPath(bestPoints, radius),
    length,
    midpoint: { x: mid.x, y: mid.y },
    fromSide,
    toSide,
  };
}
