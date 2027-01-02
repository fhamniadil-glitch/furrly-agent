// Answers beside the model: a what-if as a chain of causes, two things side by
// side, or the step in simpler or deeper words. Every number comes from the lesson's own model. Bundled only when used.
import { collectExprIdentifiers, parseExpr } from "../spec/expr.mjs";
import { activeComparison, readComparison } from "../spec/comparison.mjs";
import { atDepth, fillWords } from "../spec/depth.mjs";
import { activeWhatIfs, formatReading, readChain } from "../spec/whatif.mjs";
import { formula, symbol } from "./formula.mjs";

const STEP_MS = 1100;

function installCauses(lesson, studio) {
  // The lesson as the chosen depth words it. The model never changes.
  let spec = lesson, depth = null, said = "", explained = null;
  const add = (parent, tag, cls, words) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (words) node.textContent = words;
    parent.append(node);
    return node;
  };
  const panel = document.createElement("aside");
  panel.className = "sd-causes";
  panel.id = "sd-causes";
  panel.hidden = true;
  panel.setAttribute("aria-label", "What happens and why");
  document.body.append(panel);
  const challenge = document.getElementById("sd-challenge");
  // Trying the challenge needs the lesson's own controls, so it closes a comparison.
  const leave = () => comparing && studio.setSim(Object.fromEntries(Object.keys(comparing.set).map(id => [id, spec.parameters.find(p => p.id === id).default])));
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const evaluate = values => studio.evalSim(values).sim;
  const conditional = (spec.parameters ?? []).filter(p => p.showWhen && p.slider !== false)
    .map(p => [p.showWhen, document.querySelector(`[data-control="${p.id}"]`)?.closest(".sd-control")]).filter(([, node]) => node);
  const dial = document.createElement("div");
  const units = {};
  let comparing = null, table = null, shownStep = null;
  let active = null, links = [], rows = [], timers = [], pinned = null, last = {};

  const settled = () => studio.session?.get().view.focusEntity ?? null;
  const show = part => studio.setFocusEntity(part ?? settled());
  function stop() {
    timers.forEach(clearTimeout);
    timers = [];
    if (!studio.speech?.active) answering = null;
    rows.forEach(row => row.item.setAttribute("data-on", ""));
  }
  function build(whatIf) {
    panel.replaceChildren();
    add(panel, "p", "sd-causes-question", whatIf.question);
    const list = add(panel, "ol", "sd-causes-list");
    rows = links.map((link, i) => {
      const item = add(list, "li", "sd-cause");
      item.dataset.moves = whatIf.chain[i].moves;
      const button = add(item, "button", "sd-cause-btn");
      button.type = "button";
      const head = add(button, "span", "sd-cause-head");
      add(head, "span", "sd-cause-label", link.label);
      const value = add(head, "span", "sd-cause-value");
      const why = add(button, "span", "sd-cause-why");
      button.addEventListener("click", () => {
        stop();
        pinned = pinned === i ? null : i;
        rows.forEach((row, k) => row.button.setAttribute("aria-pressed", String(k === pinned)));
        show(pinned === null ? null : link.part);
      });
      return { item, button, value, why };
    });
    if (whatIf.note) add(panel, "p", "sd-causes-note", whatIf.note);
  }
  function buildComparison(c) {
    panel.replaceChildren();
    add(panel, "p", "sd-causes-question", c.question);
    const grid = add(panel, "table", "sd-versus"), head = add(add(grid, "thead", ""), "tr", "");
    for (const name of ["", c.a, c.b]) add(head, name ? "th" : "td", "", name);
    const body = add(grid, "tbody", "");
    table = {
      cells: c.rows.map(row => {
        const line = add(body, "tr", "sd-versus-row");
        add(line, "th", "", row.label).scope = "row";
        const cells = ["a", "b"].map(side => add(line, "td", ""));
        const why = add(add(body, "tr", "sd-versus-why"), "td", "", row.text);
        why.colSpan = 3;
        return cells;
      }),
      verdict: add(panel, "p", "sd-versus-verdict"),
    };
    if (c.note) add(panel, "p", "sd-causes-note", c.note);
  }
  function fillComparison(params) {
    const { rows: read, verdict } = readComparison(spec, comparing, params, evaluate);
    read.forEach((row, i) => { ["a", "b"].forEach((side, k) => { table.cells[i][k].textContent = row[side]; table.cells[i][k].className = row.wins === side ? "sd-versus-wins" : ""; }); });
    table.verdict.textContent = verdict;
  }
  // The step in this depth's words, with its equations typeset when it has them.
  function explain(step, params, sim) {
    const { title, narration, show = [] } = spec.steps[step];
    const words = [title, narration].map(w => fillWords(spec, w, sim));
    const key = JSON.stringify([depth.id, step, words, show.map(id => sim[id]), params]);
    if (key === explained) return;
    explained = key;
    panel.replaceChildren();
    add(panel, "p", "sd-causes-question", words[0]);
    add(panel, "p", "sd-depth-words", words[1]);
    const named = new Map();
    for (const id of show) {
      const equation = spec.model.equations.find(e => e.id === id);
      const line = add(panel, "div", "sd-formula", ""), math = formula(equation, depth.symbols, spec.model.constants ?? []);
      line.append(math);
      const fits = line.clientWidth / math.getBoundingClientRect().width;
      if (fits < 1) line.style.fontSize = Math.floor(17 * fits * 10) / 10 + "px";
      const uses = [...collectExprIdentifiers(parseExpr(equation.expr)), id];
      for (const used of uses) if (depth.symbols[used]) named.set(used, true);
    }
    if (!named.size) return;
    const legend = add(panel, "dl", "sd-legend", "");
    for (const id of named.keys()) {
      const item = spec.model.equations.find(e => e.id === id) ?? spec.parameters.find(p => p.id === id) ?? spec.model.constants.find(c => c.id === id);
      const math = document.createElementNS("http://www.w3.org/1998/Math/MathML", "math");
      math.append(symbol(depth.symbols[id]));
      add(legend, "dt", "").append(math);
      add(legend, "dd", "", item.label);
      add(legend, "dd", "sd-legend-value", formatReading(id in sim ? Number(sim[id]?.toPrecision(Math.abs(sim[id]) < 1000 ? 3 : 4)) : item.value, item.unit));
    }
  }
  // Every other visible word: captions, callouts, readouts, controls and presets.
  function reword(sim) {
    const steps = depth ? spec.steps.map(s => ({ ...s, title: fillWords(spec, s.title, sim), narration: fillWords(spec, s.narration, sim) })) : null;
    const key = JSON.stringify(steps);
    if (key === said) return;
    said = key;
    studio.setWording(steps && {
      steps, labels: Object.fromEntries(spec.model.equations.map(e => [e.id, e.label])), parts: Object.fromEntries(spec.entities.map(e => [e.id, e.label])),
    });
  }
  function setDepth(id) {
    const next = lesson.depths?.find(d => d.id === id && d.steps) ?? null;
    if (next === depth) return;
    const telling = answering;
    depth = next;
    showDial();
    spec = atDepth(lesson, depth?.id);
    studio.causes.depth = depth?.id ?? null;
    for (const b of dial.children) b.setAttribute("aria-pressed", String(b.dataset.depth === (depth?.id ?? lesson.depths.find(d => !d.steps).id)));
    for (const p of spec.parameters) {
      const text = document.querySelector(`[data-control="${p.id}"]`)?.closest(".sd-control")?.querySelector(".sd-control-label");
      if (text) text.textContent = p.label;
      // A depth that leaves a unit out leaves it off the slider too.
      const control = STUDIO_CONFIG.controls.find(c => c.id === p.id);
      if (control) { units[p.id] ??= control.unit; control.unit = p.plain ? "" : units[p.id]; }
    }
    for (const v of spec.variants ?? []) {
      const button = document.querySelector(`.sd-variant-btn[data-variant="${v.name}"]`);
      if (button) button.textContent = v.label;
    }
    spec.steps.forEach((s, i) => {
      const pill = document.querySelector(`.sd-step[data-step="${i}"]`);
      if (!pill) return;
      pill.querySelector(".sd-step-name").textContent = s.tab;
      pill.title = depth ? s.title.replace(/\{.*?\}/g, "") : s.title;
    });
    if (spec.learningLoop) studio.learning?.setWords(spec.learningLoop);
    explained = null;
    if (comparing) { comparing = spec.comparisons.find(c => c.id === comparing.id); buildComparison(comparing); studio.refreshView(); }
    else if (active) {
      active = spec.whatIfs.find(w => w.id === active.id);
      links = readChain(spec, active, studio.state().params, evaluate);
      build(active);
      stop();
    }
    update();
    // Only now is the new wording on screen. An answer being read out starts again in it.
    if (telling) studio.speech.stop();
    if (telling && (comparing || active)) return comparing ? tellComparison(studio.state().params) : play();
    studio.restartStep();
  }
  function fill() {
    links.forEach((link, i) => {
      const { item, value, why } = rows[i];
      item.toggleAttribute("data-same", !link.changed);
      value.replaceChildren();
      if (link.changed && link.before) add(value, "span", "sd-cause-was", link.before + " → ");
      value.append(link.after);
      why.textContent = link.text;
    });
  }
  // Say the answer aloud. The guide speaks for itself, so leave it the floor.
  let answering = null;
  function tell(texts, each, done) {
    const mine = answering = {};
    timers.push(setTimeout(() => {
      let last = -1;
      studio.pause();
      answering = mine;
      studio.speech.say(texts(), { at: part => { if (part !== last) each(last = part); }, ended: () => { if (answering === mine) answering = null; stop(); done?.(); } });
    }, 450));
  }
  const comparisonWords = params => [comparing.question, ...comparing.rows.map(r => r.text), readComparison(spec, comparing, params, evaluate).verdict];
  const chainWords = () => [active.question, ...links.map(l => l.text)];
  // The words follow the model, so a slider moved during an answer changes what is still to be said.
  const keepTrue = params => { if (answering && studio.speech?.active && (comparing || active)) studio.speech.revise(comparing ? comparisonWords(params) : chainWords()); };
  function tellComparison(params) {
    if (studio.learning?.speaking || !studio.speech?.audible) return stop();
    const lines = () => table?.cells.map(cells => cells[0].parentNode) ?? [];
    tell(() => comparisonWords(studio.state().params), i => lines().forEach((line, k) => line.toggleAttribute("data-said", k === i - 1)), () => lines().forEach(line => line.removeAttribute("data-said")));
  }
  // Light the links in order, and show the part each one happens in.
  function play() {
    // The guide asks and answers beside this. Show the whole chain at once.
    if (studio.learning?.speaking) return stop();
    rows.forEach(row => row.item.removeAttribute("data-on"));
    if (studio.speech?.audible) return tell(chainWords, i => { if (i) { rows[i - 1].item.setAttribute("data-on", ""); show(links[i - 1].part); } }, () => show(null));
    links.forEach((link, i) => timers.push(setTimeout(() => {
      rows[i].item.setAttribute("data-on", "");
      show(link.part);
    }, 350 + i * STEP_MS)));
    timers.push(setTimeout(() => { timers = []; show(null); }, 350 + links.length * STEP_MS + 500));
  }
  function place() {
    const below = challenge && !challenge.hidden && challenge.offsetHeight && !challenge.closest("dialog");
    panel.style.top = below ? challenge.getBoundingClientRect().bottom + 14 + "px" : "";
    // Give up the note first, then the explanations, only when there is no room.
    panel.removeAttribute("data-tight");
    panel.toggleAttribute("data-short", Boolean(below));
    const floor = Math.min(...["sd-tune", "sd-subtitle"].map(id => document.getElementById(id)).concat(document.querySelector(".sd-dock"))
      .filter(n => n?.offsetWidth && n.getBoundingClientRect().left < panel.getBoundingClientRect().right).map(n => n.getBoundingClientRect().top)) - 10;
    for (const less of ["data-tight", "data-short"]) if (panel.offsetWidth && panel.getBoundingClientRect().bottom > floor) panel.setAttribute(less, "");
  }
  function update() {
    const { params, step, sim } = studio.state();
    for (const [when, node] of conditional) node.hidden = !globalThis.__specEvalExpr(when, sim);
    reword(sim);
    const pair = activeComparison(spec, params);
    if (pair?.id !== comparing?.id) {
      comparing = pair;
      stop();
      show(pinned = null);
      active = null;
      last = params;
      panel.hidden = !pair;
      document.documentElement.toggleAttribute("data-comparing", Boolean(pair));
      document.body.toggleAttribute("data-answering", Boolean(pair));
      if (pair) buildComparison(pair);
      studio.refreshView();
      if (pair) tellComparison(params);
      shownStep = step;
    } else if (pair && shownStep !== step) {
      shownStep = step;
      studio.refreshView();
    }
    if (pair) { explained = null; fillComparison(params); keepTrue(params); place(); return; }
    // With two at once, follow the one the reader just changed.
    const open = activeWhatIfs(spec, params), was = active;
    const next = open.find(w => Object.keys(w.set).some(id => params[id] !== last[id])) ?? (open.find(w => w.id === was?.id) ?? open[0] ?? null);
    last = params;
    active = next;
    links = next ? readChain(spec, next, params, evaluate) : [];
    if (next?.id !== was?.id) {
      timers.forEach(clearTimeout);
      timers = [];
      if (pinned !== null || was) show(null);
      pinned = null;
      panel.hidden = !next;
      if (next) build(next);
      if (next?.callouts || was?.callouts) studio.refreshView();
      document.getElementById("studio-canvas").__studioStage?.reframe?.();
    }
    document.body.toggleAttribute("data-answering", Boolean(next));
    const opening = panel.hidden === Boolean(next || depth);
    panel.hidden = !next && !depth;
    if (next) { explained = null; fill(); }
    else if (depth) explain(step, params, sim);
    if (opening) document.getElementById("studio-canvas").__studioStage?.reframe?.();
    if (next && next.id !== was?.id) calm.matches ? stop() : play();
    else if (next) keepTrue(params);
    place();
  }
  if (challenge) new MutationObserver(() => { if (!challenge.hidden) leave(); place(); }).observe(challenge, { attributes: true, attributeFilter: ["hidden"] });
  new MutationObserver(() => requestAnimationFrame(place)).observe(document.body, { attributes: true, attributeFilter: ["data-controls-open", "data-mode"] });
  addEventListener("resize", place);
  function showDial() {
    if (!dial.isConnected) document.querySelector(".sd-brand").append(dial);
  }
  if (lesson.depths) {
    dial.className = "sd-depth";
    dial.setAttribute("role", "group");
    dial.setAttribute("aria-label", "How deep to explain it");
    for (const d of lesson.depths) {
      const button = add(dial, "button", "", d.label);
      button.type = "button";
      button.dataset.depth = d.id;
      button.setAttribute("aria-pressed", String(!d.steps));
      button.addEventListener("click", () => studio.session ? studio.session.edit({ op: "set_view", depth: d.id }) : setDepth(d.id));
    }
    // On a live page the reader asks for a level in words, so the buttons wait until
    // someone does. A lesson opened as a file has nowhere to ask, so it shows them.
    if (window.parent === window || location.hash !== "#live") showDial();
  }
  studio.causes = {
    depth: null, setDepth, words: () => spec,
    get view() { return comparing && { camera: comparing.camera }; },
    get labels() { return (comparing ?? active)?.callouts; },
    get right() { return panel.offsetWidth ? panel.getBoundingClientRect().right : 0; },
    rect: () => panel.offsetWidth ? panel.getBoundingClientRect() : null,
    current: () => comparing ? { id: comparing.id, question: comparing.question, a: comparing.a, b: comparing.b, ...readComparison(spec, comparing, studio.state().params, evaluate) } : active && { id: active.id, question: active.question, links: links.map(({ id, label, before, after, text }) => ({ id, label, before, after, why: text })) },
  };
  studio.onSim = update;
  update();
}

if (globalThis.STUDIO_SPEC && globalThis.__studio) installCauses(globalThis.STUDIO_SPEC, globalThis.__studio);
