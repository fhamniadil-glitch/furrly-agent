/*
 * VERIFIED_ARCHITECTURE — Steinway Model D-274 / Érard Double-Escapement Concert Grand Physics
 * - Overall length: 274 cm (9 ft), width 156 cm, 88 keys (52 white A0-C8, 36 black), ~230 strings.
 * - Bronze-lacquered cast-iron harp plate tension: 184 kN (~18.8 metric tons; ~750 N per A4 string).
 * - Key dip: 10.0 mm; blow distance: 47.0 mm; mechanical leverage ratio: 5.0:1 (v_hammer = 5 * v_key).
 * - Realistic concert grand key velocity: 0.20..1.20 m/s -> hammer speed 1.0..6.0 m/s (pp to fff).
 * - Effective hammer mass (A4 trichord): 11.0 g (0.011 kg); strike KE = 0.5 * m_eff * v_h^2 (5.5..198 mJ).
 * - Let-off escapement: 82% key travel (~2.0 mm below strings); jack kicks clear monotonically (0..26 deg).
 * - Backcheck catch: 91..100% key travel (~15 mm below strings, 32 mm height) preventing double-strike.
 * - Double-escapement (Érard repetition lever): resets jack on partial release <= 72% travel (14 notes/s).
 * - Single-escapement (no repetition lever): on partial release (partialRelease=true, 15%<kt<82%), jack stays
 *   tripped/locked clear (26 deg) and hammer rests lower until near-full release <= 15% (6 notes/s); on forward
 *   press (partialRelease=false), both variants lift monotonically 0..85% with zero reversals or jumps.
 * - Mersenne A4 trichord: f = (1 / (2L)) * sqrt(T / mu) = 440.0 Hz (L = 0.39 m, T = 750 N, mu = 6.37e-3 kg/m).
 */

export const VARIANTS = Object.freeze({
  double: Object.freeze({
    id: "double",
    label: "Double-Escapement",
    hasRepetitionLever: true,
    resetThresholdPct: 72,
    maxRepetitionHz: 14,
    harpTensionKn: 184,
    harpTensionTons: 18.8,
    stringCount: 230,
  }),
  single: Object.freeze({
    id: "single",
    label: "Single-Escapement",
    hasRepetitionLever: false,
    resetThresholdPct: 15,
    maxRepetitionHz: 6,
    harpTensionKn: 184,
    harpTensionTons: 18.8,
    stringCount: 230,
  }),
});

export const DEFAULTS = Object.freeze({
  keyTravelPct: 86,
  velocityMs: 0.75,
  sustainPedal: 0,
});

const LEVERAGE_RATIO = 5.0;
const KEY_DIP_MM = 10.0;
const BLOW_DISTANCE_MM = 47.0;
const LETOFF_PCT = 82.0;
const STRIKE_PEAK_PCT = 85.0;
const BACKCHECK_START_PCT = 91.0;
const HAMMER_MASS_KG = 0.011;
const STRING_LENGTH_M = 0.39;
const STRING_TENSION_N = 750.0;
const STRING_MU_KG_M =
  STRING_TENSION_N / (4 * STRING_LENGTH_M * STRING_LENGTH_M * 440 * 440);

function clamp(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

export function simModel(rawParams = {}, variantId = "double", t = 0) {
  const variant = VARIANTS[variantId] ?? VARIANTS.double;
  const keyTravelPct = clamp(rawParams.keyTravelPct, 0, 100, DEFAULTS.keyTravelPct);
  const velocityMs = clamp(rawParams.velocityMs, 0.2, 1.2, DEFAULTS.velocityMs);
  const sustainPedal = clamp(rawParams.sustainPedal, 0, 100, DEFAULTS.sustainPedal);
  // Optional post-strike partial-release flag (used on Step 4 to demonstrate hysteresis cleanly
  // without introducing non-monotonic jumps during a forward 0->100% keystroke!)
  const partialRelease = Boolean(rawParams.partialRelease);
  const safeT = Number.isFinite(Number(t)) ? Math.max(0, Number(t)) : 0;

  const keyDipMm = (keyTravelPct / 100) * KEY_DIP_MM;
  const hammerSpeedMs = velocityMs * LEVERAGE_RATIO;
  const strikeEnergyJ = 0.5 * HAMMER_MASS_KG * hammerSpeedMs * hammerSpeedMs;
  const strikeEnergyMj = strikeEnergyJ * 1000.0;

  const splDb = Math.max(
    52,
    Math.min(92, 56 + 41 * Math.log10(Math.max(1.0, hammerSpeedMs))),
  );

  const fundamentalHz =
    (1 / (2 * STRING_LENGTH_M)) * Math.sqrt(STRING_TENSION_N / STRING_MU_KG_M);

  const jackReset = keyTravelPct <= variant.resetThresholdPct;
  const singleLockedOut =
    partialRelease &&
    !variant.hasRepetitionLever &&
    keyTravelPct > variant.resetThresholdPct &&
    keyTravelPct < LETOFF_PCT;

  let hammerHeightMm = 0;
  let jackEscapeDeg = 0;
  let backcheckEngaged = false;
  let phase = "rest";

  if (keyTravelPct <= 0.5) {
    hammerHeightMm = 0;
    phase = "rest";
  } else if (keyTravelPct < LETOFF_PCT) {
    const frac = keyTravelPct / LETOFF_PCT;
    if (singleLockedOut) {
      // Post-strike partial-release lockout on Single-Escapement: jack remains tripped clear (26 deg)
      // and hammer drops toward rest rail until key returns <= 15%
      jackEscapeDeg = 26;
      hammerHeightMm = 14.0;
      phase = "locked_out";
    } else {
      hammerHeightMm = frac * (BLOW_DISTANCE_MM - 2.0);
      if (variant.hasRepetitionLever && keyTravelPct >= 45 && keyTravelPct <= variant.resetThresholdPct) {
        phase = "repetition_ready";
      } else {
        phase = "lifting";
      }
    }
  } else if (keyTravelPct <= BACKCHECK_START_PCT) {
    const escFrac = (keyTravelPct - LETOFF_PCT) / (BACKCHECK_START_PCT - LETOFF_PCT);
    jackEscapeDeg = 26 * Math.min(1, escFrac * 1.45);
    if (keyTravelPct <= STRIKE_PEAK_PCT) {
      const hitFrac = (keyTravelPct - LETOFF_PCT) / (STRIKE_PEAK_PCT - LETOFF_PCT);
      hammerHeightMm = 45.0 + 2.0 * hitFrac;
      phase = keyTravelPct < 84 ? "letoff" : "strike";
    } else {
      const rebFrac =
        (keyTravelPct - STRIKE_PEAK_PCT) / (BACKCHECK_START_PCT - STRIKE_PEAK_PCT);
      hammerHeightMm = BLOW_DISTANCE_MM - 15.0 * rebFrac;
      phase = "rebound";
    }
  } else {
    hammerHeightMm = BLOW_DISTANCE_MM - 15.0;
    jackEscapeDeg = 26;
    backcheckEngaged = true;
    phase = "backcheck";
  }

  const keyDamperFrac = Math.max(0, Math.min(1, (keyTravelPct - 40) / 35));
  const pedalDamperFrac = Math.max(0, Math.min(1, sustainPedal / 55));
  const damperLiftFrac = Math.max(keyDamperFrac, pedalDamperFrac);
  const damperLiftMm = damperLiftFrac * 12.0;
  const damperOpen = damperLiftFrac >= 0.25;

  const retriggerReady = jackReset;
  const releaseNeededPct = Math.max(0, keyTravelPct - variant.resetThresholdPct);
  const repetitionLeverLiftFrac = variant.hasRepetitionLever
    ? Math.max(0, Math.min(1, (keyTravelPct - 18) / 54))
    : 0;
  const effectiveNotesPerSec = variant.maxRepetitionHz;

  const decaySec = damperOpen ? 8.5 : 0.6;
  const struck = keyTravelPct >= LETOFF_PCT;
  const energyNorm = Math.sqrt(Math.max(0, strikeEnergyMj) / 198.0);
  const stringVibration = struck
    ? (0.28 + 0.72 * energyNorm) * (damperOpen ? 1.0 : 0.22)
    : 0.0;

  const soundboardDispMm =
    stringVibration * (0.18 + 0.06 * Math.sin(safeT * 18.0));

  return {
    variant: variant.id,
    variantLabel: variant.label,
    hasRepetitionLever: variant.hasRepetitionLever,
    partialRelease,
    keyTravelPct: Number(keyTravelPct.toFixed(1)),
    keyDipMm: Number(keyDipMm.toFixed(2)),
    velocityMs: Number(velocityMs.toFixed(2)),
    sustainPedal: Number(sustainPedal.toFixed(0)),
    leverageRatio: LEVERAGE_RATIO,
    hammerSpeedMs: Number(hammerSpeedMs.toFixed(2)),
    hammerHeightMm: Number(hammerHeightMm.toFixed(1)),
    blowDistanceMm: BLOW_DISTANCE_MM,
    letoffGapMm: Number(Math.max(0, BLOW_DISTANCE_MM - hammerHeightMm).toFixed(1)),
    strikeEnergyJ: Number(strikeEnergyJ.toFixed(4)),
    strikeEnergyMj: Number(strikeEnergyMj.toFixed(1)),
    splDb: Number(splDb.toFixed(1)),
    jackEscapeDeg: Number(jackEscapeDeg.toFixed(1)),
    jackReset,
    retriggerReady,
    singleLockedOut,
    releaseNeededPct: Number(releaseNeededPct.toFixed(1)),
    repetitionLeverLiftFrac: Number(repetitionLeverLiftFrac.toFixed(3)),
    backcheckEngaged,
    damperLiftFrac: Number(damperLiftFrac.toFixed(3)),
    damperLiftMm: Number(damperLiftMm.toFixed(1)),
    damperOpen,
    decaySec: Number(decaySec.toFixed(1)),
    effectiveNotesPerSec,
    fundamentalHz: Number(fundamentalHz.toFixed(1)),
    stringTensionN: STRING_TENSION_N,
    harpTensionKn: variant.harpTensionKn,
    harpTensionTons: variant.harpTensionTons,
    stringVibration: Number(stringVibration.toFixed(3)),
    soundboardDispMm: Number(soundboardDispMm.toFixed(3)),
    phase,
  };
}
