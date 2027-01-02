// External spur pair. Both bodies share the same module. Angles are positive
// counterclockwise as viewed from +Z. The mesh condition is expressed in teeth.
const TAU = 2 * Math.PI;
export const TIME_SCALE = 1 / 120;

export function meshPose(driverTeeth, drivenTeeth, driverAngle) {
  for (const n of [driverTeeth, drivenTeeth]) {
    if (!Number.isInteger(n) || n < 12 || n > 96) throw Error("Spur gears need 12–96 whole teeth.");
  }
  const unit = 1.77 / Math.max(driverTeeth, drivenTeeth);
  const driverPitchRadius = unit * driverTeeth;
  const drivenPitchRadius = unit * drivenTeeth;
  // Tooth zero on the driver faces the middle of a gap on the follower.
  const drivenAngle = Math.PI - (Math.PI + driverAngle * driverTeeth) / drivenTeeth;
  return {
    driverTeeth, drivenTeeth, driverAngle, drivenAngle, driverPitchRadius, drivenPitchRadius,
    centerDistance: driverPitchRadius + drivenPitchRadius, timeScale: TIME_SCALE,
  };
}

// Sample an involute flank in pitch-radius units. At the pitch circle the
// unchamfered tooth spans half a pitch. The root fillet is schematic.
const pressure = 25 * Math.PI / 180;
const base = Math.cos(pressure);
const involute = a => Math.tan(a) - a;
export function halfToothAngle(teeth, radius) {
  return Math.PI / (2 * teeth) + involute(pressure)
    - involute(Math.acos(Math.min(1, base / radius)));
}

export function outline(teeth) {
  const module = 2 / teeth;
  const root = 1 - 1.2 * module;
  const tip = 1 + 0.94 * module;
  const first = Math.max(root, base);
  const flank = [];
  for (let i = 0; i <= 7; ++i) {
    const t = i / 7;
    const r = first + (tip - first) * t;
    // Leave room for the edge bevel on both sides of the rendered flank.
    flank.push([r, halfToothAngle(teeth, r) - 0.022 * module / r]);
  }
  const points = [];
  for (let i = 0; i < teeth; ++i) {
    const mid = TAU * i / teeth;
    const push = (r, angle) => points.push([r * Math.cos(mid + angle), r * Math.sin(mid + angle)]);
    push(root, -Math.PI / teeth);
    if (first > root) push(root, -flank[0][1]);
    for (const [r, a] of flank) push(r, -a);
    push(tip, 0);
    for (let j = flank.length - 1; j >= 0; --j) push(...flank[j]);
    if (first > root) push(root, flank[0][1]);
  }
  return points;
}
