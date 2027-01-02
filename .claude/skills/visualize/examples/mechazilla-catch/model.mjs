/**
 * SpaceX Mechazilla "Chopsticks" & Super Heavy Booster Catch — Physics Model
 *
 * VERIFIED_ARCHITECTURE (SpaceX Starship Flight 5 / Booster 12):
 *   Primary-source facts:
 *     - Stage 0 Mechazilla tower (~146 m / ~480 ft steel lattice), wrap-around sliding carriage
 *       riding guide rails along 3 tower legs, crown sheaves routed down to ground drawworks,
 *       twin hydraulic swing rams, ~36 m chopstick arms with shock-absorbing catch rails.
 *     - Super Heavy (~71 m tall, 9 m dia): 33-Raptor cluster (20 fixed outer + 10 gimbaling
 *       middle + 3 gimbaling center); 13 inner engines brake descent, then 10 middle engines
 *       shut down leaving 3 center gimbaling Raptors to actively steer sideways into the arms
 *       and ease two opposing forward catch fittings onto the tower rails before shutdown.
 *     - 4 electric grid fins in asymmetric 120-60-120-60 paired layout leaving 120 deg clearance
 *       gaps toward/away from the tower, with catch fittings below/between the 60 deg pairs.
 *   Illustrative model parameters (for interactive kinematic simulation, not published flight logs):
 *     - Modeled landing mass: 240–310 t (default 275 t), nominal safety divert offset: 3 m,
 *       initial open arm angle: 26 deg, rail contact speed: 0.8 m/s, zero-drag upright kinematics.
 *
 * Exact Kinematic Self-Consistency (zero decoupled curves):
 *   - Braking burn (p in [0..35]): v_0 = 42.0 m/s -> v_1 = 6.0 m/s at constant net upward
 *     deceleration a_net1 = 2.05 g (T/W = 1 + a_net1/g = 3.05), giving exact kinematic
 *     distance dy1 = (v_0^2 - v_1^2) / (2 * a_net1) = 42.98 m.
 *   - 3-engine final approach (p in [35..78]): v_1 = 6.0 m/s -> v_2 = 0.8 m/s at constant net
 *     upward deceleration a_net2 = 0.16 g (T/W = 1.16), giving exact kinematic distance
 *     dy2 = (v_1^2 - v_2^2) / (2 * a_net2) = 11.27 m (total initial altitude = 54.25 m).
 *   - At every point in [0..78]: v^2 - v_end^2 === 2 * a_net * dy_rem AND thrustKn = m*(g0 + a_net).
 */

const G0 = 9.80665; // m/s^2
const RAPTOR_MAX_KN = 2256; // single sea-level Raptor 2 max thrust (~230 tf)

// Exact coupled kinematic constants for upright zero-drag vertical braking
const V0_BRAKE = 42.0; // m/s at p = 0
const V1_HOVER = 6.0; // m/s at p = 35 (13 -> 3 engine transition)
const V2_CONTACT = 0.8; // m/s at p = 78 (pin-to-rail contact)
const A_NET1_G = 2.05; // net upward braking deceleration in g (TWR = 3.05, well within 13 Raptors)
const A_NET2_G = 0.16; // net upward approach deceleration in g (TWR = 1.16, well within 3 Raptors)
const A_NET1 = A_NET1_G * G0;
const A_NET2 = A_NET2_G * G0;
const DY_HOVER = (V1_HOVER * V1_HOVER - V2_CONTACT * V2_CONTACT) / (2 * A_NET2); // 11.27 m

export const VARIANTS = {
  nominal: {
    name: "nominal",
    label: "Nominal Divert (3 m)",
    lateralOffsetM: 3,
    boosterMassT: 275,
    catchProgress: 75,
  },
  crosswind: {
    name: "crosswind",
    label: "Crosswind (7 m)",
    lateralOffsetM: 7,
    boosterMassT: 295,
    catchProgress: 75,
  },
};

function clamp(v, lo, hi, fallback = lo) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1, 0);
  return t * t * (3 - 2 * t);
}

export function simModel(params = {}, variant = "nominal", t = 0) {
  const spec = VARIANTS[variant] || VARIANTS.nominal;

  const catchProgress = Math.round(
    clamp(params?.catchProgress ?? spec.catchProgress, 0, 100, spec.catchProgress),
  );
  const lateralOffsetM = Number(
    clamp(params?.lateralOffsetM ?? spec.lateralOffsetM, -8, 8, spec.lateralOffsetM).toFixed(1),
  );
  const boosterMassT = Math.round(
    clamp(params?.boosterMassT ?? spec.boosterMassT, 240, 310, spec.boosterMassT),
  );

  const weightKn = boosterMassT * G0; // static hanging weight in kN (m * g0)

  // Phase classification along catchProgress [0..100]
  let phase = "braking";
  if (catchProgress >= 92) phase = "caught";
  else if (catchProgress >= 78) phase = "contact";
  else if (catchProgress >= 35) phase = "hover";

  // Exact kinematically coupled altitude, descent speed, net deceleration, and thrust!
  let altitudeM = 0;
  let descentMs = 0;
  let netDecelG = 0;
  let twr = 0;
  let thrustKn = 0;

  if (catchProgress < 35) {
    // Phase 1: 13 inner Raptors braking at exact net upward deceleration A_NET1_G = 2.05 g (TWR = 3.05)
    const f = catchProgress / 35;
    descentMs = V0_BRAKE - (V0_BRAKE - V1_HOVER) * f;
    const dyBrakeRem = (descentMs * descentMs - V1_HOVER * V1_HOVER) / (2 * A_NET1);
    altitudeM = DY_HOVER + dyBrakeRem;
    netDecelG = A_NET1_G;
    twr = 1 + netDecelG;
    thrustKn = Math.min(13 * RAPTOR_MAX_KN, weightKn * twr);
  } else if (catchProgress < 78) {
    // Phase 2: 3 center Raptors easing descent at exact net upward deceleration A_NET2_G = 0.16 g (TWR = 1.16)
    const f = (catchProgress - 35) / (78 - 35);
    descentMs = V1_HOVER - (V1_HOVER - V2_CONTACT) * f;
    altitudeM = (descentMs * descentMs - V2_CONTACT * V2_CONTACT) / (2 * A_NET2);
    netDecelG = A_NET2_G;
    twr = 1 + netDecelG;
    thrustKn = Math.min(3 * RAPTOR_MAX_KN, weightKn * twr);
  } else if (catchProgress < 92) {
    // Phase 3: Contact & arrest (0.8 m/s -> 0 m/s as catch fittings engage shock-absorbing rails)
    const f = (catchProgress - 78) / (92 - 78);
    const transfer = smoothstep(0, 1, f);
    altitudeM = 0;
    descentMs = V2_CONTACT * (1 - transfer);
    netDecelG = Number((0.14 * Math.sin(transfer * Math.PI)).toFixed(2));
    twr = 1 - transfer;
    thrustKn = weightKn * twr;
  } else {
    // Phase 4: Caught — engines shut down (0 kN thrust), full weight resting on catch rails
    altitudeM = 0;
    descentMs = 0;
    netDecelG = 0;
    twr = 0;
    thrustKn = 0;
  }

  // Residual lateral safety offset decays smoothly as the 3 center Raptors steer sideways into the arms!
  const lateralDecay = 1 - smoothstep(10, 78, catchProgress);
  const residualOffsetM = Number((lateralOffsetM * lateralDecay).toFixed(2));

  // Active engine count: 13 inner (10 middle + 3 center) -> 3 center gimbaling -> 0 caught
  const activeEngines = catchProgress < 35 ? 13 : catchProgress < 92 ? 3 : 0;

  // TVC gimbal angle (deg) & booster attitude tilt (deg) driven by residual lateral offset.
  // Sign convention (+Z out of screen, +X away from tower):
  //   For residualOffsetM > 0 (+X offset), nose tilts -X (+Z CCW, boosterTiltDeg > 0) while
  //   3 center Raptors vector exhaust +X (gimbalDeg > 0) to accelerate the booster -X into the arms.
  const tvcActive = activeEngines > 0 ? 1 - smoothstep(76, 91, catchProgress) : 0;
  const rawGimbal = clamp((residualOffsetM / 6) * 11.5, -12, 12, 0) * tvcActive;
  const gimbalDeg = Number(rawGimbal.toFixed(1));
  const boosterTiltDeg = Number(clamp((residualOffsetM / 6) * 5.2 * tvcActive, -6.5, 6.5, 0).toFixed(1));

  // Grid fin deflection (high aerodynamic authority during braking burn, fades near hover)
  const aeroAuth = clamp(descentMs / 35, 0, 1, 0);
  const gridFinDeg = Number(clamp((lateralOffsetM / 6) * 18 * aeroAuth, -20, 20, 0).toFixed(1));

  // Chopstick arm swing angle: 26 deg open during descent -> 0 deg closed/parallel by 72%
  const armCloseFrac = smoothstep(32, 72, catchProgress);
  const armOpenDeg = Number((26 * (1 - armCloseFrac)).toFixed(1));

  // Total catch-rail vertical support load (quasi-static weight balance + dynamic arrest impulse)
  let pinLoadKn = 0;
  let damperCompressionPct = 0;
  if (catchProgress >= 78) {
    const transfer = smoothstep(78, 92, catchProgress);
    const arrestExtraKn = catchProgress < 92 ? weightKn * netDecelG : 0;
    pinLoadKn = Math.round(weightKn * transfer + arrestExtraKn);
    const massRatio = boosterMassT / 275;
    damperCompressionPct = Math.round(
      clamp(74 * (pinLoadKn / Math.max(1, weightKn)) * massRatio, 0, 100, 0),
    );
  }

  const perPinLoadKn = Math.round(pinLoadKn / 2);
  const plumeIntensity = Number(
    clamp(thrustKn / Math.max(1, weightKn * 2.8), 0, 1.25, 0).toFixed(3),
  );
  const safeT = Number.isFinite(Number(t)) ? Number(t) : 0;
  const flicker = Number(Math.sin(safeT * 14.0).toFixed(3));

  return {
    variant: spec.name,
    phase,
    catchProgress,
    lateralOffsetM,
    residualOffsetM,
    boosterMassT,
    weightKn: Math.round(weightKn),
    altitudeM: Number(altitudeM.toFixed(2)),
    descentMs: Number(descentMs.toFixed(1)),
    activeEngines,
    thrustKn: Math.round(thrustKn),
    twr: Number(twr.toFixed(2)),
    netDecelG: Number(netDecelG.toFixed(2)),
    // Back-compat alias kept equal to true net braking deceleration (a_net / g0)
    decelG: Number(netDecelG.toFixed(2)),
    gimbalDeg,
    boosterTiltDeg,
    gridFinDeg,
    armOpenDeg,
    armCloseFrac: Number(armCloseFrac.toFixed(3)),
    pinLoadKn,
    perPinLoadKn,
    damperCompressionPct,
    plumeIntensity,
    flicker,
  };
}
