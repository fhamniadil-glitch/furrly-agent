#!/usr/bin/env node
// Offline headless Chrome QA for compiled declarative visualize.spec/1 lessons.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compileSpecToStudio } from "../src/spec/compile.mjs";
import { evaluateVisualQuality } from "../src/validation/visual-quality.mjs";
import { launch } from "./lib/browser.mjs";

const ROOT = join(import.meta.dirname, "..");
const CASES = [
  { name: "queue-latency", param: { arrival: 95 }, ask: "What does queue do?", expectText: /Buffers requests/i },
  { name: "orbital-escape", param: { massEarth: 5 }, ask: "What are the assumptions?", expectText: /Newtonian gravity/i },
  { name: "compound-growth", param: { returnPct: 10, years: 30 }, ask: "Why did real change?", expectText: /baseline/i },
  { name: "gear-pair", param: { driverTeeth: 12, drivenTeeth: 48 }, ask: "What does driven do?", expectText: /opposite/i },
  { name: "transformer-attention", param: { temperature: 0.25 }, ask: "What should I predict?", expectText: /Temperature/i },
  { name: "pid-control", param: { kp: 10, kd: 0 }, ask: "How does this transfer to a new situation?", expectText: /integral|diverge/i },
  { name: "jet-engine", param: { bypassRatio: 1 }, ask: "What does turbine do?", expectText: /hot gas/i, drawn: { fanShare: 35 }, shown: { fanPushPct: 35 } },
  { name: "heartbeat", param: { heartRate: 150 }, ask: "What does pacemaker do?", expectText: /beat/i, drawn: { beatsPerMin: 150, fullMl: 78.3 }, shown: { outputL: 6.3 } },
  { name: "sound", param: { pitchHz: 220, distanceM: 4 }, ask: "What does eardrum do?", expectText: /thin skin/i, drawn: { pitchHz: 220, distanceM: 4, airSpeed: 343 }, shown: { wavelengthM: 1.56, heardDb: 48 } },
  { name: "black-hole", param: { massSuns: 5, clockR: 1.5 }, ask: "What does explorer do?", expectText: /feet first/i, drawn: { massSuns: 5, clockR: 1.5, gasPct: 100 }, shown: { radiusKm: 14.75, farHours: 1.73 } },
  { name: "electricity", param: { cells: 4, bulbOhm: 20 }, ask: "What does switch do?", expectText: /gap in the loop/i, drawn: { cells: 4, currentA: 0.3 }, shown: { batteryV: 6, currentA: 0.3, bulbW: 1.8 } },
  { name: "zipper", param: { closedMm: 30, wallDeg: 14 }, ask: "What does wedge do?", expectText: /splits the two rows/i, drawn: { closedMm: 30, wallDeg: 14 }, shown: { rowPushN: 10, channelMm: 11 } },
  { name: "attention", param: { sharp: 1 }, ask: "What does pond do?", expectText: /drawn in blue/i, drawn: { dogPct: 58.3 }, shown: { dogPct: 58.3, pondPct: 21.4 } },
  { name: "cache", param: { items: 6, places: 4 }, ask: "What does chip do?", expectText: /waits for each answer/i, drawn: { items: 6, hitPct: 0 }, shown: { hitPct: 0, avgNs: 80 }, stillPreset: "off" },
  { name: "inflation", param: { growth: 6, years: 12 }, ask: "What does the stall do?", expectText: /bread this small town bakes/i, drawn: { growth: 6, years: 12 }, shown: { priceShown: 2.01, buys: 9.9 } },
  { name: "web-request", param: { distance: 6000, asks: 2 }, ask: "What does the server do?", expectText: /page/i, drawn: { pathKm: 6000, totalMs: 380 }, shown: { rttMs: 60, trips: 4, totalMs: 380 } },
];

// Runs in Chrome after the authored camera and challenge have settled.
function guidedLayoutIssues() {
  const issues = [];
  const card = document.getElementById("sd-learn-card");
  const guide = card.getBoundingClientRect();
  // A full-stage diagram is both scene and plot. Measure the ink it draws.
  const diagram = document.querySelector(".sd-stage > [data-visual] .ec-world")?.getBoundingClientRect();
  const scene = diagram ?? document.getElementById("studio-canvas").__studioStage.getSubjectBounds();
  const hits = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
  const outside = r => r.left < 0 || r.top < 0 || r.bottom > innerHeight || r.right > innerWidth;
  if (!guide.width || outside(guide) || card.scrollHeight > card.clientHeight || card.scrollWidth > card.clientWidth) {
    issues.push("clipped guide");
  }
  if (outside(scene) || hits(guide, scene)) issues.push("obstructed scene");
  // Views such as mesh and orbit have no separate plot.
  const plot = diagram ?? document.querySelector("[data-plot]")?.getBoundingClientRect();
  if (plot && (!plot.width || outside(plot) || hits(guide, plot) || (!diagram && hits(scene, plot)))) issues.push("obstructed plot");
  for (const label of document.querySelectorAll(".sd-control-label, .sd-control-val")) {
    if (label.offsetHeight > 1.5 * parseFloat(getComputedStyle(label).lineHeight) || label.scrollWidth > label.clientWidth + 1) {
      issues.push("wrapped or clipped Tune text " + label.textContent);
    }
  }
  const peers = ".sd-brand,.sd-steps,.sd-right,.sd-challenge,.sd-tune,.sd-dock,.sd-subtitle-wrap,.sd-callout-chip";
  for (const node of document.querySelectorAll(peers)) {
    if (!node.getClientRects().length || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const rect = node.getBoundingClientRect();
    // Labels may point into a full-stage diagram. They may not cover its text.
    const covered = diagram ? [...document.querySelectorAll(".ec-world text")].some(t => hits(t.getBoundingClientRect(), rect))
      : hits(scene, rect) || (plot && hits(plot, rect));
    if (hits(guide, rect) || covered) issues.push(node.id || node.className);
  }
  return issues;
}

async function checkGuidedLayouts(page, spec, stageCount) {
  const issues = [];
  for (const [width, height] of [[1440, 900], [1280, 800], [1280, 720], [1100, 760]]) {
    await page.setViewport({ width, height });
    for (let step = 0; step < spec.steps.length; step++) {
      await page.evaluate(index => {
        window.__studio.seekStep(index);
        window.__studio.learning.toggle(true);
        window.__studio.learning.goTo(window.__studio.learning.state().stageCount - 1);
        document.querySelector(".sd-learn-next").click(); // Restart clears both choices.
        window.__studio.seekStep(index);
      }, step);
      const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        window.__studio.settle(36, 0.08);
        resolve();
      }))));
      await settle();
      for (let i = 0; i < stageCount; i++) {
        const stage = await page.evaluate(index => {
          window.__studio.learning.goTo(index);
          return window.__studio.learning.state().stageId;
        }, i);
        // The model has to be in the state the guide is talking about, even right after a comparison.
        const wrong = await page.evaluate(stage => {
          const want = STUDIO_SPEC.guidedMoves?.[stage]?.params, now = window.__studio.state().params;
          return Object.keys(want ?? {}).filter(id => want[id] !== now[id] && !(STUDIO_CONFIG.controls.find(c => c.id === id)?.hidden && STUDIO_SPEC.steps.some(s => id in (s.sim ?? {}))));
        }, stage);
        if (wrong.length) issues.push(`step ${step + 1} ${stage} starts with the wrong ${wrong.join(", ")}`);
        const choice = spec.learningLoop[stage + "Choice"];
        for (const option of choice ? [null, (choice.correctIndex + 1) % choice.options.length, choice.correctIndex] : [null]) {
          if (option !== null) {
            await page.click(`#sd-learn-card .sd-learn-opt[data-option="${option}"]`);
            assert.equal(await page.$eval(".sd-learn-feedback", n => n.dataset.outcome), option === choice.correctIndex ? "correct" : "wrong");
          }
          let problems = await page.evaluate(guidedLayoutIssues);
          if (problems.length) {
            // The camera may still be reframing. Judge the view it comes to rest on.
            await settle();
            problems = await page.evaluate(guidedLayoutIssues);
          }
          if (problems.length) issues.push(`${width}x${height} step ${step + 1} ${stage} (${option}): ${problems.join(", ")}`);
        }
      }
    }
  }
  return issues;
}

// Guides an author is working on, plus the views that no shipped guide uses.
async function checkGuide(browser, spec, html) {
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.setOfflineMode(true);
  // A turning part's bounding box is wider than the part. Measure it at rest.
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(pathToFileURL(html).href);
  await page.waitForSelector("[data-visual]");
  await page.evaluate(() => window.__studio.setMode("studio"));
  const { stageCount } = await page.evaluate(() => window.__studio.learning.state());
  const issues = await checkGuidedLayouts(page, spec, stageCount);
  await page.close();
  assert.deepEqual([...errors, ...issues], [], spec.id + " guide");
}

// --part 2/8 checks every eighth lesson, so CI can share the list between machines.
const args = process.argv.slice(2);
const partAt = args.indexOf("--part");
const [part, parts] = partAt < 0 ? [1, 1] : args.splice(partAt, 2)[1]?.split("/").map(Number) ?? [];
assert.ok(Number.isInteger(part) && Number.isInteger(parts) && part >= 1 && part <= parts && parts <= CASES.length,
  "--part needs a value such as 2/8, up to " + CASES.length + " parts");
const own = args;
const cases = own.length ? [] : CASES.filter((_, i) => i % parts === part - 1);
let browser;
const tmp = mkdtempSync(join(tmpdir(), "vz-check-spec-"));
try {
  browser = await launch({ webgl: true });
  for (const file of own) {
    const spec = JSON.parse(readFileSync(file, "utf8"));
    assert.ok(spec.learningLoop, file + " has no learningLoop");
    const html = join(tmp, "own.html");
    const scenePath = spec.visual?.view === "scene" ? file.replace(/\.spec\.json$/, ".scene.mjs") : null;
    writeFileSync(html, compileSpecToStudio(spec, { strictVisual: true, scenePath }));
    await checkGuide(browser, spec, html);
    console.log("spec: passed · " + spec.id + " guide is clear at four laptop sizes");
  }
  for (const c of cases) {
    const spec = JSON.parse(readFileSync(join(ROOT, "examples/specs", c.name + ".spec.json"), "utf8"));
    const htmlPath = join(tmp, c.name + ".html");
    const scenePath = c.drawn ? join(ROOT, "examples/specs", c.name + ".scene.mjs") : null;
    writeFileSync(htmlPath, compileSpecToStudio(spec, { strictVisual: true, scenePath }));
    const url = pathToFileURL(htmlPath).href;

    const page = await browser.newPage();
    const errors = [];
    page.setDefaultTimeout(process.env.CI ? 30000 : 8000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    page.on("request", r => {
      if (!r.url().startsWith(url) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) {
        errors.push("Unexpected network request: " + r.url());
      }
    });
    await page.setOfflineMode(true);
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(url);
    await page.waitForSelector('[data-spec-build="strict"]', {visible:true});
    assert.equal(await page.$eval('[data-spec-build="strict"]', el => el.textContent), "Review pending");
    await page.waitForSelector("[data-visual]");
    const inspect = () => page.evaluate(() => {
      const studio = window.__studio;
      studio.settle(18, 0.08);
      const { engineKind, registeredIds, runtimeIssues } = studio.diagnostics();
      const { params, sim } = studio.state();
      const canvas = [...document.querySelectorAll("canvas")].find(el => el.__studioVisual);
      return { engineKind, registeredIds, runtimeIssues, params, sim, visual: canvas.__studioVisual() };
    });
    const start = await inspect();
    assert.equal(start.engineKind, c.name === "compound-growth" ? "C" : "A");
    assert.deepEqual(start.runtimeIssues, []);
    assert.deepEqual(start.registeredIds.sort(), spec.entities.map(e => e.id).sort());
    assert.equal(await page.$$eval(".spec-entity", els => els.length), 0);

    // Pin baseline, mutate parameter, verify live Compare delta + Follow-Up Reasoning answer
    await page.click("#sd-session-btn");
    await page.waitForSelector("#sd-session[open]");
    await page.evaluate(patch => {
      const sess = window.__studio.session;
      sess.edit({ op: "set_baseline", label: "Start" });
      sess.edit({ op: "set_view", params: patch });
    }, c.param);
    await page.waitForSelector("#sd-session .sd-sess-changed");

    const changed = await inspect();
    const v = changed.visual;
    for (const [key, value] of Object.entries(c.param)) assert.equal(changed.params[key], value);
    if (c.name === "gear-pair") {
      assert.equal(v.driverTeeth, 12);
      assert.equal(v.drivenTeeth, 48);
      assert.equal(v.outputRpm, -v.inputRpm / 4);
      assert.equal(v.outputTorqueNm, changed.params.inputTorqueNm * 4);
      assert.notEqual(v.driverAngle, (await inspect()).visual.driverAngle);
    } else if (c.name === "queue-latency") {
      assert.equal(v.arrival, 95);
      assert.equal(v.waitMs, 190);
      assert.equal(v.arrived, v.waiting + Number(v.busy) + v.completed);
    } else if (c.name === "orbital-escape") {
      assert.ok(Math.abs(v.escapeKmS - Math.SQRT2 * v.orbitKmS) < 0.008);
      assert.ok(v.escapeKmS > start.visual.escapeKmS);
      assert.ok(Math.abs(Math.hypot(...v.circular) - 1) < 1e-8);
    } else if (c.name === "transformer-attention") {
      assert.ok(v.peakWeight > start.visual.peakWeight);
      assert.ok(v.entropy < start.visual.entropy);
      assert.ok(Math.abs(v.weights.reduce((a, b) => a + b, 0) - 1) <= 0.03);
    } else if (c.drawn) {
      // The picture is drawn from the same numbers the reader sees.
      for (const id of spec.visual.scene.reads) assert.equal(v.state[id], changed.sim[id], c.name + " drew a different " + id);
      for (const [id, value] of Object.entries(c.drawn)) assert.equal(v.state[id], value, c.name + " " + id);
      for (const [id, value] of Object.entries(c.shown)) assert.equal(changed.sim[id], value, c.name + " " + id);
    } else if (c.name === "pid-control") {
      assert.ok(v.overshootPct > start.visual.overshootPct);
      assert.equal(changed.sim.settlingS, null);
      assert.equal(v.overshootPct, changed.sim.overshootPct);
      assert.equal(v.steadyError, changed.sim.steadyError);
    } else {
      assert.equal(v.selected.x, 30);
      assert.equal(v.selected.y, changed.sim.nominal);
      assert.equal(v.selected.z, changed.sim.real);
      assert.equal(await page.$$eval("[data-visual=curve] polyline", els => els.length), 2);
    }
    await page.type("#sd-followup-input", c.ask);
    await page.click("#sd-followup-btn");
    await page.waitForSelector("#sd-session .sd-followup-answer");
    const answerText = await page.$eval("#sd-session .sd-followup-answer", n => n.textContent);
    assert.match(answerText, c.expectText, c.name + " unexpected follow-up answer: " + answerText);

    if (c.name === "pid-control") {
      for (const [question, expected] of [
        ["What is the overshoot?", v.overshootPct + "%"],
        ["overshootPct?", v.overshootPct + "%"],
        ["Is the loop stable?", "loop is stable"],
        ["What is Settling?", "Unsettled"],
      ]) {
        await page.type("#sd-followup-input", question);
        await page.click("#sd-followup-btn");
        const answer = await page.$eval(".sd-followup-answer", n => n.textContent);
        assert.ok(answer.includes(expected), question + " → " + answer);
      }
    }

    // Undo restores baseline state cleanly
    await page.evaluate(() => window.__studio.session.undo());
    assert.deepEqual((await inspect()).params, start.params);
    if (c.name === "pid-control") {
      const travel = await page.evaluate(() => {
        const studio = window.__studio;
        studio.session.edit({ op: "set_view", params: { kp: 10, ki: 0, kd: 0, target: 1.5 } });
        const canvas = [...document.querySelectorAll("canvas")].find(el => el.__studioVisual);
        const samples = [];
        for (let i = 0; i < 30; i++) {
          studio.settle(1, 0.08);
          const { position, carriageX } = canvas.__studioVisual();
          if (position > 2) samples.push({ position, carriageX });
        }
        return samples;
      });
      assert.ok(travel.length > 1, "Ringing must carry the carriage beyond 2 m");
      travel.sort((a, b) => a.position - b.position);
      assert.ok(travel.at(-1).carriageX > travel[0].carriageX, "Travel clipped beyond 2 m");
      await page.evaluate(() => window.__studio.session.edit({ op: "set_view", params: { kp: 5, ki: 2, kd: 0, target: 1 } }));
      assert.equal((await inspect()).visual.routhMargin, 0);
      assert.match(await page.$eval("[data-feedback-plot]", n => n.textContent), /MARGINAL .*Routh = 0/);
      await page.evaluate(() => window.__studio.session.edit({ op: "set_view", params: { kp: 1, ki: 4, kd: 1, target: 1 } }));
      await page.type("#sd-followup-input", "What changed?");
      await page.click("#sd-followup-btn");
      assert.match(await page.$eval(".sd-followup-answer", n => n.textContent), /stable.*unstable.*202\.1%/);
      await page.evaluate(() => {
        for (let i = 0; i < 3; i++) window.__studio.session.undo();
      });
      assert.deepEqual((await inspect()).params, start.params);
    }
    if (c.name === "queue-latency") {
      await page.evaluate(() => window.__studio.session.edit({ op: "set_view", params: { arrival: 120 } }));
      const saturated = await inspect();
      assert.equal(saturated.sim.waitMs, null);
      assert.equal(saturated.visual.overloaded, true);
      assert.equal(saturated.visual.waitMs, null);
    }
    await page.evaluate(() => {
      document.querySelector("#sd-session").close();
      window.__studio.setMode("studio");
      window.__studio.toggleControls(true);
      window.__studio.setVariant(STUDIO_CONFIG.variants[1].name);
      window.__studio.seekStep(1);
    });
    await page.waitForFunction(() => !document.body.dataset.inspector);
    // A preset opens the same way whatever was moved before, and never keeps a picture that only one step uses.
    const kept = await page.evaluate(id => {
      const studio = window.__studio, { variants, controls, steps } = STUDIO_CONFIG, [first, ...others] = variants, wrong = [];
      // This compares settings, hundreds of times. Without a graphics card, drawing each one would take minutes.
      const canvas = document.getElementById("studio-canvas");
      canvas.__studioSkipDraw = true;
      const open = (step, name, moved) => {
        studio.setVariant(first.name); studio.seekStep(step);
        if (moved !== undefined) studio.setSim({ [id]: moved });
        studio.setVariant(name);
        return { ...studio.state().params };
      };
      const own = controls.find(x => x.id === id);
      for (let step = 0; step < steps.length; step++) for (const v of others) {
        const clean = open(step, v.name);
        for (const moved of [own.min, own.max]) if (JSON.stringify(open(step, v.name, moved)) !== JSON.stringify(clean)) wrong.push(`${v.name} on step ${step + 1} after ${id} ${moved}`);
        // The next step shows what its words say, not the answer the reader just left.
        if (STUDIO_SPEC.whatIfs || STUDIO_SPEC.comparisons) {
          const next = (step + 1) % steps.length;
          open(step, v.name); studio.seekStep(next);
          const left = JSON.stringify(studio.state().params);
          studio.setVariant(first.name); studio.seekStep(step); studio.seekStep(next);
          if (left !== JSON.stringify(studio.state().params)) wrong.push(`${v.name} on step ${step + 1} stays on after moving to step ${next + 1}`);
        }
        for (const [k, value] of Object.entries(v.defaults)) if ((value !== first.defaults[k] || controls.find(x => x.id === k)?.hidden) && clean[k] !== value) wrong.push(`${v.name} on step ${step + 1}: ${k} is ${clean[k]}, not ${value}`);
      }
      canvas.__studioSkipDraw = false;
      studio.setVariant(others[0].name); studio.seekStep(1);
      return wrong;
    }, spec.visual.experiment.control);
    assert.deepEqual(kept, [], c.name + " presets must open as written");
    const preset = await inspect();
    assert.deepEqual(preset.runtimeIssues, []);
    // An answer ends with its step. In a lesson without answers, the chosen model stays.
    const answers = Boolean(spec.whatIfs || spec.comparisons), stays = spec.variants[answers ? 0 : 1];
    for (const [id, value] of Object.entries({ ...stays.defaults, ...(answers ? spec.steps[1].sim : {}) })) {
      assert.equal(preset.params[id], value, c.name + (answers ? " kept an answer" : " lost its preset") + " on step transition");
    }
    const { control, observe } = spec.visual.experiment;
    const input = await page.$('input[data-control="' + control + '"]');
    // A step may hide sliders it does not use. Try the experiment on the first step that shows it.
    const shows = () => page.$eval('input[data-control="' + control + '"]', n => n.getClientRects().length > 0);
    for (let step = 2; !(await shows()); step++) {
      assert.ok(step < spec.steps.length, c.name + " never shows its experiment");
      await page.evaluate(n => window.__studio.seekStep(n), step);
    }
    // An answer ended with its step above, so ask it again on this one.
    if (c.stillPreset) await page.evaluate(() => window.__studio.setVariant(STUDIO_CONFIG.variants[1].name));
    await input.focus();
    await page.keyboard.press("Home");
    let minimum = await inspect();
    await page.keyboard.press("End");
    let maximum = await inspect();
    if (c.stillPreset) {
      // The second preset switches off the very thing the slider acts on. It must change nothing there, and work elsewhere.
      assert.equal(minimum.params[c.stillPreset], 1);
      assert.equal(minimum.sim[observe], maximum.sim[observe], c.name + " experiment should be still");
      await page.evaluate(() => window.__studio.setVariant(STUDIO_CONFIG.variants[0].name));
      await input.focus();
      await page.keyboard.press("Home");
      minimum = await inspect();
      await page.keyboard.press("End");
      maximum = await inspect();
    }
    assert.notEqual(minimum.params[control], maximum.params[control]);
    assert.notEqual(minimum.sim[observe], maximum.sim[observe], c.name + " experiment is inert");
    assert.notDeepEqual(minimum.visual, maximum.visual);
    if (c.name === "compound-growth") {
      const { left, right, top, bottom, selected, samples } = maximum.visual;
      // Target a sample center. The midpoint can lie on a rounding boundary
      // between pointermove (fractional pixels) and click (integer pixels).
      const origin = await page.$eval('[data-visual="curve"]', n => n.getBoundingClientRect().toJSON());
      const x = Math.round(origin.left + left + (right - left) * Math.floor(samples / 2) / (samples - 1));
      const y = Math.round(origin.top + (top + bottom) / 2);
      await page.mouse.move(x, y);
      const hover = (await inspect()).visual;
      assert.deepEqual(hover.selected, selected);
      assert.ok(hover.preview && hover.preview.x !== selected.x);
      await page.mouse.click(x, y);
      assert.deepEqual((await inspect()).visual.selected, hover.preview);
    }
    // Verify Studio active learning loop when learningLoop is authored, and measure real UI overlaps
    let overlapsDetected = 0;
    if (spec.learningLoop) {
      const learnStart = await page.evaluate(() => window.__studio.learning?.state());
      assert.equal(learnStart?.visible, true, c.name + " learning loop should be visible in Studio mode");
      if (spec.learningLoop.predictChoice) {
        await page.evaluate(() => window.__studio.learning.goTo(1));
        await page.waitForSelector('#sd-learn-card[data-stage="predict"]');
        const { whyNot, correctIndex } = spec.learningLoop.predictChoice;
        if (whyNot) {
          // A wrong answer runs on the model, gets its own reason, and can be undone.
          const wrong = (correctIndex + 1) % whyNot.length, before = (await inspect()).params;
          await page.click(`#sd-learn-card .sd-learn-opt[data-option="${wrong}"]`);
          const after = (await inspect()).params;
          assert.notDeepEqual(after, before, c.name + " did not run the prediction");
          assert.ok((await page.$eval("#sd-learn-card .sd-learn-feedback", n => n.textContent)).includes(whyNot[wrong]));
          await page.evaluate(() => window.__studio.session.undo());
          assert.deepEqual((await inspect()).params, before);
          await page.evaluate(() => window.__studio.session.redo());
          assert.deepEqual((await inspect()).params, after);
        }
        await page.click(`#sd-learn-card .sd-learn-opt[data-option="${spec.learningLoop.predictChoice.correctIndex}"]`);
        const outcome = await page.$eval("#sd-learn-card .sd-learn-feedback", n => n.dataset.outcome);
        assert.equal(outcome, "correct", c.name + " predict choice feedback failed");
      }
      await page.evaluate(() => window.__studio.learning.goTo(2));
      await page.waitForSelector('#sd-learn-card[data-stage="manipulate"]');
      const guidedInput = await page.$('input[data-control="' + control + '"]');
      await guidedInput.focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowLeft");
      const afterManip = await page.evaluate(() => window.__studio.learning.state());
      assert.equal(afterManip.manipulated, true, c.name + " learning loop did not observe live manipulation");
      if (spec.learningLoop.transferChoice) {
        await page.evaluate(() => window.__studio.learning.goTo(5));
        await page.waitForSelector('#sd-learn-card[data-stage="transfer"]');
        await page.click(`#sd-learn-card .sd-learn-opt[data-option="${spec.learningLoop.transferChoice.correctIndex}"]`);
        const tOut = await page.$eval("#sd-learn-card .sd-learn-feedback", n => n.dataset.outcome);
        assert.equal(tOut, "correct", c.name + " transfer choice feedback failed");
      }
      // Restore and change the model without using Tune or clicking a preset.
      await page.evaluate(() => window.__studio.learning.goTo(2));
      for (const operation of ["edit", "undo", "redo", "step"]) {
        await page.evaluate(op => {
          const studio = window.__studio;
          if (op === "edit") studio.session.edit({ op: "set_view", params: STUDIO_CONFIG.variants[0].defaults });
          else if (op === "step") studio.seekStep(0);
          else studio.session[op]();
        }, operation);
        const [chips, expected] = await page.evaluate(() => [
          Array.from(document.querySelectorAll(".sd-learn-metric"), n => n.textContent),
          window.__studio.state().telemetry.slice(0, 4).map(t => t.label + ": " + t.value),
        ]);
        assert.deepEqual(chips, expected, c.name + " stale learning metrics after " + operation);
      }
      // Opened on another experiment, the guide says that its words start elsewhere, until the reader asks for that start.
      if (spec.learningLoop.predictChoice) {
        const guide = () => page.evaluate(() => {
          return { start: document.querySelector(".sd-learn-start")?.textContent ?? "", chips: document.querySelectorAll(".sd-learn-metric").length };
        });
        await page.evaluate(i => { window.__studio.learning.goTo(0); window.__studio.seekStep(i); }, spec.steps.length - 1);
        const met = await guide();
        assert.ok(met.start ? !met.chips : met.chips, c.name + " showed readouts beside words about another experiment");
        if (met.start) {
          assert.match(met.start, /set differently right now/);
          await page.click(".sd-learn-show");
          const shown = await guide();
          assert.ok(!shown.start && shown.chips, c.name + " did not return to the guide's own start");
        }
      }
      const issues = await checkGuidedLayouts(page, spec, learnStart.stageCount);
      overlapsDetected = issues.length;
      assert.deepEqual(issues, [], c.name + " guided layout");
    }

    // Post-build quality gate grounded in actual live browser observations (never fabricates human grades)
    const postQuality = evaluateVisualQuality(spec, {
      runtimeIssues: [...start.runtimeIssues, ...changed.runtimeIssues, ...preset.runtimeIssues],
      registeredIds: start.registeredIds,
      experimentObservedChange: minimum.sim[observe] !== maximum.sim[observe],
      overlapsDetected,
    });
    assert.equal(postQuality.ok, true, c.name + " post-build quality blockers: " + JSON.stringify(postQuality.blockers));
    assert.equal(postQuality.humanReviewComplete, false);
    assert.equal(postQuality.humanRubric.totalScore, null);
    assert.deepEqual(errors, [], c.name + " errors: " + errors.join("; "));
    await page.close();
  }
  // The guide must stay clear of every built-in view, and of the longest axis labels.
  const guide = JSON.parse(readFileSync(join(ROOT, "examples/specs/queue-latency.spec.json"), "utf8")).learningLoop;
  for (const name of own.length || part > 1 ? [] : ["gear-pair", "orbital-escape", "compound-growth"]) {
    const spec = JSON.parse(readFileSync(join(ROOT, "examples/specs", name + ".spec.json"), "utf8"));
    if (name === "compound-growth") {
      for (const p of spec.parameters) if (p.id !== "inflationPct") p.default = p.max;
      spec.variants = spec.variants.map(v => ({ ...v, defaults: Object.fromEntries(spec.parameters.map(p => [p.id, p.default])) }));
    }
    spec.id += "-guide-layout";
    spec.learningLoop = guide;
    delete spec.learningChecks;
    const html = join(tmp, spec.id + ".html");
    writeFileSync(html, compileSpecToStudio(spec));
    await checkGuide(browser, spec, html);
  }
  if (!own.length) console.log(`spec: passed · ${cases.length} of ${CASES.length} declarative specs compiled (${cases.map(c => c.name).join(", ")}), live expression models, Compare deltas, Follow-Up Q&A and undo verified offline`);
} finally {
  try { await browser?.close(); } finally { rmSync(tmp, { recursive: true, force: true }); }
}
