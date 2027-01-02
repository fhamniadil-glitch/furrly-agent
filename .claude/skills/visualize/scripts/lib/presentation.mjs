import { MODES, requireMode } from "../../src/contracts/presentation.mjs";

// Scaffolds can resolve "auto" from the question. A standalone builder cannot.
export function modeFlag(arg, next, { allowAuto = false } = {}) {
  if (arg !== "--mode" && !arg.startsWith("--mode=")) return;
  const value = arg === "--mode" ? next : arg.slice("--mode=".length);
  if (!allowAuto) return requireMode(value);
  if (value === "auto" || MODES.includes(value)) return value;
  throw new Error("--mode needs auto, interactive or studio.");
}

// No default on historical builders. Preserve the exact reviewed bytes.
export function buildMode(argv, fallback) {
  let mode = fallback;
  for (let i = 0; i < argv.length; i++) {
    const value = modeFlag(argv[i], argv[i + 1]);
    if (value !== undefined) mode = value;
  }
  return mode;
}
