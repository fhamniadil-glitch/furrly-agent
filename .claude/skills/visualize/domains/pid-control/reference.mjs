// Differentiate the plant once to eliminate the integral state and constant
// load. The load still fixes the initial acceleration. For a constant target,
// y''' = Ki (target - y) - Kp y' - (0.4 + Kd) y''.
export function referencePid(kp, ki, kd, target) {
  const damping = 0.4 + kd;
  const stable = kp * damping > ki;
  let y = 0;
  let velocity = 0;
  let acceleration = (kp - 0.15) * target;
  let peak = y;
  let lastOutside = 0; // The initial sample is outside the band.
  for (let sample = 1; sample <= 600; sample++) {
    // Taylor terms for [y, y', y'']. After the first derivative, each
    // successive derivative follows the same homogeneous linear recurrence.
    let dy = velocity;
    let dv = acceleration;
    let da = ki * (target - y) - kp * velocity - damping * acceleration;
    for (let order = 1; order <= 12; order++) {
      const scale = 0.01 / order;
      dy *= scale;
      dv *= scale;
      da *= scale;
      y += dy;
      velocity += dv;
      acceleration += da;
      const next = -ki * dy - kp * dv - damping * da;
      dy = dv;
      dv = da;
      da = next;
    }
    peak = Math.max(peak, y);
    if (Math.abs(target - y) > 0.02 * target) lastOutside = sample;
  }
  const error = Math.abs(target - y);
  const settled = stable && lastOutside <= 550 && error <= 0.022 * target
    && Math.abs(velocity) < 0.08 * target;
  return {
    overshootPct: Number((100 * Math.max(0, peak - target) / target).toFixed(1)),
    steadyError: Number(error.toFixed(3)),
    settlingS: settled ? lastOutside / 100 : null,
    stable,
  };
}
