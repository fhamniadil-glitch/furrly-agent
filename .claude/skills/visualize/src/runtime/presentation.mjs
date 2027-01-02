// Register before the Director. A preset change while playing would start
// the next voice clip before the presentation could apply the mute setting.
export function pauseForSilentLink() {
  if (new URLSearchParams(location.hash.slice(1)).get("mute") === "1") window.__studio?.pause();
}

// Serialized into the offline page. The Director owns the live model and media.
export function installPresentation(config, studio, controlPatch) {
  const buttons = document.querySelectorAll(".sd-modes button");
  const canvas = document.getElementById("studio-canvas");
  const captions = document.getElementById("sd-subtitle");
  const state = studio.state;
  const panels = {
    interactive: { controlsOpen: config.controls.length > 0, captionsOpen: false },
    studio: { controlsOpen: false, captionsOpen: true },
  };
  let mode;
  studio.state = () => ({ ...state(), mode });
  studio.setMode = (next) => {
    if (next !== "interactive" && next !== "studio") throw Error("Unknown presentation mode");
    if (mode === next) return;
    const { controlsOpen, captionsOpen } = state();
    if (mode) panels[mode] = { controlsOpen, captionsOpen };
    if (next === "interactive") studio.pause();
    mode = next;
    document.body.dataset.mode = mode;
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
    // Never seek on a mode change. A seek resets the learner's experiment.
    if (captionsOpen !== panels[mode].captionsOpen) captions.click();
    studio.toggleControls(panels[mode].controlsOpen);
  };
  for (const button of buttons) {
    button.addEventListener("click", () => studio.setMode(button.dataset.mode));
  }
  // Play and its keyboard equivalent enter the guide before the Director starts audio.
  document.getElementById("sd-play").addEventListener("click", () => studio.setMode("studio"), true);
  // Native dialog controls and scrolling keep their keyboard behavior. Do
  // not let a bubbled key operate the paused lesson behind the evidence.
  document.getElementById("sd-evidence")?.addEventListener("keydown", (event) => event.stopPropagation());
  window.addEventListener("keydown", (event) => {
    if (event.target.closest?.("input, select, textarea, dialog, [contenteditable=true]")) return;
    if (!/^(?:ArrowLeft|ArrowRight| |[rtdmc])$/i.test(event.key)) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
      // Leave browser shortcuts alone instead of forwarding them to the Director.
      event.stopImmediatePropagation();
      return;
    }
    if (event.shiftKey && event.target === canvas && canvas.tabIndex === 0 && event.key.startsWith("Arrow")) return;
    if ((event.key === "ArrowLeft" && state().step === 0) ||
        (event.key === "ArrowRight" && state().step === config.steps.length - 1)) {
      // Re-seeking a clamped index would discard this experiment.
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === " " && !event.target.closest?.("button")) {
      studio.setMode("studio");
    }
  }, true);

  // Wrapped controls, inferred-part labels and captions vary by lesson and viewport.
  const root = document.body.style;
  const measure = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      root.setProperty("--" + target.className + "-height", target.offsetHeight + "px");
    }
  });
  for (const panel of document.querySelectorAll(".sd-top, .sd-dock, .sd-tune")) measure.observe(panel);

  // A linked or hand-edited experiment can diverge from the active preset
  // (e.g. a 4:1 bypass ratio with "Airliner (8:1)" selected). Watch the
  // Director's shared slider readouts so every change path uses the same rule.
  // Keep the authored variant for scene logic and narration.
  const variantKeys = studio.diagnostics().variantKeys;
  const distinguishing = config.controls.filter(c => variantKeys.includes(c.id));
  const tune = document.getElementById("sd-tune");
  if (tune && distinguishing.length) {
    const presets = document.querySelectorAll(".sd-variant-btn");
    const syncPreset = () => {
      const { variant, params } = state();
      const defaults = config.variants.find(v => v.name === variant)?.defaults ?? {};
      const adjusted = distinguishing.some(c => Object.hasOwn(defaults, c.id) && defaults[c.id] !== params[c.id]);
      for (const button of presets) {
        button.setAttribute("aria-pressed", String(!adjusted && button.dataset.variant === variant));
      }
    };
    new MutationObserver(syncPreset).observe(tune, { subtree: true, childList: true });
    syncPreset();
  }

  // The Director applies authored step and preset defaults first. Only
  // explicitly linked slider values override them. An ordinary mode change
  // must leave the learner's live experiment untouched.
  function applyLink(initial) {
    const params = new URLSearchParams(location.hash.slice(1));
    const muted = (initial && config.muted) || params.get("mute") === "1";
    // Only the reader can turn sound back on.
    if (muted && state().soundOn) document.getElementById("sd-sound-btn").click();
    const name = params.get("mode");
    if (name === "interactive" || name === "studio") studio.setMode(name);
    else if (initial) studio.setMode(config.mode);
    if (muted && mode === "studio" && !state().captionsOpen) captions.click();
    const entries = [];
    for (const [key, raw] of params) {
      if (!key.startsWith("p.")) continue;
      const value = Number(raw);
      if (String(value) !== raw || entries.length >= 32) return;
      entries.push([key.slice(2), value]);
    }
    if (!entries.length) return;
    const patch = controlPatch(config.controls, entries);
    if (patch) studio.setSim(patch);
  }
  // Existing scenes can queue their own caption defaults while mounting.
  // Apply the requested presentation after those defaults, before first paint.
  queueMicrotask(() => applyLink(true));
  window.addEventListener("hashchange", () => applyLink(false));
}
