#!/usr/bin/env node
// Check a built Drawing page (a technical cutaway, see references/drawing.md) in headless Chrome.
//
//   node scripts/check-drawing.mjs dist/escalator.html [--fast]
//
// With --fast: checks only 1440×900, only the first What if variant, skips the 60 fps playback
// timing loop (allowing omitted voice / omitted extra What if variants), and prints
// `drawing: passed (fast)`. Without --fast, behavior and output are unchanged.
//
// The page contract: window.__viz with steps, predictStep, variants, seekStep(k), seek(ms), state(),
// variant(name), answer(i), practice(n), question(n), lab(values), labInputs() and closeLab();
// #scrub (the story timeline), #play, #voice, #try, #labBtn, #lab and #predict; every callout is a
// <g class="label"> holding a <text>. Prints `drawing: passed` or each failure, one per line.
//
// What it does, at 1440×900 and 1280×800:
// - every step of every What if variant: no scroll, the step lands, the timeline runs forward,
//   callouts are readable, inside the stage, apart from each other and clear of any open card,
//   opening steps (0–1) show at least one anatomy callout (<g class="label">), and #fig stays
//   under the SVG path bloat guard (25,000 raw <path> elements);
// - the prediction: asked on its step, answered on the next, with the callouts clear of the card;
// - Now you try: eight questions, each with distinct choices and a worked explanation;
// - the lab: every input at its minimum and its maximum, with a verdict and no callout under it;
// - the arrow key on a fresh page, before anything has focus;
// - play: the narrated tour (with a stand-in for audio) stops at the prediction, and play near
//   the end stops at the end;
// - no text anywhere reads NaN, undefined or Infinity, and nothing logs a console error;
// - the camera, on a page whose steps name a `shot` (src/drawing/camera.mjs): at each step's still
//   frame and as each spoken [phrase|part] begins, every named part has bounds (a name the figure
//   cannot frame fails), sits in the clear area, off the cards, the heading and anything marked
//   [data-camera-avoid], and is at least 6% of the stage's shorter side, and its callout points at it
//   on the stage and off the cards; a shot's subject is centred (the middle half of the clear area),
//   spans 15% of it and outweighs the other parts in focus; nothing clips the figure but the stage;
//   every name's bounds are smaller than the figure and hold its anchor; a step's camera is the same by seekStep and by its tab, and a
//   time's the same by seek and by playing up to it; through the whole story, frame by frame, the
//   picture never moves faster than 2 clear-area short sides a second and every shot it stops on is
//   held at least 0.8 s, and the eased move a tab click makes keeps to the same speed;
// - playback: every frame of the whole story, at 60 fps, for every What if variant, is timed from
//   the frame's start to its layout being done. The 95th percentile must stay under 8 ms (half a
//   frame, leaving the rest for paint), and no frame outside a step change may take a whole frame
//   (16.7 ms). A slow frame is timed again, and its best time counts, so a stray pause of the
//   machine running the check does not fail a page. Both limits scale with the machine: first a
//   fixed reference workload (a few hundred transformed <g>/<use> parts and a layout read a frame,
//   the work the rig does) is timed in the same browser, and the limits are multiplied by
//   max(1, measured / reference), capped at 3. Set VIZ_CPU_THROTTLE=2.5 to run the check as if on
//   a machine 2.5 times slower (Chrome's CPU throttling applies to the reference and the page alike).
//   A page that is clearly over its limit stops being timed once 800 frames of a variant have been,
//   so a failing page fails in seconds. VIZ_ONLY_PLAYBACK=1 skips every other check, to time a page alone;
//   VIZ_ONLY_CAMERA=1 runs only the camera's checks.
// - the look (scripts/lib/look.mjs, thresholds in LOOK there; references/verify.md, "Look checks"), at
//   1440×900. On a rig page (#fig .rig-part): through the whole story of every What if, sampled every
//   0.1 s, no part turns a thick solid (one with .rig-wall faces, itself or in its <use>'s template) by a
//   rotating, shearing or mirroring transform unless it is marked data-rig-turn, and every turn error
//   RigStage records (globalThis.__rig.turns) is at most 1 px; at each step's still frame, in the light
//   and the dark theme, every lit (not receded) part's top reads apart from its sides (OKLab lightness of
//   its caps against its walls) and every part the step is about (lit, or named by a shown callout)
//   stands off the stage; no more than 4 steps in a row share one framing (a camera that is off is one
//   framing for the whole story); the parts a step is about span at least 12% of the stage's shorter side;
//   and each is at least 5% on top of the parts in front of it (sampled with elementsFromPoint). On every
//   page: no callout's leader is longer than 0.8 of the stage's shorter side or runs more than 0.25 of it
//   across another part that matters at that step. VIZ_ONLY_LOOK=1 runs only these, in seconds;
//   VIZ_PLANT=<fault> plants one fault first, and scripts/plant-look.mjs proves each check can fail.

import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { drawingPageProblem, launch } from "../lib/browser.mjs";
import { LOOK, inFaces, inLeaders, inTurnSweep, inVisible, longestSameRun, oklabL, partContrast, turns } from "../lib/look.mjs";

const argv = process.argv.slice(2);
const FAST = argv.includes("--fast");
const page = argv.find((a) => !a.startsWith("--"));
if (!page) {
  console.error("usage: node scripts/check-drawing.mjs <built page> [--fast]");
  process.exit(2);
}
const url = pathToFileURL(resolve(page)).href;
const fails = [];
const fail = (msg) => fails.push(msg);
const MIN_TEXT = 11; // px, rendered, at 1280×800 and above
const MAX_FIG_PATHS = 25000; // hard SVG path bloat ceiling inside #fig (prevents 30k+ path dumps)
// Playback: the median frame of the reference workload (below) on the machine the budgets were set on:
// a MacBook (Apple silicon) running Chrome 1440 x 900, no CPU throttling, measured as the median of the
// calibration's own median over 20 runs (0.27 to 0.29 ms; the same workload runs at 0.71 ms under 2.5x CPU throttling). The check multiplies its limits by max(1, measured / REFERENCE_MS).
const REFERENCE_MS = 0.28;
const MAX_SCALE = 3;
const THROTTLE = Number(process.env.VIZ_CPU_THROTTLE || 1);
const ONLY_PLAYBACK = !!process.env.VIZ_ONLY_PLAYBACK;
const ONLY_CAMERA = !!process.env.VIZ_ONLY_CAMERA;
const ONLY_LOOK = !!process.env.VIZ_ONLY_LOOK;
// VIZ_PLANT=<fault> plants one fault in the page before the look checks measure it (scripts/plant-look.mjs)
const PLANT = process.env.VIZ_PLANT ?? "";
const throttle = async (page) => THROTTLE > 1 && (await (await page.createCDPSession()).send("Emulation.setCPUThrottlingRate", { rate: THROTTLE }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// An arrow (src/rig/parts.ts `arrow`) must not run across a value or an index printed on a part: the
// Bloom filter's first arrows to its back row crossed the front row's 0s and 1s. Samples each visible arrow's line on
// screen against each visible printed value's box (shrunk by a sixth, since a decal's box is a
// parallelogram's), and names the part the value is on.
const arrowsOverValues = () => {
  const shown = (el) => {
    for (let e = el; e && e.id !== "fig"; e = e.parentElement) if (e.style?.display === "none" || getComputedStyle(e).display === "none") return false;
    return true;
  };
  const boxes = [...document.querySelectorAll("#fig .rig-value, #fig .rig-index")].filter((t) => t.textContent.trim() && shown(t)).map((t) => {
    const r = t.getBoundingClientRect(), sx = r.width / 6, sy = r.height / 6;
    return { name: `${t.closest("[data-part]")?.dataset.part ?? "a part"} "${t.textContent.trim()}"`, x0: r.left + sx, x1: r.right - sx, y0: r.top + sy, y1: r.bottom - sy };
  });
  const out = new Set();
  for (const line of document.querySelectorAll("#fig .rig-arrow-line")) {
    if (!shown(line)) continue;
    const L = line.getTotalLength(), m = line.getScreenCTM();
    for (let d = 0; d <= L; d += Math.max(L / 80, 0.5)) {
      const q = line.getPointAtLength(d), x = m.a * q.x + m.c * q.y + m.e, y = m.b * q.x + m.d * q.y + m.f;
      for (const b of boxes) if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) out.add(b.name);
    }
  }
  return [...out];
};

// Every part lit right now (data-named: what the step's shot, the voice or the current operation lights)
// is wholly on the stage and under no open card. The camera's subject is only what a step names; a
// Bloom filter's word lit bits the frame cut off, and the lab card hid the bit that decided the answer.
// A part more than a third of the stage across (a chain round a cassette, a cable running off to the
// frame) is structure the figure runs through, not a subject that can be framed whole, and is skipped.
const litOutOfView = () => {
  const stage = document.getElementById("stage")?.getBoundingClientRect();
  if (!stage) return [];
  const open = (e) => e && !e.hidden && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden";
  const cards = ["lab", "predict", "concept", "practice"].map((id) => document.getElementById(id)).filter(open).map((e) => ({ id: e.id, r: e.getBoundingClientRect() }));
  const shown = (el) => {
    for (let e = el; e && e.id !== "fig"; e = e.parentElement) if (getComputedStyle(e).display === "none") return false;
    return true;
  };
  const parts = new Map();
  for (const el of document.querySelectorAll("#fig [data-named]")) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    const p = el.dataset.part ?? "a part", b = parts.get(p);
    parts.set(p, b ? { l: Math.min(b.l, r.left), t: Math.min(b.t, r.top), r: Math.max(b.r, r.right), b: Math.max(b.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom });
  }
  const out = [];
  for (const [p, r] of parts) {
    if (r.r - r.l > stage.width / 3 || r.b - r.t > stage.height / 3) continue;
    if (r.l < stage.left - 1 || r.r > stage.right + 1 || r.t < stage.top - 1 || r.b > stage.bottom + 1) out.push(`"${p}" is lit but runs off the stage`);
    for (const c of cards) if (Math.min(r.r, c.r.right) - Math.max(r.l, c.r.left) > 1 && Math.min(r.b, c.r.bottom) - Math.max(r.t, c.r.top) > 1) out.push(`"${p}" is lit but under the #${c.id} card`);
  }
  return out;
};

// Measure what a reader sees right now: scroll, callouts, open cards, and any broken number.
const measure = () => {
  const doc = document.documentElement;
  const box = (e) => {
    const b = e.getBoundingClientRect();
    return { x: b.left, y: b.top, r: b.right, b: b.bottom };
  };
  const shown = (e) => e && !e.hidden && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().width > 0;
  const stage = document.querySelector(".vz-stage");
  const labels = [...document.querySelectorAll("g.label")]
    .filter((g) => shown(g) && shown(g.querySelector("text")))
    .map((g) => {
      const t = g.querySelector("text");
      return { text: t.textContent, ...box(t), px: parseFloat(getComputedStyle(t).fontSize) * (t.getScreenCTM()?.a ?? 1) };
    });
  const cards = ["concept", "predict", "practice", "lab"].map((id) => document.getElementById(id)).filter(shown).map((e) => ({ id: e.id, ...box(e) }));
  const text = document.querySelector(".vz").innerText;
  return {
    scroll: doc.scrollHeight > innerHeight + 1 || doc.scrollWidth > innerWidth + 1,
    stage: stage && box(stage),
    labels,
    cards,
    figPaths: document.querySelectorAll("#fig path").length - document.querySelectorAll("#fig defs path").length,
    broken: (text.match(/\b(NaN|undefined|Infinity)\b/g) || []).length,
    T: Number(document.getElementById("scrub").value),
    step: window.__viz.state().step,
  };
};
const hit = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
function judge(at, r) {
  if (r.scroll) fail(`${at}: the page scrolls; one desktop viewport must hold it`);
  if (r.broken) fail(`${at}: text on the page reads NaN, undefined or Infinity`);
  for (const [i, a] of r.labels.entries()) {
    if (a.px < MIN_TEXT - 0.25) fail(`${at}: "${a.text}" renders at ${a.px.toFixed(1)} px, under ${MIN_TEXT}`);
    if (r.stage && (a.x < r.stage.x - 1 || a.r > r.stage.r + 1 || a.y < r.stage.y - 1 || a.b > r.stage.b + 1)) fail(`${at}: "${a.text}" leaves the stage`);
    for (const b of r.labels.slice(i + 1)) if (hit(a, b)) fail(`${at}: "${a.text}" overlaps "${b.text}"`);
    for (const c of r.cards) if (hit(a, c)) fail(`${at}: "${a.text}" is under the #${c.id} card`);
  }
}

// Narration without sound: a stand-in Audio that "plays" each clip in 40 ms.
const fakeAudio = () => {
  window.Audio = class {
    constructor() {
      this.currentTime = 0;
      this.volume = 1;
      this.paused = true;
      this.ended = false;
    }
    play() {
      this.paused = false;
      this._t = setTimeout(() => {
        this.ended = true;
        this.paused = true;
        this.onended?.();
      }, 40);
      return Promise.resolve();
    }
    pause() {
      clearTimeout(this._t);
      this.paused = true;
    }
  };
};

// A planted fault for the look checks (VIZ_PLANT, run by scripts/plant-look.mjs): installed before the
// page loads, it wraps seek and seekStep so the fault is laid on again after every frame.
const plantFault = (name) => {
  const wrap = () => {
    const v = window.__viz;
    if (!v || v.__planted) return !!v;
    v.__planted = true;
    const fig = () => document.getElementById("fig");
    const css = (text) => {
      const s = document.createElement("style");
      s.textContent = text;
      document.head.append(s);
    };
    if (name === "flat") css(".rig-face{fill:#9a9a9a!important}");
    if (name === "pale") css(".rig-cap{fill:var(--stage)!important}");
    if (name === "turn-error") ((globalThis.__rig ??= { turns: new Map() }).turns.set("planted", { maxErrPx: 3.5, n: 1 }));
    if (name === "still") {
      const cam = v.camera;
      let first = null;
      v.camera = () => {
        const c = cam();
        first ??= c.m;
        return { ...c, m: first };
      };
    }
    const after = () => {
      const f = fig();
      if (name === "turn") {
        // the first thick part drawn in place, turned 20° by its transform and not marked
        const g = [...f.querySelectorAll(".rig-part")].find((g) => g.style.display !== "none" && g.querySelector(".rig-wall") && !g.hasAttribute("data-rig-turn"));
        if (g) g.setAttribute("transform", `${g._t ?? ""} rotate(20)`.trim());
      }
      // the first part the step lights that is a solid, as all its groups on screen, in `into`'s units
      const litPart = () => {
        const g = [...f.querySelectorAll(".rig-part[data-named]")].find((g) => g.style.display !== "none" && g.querySelector(".rig-solid"));
        if (!g) return null;
        let r = null;
        for (const e of f.querySelectorAll(`.rig-part[data-part="${CSS.escape(g.dataset.part)}"]`)) {
          const q = e.getBoundingClientRect();
          if (e.style.display === "none" || !q.width) continue;
          r = r ? { l: Math.min(r.l, q.left), t: Math.min(r.t, q.top), r: Math.max(r.r, q.right), b: Math.max(r.b, q.bottom) } : { l: q.left, t: q.top, r: q.right, b: q.bottom };
        }
        return r && { g, r };
      };
      const toUnits = (el, x, y) => new DOMPoint(x, y).matrixTransform(el.getScreenCTM().inverse());
      if (name === "small") {
        // every part the step frames or lights drawn at a twentieth of its size, about their common centre
        const c = v.camera?.(), shot = (c?.active && (c.shots[c.step] ?? c.subject?.[c.step])) || [];
        const gs = [...f.querySelectorAll(".rig-part")].filter((g) => g.hasAttribute("data-named") || shot.includes(g.dataset.part));
        const rs = gs.map((g) => g.getBoundingClientRect()).filter((r) => r.width);
        if (!rs.length) return;
        const X = (Math.min(...rs.map((r) => r.left)) + Math.max(...rs.map((r) => r.right))) / 2, Y = (Math.min(...rs.map((r) => r.top)) + Math.max(...rs.map((r) => r.bottom))) / 2;
        for (const g of gs) {
          const q = toUnits(g.parentElement, X, Y);
          g.setAttribute("transform", `translate(${q.x},${q.y}) scale(.05) translate(${-q.x},${-q.y}) ${g._t ?? ""}`.trim());
        }
      }
      if (name === "leader-long") {
        // the first shown callout's leader runs from the figure's top-left corner to its bottom-right
        const vb = f.viewBox.baseVal;
        const g = [...f.querySelectorAll("g.label")].find((g) => g.style.display !== "none" && g.getAttribute("visibility") !== "hidden" && g.querySelector(".leader"));
        g?.querySelector(".leader").setAttribute("d", `M${vb.x + vb.width * 0.05},${vb.y + vb.height * 0.05}L${vb.x + vb.width * 0.95},${vb.y + vb.height * 0.95}`);
      }
      if (name === "leader-cross") {
        // a callout shown on every step, its leader wandering back and forth over the first lit part
        const lit = litPart(), g = f.querySelector("g.label"), path = g?.querySelector(".leader");
        if (!lit || !path) return;
        g.style.display = "";
        g.setAttribute("visibility", "visible");
        const { r } = lit, pts = [];
        for (let i = 0; i <= 8; i++) pts.push(toUnits(path, i % 2 ? r.r - (r.r - r.l) * 0.2 : r.l + (r.r - r.l) * 0.2, r.t + ((r.b - r.t) * (0.3 + i * 0.05))));
        const sb = document.querySelector(".vz-stage").getBoundingClientRect(), end = toUnits(path, sb.left + 4, sb.bottom - 4);
        path.setAttribute("d", `M${pts.map((q) => `${q.x},${q.y}`).join("L")}L${end.x},${end.y}`);
      }
      if (name === "cover") {
        // an opaque part laid over the whole of the first lit part
        f.querySelector("#planted-cover")?.remove();
        const lit = litPart();
        if (!lit) return;
        const host = lit.g.parentElement, a = toUnits(host, lit.r.l, lit.r.t), b = toUnits(host, lit.r.r, lit.r.b);
        const c = document.createElementNS("http://www.w3.org/2000/svg", "g");
        c.id = "planted-cover";
        c.setAttribute("class", "rig-part");
        c.dataset.part = "planted-cover";
        c.innerHTML = `<rect x="${a.x}" y="${a.y}" width="${b.x - a.x}" height="${b.y - a.y}" fill="#777"/>`;
        host.append(c);
      }
    };
    for (const k of ["seek", "seekStep"]) {
      const f = v[k];
      v[k] = (...a) => {
        const r = f(...a);
        after();
        return r;
      };
    }
    return true;
  };
  const t = setInterval(() => wrap() && clearInterval(t), 5);
};

// The parts a step is about: those it lights (data-named) and those its shown callouts name.
const focusParts = () => {
  const shown = (g) => g.style.display !== "none" && g.getAttribute("visibility") !== "hidden";
  const parts = new Set([...document.querySelectorAll("#fig .rig-part")].filter(shown).map((g) => g.dataset.part));
  const out = new Set([...document.querySelectorAll("#fig .rig-part[data-named]")].filter(shown).map((g) => g.dataset.part));
  for (const g of document.querySelectorAll("#fig g.label")) if (shown(g) && parts.has(g.dataset.at)) out.add(g.dataset.at);
  return [...out];
};

// The look (scripts/lib/look.mjs): what a rig figure must show to read at first glance. At 1440×900;
// the turn audit sweeps the whole story of every What if, the rest measure each step's still frame
// of the first.
async function lookChecks() {
  const started = Date.now();
  const p = await browser.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  await p.evaluateOnNewDocument(fakeAudio);
  if (PLANT) await p.evaluateOnNewDocument(plantFault, PLANT);
  await p.goto(url);
  await p.evaluate(() => document.fonts.ready);
  await wait(300);
  if (PLANT) await p.waitForFunction(() => window.__viz?.__planted, { timeout: 4000 });
  const info = await p.evaluate(() => ({ rig: !!document.querySelector("#fig .rig-part"), variants: window.__viz.variants ?? [], steps: window.__viz.steps, cam: window.__viz.camera?.() ?? null }));
  const allVariants = info.variants.length ? info.variants : [null];
  const variants = FAST ? [allVariants[0]] : allVariants;
  const report = [];

  // 1. Turns: a thick solid turned by one 2D transform shows a wrong side; RigStage records the error
  // a part placed with turnErrPx leaves.
  if (info.rig) {
    const bad = new Map();
    let rec = [], samples = 0, turned = 0;
    for (const v of variants) {
      if (v) await p.evaluate((v) => window.__viz.variant(v), v);
      const r = await p.evaluate(inTurnSweep, 100, turns.toString());
      samples += r.samples;
      turned += r.turned;
      for (const b of r.bad) if (!bad.has(b.id)) bad.set(b.id, { ...b, v });
      rec = r.record;
    }
    // one line a part, for the first dozen; the rest (a chain's links) on one line
    const list = [...bad];
    for (const [id, b] of list.slice(0, 12)) fail(`look ${b.v ?? ""} at ${b.t.toFixed(1)} s: part "${id}" turns a thick solid by one 2D transform without its error budget — use turningPart()`);
    if (list.length > 12) fail(`look: ${list.length - 12} more parts turn thick solids by one 2D transform without their error budget — use turningPart(): ${list.slice(12).map(([id]) => id).join(", ")}`);
    for (const t of rec) if (t.maxErrPx > LOOK.turnErrPx) fail(`look: part "${t.id}" is drawn with a turn error of ${t.maxErrPx.toFixed(2)} px, over ${LOOK.turnErrPx} px; draw it at more angles (turningPart's steps)`);
    const worst = rec.reduce((m, t) => (t.maxErrPx > m.maxErrPx ? t : m), { id: "-", maxErrPx: 0 });
    report.push(`turns: ${samples} frames, ${turned} turned placements, ${bad.size} unbudgeted thick part(s)${bad.size ? ` (${[...bad.keys()].join(", ")})` : ""}, ${rec.length} recorded, worst error ${worst.maxErrPx.toFixed(2)} px (${worst.id})`);
  }
  // Each step's still frame of every What if, in the light theme and then the dark.
  const contrast = new Map(), pale = new Map(), leaders = [], hidden = [], spans = [], runs = [];
  let capWallMin = { d: Infinity }, capStageMin = { d: Infinity }, leaderMax = { len: 0 }, crossMax = { px: 0 }, visMin = { share: Infinity }, spanMin = { span: Infinity };
  for (const v of variants) {
  if (v) await p.evaluate((v) => window.__viz.variant(v), v);
  const ms = [], at = (k) => `${v ? `${v} ` : ""}step ${k}`;
  for (const theme of info.rig ? ["light", "dark"] : ["light"]) {
    await p.evaluate((th) => document.querySelector(".vz").dataset.theme !== th && document.getElementById("theme").click(), theme);
    for (let k = 0; k < info.steps; k++) {
      await p.evaluate((k) => window.__viz.seekStep(k), k);
      const named = info.rig ? await p.evaluate(focusParts) : [];
      if (info.rig) {
        // 2. Solid contrast: a lit solid's caps and walls read as different faces; a lit subject's caps
        // stand off the stage.
        const fc = await p.evaluate(inFaces);
        const stageL = oklabL(fc.stage);
        for (const part of fc.parts) {
          const best = partContrast(part.solids);
          if (!best) continue;
          const d = Math.abs(best.cap - best.wall), key = `${theme}|${part.part}`;
          if (d < capWallMin.d) capWallMin = { d, part: part.part, theme, k: at(k) };
          if (d < LOOK.capWall && !contrast.has(key)) contrast.set(key, { d, part: part.part, theme, k: at(k), ...best });
          if (named.includes(part.part)) {
            const ds = Math.abs(best.cap - stageL);
            if (ds < capStageMin.d) capStageMin = { d: ds, part: part.part, theme, k: at(k) };
            if (ds < LOOK.capStage && !pale.has(key)) pale.set(key, { d: ds, part: part.part, theme, k: at(k) });
          }
        }
      }
      if (theme !== "light") continue;
      // 4. Leaders: short, and clear of the other named parts.
      const ld = await p.evaluate(inLeaders);
      for (const l of ld.leaders) {
        const len = l.len / ld.short;
        if (len > leaderMax.len) leaderMax = { len, label: l.label, k: at(k) };
        if (len > LOOK.leaderLong) leaders.push(`look ${at(k)}: the leader of "${l.label}" is ${(len * 100).toFixed(0)}% of the stage's shorter side, over ${LOOK.leaderLong * 100}%; move the callout next to its part`);
        for (const c of l.cross) {
          const px = c.px / ld.short;
          if (px > crossMax.px) crossMax = { px, label: l.label, part: c.part, k: at(k) };
          if (px > LOOK.leaderCross) leaders.push(`look ${at(k)}: the leader of "${l.label}" crosses "${c.part}" for ${(px * 100).toFixed(0)}% of the stage's shorter side, over ${LOOK.leaderCross * 100}%; put the callout on its part's open side`);
        }
      }
      if (!info.rig) continue;
      // 5. Focus: the parts lit now are mostly on top, not under other parts.
      for (const r of await p.evaluate(inVisible, named)) {
        if (r.share < visMin.share) visMin = { ...r, k: at(k) };
        if (r.share < LOOK.visible) hidden.push(`look ${at(k)}: "${r.part}" is lit but ${Math.round((1 - r.share) * 100)}% of it is covered${r.by ? ` (most by "${r.by}")` : ""}; turn the figure or cut the cover away (a cutaway)`);
      }
      // 3. Framing: the step's camera, and how much of the stage its subject spans.
      const cam = await p.evaluate(() => window.__viz.camera?.() ?? null);
      if (k > 0) ms.push(cam?.active ? cam.m : null);
      const names = (cam?.active && (cam.shots[k] ?? cam.subject?.[k])) || named;
      if (k > 0 && names.length) {
        const sp = await p.evaluate((names) => {
          const sb = document.querySelector(".vz-stage").getBoundingClientRect();
          let b = null;
          for (const g of document.querySelectorAll("#fig .rig-part")) {
            if (!names.includes(g.dataset.part) || g.style.display === "none") continue;
            const q = g.getBoundingClientRect();
            if (q.width || q.height) b = b ? { x: Math.min(b.x, q.left), y: Math.min(b.y, q.top), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) } : { x: q.left, y: q.top, r: q.right, b: q.bottom };
          }
          b ??= window.__viz.partsOnScreen?.(names) ?? null;
          return b && Math.max(Math.min(b.r, sb.right) - Math.max(b.x, sb.left), Math.min(b.b, sb.bottom) - Math.max(b.y, sb.top)) / Math.min(sb.width, sb.height);
        }, names);
        if (sp !== null) {
          if (sp < spanMin.span) spanMin = { span: sp, k: at(k), names };
          if (sp < LOOK.subjectSpan) spans.push(`look ${at(k)}: the step is about "${names.join(", ")}", which spans ${(sp * 100).toFixed(0)}% of the stage's shorter side, under ${LOOK.subjectSpan * 100}%; frame it closer (the step's shot)`);
        }
      }
    }
  }
  await p.evaluate(() => document.querySelector(".vz").dataset.theme !== "light" && document.getElementById("theme").click());
  if (info.rig && ms.length > 1) {
    const clear = info.cam?.clear;
    const run = ms.every(Boolean) && clear ? longestSameRun(ms, clear) : { len: ms.length, from: 1, to: ms.length };
    if (run.len > LOOK.sameRun) fail(`look ${v ?? ""}: steps ${run.from} to ${run.to} (${run.len} in a row) show the same framing, over ${LOOK.sameRun}; give the steps shots of what each is about (DATA.camera)`);
    runs.push(`${v ?? ""} ${run.len} (${run.from}-${run.to})${ms.every(Boolean) ? "" : ", the camera is off"}`.trim());
  }
  }
  for (const c of contrast.values()) fail(`look ${c.theme} ${c.k}: "${c.part}" shows its top and sides ${c.d.toFixed(3)} apart in lightness (OKLab L ${c.cap.toFixed(2)} and ${c.wall.toFixed(2)}, ${c.material}), under ${LOOK.capWall}; give it a material whose lit and dark tones differ`);
  for (const c of pale.values()) fail(`look ${c.theme} ${c.k}: "${c.part}" is lit but its top is ${c.d.toFixed(3)} in lightness from the stage, under ${LOOK.capStage}; it does not stand off the background`);
  for (const f of [...new Set([...leaders, ...hidden, ...spans])]) fail(f);
  if (info.rig) {
    report.push(`framing: longest run in the same framing ${runs.join(", ")}; smallest subject ${Number.isFinite(spanMin.span) ? `${(spanMin.span * 100).toFixed(0)}% (${spanMin.k}, ${spanMin.names.join(", ")})` : "-"}`);
  }
  if (info.rig) {
    report.push(`contrast: least top-to-sides ${Number.isFinite(capWallMin.d) ? `${capWallMin.d.toFixed(3)} (${capWallMin.part}, ${capWallMin.theme}, ${capWallMin.k})` : "-"}, least lit top to stage ${Number.isFinite(capStageMin.d) ? `${capStageMin.d.toFixed(3)} (${capStageMin.part}, ${capStageMin.theme}, ${capStageMin.k})` : "-"}`);
    report.push(`focus: least share of a lit part on top ${Number.isFinite(visMin.share) ? `${(visMin.share * 100).toFixed(0)}% (${visMin.part}, ${visMin.k}${visMin.by ? `, under ${visMin.by}` : ""})` : "-"}`);
  }
  report.push(`leaders: longest ${(leaderMax.len * 100).toFixed(0)}% of the stage's shorter side${leaderMax.label ? ` ("${leaderMax.label}", ${leaderMax.k})` : ""}, deepest crossing ${(crossMax.px * 100).toFixed(0)}%${crossMax.label ? ` ("${crossMax.label}" over "${crossMax.part}", ${crossMax.k})` : ""}`);
  console.log(`look${PLANT ? ` (planted: ${PLANT})` : ""}, ${((Date.now() - started) / 1000).toFixed(1)} s: ${report.join(" | ")}`);
  await p.close();
}

const browser = await launch();
{
  const problem = await drawingPageProblem(browser, page);
  if (problem) {
    console.log(`drawing: ${problem}`);
    await browser.close();
    process.exit(2);
  }
}
try {
  for (const [w, h] of ONLY_PLAYBACK || ONLY_CAMERA || ONLY_LOOK ? [] : FAST ? [[1440, 900]] : [[1440, 900], [1280, 800]]) {
    const p = await browser.newPage();
    await p.setViewport({ width: w, height: h });
    await p.evaluateOnNewDocument(fakeAudio);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await p.goto(url);
    await p.evaluate(() => document.fonts.ready);
    await wait(300);
    const at = `${w}×${h}`;

    const contract = await p.evaluate(() => {
      const v = window.__viz;
      const fns = ["seekStep", "seek", "state", "variant", "answer", "practice", "question", "lab", "labInputs", "closeLab"];
      return {
        missingFns: v ? fns.filter((f) => typeof v[f] !== "function") : fns,
        steps: v?.steps, pred: v?.predictStep, preds: v?.predictSteps ?? [v?.predictStep], variants: v?.variants,
        ids: ["scrub", "play", "voice", "try", "labBtn", "lab", "predict"].filter((id) => !document.getElementById(id)),
        voice: document.documentElement.innerHTML.includes("audio/"),
      };
    });
    if (contract.missingFns.length) fail(`${at}: window.__viz is missing ${contract.missingFns.join(", ")}`);
    // The correctness audit ran at build time (src/claims/audit.mjs); the page carries its result.
    const au = await p.evaluate(() => window.__viz?.audit ?? null);
    if (!au) fail(`${at}: the page carries no correctness audit; build it with drawingPage({ audit })`);
    else if (!au.ok) for (const q of au.problems) fail(`audit: ${q}`);
    if (contract.ids.length) fail(`${at}: missing #${contract.ids.join(", #")}`);
    if (!FAST && !contract.voice) fail(`${at}: no recorded voice is embedded (run the example's voice script)`);
    // A rig figure without the rig's look draws every solid black, and every other check still passes
    // (the scaffold's first build did): its material tokens must resolve.
    const look = await p.evaluate(() => {
      const solid = document.querySelector("#fig .rig-solid");
      return solid ? getComputedStyle(solid).getPropertyValue("--rig-lit").trim() : null;
    });
    if (look === "") fail(`${at}: the figure's solids have no material colours; put src/rig/rig.css in the page's CSS`);
    if (contract.missingFns.includes("seekStep") || contract.missingFns.includes("state")) continue;
    const has = (f) => !contract.missingFns.includes(f);

    // A fresh page: the right arrow moves the story before anything has been clicked.
    await p.keyboard.press("ArrowRight");
    await wait(150);
    const afterKey = await p.evaluate(() => window.__viz.state().step);
    if (afterKey !== 1) fail(`${at}: on a fresh page the right arrow did not reach step 1 (it is on ${afterKey})`);

    const { steps, pred, preds } = contract;
    const variants = contract.variants ?? (await p.evaluate(() => [...document.querySelectorAll(".vz-whatif button")].map((b) => b.dataset.variant)));
    for (const q of preds) if (!(q >= 1 && q < steps - 1)) fail(`${at}: the prediction step (${q}) must sit before the step that answers it`);
    // A deep page (12 steps or more) asks again in every chapter; one question for a long story leaves most of it untested.
    if (steps - 1 >= 12 && preds.length < Math.floor((steps - 1) / 8)) fail(`${at}: ${steps - 1} steps with ${preds.length} prediction(s); a long page asks one a chapter (at least one every 8 steps)`);
    if (!FAST && variants.length < 2) fail(`${at}: What if needs at least two real variants, found ${variants.length}`);

    // Every step of every variant (or only the first variant in --fast mode).
    const checkVariants = variants.length ? (FAST ? [variants[0]] : variants) : [null];
    for (const v of checkVariants) {
      if (v && has("variant")) await p.evaluate((v) => window.__viz.variant(v), v);
      let lastT = -1;
      let openingLabels = 0;
      let maxFigPaths = 0;
      for (let k = 0; k < steps; k++) {
        await p.evaluate((k) => window.__viz.seekStep(k), k);
        await wait(120);
        const r = await p.evaluate(measure);
        const s = `${at} ${v} step ${k}`;
        if (r.step !== k) fail(`${s}: seekStep(${k}) landed on step ${r.step}`);
        if (r.T <= lastT) fail(`${s}: the timeline goes backwards (${r.T} after ${lastT}); it must run once, start to end`);
        lastT = r.T;
        if (k === 0 || k === 1) openingLabels = Math.max(openingLabels, r.labels.length);
        if (r.figPaths > maxFigPaths) maxFigPaths = r.figPaths;
        judge(s, r);
        for (const name of await p.evaluate(arrowsOverValues)) fail(`${s}: an arrow runs across the value ${name}; route it over a gap between parts (arrow's via) or end it on a face`);
        for (const f of await p.evaluate(litOutOfView)) fail(`${s}: ${f}; frame it (the step's shot or subject), or light less`);
      }
      if (openingLabels === 0) fail(`${at}${v ? ` ${v}` : ""}: opening steps (0–1) show no callout labels (<g class="label">); add anatomy callouts naming the key parts`);
      if (maxFigPaths > MAX_FIG_PATHS) fail(`${at}${v ? ` ${v}` : ""}: #fig contains ${maxFigPaths} <path> elements, over the ${MAX_FIG_PATHS} bloat limit; reuse <use> templates, lower turningPart() step counts, or simplify procedural geometry`);
      if (!has("answer") || !has("labInputs") || !has("lab")) continue;
      // Every prediction, answered, on the step that reveals it.
      for (const q of preds) {
        await p.evaluate((q) => {
          window.__viz.seekStep(q);
          window.__viz.answer(0, q);
          window.__viz.seekStep(q + 1);
        }, q);
        await wait(120);
        const r = await p.evaluate(measure);
        const reveal = await p.evaluate(() => {
          const c = document.getElementById("predict");
          return !c.hidden && /^(Right|Not quite)\./.test(c.querySelector(".vz-predict-feedback")?.textContent ?? "");
        });
        if (!reveal) fail(`${at} ${v}: the answered prediction is not revealed with its explanation on step ${q + 1}`);
        judge(`${at} ${v} answered prediction${preds.length > 1 ? ` ${q}` : ""}`, r);
        await p.evaluate((q) => window.__viz.answer(null, q), q);
      }

      // The lab, every input at its minimum and at its maximum (a typed input: each of its samples, and
      // an empty entry, which must still get a verdict).
      const inputs = await p.evaluate(() => window.__viz.labInputs());
      if (!inputs.length) fail(`${at}: the page has no lab (DATA.lab), so the reader cannot try values of their own`);
      for (const inp of inputs) {
        for (const val of inp.type === "text" ? [...(inp.samples ?? []), ""] : [inp.min, inp.max]) {
          const out = await p.evaluate((id, val) => window.__viz.lab({ [id]: val }), inp.id, val);
          await wait(80);
          // the camera may move to frame the lab's state (cardShot): measure it at rest
          await p.waitForFunction(() => !window.__viz.camera?.().blending, { timeout: 4000 }).catch(() => {});
          const r = await p.evaluate(measure);
          const s = `${at} ${v} lab ${inp.id}=${JSON.stringify(val)}`;
          for (const f of await p.evaluate(litOutOfView)) fail(`${s}: ${f}; frame the lab's state clear of its card (the machine's cardShot)`);
          if (!out || !out.verdict || !Array.isArray(out.rows)) fail(`${s}: the lab gave no verdict`);
          judge(s, r);
          await p.evaluate((id, val) => window.__viz.lab({ [id]: val }), inp.id, inp.value);
        }
      }
      if (inputs.length) await p.evaluate(() => window.__viz.closeLab());
    }
    if (variants.length && has("variant")) await p.evaluate((v) => window.__viz.variant(v), variants[0]);
    if (contract.missingFns.length) {
      if (errors.length) fail(`${at}: console errors: ${[...new Set(errors)].join(" | ")}`);
      await p.close();
      continue;
    }

    // The lab survives a What if switch (its heading and panel stay) and closes when the reader
    // drags the timeline, so the story frame is never drawn under a stale lab.
    if (!FAST && variants.length > 1) {
      const labHead = await p.evaluate(() => (window.__viz.lab({}), document.getElementById("heading").textContent));
      await p.evaluate((v) => window.__viz.variant(v), variants[1]);
      const kept = await p.evaluate(() => ({ open: !document.getElementById("lab").hidden && !!window.__viz.state().lab, head: document.getElementById("heading").textContent }));
      if (!kept.open || kept.head !== labHead) fail(`${at}: switching What if with the lab open lost the lab (open: ${kept.open}, heading "${kept.head}")`);
      await p.evaluate(() => {
        const s = document.getElementById("scrub");
        s.value = String(Number(s.max) / 2);
        s.dispatchEvent(new Event("input"));
      });
      const closed = await p.evaluate(() => document.getElementById("lab").hidden && !window.__viz.state().lab);
      if (!closed) fail(`${at}: dragging the timeline left the lab open over the story`);
      await p.evaluate((v) => window.__viz.variant(v), variants[0]);
    }

    // Now you try: eight questions from the model.
    for (let n = 0; n < 8; n++) {
      const q = await p.evaluate((n) => window.__viz.question(n), n);
      const s = `${at} question ${n}`;
      if (!q || !q.q || !q.explain) fail(`${s}: no question or no worked explanation`);
      else if (q.choices.length < 3 || new Set(q.choices).size !== q.choices.length) fail(`${s}: needs three or more distinct choices, got ${JSON.stringify(q.choices)}`);
      else if (/\b(NaN|undefined|Infinity)\b/.test(q.q + q.explain + q.choices.join(" "))) fail(`${s}: reads NaN, undefined or Infinity`);
    }
    await p.evaluate(() => window.__viz.practice(3));
    await wait(120);
    judge(`${at} Now you try`, await p.evaluate(measure));
    await p.evaluate(() => document.getElementById("try").click());

    // The narrated tour (stand-in audio) runs step to step and stops at the prediction.
    if (!FAST || contract.voice) {
      await p.evaluate(() => {
        window.__viz.answer(null);
        window.__viz.seekStep(0);
        if (document.getElementById("voice").getAttribute("aria-pressed") === "false") document.getElementById("voice").click();
        document.getElementById("play").click();
      });
      const tourEnd = Date.now() + 15000;
      let st = null;
      while (Date.now() < tourEnd) {
        await wait(200);
        st = await p.evaluate(() => window.__viz.state());
        if (!st.touring) break;
      }
      if (st.touring || st.step !== pred) fail(`${at}: the narrated tour did not stop at the prediction (step ${st.step} of ${steps - 1}, ${st.touring ? "still touring" : "stopped"})`);
    }

    // Play near the end, voice off, stops at the end instead of looping.
    const max = await p.evaluate(() => Number(document.getElementById("scrub").max));
    await p.evaluate(() => document.getElementById("voice").getAttribute("aria-pressed") !== "false" && document.getElementById("voice").click());
    await p.evaluate(() => window.__viz.answer(0));
    await p.evaluate((ms) => window.__viz.seek(ms), (max - 1) * 1000);
    await p.evaluate(() => document.getElementById("play").click());
    await wait(1800);
    const end = await p.evaluate(() => ({ T: Number(document.getElementById("scrub").value), running: window.__viz.state().running }));
    if (end.running || end.T < max - 0.1) fail(`${at}: play near the end did not stop at the end (at ${end.T.toFixed(2)} of ${max.toFixed(2)})`);

    if (errors.length) fail(`${at}: console errors: ${[...new Set(errors)].join(" | ")}`);
    await p.close();
  }

  // The camera (a page whose steps name shots, src/drawing/camera.mjs): framing, voice sync,
  // determinism and calm. Pages without one are not touched.
  if (!ONLY_PLAYBACK && !ONLY_LOOK) {
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await p.evaluateOnNewDocument(fakeAudio);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    await p.evaluate(() => document.fonts.ready);
    await wait(300);
    const cam0 = await p.evaluate(() => window.__viz.camera?.() ?? null);
    if (cam0?.active) {
      const allVariants = await p.evaluate(() => window.__viz.variants ?? []);
      const variants = FAST ? (allVariants.length ? [allVariants[0]] : []) : allVariants;
      const near = (a, b) => Math.abs(a.s - b.s) < 1e-6 && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
      const show = (m) => `s ${m.s.toFixed(4)} x ${m.x.toFixed(1)} y ${m.y.toFixed(1)}`;
      // how far the picture moves from camera a to camera b: the largest move of the figure points
      // under the clear area's corners, in the clear area's shorter side (as the camera reckons speed)
      const moved = (a, b, c) => {
        let d = 0;
        for (const m of [a, b])
          for (const [sx, sy] of [[c.x0, c.y0], [c.x1, c.y0], [c.x0, c.y1], [c.x1, c.y1]]) {
            const q = [(sx - m.x) / m.s, (sy - m.y) / m.s];
            d = Math.max(d, Math.hypot((a.s - b.s) * q[0] + a.x - b.x, (a.s - b.s) * q[1] + a.y - b.y));
          }
        return d / Math.min(c.x1 - c.x0, c.y1 - c.y0);
      };

      // Framing: where a step's shot or a spoken link names parts, each named part is inside the clear
      // area, clear of the cards, the heading and whatever the figure marks [data-camera-avoid], and at
      // least 6% of the stage's shorter side. Its callout, if it has one, points at it on the stage and
      // off the cards; a shot's callouts are all shown (a spoken name's callout may hide, when the point
      // it marks is out of the picture while the part itself is framed).
      const framing = (names, k, shot) => {
        const v = window.__viz, fig = document.getElementById("fig");
        const box = (b) => ({ x: b.left, y: b.top, r: b.right, b: b.bottom });
        const shown = (e) => e && !e.hidden && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().width > 0;
        const stage = box(document.querySelector(".vz-stage").getBoundingClientRect());
        const ctm = fig.getScreenCTM(), c = v.camera().clear;
        const c0 = new DOMPoint(c.x0, c.y0).matrixTransform(ctm), c1 = new DOMPoint(c.x1, c.y1).matrixTransform(ctm);
        const clear = { x: c0.x, y: c0.y, r: c1.x, b: c1.y };
        const head = document.getElementById("heading"), range = document.createRange();
        range.selectNodeContents(head);
        const covers = [
          ...["concept", "predict", "practice", "lab"].map((id) => document.getElementById(id)).filter(shown).map((e) => ({ what: `the #${e.id} card`, ...box(e.getBoundingClientRect()) })),
          ...(shown(head) && head.textContent.trim() ? [{ what: "the step heading", ...box(range.getBoundingClientRect()) }] : []),
          ...[...document.querySelectorAll("[data-camera-avoid]")].filter((e) => e.getBoundingClientRect().width > 0).map((e) => ({ what: `#${e.id || e.getAttribute("class")}`, ...box(e.getBoundingClientRect()) })),
        ];
        const hit = (a, b) => a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5;
        const short = Math.min(stage.r - stage.x, stage.b - stage.y);
        const out = [];
        for (const n of names) {
          const r = v.partsOnScreen([n]);
          if (!r) {
            out.push(`"${n}" is not in the figure (it has no bounds)`);
            continue;
          }
          if (r.x < clear.x - 1 || r.r > clear.r + 1 || r.y < clear.y - 1 || r.b > clear.b + 1) out.push(`"${n}" (${r.x.toFixed(0)},${r.y.toFixed(0)}..${r.r.toFixed(0)},${r.b.toFixed(0)}) leaves the clear area (${clear.x.toFixed(0)},${clear.y.toFixed(0)}..${clear.r.toFixed(0)},${clear.b.toFixed(0)})`);
          for (const cv of covers) if (hit(r, cv)) out.push(`"${n}" is under ${cv.what}`);
          const size = Math.max(r.r - r.x, r.b - r.y);
          if (size < 0.06 * short - 0.5) out.push(`"${n}" is ${size.toFixed(0)} px, under 6% of the stage's shorter side (${(0.06 * short).toFixed(0)} px)`);
          const g = [...document.querySelectorAll(`g.label[data-label="${n}"]`)].find((g) => (g.dataset.beats ?? "").split(" ").includes(String(k)) && g.style.display !== "none");
          if (g) {
            const dot = g.querySelector(".ldot"), d = dot && new DOMPoint(Number(dot.getAttribute("cx")), Number(dot.getAttribute("cy"))).matrixTransform(ctm);
            if (g.getAttribute("visibility") === "hidden") shot && out.push(`the callout for "${n}" is hidden`);
            else if (d && (d.x < stage.x || d.x > stage.r || d.y < stage.y || d.y > stage.b)) out.push(`the callout for "${n}" points off the stage`);
            else if (d) for (const cv of covers.filter((x) => x.what.endsWith("card"))) if (d.x > cv.x && d.x < cv.r && d.y > cv.y && d.y < cv.b) out.push(`the callout for "${n}" points under ${cv.what}`);
          }
        }
        return out;
      };
      // The subject of a shot (a step's shot at its still frame, or a voice-led shot once it arrives):
      // its centre is in the middle half of the clear area, both ways; it spans at least 15% of the clear
      // area's shorter side; and the parts lit with it (data-named) take more of the frame than every other
      // part still in focus (not receded) put together, so nothing else reads as the subject.
      const subject = (names) => {
        const v = window.__viz, fig = document.getElementById("fig"), ctm = fig.getScreenCTM(), c = v.camera().clear;
        const c0 = new DOMPoint(c.x0, c.y0).matrixTransform(ctm), c1 = new DOMPoint(c.x1, c.y1).matrixTransform(ctm);
        const cl = { x: c0.x, y: c0.y, r: c1.x, b: c1.y }, cw = cl.r - cl.x, ch = cl.b - cl.y;
        const r = v.partsOnScreen(names);
        if (!r) return { out: [`"${names.join(", ")}" has no bounds`] };
        const out = [], cx = (r.x + r.r) / 2, cy = (r.y + r.b) / 2;
        const fx = (cx - cl.x) / cw, fy = (cy - cl.y) / ch;
        if (fx < 0.25 || fx > 0.75 || fy < 0.25 || fy > 0.75) out.push(`the subject's centre sits at ${(fx * 100).toFixed(0)}% across and ${(fy * 100).toFixed(0)}% down the clear area, outside its middle half`);
        const span = Math.max(r.r - r.x, r.b - r.y) / Math.min(cw, ch);
        if (span < 0.15) out.push(`the subject spans ${(span * 100).toFixed(0)}% of the clear area's shorter side, under 15%`);
        const inFrame = (e) => {
          const b = e.getBoundingClientRect(), w = Math.max(0, Math.min(b.right, cl.r) - Math.max(b.left, cl.x)), h = Math.max(0, Math.min(b.bottom, cl.b) - Math.max(b.top, cl.y));
          return w * h;
        };
        let lit = 0, rest = 0, biggest = { a: 0, part: "" }, litBox = null;
        for (const g of fig.querySelectorAll("[data-camera] .rig-part")) {
          if (g.style.display === "none" || g.hasAttribute("data-recede")) continue;
          const a = inFrame(g);
          if (g.hasAttribute("data-named") && a > 0) {
            const b = g.getBoundingClientRect();
            litBox = litBox ? { x: Math.min(litBox.x, b.left), y: Math.min(litBox.y, b.top), r: Math.max(litBox.r, b.right), b: Math.max(litBox.b, b.bottom) } : { x: b.left, y: b.top, r: b.right, b: b.bottom };
          }
          if (g.hasAttribute("data-named")) lit += a;
          else {
            rest += a;
            if (a > biggest.a) biggest = { a, part: g.dataset.part };
          }
        }
        // and what is lit is the subject: the lit parts cover most of the subject's box
        const ov = litBox ? Math.max(0, Math.min(litBox.r, r.r) - Math.max(litBox.x, r.x)) * Math.max(0, Math.min(litBox.b, r.b) - Math.max(litBox.y, r.y)) : 0;
        if (ov < 0.5 * (r.r - r.x) * (r.b - r.y)) out.push(`what is lit is not the subject (the lit parts cover ${Math.round((100 * ov) / Math.max(1, (r.r - r.x) * (r.b - r.y)))}% of its box)`);
        if (rest > lit) out.push(`parts in focus but not the subject take more of the frame (${Math.round(rest)} px², the largest "${biggest.part}") than the subject (${Math.round(lit)} px²)`);
        return { out, fx, fy, span, share: lit / Math.max(1, lit + rest) };
      };
      // Nothing clips the camera's figure but the stage: no clip-path or mask on it or between it and the
      // drawing, and the drawing itself does not clip to its own box inside the stage.
      const crop = () => {
        const fig = document.getElementById("fig"), out = [];
        for (let e = fig.querySelector("[data-camera]"); e && e !== fig.parentElement; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (e.getAttribute("clip-path") || (cs.clipPath && cs.clipPath !== "none")) out.push(`<${e.tagName.toLowerCase()}${e.id ? " #" + e.id : ""}> clips it (clip-path)`);
          if (e.getAttribute("mask") || (cs.mask && cs.mask !== "none" && e !== fig)) out.push(`<${e.tagName.toLowerCase()}${e.id ? " #" + e.id : ""}> masks it`);
        }
        const sb = document.querySelector(".vz-stage").getBoundingClientRect(), fb = fig.getBoundingClientRect(), pad = parseFloat(getComputedStyle(fig).paddingLeft) + parseFloat(getComputedStyle(fig).paddingTop);
        if (getComputedStyle(fig).overflow !== "visible" && (pad > 0 || fb.left > sb.left + 1 || fb.top > sb.top + 1 || fb.right < sb.right - 1 || fb.bottom < sb.bottom - 1)) out.push("the drawing clips it to a box inside the stage (set overflow: visible on #fig)");
        return out;
      };
      // A name's bounds are smaller than the whole figure and hold the point its callouts mark.
      const sanity = (names) => {
        const v = window.__viz, g = document.querySelector("#fig [data-camera]"), F = g.getBBox(), out = [], seen = [];
        if (!v.boundsOf || !v.anchors) return { out: ["the page has no __viz.boundsOf or __viz.anchors, so its bounds cannot be checked"], seen };
        const A = v.anchors();
        for (const n of names) {
          const b = v.boundsOf([n]);
          if (!b) {
            out.push(`"${n}" has no bounds`);
            continue;
          }
          const w = b.x1 - b.x0, h = b.y1 - b.y0;
          if (w * h > 0.5 * F.width * F.height || w >= F.width || h >= F.height) out.push(`"${n}" has bounds ${w.toFixed(0)}×${h.toFixed(0)}, as big as the whole figure (${F.width.toFixed(0)}×${F.height.toFixed(0)})`);
          const a = A[n], tol = 0.02 * Math.max(F.width, F.height);
          if (a && (a[0] < b.x0 - tol || a[0] > b.x1 + tol || a[1] < b.y0 - tol || a[1] > b.y1 + tol)) out.push(`"${n}" has bounds (${b.x0.toFixed(0)},${b.y0.toFixed(0)}..${b.x1.toFixed(0)},${b.y1.toFixed(0)}) that miss its own anchor (${a[0].toFixed(0)},${a[1].toFixed(0)})`);
          seen.push(`${n} ${w.toFixed(0)}×${h.toFixed(0)}${a ? " ⊃ anchor" : ""}`);
        }
        return { out, seen };
      };
      let shots = 0, spoken = 0, led = 0, subjects2 = 0;
      const subjects = [], boundsSeen = new Map();
      for (const [w, h] of FAST ? [[1440, 900]] : [[1440, 900], [1280, 800]]) {
        await p.setViewport({ width: w, height: h });
        await wait(150);
        for (const v of variants.length ? variants : [null]) {
          if (v) await p.evaluate((v) => window.__viz.variant(v), v);
          const cam = await p.evaluate(() => window.__viz.camera());
          for (let k = 0; k < cam.tracks.length; k++) {
            const names = cam.shots[k] ?? [];
            const at = `${w}×${h} ${v} step ${k}`;
            await p.evaluate((k) => window.__viz.seekStep(k), k);
            for (const f of await p.evaluate(framing, names, k, true)) fail(`${at}, its shot: ${f}`);
            for (const f of await p.evaluate(crop)) fail(`${at}: a hard crop: ${f}`);
            const used = [...new Set([...names, ...(cam.around?.[k] ?? []), ...(cam.links[k] ?? []).flatMap((l) => l.ids)])];
            const sn = await p.evaluate(sanity, used);
            for (const f of sn.out) fail(`${at}, bounds: ${f}`);
            if (w === 1440 && v === variants[0]) for (const s of sn.seen) boundsSeen.set(s.split(" ")[0], s);
            if (names.length) {
              const sj = await p.evaluate(subject, names);
              for (const f of sj.out) fail(`${at}, its shot (${names.join(", ")}): ${f}`);
              if (w === 1440) subjects.push(`${v} ${k} centre ${(sj.fx * 100).toFixed(0)}%,${(sj.fy * 100).toFixed(0)}% span ${(sj.span * 100).toFixed(0)}% lit ${(sj.share * 100).toFixed(0)}%`);
            }
            shots++;
            // every part the step's heading names (DATA.camera.subject[k]) is in frame at its still
            // frame and all through the step, not only the shot's own subject
            const named = cam.subject?.[k];
            if (named?.length) {
              for (const f of await p.evaluate(framing, named, k, false)) fail(`${at}, still frame: the heading names it, but ${f}`);
              for (const frac of [0.1, 0.35, 0.6, 0.85]) {
                const T = cam.starts[k] + frac * (cam.starts[k + 1] - cam.starts[k]);
                await p.evaluate((ms) => window.__viz.seek(ms), T * 1000);
                for (const f of await p.evaluate(framing, named, k, false)) fail(`${at}, at ${T.toFixed(2)} s: the heading names it, but ${f}`);
              }
              subjects2++;
            }
            // each spoken link, at the moment its words begin
            for (const l of cam.links[k] ?? []) {
              const T = cam.starts[k] + cam.lead + l.start;
              await p.evaluate((ms) => window.__viz.seek(ms), T * 1000 + 1);
              for (const f of await p.evaluate(framing, l.ids, k, false)) fail(`${at}, the voice at ${T.toFixed(2)} s ("${l.ids.join(", ")}"): ${f}`);
              spoken++;
            }
            // each voice-led shot, once it has arrived and its words are lit
            for (const mv of cam.tracks[k].moves.filter((m) => m.ids.length)) {
              const l = (cam.links[k] ?? []).find((l) => mv.ids.some((id) => l.ids.includes(id)) && cam.starts[k] + cam.lead + l.start >= mv.t0 + mv.d - 1e-6);
              const T = Math.max(mv.t0 + mv.d, l ? cam.starts[k] + cam.lead + l.start : 0) + 0.01;
              await p.evaluate((ms) => window.__viz.seek(ms), T * 1000);
              const sj = await p.evaluate(subject, mv.ids);
              for (const f of sj.out) fail(`${at}, the voice-led shot of "${mv.ids.join(", ")}" at ${T.toFixed(2)} s: ${f}`);
              led++;
            }
          }
        }
      }
      console.log(`camera framing: ${shots} step shots, ${spoken} spoken names, ${led} voice-led shots and ${subjects2} steps whose heading's parts stay in frame through the step, at ${FAST ? "1440×900, first What if" : "1440×900 and 1280×800, every What if"}`);
      console.log(`camera subjects (1440×900; centre across, down the clear area; span of its shorter side; lit share of the parts in focus): ${subjects.join(" | ")}`);
      console.log(`camera bounds (figure units, ${variants[0] ?? ""}): ${[...boundsSeen.values()].join(", ")}`);
      await p.setViewport({ width: 1440, height: 900 });
      await wait(150);
      if (variants.length) await p.evaluate((v) => window.__viz.variant(v), variants[0]);

      // Determinism: a step's camera is the same by seekStep and by its tab, once the tab's move settles;
      // a time's camera is the same by seek and by playing up to it.
      const cam = await p.evaluate(() => window.__viz.camera());
      await p.evaluate(() => document.getElementById("voice").getAttribute("aria-pressed") !== "false" && document.getElementById("voice").click());
      await p.evaluate(() => window.__viz.answer(0));
      const settle = async () => {
        for (let i = 0; i < 60 && (await p.evaluate(() => window.__viz.camera().blending)); i++) await wait(50);
      };
      const tabSteps = await p.evaluate(() => [...document.querySelectorAll(".vz-chapters button")].map((b, idx) => ({ idx, k: Number(b.dataset.first || idx + 1) })));
      for (const { idx, k } of tabSteps) {
        const a = await p.evaluate((k) => (window.__viz.seekStep(k), window.__viz.camera().m), k);
        await p.evaluate((k) => window.__viz.seekStep(k === 1 ? 2 : k - 1), k);
        await p.evaluate((idx) => document.querySelectorAll(".vz-chapters button")[idx].click(), idx);
        await settle();
        const b = await p.evaluate(() => window.__viz.camera().m);
        if (!near(a, b)) fail(`camera: step ${k} by seekStep is ${show(a)}, by its tab ${show(b)}`);
      }
      // play through every move of the camera (into each step, and each voice-led shot) and compare
      // the camera at each moment with the camera a seek to the same time gives
      const moves = cam.tracks.flatMap((t) => t.moves);
      const seen = [];
      for (const mv of moves) {
        await p.evaluate((ms) => window.__viz.seek(ms), Math.max(0, mv.t0 - 0.25) * 1000);
        await p.evaluate(() => document.getElementById("play").click());
        const end = Date.now() + (mv.d + 0.6) * 1000;
        while (Date.now() < end) {
          seen.push(await p.evaluate(() => {
            const c = window.__viz.camera();
            return { T: c.T, m: c.m, running: c.running };
          }));
          await wait(70);
        }
        await p.evaluate(() => window.__viz.state().running && document.getElementById("play").click());
      }
      let checked = 0;
      for (const s of seen.filter((s) => s.running)) {
        const m = await p.evaluate((ms) => (window.__viz.seek(ms), window.__viz.camera().m), s.T * 1000);
        checked++;
        if (!near(m, s.m)) fail(`camera: at ${s.T.toFixed(3)} s, playing gives ${show(s.m)}, a seek ${show(m)}`);
      }
      if (!checked) fail("camera: playing never ran, so play and seek could not be compared");
      console.log(`camera determinism: ${cam.tracks.length - 1} steps by seekStep and by tab, ${checked} moments while playing through ${moves.length} moves against a seek to the same time`);

      // Calm: through the whole story, frame by frame at 60 fps, the picture never moves faster than
      // 2 clear-area short sides a second, and every shot it stops on is held at least 0.8 s.
      const SPEED = 2.0, HOLD = 0.8;
      for (const v of variants.length ? variants : [null]) {
        if (v) await p.evaluate((v) => window.__viz.variant(v), v);
        const c = await p.evaluate(() => window.__viz.camera());
        const total = await p.evaluate(() => Number(document.getElementById("scrub").max));
        const ms = await p.evaluate((total) => {
          const out = [];
          for (let t = 0; t <= total * 1000; t += 1000 / 60) {
            window.__viz.seek(t);
            out.push(window.__viz.camera().m);
          }
          return out;
        }, total);
        let fastest = { v: 0, t: 0 }, still = 0, stillFrom = 0, moving = false, holds = [];
        for (let i = 1; i < ms.length; i++) {
          const t = (i * 1000) / 60 / 1000, sp = moved(ms[i - 1], ms[i], c.clear) * 60;
          if (sp > fastest.v) fastest = { v: sp, t };
          if (sp > 1e-4) {
            if (!moving && i > 1 && stillFrom > 0) holds.push({ from: stillFrom, d: still });
            moving = true;
            still = 0;
          } else {
            if (moving) (stillFrom = t), (moving = false);
            still += 1 / 60;
          }
        }
        const short = holds.filter((h) => h.d < HOLD - 1 / 60 - 1e-9);
        console.log(`camera calm ${v ?? ""}: ${c.tracks.flatMap((t) => t.moves).length} moves, fastest ${fastest.v.toFixed(2)} short sides/s at ${fastest.t.toFixed(2)} s (limit ${SPEED}), shortest hold ${holds.length ? Math.min(...holds.map((h) => h.d)).toFixed(2) : "-"} s (at least ${HOLD})`);
        if (fastest.v > SPEED) fail(`camera ${v}: at ${fastest.t.toFixed(2)} s the picture moves ${fastest.v.toFixed(2)} short sides a second, over ${SPEED}`);
        for (const h of short) fail(`camera ${v}: the shot reached at ${h.from.toFixed(2)} s is held ${h.d.toFixed(2)} s, under ${HOLD}`);
      }
      if (variants.length) await p.evaluate((v) => window.__viz.variant(v), variants[0]);
      // and the eased move a tab click makes, timed frame by frame in the page
      let tabTop = 0;
      for (const { idx, k } of tabSteps) {
        await p.evaluate((k) => window.__viz.seekStep(k - 1), k);
        const fr = await p.evaluate(
          (idx) =>
            new Promise((done) => {
              const out = [];
              document.querySelectorAll(".vz-chapters button")[idx].click();
              const t0 = performance.now();
              const step = (now) => {
                out.push({ t: now, m: window.__viz.camera().m });
                if (now - t0 < 2500 && (window.__viz.camera().blending || now - t0 < 200)) requestAnimationFrame(step);
                else done(out);
              };
              requestAnimationFrame(step);
            }),
          idx,
        );
        let top = 0;
        for (let i = 1; i < fr.length; i++) {
          const dt = (fr[i].t - fr[i - 1].t) / 1000;
          if (dt > 0.004) top = Math.max(top, moved(fr[i - 1].m, fr[i].m, cam.clear) / dt);
        }
        // a frame's clock is coarse, so a tenth over the limit is allowed here
        if (top > SPEED * 1.1) fail(`camera: the move to step ${k} by its tab reaches ${top.toFixed(2)} short sides a second, over ${SPEED}`);
        tabTop = Math.max(tabTop, top);
      }
      console.log(`camera calm by tab: the fastest of ${tabSteps.length} tab moves reaches ${tabTop.toFixed(2)} short sides/s`);
      if (errors.length) fail(`camera: console errors: ${[...new Set(errors)].join(" | ")}`);
    }
    await p.close();
  }
  if (!ONLY_PLAYBACK && !ONLY_CAMERA) await lookChecks();
  // Playback: every frame of the story, for every variant, at 1440 x 900 (skipped in --fast mode).
  if (!ONLY_CAMERA && !ONLY_LOOK && (!FAST || ONLY_PLAYBACK)) {
    // The machine: the same kind of work as a frame of the rig (set a transform on a few hundred <g>
    // holding a <use>, read the layout), timed here, in a blank page of the same browser and size.
    const cal = await browser.newPage();
    await cal.setViewport({ width: 1440, height: 900 });
    await throttle(cal);
    await cal.setContent(`<svg id="s" width="1440" height="900" viewBox="0 0 1440 900"><defs><g id="d">${Array.from({ length: 24 }, (_, i) => `<path d="M${i} 0L${i + 20} 0L${i + 20} 10L${i} 10Z"/>`).join("")}</g></defs></svg>`);
    const medians = [];
    for (let run = 0; run < 3; run++) {
      medians.push(await cal.evaluate(() => {
        const svg = document.getElementById("s"), gs = [];
        for (let i = 0; i < 300; i++) {
          const g = document.createElementNS("http://www.w3.org/2000/svg", "g"), u = document.createElementNS("http://www.w3.org/2000/svg", "use");
          u.setAttribute("href", "#d");
          g.append(u);
          svg.append(g);
          gs.push(g);
        }
        let sink = 0;
        const frame = (f) => {
          for (let i = 0; i < gs.length; i++) gs[i].setAttribute("transform", `matrix(1 0 0 1 ${(i * 4 + f) % 1400} ${(i * 3 + f * 2) % 880})`);
          for (let i = 0; i < 4000; i++) sink += Math.sin(i * 0.01 + f) * Math.cos(i * 0.02 - f); // the model's arithmetic
          document.body.getBoundingClientRect();
        };
        for (let f = 0; f < 30; f++) frame(f); // warm-up
        // batches of 10 frames, so a coarse clock still resolves a fraction of a millisecond
        const batches = [];
        for (let b = 0; b < 20; b++) {
          const a = performance.now();
          for (let f = 0; f < 10; f++) frame(30 + b * 10 + f);
          batches.push((performance.now() - a) / 10);
        }
        batches.sort((x, y) => x - y);
        return batches[batches.length >> 1] + (sink > 1e18 ? 1 : 0);
      }));
    }
    await cal.close();
    const measured = Math.min(...medians);
    const scale = Math.min(MAX_SCALE, Math.max(1, measured / REFERENCE_MS));
    const P95 = 8 * scale, WORST = (1000 / 60) * scale;
    console.log(`playback: reference workload ${measured.toFixed(2)} ms a frame (reference ${REFERENCE_MS.toFixed(2)}), machine is ${(measured / REFERENCE_MS).toFixed(1)}x the reference; limits ${P95.toFixed(1)} ms (95th percentile) and ${WORST.toFixed(1)} ms (any frame outside a step change)${measured / REFERENCE_MS > MAX_SCALE ? `, scale capped at ${MAX_SCALE}` : ""}`);
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await throttle(p);
    await p.evaluateOnNewDocument(fakeAudio);
    await p.goto(url);
    await p.evaluate(() => document.fonts.ready);
    await wait(300);
    const variants = await p.evaluate(() => window.__viz?.variants ?? [...document.querySelectorAll(".vz-whatif button")].map((b) => b.dataset.variant));
    for (const v of variants.length ? variants : [null]) {
      if (v) await p.evaluate((v) => window.__viz.variant(v), v);
      const max = await p.evaluate(() => Number(document.getElementById("scrub").max) * 1000);
      const times = [];
      let worst = { ms: 0, t: 0 };
      // in chunks, so a slow page cannot outlast one call to the browser
      for (let t0 = 0; t0 < max; t0 += 400 * (1000 / 60)) {
        const chunk = await p.evaluate((t0, max, WORST) => {
          const count = document.getElementById("count"), out = [];
          let retries = 12;
          const frame = (t) => {
            const a = performance.now();
            window.__viz.seek(t);
            document.body.getBoundingClientRect();
            return performance.now() - a;
          };
          for (let i = 0, t = t0; i < 400 && t < max; i++, t += 1000 / 60) {
            const before = count.textContent;
            let ms = frame(t);
            const step = count.textContent !== before;
            // a frame over budget: step back and time the same move again, twice; the best time
            // counts (only a few per chunk, so an always-slow page does not take three times as long)
            if (ms > WORST && !step && retries-- > 0) for (let r = 0; r < 2; r++) (frame(t - 1000 / 60), (ms = Math.min(ms, frame(t))));
            out.push({ ms, t, step });
          }
          return out;
        }, t0, max, WORST);
        for (const f of chunk) {
          times.push(f.ms);
          if (!f.step && f.ms > worst.ms) worst = f;
        }
        // clearly over: the 95th percentile of 800 frames or more is already past its limit
        if (times.length >= 800 && [...times].sort((x, y) => x - y)[Math.floor(times.length * 0.95)] > P95) {
          console.log(`${v ?? ""}: over the limit after ${times.length} frames; the rest are not timed`);
          break;
        }
      }
      times.sort((a, b) => a - b);
      const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
      const s = `playback ${v ?? ""}`.trim();
      console.log(`${s}: ${times.length} frames, median ${(times[times.length >> 1] ?? 0).toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, worst outside a step change ${worst.ms.toFixed(1)} ms`);
      if (p95 > P95) fail(`${s}: the 95th-percentile frame takes ${p95.toFixed(1)} ms, over the ${P95.toFixed(1)} ms budget; draw parts once and move them (references/drawing.md, "Isometric machine figures")`);
      if (worst.ms > WORST) fail(`${s}: a frame at ${(worst.t / 1000).toFixed(2)} s takes ${worst.ms.toFixed(1)} ms, longer than ${WORST.toFixed(1)} ms (a frame at 60 fps, on this machine)`);
    }
    await p.close();
  }
} finally {
  await browser.close();
}

if (fails.length) {
  for (const f of [...new Set(fails)]) console.log(f);
  console.log(`drawing: ${fails.length} failure${fails.length > 1 ? "s" : ""}`);
  process.exit(1);
}
console.log(FAST ? "drawing: passed (fast)" : "drawing: passed");
