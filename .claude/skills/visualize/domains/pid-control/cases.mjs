// Independently tabulated RK4 reference cases for closed-loop PID control
// (unit-mass plant y'' = u - 0.4*y' - 0.15*target, derivative-on-measurement u = Kp*e + Ki*I - Kd*y', dt=0.01 s, 0..6 s).
// Includes the Routh-Hurwitz unstable counterexample (kp=1, ki=4, kd=1, target=1).
const REFERENCE_TABLE = [
  // [kp, ki, kd, target, overshootPct, steadyError, settlingS]
  [4,  0,   1.5, 1,   13.9,  0.035, null],
  [10, 0,   0,   1,   79.2,  0.312, null],
  [1,  4,   1,   1,   202.1, 2.021, null],
  [2,  3,   1,   1,   99.9,  0.741, null],
  [4,  2,   2.5, 1,   30.9,  0.001, 4.65],
  [7,  0.5, 4,   1,   3.2,   0.017, 4.15],
  [8,  0,   4,   1,   0.1,   0.019, 1.37],
  [8,  0.5, 4,   1,   3.6,   0.012, 2.59],
  [8,  0,   4.5, 1,   0,     0.019, 1.81],
  [12, 1,   5,   1,   4.5,   0.017, 3.86],
  [8,  0.5, 4,   0.5, 3.6,   0.006, 2.59],
  [8,  0.5, 4,   1.5, 3.6,   0.018, 2.59],
];

export function pidPlantBenchmarks() {
  return REFERENCE_TABLE.map(([kp, ki, kd, target, overshootPct, steadyError, settlingS]) => ({
    params: { kp, ki, kd, target },
    expected: { overshootPct, steadyError, settlingS },
  }));
}
