#!/usr/bin/env node
// Compare trusted local builds in the same Chrome process. This checks a frozen
// selection of frames. Run check-studio separately for live interaction and QA.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launch, settle } from "./lib/browser.mjs";
import { extractStudioConfigFromHtml } from "../src/contracts/embedded.mjs";

const [before, after, output, ...args] = process.argv.slice(2);
const allowEngine = args.includes("--added-engine");
const allowControlLinks = args.includes("--added-control-links");
const allowMute = args.includes("--added-mute");
const slugs = args.filter(s => !["--added-engine", "--added-control-links", "--added-mute"].includes(s));
if (!slugs.length || slugs.some(id => !/^[a-z0-9-]+$/.test(id))) {
  throw Error("Usage: node scripts/compare-studio.mjs <baseline-pages> <candidate-pages> <report-dir> [--added-engine] [--added-control-links] [--added-mute] <slug> ...");
}

async function capture(browser, path, stepIds, dir) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("request", r => { if (/^https?:/.test(r.url())) errors.push("External request " + r.url()); });
  try {
    await page.setOfflineMode(true);
    await page.setViewport({ width: 1280, height: 800 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.evaluateOnNewDocument(() => {
      // Freeze the clock and remove the live tick. Only settle() advances the scene.
      performance.now = () => 1000;
      let seed = 33;
      Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = fn => fn.name === "tick" ? 0 : raf(fn);
    });
    await page.goto(pathToFileURL(path).href);
    await page.evaluate(async () => {
      await Promise.all([...document.fonts].map(font => font.load()));
      await document.fonts.ready;
      // Force the initial layout to use the embedded fonts even on a cold load.
      document.body.style.display = "none";
      void document.body.offsetWidth;
      document.body.style.removeProperty("display");
    });
    await page.addStyleTag({ content: "*{transition:none!important;animation:none!important}" });
    await settle(page);
    mkdirSync(dir, { recursive: true });
    const frames = [];
    for (const step of stepIds) {
      const state = await page.evaluate(index => {
        const api = window.__studio;
        api.pause();
        api.setTheme(index ? "dark" : "light");
        api.seekStep(index);
        api.settle(40, 0.08);
        const { engineKind, runtimeIssues, compileErrors } = api.diagnostics();
        const { step, variant, sim, params, telemetry, challenge } = api.state();
        return { step, engineKind, variant, sim, params, telemetry, challenge, runtimeIssues, compileErrors };
      }, step);
      assert.equal(state.step, step);
      assert.deepEqual([...errors, ...state.runtimeIssues, ...state.compileErrors], [], path);
      writeFileSync(join(dir, step + ".json"), JSON.stringify(state, null, 2) + "\n");
      // A newly shown readout may be the first element to use its font.
      await page.evaluate(() => document.fonts.ready);
      await settle(page);
      let png = Buffer.from(await page.screenshot());
      let stable = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        await settle(page);
        const next = Buffer.from(await page.screenshot());
        if (png.equals(next)) { stable = true; break; }
        png = next;
      }
      assert.ok(stable, path + " did not reach a stable frame at step " + step);
      writeFileSync(join(dir, step + ".png"), png);
      frames.push({ state, png });
    }
    return frames;
  } finally {
    await page.close();
  }
}

const browser = await launch({ webgl: true });
try {
  for (const slug of slugs) {
    const [a, b] = [before, after].map(dir => resolve(dir, slug + ".html"));
    const config = path => extractStudioConfigFromHtml(readFileSync(path, "utf8"));
    const original = config(a);
    const candidate = config(b);
    if (allowEngine && !Object.hasOwn(original, "engine") && Object.hasOwn(candidate, "engine")) {
      const expected = { "lru-studio": "C", "turbofan-studio": "A" }[slug];
      assert.ok(expected && candidate.engine === expected, slug + " unexpected engine addition");
      console.log(slug + " acquired engine " + expected);
      delete candidate.engine;
    }
    if (allowControlLinks && original.mode && !Object.hasOwn(original, "controlLinkVersion")) {
      assert.equal(candidate.controlLinkVersion, 1, slug + " expected control links v1");
      console.log(slug + " acquired control links v1");
      delete candidate.controlLinkVersion;
    }
    if (allowMute && original.mode && !Object.hasOwn(original, "muted")) {
      assert.equal(candidate.muted, false, slug + " unexpected change to sound default");
      console.log(slug + " declared original sound default");
      delete candidate.muted;
    }
    assert.deepEqual(candidate, original, slug + " configuration, voice or evidence changed");
    const n = original.steps.length;
    const steps = [...new Set([0, Math.floor(n / 2), n - 1])];
    const first = await capture(browser, a, steps, join(output, slug, "before"));
    const next = await capture(browser, b, steps, join(output, slug, "after"));
    for (const [i, k] of steps.entries()) {
      assert.deepEqual(next[i].state, first[i].state, slug + " step " + k);
      assert.ok(next[i].png.equals(first[i].png), slug + " step " + k + " screenshot changed");
    }
    console.log(slug + " matched configuration, states and screenshots at steps " + steps.join(", "));
  }
} finally {
  await browser.close();
}
