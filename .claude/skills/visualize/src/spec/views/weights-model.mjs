// Pure deterministic math helpers for spatial weighted-selection & attention views.
export const DEFAULT_TOKENS = Object.freeze(["The", "cat", "sat", "quietly"]);
export const DEFAULT_VALUES = Object.freeze([0.2, 0.9, 0.55, 0.35]);

/**
 * Computes exact normalized softmax weights, Shannon entropy (bits), peak index,
 * and weighted output value for a 4-source attention / selection bank.
 */
export function weightProfile(focus, temperature, affinity, values = DEFAULT_VALUES) {
  if (!Number.isFinite(temperature) || temperature <= 0) throw new RangeError("Temperature must be positive.");
  const scores = values.map((_, i) => affinity * Math.exp(-Math.pow(i - focus, 2) / 1.15));
  const maxS = Math.max(...scores);
  const exps = scores.map(s => Math.exp((s - maxS) / temperature));
  const sum = exps.reduce((a, b) => a + b, 0);
  const weights = exps.map(e => e / sum);
  const entropy = -weights.reduce((acc, w) => acc + (w > 1e-12 ? w * Math.log2(w) : 0), 0);
  let peakIndex = 0;
  for (let i = 1; i < weights.length; i++) if (weights[i] > weights[peakIndex]) peakIndex = i;
  const outputVal = weights.reduce((acc, w, i) => acc + w * values[i], 0);
  return {
    scores,
    weights,
    peakIndex,
    peakWeight: weights[peakIndex],
    entropy,
    outputVal,
  };
}
