/**
 * SpaceX Raptor 2 & Raptor Vacuum (RVac) — Full-Flow Staged Combustion Physics Model
 *
 * Single Source of Truth driving authentic 3D CAD morphing, coaxial LOX + side-mounted
 * CH4 turbopump rotation, regenerative methane cooling, supersonic Mach-diamond plume
 * expansion, quiet monospace telemetry, and verified micro-challenges.
 *
 * Real-world SpaceX Raptor 2 / RVac reference basis (Methalox CH4 / LOX, O/F = 3.6:1):
 *   - Raptor 2 Sea-Level: 300 bar, 34:1 bell (~1.3 m exit), ~327 s SL Isp, ~2,256 kN (230 tf)
 *   - Raptor Vacuum (RVac): 300 bar, 90:1 bell (~2.4 m exit), ~378-380 s Vac Isp, ~2,560 kN (~261 tf)
 *   - Specific heat ratio (shifting-equilibrium methalox): gamma = 1.19
 *   - Characteristic velocity: c* = 1945 m/s (full-flow gas-on-gas combustion efficiency)
 *   - Throat area: At = 0.0445 m^2 (~0.238 m throat diameter)
 *   - Exponential atmospheric pressure model: Pa(h) = 1.01325 * exp(-h / 7.4) bar
 *   - Exact Newton-Raphson inversion of supersonic isentropic Area-Mach law
 */

const GAMMA = 1.19;
const C_STAR = 1945; // m/s
const THROAT_AREA_M2 = 0.0445; // m^2
const PC_MAX_BAR = 300; // bar at 100% throttle (Raptor 2 nominal)
const G0 = 9.80665; // m/s^2
const NOZZLE_EFF = 0.968;
const OF_RATIO = 3.6; // LOX : CH4 mass ratio
const SCALE_HEIGHT_KM = 7.4;

export const VARIANTS = {
  sealevel: {
    name: "sealevel",
    label: "Sea Level (34:1)",
    nozzleAreaRatio: 34,
    altitudeKm: 0,
    throttlePct: 100,
  },
  vacuum: {
    name: "vacuum",
    label: "Vacuum (90:1)",
    nozzleAreaRatio: 90,
    altitudeKm: 80,
    throttlePct: 100,
  },
};

function clamp(v, lo, hi, fallback = lo) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Solve supersonic exit Mach number M_e > 1 from isentropic area ratio eps = Ae / At:
 *   eps(M) = (1/M) * [ (2/(g+1)) * (1 + ((g-1)/2) * M^2) ] ^ ((g+1)/(2*(g-1)))
 */
export function solveSupersonicMach(areaRatio, gamma = GAMMA) {
  const eps = clamp(areaRatio, 10, 150, 34);
  const gp1 = gamma + 1;
  const gm1 = gamma - 1;
  const expPow = gp1 / (2 * gm1);

  let m = 2.0 + Math.pow(eps, 0.24);
  for (let i = 0; i < 20; i++) {
    const term = (2 / gp1) * (1 + 0.5 * gm1 * m * m);
    const f = Math.pow(term, expPow) / m - eps;
    const df = (Math.pow(term, expPow - 1) * (m * m - term)) / (m * m);
    const step = f / Math.max(1e-6, df);
    m = clamp(m - step, 1.05, 14.0, 4.0);
    if (Math.abs(step) < 1e-7) break;
  }
  return m;
}

export function simModel(params = {}, variant = "sealevel", t = 0) {
  const spec = VARIANTS[variant] || VARIANTS.sealevel;

  const throttlePct = Math.round(
    clamp(params?.throttlePct ?? spec.throttlePct, 40, 100, spec.throttlePct),
  );
  const altitudeKm = Math.round(
    clamp(params?.altitudeKm ?? spec.altitudeKm, 0, 100, spec.altitudeKm),
  );
  const nozzleAreaRatio = Math.round(
    clamp(params?.nozzleAreaRatio ?? spec.nozzleAreaRatio, 34, 95, spec.nozzleAreaRatio),
  );

  // Chamber pressure & propellant mass flow
  const throttleFrac = throttlePct / 100;
  const chamberBar = Math.round(PC_MAX_BAR * throttleFrac);
  const chamberPa = chamberBar * 1e5;
  const massFlowKgS = (chamberPa * THROAT_AREA_M2) / C_STAR;
  const loxFlowKgS = Number(((massFlowKgS * OF_RATIO) / (OF_RATIO + 1)).toFixed(1));
  const ch4FlowKgS = Number((massFlowKgS / (OF_RATIO + 1)).toFixed(1));

  // Ambient atmospheric pressure at altitude
  const ambientBar = altitudeKm >= 95 ? 0 : 1.01325 * Math.exp(-altitudeKm / SCALE_HEIGHT_KM);
  const ambientKPa = Number((ambientBar * 100).toFixed(2));

  // Isentropic supersonic nozzle expansion
  const exitMach = solveSupersonicMach(nozzleAreaRatio, GAMMA);
  const pressureRatio = Math.pow(
    1 + 0.5 * (GAMMA - 1) * exitMach * exitMach,
    -GAMMA / (GAMMA - 1),
  );
  const exitBar = chamberBar * pressureRatio;

  // Momentum + pressure thrust coefficient with realistic 2D bell efficiency
  const gp1 = GAMMA + 1;
  const gm1 = GAMMA - 1;
  const cfMomentum = Math.sqrt(
    ((2 * GAMMA * GAMMA) / gm1) *
      Math.pow(2 / gp1, gp1 / gm1) *
      (1 - Math.pow(pressureRatio, gm1 / GAMMA)),
  );
  const cfVac = NOZZLE_EFF * (cfMomentum + pressureRatio * nozzleAreaRatio);

  // C0-continuous flow-separation hinge when Pe < 0.35 * Pa (Pa/Pe > 2.857)
  const backPressureLoss = (ambientBar / Math.max(1, chamberBar)) * nozzleAreaRatio;
  const overExpandRatio = ambientBar / Math.max(1e-6, exitBar);
  const sepThreshold = 1 / 0.35;
  const effectiveBackLoss =
    overExpandRatio > sepThreshold
      ? (sepThreshold + (overExpandRatio - sepThreshold) * 0.72) * pressureRatio * nozzleAreaRatio
      : backPressureLoss;
  const cf = Math.max(0.6, cfVac - effectiveBackLoss);

  const ispS = Math.round((cf * C_STAR) / G0);
  const thrustKn = Math.round((cf * chamberPa * THROAT_AREA_M2) / 1000);
  const thrustTf = Math.round(thrustKn / G0);

  // Thermal & turbomachinery state
  const coreTempK = Math.round(3350 + 250 * throttleFrac); // 3,600 K at 100%
  const wallTempK = Math.round(680 + 140 * throttleFrac); // ~820 K regen-cooled wall at 100%
  const turbopumpRpm = Math.round(18000 + 17000 * Math.sqrt(throttleFrac)); // 35,000 RPM at 100%

  // Expansion regime & plume visual kinematics
  const peOverPa = ambientBar < 0.005 ? 40 : exitBar / ambientBar;
  const expansionState =
    peOverPa < 0.88
      ? "over-expanded"
      : peOverPa <= 1.28
        ? "matched"
        : "under-expanded";

  // Normalized visual animation parameters
  const pumpSpeed = Number((0.45 + 0.95 * Math.sqrt(throttleFrac)).toFixed(3));
  const burnerIntensity = Number((0.45 + 0.65 * throttleFrac).toFixed(3));
  const nozzleMorph = Number(
    clamp((nozzleAreaRatio - 34) / (90 - 34), 0, 1, 0).toFixed(3),
  );
  const vacuumFrac = Number(clamp(1 - ambientBar / 1.01325, 0, 1, 0).toFixed(3));
  const plumeSpread = Number(
    clamp(0.82 + 0.92 * Math.pow(vacuumFrac, 1.35) - (peOverPa < 0.7 ? 0.08 : 0), 0.74, 1.78, 0.82).toFixed(3),
  );
  const machDiamondStrength = Number(
    clamp(1.05 - 0.85 * Math.pow(vacuumFrac, 0.85), 0.16, 1.05, 1.0).toFixed(3),
  );
  const safeT = Number.isFinite(Number(t)) ? Number(t) : 0;
  const pulse = Math.sin(safeT * 6.0);

  return {
    variant: spec.name,
    throttlePct,
    altitudeKm,
    nozzleAreaRatio,
    chamberBar,
    ambientKPa,
    exitBar: Number(exitBar.toFixed(2)),
    exitMach: Number(exitMach.toFixed(2)),
    ispS,
    thrustKn,
    thrustTf,
    massFlowKgS: Number(massFlowKgS.toFixed(1)),
    loxFlowKgS,
    ch4FlowKgS,
    coreTempK,
    wallTempK,
    turbopumpRpm,
    expansionState,
    pumpSpeed,
    burnerIntensity,
    nozzleMorph,
    vacuumFrac,
    plumeSpread,
    machDiamondStrength,
    pulse: Number(pulse.toFixed(3)),
  };
}
