#!/usr/bin/env node
// Automated Headless Chrome Visual QA & Strict Content Correctness Gate for Studio pages.
//
//   node scripts/check-studio.mjs <page.html> [--shots <dir>] [--fast] [--all-steps] [--evidence] [--gpu]
//
// Exits 0 with "studio: passed" when every invariant holds, or exits 1 listing every failure.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import { benchmarkCases, runBenchmarks } from "../src/review/benchmarks.mjs";
import { extractStudioConfigFromHtml } from "../src/contracts/embedded.mjs";
import { requireCurrent } from "../src/evidence/source-proof.mjs";
import { auditStates, checkLesson, replayCases } from "../src/validation/evidence-check.mjs";
import { checkLaptop } from "./lib/check-laptop.mjs";
import { checkPresentation } from "./lib/check-presentation.mjs";
import { chromePath, releasePipes } from "./lib/browser.mjs";

import {
  BAD_VALUE_RE,
  normalizeEngineId,
  isBadTelemetryValue,
  checkCalloutChromeOverlap,
  checkSubjectHudClearance,
  computeVariantKeys,
  checkVariantOverrideConflict,
  auditStepMeta,
  driftingCallouts,
} from "../src/validation/studio.mjs";
import { isMain } from "./lib/main.mjs";
export * from "../src/validation/studio.mjs";
export const CHECK_STAMP_FILE = ".studio-check.json";

/**
 * Extracts and parses the embedded `STUDIO_CONFIG` JSON object from a standalone Studio HTML page.
 * Returns null if not found or invalid JSON.
 */
export function parseStudioConfigFromHtml(html) {
  if (typeof html !== "string") return null;
  try { return extractStudioConfigFromHtml(html); }
  catch { return null; }
}

export function parseArgs(argv) {
  let file = null;
  let shotsDir = null;
  let fast = false;
  let allSteps = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--shots") {
      shotsDir = argv[++i] ?? null;
    } else if (arg === "--fast") {
      fast = true;
    } else if (arg === "--all-steps") {
      allSteps = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: node scripts/check-studio.mjs <page.html> [--shots <dir>] [--fast] [--all-steps] [--evidence] [--gpu|--software]",
      );
      process.exit(0);
    } else if (!arg.startsWith("--") && !file) {
      file = arg;
    }
  }
  return { file, shotsDir, fast, allSteps };
}

export function shouldUseHardwareGpu(argv = process.argv, env = process.env, platform = process.platform) {
  if (argv.includes("--software")) return false;
  if (argv.includes("--gpu")) return true;
  return platform === "darwin" && !env.CI;
}

async function launchStudioChrome() {
  const baseArgs = [
    "--allow-file-access-from-files",
    "--font-render-hinting=none",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
  ];
  const swArgs = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ];
  const tryGpu = shouldUseHardwareGpu();
  try {
    return releasePipes(await puppeteer.launch({
      executablePath: chromePath(),
      headless: true,
      args: tryGpu ? baseArgs : [...baseArgs, ...swArgs],
    }));
  } catch (e) {
    if (tryGpu && !process.argv.includes("--gpu")) {
      try {
        return releasePipes(await puppeteer.launch({
          executablePath: chromePath(),
          headless: true,
          args: [...baseArgs, ...swArgs],
        }));
      } catch {
        // fall through to primary error message below
      }
    }
    const hint =
      "Chrome could not start. If running inside a sandbox, run this command outside the sandbox or in a normal terminal.";
    throw new Error(`${e?.message ?? e}\n${hint}`, { cause: e });
  }
}

async function settleFrames(page, frames = 4) {
  await page.evaluate(
    (n) =>
      new Promise((resolveFrame) => {
        let count = 0;
        const step = () => {
          count += 1;
          if (count >= n) resolveFrame();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    frames,
  );
}

async function waitForTransition(page, ms = 360) {
  const settledVirtually = await page.evaluate(() => {
    if (typeof window.__studio?.settle === "function") {
      window.__studio.settle(18, 0.08);
      return true;
    }
    return false;
  });
  if (settledVirtually) {
    await settleFrames(page, 2);
    return;
  }
  await new Promise((r) => setTimeout(r, ms));
  await settleFrames(page, 4);
}

async function checkCanvasNonBlank(page) {
  const canvasEl = await page.$("#studio-canvas");
  if (!canvasEl) {
    return { ok: false, reason: "Missing #studio-canvas element." };
  }

  const box = await canvasEl.boundingBox();
  if (!box || box.width <= 400 || box.height <= 300) {
    const w = box ? Math.round(box.width) : 0;
    const h = box ? Math.round(box.height) : 0;
    return { ok: false, reason: `Canvas dimensions too small (${w}x${h}, require >400x300).` };
  }

  const b64 = await canvasEl.screenshot({ encoding: "base64" });
  const analysis = await page.evaluate(async (pngBase64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${pngBase64}`;
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
    });
    const w = 160;
    const h = 100;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // Measure color variety against the top-left background pixel.
    const r0 = data[0];
    const g0 = data[1];
    const b0 = data[2];
    let diffPixels = 0;
    const buckets = new Set();
    const total = w * h;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const delta = Math.abs(r - r0) + Math.abs(g - g0) + Math.abs(b - b0);
      if (delta > 14) diffPixels += 1;
      buckets.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }
    return {
      diffRatio: diffPixels / total,
      colorBuckets: buckets.size,
    };
  }, b64);

  if (analysis.diffRatio < 0.004 || analysis.colorBuckets < 3) {
    return {
      ok: false,
      reason: `Canvas appears blank or flat (${(analysis.diffRatio * 100).toFixed(2)}% non-bg pixels, ${analysis.colorBuckets} color buckets).`,
    };
  }

  return { ok: true, width: Math.round(box.width), height: Math.round(box.height), ...analysis };
}

function snapMid(min, max, step) {
  const raw = (min + max) / 2;
  if (!Number.isFinite(step) || step <= 0) return raw;
  const snapped = min + Math.round((raw - min) / step) * step;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
}

async function restoreInitialState(page, defaultVariant) {
  await page.evaluate((vName) => {
    window.__studio.toggleControls?.(false);
    if (vName) window.__studio.setVariant(vName);
    window.__studio.setTheme("light");
    window.__studio.seekStep(0);
  }, defaultVariant);
  await settleFrames(page, 4);
}

async function auditViewport(browser, url, vp, { shotsDir, allSteps, parsedConfig, phone, firstViewport }) {
  const failures = [];
  const warnings = [];
  const savedShots = [];
  let stepCount = 0;
  let variantNames = [];
  let evidenceAudit = null;

  const page = await browser.newPage();
  const runtimeErrors = [];
  await page.setRequestInterception(true);
  page.on("request", request => {
    const target = request.url();
    if (target === url || /^(data|blob|about):/.test(target)) return request.continue();
    runtimeErrors.push("Unexpected external dependency: " + target);
    return request.abort();
  });

  page.on("pageerror", (err) => {
    runtimeErrors.push(`pageerror: ${err?.message ?? String(err)}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      runtimeErrors.push(`console.error: ${msg.text()}`);
    }
  });

  await page.evaluateOnNewDocument(() => {
    window.__studioQaRejections = [];
    window.addEventListener("unhandledrejection", (ev) => {
      const reason = ev?.reason;
      window.__studioQaRejections.push(
        reason && typeof reason === "object" && "message" in reason
          ? String(reason.message)
          : String(reason),
      );
    });
  });

  await page.setViewport({
    width: vp.width,
    height: vp.height,
    deviceScaleFactor: shotsDir ? 2 : 1,
  });

  try {
    await page.goto(url, { waitUntil: "load", timeout: 20000 });
    await page.waitForFunction(() => Boolean(window.__studio), { timeout: 6000 }).catch(() => {});
    await page.evaluate(() => document.fonts?.ready).catch(() => {});
    // Exercise both entry points before QA changes panels, steps or simulation inputs.
    const modeFailure = await page.evaluate(() => {
      if (typeof STUDIO_CONFIG === "undefined" || !STUDIO_CONFIG.mode) return;
      const api = window.__studio;
      if (!api?.setMode) return "missing __studio.setMode";
      const start = api.state();
      const interactive = start.mode === "interactive";
      if (start.mode !== STUDIO_CONFIG.mode || start.playing ||
          start.controlsOpen !== (interactive && STUDIO_CONFIG.controls.length > 0) ||
          start.captionsOpen !== !interactive) return "incorrect presentation on load";
      const slider = document.querySelector("input[data-control]");
      if (slider) {
        slider.value = slider.value === slider.max ? slider.min : slider.max;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const changed = api.state();
      for (const mode of [interactive ? "studio" : "interactive", start.mode]) {
        const button = document.querySelector('.sd-modes button[data-mode="' + mode + '"]');
        if (!button?.offsetWidth) return "missing presentation switch";
        button.click();
        const current = api.state();
        if (current.mode !== mode || button.getAttribute("aria-pressed") !== "true" ||
            current.playing || current.step !== start.step || current.variant !== start.variant ||
            current.theme !== start.theme || JSON.stringify(current.params) !== JSON.stringify(changed.params)) {
          return "switching to " + mode + " changed the experiment or failed";
        }
      }
      api.seekStep(start.step);
      document.getElementById("sd-play").click();
      if (!api.state().playing || api.state().mode !== "studio") return "Play did not enter Studio";
      api.setMode("interactive");
      if (api.state().playing) return "Interactive did not pause playback";
      api.setMode(start.mode);
    });
    if (modeFailure) failures.push(`[${vp.label}] ${modeFailure}`);

    // QA checks the busiest screen: open captions, so the callout
    // overlap check and the reviewers' screenshots see the full caption bar a viewer gets on C.
    await page.evaluate(() => {
      const cc = document.getElementById("sd-subtitle");
      if (cc?.dataset.collapsed === "true") cc.click();
    }).catch(() => {});
    await settleFrames(page, 6);

    // 1. Contract & Diagnostics check
    const contract = await page.evaluate(() => {
      const s = window.__studio;
      if (!s) return { present: false, missing: ["window.__studio"] };
      const missing = [];
      for (const fn of ["seekStep", "setVariant", "setSim", "setTheme", "state"]) {
        if (typeof s[fn] !== "function") missing.push(`__studio.${fn}`);
      }
      const steps = Array.isArray(s.steps) ? s.steps : [];
      const variants = [...document.querySelectorAll(".sd-variant-btn")]
        .map((b) => b.dataset.variant)
        .filter(Boolean);
      const domControls = [...document.querySelectorAll("input[data-control]")].map((el) => ({
        id: el.dataset.control,
        min: Number(el.min),
        max: Number(el.max),
        step: Number(el.step) || 0,
      }));
      const diag = typeof s.diagnostics === "function" ? s.diagnostics() : null;
      const detectedEngine = diag?.engine || (document.querySelector("svg.ec-svg") ? "C" : "A");

      // Verify tryOut checkSrc compilation as a fallback if diagnostics() doesn't report it
      const compiledTryOut = steps.map((st) => {
        if (!st?.tryOut) return null;
        const src = st.tryOut.checkSrc;
        if (!src) return false;
        try {
          const fn = new Function("return (" + src + ");")();
          return typeof fn === "function";
        } catch {
          return false;
        }
      });

      return {
        present: true,
        missing,
        stepsLen: steps.length,
        steps,
        variants,
        domControls,
        diag,
        detectedEngine,
        compiledTryOut,
      };
    });

    if (!contract.present || contract.missing.length) {
      failures.push(`[${vp.label}] Missing Studio contract: ${contract.missing.join(", ")}`);
      return { failures, savedShots, stepCount, variantNames, evidenceAudit };
    }
    if (contract.stepsLen < 2) {
      failures.push(`[${vp.label}] Expected steps.length >= 2, got ${contract.stepsLen}`);
    }
    stepCount = contract.stepsLen;
    variantNames = contract.variants;
    const defaultVariant = variantNames[0] ?? null;
    const engine = normalizeEngineId(contract.detectedEngine);
    const diag = contract.diag || {};
    const diagStepsMeta = Array.isArray(diag.stepsMeta) ? diag.stepsMeta : [];
    const parsedSteps = Array.isArray(parsedConfig?.steps) ? parsedConfig.steps : [];

    // Variant-key override conflict check (prevents variant pill desync)
    const variantKeys =
      Array.isArray(diag.variantKeys) && diag.variantKeys.length > 0
        ? diag.variantKeys
        : computeVariantKeys(diag.variants ?? parsedConfig?.variants ?? []);
    const stepsForVariantCheck = Array.from({ length: stepCount }, (_, idx) => {
      const dStep = diagStepsMeta[idx];
      const pStep = parsedSteps[idx];
      const sStep = contract.steps[idx];
      return {
        step: idx,
        sim: dStep?.sim ?? pStep?.sim ?? sStep?.sim ?? {},
        simKeys: dStep?.simKeys,
      };
    });
    for (const conflict of checkVariantOverrideConflict(stepsForVariantCheck, variantKeys)) {
      failures.push(`[${vp.label}] ${conflict.message}`);
    }

    // Resolve controls list
    const controls = (
      Array.isArray(diag.controls) && diag.controls.length > 0
        ? diag.controls
        : Array.isArray(parsedConfig?.controls) && parsedConfig.controls.length > 0
          ? parsedConfig.controls
          : contract.domControls
    ).filter((c) => c && c.id && Number.isFinite(Number(c.min)) && Number.isFinite(Number(c.max)));

    let audit;
    if (parsedConfig?.evidence) {
      // Pass the checker into the browser with access to its actual simModel.
      audit = await page.evaluate(`(${auditStates.toString()})(STUDIO_CONFIG, simModel)`);
      console.log(`Evidence: ${audit.tested} model evaluations including ${audit.references} reference cases (${audit.sampled ? "sampled" : "full applicable grids"}, t=0)`);
      const inspector = await page.evaluate(() => {
        document.getElementById("sd-evidence-btn")?.click();
        const dialog = document.getElementById("sd-evidence");
        const ok = dialog?.open && dialog.querySelector("article") && dialog.scrollWidth <= dialog.clientWidth;
        dialog?.close();
        return Boolean(ok);
      });
      if (!inspector) failures.push("Evidence dialog missing, empty or clipped");
      // Every part in the picture note has to be in the drawing.
      const noted = parsedConfig.evidence.picture;
      if (!noted) warnings.push("No picture note yet. Say what the drawing simplifies. See references/evidence.md.");
      const drawn = await page.evaluate(() => window.__studio.diagnostics?.().registeredIds ?? null);
      const absent = drawn ? (noted ?? []).filter(p => !drawn.includes(p.part)).map(p => p.part) : [];
      if (absent.length) failures.push("The picture note names parts that are not in the drawing: " + absent.join(", "));
    }

    // 2. Canvas dimensions & non-blank visual content
    const canvasRes = await checkCanvasNonBlank(page);
    if (!canvasRes.ok) {
      failures.push(`[${vp.label}] ${canvasRes.reason}`);
    }

    // 3. Step-by-step walk: raw callout budget, anchor visibility, registered IDs, camera presets,
    //    telemetry hygiene, callout/chrome overlap, challenge compile & non-trivial arrival
    const tryOutStepIndices = [];

    for (let k = 0; k < stepCount; k++) {
      await page.evaluate((idx) => window.__studio.seekStep(idx), k);
      await waitForTransition(page);

      const snap = await page.evaluate(() => {
        const st = window.__studio.state();
        const liveDiag =
          typeof window.__studio.diagnostics === "function" ? window.__studio.diagnostics() : null;
        const subEl = document.getElementById("sd-subtitle");
        const subTextEl = document.getElementById("sd-subtitle-text");
        const chEl = document.getElementById("sd-challenge");
        const chPrompt = document.getElementById("sd-challenge-prompt");
        const chStatus = document.getElementById("sd-challenge-status");
        const telEl = document.getElementById("sd-telemetry");

        const isVisibleEl = (el) => {
          if (!el || el.hidden) return false;
          const cs = window.getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) {
            return false;
          }
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };

        const chromeRects = [];
        for (const [selector, name] of [
          ["#sd-subtitle", "#sd-subtitle"],
          ["#sd-challenge", "#sd-challenge"],
          [".sd-dock", ".sd-dock"],
          [".sd-modes", ".sd-modes"],
          ["body[data-mode] #sd-tune", "#sd-tune"],
        ]) {
          const el = document.querySelector(selector);
          if (isVisibleEl(el)) {
            const r = el.getBoundingClientRect();
            chromeRects.push({ name, x: r.left, y: r.top, w: r.width, h: r.height });
          }
        }

        return {
          state: st,
          liveDiag,
          vw: window.innerWidth,
          vh: window.innerHeight,
          chromeRects,
          telemetryText: telEl ? telEl.textContent || "" : "",
          subtitleText: subTextEl ? subTextEl.textContent || "" : "",
          challengeVisible: Boolean(chEl && !chEl.hidden),
          challengeText:
            chEl && !chEl.hidden
              ? `${chPrompt?.textContent || ""} ${chStatus?.textContent || ""}`
              : "",
        };
      });

      const { state, liveDiag, vw, vh, chromeRects } = snap;
      if (state.step !== k) {
        failures.push(`[${vp.label}] step ${k}: seekStep(${k}) landed on step ${state.step}`);
      }

      const dStep = liveDiag?.stepsMeta?.[k] ?? diagStepsMeta[k] ?? null;
      const pStep = parsedSteps[k] ?? null;
      const sStep = contract.steps[k] ?? {};

      const declaredCallouts = Array.isArray(dStep?.callouts)
        ? dStep.callouts
        : Array.isArray(dStep?.calloutTargets) && dStep.calloutTargets.length > 0
          ? dStep.calloutTargets.map((t) => ({ target: String(t), label: String(t) }))
          : Array.isArray(sStep.callouts)
            ? sStep.callouts
            : [];
      const rawCalloutCount =
        typeof dStep?.rawCalloutCount === "number"
          ? dStep.rawCalloutCount
          : typeof pStep?.rawCalloutCount === "number"
            ? pStep.rawCalloutCount
            : declaredCallouts.length;

      const hasTryOut = Boolean(dStep?.hasTryOut ?? sStep.tryOut);
      const tryOutCompiledOk =
        typeof dStep?.tryOutCompiledOk === "boolean"
          ? dStep.tryOutCompiledOk
          : typeof dStep?.tryOutOk === "boolean"
            ? dStep.tryOutOk
            : contract.compiledTryOut[k];

      if (hasTryOut && tryOutCompiledOk !== false) {
        tryOutStepIndices.push(k);
      }

      const stepFailures = auditStepMeta(
        {
          step: k,
          tab: sStep.tab,
          title: sStep.title,
          rawCalloutCount,
          callouts: declaredCallouts,
          visibleCallouts: Array.isArray(state.callouts) ? state.callouts : [],
          focus: dStep?.focus ?? sStep.focus ?? null,
          reveal: dStep?.reveal ?? sStep.reveal ?? null,
          camera: dStep?.camera ?? sStep.camera ?? null,
          cameraPreset: dStep?.cameraPreset ?? sStep.camera?.preset ?? null,
          telemetry: Array.isArray(state.telemetry) ? state.telemetry : [],
          hasTryOut,
          tryOutCompiledOk,
          challengeVerifiedOnArrival: Boolean(state.challenge?.verified),
          chromeRects,
        },
        {
          engine,
          registeredIds: liveDiag?.registeredIds ?? diag.registeredIds ?? null,
          cameraPresets: liveDiag?.cameraPresets ?? diag.cameraPresets ?? null,
          viewport: { width: vw, height: vh },
          chromeTolerance: 2,
        },
      );

      for (const f of stepFailures) {
        failures.push(`[${vp.label}] ${f}`);
      }

      // Pre-review 3D subject vs HUD clearance lint advisory (catches subtitle/dock/challenge clipping before blind verifiers)
      if (liveDiag?.subjectBounds) {
        const hudHits = checkSubjectHudClearance(liveDiag.subjectBounds, chromeRects, { tolerance: 18 });
        for (const h of hudHits) {
          warnings.push(`[${vp.label}] step ${k}: ${h.message}`);
        }
      }

      // A label pinned to a spinning part never settles, so one measurement can miss a collision.
      // The anchor is the same at every size, so sample one viewport.
      if (firstViewport && Array.isArray(state.callouts) && state.callouts.length) {
        const samples = [state.callouts];
        for (let i = 0; i < 4; i++) {
          // Older pages have no virtual clock, so let real time pass.
          samples.push(await page.evaluate(async () => {
            if (window.__studio.settle) window.__studio.settle(9, 0.08);
            else await new Promise((done) => setTimeout(done, 250));
            return window.__studio.state().callouts;
          }));
        }
        for (const { label, distance } of driftingCallouts(samples)) {
          warnings.push(
            `[${vp.label}] step ${k}: label "${label}" keeps moving (${distance}px) after the step settles. Check that it stays readable and clear of the player, or point it at a part that stays still.`,
          );
        }
      }

      if (BAD_VALUE_RE.test(snap.telemetryText)) {
        failures.push(
          `[${vp.label}] step ${k}: telemetry strip contains invalid token ("${snap.telemetryText.trim()}")`,
        );
      }
      if (BAD_VALUE_RE.test(snap.subtitleText)) {
        failures.push(
          `[${vp.label}] step ${k}: subtitle contains invalid token ("${snap.subtitleText.trim()}")`,
        );
      }
      if (snap.challengeVisible && BAD_VALUE_RE.test(snap.challengeText)) {
        failures.push(
          `[${vp.label}] step ${k}: challenge text contains invalid token ("${snap.challengeText.trim()}")`,
        );
      }
    }

    // 4. Variant switching check
    await page.evaluate(() => window.__studio.seekStep(0));
    await settleFrames(page, 4);
    const variantSnapshots = [];
    const variantCanvasHashes = [];
    const canvasForVariants = await page.$("#studio-canvas");
    for (const vName of variantNames) {
      await page.evaluate((v) => window.__studio.setVariant(v), vName);
      await waitForTransition(page, 260);
      const vSnap = await page.evaluate(() => {
        const st = window.__studio.state();
        return {
          variant: st.variant,
          params: st.params,
          telemetry: st.telemetry,
        };
      });
      if (canvasForVariants && !process.env.CI) {
        const shotBuf = await canvasForVariants.screenshot();
        variantCanvasHashes.push(createHash("sha256").update(shotBuf).digest("hex").slice(0, 16));
      }
      if (vSnap.variant !== vName) {
        failures.push(`[${vp.label}] variant "${vName}": state.variant was "${vSnap.variant}"`);
      }
      for (const item of vSnap.telemetry || []) {
        if (isBadTelemetryValue(item?.value)) {
          failures.push(
            `[${vp.label}] variant "${vName}": telemetry "${item?.id}" invalid ("${item?.value ?? ""}")`,
          );
        }
      }
      variantSnapshots.push(JSON.stringify({ params: vSnap.params, telemetry: vSnap.telemetry }));
    }
    if (variantNames.length >= 2 && new Set(variantSnapshots).size < 2) {
      failures.push(
        `[${vp.label}] variants (${variantNames.join(", ")}) produced identical params and telemetry`,
      );
    }
    if (variantCanvasHashes.length >= 2 && new Set(variantCanvasHashes).size < 2) {
      warnings.push(
        `[${vp.label}] variants (${variantNames.join(", ")}) rendered identical step-0 canvas pixels (verify visual change on target step)`,
      );
    }
    if (defaultVariant) {
      await page.evaluate((v) => window.__studio.setVariant(v), defaultVariant);
      await settleFrames(page, 3);
    }

    // 5. Light & Dark theme toggle check
    for (const theme of ["dark", "light"]) {
      await page.evaluate((t) => window.__studio.setTheme(t), theme);
      await settleFrames(page, 4);
      const tCheck = await page.evaluate(() => ({
        domTheme: document.documentElement.dataset.theme,
        stateTheme: window.__studio.state().theme,
      }));
      if (tCheck.domTheme !== theme || tCheck.stateTheme !== theme) {
        failures.push(
          `[${vp.label}] setTheme("${theme}") mismatch (dom="${tCheck.domTheme}", state="${tCheck.stateTheme}")`,
        );
      }
    }

    // 6. Full Slider Min / Mid / Max Sweep on every variant
    if (controls.length > 0) {
      const variantsToSweep = variantNames.length > 0 ? variantNames : [null];
      for (const vName of variantsToSweep) {
        await page.evaluate((v) => {
          if (v) window.__studio.setVariant(v);
          window.__studio.seekStep(0);
        }, vName);
        await settleFrames(page, 2);

        for (const ctrl of controls) {
          const min = Number(ctrl.min);
          const max = Number(ctrl.max);
          const step = Number(ctrl.step) || 0;
          const mid = snapMid(min, max, step);
          const probeVals = ctrl.values ?? [min, mid, max];

          for (const val of probeVals) {
            const telemetry = await page.evaluate(
              ({ id, v }) => {
                window.__studio.setSim({ [id]: v });
                return window.__studio.state().telemetry || [];
              },
              { id: ctrl.id, v: val },
            );
            for (const item of telemetry) {
              if (isBadTelemetryValue(item?.value)) {
                failures.push(
                  `[${vp.label}] slider sweep (${vName ?? "default"}, ${ctrl.id}=${val}): telemetry "${item?.id}" invalid ("${item?.value ?? ""}")`,
                );
              }
            }
          }

          // Restore step 0 baseline between controls
          await page.evaluate((v) => {
            if (v) window.__studio.setVariant(v);
            window.__studio.seekStep(0);
          }, vName);
        }
      }
    }

    // Restore initial state cleanly before shooting PNGs
    await restoreInitialState(page, defaultVariant);

    // 7. Optional screenshots on primary viewport
    if (shotsDir) {
      mkdirSync(shotsDir, { recursive: true });
      const midIdx = Math.min(stepCount - 1, Math.max(1, Math.floor(stepCount / 2)));
      const finalIdx = Math.max(0, stepCount - 1);

      const captures = [
        { name: "step0-light.png", step: 0, theme: "light" },
        { name: "step0-dark.png", step: 0, theme: "dark" },
        { name: "mid-focus.png", step: midIdx, theme: "light" },
        { name: "final-step.png", step: finalIdx, theme: "light" },
      ];

      if (allSteps) {
        for (let k = 0; k < stepCount; k++) {
          captures.push({ name: `step${k}-light.png`, step: k, theme: "light" });
        }
      }

      for (const cap of captures) {
        await page.evaluate(
          ({ step, theme }) => {
            // Capture the real entry panels in both themes. Keep later frames captioned.
            const api = window.__studio;
            const interactive = step === 0 && api.state().mode === "interactive";
            api.toggleControls?.(interactive && Boolean(document.querySelector("input[data-control]")));
            if (api.state().mode && api.state().captionsOpen === interactive) document.getElementById("sd-subtitle")?.click();
            window.__studio.setTheme(theme);
            window.__studio.seekStep(step);
          },
          cap,
        );
        await waitForTransition(page, 380);
        if (parsedConfig?.mode) await page.evaluate(() => {
          for (const anim of document.querySelector(".sd-subtitle-wrap").getAnimations()) anim.finish();
        });
        const shotPath = join(shotsDir, cap.name);
        await page.screenshot({ path: shotPath });
        savedShots.push(shotPath);
      }
    }

    if (parsedConfig?.evidence?.version === 2) {
      const replayed = await page.evaluate(replayCases, parsedConfig.evidence.cases, parsedConfig.controls);
      const benchmarks = await page.evaluate(runBenchmarks, benchmarkCases(parsedConfig.evidence.domain), parsedConfig.variants);
      console.log("Domain benchmark comparisons " + benchmarks);
      evidenceAudit = { benchmarks, tested:audit.tested, sampled:audit.sampled, references:audit.references, replayed };
      console.log("Replayed " + replayed + " reference cases through slider events");
      await restoreInitialState(page, defaultVariant);
    }

    // 8. Challenge reachability sweep (variants × control extremes)
    // Run after capture so the UI starts at its original settings.
    if (tryOutStepIndices.length > 0) {
      const reachVariants = variantNames.length > 0 ? variantNames : [null];
      for (const k of tryOutStepIndices) {
        if (audit) {
          const reached = await page.evaluate(({ index, witness }) => {
            window.__studio.seekStep(index);
            window.__studio.setVariant(witness.name);
            window.__studio.setSim(witness.params);
            return window.__studio.state().challenge.verified;
          }, { index: k, witness: audit.witnesses[k] });
          if (!reached) failures.push("Step " + k + " passes in the model but fails in the player");
          continue;
        }
        const reached = await page.evaluate(
          ({ stepIdx, variantsList, ctrls }) => {
            const snapVal = (min, max, step, frac) => {
              const raw = min + (max - min) * frac;
              if (!Number.isFinite(step) || step <= 0) return raw;
              const s = min + Math.round((raw - min) / step) * step;
              return Math.min(max, Math.max(min, Number(s.toFixed(6))));
            };

            const checkVerified = () => Boolean(window.__studio.state()?.challenge?.verified);

            for (const vName of variantsList) {
              window.__studio.seekStep(stepIdx);
              if (vName) window.__studio.setVariant(vName);
              if (checkVerified()) return true;

              // Single-control sweeps across [min, 25%, mid, 75%, max]
              for (const c of ctrls) {
                const min = Number(c.min);
                const max = Number(c.max);
                const step = Number(c.step) || 0;
                for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
                  window.__studio.seekStep(stepIdx);
                  if (vName) window.__studio.setVariant(vName);
                  window.__studio.setSim({ [c.id]: snapVal(min, max, step, frac) });
                  if (checkVerified()) return true;
                }
              }

              // Multi-control combinations of extremes
              if (ctrls.length >= 2 && ctrls.length <= 5) {
                const total = 1 << ctrls.length;
                for (let mask = 0; mask < total; mask++) {
                  window.__studio.seekStep(stepIdx);
                  if (vName) window.__studio.setVariant(vName);
                  const patch = {};
                  for (let bit = 0; bit < ctrls.length; bit++) {
                    const c = ctrls[bit];
                    patch[c.id] = mask & (1 << bit) ? Number(c.max) : Number(c.min);
                  }
                  window.__studio.setSim(patch);
                  if (checkVerified()) return true;
                }
              } else if (ctrls.length > 5) {
                for (const frac of [0, 0.5, 1]) {
                  window.__studio.seekStep(stepIdx);
                  if (vName) window.__studio.setVariant(vName);
                  const patch = {};
                  for (const c of ctrls) {
                    patch[c.id] = snapVal(Number(c.min), Number(c.max), Number(c.step) || 0, frac);
                  }
                  window.__studio.setSim(patch);
                  if (checkVerified()) return true;
                }
                for (let i = 0; i < ctrls.length; i++) {
                  for (let j = i + 1; j < ctrls.length; j++) {
                    for (const vi of [Number(ctrls[i].min), Number(ctrls[i].max)]) {
                      for (const vj of [Number(ctrls[j].min), Number(ctrls[j].max)]) {
                        window.__studio.seekStep(stepIdx);
                        if (vName) window.__studio.setVariant(vName);
                        window.__studio.setSim({ [ctrls[i].id]: vi, [ctrls[j].id]: vj });
                        if (checkVerified()) return true;
                      }
                    }
                  }
                }
              }
            }
            return false;
          },
          { stepIdx: k, variantsList: reachVariants, ctrls: controls },
        );
        await settleFrames(page, 2);
        if (!reached) {
          failures.push(
            `[${vp.label}] step ${k}: tryOut challenge is unreachable across all tested variant × control min/mid/max combinations`,
          );
        }
      }
      await restoreInitialState(page, defaultVariant);
    }

    if (phone) {
      const laptop = await checkLaptop(page, vp.width === 1440
        ? { width: 1280, height: 720 } : { width: 1100, height: 760 });
      failures.push(...laptop.failures);
      warnings.push(...laptop.warnings);
      failures.push(...await checkPresentation(page, phone, warnings));
    }

    // 9. Collect any unhandled promise rejections, diagnostics errors & runtime errors
    const { rejections, diagErrors } = await page.evaluate(() => ({
      rejections: window.__studioQaRejections || [],
      diagErrors:
        typeof window.__studio?.diagnostics === "function" &&
        Array.isArray(window.__studio.diagnostics()?.errors)
          ? window.__studio.diagnostics().errors
          : [],
    }));
    for (const r of rejections) {
      runtimeErrors.push(`unhandledrejection: ${r}`);
    }
    for (const e of diagErrors) {
      runtimeErrors.push(`diagnostics.error: ${e}`);
    }
    for (const err of runtimeErrors) {
      failures.push(`[${vp.label}] ${err}`);
    }
  } finally {
    await page.close();
  }

  return { failures, warnings, savedShots, stepCount, variantNames, evidenceAudit };
}

async function main() {
  const { file, shotsDir, fast, allSteps } = parseArgs(process.argv.slice(2));
  if (!file) {
    console.error(
      "Usage: node scripts/check-studio.mjs <page.html> [--shots <dir>] [--fast] [--all-steps] [--evidence] [--gpu]",
    );
    process.exit(1);
  }

  const absFile = resolve(file);
  if (!existsSync(absFile)) {
    console.error(`FAIL: File not found: ${absFile}`);
    process.exit(1);
  }

  // A failed retry must never leave a previous run's stamp usable.
  if (shotsDir) rmSync(join(resolve(shotsDir), CHECK_STAMP_FILE), { force: true });
  const html = readFileSync(absFile, "utf8");
  const parsedConfig = parseStudioConfigFromHtml(html);
  if (parsedConfig?.evidence || process.argv.includes("--evidence")) {
    if (!parsedConfig) throw new Error("Missing Studio configuration");
    checkLesson(parsedConfig);
    if (process.argv.includes("--evidence")) requireCurrent(parsedConfig.evidence);
  }

  const url = pathToFileURL(absFile).href;
  const viewports = fast
    ? [{ label: "1440x900", width: 1440, height: 900 }]
    : [
        { label: "1440x900", width: 1440, height: 900 },
        { label: "1280x800", width: 1280, height: 800 },
      ];

  const phones = parsedConfig?.mode && !fast
    ? [{ width: 844, height: 390 }, { width: 360, height: 640 }]
    : [];
  const browser = await launchStudioChrome();
  const allFailures = [];
  const allWarnings = [];
  const evidenceAudits = [];
  let savedShots = [];
  let stepsSummary = 0;
  let variantsSummary = 0;

  try {
    for (let i = 0; i < viewports.length; i++) {
      const vp = viewports[i];
      const res = await auditViewport(browser, url, vp, {
        shotsDir: i === 0 && shotsDir ? resolve(shotsDir) : null,
        allSteps: i === 0 && allSteps,
        firstViewport: i === 0,
        phone: phones[i],
        parsedConfig,
      });
      allFailures.push(...res.failures);
      allWarnings.push(...(res.warnings || []));
      if (res.evidenceAudit) evidenceAudits.push({viewport:vp.label,...res.evidenceAudit});
      if (i === 0) {
        savedShots = res.savedShots;
        stepsSummary = res.stepCount;
        variantsSummary = res.variantNames.length;
      }
    }
  } finally {
    await browser.close();
  }

  if (allWarnings.length) {
    console.log("Pre-review lint advisories:");
    for (const w of allWarnings) console.log(`  [lint] ${w}`);
  }

  if (savedShots.length) {
    console.log("Saved Studio QA screenshots:");
    for (const p of savedShots) console.log(`  - ${p}`);
    console.log("Vision QA Checklist:");
    console.log("  1. Hero silhouette & framing: subject centered cleanly with breathing room around top/bottom chrome.");
    console.log("  2. Callouts & leader lines: <= 2 crisp labels per step (<= 1 on Engine C), no clipping, no overlap, anchors land on named parts.");
    console.log("  3. Light & Dark themes: strong figure-ground contrast, legible architectural edges and telemetry in both modes.");
    console.log("  4. Mid-step focus & progressive reveal: non-focus parts dim cleanly while focal parts pop with accent tint.");
    console.log("  5. Final step & challenge card: floating challenge card stays clear of the primary visual focal point.");
  }

  const absShotsDir = shotsDir ? resolve(shotsDir) : null;
  const stampPath = absShotsDir ? join(absShotsDir, CHECK_STAMP_FILE) : null;

  if (allFailures.length) {
    if (stampPath) {
      rmSync(stampPath, { force: true });
    }
    for (const f of allFailures) console.error(`FAIL: ${f}`);
    process.exit(1);
  }

  if (stampPath) {
    if (readFileSync(absFile, "utf8") !== html) throw new Error("Lesson changed during browser checks");
    const htmlSha256 = createHash("sha256").update(html).digest("hex");
    mkdirSync(absShotsDir, { recursive: true });
    writeFileSync(
      stampPath,
      JSON.stringify(
        {
          status: "passed",
          evidenceVersion: parsedConfig?.evidence?.version ?? null,
          full: !fast,
          evidenceAudits,
          shotSha256s: Object.fromEntries(savedShots.map(file =>
            [basename(file), createHash("sha256").update(readFileSync(file)).digest("hex")])),
          htmlSha256,
          file: absFile,
          steps: stepsSummary,
          variants: variantsSummary,
          timestamp: new Date().toISOString(),
        },
        null,
        2,
      ) + "\n",
    );
  }

  console.log(
    `studio: passed (${file}, ${stepsSummary} steps, ${variantsSummary} variants, ${viewports.map((v) => v.label).join(" + ")})`,
  );
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`FAIL: ${err?.message ?? err}`);
    process.exit(1);
  });
}
