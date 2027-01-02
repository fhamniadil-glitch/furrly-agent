// Independently tabulated reference cases for externally meshing ideal spur gear pairs.
// Ratios N2/N1 are exact terminating decimals for driverTeeth in {12,16,20,24} and drivenTeeth in {24,36,48};
// non-terminating outputRpm values (e.g. -600 * 16/36 = -266.666..., -1200 * 20/36 = -666.666...)
// are tabulated explicitly to 2 decimal places from first-principles kinematics (omega2 = -omega1 * N1/N2,
// tau2 = tau1 * N2/N1, lossless steady rotation).
const REFERENCE_TABLE = [
  // [driverTeeth, drivenTeeth, inputRpm, inputTorqueNm, gearRatio, outputRpm, outputTorqueNm]
  [12, 24,  600, 10, 2,    -300,    20],
  [12, 24, 1200, 25, 2,    -600,    50],
  [12, 36,  600, 10, 3,    -200,    30],
  [12, 36, 1200, 25, 3,    -400,    75],
  [12, 48,  600, 10, 4,    -150,    40],
  [12, 48, 1200, 25, 4,    -300,   100],
  [16, 24,  600, 10, 1.5,  -400,    15],
  [16, 24, 1200, 25, 1.5,  -800,    37.5],
  [16, 36,  600, 10, 2.25, -266.67, 22.5],
  [16, 36, 1200, 25, 2.25, -533.33, 56.25],
  [16, 48,  600, 10, 3,    -200,    30],
  [16, 48, 1200, 25, 3,    -400,    75],
  [20, 24,  600, 10, 1.2,  -500,    12],
  [20, 24, 1200, 25, 1.2, -1000,    30],
  [20, 36,  600, 10, 1.8,  -333.33, 18],
  [20, 36, 1200, 25, 1.8,  -666.67, 45],
  [20, 48,  600, 10, 2.4,  -250,    24],
  [20, 48, 1200, 25, 2.4,  -500,    60],
  [24, 24,  600, 10, 1,    -600,    10],
  [24, 24, 1200, 25, 1,   -1200,    25],
  [24, 36,  600, 10, 1.5,  -400,    15],
  [24, 36, 1200, 25, 1.5,  -800,    37.5],
  [24, 48,  600, 10, 2,    -300,    20],
  [24, 48, 1200, 25, 2,    -600,    50],
];

export function externalGearPair() {
  return REFERENCE_TABLE.map(([driverTeeth, drivenTeeth, inputRpm, inputTorqueNm, gearRatio, outputRpm, outputTorqueNm]) => ({
    params: { driverTeeth, drivenTeeth, inputRpm, inputTorqueNm },
    expected: { gearRatio, outputRpm, outputTorqueNm },
  }));
}
