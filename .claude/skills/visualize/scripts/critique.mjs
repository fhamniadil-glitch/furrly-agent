#!/usr/bin/env node
// Look at your own lesson before anyone else does, fix its weakest picture, look again.
//   node scripts/critique.mjs look <lesson.html> --out <folder>
//   node scripts/critique.mjs judge <folder>
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { extractStudioConfigFromHtml } from "../src/contracts/embedded.mjs";
import { blankNotes, findings, noteProblems, verdict } from "../src/review/critique.mjs";
import { labelStates, staleLabels } from "../src/review/labels.mjs";
import { launch } from "./lib/browser.mjs";

const ROOT = join(import.meta.dirname, "..");
const USAGE = "node scripts/critique.mjs look <lesson.html> --out <folder>\nnode scripts/critique.mjs judge <folder>";
const read = file => JSON.parse(readFileSync(file, "utf8"));
const roundsIn = out => existsSync(out) ? readdirSync(out).filter(n => /^round-\d+$/.test(n)).sort().map(n => join(out, n)) : [];

// Runs in the page: labels in the way, text cut off, and how much room the subject gets.
function measure() {
  const seen = n => n.getClientRects().length && n.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const name = n => (n.textContent.trim() || n.getAttribute("aria-label") || n.className).replace(/\s+/g, " ").slice(0, 40);
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
  const chips = [...document.querySelectorAll(".sd-callout-chip")].filter(seen);
  const chrome = [...document.querySelectorAll(".sd-title,.sd-steps,.sd-modes,.sd-utils,.sd-telemetry,.sd-depth,.sd-challenge,.sd-causes,.sd-tune,.sd-dock,.sd-subtitle[data-collapsed=false],#sd-learn-card")].filter(seen);
  const covered = [], controls = chrome.map(n => { const { left, top, width, height } = n.getBoundingClientRect(); return [name(n), left, top, width, height]; });
  const pairs = [...chips.map((c, i) => [c, [...chips.slice(i + 1), ...chrome]]), ...chrome.map((c, i) => [c, chrome.slice(i + 1)])];
  for (const [a, others] of pairs) for (const b of others) if (!a.contains(b) && !b.contains(a) && hit(a.getBoundingClientRect(), b.getBoundingClientRect())) covered.push([name(a), name(b)]);
  const clipped = [...chips, ...document.querySelectorAll(".sd-challenge-prompt,.sd-control-label,.sd-causes p,.sd-causes td,.ec-world text")].filter(seen)
    .filter(n => { const r = n.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || (n.scrollWidth > n.clientWidth + 2 && getComputedStyle(n).overflow !== "visible"); }).map(name);
  // A slider name or value squeezed onto three lines or more.
  for (const n of document.querySelectorAll(".sd-control-label,.sd-control-val")) {
    if (seen(n) && n.getBoundingClientRect().height > 2.6 * (parseFloat(getComputedStyle(n).lineHeight) || 16)) clipped.push(name(n));
  }
  const world = document.querySelector(".ec-world")?.getBoundingClientRect() ?? document.getElementById("studio-canvas")?.__studioStage?.getSubjectBounds?.();
  const side = (a, b, size) => Math.max(0, Math.min(b, size) - Math.max(a, 0));
  const share = world ? side(world.left, world.right, innerWidth) * side(world.top, world.bottom, innerHeight) / (innerWidth * innerHeight) : 1;
  const words = (document.getElementById("sd-subtitle-text")?.textContent ?? "").split(/\s+/).filter(Boolean).length;
  const text = selector => [...document.querySelectorAll(selector)].filter(seen).map(n => n.innerText.replace(/\s+/g, " ").trim()).filter(Boolean).join(" · ");
  const says = [document.getElementById("sd-subtitle-text")?.textContent.trim(), text(".sd-causes"), text(".sd-callout-chip"), text(".sd-telemetry")].filter(Boolean).join(" | ").slice(0, 900);
  const pointed = window.__studio.state().callouts.map(c => [c.label, c.ax, c.ay]);
  return { controls, says, pointed, covered: covered.slice(0, 6), clipped: [...new Set(clipped)].slice(0, 6), share, words, labels: chips.length + document.querySelectorAll(".ec-world text").length };
}

// Runs in a blank page: the share of pixels that differ between two sets of frames, each averaged.
async function difference(a, b) {
  const [W, H] = [320, 200], mean = async frames => {
    const sum = new Float32Array(W * H * 4);
    for (const data of frames) {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const c = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true });
      c.drawImage(image, 0, 0, W, H);
      c.getImageData(0, 0, W, H).data.forEach((v, i) => { sum[i] += v / frames.length; });
    }
    return sum;
  };
  const [x, y] = [await mean(a), await mean(b)];
  let changed = 0;
  for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 14) changed++;
  return changed / (W * H);
}

// Runs in a blank page: which controls have the model showing through behind them.
async function behind([data, controls]) {
  const image = new Image();
  image.src = "data:image/png;base64," + data;
  await image.decode();
  const c = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true });
  c.drawImage(image, 0, 0);
  const k = image.width / 1280, plain = c.getImageData(2, 2, 1, 1).data;
  return controls.filter(([, left, top, width, height]) => {
    const box = [left, top, width, height].map(v => Math.round(v * k));
    if (box[2] < 1 || box[3] < 1) return false;
    const { data } = c.getImageData(...box);
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.max(...[0, 1, 2].map(j => Math.abs(data[i + j] - plain[j]))) > 40) ink++;
    return ink / (data.length / 4) > 0.04;
  }).map(([name]) => name);
}

// Runs in a blank page: whether a picture holds nothing but its background.
async function empty(data) {
  const image = new Image();
  image.src = "data:image/png;base64," + data;
  await image.decode();
  const c = new OffscreenCanvas(64, 40).getContext("2d");
  c.drawImage(image, 0, 0, 64, 40);
  const { data: p } = c.getImageData(0, 0, 64, 40);
  for (let i = 4; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - p[i - 4]), Math.abs(p[i + 1] - p[i - 3]), Math.abs(p[i + 2] - p[i - 2])) > 12) return false;
  return true;
}

// Runs in a blank page: which labels point at a spot where nothing is drawn.
async function pointless([data, pointed]) {
  const image = new Image();
  image.src = "data:image/png;base64," + data;
  await image.decode();
  const c = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true });
  c.drawImage(image, 0, 0);
  const k = image.width / 1280, r = Math.round(16 * k), plain = c.getImageData(2, 2, 1, 1).data;
  return pointed.filter(([, x, y]) => {
    const { data } = c.getImageData(Math.round(x * k) - r, Math.round(y * k) - r, 2 * r + 1, 2 * r + 1);
    const low = [255, 255, 255], high = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]) for (const j of [0, 1, 2]) { low[j] = Math.min(low[j], data[i + j]); high[j] = Math.max(high[j], data[i + j]); }
    return [0, 1, 2].every(j => high[j] - low[j] < 7 && Math.abs(low[j] - plain[j]) < 30);
  }).map(([label]) => label);
}

// Runs before the lesson does: while the clock is held, only settle moves the picture on.
function clock(held) {
  const real = window.requestAnimationFrame.bind(window), waiting = [];
  window.critiqueHold = Boolean(held);
  window.requestAnimationFrame = run => window.critiqueHold ? waiting.push(run) : real(run);
  window.critiqueNext = real;
  window.critiqueRelease = () => { window.critiqueHold = false; waiting.splice(0).forEach(run => real(run)); };
}

async function look(html, out) {
  const earlier = roundsIn(out);
  const last = earlier.at(-1);
  if (last) {
    const problems = noteProblems(read(join(last, "notes.json")), read(join(last, "facts.json")));
    if (problems.length) throw Error(`Finish ${join(last, "notes.json")} first.\n` + problems.join("\n"));
  }
  const dir = join(out, "round-" + (earlier.length + 1));
  mkdirSync(dir, { recursive: true });
  const config = extractStudioConfigFromHtml(readFileSync(html, "utf8"));
  const errors = [], browsers = await Promise.all([launch({ webgl: true }), launch({ webgl: true }), launch(), launch({ webgl: true })]);
  // Chrome pauses background tabs, so each page has a browser of its own.
  const blank = await browsers[2].newPage();
  const ready = () => window.__studio && document.getElementById("studio-canvas");
  const open = async (browser, prepare, held) => {
    const page = await browser.newPage();
    if (prepare) await page.evaluateOnNewDocument(prepare, held);
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(pathToFileURL(html).href);
    await page.waitForFunction(ready, { timeout: 30_000 });
    // Pictures need no voice, and an answer read aloud takes far longer to finish.
    await page.evaluate(() => { if (window.__studio.state().soundOn) document.getElementById("sd-sound-btn").click(); });
    return page;
  };
  // With its clock held, a page draws only when told to, and a browser may show a drawing it has already cleared.
  // So draw on a real frame, and draw again if nothing is there.
  const still = async page => {
    for (let go = 1; ; go++) {
      await page.evaluate(() => new Promise(done => window.critiqueNext(() => { window.__studio.settle(1, 0.01); window.critiqueNext(done); })));
      const data = await page.screenshot(small);
      if (go === 6 || !await blank.evaluate(empty, data)) return data;
    }
  };
  // The player holds the whole spec, with what the voice moves. The page settings hold a shorter copy.
  const withSpec = async page => { config.spec = await page.evaluate(() => globalThis.STUDIO_SPEC ?? null) ?? config.spec; };
  const settle = (page, frames = 60) => page.evaluate(async n => { window.__studio.settle(n, 0.08); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); }, frames);
  const bare = (page, on) => page.evaluate(hide => {
    document.getElementById("critique-bare")?.remove();
    if (hide) document.head.append(Object.assign(document.createElement("style"), { id: "critique-bare", textContent: "body > :not(.sd-stage) { visibility: hidden !important; } body > :not(.sd-stage) * { visibility: hidden !important; }" }));
  }, on);
  const name = id => config.controls.find(c => c.id === id)?.label ?? id;
  const small = { clip: { x: 0, y: 0, width: 1280, height: 800, scale: 0.3 }, encoding: "base64" };
  try {
    const [{ pictures, stale }, { controls, sliders }, films] = await Promise.all([shootPictures(), tryControls(), filmStrips()]);
    const strips = [...sliders, ...films];
    for (const p of pictures) delete p.settings;
    const facts = { lesson: config.title, ...(config.drawing ? { drawing: config.drawing } : {}), round: earlier.length + 1, pictures, controls, stale, strips, errors: [...new Set(errors)].slice(0, 5) };
    facts.findings = findings(facts);
    const base64 = file => readFileSync(file).toString("base64");
    if (last) {
      const target = read(join(last, "notes.json")).weakest, was = join(last, target + ".png"), now = join(dir, target + ".png");
      if (existsSync(was) && existsSync(now)) {
        facts.changed = await blank.evaluate(difference, [base64(was)], [base64(now)]);
        await sheet(blank, [[target + ", before", was], [target + ", now", now]], join(dir, "before-after.png"));
      }
    }
    const reference = join(ROOT, "gallery/previews", (config.engine === "C" || !config.engine && /ec-world/.test(readFileSync(html, "utf8")) ? "multiagent-orchestration" : "turbofan-studio") + ".webp");
    const tiles = [["The bar: a published lesson", reference], ...pictures.map(p => [p.id + "  ·  " + p.about, join(dir, p.id + ".png")])];
    const sheets = [];
    for (let i = 0; i < tiles.length; i += 6) { sheets.push(join(dir, `sheet-${sheets.length + 1}.png`)); await sheet(blank, tiles.slice(i, i + 6), sheets.at(-1)); }
    writeFileSync(join(dir, "facts.json"), JSON.stringify(facts, null, 2));
    writeFileSync(join(dir, "notes.json"), JSON.stringify(blankNotes(pictures, strips), null, 2));
    console.log(`Look at ${sheets.length} sheets${strips.map(s => ", " + s.id + ".png").join("")}${last ? " and before-after.png" : ""} in ${dir}\n` +
      (facts.findings.map(f => `${f.level === "fix" ? "Fix " : "Look"}  ${f.id}  ${f.text}`).join("\n") || "Nothing measurable is wrong. The rest is up to you.") +
      `\n\nFill in ${join(dir, "notes.json")}. For each picture: what a newcomer would see in it, whether that matches the words beside says, its weakest part, and a score.\n` +
      (strips.length ? (strips[0].id === "sliders" ? "Each row of sliders.png is one slider at six settings, so a fault between its ends shows. Compare what you can count or measure with the number.\n" : "") +
        "Each row of the other strips runs from left to right in time. Follow one part along it. Nothing may vanish, appear from nowhere, jump, or pass through something solid.\n" : "") +
      "5 is as clear and well made as the published lesson. 4 is good. 3 needs work. 2 confuses or contradicts its words. 1 shows nothing useful.\n" +
      "Name the weakest picture and the change you will make. Then run: node scripts/critique.mjs judge " + out);
  } finally { await Promise.all(browsers.map(b => b.close())); }

  async function shootPictures() {
    const page = await open(browsers[0]), list = [];
    await withSpec(page);
    const own = config.themeDefault === "dark" ? "dark" : "light", other = own === "dark" ? "light" : "dark";
    const spec = config.spec ?? {}, first = config.variants[0].name, steps = config.steps;
    let before = null;
    async function take(id, about, set, { step = null, moves = false, size = [1280, 800] } = {}) {
      await page.setViewport({ width: size[0], height: size[1] });
      await page.evaluate(set.run, ...(set.args ?? []));
      await settle(page);
      if (set.wait) await page.waitForFunction(set.wait, { timeout: 12_000 });
      // Labels and words fade in on the page's own clock.
      await new Promise(done => setTimeout(done, 500));
      const facts = await page.evaluate(measure);
      await page.screenshot({ path: join(dir, id + ".png") });
      await bare(page, true);
      const now = await page.screenshot(small);
      await bare(page, false);
      facts.behind = await blank.evaluate(behind, [now, facts.controls]);
      facts.pointless = await blank.evaluate(pointless, [now, facts.pointed]);
      delete facts.controls;
      delete facts.pointed;
      if (step !== null) {
        // A step may open on the picture before it when its voice then moves something.
        if (before && !moves && await blank.evaluate(difference, [before.data], [now]) < 0.004) facts.sameAs = before.id;
        before = { id, data: now };
      }
      list.push({ id, about, ...facts, settings: await page.evaluate(() => JSON.stringify(window.__studio.state().params)) });
    }
    const go = (step, variant = first, theme = own, depth = null) => ({
      args: [step, variant, theme, depth],
      run: (s, v, t, d) => {
        const x = window.__studio;
        x.setTheme(t); x.toggleControls(false); x.seekStep(s); x.setVariant(v); x.causes?.setDepth?.(d);
      },
    });
    for (let i = 0; i < steps.length; i++) {
      const cues = (config.spec?.steps?.[i]?.cues ?? []).filter(c => c.set);
      await take("step-" + (i + 1), steps[i].title, go(i, steps[i].variant ?? first), { step: i, moves: cues.length > 0 });
      const start = await page.evaluate(() => window.__studio.state().params);
      for (const [k, c] of cues.entries()) if (Object.entries(c.set).some(([id, v]) => start[id] !== v)) {
        await take(`step-${i + 1}-voice-${k + 1}`, `${steps[i].title} At “${c.say}” the voice moves ${Object.keys(c.set).map(name).join(" and ")}`, { args: [c.set], run: patch => window.__studio.setSim(patch) });
      }
    }
    const shown = new Set([...steps, ...(spec.whatIfs ?? []), ...(spec.comparisons ?? [])].map(s => s.variant));
    for (const v of config.variants) if (v.name !== first && !shown.has(v.name)) await take("preset-" + v.name, "Preset: " + v.label, go(0, v.name));
    await take(other, `The opening in ${other} mode`, go(0, steps[0].variant ?? first, other));
    const task = Math.max(0, steps.findIndex(s => s.tryOut));
    await page.evaluate(go(0).run, ...go(task, steps[task].variant ?? first).args);
    await take("busy", "Sliders and captions open in a short window", {
      run: () => { window.__studio.toggleControls(true); const c = document.getElementById("sd-subtitle"); if (c?.dataset.collapsed === "true") c.click(); },
    }, { size: [1280, 720] });
    await page.evaluate(() => { const c = document.getElementById("sd-subtitle"); if (c?.dataset.collapsed === "false") c.click(); });
    for (const w of [...(spec.whatIfs ?? []), ...(spec.comparisons ?? [])]) if (w.variant) {
      await take("answer-" + w.id, w.question, { ...go(0, w.variant), wait: () => [...document.querySelectorAll(".sd-cause")].every(n => n.hasAttribute("data-on")) });
    }
    for (const d of (spec.depths ?? []).filter(d => d.steps)) await take("depth-" + d.id, "Explained for: " + d.label, go(Math.min(1, steps.length - 1), first, own, d.id));
    for (const kind of ["predict", "transfer"]) {
      const choice = spec.learningLoop?.[kind + "Choice"];
      if (!choice) continue;
      const act = (k, option) => ({ args: [k, option], run: (stage, index) => {
        const x = window.__studio;
        x.causes?.setDepth?.(null); x.setMode("studio"); x.learning.toggle(true);
        x.learning[index === null ? "goTo" : stage === "predict" ? "selectPredict" : "selectTransfer"](index ?? (stage === "predict" ? 1 : x.learning.state().stageCount - 1));
      } });
      await page.evaluate(t => window.__studio.setTheme(t), own);
      await take("guide-" + kind, choice.prompt, act(kind, null));
      await take("guide-" + kind + "-wrong", "The same question, answered wrongly", act(kind, choice.correctIndex ? 0 : 1));
      list.at(-1).still = list.at(-1).settings === list.at(-2).settings;
    }
    const states = labelStates(config).flatMap(l => [l.start, ...l.states]), key = s => JSON.stringify([s.variant, s.params]);
    const results = await page.evaluate(all => all.map(s => Object.fromEntries(Object.entries(window.__studio.evalSim(s.params, s.variant).sim).filter(([, v]) => typeof v === "number"))), states);
    const sims = new Map(states.map((s, i) => [key(s), results[i]]));
    return { pictures: list, stale: staleLabels(config, s => sims.get(key(s))) };
  }

  // What a single picture cannot show: how a setting changes over, and how each step moves.
  async function filmStrips() {
    const page = await open(browsers[3], clock);
    await withSpec(page);
    await bare(page, true);
    const first = config.variants[0].name, steps = config.steps, cues = i => (config.spec?.steps?.[i]?.cues ?? []).filter(c => c.set);
    const pass = seconds => page.evaluate(s => { for (let left = s; left > 0.001; left -= 0.05) window.__studio.settle(1, Math.min(0.05, left)); }, seconds);
    async function row(title, start, change, times) {
      await page.evaluate(() => window.critiqueRelease());
      await page.evaluate(({ step, variant, sim }) => { const x = window.__studio; x.toggleControls(false); x.seekStep(step); x.setVariant(variant); if (sim) x.setSim(sim); }, start);
      await settle(page);
      await page.evaluate(() => { window.critiqueHold = true; });
      const frames = [["before", await still(page)]];
      if (change) await page.evaluate(({ variant, sim }) => { if (variant) window.__studio.setVariant(variant); if (sim) window.__studio.setSim(sim); }, change);
      let now = 0;
      for (const at of times) { await pass(at - now); now = at; frames.push([at + " s", await still(page)]); }
      return [title, frames];
    }
    const changes = [], moving = [], soon = [0.05, 0.2, 0.5, 1, 3];
    const start = i => ({ step: i, variant: steps[i].variant ?? first });
    for (const v of config.variants) if (v.name !== first) changes.push(await row(`Choose ${v.label}`, { step: 0, variant: first }, { variant: v.name }, soon));
    for (let i = 0; i < steps.length; i++) {
      let sim = null;
      for (const c of cues(i)) { changes.push(await row(`Step ${i + 1}, “${c.say}”`, { ...start(i), sim }, { sim: c.set }, soon)); sim = { ...sim, ...c.set }; }
      moving.push(await row("Step " + (i + 1), start(i), null, [0.3, 0.6, 0.9, 1.2, 1.5]));
    }
    return [...await keep("changes", changes), ...await keep("motion", moving)];
  }
  async function keep(id, rows) {
    if (!rows.length) return [];
    await strip(blank, rows, join(dir, id + ".png"));
    return [{ id, rows: rows.map(([title]) => title) }];
  }

  // Move each slider through its settings and see whether the picture itself responds. Every try starts from a
  // fresh page with its clock held, so a picture that moves by itself cannot hide or fake a change.
  async function tryControls() {
    const page = await open(browsers[1], clock, true), tried = [], rows = [];
    const frames = async patch => {
      await page.reload();
      await page.waitForFunction(ready, { timeout: 30_000 });
      await page.evaluate(p => window.__studio.setSim(p), patch);
      await bare(page, true);
      const taken = [];
      for (let i = 0; i < 2; i++) { await page.evaluate(() => window.__studio.settle(30, 0.05)); taken.push(await still(page)); }
      return taken;
    };
    const differ = async (a, b) => Math.max(...await Promise.all(a.map((f, i) => blank.evaluate(difference, [f], [b[i]]))));
    const noise = await differ(await frames({}), await frames({}));
    const usable = await page.evaluate(all => all.filter(c => !c.hidden && (!c.showWhen || globalThis.__specEvalExpr(c.showWhen, window.__studio.state().sim))).map(c => c.id), config.controls ?? []);
    for (const c of config.controls ?? []) {
      if (!usable.includes(c.id)) continue;
      const settings = stops(c), low = await frames({ [c.id]: settings[0] }), between = [];
      for (const v of settings.slice(1, -1)) {
        await page.evaluate(p => { window.__studio.setSim(p); window.__studio.settle(60, 0.05); }, { [c.id]: v });
        between.push(await still(page));
      }
      const high = await frames({ [c.id]: settings.at(-1) }), enough = Math.max(0.0015, 1.5 * noise);
      let changed = await differ(low, high);
      // A flush or a turn can end where it began, so try the settings in between before calling a slider dead.
      for (const v of settings.slice(1, -1)) if (changed <= enough) changed = await differ(low, await frames({ [c.id]: v }));
      rows.push([c.label, [low[1], ...between, high[1]].map((data, i) => [String(settings[i]), data])]);
      tried.push({ id: c.id, label: c.label, changed, noise, visible: changed > enough });
    }
    return { controls: tried, sliders: await keep("sliders", rows) };
  }
}

// Up to six settings of a slider, from end to end.
function stops({ min, max, step = 1, values }) {
  const all = values ?? Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => Number((min + i * step).toFixed(6)));
  return all.length <= 6 ? all : Array.from({ length: 6 }, (_, i) => all[Math.round(i * (all.length - 1) / 5)]);
}

const escape = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function strip(page, rows, file) {
  await page.setViewport({ width: 1960, height: 200 });
  await page.setContent(`<style>body{margin:0;padding:10px;background:#777;font:600 17px system-ui}h2{margin:8px 0 4px;font-size:18px;color:#fff}section{display:grid;grid-template-columns:repeat(6,1fr);gap:4px}figure{margin:0;position:relative}figcaption{position:absolute;left:4px;top:4px;background:#fffc;padding:1px 6px}img{display:block;width:100%}</style>` +
    rows.map(([title, frames]) => `<h2>${escape(title)}</h2><section>` + frames.map(([at, data]) => `<figure><figcaption>${at}</figcaption><img src="data:image/png;base64,${data}"></figure>`).join("") + "</section>").join(""), { waitUntil: "load" });
  await page.screenshot({ path: file, fullPage: true });
}

async function sheet(page, tiles, file) {
  await page.setViewport({ width: 1560, height: 600 });
  await page.setContent(`<style>body{margin:0;padding:12px;background:#777;display:grid;grid-template-columns:1fr 1fr;gap:12px;font:600 17px system-ui}figure{margin:0;background:#fff}figcaption{padding:7px 10px}img{display:block;width:100%}</style>` +
    tiles.map(([name, path]) => `<figure><figcaption>${escape(name)}</figcaption><img src="data:image/${path.endsWith("webp") ? "webp" : "png"};base64,${readFileSync(path).toString("base64")}"></figure>`).join(""), { waitUntil: "load" });
  await page.screenshot({ path: file, fullPage: true });
}

function judge(out) {
  const rounds = roundsIn(out).map(dir => ({ facts: read(join(dir, "facts.json")), notes: read(join(dir, "notes.json")) }));
  if (!rounds.length) throw Error("Nothing to judge in " + out + ". Run look first.");
  const { status, problems, next } = verdict(rounds);
  console.log({ ready: "Ready. The weakest picture improved and nothing else got worse.", incomplete: "The notes are not finished.", again: "Not yet.", worse: "The last change made something worse.", stop: "Still open." }[status]);
  for (const p of problems) console.log("- " + p);
  if (next) console.log(next);
  process.exitCode = status === "ready" ? 0 : 1;
}

try {
  const { values, positionals: [command, target] } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
  if (command === "look" && target && values.out) await look(resolve(target), resolve(values.out));
  else if (command === "judge" && target) judge(resolve(target));
  else throw Error(USAGE);
} catch (error) {
  console.error("critique: " + error.message);
  process.exitCode = 2;
}
