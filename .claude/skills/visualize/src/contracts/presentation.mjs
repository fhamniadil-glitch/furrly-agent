// Presentation changes the entry point, never the renderer or quality settings.
export const MODES = Object.freeze(["interactive", "studio"]);

export function requireMode(value) {
  if (!MODES.includes(value)) throw new Error("Expected mode interactive or studio.");
  return value;
}

// Serialized into opted-in HTML too. Keep this pure and self-contained.
// Reject the whole patch instead of silently clamping or applying a subset.
export function controlPatch(controls, entries) {
  if (!Array.isArray(controls) || !entries.length || entries.length > 32) return null;
  const patch = Object.create(null);
  for (const [id, value] of entries) {
    if (typeof id !== "string" || !/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/.test(id) ||
        ["__proto__", "constructor", "prototype"].includes(id) || Object.hasOwn(patch, id) ||
        !Number.isFinite(value)) return null;
    const matches = controls.filter(c => c?.id === id);
    if (matches.length !== 1) return null;
    const { values, min, max, step } = matches[0];
    if (values !== undefined) {
      if (!Array.isArray(values) || !values.every(Number.isFinite) || !values.includes(value)) return null;
    } else {
      if (![min, max, step].every(Number.isFinite) || step <= 0 || value < min || value > max) return null;
      const ticks = (value - min) / step;
      const tolerance = Math.min(1e-7, 8 * Number.EPSILON * Math.max(1, Math.abs(ticks), Math.abs(min / step)));
      if (!Number.isSafeInteger(Math.round(ticks)) || Math.abs(ticks - Math.round(ticks)) > tolerance) return null;
    }
    patch[id] = value;
  }
  return patch;
}
