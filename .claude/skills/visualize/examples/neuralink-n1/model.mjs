/*
 * VERIFIED_ARCHITECTURE — Neuralink N1 Brain-Computer Interface Implant
 * - Form factor: hermetically sealed medical-grade titanium coin, ~23.5 mm diameter x 8.0 mm tall,
 *   seated completely flush inside a ~24 mm cranial opening beneath intact scalp skin and hair.
 * - Internal vertical stack (top to bottom): RF-transparent sapphire/ceramic top window -> flat spiral
 *   copper inductive charging coil -> miniature all-day lithium-ion battery (~11 hr runtime) -> custom
 *   ultra-low-power N1 silicon chip (amplifies, filters, and compresses brain spikes on-board) ->
 *   hermetic glass-sapphire feedthrough pin array -> flexible polymer thread bundle exit.
 * - Neural threads: 1,024 total microscopic gold electrode pads on ultra-flexible polyimide ribbons
 *   (~5 um thick — ~14x thinner than a ~70 um human hair), inserted by the R1 surgical robot using
 *   a ~24 um tungsten-rhenium needle that maps and avoids surface blood vessels in the motor cortex.
 * - Real variant evolution:
 *   * gen1 (First Human Trial): 64 flexible threads x 16 electrodes each = 1,024 listening points.
 *   * gen2 (Thinner Gen 2): 128 slimmer threads x 8 electrodes each = 1,024 listening points spread
 *     across a wider motor-cortex patch for cleaner signal separation and less tissue displacement.
 * - Wireless link & safety: compressed spike packets stream over low-power Bluetooth to external
 *   devices in real time (~11-28 ms decoding response). Magnetic inductive charging tops up the
 *   battery through the skin while keeping temperature rise safely below the +2.0 C medical limit.
 */

export const VARIANTS = Object.freeze({
  gen1: Object.freeze({
    id: "gen1",
    label: "64 Threads (Gen 1)",
    threadCount: 64,
    sensorsPerThread: 16,
    totalSensors: 1024,
    threadWidthUm: 24,
    clarityBonusPct: 0,
    latencyFactor: 1.0,
    baseBatteryHrs: 11.2,
  }),
  gen2: Object.freeze({
    id: "gen2",
    label: "128 Threads (Gen 2)",
    threadCount: 128,
    sensorsPerThread: 8,
    totalSensors: 1024,
    threadWidthUm: 14,
    clarityBonusPct: 10,
    latencyFactor: 0.84,
    baseBatteryHrs: 11.2,
  }),
});

export const DEFAULTS = Object.freeze({
  thoughtPct: 72,
  chargingPct: 0,
  cutawayPct: 75,
});

function clamp(value, lo, hi, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

export function simModel(rawParams = {}, variantId = "gen1", t = 0) {
  const variant = VARIANTS[variantId] ?? VARIANTS.gen1;
  const thoughtPct = clamp(rawParams.thoughtPct, 0, 100, DEFAULTS.thoughtPct);
  const chargingPct = clamp(rawParams.chargingPct, 0, 100, DEFAULTS.chargingPct);
  const cutawayPct = clamp(rawParams.cutawayPct, 0, 100, DEFAULTS.cutawayPct);
  const timeSec = Number.isFinite(Number(t)) ? Number(t) : 0;

  const thoughtFrac = thoughtPct / 100;
  const chargeFrac = chargingPct / 100;
  const cutawayFrac = cutawayPct / 100;

  // Motor cortex population firing rate caught by active listening points (12..118 sparks/sec)
  const baseFiringHz = 12 + 96 * Math.pow(thoughtFrac, 1.12);
  const threadReachGain = variant.id === "gen2" ? 1.08 : 1.0;
  const signalRateHz = Math.round(baseFiringHz * threadReachGain);

  // Subtle biological rhythm around steady firing rate for smooth visual animation
  const neuralPulse =
    0.5 + 0.5 * Math.sin(timeSec * (2.6 + thoughtFrac * 5.2));

  // Signal clarity (%) rises smoothly as imagined movement stands out over background chatter;
  // spreading 1,024 sensors over 128 slimmer threads gives a +10% separation boost.
  const rawClarity =
    28 + 60 * Math.pow(thoughtFrac, 0.82) + variant.clarityBonusPct;
  const signalClarityPct = Math.round(Math.min(97, rawClarity));

  // On-board chip compresses raw ~200 Mbps brain waveforms into a tiny ~1.2-3.4 Mbps Bluetooth stream
  const bluetoothMbps = +(0.6 + 2.4 * thoughtFrac).toFixed(1);

  // End-to-end delay from neuron firing to on-screen cursor move (ms) — faster with clear intent
  const responseMs = Math.round(
    (28 - 14 * Math.pow(thoughtFrac, 0.8)) * variant.latencyFactor,
  );

  // Smooth cursor velocity on screen (cm/s equivalent)
  const cursorSpeedCmS =
    thoughtPct < 8
      ? 0
      : +(
          44 *
          Math.pow((thoughtPct - 8) / 92, 1.15) *
          (variant.id === "gen2" ? 1.12 : 1.0)
        ).toFixed(1);

  // Wireless inductive charging power (0..420 mW across ~5 mm scalp) and safe thermal rise (< 1.2 C)
  const isCharging = chargingPct >= 10;
  const chargePowerMw = isCharging ? Math.round(420 * chargeFrac) : 0;
  const chipTempRiseC = +(
    0.35 +
    0.25 * thoughtFrac +
    0.58 * chargeFrac
  ).toFixed(2);

  // All-day battery runtime in hours (or estimated minutes to full when charging)
  const batteryHours = +(
    variant.baseBatteryHrs -
    1.1 * thoughtFrac
  ).toFixed(1);

  return {
    variant: variant.id,
    variantLabel: variant.label,
    threadCount: variant.threadCount,
    sensorsPerThread: variant.sensorsPerThread,
    totalSensors: variant.totalSensors,
    threadWidthUm: variant.threadWidthUm,
    coinDiameterMm: 23.5,
    coinThicknessMm: 8.0,
    thoughtPct,
    thoughtFrac,
    chargingPct,
    chargeFrac,
    cutawayPct,
    cutawayFrac,
    isCharging,
    signalRateHz,
    neuralPulse,
    signalClarityPct,
    bluetoothMbps,
    responseMs,
    cursorSpeedCmS,
    chargePowerMw,
    chipTempRiseC,
    batteryHours,
    hud: [
      { label: "SENSORS", value: "1,024" },
      { label: "SIGNALS", value: `${signalRateHz} /sec` },
      { label: "CLARITY", value: `${signalClarityPct}%` },
      {
        label: isCharging ? "CHARGING" : "BATTERY",
        value: isCharging ? `${chargePowerMw} mW` : `${batteryHours} hrs`,
      },
    ],
  };
}
