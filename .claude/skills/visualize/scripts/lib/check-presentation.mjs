import { checkCalloutChromeOverlap } from "../../src/validation/studio.mjs";

// Runs inside the exported page. SVG font-size is in stage units. The screen
// transform also accounts for the current camera, scale and tile rotation.
export async function checkShortKeyLabels() {
  const svg = document.querySelector("svg.ec-svg");
  if (!svg) return [];
  const issues = new Set();
  const api = window.__studio;
  const caption = document.getElementById("sd-subtitle");
  for (const step of new Set([0, STUDIO_CONFIG.steps.length - 1])) {
    api.seekStep(step);
    api.settle();
    // The virtual clock advances the springs. Even the reduced-motion CSS
    // transition can leave the SVG at the previous camera for a paint.
    const pending = svg.getAnimations({ subtree: true }).filter(a => a instanceof CSSTransition);
    await Promise.allSettled(pending.map(a => a.finished));
    await new Promise(requestAnimationFrame);
    // Do not assume a diagram uses the opt-in strip/rail layout. Report
    // tiny free-form type separately, since a stage may include decoration.
    if (!svg.classList.contains("ec-short-keys")) {
      for (const text of svg.querySelectorAll("text")) {
        const matrix = text.getScreenCTM();
        if (!matrix || !text.textContent.trim() || !text.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const px = parseFloat(getComputedStyle(text).fontSize) * Math.hypot(matrix.c, matrix.d);
        if (px < 9) issues.add("step " + step + " diagram “" + text.textContent.slice(0, 48) + "” renders at " + px.toFixed(1) + "px");
      }
      continue;
    }
    if (step > 0 && caption.scrollTop > 0) issues.add("The new caption opened partway through the text");
    const panels = [...document.querySelectorAll(
      ".sd-steps,.sd-telemetry,.sd-tune,.sd-subtitle,.sd-dock,.sd-challenge,.sd-callout-chip[data-visible=true]",
    )].map(el => [el.classList[0], el.getBoundingClientRect()]);
    const tune = document.getElementById("sd-tune");
    if (tune?.offsetWidth) {
      const bounds = tune.getBoundingClientRect();
      for (const child of tune.querySelectorAll("input,.sd-control-label,.sd-control-val")) {
        const rect = child.getBoundingClientRect();
        if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 ||
            rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1) {
          issues.add("The Tune panel clips " + (child.dataset.control || child.textContent));
        }
      }
    }
    for (const el of svg.querySelectorAll(".ec-strip-key text,.ec-track-tile text")) {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const matrix = el.getScreenCTM();
      const size = parseFloat(getComputedStyle(el).fontSize) * Math.hypot(matrix.c, matrix.d);
      const value = el.matches(".ec-track-tile text:last-of-type");
      const name = "step " + step + " diagram " + (value ? "value " : "key ") + el.textContent;
      if (size < (value ? 9 : 11.5)) issues.add(name + " renders at " + size.toFixed(1) + "px");
      if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) {
        issues.add(name + " is off screen");
      }
      for (const [panel, other] of panels) {
        if (Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 &&
            Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1) {
          issues.add(name + " overlaps " + panel);
        }
      }
    }
    if (step === 0 && caption.scrollHeight > caption.clientHeight) {
      caption.scrollTop = caption.scrollHeight;
      const scrolled = caption.scrollTop;
      api.settle(2);
      if (!scrolled || caption.scrollTop !== scrolled) issues.add("Cannot hold a scroll position in the caption");
    }
  }
  return [...issues];
}

// Run after the desktop sweep on the same offline page. Inspect the actual DOM
// after resize, including labels and buttons that the canvas audit cannot see.
export async function checkPresentation(page, viewport, warnings = []) {
  const errors = [];
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.setViewport(viewport);
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const api = window.__studio;
    api.pause();
    api.seekStep(0);
    api.setMode("interactive");
    api.toggleControls(STUDIO_CONFIG.controls.length > 0);
    if (api.state().captionsOpen) document.getElementById("sd-subtitle").click();
    api.settle();
  });
  const { buttons, panels, callouts, aspectError } = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const boxes = (selector) => Array.from(document.querySelectorAll(selector), (node) => {
      const { x, y, width: w, height: h } = node.getBoundingClientRect();
      return { name: node.id || node.dataset.mode || node.className, x, y, w, h };
    }).filter(box => box.w && box.h);
    const canvas = document.getElementById("studio-canvas");
    return {
      aspectError: Math.abs(canvas.width / canvas.height - canvas.clientWidth / canvas.clientHeight),
      buttons: boxes(".sd-modes button, .sd-dock .sd-btn"),
      panels: boxes(".sd-steps, .sd-modes, .sd-telemetry, .sd-utils, .sd-tune, .sd-subtitle, .sd-dock"),
      callouts: window.__studio.state().callouts,
    };
  });
  if (!Number.isFinite(aspectError) || aspectError > 0.02) errors.push("Canvas did not fit after rotation");
  for (const { name, x, y, w, h } of buttons) {
    if (w < 44 || h < 44) errors.push(name + " tap target below 44px");
    if (x < -1 || y < -1 || x + w > viewport.width + 1 || y + h > viewport.height + 1) {
      errors.push(name + " off screen");
    }
  }
  for (const hit of checkCalloutChromeOverlap(callouts, panels)) errors.push(hit.message);

  // A malformed deep link must not silently revert the user's choice.
  const ignored = await page.evaluate(async () => {
    const api = window.__studio;
    const other = STUDIO_CONFIG.mode === "studio" ? "interactive" : "studio";
    api.setMode(other);
    location.hash = "mode=invalid";
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return api.state().mode === other;
  });
  if (!ignored) errors.push("Invalid mode fragment changed the active presentation");

  errors.push(...await page.evaluate(async () => {
    if (STUDIO_CONFIG.controlLinkVersion !== 1 || !STUDIO_CONFIG.controls.length) return [];
    const api = window.__studio;
    const go = async params => {
      const applied = new Promise(resolve => window.addEventListener("hashchange", resolve, { once: true }));
      location.hash = params.toString();
      await applied;
    };
    const { variantKeys } = api.diagnostics();
    const preset = STUDIO_CONFIG.variants.find(v => v.name === api.state().variant);
    const varying = STUDIO_CONFIG.controls.find(c => variantKeys.includes(c.id) &&
      preset?.defaults[c.id] === api.state().params[c.id] && c.min < c.max);
    const ctrl = varying ?? STUDIO_CONFIG.controls[0];
    const initial = api.state().params[ctrl.id];
    const next = initial === ctrl.min ? (ctrl.values?.[1] ?? ctrl.min + ctrl.step) : ctrl.min;
    const key = "p." + ctrl.id;
    const params = new URLSearchParams({ mode: "interactive", [key]: String(next) });
    await go(params);
    const input = [...document.querySelectorAll("input[data-control]")].find(el => el.dataset.control === ctrl.id);
    const shown = ctrl.values ? ctrl.values[Number(input?.value)] : Number(input?.value);
    const matches = value => Math.abs(value - next) <= 1e-10 * Math.max(1, Math.abs(next));
    if (!matches(api.state().params[ctrl.id]) || !matches(shown) || api.state().mode !== "interactive") {
      return ["Linked value did not reach the simulation and slider for " + ctrl.id];
    }
    const selected = () => document.querySelector('.sd-variant-btn[aria-pressed="true"]');
    if (varying && selected()) return ["A modified control still shows the original preset as selected"];
    // A bad entry must prevent even a valid sibling from taking effect.
    params.set(key, String(initial));
    params.set("p.", "1");
    await go(params);
    if (!matches(api.state().params[ctrl.id])) return ["Invalid link applied a partial slider update"];
    await go(new URLSearchParams({ mode: "studio" }));
    if (api.state().mode !== "studio" || !matches(api.state().params[ctrl.id])) {
      return ["Switching views reset the linked experiment"];
    }
    if (varying) {
      api.setVariant(preset.name);
      await Promise.resolve();
      if (selected()?.dataset.variant !== preset.name || api.state().params[ctrl.id] !== initial) {
        return ["Re-selecting the preset did not restore the original value and highlight"];
      }
    }
    if (typeof STUDIO_CONFIG.muted === "boolean") {
      api.setMode("studio");
      if (api.state().captionsOpen) document.getElementById("sd-subtitle").click();
      if (!api.state().soundOn) document.getElementById("sd-sound-btn").click();
      // Simulate narration already in progress without emitting audio. A
      // preset change can restart the voice before a late mute handler runs.
      const nextPreset = STUDIO_CONFIG.variants.find(v => v.name !== api.state().variant);
      const silent = new URLSearchParams({ mode: "studio", mute: "1" });
      if (nextPreset) silent.set("variant", nextPreset.name);
      const AudioPlayer = window.Audio;
      let starts = 0;
      try {
        window.Audio = class extends AudioPlayer { play() { starts++; return Promise.resolve(); } };
        document.getElementById("sd-play").click();
        starts = 0;
        await go(silent);
        const after = api.state();
        if (starts || after.playing || after.soundOn || !after.captionsOpen) {
          return ["A silent guide must stop narration before changing presets and show captions"];
        }
      } finally {
        api.pause();
        window.Audio = AudioPlayer;
      }
      await go(new URLSearchParams({ mode: "interactive", mute: "0" }));
      if (api.state().soundOn) return ["A link overrode the reader's mute setting"];
    }
    return [];
  }));

  // Check a real late step. The opening step rarely includes a challenge.
  if (await page.evaluate(() => STUDIO_CONFIG.controlLinkVersion === 1 && STUDIO_CONFIG.steps.some(s => s.tryOut))) {
    const issue = await page.evaluate(() => {
      const api = window.__studio;
      const last = STUDIO_CONFIG.steps.findLastIndex(s => s.tryOut);
      api.seekStep(last);
      const panel = document.getElementById("sd-challenge");
      if (panel.offsetWidth) return "An unsolicited challenge panel covers the phone view";
      const before = api.state();
      document.getElementById("sd-challenge-btn").click();
      const dialog = panel.closest("dialog");
      if (!dialog?.open || !panel.offsetWidth || !dialog.contains(document.activeElement)) {
        return "Challenge did not open a focused dialog on the phone";
      }
      dialog.querySelector(".sd-challenge-close").click();
      const after = api.state();
      if (dialog.open || panel.offsetWidth || last !== after.step ||
          JSON.stringify(before.params) !== JSON.stringify(after.params)) return "Closing a challenge changed the experiment";
    });
    if (issue) errors.push(issue);
  }
  const report = (size, error) => "[" + size.width + "x" + size.height + "] " + error;
  const results = errors.map(error => report(viewport, error));
  if (await page.$("svg.ec-short-keys")) {
    // Exercise both panels together on phones, square windows and tablets.
    const sizes = viewport.width > viewport.height
      ? [viewport, { width: 480, height: 320 }, { width: 700, height: 700 }, { width: 720, height: 540 }]
      : [viewport, { width: 320, height: 480 }, { width: 768, height: 1024 }];
    for (const size of sizes) {
      await page.setViewport(size);
      await page.evaluate(async () => {
        const api = window.__studio;
        api.setMode("studio");
        api.toggleControls(STUDIO_CONFIG.controls.length > 0);
        if (!api.state().captionsOpen) document.getElementById("sd-subtitle").click();
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
      for (const issue of await page.evaluate(checkShortKeyLabels)) results.push(report(size, issue));
    }
  } else if (await page.$("svg.ec-svg")) {
    for (const issue of await page.evaluate(checkShortKeyLabels)) warnings.push(report(viewport, issue));
  }
  return results;
}
