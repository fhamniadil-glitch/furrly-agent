// Browser-side Director runtime. Serialized via toString() into the standalone HTML page,
// so it must not reference any module-scoped identifiers outside its own body.
export function directorRuntime(CONFIG, externalSimModel) {
  const $ = (id) => document.getElementById(id);
  const canvas = $("studio-canvas");
  const stepsNav = $("sd-steps");
  const telemetryEl = $("sd-telemetry");
  const themeBtn = $("sd-theme-btn");
  const soundBtn = $("sd-sound-btn");
  const calloutLayer = $("sd-callouts");
  const calloutSvg = $("sd-callout-svg");
  const challengeEl = $("sd-challenge");
  const challengePromptEl = $("sd-challenge-prompt");
  const challengeStatusEl = $("sd-challenge-status");
  const continueBtn = $("sd-continue-btn");
  const subtitleBtn = $("sd-subtitle");
  const subtitleTextEl = $("sd-subtitle-text");
  const subProgressFill = $("sd-sub-progress-fill");
  const tunePanel = $("sd-tune");
  const tuneBtn = $("sd-tune-btn");
  const challengeBtn = $("sd-challenge-btn");
  const prevBtn = $("sd-prev");
  const playBtn = $("sd-play");
  const nextBtn = $("sd-next");
  const resetBtn = $("sd-reset-btn");

  const STEPS = CONFIG.steps || [];
  const VARIANTS = CONFIG.variants || [];
  const CONTROLS = CONFIG.controls || [];
  const TELEMETRY = CONFIG.telemetry || [];
  const VOICE = CONFIG.voice || null;

  const compileErrors = [];
  const runtimeIssues = [];
  const tryOutCompileErrors = new Set();

  const recordIssue = (kind, label, err) => {
    const message = err && typeof err === "object" && "message" in err ? String(err.message) : String(err);
    if (runtimeIssues.length < 100) {
      runtimeIssues.push({ kind, label, message });
    }
    return message;
  };

  const compileFn = (src, fallback, label) => {
    if (!src) return fallback;
    try {
      const fn = new Function("return (" + src + ");")();
      if (typeof fn === "function") return fn;
      const msg = `Expression for ${label} did not evaluate to a function`;
      console.error("[studio] failed to compile " + label + ":", msg);
      compileErrors.push({ label, message: msg });
      recordIssue("compile", label, msg);
      return fallback;
    } catch (err) {
      console.error("[studio] failed to compile " + label + ":", err);
      const message = recordIssue("compile", label, err);
      compileErrors.push({ label, message });
      return fallback;
    }
  };

  const telemetryFns = TELEMETRY.map((t) =>
    compileFn(
      t.formatSrc,
      (sim) => (sim && sim[t.id] != null ? String(sim[t.id]) : ""),
      `telemetry:${t.id}`,
    ),
  );
  const tryOutFns = STEPS.map((s, idx) => {
    if (!s.tryOut) return null;
    const beforeCount = compileErrors.length;
    const fn = compileFn(s.tryOut.checkSrc, () => false, `tryOut:step${idx}`);
    if (compileErrors.length > beforeCount) {
      tryOutCompileErrors.add(idx);
    }
    return fn;
  });

  // Identify keys whose values differ across variants so variant choice persists across steps.
  const variantKeys = new Set();
  if (VARIANTS.length > 1) {
    const allKeys = new Set();
    for (const v of VARIANTS) {
      for (const k of Object.keys(v.defaults || {})) allKeys.add(k);
    }
    for (const k of allKeys) {
      const first = VARIANTS[0].defaults?.[k];
      if (VARIANTS.some((v) => v.defaults?.[k] !== first)) variantKeys.add(k);
    }
  }

  const getVariantObj = (name) =>
    VARIANTS.find((v) => v.name === name) || VARIANTS[0] || { name: "default", label: "Default", defaults: {} };
  // How the chosen depth words each step and readout, or null for the lesson as written.
  let wording = null;
  // <dual-session>
  let sessionOverlays = null;
  let sessionFocusEntity = null;
  let sessionScene = null;
  // A preset was chosen on this step. It needs the whole machine, not the close-up the step is about.
  let answering = false;
  // The step's own camera and parts, unless an open comparison brings its own.
  function showAuthoredCamera() {
    const answer = window.__studio?.causes?.view, camera = STEPS[answering ? 0 : state.step]?.camera;
    if (answer?.camera) controller?.setCamera?.(answer.camera, undefined);
    else controller?.setCamera?.(camera?.preset ?? "hero", camera?.zoom ?? 1);
  }
  const authoredReveal = () => answering || window.__studio?.causes?.view ? null : STEPS[state.step]?.reveal ?? null;
  function applySessionFocus() {
    const step = STEPS[state.step];
    const answer = window.__studio?.causes?.view;
    const ids = sessionFocusEntity ? [sessionFocusEntity] : sessionScene?.frame ?? (answer || answering ? null : step?.focus) ?? null;
    try { controller?.setFocus?.(ids, step?.accents || null); } catch {}
  }
  // </dual-session>

  const initialVariant = VARIANTS[0]?.name || "default";
  const state = {
    step: 0,
    variant: initialVariant,
    theme: CONFIG.themeDefault === "dark" ? "dark" : "light",
    playing: false,
    soundOn: true,
    controlsOpen: false,
    captionsCollapsed: true,
    challengePinned: false,
    challengeMet: false,
    userTouched: new Set(),
    params: { ...(VARIANTS[0]?.defaults || {}), ...(STEPS[0]?.sim || {}) },
    simOut: {},
    telemetrySnapshot: [],
    calloutBoxes: [],
  };

  let controller = null;
  let audioEl = null;
  let silentTimerStart = 0;
  let silentDuration = 5.5;
  let lastFrameTime = performance.now();
  let stepStartTime = lastFrameTime;
  let calloutNodes = [];
  const loggedStepErrors = new Set();

  function logStepError(key, prefix, err) {
    if (loggedStepErrors.has(key)) return;
    loggedStepErrors.add(key);
    console.error(prefix, err);
    recordIssue("runtime", key, err);
  }

  function getSimFn() {
    return typeof externalSimModel === "function"
      ? externalSimModel
      : typeof globalThis.simModel === "function"
        ? globalThis.simModel
        : null;
  }

  function runSim(params, variantName, t = 0, throttlePerStep = false) {
    const fn = getSimFn();
    if (!fn) return { ...params };
    try {
      const out = fn({ ...params }, variantName, t);
      return out && typeof out === "object" ? out : { ...params };
    } catch (err) {
      if (throttlePerStep) {
        logStepError("simModel", "[studio] simModel threw:", err);
      } else {
        console.error("[studio] simModel threw:", err);
        recordIssue("runtime", "simModel", err);
      }
      return { ...params };
    }
  }

  function formatControlValue(ctrl, val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return "";
    // <dual-session>
    if (ctrl.states) return ctrl.states[Math.round((num - ctrl.min) / ctrl.step)] ?? "";
    // </dual-session>
    if (ctrl.values) return String(num) + ctrl.unit;
    const stepStr = String(ctrl.step || 1);
    const decimals = stepStr.includes(".") ? stepStr.split(".")[1].length : 0;
    const isPercent01 = ctrl.unit === "%" && ctrl.max <= 1.0001 && ctrl.min >= 0;
    if (isPercent01) return `${Math.round(num * 100)}%`;
    const formatted =
      decimals > 0
        ? num.toFixed(Math.min(decimals, 2)).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1")
        : String(Math.round(num));
    return ctrl.unit ? `${formatted}${ctrl.unit}` : formatted;
  }

  function getVoiceClip(stepIdx, variantName) {
    if (!VOICE) return null;
    const map = VOICE.variants && typeof VOICE.variants === "object" ? VOICE.variants : VOICE;
    const list =
      (Array.isArray(map?.[variantName]) && map[variantName]) ||
      (Array.isArray(map?.[VARIANTS[0]?.name]) && map[VARIANTS[0]?.name]) ||
      (Array.isArray(VOICE) ? VOICE : null) ||
      (map && typeof map === "object" ? Object.values(map).find((v) => Array.isArray(v)) : null);
    if (!list) return null;
    return list[stepIdx] || null;
  }

  function stopAudio() {
    // <dual-session>
    window.__studio?.speech?.stop();
    // </dual-session>
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.onended = null;
        audioEl.onerror = null;
        audioEl.src = "";
      } catch {}
      audioEl = null;
    }
  }

  function setProgress(ratio) {
    const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
    if (subProgressFill) subProgressFill.style.width = `${(clamped * 100).toFixed(1)}%`;
  }

  function updateThemeUI() {
    document.documentElement.dataset.theme = state.theme;
    document.body.dataset.theme = state.theme;
    if (themeBtn) {
      const label = themeBtn.querySelector("span");
      if (label) label.textContent = state.theme === "dark" ? "Light" : "Dark";
      themeBtn.setAttribute("aria-label", state.theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
    }
  }

  function updateSoundUI() {
    if (!soundBtn) return;
    soundBtn.setAttribute("aria-pressed", String(state.soundOn));
    const label = soundBtn.querySelector("span");
    if (label) label.textContent = state.soundOn ? "Sound" : "Muted";
    const wave = soundBtn.querySelector(".sd-sound-wave");
    if (wave) wave.style.opacity = state.soundOn ? "1" : "0.2";
  }

  // <dual-session>
  // A step can also be read aloud on its own, when the reader turns the sound on.
  let reading = false;
  // </dual-session>
  function updatePlayUI() {
    if (!playBtn) return;
    playBtn.dataset.playing = String(state.playing);
    playBtn.setAttribute("aria-label", state.playing ? "Pause narration" : "Play narration");
    const label = playBtn.querySelector(".sd-play-label");
    if (label) label.textContent = state.playing ? "Pause" : "Play";
    // <dual-session>
    if (reading && !state.playing) {
      playBtn.dataset.playing = "true";
      playBtn.setAttribute("aria-label", "Pause narration");
      if (label) label.textContent = "Pause";
    }
    // </dual-session>
  }

  function syncSlidersFromParams() {
    for (const ctrl of CONTROLS) {
      if (ctrl.values) {
        const target = Number(state.params[ctrl.id]);
        state.params[ctrl.id] = ctrl.values.reduce((a, b) => Math.abs(b - target) < Math.abs(a - target) ? b : a);
      }
      if (!tunePanel) continue;
      const input = tunePanel.querySelector(`input[data-control="${ctrl.id}"]`);
      const out = tunePanel.querySelector(`[data-control-val="${ctrl.id}"]`);
      const val = state.params[ctrl.id];
      if (input && val != null) {
        input.value = String(ctrl.values ? ctrl.values.indexOf(val) : val);
        if (ctrl.values) input.setAttribute("aria-valuetext", formatControlValue(ctrl, val));
        // <dual-session>
        if (ctrl.states) input.setAttribute("aria-valuetext", formatControlValue(ctrl, val));
        // </dual-session>
      }
      if (out && val != null) out.textContent = formatControlValue(ctrl, val);
    }
  }

  function syncVariantButtons() {
    for (const btn of document.querySelectorAll(".sd-variant-btn")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.variant === state.variant));
    }
  }

  function syncStepPills() {
    if (!stepsNav) return;
    for (const btn of stepsNav.querySelectorAll(".sd-step")) {
      const idx = Number(btn.dataset.step);
      if (idx === state.step) btn.setAttribute("aria-current", "step");
      else btn.removeAttribute("aria-current");
    }
  }

  function updateTelemetry(throttlePerStep = false) {
    if (!telemetryEl) return;
    const snap = [];
    for (let i = 0; i < TELEMETRY.length; i++) {
      const item = TELEMETRY[i];
      let val = "";
      try {
        const res = telemetryFns[i](state.simOut, state.params, state.variant);
        val = res == null ? "" : String(res);
      } catch (err) {
        if (throttlePerStep) {
          logStepError(
            `telemetry:${item.id}`,
            "[studio] telemetry formatter threw (" + item.id + "):",
            err,
          );
        } else {
          console.error("[studio] telemetry formatter threw (" + item.id + "):", err);
          recordIssue("runtime", `telemetry:${item.id}`, err);
        }
        val = "";
      }
      snap.push({ id: item.id, label: wording?.labels[item.id] ?? item.label, value: val });
    }
    const unchanged =
      snap.length === state.telemetrySnapshot.length &&
      snap.every((s, idx) => s.value === state.telemetrySnapshot[idx]?.value && s.label === state.telemetrySnapshot[idx].label);
    if (unchanged && state.telemetrySnapshot.length > 0) return;

    const frag = document.createDocumentFragment();
    for (const item of snap) {
      const span = document.createElement("span");
      span.className = "sd-tel-item";
      const lbl = document.createElement("span");
      lbl.className = "sd-tel-label";
      lbl.textContent = item.label;
      const num = document.createElement("span");
      num.className = "sd-tel-val";
      num.textContent = item.value;
      span.append(lbl, num);
      frag.appendChild(span);
    }
    telemetryEl.replaceChildren(frag);
    state.telemetrySnapshot = snap;
  }

  function updateSubtitle() {
    const step = STEPS[state.step];
    const clip = getVoiceClip(state.step, state.variant);
    const text = (clip && clip.text) || step?.narrationByVariant?.[state.variant] || step?.narration || step?.title || "";
    if (subtitleTextEl) subtitleTextEl.textContent = text;
    if (subtitleBtn) {
      subtitleBtn.dataset.collapsed = String(state.captionsCollapsed);
      subtitleBtn.setAttribute("aria-pressed", String(!state.captionsCollapsed));
      subtitleBtn.style.display = text ? "" : "none";
    }
    // <dual-session>
    const copyPatch = sessionOverlays?.stepCopy?.[String(state.step)];
    const overlayText = copyPatch?.narrationByVariant?.[state.variant] || copyPatch?.narration || copyPatch?.title;
    if (!overlayText && wording && subtitleTextEl) subtitleTextEl.textContent = wording.steps[state.step].narration;
    if (overlayText) {
      if (subtitleTextEl) subtitleTextEl.textContent = overlayText;
      if (subtitleBtn) subtitleBtn.style.display = "";
    }
    // </dual-session>
  }

  function evaluateChallenge(throttlePerStep = false) {
    const step = STEPS[state.step];
    const tryOut = step?.tryOut;
    const hasTryOut = Boolean(tryOut);
    state.challengeMet = false;

    if (challengeBtn) {
      challengeBtn.setAttribute("aria-pressed", String(hasTryOut && !challengeEl?.hidden));
    }
    if (!challengeEl) return;

    if (!hasTryOut) {
      challengeEl.hidden = true;
      challengeEl.dataset.verified = "false";
      return;
    }

    let ok = false;
    if (tryOutFns[state.step]) {
      try {
        ok = Boolean(tryOutFns[state.step](state.simOut, state.params, state.variant));
      } catch (err) {
        if (throttlePerStep) {
          logStepError(`tryOut:step${state.step}`, "[studio] tryOut check threw:", err);
        } else {
          console.error("[studio] tryOut check threw:", err);
          recordIssue("runtime", `tryOut:step${state.step}`, err);
        }
        ok = false;
      }
    }

    state.challengeMet = ok;
    challengeEl.hidden = false;
    challengeEl.dataset.verified = String(ok);
    const said = wording?.steps[state.step].tryOut ?? tryOut;
    if (challengePromptEl) challengePromptEl.textContent = said.prompt;
    if (challengeStatusEl) {
      challengeStatusEl.textContent = ok
        ? said.successText || "Verified with the live simulation."
        : "Use the presets or Tune sliders below — verified live.";
    }
    if (continueBtn) {
      continueBtn.textContent = state.step < STEPS.length - 1 ? "Continue →" : "Finish ✓";
    }
  }

  function recomputeSim(syncSceneNow) {
    const elapsedSec = Math.max(0, (performance.now() - stepStartTime) / 1000);
    state.simOut = runSim(state.params, state.variant, elapsedSec);
    updateTelemetry();
    evaluateChallenge();
    if (syncSceneNow && controller?.update) {
      try {
        controller.update(0, state.simOut, { ...state.params }, STEPS[state.step]);
      } catch (err) {
        logStepError("controller.update", "[studio] controller.update threw:", err);
      }
    }
    window.__studio?.onSim?.();
  }

  // ---- Collision-Aware Floating Callout Layer (HARD BUDGET: MAX 2) ----
  function rebuildCalloutDom() {
    if (!calloutLayer || !calloutSvg) return;
    for (const n of calloutNodes) n.chip.remove();
    calloutNodes = [];
    calloutSvg.replaceChildren();

    const step = STEPS[state.step];
    const list = (step?.callouts || []).slice(0, 2);
    // <dual-session>
    if (wording) list.splice(0, list.length, ...wording.steps[state.step].callouts.slice(0, 2));
    const overlayCallouts = sessionOverlays?.stepCopy?.[String(state.step)]?.callouts;
    if (Array.isArray(overlayCallouts)) list.splice(0, list.length, ...overlayCallouts.slice(0, 2));
    else if (sessionScene?.frame) {
      // Name what is framed, in the words another step already uses for it.
      const entities = globalThis.STUDIO_SPEC?.entities ?? [];
      list.splice(0, list.length, ...sessionScene.frame.slice(0, 2).map((target) => ({
        target,
        label: (wording?.steps ?? STEPS).flatMap((s) => s.callouts || []).find((c) => c.target === target)?.label
          ?? wording?.parts[target] ?? entities.find((e) => e.id === target)?.label ?? target,
      })));
    }
    const named = window.__studio?.causes?.labels;
    // A step's labels are written for its own numbers. A change shows the opening ones, as it does the opening view.
    if (answering && !sessionScene?.frame) list.splice(0, list.length, ...((wording?.steps ?? STEPS)[0].callouts || []).slice(0, 2));
    if (named && !sessionScene?.frame) list.splice(0, list.length, ...named);
    // </dual-session>
    const NS = "http://www.w3.org/2000/svg";

    for (const item of list) {
      const chip = document.createElement("div");
      chip.className = "sd-callout-chip";
      chip.dataset.target = item.target;
      chip.dataset.visible = "false";
      chip.textContent = liveLabel(item.label);
      calloutLayer.appendChild(chip);

      const line = document.createElementNS(NS, "path");
      line.setAttribute("class", "sd-callout-line");
      line.style.display = "none";
      const halo = document.createElementNS(NS, "circle");
      halo.setAttribute("class", "sd-callout-halo");
      halo.setAttribute("r", "5.5");
      halo.style.display = "none";
      const dot = document.createElementNS(NS, "circle");
      dot.setAttribute("class", "sd-callout-dot");
      dot.setAttribute("r", "3");
      dot.style.display = "none";

      calloutSvg.append(line, halo, dot);
      calloutNodes.push({ item, chip, line, halo, dot });
    }
  }

  // "{pitchHz}" in a label shows that slider or reading as it is now.
  function liveLabel(label) {
    return label.replace(/\{(\w+)\}/g, (_, id) => {
      const control = CONTROLS.find((c) => c.id === id);
      if (control) return formatControlValue(control, state.params[id]);
      return state.telemetrySnapshot.find((t) => t.id === id)?.value ?? "";
    });
  }

  function layoutCallouts() {
    if (!calloutNodes.length) {
      state.calloutBoxes = [];
      return;
    }
    const W = window.innerWidth || 1280;
    const H = window.innerHeight || 720;
    const marginX = 20;
    const minX = Math.max(marginX, (window.__studio?.causes?.right ?? 0) + 12);
    // Panels wrap to other heights by lesson and window. Measure the open ones
    // so a label never slides underneath. A closed panel measures zero.
    const panel = (el) => {
      const rect = el?.getBoundingClientRect();
      return rect?.width ? rect : null;
    };
    const minY = Math.max(88, (panel(stepsNav)?.bottom ?? 0) + 8);
    const bottomReserve = state.controlsOpen ? 196 : 144;
    let maxYBase = H - bottomReserve;
    for (const el of [tunePanel, subtitleBtn]) {
      const top = (panel(el)?.top ?? H) - 8;
      // Two labels need 64px. An open caption on a short phone may not leave it.
      if (top - minY >= 64) maxYBase = Math.min(maxYBase, top);
    }
    maxYBase = Math.max(minY + 40, maxYBase);
    const challenge = panel(challengeEl);
    // The left limit for a label at this height. Beside the challenge it is the panel's edge.
    const startX = (b) => {
      const beside = challenge && b.y < challenge.bottom + 8 && b.y + b.h > challenge.top - 8;
      const edge = beside ? challenge.right + 12 : 0;
      return edge + b.w + marginX <= W ? Math.max(minX, edge) : minX;
    };
    const clampBox = (b) => {
      b.y = Math.max(minY, Math.min(maxYBase - b.h, b.y));
      b.x = Math.max(startX(b), Math.min(W - b.w - marginX, b.x));
    };

    const visible = [];
    for (const node of calloutNodes) {
      const label = liveLabel(node.item.label);
      if (node.chip.textContent !== label) node.chip.textContent = label;
      let pos = null;
      try {
        pos = controller?.getCalloutPos?.(node.item.target) ?? null;
      } catch (err) {
        logStepError(
          `callout:${node.item.target}`,
          "[studio] getCalloutPos threw (" + node.item.target + "):",
          err,
        );
        pos = null;
      }
      let ax = NaN;
      let ay = NaN;
      let ok = false;
      if (Array.isArray(pos) && pos.length >= 2) {
        ax = Number(pos[0]);
        ay = Number(pos[1]);
        ok = Number.isFinite(ax) && Number.isFinite(ay);
      } else if (pos && typeof pos === "object" && pos.visible !== false) {
        ax = Number(pos.x);
        ay = Number(pos.y);
        ok = Number.isFinite(ax) && Number.isFinite(ay);
      }

      if (!ok || ax < -30 || ax > W + 30 || ay < -30 || ay > H + 30) {
        node.chip.dataset.visible = "false";
        node.line.style.display = "none";
        node.halo.style.display = "none";
        node.dot.style.display = "none";
        continue;
      }

      const w = node.chip.offsetWidth || Math.min(220, Math.max(90, label.length * 7.2 + 24));
      const h = node.chip.offsetHeight || 29;
      const place = node.item.place;
      let rawX;
      let rawY;
      if (place === "top") {
        rawX = ax - w / 2;
        rawY = ay - 52 - h;
      } else if (place === "bottom") {
        rawX = ax - w / 2;
        rawY = ay + 46;
      } else if (place === "left") {
        rawX = ax - 54 - w;
        rawY = ay - h / 2;
      } else if (place === "right") {
        rawX = ax + 54;
        rawY = ay - h / 2;
      } else {
        const side = ax < W * 0.5 ? -1 : 1;
        const dy = ay < H * 0.44 ? -44 : 36;
        rawX = side < 0 ? ax - 54 - w : ax + 54;
        rawY = ay + dy - h / 2;
      }

      // <dual-session>
      const guide = window.__studio?.learning?.layout();
      if (guide) {
        rawX = Math.min(guide.left - w - 12, Math.max(marginX, ax - w / 2));
        rawY = guide.top;
      }
      // </dual-session>
      const box = { node, ax, ay, x: rawX, y: rawY, w, h };
      clampBox(box);
      visible.push(box);
    }

    // <dual-session>
    // Beside the guide, labels share one row above the model. Part them sideways.
    const column = visible.length === 2 && window.__studio?.learning?.layout();
    // One thing above the other: the lower label's line goes round the side, never through the upper one.
    const [above, below] = [...visible].sort((a, b) => a.ay - b.ay);
    const subject = column && below.ay - above.ay > 90 && Math.abs(below.ax - above.ax) < 0.6 * (below.ay - above.ay)
      ? canvas?.__studioStage?.getSubjectBounds?.() : null;
    if (subject) {
      const start = startX(below);
      // The challenge can leave only a narrow gap beside the model. Run the line up that gap.
      const gap = start > minX && subject.left - 16 < start + 16;
      below.side = gap ? start - 6 : Math.max(start + 16, subject.left - 16);
      below.x = gap ? start + 6 : Math.max(start, below.side - below.w / 2);
      above.x = Math.min(column.left - above.w - 12, Math.max(above.x, below.x + below.w + 16));
    } else if (column) {
      const [l, r] = [...visible].sort((a, b) => a.ax - b.ax);
      const gap = l.x + l.w + 16 - r.x;
      if (gap > 0) {
        r.x = Math.min(column.left - r.w - 12, r.x + gap / 2);
        l.x = Math.max(startX(l), r.x - l.w - 16);
        r.x = Math.max(r.x, l.x + l.w + 16);
      }
      // Moved off the challenge, the label no longer sits over its part. Keep its line upright.
      if (startX(l) > minX && l.ax > l.x + 12 && l.ax < l.x + l.w - 12) l.side = l.ax;
    }
    // </dual-session>
    // Deterministic 2D AABB repulsion when 2 callouts are visible
    if (visible.length === 2) {
      const pad = 14;
      const [a, b] = visible;
      for (let iter = 0; iter < 6; iter++) {
        const ox = Math.min(a.x + a.w + pad, b.x + b.w + pad) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h + pad, b.y + b.h + pad) - Math.max(a.y, b.y);
        if (ox <= 0 || oy <= 0) break;

        if (oy <= ox * 1.35) {
          const aFirst = a.ay < b.ay || (a.ay === b.ay && a.y <= b.y);
          const half = oy * 0.5 + 1;
          if (aFirst) {
            a.y -= half;
            b.y += half;
          } else {
            b.y -= half;
            a.y += half;
          }
          clampBox(a);
          clampBox(b);
        } else {
          const aLeft = a.ax < b.ax || (a.ax === b.ax && a.x <= b.x);
          const half = ox * 0.5 + 1;
          if (aLeft) {
            a.x -= half;
            b.x += half;
          } else {
            b.x -= half;
            a.x += half;
          }
          clampBox(a);
          clampBox(b);
        }

        // If still overlapping after clamping one axis, separate on the alternate axis
        const ox2 = Math.min(a.x + a.w + pad, b.x + b.w + pad) - Math.max(a.x, b.x);
        const oy2 = Math.min(a.y + a.h + pad, b.y + b.h + pad) - Math.max(a.y, b.y);
        if (ox2 > 0 && oy2 > 0) {
          const aLeft = a.ax <= b.ax;
          const shift = ox2 * 0.5 + 2;
          if (aLeft) {
            a.x -= shift;
            b.x += shift;
          } else {
            b.x -= shift;
            a.x += shift;
          }
          clampBox(a);
          clampBox(b);
        }
      }
    }

    const snap = [];
    for (const box of visible) {
      const { node, ax, ay, x, y, w, h } = box;
      node.chip.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      node.chip.dataset.visible = "true";

      // Attach leader hairline to the nearest horizontal edge of the chip
      let ex = x + w / 2;
      let ey = y + h / 2;
      let elbowX = ex;
      if (ax < x) {
        ex = x;
        elbowX = Math.max(ax, x - 12);
      } else if (ax > x + w) {
        ex = x + w;
        elbowX = Math.min(ax, x + w + 12);
      } else {
        ey = ay < y ? y : y + h;
        elbowX = ex;
      }

      const d = `M${ax.toFixed(1)},${ay.toFixed(1)} L${elbowX.toFixed(1)},${ey.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`;
      node.line.setAttribute("d", d);
      // <dual-session>
      if (box.side) {
        const end = box.side < x ? `${(y + h / 2).toFixed(1)} L${x.toFixed(1)},${(y + h / 2).toFixed(1)}` : (y + h).toFixed(1);
        node.line.setAttribute("d", `M${ax.toFixed(1)},${ay.toFixed(1)} L${box.side.toFixed(1)},${ay.toFixed(1)} L${box.side.toFixed(1)},${end}`);
      }
      // </dual-session>
      node.line.style.display = "";
      node.halo.setAttribute("cx", ax.toFixed(1));
      node.halo.setAttribute("cy", ay.toFixed(1));
      node.halo.style.display = "";
      node.dot.setAttribute("cx", ax.toFixed(1));
      node.dot.setAttribute("cy", ay.toFixed(1));
      node.dot.style.display = "";

      snap.push({
        target: node.item.target,
        label: node.chip.textContent,
        x: Math.round(x),
        y: Math.round(y),
        w: Math.round(w),
        h: Math.round(h),
        ax: Math.round(ax),
        ay: Math.round(ay),
      });
    }
    state.calloutBoxes = snap;
  }

  // ---- Playback & Audio Sequencing ----
  function onStepMediaFinished() {
    if (!state.playing) return;
    const step = STEPS[state.step];
    // Pause cleanly on interactive micro-challenges until verified!
    if (step?.tryOut && !state.challengeMet) {
      pausePlayback();
      setProgress(1);
      return;
    }
    if (state.step < STEPS.length - 1) {
      seekStep(state.step + 1, { keepPlaying: true });
    } else {
      pausePlayback();
      setProgress(1);
    }
  }

  function startCurrentStepMedia() {
    stopAudio();
    setProgress(0);
    if (!state.playing) return;

    const clip = getVoiceClip(state.step, state.variant);
    // <dual-session>
    if (window.__studio?.speech) {
      audioEl = window.__studio.speech.step(state.step, () => {
        audioEl = null;
        setProgress(1);
        onStepMediaFinished();
      });
      return;
    }
    const copyPatch = sessionOverlays?.stepCopy?.[String(state.step)];
    if (wording || (copyPatch && (copyPatch.narration !== undefined || copyPatch.narrationByVariant !== undefined))) {
      silentDuration = Number(clip?.duration) || 5.5;
      silentTimerStart = performance.now();
      return;
    }
    // </dual-session>
    if (state.soundOn && clip && clip.audio) {
      const src = String(clip.audio).startsWith("data:")
        ? clip.audio
        : `data:${clip.type || "audio/mpeg"};base64,${clip.audio}`;
      const el = new Audio(src);
      audioEl = el;
      el.onended = () => {
        if (audioEl !== el) return;
        setProgress(1);
        onStepMediaFinished();
      };
      el.onerror = () => {
        if (audioEl !== el) return;
        audioEl = null;
        silentDuration = Number(clip.duration) || 5.5;
        silentTimerStart = performance.now();
      };
      const p = el.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          if (audioEl !== el) return;
          audioEl = null;
          silentDuration = Number(clip.duration) || 5.5;
          silentTimerStart = performance.now();
        });
      }
      return;
    }

    silentDuration = Number(clip?.duration) || 5.5;
    silentTimerStart = performance.now();
  }

  function startPlayback() {
    if (!STEPS.length) return;
    if (state.step >= STEPS.length - 1 && !STEPS[state.step]?.tryOut) {
      seekStep(0, { keepPlaying: true });
      return;
    }
    state.playing = true;
    updatePlayUI();
    startCurrentStepMedia();
  }

  function pausePlayback() {
    state.playing = false;
    stopAudio();
    updatePlayUI();
  }

  // ---- Director State Mutations ----
  function seekStep(k, opts = {}) {
    if (!STEPS.length) return;
    const clamped = Math.max(0, Math.min(STEPS.length - 1, Number(k) || 0));
    // <dual-session>
    window.__studio?.speech?.stop();
    sessionScene = null;
    answering = false;
    canvas?.__studioStage?.setFinish?.(null);
    // A preset that answers a question is over once the reader moves on, so each step shows what its words say.
    if (clamped !== state.step && (CONFIG.spec?.whatIfs || CONFIG.spec?.comparisons) && state.variant !== VARIANTS[0].name) {
      state.variant = VARIANTS[0].name;
      syncVariantButtons();
    }
    // </dual-session>
    state.step = clamped;
    stepStartTime = performance.now();
    loggedStepErrors.clear();
    state.userTouched.clear();

    const step = STEPS[clamped];
    const evidenceButton = $("sd-evidence-btn");
    if (evidenceButton) {
      const today = new Date().toISOString().slice(0, 10);
      const uncertain = CONFIG.evidence.claims.some(c => c.steps.includes(clamped) &&
        (["unknown", "disputed"].includes(c.kind) || CONFIG.evidence.sources.some(s =>
          c.sources?.includes(s.id) && s.recheckBy && today >= s.recheckBy)));
      evidenceButton.toggleAttribute("data-caution", uncertain);
      evidenceButton.textContent = uncertain ? "Evidence · uncertainty" : "Evidence";
    }
    if (step.variant) {
      state.variant = step.variant;
      syncVariantButtons();
    }
    const vObj = getVariantObj(state.variant);
    const nextParams = { ...(vObj.defaults || {}), ...(step.sim || {}) };
    // Preserve active non-default variant's distinguishing parameters across steps
    if (VARIANTS.length > 1 && state.variant !== VARIANTS[0].name) {
      for (const vk of variantKeys) {
        if (vObj.defaults && vk in vObj.defaults) nextParams[vk] = vObj.defaults[vk];
      }
    }
    state.params = nextParams;

    if (!opts.keepPlaying) {
      pausePlayback();
      setProgress(0);
    }

    syncStepPills();
    syncSlidersFromParams();
    updateSubtitle();

    if (controller) {
      try {
        controller.setFocus?.(step.focus, step.accents || null);
      } catch (err) {
        console.error("[studio] setFocus threw:", err);
        recordIssue("runtime", "setFocus", err);
      }
      try {
        controller.setReveal?.(step.reveal);
      } catch (err) {
        console.error("[studio] setReveal threw:", err);
        recordIssue("runtime", "setReveal", err);
      }
      try {
        controller.setCamera?.(step.camera?.preset ?? "hero", step.camera?.zoom ?? 1);
      } catch (err) {
        console.error("[studio] setCamera threw:", err);
        recordIssue("runtime", "setCamera", err);
      }
    }

    recomputeSim(true);
    rebuildCalloutDom();
    layoutCallouts();

    if (opts.keepPlaying) startCurrentStepMedia();
  }

  function setVariant(name) {
    const vObj = VARIANTS.find((v) => v.name === name);
    if (!vObj) return;
    // <dual-session>
    window.__studio?.speech?.stop();
    // </dual-session>
    state.variant = vObj.name;
    const next = { ...state.params };
    // <dual-session>
    // What a spec lesson says about a preset holds for the preset itself, so it opens as written:
    // no slider left over from before, and no picture that only the step on screen uses.
    const exact = Boolean(CONFIG.spec), was = answering;
    answering = exact && vObj !== VARIANTS[0];
    if (exact) state.userTouched.clear();
    // </dual-session>
    for (const [k, val] of Object.entries(vObj.defaults || {})) {
      if (variantKeys.has(k) || (!state.userTouched.has(k) && !Object.hasOwn(STEPS[state.step]?.sim ?? {}, k))) next[k] = val;
    }
    // <dual-session>
    if (exact) for (const [k, val] of Object.entries(vObj.defaults || {})) {
      const own = STEPS[state.step]?.sim ?? {};
      const ofStep = Object.hasOwn(own, k) && !variantKeys.has(k) && !(answering && CONTROLS.find((c) => c.id === k)?.hidden);
      next[k] = ofStep ? own[k] : val;
    }
    // </dual-session>
    state.params = next;
    syncVariantButtons();
    syncSlidersFromParams();
    updateSubtitle();
    recomputeSim(true);
    // <dual-session>
    const [here, first] = [STEPS[state.step], STEPS[0]].map((s) => JSON.stringify([s?.camera ?? null, s?.reveal ?? null, s?.focus ?? null]));
    if ((answering || was) && here !== first) window.__studio?.refreshView?.();
    else if (answering || was) rebuildCalloutDom();
    // </dual-session>
    layoutCallouts();
    if (state.playing) startCurrentStepMedia();
  }

  function setSim(patch) {
    if (!patch || typeof patch !== "object") return;
    for (const [k, v] of Object.entries(patch)) {
      state.params[k] = v;
      state.userTouched.add(k);
    }
    syncSlidersFromParams();
    recomputeSim(true);
    // <dual-session>
    // A hidden setting picks the step's own picture. Once it is back, so are its view and its labels.
    const own = STEPS[state.step]?.sim ?? {}, pickers = CONTROLS.filter((c) => c.hidden && Object.hasOwn(own, c.id) && own[c.id] !== VARIANTS[0]?.defaults?.[c.id]);
    if (answering && pickers.length && pickers.every((c) => state.params[c.id] === own[c.id])) {
      answering = false;
      window.__studio?.refreshView?.();
    }
    // </dual-session>
    layoutCallouts();
  }

  function setTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    updateThemeUI();
    try {
      controller?.setTheme?.(state.theme);
    } catch (err) {
      console.error("[studio] setTheme threw:", err);
      recordIssue("runtime", "setTheme", err);
    }
  }

  function toggleControls(open) {
    state.controlsOpen = typeof open === "boolean" ? open : !state.controlsOpen;
    if (tunePanel) tunePanel.hidden = !state.controlsOpen;
    if (tuneBtn) tuneBtn.setAttribute("aria-pressed", String(state.controlsOpen));
    document.body.dataset.controlsOpen = String(state.controlsOpen);
    layoutCallouts();
  }

  function parseHash() {
    const raw = (window.location.hash || "").replace(/^#/, "");
    if (!raw) return {};
    const params = new URLSearchParams(raw);
    const out = {};
    if (params.has("theme")) out.theme = params.get("theme");
    if (params.has("variant")) out.variant = params.get("variant");
    if (params.has("step")) {
      const n = Number(params.get("step"));
      if (Number.isFinite(n)) out.step = n;
    }
    return out;
  }

  function applyHash() {
    const h = parseHash();
    if (h.theme === "dark" || h.theme === "light") setTheme(h.theme);
    if (h.variant && VARIANTS.some((v) => v.name === h.variant)) {
      state.variant = h.variant;
      syncVariantButtons();
    }
    if (typeof h.step === "number") {
      seekStep(h.step);
      // <dual-session>
      if (h.variant && state.variant !== h.variant) setVariant(h.variant);
      // </dual-session>
    } else if (h.variant) {
      setVariant(h.variant);
    }
  }

  // ---- Wire DOM Events ----
  if (stepsNav) {
    stepsNav.addEventListener("click", (e) => {
      const btn = e.target.closest(".sd-step");
      if (!btn) return;
      seekStep(Number(btn.dataset.step));
    });
  }

  if (themeBtn) {
    themeBtn.addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));
  }

  if (soundBtn) {
    soundBtn.addEventListener("click", () => {
      state.soundOn = !state.soundOn;
      updateSoundUI();
      // <dual-narration>
      if (CONFIG.mode && state.playing) {
        // Keep the same media clock while muting a running clip. A link
        // opened in silence has no clip until the reader enables audio.
        if (audioEl) {
          audioEl.muted = !state.soundOn;
        } else if (state.soundOn && getVoiceClip(state.step, state.variant)?.audio) {
          const elapsed = Math.max(0, (performance.now() - silentTimerStart) / 1000);
          startCurrentStepMedia();
          if (audioEl) audioEl.currentTime = Math.min(elapsed, silentDuration);
        }
        return;
      }
      // Turning the sound on says the step on screen, or goes on with what is being said.
      if (CONFIG.mode && window.__studio.speech) {
        // Only a voice moves a paused page, so silence stops it.
        if (!state.soundOn) window.__studio.speech.stop();
        else if (!window.__studio.speech.active) window.__studio.speech.step(state.step);
        return;
      }
      // </dual-narration>
      if (!state.soundOn) stopAudio();
      else if (state.playing) startCurrentStepMedia();
    });
  }

  if (subtitleBtn) {
    subtitleBtn.addEventListener("click", () => {
      state.captionsCollapsed = !state.captionsCollapsed;
      updateSubtitle();
    });
  }

  if (prevBtn) prevBtn.addEventListener("click", () => seekStep(state.step - 1));
  if (nextBtn) nextBtn.addEventListener("click", () => seekStep(state.step + 1));
  if (playBtn) {
    playBtn.addEventListener("click", () => {
      // <dual-session>
      if (reading && !state.playing) return pausePlayback();
      // </dual-session>
      if (state.playing) pausePlayback();
      else startPlayback();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      try {
        controller?.resetCamera?.();
      } catch (err) {
        console.error("[studio] resetCamera threw:", err);
        recordIssue("runtime", "resetCamera", err);
      }
      const cam = STEPS[state.step]?.camera;
      if (cam) {
        try {
          controller?.setCamera?.(cam.preset, cam.zoom);
        } catch (err) {
          console.error("[studio] setCamera threw:", err);
          recordIssue("runtime", "setCamera", err);
        }
      }
    });
  }

  if (tuneBtn) tuneBtn.addEventListener("click", () => toggleControls());

  if (tunePanel) {
    tunePanel.addEventListener("input", (e) => {
      const input = e.target.closest("input[data-control]");
      if (!input) return;
      const id = input.dataset.control;
      const val = CONTROLS.find(c => c.id === id)?.values?.[Number(input.value)] ?? Number(input.value);
      if (Number.isFinite(val)) setSim({ [id]: val });
    });
  }

  for (const btn of document.querySelectorAll(".sd-variant-btn")) {
    btn.addEventListener("click", () => setVariant(btn.dataset.variant));
  }

  if (challengeBtn) {
    challengeBtn.addEventListener("click", () => {
      const currHas = Boolean(STEPS[state.step]?.tryOut);
      if (currHas && challengeEl) {
        challengeEl.hidden = !challengeEl.hidden;
        challengeBtn.setAttribute("aria-pressed", String(!challengeEl.hidden));
        return;
      }
      const nextIdx = STEPS.findIndex((s, i) => i >= state.step && s.tryOut);
      const anyIdx = nextIdx >= 0 ? nextIdx : STEPS.findIndex((s) => s.tryOut);
      if (anyIdx >= 0) seekStep(anyIdx);
    });
  }

  if (continueBtn) {
    continueBtn.addEventListener("click", () => {
      if (state.step < STEPS.length - 1) seekStep(state.step + 1);
      else if (challengeEl) challengeEl.hidden = true;
    });
  }

  window.addEventListener("keydown", (e) => {
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      seekStep(state.step + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekStep(state.step - 1);
    } else if (e.key === " " && tag !== "BUTTON") {
      e.preventDefault();
      // <dual-session>
      if (reading && !state.playing) return pausePlayback();
      // </dual-session>
      if (state.playing) pausePlayback();
      else startPlayback();
    } else if (e.key === "r" || e.key === "R") {
      resetBtn?.click();
    } else if (e.key === "t" || e.key === "T") {
      if (CONTROLS.length) toggleControls();
    } else if (e.key === "d" || e.key === "D") {
      setTheme(state.theme === "dark" ? "light" : "dark");
    } else if (e.key === "m" || e.key === "M") {
      soundBtn?.click();
    } else if (e.key === "c" || e.key === "C") {
      subtitleBtn?.click();
    }
  });

  window.addEventListener("resize", () => {
    try {
      controller?.resize?.();
    } catch (err) {
      console.error("[studio] resize threw:", err);
      recordIssue("runtime", "resize", err);
    }
    layoutCallouts();
  });

  window.addEventListener("hashchange", applyHash);

  // ---- Mount Scene Engine ----
  const initialHash = parseHash();
  if (initialHash.theme === "dark" || initialHash.theme === "light") {
    state.theme = initialHash.theme;
  }
  if (initialHash.variant && VARIANTS.some((v) => v.name === initialHash.variant)) {
    state.variant = initialHash.variant;
  }
  if (typeof initialHash.step === "number") {
    state.step = Math.max(0, Math.min(Math.max(0, STEPS.length - 1), initialHash.step));
  }

  updateThemeUI();
  updateSoundUI();
  updatePlayUI();
  syncVariantButtons();

  if (globalThis.STUDIO_SCENE && typeof globalThis.STUDIO_SCENE.mount === "function" && canvas) {
    try {
      controller = globalThis.STUDIO_SCENE.mount(canvas, {
        sceneId: CONFIG.sceneId,
        theme: state.theme,
        variant: state.variant,
        params: { ...state.params },
        step: STEPS[state.step] || null,
        steps: STEPS,
        simModel: runSim,
        getSize: () => ({
          width: canvas.clientWidth || window.innerWidth,
          height: canvas.clientHeight || window.innerHeight,
          dpr: Math.min(window.devicePixelRatio || 1, 2),
        }),
      });
    } catch (err) {
      console.error("[studio] scene mount failed:", err);
    }
  }

  // Apply initial step & theme to mounted scene
  if (controller?.setTheme) {
    try {
      controller.setTheme(state.theme);
    } catch (err) {
      console.error("[studio] setTheme threw:", err);
      recordIssue("runtime", "setTheme", err);
    }
  }
  seekStep(state.step);

  // Sync visual-honesty inferred-parts legend pill (hidden unless parts are marked inferred: true or inferredNote is set)
  const getStageRef = () => canvas?.__studioStage ?? null;
  const getInferredIds = () => {
    if (typeof controller?.getInferredIds === "function") return controller.getInferredIds() || [];
    const st = getStageRef();
    return typeof st?.getInferredIds === "function" ? st.getInferredIds() || [] : [];
  };
  const getSubjectBounds = () => {
    if (typeof controller?.getSubjectBounds === "function") return controller.getSubjectBounds();
    const st = getStageRef();
    return typeof st?.getSubjectBounds === "function" ? st.getSubjectBounds() : null;
  };
  const inferredPillEl = $("sd-inferred-pill");
  const inferredIdsInit = getInferredIds();
  if (inferredPillEl && (inferredIdsInit.length > 0 || CONFIG.inferredNote)) {
    const labelEl = inferredPillEl.querySelector(".sd-inferred-text");
    if (labelEl) {
      labelEl.textContent = CONFIG.inferredNote || "Translucent parts inferred";
    }
    inferredPillEl.hidden = false;
    inferredPillEl.addEventListener("click", () => {
      const evBtn = $("sd-evidence-btn");
      if (evBtn) evBtn.click();
    });
  }

  // ---- Main Render & Media Sync Loop ----
  function tick(now) {
    const dt = Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    const simFn = getSimFn();
    if (simFn && simFn.length >= 3) {
      const elapsedSec = Math.max(0, (now - stepStartTime) / 1000);
      state.simOut = runSim(state.params, state.variant, elapsedSec, true);
      updateTelemetry(true);
      evaluateChallenge(true);
    }

    if (controller?.update) {
      try {
        controller.update(dt, state.simOut, { ...state.params }, STEPS[state.step]);
      } catch (err) {
        logStepError("controller.update", "[studio] controller.update threw:", err);
      }
    }

    if (state.playing) {
      if (audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        setProgress(audioEl.currentTime / audioEl.duration);
      } else if (!audioEl) {
        const elapsed = (now - silentTimerStart) / 1000;
        setProgress(elapsed / Math.max(0.5, silentDuration));
        if (elapsed >= silentDuration) onStepMediaFinished();
      }
    }

    layoutCallouts();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // ---- Deterministic Headless QA API ----
  window.__studio = {
    get steps() {
      return STEPS;
    },
    get currentStep() {
      return state.step;
    },
    get variant() {
      return state.variant;
    },
    pause: pausePlayback,
    seekStep: (k) => seekStep(k),
    setVariant: (name) => setVariant(name),
    setSim: (patch) => setSim(patch),
    setTheme: (t) => setTheme(t),
    toggleControls: (open) => toggleControls(open),
    settle: (frames = 18, dtSec = 0.08) => {
      const n = Math.max(1, Math.min(60, Math.round(Number(frames) || 18)));
      const stepDt = Math.max(0.01, Math.min(0.1, Number(dtSec) || 0.08));
      try {
        for (let i = 0; i < n; i++) {
          if (canvas) canvas.__studioSkipDraw = i < n - 1;
          if (controller?.update) {
            try {
              controller.update(stepDt, state.simOut, { ...state.params }, STEPS[state.step]);
            } catch (err) {
              logStepError("controller.update", "[studio] controller.update threw:", err);
              break;
            }
          }
        }
      } finally {
        if (canvas) canvas.__studioSkipDraw = false;
      }
      layoutCallouts();
      return { frames: n, virtualMs: Math.round(n * stepDt * 1000) };
    },
    diagnostics: () => ({
      engineKind: controller?.engineKind ?? (document.querySelector?.(".ec-svg") ? "C" : "A"),
      registeredIds: typeof controller?.getRegisteredIds === "function" ? controller.getRegisteredIds() : null,
      inferredIds: getInferredIds(),
      subjectBounds: getSubjectBounds(),
      cameraPresets: typeof controller?.getCameraPresets === "function" ? controller.getCameraPresets() : null,
      variantKeys: Array.from(variantKeys),
      controls: CONTROLS.slice(),
      stepsMeta: STEPS.map((s, idx) => ({
        step: idx,
        rawCalloutCount: s.rawCalloutCount ?? (s.callouts || []).length,
        callouts: (s.callouts || []).map((c) => c.target),
        focus: s.focus,
        reveal: s.reveal,
        cameraPreset: s.camera?.preset ?? null,
        simKeys: Object.keys(s.sim || {}),
        hasTryOut: Boolean(s.tryOut),
        tryOutCompiledOk: s.tryOut ? !tryOutCompileErrors.has(idx) : true,
      })),
      compileErrors: compileErrors.slice(),
      runtimeIssues: runtimeIssues.slice(),
    }),
    state: () => ({
      sceneId: CONFIG.sceneId,
      step: state.step,
      stepTitle: STEPS[state.step]?.title ?? "",
      variant: state.variant,
      theme: state.theme,
      playing: state.playing,
      soundOn: state.soundOn,
      controlsOpen: state.controlsOpen,
      captionsOpen: !state.captionsCollapsed,
      params: { ...state.params },
      sim: state.simOut,
      telemetry: state.telemetrySnapshot.slice(),
      callouts: state.calloutBoxes.slice(),
      challenge: {
        active: Boolean(STEPS[state.step]?.tryOut && challengeEl && !challengeEl.hidden),
        verified: state.challengeMet,
        prompt: STEPS[state.step]?.tryOut?.prompt ?? null,
      },
    }),
    // <dual-session>
    evalSim: (params, variant, t = 0) => {
      const sim = runSim({ ...params }, variant, t, true);
      const telemetry = TELEMETRY.map((item, i) => {
        let value = "";
        try {
          const res = telemetryFns[i](sim, params, variant);
          value = res == null ? "" : String(res);
        } catch {}
        return { id: item.id, label: item.label, value };
      });
      return { sim, telemetry };
    },
    setSessionOverlays: (overlays) => {
      sessionOverlays = overlays || null;
      updateSubtitle();
      rebuildCalloutDom();
      layoutCallouts();
    },
    setFocusEntity: (entityId) => {
      sessionFocusEntity = entityId || null;
      applySessionFocus();
    },
    setWording: (next) => {
      wording = next;
      syncSlidersFromParams();
      updateTelemetry();
      evaluateChallenge();
      // Keep the caption being read. It refreshes when the voice stops.
      if (!window.__studio.speech?.narrating) updateSubtitle();
      rebuildCalloutDom();
      layoutCallouts();
    },
    refreshCaption: () => updateSubtitle(),
    setReading: (on) => {
      reading = Boolean(on);
      updatePlayUI();
    },
    // Say the step again, in new words, if it is playing.
    restartStep: () => { if (state.playing) startCurrentStepMedia(); else stopAudio(); },
    // An open comparison shows its own view. Leaving it returns to the step.
    refreshView: () => {
      if (!sessionScene?.frame && !sessionScene?.camera) showAuthoredCamera();
      if (!sessionScene?.hidden) controller?.setReveal?.(authoredReveal());
      applySessionFocus();
      rebuildCalloutDom();
      canvas?.__studioStage?.reframe?.();
    },
    // Hidden parts and a framed view, or null for the authored step.
    setScene: (scene) => {
      const stage = canvas?.__studioStage;
      const parts = controller?.getRegisteredIds?.();
      if (!parts || !controller.setReveal) throw new Error("This view cannot hide or frame parts.");
      const unknown = [...(scene?.hidden ?? []), ...(scene?.frame ?? [])].find((id) => !parts.includes(id));
      if (unknown) throw new Error("This view has no part " + unknown + ".");
      if (scene?.frame && !stage?.frameParts) throw new Error("This view cannot frame parts.");
      if (scene?.finish && !stage?.setFinish) throw new Error("This view cannot change its finish.");
      const moved = sessionScene?.frame || sessionScene?.camera;
      sessionScene = scene || null;
      controller.setReveal(scene?.hidden ? parts.filter((id) => !scene.hidden.includes(id)) : authoredReveal());
      if (scene?.frame) stage.frameParts(scene.frame);
      else if (scene?.camera) controller.setCamera?.(scene.camera, 1);
      else if (moved) showAuthoredCamera();
      stage?.setFinish?.(scene?.finish ?? null);
      applySessionFocus();
      rebuildCalloutDom();
      stage?.reframe?.();
      layoutCallouts();
    },
    // </dual-session>
  };
}
