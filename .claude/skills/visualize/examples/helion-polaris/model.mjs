/**
 * Helion Polaris — Pulsed FRC Merging, Magnetic Compression & Direct Energy Recovery
 * Single Source of Truth: simModel(params, variant, t) drives animation, telemetry and tryOut.
 *
 * VERIFIED_ARCHITECTURE (primary sources, accessed 2026-12-03):
 *   - Polaris is Helion's 7th prototype: 19 m long, 50+ MJ capacitor bank, 15+ T peak field,
 *     inductive energy recovery, "No steam cycle is required."  https://helionenergy.com/polaris
 *   - Process: fuel is heated to plasma and held as a Field-Reversed Configuration (FRC); magnets
 *     accelerate two FRCs "to 1 million mph from opposite ends of the generator"; they collide in
 *     the centre, are further compressed by a powerful magnetic field to fusion temperatures, and as
 *     the plasma expands it pushes back on the field, inducing current by Faraday's law.
 *     https://www.helionenergy.com/technology  (SciAm, 2026-05-19: "up to 1.6 million km/h", 19 m,
 *     50 MJ per pulse  https://www.scientificamerican.com/article/helion-energy-is-building-a-fusion-power-plant-can-its-technology-deliver/)
 *   - 2026-02-13: Polaris reached 150 million °C ("exceeding 13 keV") and was the first private
 *     machine to show measurable D-T fusion. Helion does not say whether this is ion temperature.
 *     https://helionenergy.com/newsroom/helion-achieves-new-fusion-energy-milestones
 *     https://www.helionenergy.com/blog/how-we-conducted-and-measured-d-t-fusion
 *   - Merged plasmas start at roughly 10–20 million °C before magnets compress them to ~150 million °C;
 *     Helion's plant sweet spot is ~200 million °C; the whole cycle is under a millisecond.
 *     https://techcrunch.com/2026/02/13/fusion-startup-helion-hits-blistering-temps-as-it-races-toward-2028-deadline/
 *   - Commercial fuel is D-He3 (He-3 bred in-house from D-D); D-T is a stepping stone.
 *     https://www.helionenergy.com/technology , https://www.helionenergy.com/faq
 *   - Energy split (standard nuclear data): D-T 17.6 MeV = 14.1 MeV neutron + 3.5 MeV alpha (20% charged);
 *     D-He3 18.3 MeV = 14.7 MeV proton + 3.6 MeV alpha (all charged; D-D side reactions leave ~5% in
 *     neutrons for a D-He3 plant mix  https://en.wikipedia.org/wiki/Helion_Energy).
 *   - Circuit round-trip: an early Helion test system (Grande, 2014, a subscale pulsed magnetic system)
 *     showed direct magnetic energy recovery at over 95% round-trip efficiency
 *     (https://en.wikipedia.org/wiki/Helion_Energy ; https://spectrum.ieee.org/fusion). Helion's live FAQ
 *     now gives >95% only as a projection, and no Polaris electricity result is published.
 *   - Pulse rate: Orion aims to pulse about once to a few times per second (TechCrunch 2025-01-28;
 *     Wikipedia cites a 1 Hz design intent).
 *   - FRC adiabatic compression: T ∝ B^(4/5) (Spencer, Tuszewski & Linford, Phys. Fluids 26, 1564 (1983);
 *     observed in LANL compression experiments https://www.osti.gov/biblio/7105053). With pressure balance
 *     (beta ≈ 1) and particle conservation this gives n ∝ B^(6/5).
 *   - Reactivity <σv>: Bosch & Hale, Nucl. Fusion 32, 611 (1992) parameterisation (D-T and D-3He).
 *
 *   Canonical numbers: 19 m machine · up to ~1,000,000 mph (≈447 km/s) per FRC · 15+ T peak field ·
 *   50+ MJ bank · 150 million °C (≈13 keV) with D-T in Feb 2026 · ~200 million °C D-He3 target.
 *
 * ILLUSTRATIVE MODEL PARAMETERS (not published by Helion; chosen to make the mechanism explorable):
 *   - FRC speed near the midplane fixed at Helion's headline 447 km/s (0.447 m/µs). Merge-point shift
 *     z = v·Δt/2 is exact kinematics for two equal-speed rings launched Δt apart.
 *   - Formation-to-midplane run 8 m per side (fits the 19 m length); transit ≈ 18 µs at full speed.
 *   - Compression-zone overlap: Gaussian, sigma 0.70 m about the midplane, so the field rise an FRC sees
 *     falls to half at ±0.82 m — the edge of the drawn compression-coil stack (±0.87 m), as for a finite
 *     solenoid whose end field is about half its centre field. An off-centre merged FRC sees
 *     only coupling·(B − B0) of the field rise.
 *   - Calibration: merged FRC starts at 15 million °C (mid of 10–20) and reaches 150 million °C at 15 T,
 *     which fixes the pre-compression field B0 = 15 T / 10^(5/4) ≈ 0.84 T.
 *   - Fusion output is RELATIVE (100% = in-sync D-T at 15 T). Absolute Polaris yields are not published.
 *   - Animation clock: one pulse (< 1 ms in reality) is replayed over 8 s; never shown as real time.
 *   - The merged FRC is drawn at the kinematic merge point z; no squeeze-out drift is modelled.
 *   - 15 T -> 150 million °C is this model's calibration, not a published Polaris field/temperature pair.
 */

export const MPH_PER_KMS = 2236.936;
export const FRC_SPEED_KMS = 447; // Helion: "1 million mph"
export const FRC_SPEED_M_PER_US = FRC_SPEED_KMS / 1000; // 0.447 m/µs
export const MACHINE_LENGTH_M = 19;
export const RUN_LENGTH_M = 8; // illustrative formation-to-midplane run per side
export const PEAK_FIELD_T = 15; // Polaris "15+ T"
export const BANK_MJ = 50; // Polaris "50+ MJ"
export const MERGE_TEMP_MC = 15; // TechCrunch: merged plasmas start at ~10–20 million °C
export const POLARIS_TEMP_MC = 150;
export const DHE3_TARGET_MC = 200;
export const KEV_PER_MC = 1 / 11.6045; // 1 keV ≈ 11.6 million kelvin (°C offset negligible)
export const T_EXP = 4 / 5; // FRC adiabatic compression T ∝ B^(4/5)
export const N_EXP = 6 / 5; // n ∝ B^(6/5)
export const B0_T = PEAK_FIELD_T / Math.pow(POLARIS_TEMP_MC / MERGE_TEMP_MC, 1 / T_EXP); // ≈ 0.8435 T
export const COIL_SIGMA_M = 0.7; // illustrative: half the field rise at ±0.82 m, the drawn coil-stack edge
export const COIL_STACK_HALF_M = 0.87; // drawn main compression coils span ±0.87 m (scene ±0.435 units)
export const COIL_ENDRING_HALF_M = 1.06; // drawn end rings reach ±1.06 m
export const SYNC_TOL_CM = 5; // |merge offset| within 5 cm counts as dead-centre
export const CIRCUIT_RETURN = 0.95; // early Helion test system (Grande, 2014): >95% round-trip
export const CYCLE_S = 8; // animation seconds per replayed pulse

export const FUELS = {
  // chargedShare: D-T puts 3.5 of 17.6 MeV into the alpha; D-He3 itself is fully charged, but D-D side
  // reactions in a real D-He3 plasma leave roughly 5% of the energy in neutrons.
  dt: { label: "D-T", mev: 17.59, chargedShare: 0.2 },
  dhe3: { label: "D-He3", mev: 18.35, chargedShare: 0.95 },
};

// Step 6 "Now You Try" contract: the rings merge within SYNC_TOL_CM of centre AND the squeeze reaches
// fusion conditions (at least half of the in-sync 15 T D-T pulse). build.mjs uses this exact source.
export const CHALLENGE_MIN_FUSION_PCT = 50;
export const CHALLENGE_CHECK_SRC = "(sim) => sim.inSync === true && sim.fusionRelPct >= 50";
export const STEP6_OFFSET_US = 8; // east ring fires 8 µs late -> merge 179 cm east, beyond the coils

export const VARIANTS = {
  dt: {
    label: "D-T · Polaris 2026",
    fuel: "dt",
    defaults: { compressionFieldT: 15 },
  },
  dhe3: {
    label: "D-He³ · plant fuel",
    fuel: "dhe3",
    defaults: { compressionFieldT: 15 },
  },
};

// Bosch & Hale (1992) coefficients: [C1..C7], Gamow constant BG (keV^1/2), reduced mass mrc2 (keV)
const BOSCH_HALE = {
  dt: {
    bg: 34.3827,
    mrc2: 1124656,
    c: [1.17302e-9, 1.51361e-2, 7.51886e-2, 4.60643e-3, 1.35e-2, -1.0675e-4, 1.366e-5],
  },
  dhe3: {
    bg: 68.7508,
    mrc2: 1124572,
    c: [5.51036e-10, 6.41918e-3, -2.02896e-3, -1.9108e-5, 1.35776e-4, 0, 0],
  },
};

export function clamp(v, lo, hi, fallback = lo) {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function smooth(e0, e1, x) {
  const u = clamp((x - e0) / Math.max(1e-9, e1 - e0), 0, 1, 0);
  return u * u * (3 - 2 * u);
}

function round3(x) {
  return Number(x.toFixed(3));
}

/** Maxwellian-averaged reactivity <σv> in cm^3/s (Bosch–Hale), T in keV. */
export function reactivityCm3s(fuel, tKeV) {
  const p = BOSCH_HALE[fuel] || BOSCH_HALE.dt;
  const T = clamp(tKeV, 0.5, 100, 10);
  const c = p.c;
  const theta =
    T / (1 - (T * (c[1] + T * (c[3] + T * c[5]))) / (1 + T * (c[2] + T * (c[4] + T * c[6]))));
  const xi = Math.cbrt((p.bg * p.bg) / (4 * theta));
  return c[0] * theta * Math.sqrt(xi / (p.mrc2 * T * T * T)) * Math.exp(-3 * xi);
}

/** Merge-point shift (m) for two equal-speed FRCs launched Δt apart: z = v·Δt/2. */
export function mergeOffsetM(timingOffsetUs) {
  return (FRC_SPEED_M_PER_US * timingOffsetUs) / 2;
}

/** Peak temperature (million °C) after adiabatic compression to field B. */
export function compressedTempMC(fieldT) {
  return MERGE_TEMP_MC * Math.pow(Math.max(B0_T, fieldT) / B0_T, T_EXP);
}

function pulseSummary(fuelKey, offsetUs, fieldT) {
  const fuel = FUELS[fuelKey] || FUELS.dt;
  const z = mergeOffsetM(offsetUs);
  const coupling = Math.exp(-0.5 * Math.pow(z / COIL_SIGMA_M, 2));
  const effField = B0_T + (fieldT - B0_T) * coupling;
  const tempMC = compressedTempMC(effField);
  const tempKeV = tempMC * KEV_PER_MC;
  const densityGain = Math.pow(effField / B0_T, N_EXP);
  // Fusion energy per pulse ∝ n·<σv>·E_fusion for a fixed particle inventory and dwell time.
  const yieldRaw = densityGain * reactivityCm3s(fuelKey, tempKeV) * fuel.mev;
  return { fuel, z, coupling, effField, tempMC, tempKeV, densityGain, yieldRaw };
}

// Reference: in-sync D-T at Polaris's 15 T -> 100%
const REF_YIELD = pulseSummary("dt", 0, PEAK_FIELD_T).yieldRaw;

// NOTE: no default values in the signature, so simModel.length === 3 and the Director
// re-runs the model every frame with the animation clock t.
export function simModel(params, variant, t) {
  const p = params && typeof params === "object" ? params : {};
  const vName = VARIANTS[variant] ? variant : "dt";
  const spec = VARIANTS[vName];
  const timingOffsetUs = Number(
    clamp(p.timingOffsetUs, -10, 10, 0).toFixed(1),
  );
  const compressionFieldT = Number(
    clamp(p.compressionFieldT, 5, 20, spec.defaults.compressionFieldT).toFixed(1),
  );

  const s = pulseSummary(spec.fuel, timingOffsetUs, compressionFieldT);
  const fusionRel = (100 * s.yieldRaw) / REF_YIELD;
  const pushBackRel = fusionRel * (s.fuel.chargedShare / FUELS.dt.chargedShare);
  const absCm = Math.round(Math.abs(s.z) * 100); // round the magnitude so ±Δt mirror exactly
  const mergeOffsetCm = s.z < 0 && absCm > 0 ? -absCm : absCm;
  const inSync = Math.abs(mergeOffsetCm) <= SYNC_TOL_CM;
  const transitUs = RUN_LENGTH_M / FRC_SPEED_M_PER_US;

  // ---------------- Slow-motion replay of one pulse (animation channels only) ----------------
  // Step beat: params.phaseStart (0..1) opens the step on its story moment and holds it for
  // params.holdS seconds; the replay then loops the step's window [loopFrom, loopTo) of the pulse
  // every loopS seconds (default: the whole pulse every CYCLE_S seconds).
  const tt = Number.isFinite(Number(t)) ? Math.max(0, Number(t)) : 0;
  const phaseStart = clamp(p.phaseStart, 0, 0.999, 0.3);
  const holdS = clamp(p.holdS, 0, 10, 1.2);
  const loopFrom = clamp(p.loopFrom, 0, 0.98, 0);
  const loopTo = clamp(p.loopTo, loopFrom + 0.02, 1, 1);
  const span = loopTo - loopFrom;
  const loopS = clamp(p.loopS, 0.5, 30, CYCLE_S * span);
  const u0 = clamp((phaseStart - loopFrom) / span, 0, 0.999, 0);
  const phase = tt <= holdS ? phaseStart : loopFrom + span * ((u0 + (tt - holdS) / loopS) % 1);

  const U_LAUNCH = 0.1;
  const U_PER_US = 0.3 / transitUs; // the in-sync transit fills phase 0.10 → 0.40
  const tau = (phase - U_LAUNCH) / U_PER_US; // µs since the first launch
  const tauWest = tau - Math.max(0, -timingOffsetUs); // west ring (−x) launches late when Δt < 0
  const tauEast = tau - Math.max(0, timingOffsetUs); // east ring (+x) launches late when Δt > 0
  const tauMeet = transitUs + Math.abs(timingOffsetUs) / 2;
  const uMeet = U_LAUNCH + tauMeet * U_PER_US;
  const merged = phase >= uMeet;

  const westRunX = -RUN_LENGTH_M + FRC_SPEED_M_PER_US * Math.max(0, tauWest);
  const eastRunX = RUN_LENGTH_M - FRC_SPEED_M_PER_US * Math.max(0, tauEast);

  const uCompress = uMeet + 0.07;
  const uBurn = uCompress + 0.1;
  const uExpand = uBurn + 0.09;
  const uDone = uExpand + 0.18;
  const mergeProg = merged ? smooth(uMeet, uCompress, phase) : 0;
  const squeeze = smooth(uCompress, uBurn, phase);
  const relax = smooth(uExpand, uDone, phase);
  const burn =
    smooth(uBurn - 0.01, uBurn + 0.03, phase) * (1 - smooth(uExpand - 0.02, uExpand + 0.06, phase));
  const fade = 1 - smooth(uDone - 0.04, uDone + 0.03, phase);

  // The merged FRC sits at the kinematic merge point z (no squeeze-out drift is modelled), so the
  // ring on screen, the Merge telemetry and the narration always agree.
  const mergedX = s.z;

  const yieldNorm = clamp(fusionRel / 100, 0, 1.6, 0);
  const pushNorm = Math.min(1, clamp(pushBackRel / 100, 0, 1.6, 0));
  const heatNorm = clamp(
    (s.tempMC - MERGE_TEMP_MC) / (POLARIS_TEMP_MC - MERGE_TEMP_MC),
    0,
    1.4,
    0,
  );
  const fieldNorm = 0.4 + 0.6 * clamp((compressionFieldT - 5) / 15, 0, 1, 0.67);

  let stage = "formation";
  if (phase >= U_LAUNCH && !merged) stage = "acceleration";
  else if (merged && phase < uCompress) stage = "merging";
  else if (phase >= uCompress && phase < uBurn) stage = "compression";
  else if (phase >= uBurn && phase < uExpand) stage = "fusion";
  else if (phase >= uExpand && phase < uDone) stage = "recovery";
  else if (phase >= uDone) stage = "recharge";

  return {
    variant: vName,
    fuel: s.fuel.label,
    timingOffsetUs,
    compressionFieldT,
    frcSpeedKms: FRC_SPEED_KMS,
    frcSpeedMph: Math.round((FRC_SPEED_KMS * MPH_PER_KMS) / 1000) * 1000,
    closingSpeedKms: 2 * FRC_SPEED_KMS,
    transitUs: Number(transitUs.toFixed(1)),
    mergeOffsetCm,
    inSync,
    couplingPct: Math.round(s.coupling * 100),
    effectiveFieldT: Number(s.effField.toFixed(1)),
    peakTempMC: Math.round(s.tempMC),
    peakTempKeV: Number(s.tempKeV.toFixed(1)),
    densityGain: Number(s.densityGain.toFixed(1)),
    fusionRelPct: fusionRel >= 10 ? Math.round(fusionRel) : Number(fusionRel.toFixed(1)),
    chargedSharePct: Math.round(s.fuel.chargedShare * 100),
    pushBackRelPct: pushBackRel >= 10 ? Math.round(pushBackRel) : Number(pushBackRel.toFixed(1)),
    circuitReturnPct: Math.round(CIRCUIT_RETURN * 100),
    bankMJ: BANK_MJ,
    // ---- animation channels: positions in metres from the midplane, levels 0..1 ----
    phase: Number(phase.toFixed(4)),
    stage,
    merged,
    westX: round3(merged ? mergedX : westRunX),
    eastX: round3(merged ? mergedX : eastRunX),
    mergedX: round3(mergedX),
    formGrow: round3(smooth(0.0, 0.09, phase)),
    mergeProg: round3(mergeProg),
    compressProg: round3(squeeze * (1 - relax) * s.coupling),
    fieldPinch: round3(squeeze * (1 - relax) * s.coupling * fieldNorm),
    plasmaGlow: round3(fade * (0.4 + 0.6 * Math.min(1, heatNorm) * squeeze)),
    ringVisible: round3(fade),
    flash: round3(burn * Math.sqrt(yieldNorm)),
    neutronBurst: round3(burn * Math.min(1, yieldNorm) * (1 - s.fuel.chargedShare) * 1.25),
    neutronTravel: round3(smooth(uBurn, uExpand + 0.06, phase)),
    expand: round3(relax * fade),
    driveCurrent: round3(
      smooth(U_LAUNCH - 0.06, U_LAUNCH, phase) * (1 - smooth(uBurn - 0.02, uBurn + 0.04, phase)),
    ),
    returnCurrent: round3(
      smooth(uExpand - 0.02, uExpand + 0.05, phase) *
        (1 - smooth(uDone, 0.995, phase)) *
        (0.3 + 0.7 * pushNorm),
    ),
    bankCharge: round3(0.55 + 0.45 * relax * (0.3 + 0.7 * pushNorm)),
  };
}
