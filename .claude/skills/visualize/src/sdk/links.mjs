import { controlPatch, MODES } from "../contracts/presentation.mjs";
import { CatalogError } from "./catalog.mjs";

// Resolve against the current bytes. The client supplies a catalog ID and
// structured choices, never a filesystem path or an arbitrary URL fragment.
export function resolveLessonLink(catalog, { lessonId, expectedSha256, mode, muted, step, variant, controls }) {
  const { manifest, config } = catalog.load(lessonId, { expectedSha256 });
  const { id, filePath, review } = manifest;
  const params = new URLSearchParams();
  if (mode !== undefined) {
    if (!MODES.includes(mode) || !manifest.mode) {
      throw new CatalogError("INVALID_MODE", "This file does not support the requested view. Check get_lesson or omit mode.");
    }
    params.set("mode", mode);
  }
  if (muted !== undefined && typeof muted !== "boolean") {
    throw new CatalogError("INVALID_INPUT", "Use a boolean for muted.");
  }
  if (muted) {
    if (typeof manifest.muted !== "boolean") {
      throw new CatalogError("UNSUPPORTED", "This page cannot start muted from a link. Turn sound off before pressing Play.");
    }
    params.set("mute", "1");
  }
  if (step !== undefined) {
    if (!Number.isSafeInteger(step) || step < 0 || step >= manifest.stepCount) {
      throw new CatalogError("INVALID_STEP", "Use a zero-based step within this lesson.");
    }
    params.set("step", String(step));
  }
  if (variant !== undefined) {
    const fixed = config.steps[step ?? 0]?.variant;
    if (typeof variant !== "string" || !variant || variant.length > 256 ||
        !Array.isArray(config.variants) || !config.variants.some(v => v?.name === variant) ||
        (fixed && fixed !== variant)) {
      throw new CatalogError("INVALID_VARIANT", "Use a named variant compatible with the selected step. Check get_lesson.");
    }
    params.set("variant", variant);
  }
  if (controls !== undefined) {
    if (manifest.controlLinkVersion !== 1) {
      throw new CatalogError("UNSUPPORTED", "This file cannot open with custom slider values. Use its controls manually.");
    }
    const patch = controls && typeof controls === "object" && !Array.isArray(controls) &&
      controlPatch(config.controls, Object.entries(controls));
    if (!patch) {
      throw new CatalogError("INVALID_CONTROL", "Use declared control IDs and numeric values within each range and step or list of stops. Check get_lesson.");
    }
    for (const key of Object.keys(patch).sort()) params.set("p." + key, String(patch[key]));
  }
  const href = filePath + (params.size ? "#" + params : "");
  return { id, filePath, href, review, launched: false };
}
