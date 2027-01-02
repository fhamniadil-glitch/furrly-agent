// Active Brilliant-style Guided Learning Loop runtime for Studio mode.
// Interactive mode remains 100% freely explorable; this overlay activates ONLY
// in Studio mode (body[data-mode="studio"]) when a spec defines learningLoop.
// Uses document.createElement + textContent exclusively (zero innerHTML).

import { answerWords } from "../contracts/speech.mjs";

function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function installLearningView(config, studio) {
  const spec = typeof globalThis.STUDIO_SPEC === "object" ? globalThis.STUDIO_SPEC : null;
  const moves = spec?.guidedMoves ?? {};
  let loop = studio?.causes?.words?.().learningLoop ?? spec?.learningLoop;
  if (!loop || !studio || typeof document === "undefined") return;

  const wordStages = () => [
    { id: "observe", label: "Observe", title: "1. Observe the current state", text: loop.observe },
    { id: "predict", label: "Predict", title: "2. Predict what happens next", text: loop.predict, choice: loop.predictChoice ?? null },
    { id: "manipulate", label: "Try", title: "3. Test it with the controls", text: loop.manipulate },
    { id: "discover", label: "Discover", title: "4. Notice the pattern", text: loop.discover },
    { id: "explain", label: "Explain", title: "5. Why it happens", text: loop.explain, extra: loop.test },
    { id: "transfer", label: "Transfer", title: "6. Apply to a new case", text: loop.transfer, choice: loop.transferChoice ?? null },
  ].filter(s => Boolean(s.text || s.choice));
  let stages = wordStages();

  if (!stages.length) return;

  // Point at the control the Try scenario changes, or else the main experiment.
  const checks = spec.learningChecks;
  const tried = checks?.version === 1 ? checks.scenarios.find(s => s.id === checks.stages.manipulate) : null;
  const expControlId = Object.keys(tried?.params ?? {})[0] ?? spec.visual?.experiment?.control ?? null;
  const expControlLabel = spec.parameters?.find(p => p.id === expControlId)?.label ?? expControlId;
  const wrap = el("aside", "sd-learn-wrap");
  wrap.id = "sd-learn";
  wrap.setAttribute("aria-label", "Guided learning loop");
  document.body.append(wrap);

  const state = {
    stageIndex: 0,
    collapsed: window.innerWidth < 1100 || window.innerHeight < 700,
    predictIndex: null,
    transferIndex: null,
    manipulated: false,
    baselineParams: null,
    shown: {},
    lastParamsKey: "",
  };

  function paramsKey() {
    const p = studio.state?.()?.params ?? {};
    return JSON.stringify(p);
  }

  function clearControlHighlight() {
    for (const node of document.querySelectorAll(".sd-control-guided")) {
      node.classList.remove("sd-control-guided");
    }
  }

  function applyControlHighlight(active) {
    clearControlHighlight();
    if (!active || !expControlId) return;
    const input = document.querySelector(`.sd-tune input[data-control="${CSS.escape(expControlId)}"]`);
    const label = input?.closest(".sd-control");
    if (label) label.classList.add("sd-control-guided");
  }

  // Put the model where a question starts, or run its answer. It is an ordinary
  // edit, so Undo works. Playback and recorded speech stop first.
  function run(view) {
    studio.pause?.();
    if (studio.session) studio.session.edit({ op: "set_view", step: view.step, variant: view.variant, params: view.params });
    else { studio.seekStep(view.step); studio.setVariant(view.variant); studio.setSim(view.params); }
    return Object.fromEntries((studio.state().telemetry ?? []).map(t => [t.id, t]));
  }
  // A hidden control that no answer sets only chooses the picture, so the words hold whatever it is.
  const switches = new Set([...(spec.whatIfs ?? []), ...(spec.comparisons ?? [])].flatMap(w => Object.keys(w.set)));
  const visible = params => JSON.stringify(Object.entries(params ?? {}).filter(([id]) => switches.has(id) || !config.controls?.find(c => c.id === id)?.hidden).sort());
  const shows = view => !view || visible(studio.state().params) === visible({ ...studio.state().params, ...view.params });
  // Change the model first, then talk about it.
  let voice = 0;
  function speakAfter(change, words) {
    clearTimeout(voice);
    studio.learning && (studio.learning.speaking = true);
    try { change(); } finally { studio.learning && (studio.learning.speaking = false); }
    if (!studio.speech?.audible || document.body.dataset.mode !== "studio") return;
    studio.pause();
    voice = setTimeout(() => studio.speech.say([words]), 500);
  }
  function ask(kind) {
    if (!moves[kind] || state[kind + "Index"] !== null) return;
    state.shown[kind] = { before: run(moves[kind].before) };
  }
  function answer(kind, index) {
    const first = state[kind + "Index"] === null;
    state[kind + "Index"] = index;
    speakAfter(() => {
      if (!moves[kind] || !first) return;
      state.shown[kind] ??= { before: run(moves[kind].before) };
      state.shown[kind].after = run(moves[kind].after);
    }, answerWords(stages[state.stageIndex].choice, index));
    render();
    document.querySelector("#sd-learn-card .sd-learn-foot")?.scrollIntoView?.({ block: "nearest" });
  }
  // What the model just did, for the values this question is about.
  function change(kind) {
    const { before, after } = state.shown[kind] ?? {};
    if (!before || !after) return null;
    const rows = moves[kind].watch.filter(id => before[id] && after[id] && before[id].value !== after[id].value);
    if (!rows.length) return null;
    const label = id => studio.state().telemetry.find(t => t.id === id)?.label ?? after[id].label;
    return el("div", "sd-learn-change", ...rows.slice(0, 3).map(id => el("p", null,
      el("span", null, label(id)), el("span", null, before[id].value, " → ", el("strong", null, after[id].value)))));
  }

  function telemetryChips() {
    const snap = studio.state?.();
    const list = Array.isArray(snap?.telemetry) ? snap.telemetry.slice(0, 4) : [];
    if (!list.length) return null;
    const row = el("div", "sd-learn-metrics");
    for (const item of list) {
      row.append(el("span", "sd-learn-metric", `${item.label}: ${item.value}`));
    }
    return row;
  }

  function renderChoice(stage, kind) {
    const choice = stage.choice;
    const selected = kind === "predict" ? state.predictIndex : state.transferIndex;
    const box = el("div", "sd-learn-choice");
    box.toggleAttribute("data-answered", selected !== null);
    box.append(el("p", "sd-learn-prompt", choice.prompt));
    const opts = el("div", "sd-learn-opts");
    choice.options.forEach((optText, idx) => {
      const b = el("button", "sd-learn-opt");
      b.type = "button";
      b.dataset.option = String(idx);
      const letter = String.fromCharCode(65 + idx);
      b.append(el("span", "sd-learn-opt-key", letter), el("span", "sd-learn-opt-text", optText));
      if (selected !== null) {
        if (idx === choice.correctIndex) b.dataset.outcome = "correct";
        else if (idx === selected) b.dataset.outcome = "wrong";
        if (idx === selected) b.setAttribute("aria-pressed", "true");
      }
      b.addEventListener("click", () => {
        answer(kind, idx);
      });
      opts.append(b);
    });
    box.append(opts);

    if (selected !== null) {
      const right = selected === choice.correctIndex;
      const moved = change(kind);
      if (moved) box.append(moved);
      const reason = !right && choice.whyNot?.[selected];
      const fb = el(
        "div",
        "sd-learn-feedback",
        el("strong", null, right ? "Yes" : reason ? "Why not" : "Not quite. Here is why"),
        reason ? el("p", null, reason) : null,
        el("p", null, choice.explanation),
      );
      fb.dataset.outcome = right ? "correct" : "wrong";
      box.append(fb);
    }
    return box;
  }

  function goTo(index) {
    const next = Math.max(0, Math.min(stages.length - 1, index));
    state.stageIndex = next;
    const cur = stages[next];
    clearControlHighlight();
    speakAfter(() => {
      if (cur.choice) ask(cur.id);
      else if (!shows(moves[cur.id])) run(moves[cur.id]);
    }, cur.choice?.prompt ?? cur.text);
    if (cur.id === "manipulate") {
      state.baselineParams = paramsKey();
      if (typeof studio.toggleControls === "function") studio.toggleControls(true);
      applyControlHighlight(true);
    } else {
      applyControlHighlight(false);
    }
    render();
  }

  // Studio can open on an experiment of the reader's own. Keep it, and offer the state the words describe.
  let matched = true;
  function observed() {
    matched = shows(moves.observe);
    if (matched) return telemetryChips();
    const note = el("p", "sd-learn-extra", "The model is set differently right now. These words describe the guide’s own starting point.");
    const b = el("button", "sd-learn-nav sd-learn-show", "Show this on the model");
    b.type = "button";
    b.addEventListener("click", () => { run(moves.observe); render(); });
    return el("div", "sd-learn-start", note, b);
  }

  function render() {
    const isStudio = document.body.dataset.mode === "studio";
    // The caption belongs to the step as it opens. It must not answer the guide's question, or contradict what the guide has changed.
    document.body.toggleAttribute("data-guide-talks", isStudio && !state.collapsed && !["observe", "manipulate"].includes(stages[state.stageIndex].id));
    if (!isStudio) {
      clearControlHighlight();
      return;
    }
    wrap.textContent = "";
    wrap.dataset.collapsed = String(state.collapsed);
    const stage = stages[state.stageIndex];
    const progress = `${state.stageIndex + 1}/${stages.length}`;

    if (state.collapsed) {
      const pill = el("button", "sd-learn-pill", `Guided Loop · ${stage.label} (${progress})`);
      pill.type = "button";
      pill.id = "sd-learn-toggle";
      pill.setAttribute("aria-expanded", "false");
      pill.addEventListener("click", () => {
        state.collapsed = false;
        if (stage.id === "manipulate") applyControlHighlight(true);
        render();
      });
      wrap.append(pill);
      clearControlHighlight();
      return;
    }

    const card = el("div", "sd-learn-card");
    card.id = "sd-learn-card";
    card.dataset.stage = stage.id;

    // Header: kicker + stage dots + collapse
    const dots = el("div", "sd-learn-dots");
    stages.forEach((s, idx) => {
      const d = el("button", "sd-learn-dot");
      d.type = "button";
      d.title = s.label;
      d.setAttribute("aria-label", `Go to ${s.label}`);
      if (idx === state.stageIndex) d.setAttribute("aria-current", "step");
      else if (idx < state.stageIndex) d.dataset.done = "true";
      d.addEventListener("click", () => goTo(idx));
      dots.append(d);
    });
    const hideBtn = el("button", "sd-learn-hide", "Hide");
    hideBtn.type = "button";
    hideBtn.id = "sd-learn-toggle";
    hideBtn.setAttribute("aria-expanded", "true");
    hideBtn.addEventListener("click", () => {
      clearTimeout(voice);
      studio.speech?.stop();
      state.collapsed = true;
      render();
    });
    const head = el(
      "div",
      "sd-learn-head",
      el("span", "sd-learn-kicker", `Guided Loop · ${progress}`),
      dots,
      hideBtn,
    );
    card.append(head);

    card.append(el("h3", "sd-learn-title", stage.id === "observe" && !shows(moves.observe) ? "1. Where this guide starts" : stage.title));

    if (stage.id === "predict" && stage.choice) {
      card.append(renderChoice(stage, "predict"));
    } else if (stage.id === "transfer" && stage.choice) {
      card.append(renderChoice(stage, "transfer"));
    } else {
      card.append(el("p", "sd-learn-body", stage.text));
      if (stage.extra) card.append(el("p", "sd-learn-extra", `Challenge: ${stage.extra}`));
    }

    if (stage.id === "observe" || stage.id === "discover") {
      const chips = stage.id === "observe" ? observed() : telemetryChips();
      if (chips) card.append(chips);
    }

    if (stage.id === "manipulate") {
      const badge = el(
        "div",
        "sd-learn-status",
        state.manipulated
          ? "✓ Experiment observed — compare the live readouts below"
          : expControlId
            ? `Adjust "${expControlLabel}" (or any preset) in Tune below`
            : "Adjust a control in Tune below to test your prediction",
      );
      badge.dataset.done = String(state.manipulated);
      card.append(badge);
      const chips = telemetryChips();
      if (chips) card.append(chips);
    }

    // Footer navigation
    const prevBtn = el("button", "sd-learn-nav", "Back");
    prevBtn.type = "button";
    prevBtn.disabled = state.stageIndex === 0;
    prevBtn.addEventListener("click", () => goTo(state.stageIndex - 1));

    const isLast = state.stageIndex === stages.length - 1;
    const nextLabel = isLast
      ? "Restart"
      : `${stages[state.stageIndex + 1].label} →`;
    const nextBtn = el("button", "sd-learn-nav sd-learn-next", nextLabel);
    nextBtn.type = "button";
    nextBtn.addEventListener("click", () => {
      if (isLast) {
        state.predictIndex = null;
        state.transferIndex = null;
        state.manipulated = false;
        state.shown = {};
        goTo(0);
      } else {
        goTo(state.stageIndex + 1);
      }
    });
    const foot = el("div", "sd-learn-foot", prevBtn, nextBtn);
    card.append(foot);

    wrap.append(card);
  }

  function onStageInteraction() {
    const key = paramsKey();
    if (key === state.lastParamsKey) return;
    state.lastParamsKey = key;
    if (stages[state.stageIndex]?.id === "manipulate" && state.baselineParams !== null && key !== state.baselineParams) {
      state.manipulated = true;
    }
    if (!state.collapsed && document.body.dataset.mode === "studio") render();
  }

  document.getElementById("sd-tune")?.addEventListener("input", onStageInteraction);
  document.getElementById("sd-tune")?.addEventListener("change", onStageInteraction);
  document.querySelector(".sd-variants")?.addEventListener("click", () => queueMicrotask(onStageInteraction));

  // The director publishes changed readouts here for every model transition,
  // including history restores and step changes. Refresh only the chips so
  // navigation never counts as hands-on practice or steals keyboard focus.
  const telemetry = document.getElementById("sd-telemetry");
  if (telemetry) {
    new MutationObserver(() => {
      if (stages[state.stageIndex]?.id === "observe" && !state.collapsed && matched !== shows(moves.observe)) return render();
      const current = wrap.querySelector(".sd-learn-metrics");
      if (current) current.replaceWith(telemetryChips() ?? "");
    }).observe(telemetry, { childList: true });
  }

  const obs = new MutationObserver(() => {
    if (document.body.dataset.mode === "studio") render();
    else clearControlHighlight();
  });
  obs.observe(document.body, { attributes: true, attributeFilter: ["data-mode"] });

  state.lastParamsKey = paramsKey();
  render();

  // Refresh framing only when the guide starts or stops occupying a column.
  const plot = document.querySelector("[data-plot]");
  let column = null;
  function measureColumn() {
    column = null;
    if (state.collapsed || !wrap.offsetWidth || window.innerWidth < 960 || window.innerHeight < 700) return;
    const { left, top } = wrap.getBoundingClientRect();
    column = { left, top, plotTop: plot?.getBoundingClientRect().top ?? window.innerHeight };
  }
  window.addEventListener("resize", measureColumn);
  const observer = new ResizeObserver(() => {
    const previous = column;
    measureColumn();
    if (previous?.left !== column?.left || previous?.top !== column?.top) {
      window.dispatchEvent(new Event("resize"));
    }
  });
  observer.observe(wrap);
  measureColumn();

  studio.learning = {
    speaking: false,
    // The same guide in the words of the chosen depth.
    setWords: words => {
      loop = words;
      stages = wordStages();
      render();
    },
    layout: () => column,
    state: () => ({
      stageIndex: state.stageIndex,
      stageId: stages[state.stageIndex]?.id ?? null,
      stageCount: stages.length,
      collapsed: state.collapsed,
      predictIndex: state.predictIndex,
      transferIndex: state.transferIndex,
      manipulated: state.manipulated,
      visible: document.body.dataset.mode === "studio",
    }),
    goTo,
    toggle: (open) => {
      state.collapsed = open === undefined ? !state.collapsed : !open;
      render();
    },
    selectPredict: (idx) => {
      if (stages[state.stageIndex]?.id !== "predict") goTo(stages.findIndex(s => s.id === "predict"));
      answer("predict", idx);
    },
    selectTransfer: (idx) => {
      if (stages[state.stageIndex]?.id !== "transfer") goTo(stages.findIndex(s => s.id === "transfer"));
      answer("transfer", idx);
    },
  };
}

if (typeof STUDIO_CONFIG === "object" && globalThis.__studio) {
  installLearningView(STUDIO_CONFIG, globalThis.__studio);
}
