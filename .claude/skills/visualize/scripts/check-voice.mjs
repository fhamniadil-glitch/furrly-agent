#!/usr/bin/env node
// Does the lesson talk, and does the model follow the words? Runs in Chrome.
// Short tones stand in for the voice, so no speech model is needed.
//   node scripts/check-voice.mjs [lesson.spec.json]
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sentences } from "../src/contracts/speech.mjs";
import { compileSpecToStudio } from "../src/spec/compile.mjs";
import { readComparison } from "../src/spec/comparison.mjs";
import { evaluateSpecModel } from "../src/spec/integrators.mjs";
import { spokenSentences } from "../src/spec/speech.mjs";
import { launch } from "./lib/browser.mjs";

const file = process.argv[2] ?? join(import.meta.dirname, "../examples/specs/jet-engine.spec.json");
const spec = JSON.parse(readFileSync(file, "utf8"));
const scene = file.replace(/\.spec\.json$/, ".scene.mjs");

function tone(seconds) {
  const rate = 8000, n = Math.round(rate * seconds), wav = Buffer.alloc(44 + n);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
  wav.write("data", 36); wav.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) wav[44 + i] = 128 + Math.round(30 * Math.sin(i / 3));
  return { duration: seconds, type: "audio/wav", audio: wav.toString("base64") };
}
// A slider takes a moment to move, so a sentence that moves one lasts longer.
const clip = tone(0.45), long = tone(1.3), slow = tone(4), moves = [spec, ...(spec.depths ?? [])].flatMap(d => d.steps ?? []).flatMap(s => (s.cues ?? []).filter(c => c.set).map(c => c.say));
// One sentence names a part near its start and is said slowly, so even a slow machine can tell when the part lit up.
const early = spec.steps.flatMap(s => (s.cues ?? []).filter(c => c.part).map(c => sentences(s.narration).find(x => x.includes(c.say) && x.indexOf(c.say) < x.length * 0.45 && !moves.some(m => x.includes(m))))).find(Boolean);
const voice = { voice: "tone", lines: Object.fromEntries(spokenSentences(spec).map(s => [s, s === early ? slow : moves.some(m => s.includes(m)) ? long : clip])) };
const dir = mkdtempSync(join(tmpdir(), "vz-voice-")), page = join(dir, "lesson.html");
writeFileSync(page, compileSpecToStudio(spec, { voice, scenePath: existsSync(scene) ? scene : null }));

const browser = await launch({ webgl: true });
try {
  const p = await browser.newPage(), errors = [];
  p.on("pageerror", e => errors.push(e.message));
  p.setDefaultTimeout(60_000);
  // This check follows words and controls, never pixels. A machine without a graphics card needs longer
  // to paint one frame than a tone lasts, so the scene runs as usual and only the painting is left out.
  await p.evaluateOnNewDocument(() => {
    for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) WebGL2RenderingContext.prototype[name] = () => {};
  });
  await p.setViewport({ width: 1280, height: 800 });
  await p.goto(pathToFileURL(page).href);
  await p.waitForFunction(() => window.__studio?.speech);
  // Note everything that is said, shown and moved.
  await p.evaluate(() => {
    const s = window.__studio, log = window.__log = [], focus = s.setFocusEntity;
    s.setFocusEntity = id => { if (id) log.push({ part: id, during: s.speech.now?.text, share: s.speech.now?.share }); focus(id); };
    let last = null;
    const moved = window.__moved = {};
    // A recording is noted as it starts to play. Looking once per frame would miss a short one.
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const now = s.speech.now;
      if (now?.recorded) log.push({ said: last = now.text, heard: true, step: s.currentStep });
      return play.call(this);
    };
    (function watch() {
      const now = s.speech.now, text = now?.text ?? null;
      const note = s.tone?.now;
      if (note && note.level > 0.002) (window.__notes ??= []).push({ hz: note.hz, step: s.currentStep, narrating: s.speech.narrating });
      if (s.state().playing) for (const [id, v] of Object.entries(s.state().params)) ((moved[s.currentStep] ??= {})[id] ??= {})[v] = true;
      if (text !== last) { last = text; if (text) log.push({ said: text, heard: now.recorded, step: s.currentStep }); }
      requestAnimationFrame(watch);
    })();
  });
  const state = () => p.evaluate(() => { const s = window.__studio, { params, soundOn, playing, step } = s.state(); return { params, soundOn, playing, step, active: s.speech.active }; });
  const log = () => p.evaluate(() => window.__log.splice(0));
  const start = await state();
  assert.equal(start.soundOn, true, "a lesson with a voice opens with the sound on");
  assert.equal(await p.$eval("#sd-sound-btn", b => b.textContent.trim()), "Sound");

  // Play the whole lesson. It speaks every step, in order, and shows each cued part.
  await p.click("#sd-play");
  // Each sentence also waits for the page to notice that the last one ended, which a busy machine does late.
  await p.waitForFunction(() => !window.__studio.state().playing, { timeout: 240_000 });
  const moved = await p.evaluate(() => window.__moved), reachedIn = (step, id) => Object.keys(moved[step]?.[id] ?? {}).map(Number);
  assert.equal(await p.evaluate(() => document.body.hasAttribute("data-narrating")), false, "the guide comes back when the voice stops");
  const played = await log(), last = spec.steps.findIndex(s => s.tryOut), steps = spec.steps.slice(0, last < 0 ? undefined : last + 1);
  for (const [i, step] of steps.entries()) assert.ok(played.some(e => e.step === i && e.heard), "step " + (i + 1) + " was not heard");
  const shown = played.filter(e => e.part).map(e => e.part), due = steps.flatMap(s => (s.cues ?? []).filter(c => c.part).map(c => c.part));
  assert.deepEqual(shown, due, "parts light up as they are named");
  const timed = early && played.find(e => e.part && e.during === early);
  if (early) assert.ok(timed?.share < 0.9, `the part waited for the end of “${early}”: ${timed?.share}`);
  for (const [i, step] of steps.entries()) {
    // A second cue on the same slider starts from where the first one left it.
    const at = { ...Object.fromEntries(spec.parameters.map(x => [x.id, x.default])), ...step.sim };
    for (const c of step.cues ?? []) for (const [id, to] of Object.entries(c.set ?? {})) {
      assert.ok(reachedIn(i, id).some(v => (v - at[id]) * (to - at[id]) > 0), `${id} moves towards ${to} in step ${i + 1} as the voice asks, reached ${reachedIn(i, id)}`);
      at[id] = to;
    }
  }
  assert.deepEqual((await state()).params, await p.evaluate(() => { const s = window.__studio, step = s.steps[s.currentStep]; return { ...s.state().params, ...STUDIO_CONFIG.variants[0].defaults, ...step.sim }; }), "narration puts the controls back");

  // Lighting a part is more than a call: the scene keeps that part and dims the others.
  const lit = await p.evaluate(ids => ids.map(id => {
    const s = window.__studio, stage = document.getElementById("studio-canvas").__studioStage;
    s.setFocusEntity(id);
    s.settle(60, 0.08);
    const kept = stage.root.children.filter(o => o.userData.focusOpacityScale > 0.97).length, dimmed = stage.root.children.filter(o => o.userData.focusOpacityScale < 0.5).length;
    s.setFocusEntity(null);
    return { id, kept, dimmed };
  }), [...new Set(due)]);
  for (const l of lit) assert.ok(l.kept === 1 && l.dimmed > 0, `${l.id} does not stand out: ${JSON.stringify(l)}`);

  if (spec.tone) {
    // The note is heard where the voice asks for it, and it is the note the model shows.
    const { hz, db } = spec.tone, notes = () => p.evaluate(() => (window.__notes ?? []).splice(0));
    const heard = await notes(), asked = steps.flatMap((s, i) => s.cues?.some(c => c.hear) ? [i] : []);
    for (const i of asked) assert.ok(heard.some(n => n.step === i && n.narrating && n.hz === spec.parameters.find(x => x.id === hz)?.default), "step " + (i + 1) + " plays its note");
    const quiet = () => p.waitForFunction(() => !window.__studio.tone.now);
    await quiet();
    const own = spec.parameters.find(x => x.id === hz);
    if (own) {
      await p.evaluate((k, v) => window.__studio.setSim({ [k]: v }), hz, own.max);
      await p.waitForFunction(v => window.__studio.tone.now?.hz === v && window.__studio.tone.now.level > 0.005, {}, own.max);
      await quiet();
    }
    await notes();
    await p.evaluate(() => { document.getElementById("sd-sound-btn").click(); });
    await p.evaluate((k, v) => window.__studio.setSim({ [k]: v }), hz, own?.min);
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(await notes(), [], "a muted page plays no note");
    await p.evaluate(() => { document.getElementById("sd-sound-btn").click(); window.__studio.speech.stop(); });
    const silent = await p.evaluate(id => STUDIO_CONFIG.variants.find(v => { window.__studio.setVariant(v.name); return window.__studio.state().sim[id] === 0; })?.name, db);
    if (silent) { await quiet(); await notes(); await p.evaluate(() => window.__studio.tone.play(0.3)); await new Promise(r => setTimeout(r, 350)); assert.deepEqual(await notes(), [], "a sound nobody could hear is not played"); }
    await p.evaluate(() => { window.__studio.setVariant(STUDIO_CONFIG.variants[0].name); window.__studio.seekStep(0); window.__studio.speech.stop(); });
  }

  // A reader who takes the slider keeps it.
  // Pick one the voice does not send to its end, so the reader's choice is a different one.
  const short = s => { const [id, to] = Object.entries(s.cues?.find(c => c.set)?.set ?? {})[0] ?? []; return id && to !== spec.parameters.find(x => x.id === id).max; };
  const glide = steps.some(short) ? steps.findIndex(short) : steps.findIndex(s => s.cues?.some(c => c.set));
  if (glide >= 0) {
    const [id] = Object.keys(spec.steps[glide].cues.find(c => c.set).set), own = spec.parameters.find(x => x.id === id);
    await p.evaluate(i => { window.__studio.seekStep(i); }, glide);
    const from = (await state()).params[id];
    await p.click("#sd-play");
    await p.waitForFunction((k, v) => window.__studio.state().params[k] !== v, {}, id, from);
    const mine = own.max;
    await p.evaluate((k, v) => window.__studio.setSim({ [k]: v }), id, mine);
    await new Promise(r => setTimeout(r, 80));
    await p.evaluate(() => window.__studio.pause());
    assert.equal((await state()).params[id], mine, "narration took back a slider the reader had moved");
  }

  // Mute keeps the picture going. Sound on, while paused, says the step on screen.
  await p.evaluate(() => window.__studio.seekStep(0));
  await p.click("#sd-sound-btn");
  assert.deepEqual([(await state()).soundOn, (await state()).active], [false, false]);
  await log();
  await p.click("#sd-sound-btn");
  await p.waitForFunction(() => window.__studio.speech.now?.recorded);
  const button = () => p.$eval("#sd-play", b => b.textContent.trim());
  assert.equal(await button(), "Pause", "the button says a voice is speaking");
  await p.click("#sd-sound-btn");
  assert.deepEqual([(await state()).active, await button(), await p.evaluate(() => document.body.hasAttribute("data-narrating"))], [false, "Play", false], "muting a paused page leaves nothing running");
  await p.click("#sd-sound-btn");
  await p.waitForFunction(() => window.__studio.speech.now?.recorded);
  await p.evaluate(() => window.__studio.seekStep(1));
  assert.equal((await state()).active, false, "moving on stops the old words");

  for (const w of [...(spec.whatIfs ?? []), ...(spec.comparisons ?? [])]) {
    await p.evaluate(() => { window.__studio.seekStep(0); window.__studio.setVariant(STUDIO_CONFIG.variants[0].name); });
    await log();
    await p.click(`.sd-variant-btn[data-variant="${w.variant}"]`);
    await p.waitForFunction(() => window.__studio.speech.active);
    await p.waitForFunction(() => !window.__studio.speech.active);
    const said = (await log()).filter(e => e.said);
    assert.equal(said[0].said, w.question);
    assert.ok(said.length > (w.chain ?? w.rows).length && said.every(e => e.heard), w.id + " is said to the end");
  }

  // Move a slider while a comparison is being read out. The verdict it ends on is the one that holds now.
  const judged = (spec.comparisons ?? []).find(c => c.verdicts.length > 1);
  if (judged) {
    const base = { ...Object.fromEntries(spec.parameters.map(x => [x.id, x.default])), ...judged.set };
    const verdict = params => readComparison(spec, judged, params, v => evaluateSpecModel(spec, v)).verdict;
    const move = spec.parameters.filter(x => !Object.hasOwn(judged.set, x.id)).flatMap(x => [x.min, x.max].map(v => ({ [x.id]: v }))).find(patch => verdict({ ...base, ...patch }) !== verdict(base));
    if (move) {
      await p.evaluate(() => { window.__studio.seekStep(0); window.__studio.setVariant(STUDIO_CONFIG.variants[0].name); });
      await log();
      await p.click(`.sd-variant-btn[data-variant="${judged.variant}"]`);
      await p.waitForFunction(() => window.__studio.speech.active);
      await p.evaluate(patch => window.__studio.setSim(patch), move);
      await p.waitForFunction(() => !window.__studio.speech.active);
      const said = (await log()).filter(e => e.said).map(e => e.said).join(" "), now = await p.evaluate(() => window.__studio.state().params);
      assert.ok(said.includes(verdict(now)) && !said.includes(verdict(base)), "the voice ended on a verdict that no longer holds");
    }
  }

  if (spec.learningLoop?.predictChoice) {
    const { correctIndex, whyNot } = spec.learningLoop.predictChoice, wrong = (correctIndex + 1) % whyNot.length;
    await p.evaluate(() => { const s = window.__studio; s.setVariant(STUDIO_CONFIG.variants[0].name); s.setMode("studio"); s.learning.toggle(true); s.learning.goTo(1); });
    await p.waitForFunction(() => window.__studio.speech.active);
    await log();
    await p.click(`#sd-learn-card .sd-learn-opt[data-option="${wrong}"]`);
    await p.waitForFunction(text => window.__studio.speech.now?.text && text.startsWith(window.__studio.speech.now.text), {}, whyNot[wrong]);
    await p.waitForFunction(() => !window.__studio.speech.active);
    assert.ok((await log()).filter(e => e.said).every(e => e.heard));
  }

  const other = spec.depths?.find(d => d.steps);
  if (other) {
    await p.evaluate(() => { window.__studio.learning?.toggle(false); window.__studio.seekStep(0); });
    await p.click("#sd-play");
    await p.waitForFunction(() => window.__studio.speech.now?.recorded);
    await log();
    await p.click(`.sd-depth [data-depth="${other.id}"]`);
    await p.waitForFunction(text => text.startsWith(window.__studio.speech.now?.text ?? "-"), {}, other.steps[0].narration);
    assert.equal((await state()).playing, true, "a new reading level carries on playing");
    const [answer] = [...(spec.whatIfs ?? []), ...(spec.comparisons ?? [])], base = spec.depths.find(d => !d.steps);
    if (answer) {
      await p.evaluate(() => { window.__studio.pause(); window.__studio.setVariant(STUDIO_CONFIG.variants[0].name); });
      await p.click(`.sd-variant-btn[data-variant="${answer.variant}"]`);
      await p.waitForFunction(() => window.__studio.speech.active);
      await log();
      await p.click(`.sd-depth [data-depth="${base.id}"]`);
      await p.waitForFunction(text => window.__log.some(e => e.said === text), {}, answer.question);
    }
  }
  assert.deepEqual(errors, []);
  console.log("voice: passed · " + spec.id + " speaks every step, what-if, comparison and answer, and the model follows");
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
