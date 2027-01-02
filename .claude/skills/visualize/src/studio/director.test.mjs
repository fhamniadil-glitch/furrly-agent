import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { studioPage, esc } from "./director.mjs";

const sampleSpec = () => ({
  title: "High-Bypass Turbofan",
  about: "Why the giant front fan moves most of the thrust.",
  sceneId: "turbofan",
  themeDefault: "light",
  variants: [
    { name: "airliner", label: "Airliner 8:1", defaults: { bypassRatio: 8, throttle: 0.85 } },
    { name: "fighter", label: "Fighter 1:1", defaults: { bypassRatio: 1, throttle: 0.85 } },
  ],
  controls: [
    { id: "throttle", label: "Throttle", min: 0.2, max: 1.0, step: 0.05, unit: "%" },
    { id: "bypassRatio", label: "Bypass ratio", min: 1, max: 12, step: 0.5, unit: ":1" },
  ],
  steps: [
    {
      step: 0,
      tab: "Overview",
      title: "Two air streams, one shaft",
      narration: "Most air bypasses the hot core entirely.",
      focus: null,
      accents: null,
      reveal: null,
      camera: { preset: "hero", zoom: 1.0 },
      sim: { throttle: 0.85, bypassRatio: 8 },
      callouts: [
        { target: "fan", label: "Giant front fan" },
        { target: "core", label: "Hot gas core" },
        { target: "nozzle", label: "Should be dropped by max-2 cap" },
        { target: "shroud", label: "Also dropped" },
      ],
      tryOut: null,
    },
    {
      step: 1,
      tab: "Challenge",
      title: "Push a fighter to full power",
      narration: "Switch to Fighter (1:1) and push throttle past 90%.",
      focus: ["core", "nozzle"],
      accents: { core: "orange" },
      reveal: ["fan", "core", "nozzle"],
      camera: { preset: "rear", zoom: 1.15 },
      sim: { throttle: 0.75, bypassRatio: 8 },
      callouts: [{ target: "nozzle", label: "Core jet exhaust" }],
      tryOut: {
        prompt: "Switch to Fighter (1:1) and push throttle past 90% to see why exhaust dominates thrust.",
        successText: "At 1:1 bypass and >90% throttle, high-velocity core exhaust dominates thrust.",
        checkSrc: (sim, params, variant) => variant === "fighter" && params.throttle >= 0.9 && sim.coreShare > 0.45,
      },
    },
  ],
  telemetry: [
    { id: "bypass", label: "Bypass", formatSrc: "(sim, p) => `${p.bypassRatio}:1`" },
    { id: "fanShare", label: "Fan push", formatSrc: (sim) => `${Math.round(sim.fanShare * 100)}%` },
  ],
  voice: {
    variants: {
      airliner: [
        { audio: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=", duration: 3.2, text: "Most air bypasses the hot core." },
        { audio: "UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=", duration: 2.8, text: "Now test a fighter ratio." },
      ],
    },
  },
  modelSrc: `export function simModel(params, variant) {
    const bpr = Number(params.bypassRatio ?? 8);
    const fanShare = bpr / (bpr + 1.8);
    return { bypassRatio: bpr, throttle: params.throttle, fanShare, coreShare: 1 - fanShare, variant };
  }`,
  engineBundle: `globalThis.STUDIO_SCENE = { mount() { return { update() {}, setCamera() {}, setFocus() {}, setReveal() {}, getCalloutPos() { return null; }, setTheme() {}, resetCamera() {} }; } };`,
});

function extractConfig(html) {
  const m = html.match(/const STUDIO_CONFIG = (\{[\s\S]*?\});\n\(/);
  assert.ok(m, "STUDIO_CONFIG JSON should be embedded in the page script");
  return JSON.parse(m[1]);
}

function extractInlineScript(html) {
  const m = html.match(/<script>\n([\s\S]*?)\n<\/script>/);
  assert.ok(m, "Inline <script> block should exist");
  return m[1];
}

test("studioPage generates standalone HTML with zero external script/link dependencies and inlined fonts", () => {
  const html = studioPage(sampleSpec());
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<canvas id="studio-canvas"><\/canvas>/);
  assert.match(html, /data:font\/woff2;base64,/);

  // Zero external script src or link href or CSS http url imports
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+href=/i);
  assert.doesNotMatch(html, /url\(\s*["']?https?:\/\//i);

  // Inline script parses cleanly with zero syntax errors
  const script = extractInlineScript(html);
  assert.doesNotThrow(() => new vm.Script(script));
});

test("studioPage embeds simModel (export stripped) and engineBundle", () => {
  const html = studioPage(sampleSpec());
  const script = extractInlineScript(html);
  assert.match(script, /function simModel\(params, variant\)/);
  assert.doesNotMatch(script, /^\s*export\s+function\s+simModel/m);
  assert.match(script, /globalThis\.STUDIO_SCENE\s*=/);
  assert.match(script, /window\.__studio\s*=/);
});

test("studioPage enforces hard max-2 callouts cap in serialized step data", () => {
  const html = studioPage(sampleSpec());
  const cfg = extractConfig(html);
  assert.equal(cfg.steps[0].callouts.length, 2);
  assert.deepEqual(cfg.steps[0].callouts, [
    { target: "fan", label: "Giant front fan" },
    { target: "core", label: "Hot gas core" },
  ]);
  assert.equal(cfg.steps[1].callouts.length, 1);
  assert.doesNotMatch(html, /Should be dropped by max-2 cap/);
});

test("studioPage handles voice tracks cleanly (both populated and null)", () => {
  const withVoice = extractConfig(studioPage(sampleSpec()));
  assert.equal(withVoice.voice.variants.airliner.length, 2);
  assert.equal(withVoice.voice.variants.airliner[0].duration, 3.2);

  const specNoVoice = { ...sampleSpec(), voice: null };
  const withoutVoice = extractConfig(studioPage(specNoVoice));
  assert.equal(withoutVoice.voice, null);
  assert.doesNotThrow(() => new vm.Script(extractInlineScript(studioPage(specNoVoice))));
});

test("studioPage serializes tryOut predicates and telemetry formatters from both strings and functions", () => {
  const cfg = extractConfig(studioPage(sampleSpec()));
  assert.equal(typeof cfg.steps[1].tryOut.checkSrc, "string");
  assert.match(cfg.steps[1].tryOut.checkSrc, /fighter/);
  assert.equal(typeof cfg.telemetry[0].formatSrc, "string");
  assert.equal(typeof cfg.telemetry[1].formatSrc, "string");
  assert.match(cfg.telemetry[1].formatSrc, /fanShare/);
});

test("studioPage escapes HTML in titles, subtitles, tabs, labels, and prevents </script> breakout", () => {
  const xssSpec = {
    ...sampleSpec(),
    title: `Jet <img src=x onerror=alert(1)> & "Turbo"`,
    about: `<b>Bold</b> & 'quoted'`,
    sceneId: `bad" onclick="x`,
    variants: [{ name: `v"1`, label: `<script>evil()</script>`, defaults: {} }],
    controls: [{ id: "c1", label: `<svg onload=1>`, min: 0, max: 1, step: 0.1, unit: "" }],
    steps: [
      {
        step: 0,
        tab: `<b>Tab</b>`,
        title: `Title </script><script>alert(1)</script>`,
        narration: `Close </script> safely`,
        callouts: [{ target: "a", label: `<script>x</script>` }],
      },
    ],
  };

  const html = studioPage(xssSpec);
  assert.equal(esc(`<a "b" 'c' &>`), "&lt;a &quot;b&quot; &#39;c&#39; &amp;&gt;");
  assert.match(html, /<title>Jet &lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;Turbo&quot;<\/title>/);
  assert.match(html, /&lt;b&gt;Bold&lt;\/b&gt; &amp; &#39;quoted&#39;/);
  assert.match(html, /&lt;b&gt;Tab&lt;\/b&gt;/);
  assert.match(html, /&lt;svg onload=1&gt;/);

  // Exactly one opening and one closing script tag in the entire document
  assert.equal((html.match(/<script>/gi) || []).length, 1);
  assert.equal((html.match(/<\/script>/gi) || []).length, 1);
  assert.doesNotThrow(() => new vm.Script(extractInlineScript(html)));
});

test("embedded runtime exposes window.__studio, evaluates live tryOut, and resolves overlapping callouts", () => {
  const spec = sampleSpec();
  // Engine returning two identical projected coordinates to test deterministic 2D AABB repulsion
  spec.engineBundle = `
    globalThis.__calls = [];
    globalThis.STUDIO_SCENE = {
      mount(canvas, ctx) {
        return {
          update(dt, simOut, params, step) { globalThis.__lastUpdate = { simOut, params, step }; },
          setCamera(preset, zoom) { globalThis.__calls.push(["camera", preset, zoom]); },
          setFocus(ids, accents) { globalThis.__calls.push(["focus", ids, accents]); },
          setReveal(ids) { globalThis.__calls.push(["reveal", ids]); },
          getCalloutPos(target) {
            if (target === "fan") return { x: 640, y: 360, visible: true };
            if (target === "core") return { x: 642, y: 362, visible: true };
            if (target === "nozzle") return { x: 700, y: 360, visible: true };
            return null;
          },
          setTheme(t) { globalThis.__calls.push(["theme", t]); },
          resetCamera() { globalThis.__calls.push(["reset"]); },
        };
      },
    };
  `;

  const html = studioPage(spec);
  const script = extractInlineScript(html);

  const makeEl = (tag = "div") => {
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: {},
      hidden: false,
      textContent: "",
      value: "",
      offsetWidth: 130,
      offsetHeight: 30,
      clientWidth: 1280,
      clientHeight: 720,
      children,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener() {},
      append(...nodes) { children.push(...nodes); },
      appendChild(node) { children.push(node); return node; },
      replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
      remove() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    };
    return el;
  };

  const ids = new Map(
    [
      "studio-canvas", "sd-steps", "sd-telemetry", "sd-theme-btn", "sd-sound-btn",
      "sd-callouts", "sd-callout-svg", "sd-challenge", "sd-challenge-prompt",
      "sd-challenge-status", "sd-continue-btn", "sd-subtitle", "sd-subtitle-text",
      "sd-sub-progress-fill", "sd-tune", "sd-tune-btn", "sd-challenge-btn",
      "sd-prev", "sd-play", "sd-next", "sd-reset-btn",
    ].map((id) => [id, makeEl()]),
  );

  const documentMock = {
    documentElement: makeEl("html"),
    body: makeEl("body"),
    getElementById: (id) => ids.get(id) ?? null,
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createDocumentFragment: () => makeEl("fragment"),
    querySelectorAll: () => [],
  };

  const windowMock = {
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 2,
    location: { hash: "#theme=dark&step=0" },
    addEventListener() {},
    document: documentMock,
  };

  const sandbox = {
    window: windowMock,
    document: documentMock,
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 1,
    URLSearchParams,
    Audio: class { play() { return Promise.resolve(); } pause() {} },
    console,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(script, sandbox);

  const api = windowMock.__studio;
  assert.ok(api, "window.__studio should be exposed");
  assert.equal(api.state().theme, "dark");
  assert.equal(api.currentStep, 0);
  assert.equal(api.variant, "airliner");

  // Callout repulsion check: 2 nearly identical anchors must NOT overlap each other
  const boxes = api.state().callouts;
  assert.equal(boxes.length, 2);
  const [a, b] = boxes;
  const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  assert.ok(overlapX <= 0 || overlapY <= 0, `Callouts must not overlap: ${JSON.stringify(boxes)}`);

  // Micro-challenge live verification check
  api.seekStep(1);
  assert.equal(api.currentStep, 1);
  assert.equal(api.state().challenge.active, true);
  assert.equal(api.state().challenge.verified, false);

  api.setVariant("fighter");
  api.setSim({ throttle: 0.95 });
  assert.equal(api.variant, "fighter");
  assert.equal(api.state().challenge.verified, true);

  // Controls toggle & theme switch
  api.toggleControls(true);
  assert.equal(api.state().controlsOpen, true);
  api.setTheme("light");
  assert.equal(api.state().theme, "light");
});

function runRuntime(spec, opts = {}) {
  const html = studioPage(spec);
  // Exercise the emitted Director in isolation. View add-ons require a real DOM.
  const script = extractInlineScript(html).split("\n(function installPresentation(")[0];

  const makeEl = (tag = "div") => {
    const listeners = new Map();
    const attrs = new Map();
    const children = [];
    return {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: {},
      hidden: false,
      textContent: "",
      value: "",
      offsetWidth: 130,
      offsetHeight: 30,
      clientWidth: 1280,
      clientHeight: 720,
      children,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(name, handler) { listeners.set(name, handler); },
      click() { listeners.get("click")?.({}); },
      append(...nodes) { children.push(...nodes); },
      appendChild(node) { children.push(node); return node; },
      replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
      remove() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; },
      getBoundingClientRect() {
        const [left, top, right, bottom] = (!this.hidden && this.rect) || [0, 0, 0, 0];
        return { left, top, right, bottom, width: right - left, height: bottom - top };
      },
    };
  };

  const ids = new Map(
    [
      "studio-canvas", "sd-steps", "sd-telemetry", "sd-theme-btn", "sd-sound-btn",
      "sd-callouts", "sd-callout-svg", "sd-challenge", "sd-challenge-prompt",
      "sd-challenge-status", "sd-continue-btn", "sd-subtitle", "sd-subtitle-text",
      "sd-sub-progress-fill", "sd-tune", "sd-tune-btn", "sd-challenge-btn",
      "sd-prev", "sd-play", "sd-next", "sd-reset-btn",
    ].map((id) => [id, makeEl()]),
  );
  for (const [id, rect] of Object.entries(opts.rects ?? {})) ids.get(id).rect = rect;

  const documentMock = {
    documentElement: makeEl("html"),
    body: makeEl("body"),
    getElementById: (id) => ids.get(id) ?? null,
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createDocumentFragment: () => makeEl("fragment"),
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  const windowMock = {
    innerWidth: opts.size?.[0] ?? 1280,
    innerHeight: opts.size?.[1] ?? 720,
    devicePixelRatio: 2,
    location: { hash: opts.hash ?? "" },
    addEventListener() {},
    document: documentMock,
  };

  let nowMs = opts.initialNow ?? 1000;
  let rafCallback = null;
  const errors = [];
  const consoleMock = {
    log: () => {},
    warn: () => {},
    error: (...args) => { errors.push(args); },
  };

  const sandbox = {
    window: windowMock,
    document: documentMock,
    performance: { now: () => nowMs },
    requestAnimationFrame: (cb) => { rafCallback = cb; return 1; },
    URLSearchParams,
    Audio: opts.Audio ?? class { play() { return Promise.resolve(); } pause() {} },
    console: consoleMock,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(script, sandbox);

  return {
    api: windowMock.__studio,
    errors,
    stepFrame(deltaMs) {
      nowMs += deltaMs;
      const cb = rafCallback;
      rafCallback = null;
      if (cb) cb(nowMs);
    },
    setNow(ms) { nowMs = ms; },
    sandbox,
  };
}

function labelScene(anchors) {
  const spec = sampleSpec();
  spec.engineBundle = `
    globalThis.STUDIO_SCENE = { mount: () => ({
      update() {}, setCamera() {}, setFocus() {}, setReveal() {}, setTheme() {}, resetCamera() {},
      getCalloutPos: (target) => (${JSON.stringify(anchors)})[target] ?? null,
    }) };
  `;
  return spec;
}

test("labels stay clear of an open challenge and keep their place below it", () => {
  const rects = { "sd-challenge": [20, 135, 250, 262] };
  const at = (y) => {
    const { api } = runRuntime(labelScene({ nozzle: { x: 300, y } }), { rects });
    api.seekStep(1);
    return api.state().callouts[0];
  };
  const beside = at(220);
  assert.ok(beside.y < 262 && beside.y + beside.h > 135, "the label should sit at the height of the panel");
  assert.ok(beside.x >= 250, `label at x ${beside.x} is under the challenge`);
  assert.equal(at(420).x, 300 - 54 - 130, "a label below the panel should not move");
});

test("when the guide brings back a step's own picture, its labels come back too", () => {
  const spec = labelScene({ fan: { x: 634, y: 204 }, nozzle: { x: 300, y: 420 } });
  spec.mode = "studio";
  spec.spec = { steps: [] };
  spec.controls.push({ id: "view", label: "View", min: 0, max: 4, step: 1, hidden: true });
  const [first, second] = spec.variants;
  first.defaults.view = second.defaults.view = 0;
  spec.steps[0].callouts = [{ target: "fan", label: "Opening label" }];
  spec.steps[1].callouts = [{ target: "nozzle", label: "Close-up label" }];
  spec.steps[1].sim = { view: 4 };
  const { api } = runRuntime(spec), shown = () => api.state().callouts.map((c) => c.label).join();
  api.seekStep(1);
  api.setVariant(second.name);
  assert.equal(shown(), "Opening label");
  api.setSim({ view: 4 });
  assert.equal(shown(), "Close-up label");
  // An answer with labels of its own shows those.
  api.setVariant(second.name);
  api.causes = { labels: [{ target: "fan", label: "It has stopped" }] };
  api.refreshView();
  api.settle(1);
  assert.equal(shown(), "It has stopped");
});

test("a label can follow a slider or a reading, and may only name one that exists", () => {
  const spec = labelScene({ nozzle: { x: 300, y: 420 } }), id = spec.controls[0].id;
  spec.steps[1].callouts = [{ target: "nozzle", label: `Now {${id}}` }];
  const { api } = runRuntime(spec);
  api.seekStep(1);
  const before = api.state().callouts[0].label;
  api.setSim({ [id]: spec.controls[0].max });
  api.settle(1);
  assert.match(before, /^Now \d/);
  assert.notEqual(api.state().callouts[0].label, before);
  spec.steps[1].callouts[0].label = "Now {nothing}";
  assert.throws(() => runRuntime(spec), /reads \{nothing\}, which is not a slider or a reading/);
});

test("a label in the row beside the guide clears the challenge, and its line runs between panel and model", () => {
  const spec = labelScene({ fan: { x: 634, y: 204 }, core: { x: 465, y: 526 } });
  spec.mode = "studio"; // The guide only exists in lessons with both views.
  spec.steps[1].callouts = spec.steps[0].callouts.slice(0, 2);
  const { api, sandbox } = runRuntime(spec, { rects: { "sd-challenge": [20, 135, 250, 262] } });
  api.learning = { layout: () => ({ left: 964, top: 123, plotTop: 720 }) };
  sandbox.document.getElementById("studio-canvas").__studioStage = { getSubjectBounds: () => ({ left: 264 }) };
  api.seekStep(1);
  const core = api.state().callouts.find((c) => c.target === "core");
  assert.equal(core.y, 123, "the label should share the guide's row");
  assert.ok(core.x >= 250, `label at x ${core.x} is under the challenge`);
  const lines = sandbox.document.getElementById("sd-callout-svg").children.map((n) => n.getAttribute("d")).filter(Boolean);
  const turn = Number(lines[1].split("L")[1].split(",")[0]);
  assert.ok(turn > 250 && turn < 264, `line at x ${turn} should run between 250 and 264`);
});

test("phone labels stay between the step strip and Tune", () => {
  const { api } = runRuntime(labelScene({ fan: { x: 250, y: 235 }, core: { x: 138, y: 369 } }), {
    size: [360, 640],
    rects: { "sd-steps": [54, 180, 306, 214], "sd-tune": [20, 375, 340, 529], "sd-subtitle": [160, 344, 200, 369] },
  });
  api.toggleControls(true);
  const boxes = api.state().callouts;
  assert.equal(boxes.length, 2);
  for (const { label, y, h } of boxes) {
    assert.ok(y >= 214, `"${label}" at y ${y} is under the step strip`);
    assert.ok(y + h <= 344, `"${label}" ends at y ${y + h}, under Tune or captions`);
  }
});

test("diagnostics() exposes rawCalloutCount, registeredIds, cameraPresets, controls, and clean compile state", () => {
  const spec = sampleSpec();
  spec.engineBundle = `
    globalThis.STUDIO_SCENE = {
      mount() {
        return {
          engineKind: "A",
          getRegisteredIds() { return ["fan", "core", "nozzle"]; },
          getCameraPresets() { return ["hero", "rear", "side"]; },
          update() {},
          setCamera() {},
          setFocus() {},
          setReveal() {},
          getCalloutPos() { return { x: 400, y: 300, visible: true }; },
          setTheme() {},
          resetCamera() {},
        };
      },
    };
  `;

  const cfg = extractConfig(studioPage(spec));
  assert.equal(cfg.steps[0].rawCalloutCount, 4);
  assert.equal(cfg.steps[0].callouts.length, 2);
  assert.equal(cfg.steps[1].rawCalloutCount, 1);

  const { api, errors } = runRuntime(spec);
  assert.equal(errors.length, 0);

  const diag = JSON.parse(JSON.stringify(api.diagnostics()));
  assert.equal(diag.engineKind, "A");
  assert.deepEqual(diag.registeredIds, ["fan", "core", "nozzle"]);
  assert.deepEqual(diag.cameraPresets, ["hero", "rear", "side"]);
  assert.deepEqual(diag.variantKeys, ["bypassRatio"]);
  assert.equal(diag.controls.length, 2);
  assert.deepEqual(diag.compileErrors, []);
  assert.equal(diag.stepsMeta.length, 2);
  assert.equal(diag.stepsMeta[0].rawCalloutCount, 4);
  assert.deepEqual(diag.stepsMeta[0].callouts, ["fan", "core"]);
  assert.equal(diag.stepsMeta[0].cameraPreset, "hero");
  assert.equal(diag.stepsMeta[1].hasTryOut, true);
  assert.equal(diag.stepsMeta[1].tryOutCompiledOk, true);
});

test("runtime logs console.error on broken checkSrc, throwing simModel, telemetry, and controller.update (throttled per step)", () => {
  const spec = sampleSpec();
  spec.steps[1].tryOut.checkSrc = "((broken syntax =>";
  spec.telemetry = [
    { id: "badTel", label: "Broken", formatSrc: "() => { throw new Error('tel-boom'); }" },
  ];
  spec.modelSrc = `export function simModel(params) {
    if (params.throttle > 0.9) throw new Error("sim-boom");
    return { ...params, fanShare: 0.7, coreShare: 0.3 };
  }`;
  spec.engineBundle = `
    globalThis.STUDIO_SCENE = {
      mount() {
        return {
          update() { throw new Error("update-boom"); },
          setCamera() {},
          setFocus() {},
          setReveal() {},
          getCalloutPos() { return null; },
          setTheme() {},
          resetCamera() {},
        };
      },
    };
  `;

  const { api, errors, stepFrame } = runRuntime(spec);

  const messages = () => errors.map((args) => args.map(String).join(" "));
  assert.ok(
    messages().some((m) => m.includes("[studio] failed to compile tryOut:step1")),
    `expected tryOut compile error, got: ${JSON.stringify(messages())}`,
  );
  assert.ok(
    messages().some((m) => m.includes("[studio] telemetry formatter threw (badTel)")),
    `expected telemetry error, got: ${JSON.stringify(messages())}`,
  );
  assert.ok(
    messages().some((m) => m.includes("[studio] controller.update threw")),
    `expected update error, got: ${JSON.stringify(messages())}`,
  );

  const diag = api.diagnostics();
  assert.equal(diag.compileErrors.length, 1);
  assert.equal(diag.stepsMeta[1].tryOutCompiledOk, false);

  // Repeated RAF frames on the same step should throttle controller.update errors to once per step
  const updateErrCountBefore = messages().filter((m) => m.includes("controller.update threw")).length;
  stepFrame(16);
  stepFrame(16);
  stepFrame(16);
  const updateErrCountAfter = messages().filter((m) => m.includes("controller.update threw")).length;
  assert.equal(updateErrCountAfter, updateErrCountBefore);

  // Trigger simModel throw
  api.setSim({ throttle: 0.99 });
  assert.ok(
    messages().some((m) => m.includes("[studio] simModel threw")),
    `expected simModel error, got: ${JSON.stringify(messages())}`,
  );

  // Seeking to another step clears per-step throttle so update error logs again on the new step
  api.seekStep(1);
  const updateErrCountStep1 = messages().filter((m) => m.includes("controller.update threw")).length;
  assert.equal(updateErrCountStep1, updateErrCountAfter + 1);
});

test("3-arg simModel(params, variant, t) receives live elapsed seconds on tick while 2-arg simModel does not re-run per frame", () => {
  // 3-arg cyclic simModel
  const spec3 = sampleSpec();
  spec3.telemetry = [{ id: "angle", label: "Angle", formatSrc: "(sim) => `${Math.round(sim.angle)}deg`" }];
  spec3.modelSrc = `
    globalThis.__simCalls = [];
    export function simModel(params, variant, t) {
      globalThis.__simCalls.push(t);
      return { ...params, variant, t, angle: (t * 360) % 720, fanShare: 0.5, coreShare: 0.5 };
    }
  `;
  const r3 = runRuntime(spec3, { initialNow: 5000 });
  assert.equal(r3.api.state().sim.t, 0);
  r3.stepFrame(500);
  assert.ok(Math.abs(r3.api.state().sim.t - 0.5) < 1e-6, `expected t=0.5, got ${r3.api.state().sim.t}`);
  assert.equal(r3.api.state().telemetry[0].value, "180deg");

  // Seeking resets step elapsed clock to 0
  r3.api.seekStep(1);
  assert.equal(r3.api.state().sim.t, 0);
  r3.stepFrame(250);
  assert.ok(Math.abs(r3.api.state().sim.t - 0.25) < 1e-6);

  // 2-arg simModel should NOT be invoked by RAF tick
  const spec2 = sampleSpec();
  spec2.modelSrc = `
    globalThis.__sim2Count = 0;
    export function simModel(params, variant) {
      globalThis.__sim2Count++;
      return { ...params, variant, fanShare: 0.8, coreShare: 0.2 };
    }
  `;
  const r2 = runRuntime(spec2);
  const countAfterInit = r2.sandbox.__sim2Count;
  r2.stepFrame(16);
  r2.stepFrame(16);
  assert.equal(r2.sandbox.__sim2Count, countAfterInit);
});

test("an earned challenge clears when the learner leaves its valid state", () => {
  const { api } = runRuntime(sampleSpec());
  api.seekStep(1);
  api.setVariant("fighter");
  api.setSim({ throttle: 0.95 });
  assert.equal(api.state().challenge.verified, true);
  api.setSim({ throttle: 0.5 });
  assert.equal(api.state().challenge.verified, false);
});

test("explicit entry variants restore the lesson after exploration, discrete stops drive the model", () => {
  const spec = sampleSpec();
  spec.voice = null;
  spec.steps[0].variant = "airliner";
  spec.steps[1].narrationByVariant = { fighter: "Fighter preset" };
  spec.controls[1].values = [8, 1, 4, 8];
  const { api, sandbox } = runRuntime(spec);
  api.seekStep(1);
  api.setVariant("fighter");
  assert.equal(sandbox.document.getElementById("sd-subtitle-text").textContent, "Fighter preset");
  api.setSim({ bypassRatio: 5 });
  assert.equal(api.state().params.bypassRatio, 4);
  assert.equal(api.state().sim.bypassRatio, 4);
  api.seekStep(0);
  assert.equal(api.variant, "airliner");
  assert.equal(api.state().params.bypassRatio, 8);
  spec.controls[1].values = [1, true];
  assert.throws(() => studioPage(spec), /numeric stops/);
  delete spec.controls[1].values;
  spec.steps[0].variant = "typo";
  assert.throws(() => studioPage(spec), /Unknown step variant/);
});

test("studioPage rejects common misnamed schema keys immediately", () => {
  const s1 = sampleSpec();
  s1.subtitle = "wrong";
  delete s1.about;
  assert.throws(() => studioPage(s1), /use 'about'/);

  const s2 = sampleSpec();
  s2.variants = [{ id: "v1", label: "V1" }];
  assert.throws(() => studioPage(s2), /must use 'name'/);

  const s3 = sampleSpec();
  s3.controls = [{ key: "k1", label: "K1", min: 0, max: 10 }];
  assert.throws(() => studioPage(s3), /must use 'id'/);

  const s4 = sampleSpec();
  s4.steps[0].focusAccents = { fan: "orange" };
  assert.throws(() => studioPage(s4), /must use 'accents'/);
});

test("window.__studio.settle() advances virtual frames deterministically and diagnostics exposes inferredIds", () => {
  const spec = sampleSpec();
  spec.voice = null;
  spec.engineBundle = `
    globalThis.STUDIO_SCENE = {
      mount() {
        return {
          engineKind: "A",
          getRegisteredIds() { return ["fan", "hidden_plumbing"]; },
          getInferredIds() { return ["hidden_plumbing"]; },
          getSubjectBounds() { return { x: 200, y: 120, w: 800, h: 420, left: 200, right: 1000, top: 120, bottom: 540 }; },
          getCameraPresets() { return ["hero"]; },
          update(dt) { globalThis.__testUpdates = (globalThis.__testUpdates || 0) + 1; globalThis.__testDt = (globalThis.__testDt || 0) + dt; },
          setCamera() {},
          setFocus() {},
          setReveal() {},
          getCalloutPos() { return { x: 400, y: 300, visible: true }; },
          setTheme() {},
        };
      },
    };
  `;
  const { api, sandbox } = runRuntime(spec);
  sandbox.__testUpdates = 0;
  sandbox.__testDt = 0;
  const res = api.settle(12, 0.08);
  assert.equal(res.frames, 12);
  assert.equal(res.virtualMs, 960);
  assert.equal(sandbox.__testUpdates, 12);
  assert.ok(Math.abs(sandbox.__testDt - 0.96) < 1e-6);

  const diag = api.diagnostics();
  assert.deepEqual(Array.from(diag.inferredIds), ["hidden_plumbing"]);
  assert.equal(diag.subjectBounds.w, 800);
});

test("presentation is opt-in and shares one scene with the legacy player", async () => {
  const { inspectArtifact } = await import("../sdk/lesson.mjs");
  const build = (mode) => studioPage({ ...sampleSpec(), engine: "A", mode });
  const original = build(undefined);
  assert.doesNotMatch(original, /sd-modes|installPresentation|installCompactChallenge|controlLinkVersion|sessionVersion|installSessionView|audioEl\.muted/);
  assert.equal(inspectArtifact(Buffer.from(original)).manifest.mode, null);
  assert.equal(inspectArtifact(Buffer.from(original)).manifest.muted, null);
  assert.throws(() => studioPage({ ...sampleSpec(), muted: true }), /presentation mode/);
  assert.throws(() => studioPage({ ...sampleSpec(), mode: "studio", muted: "no" }), /boolean/);
  const silent = studioPage({ ...sampleSpec(), mode: "studio", muted: true });
  assert.equal(inspectArtifact(Buffer.from(silent)).manifest.muted, true);
  for (const invalid of ["auto", "", null, "quick"]) assert.throws(() => build(invalid), /mode/);
  for (const mode of ["interactive", "studio"]) {
    const html = build(mode);
    const { manifest, config } = inspectArtifact(Buffer.from(html));
    assert.equal(manifest.mode, mode);
    assert.equal(config.mode, mode);
    assert.equal(html.match(/const STUDIO_CONFIG =/g).length, 1);
    assert.match(html, /class="sd-modes"/);
    assert.match(html, /installPresentation/);
    assert.deepEqual(config, { ...inspectArtifact(Buffer.from(original)).config, mode, controlLinkVersion: 1, sessionVersion: 1, muted: false });
    assert.equal(manifest.controlLinkVersion, 1);
    assert.equal(manifest.sessionVersion, 1);
    assert.match(html, /function controlPatch/);
    assert.match(html, /function installCompactChallenge/);
    const noChallenge = studioPage({ ...sampleSpec(), mode, steps: [{ title: "Intro" }] });
    assert.doesNotMatch(noChallenge, /function installCompactChallenge/);
  }
});

test("muting after a long idle leaves the active narration clock in control", () => {
  const clips = [];
  class Clip {
    duration = 3.2;
    currentTime = 0;
    constructor() { clips.push(this); }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const { api, stepFrame, sandbox } = runRuntime({ ...sampleSpec(), mode: "studio" }, { initialNow: 60000, Audio: Clip });
  const sound = sandbox.document.getElementById("sd-sound-btn");
  const play = sandbox.document.getElementById("sd-play");
  play.click();
  assert.equal(clips.length, 1);
  clips[0].currentTime = 0.7;
  sound.click();
  stepFrame(100);
  assert.equal(api.state().step, 0);
  assert.equal(api.state().soundOn, false);
  assert.equal(clips[0].muted, true);
  sound.click();
  assert.equal(clips.length, 1);
  assert.equal(clips[0].muted, false);
  assert.equal(clips[0].currentTime, 0.7);
  api.pause();
  assert.equal(clips[0].paused, true);
  sound.click();
  play.click();
  stepFrame(800);
  assert.equal(clips.length, 1);
  sound.click();
  assert.equal(clips.length, 2);
  assert.equal(clips[1].currentTime, 0.8);
  assert.equal(api.state().step, 0);
  sound.click();
  clips[1].onended();
  assert.equal(api.state().step, 1);
  assert.equal(api.state().soundOn, false);
  assert.equal(clips.length, 2);
  stepFrame(700);
  sound.click();
  assert.equal(clips[2].currentTime, 0.7);
});

test("a step without voice keeps its silent timer through sound changes", () => {
  const { api, stepFrame, sandbox } = runRuntime({ ...sampleSpec(), mode: "studio", voice: undefined });
  const sound = sandbox.document.getElementById("sd-sound-btn");
  sandbox.document.getElementById("sd-play").click();
  stepFrame(3100);
  sound.click();
  stepFrame(900);
  sound.click();
  stepFrame(1499);
  assert.equal(api.state().step, 0);
  stepFrame(1);
  assert.equal(api.state().step, 1);
});
