#!/usr/bin/env node
// Offline headless Chrome QA for the Follow-Up & Session Layer (sessionVersion: 1).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { catalogForArtifact, createSession, editSession } from "../src/sdk/session.mjs";
import { launch } from "./lib/browser.mjs";

const ROOT = join(import.meta.dirname, "..");
const LESSONS = [
  {
    slug: "turbofan-studio",
    build: "examples/turbofan-studio/build.mjs",
    mode: "interactive",
    param: { key: "bypassRatio", value: 4 },
    customVariant: { name: "geared", label: "Geared", baseVariant: "airliner", defaults: { bypassRatio: 10, throttlePct: 80 } },
  },
  {
    slug: "lru-studio",
    build: "examples/lru-studio/build.mjs",
    mode: "studio",
    param: { key: "capacity", value: 2 },
    customVariant: { name: "wide", label: "Wide (5)", baseVariant: "balanced", defaults: { capacity: 5, accessStep: 2 } },
  },
  {
    slug: "schwarzschild",
    build: "examples/schwarzschild/build.mjs",
    mode: "interactive",
    param: { key: "mass", value: 30 },
    customVariant: { name: "massive", label: "Massive", baseVariant: "stellar", defaults: { mass: 50, elevation: 14 } },
  },
];

let browser;
const tmp = mkdtempSync(join(tmpdir(), "vz-check-session-"));
try {
  browser = await launch({ webgl: true });
  for (const item of LESSONS) {
    const outHtml = join(tmp, item.slug + ".html");
    execFileSync(process.execPath, [join(ROOT, item.build), "--mode", item.mode, "--out", outHtml], { stdio: "pipe" });
    const bytes = readFileSync(outHtml);
    const cat = catalogForArtifact(bytes, { id: item.slug, filePath: item.slug + ".html" });
    const loaded = cat.load(item.slug);
    assert.equal(loaded.manifest.sessionVersion, 1, item.slug + " expected sessionVersion 1");

    const focusTarget = loaded.config.steps[0]?.callouts?.[0]?.target ?? loaded.config.controls[0]?.id;
    const baseVariant = loaded.config.variants[0].name;
    const customVariant = { ...item.customVariant, baseVariant };

    // Build an agent-authored session with baseline, overlay variant, XSS-probe copy edit, and note.
    let res = createSession(cat, {
      lessonId: item.slug,
      controls: { [item.param.key]: item.param.value },
      baseline: { label: "Ref", variant: baseVariant },
      focusEntity: focusTarget,
    });
    const resumeHref = res.href;
    assert.equal(res.linkSupport, "full", item.slug + " expected full linkSupport");
    assert.match(resumeHref, /b\.variant=/, item.slug + " missing baseline in href");

    res = editSession(cat, {
      session: res.session,
      edit: { baseRevision: res.session.revision, op: "add_variant", ...customVariant },
    });
    res = editSession(cat, {
      session: res.session,
      edit: {
        baseRevision: res.session.revision, op: "update_step_copy", step: 0,
        narration: '<img src=x onerror="window.__xss=1">Session edited narration.',
      },
    });
    res = editSession(cat, {
      session: res.session,
      edit: {
        baseRevision: res.session.revision, op: "add_note",
        target: { kind: "step", id: "0" }, text: "Verify delta against baseline.", author: "agent",
      },
    });
    const sessionJsonPath = join(tmp, item.slug + ".session.json");
    writeFileSync(sessionJsonPath, JSON.stringify(res.session));
    const tamperedPath = join(tmp, item.slug + ".tampered.json");
    writeFileSync(tamperedPath, JSON.stringify({ ...res.session, sceneId: "wrong-scene" }));

    const page = await browser.newPage();
    const errors = [];
    page.setDefaultTimeout(process.env.CI ? 30000 : 8000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    const baseUrl = pathToFileURL(outHtml).href;
    page.on("request", r => {
      if (!r.url().startsWith(baseUrl) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) {
        errors.push("Unexpected network request: " + r.url().slice(0, 80));
      }
    });
    await page.setOfflineMode(true);

    // 1. Open with URL resume hash (baseline + focusEntity) and check 4 laptop viewports
    const hashPart = resumeHref.includes("#") ? resumeHref.slice(resumeHref.indexOf("#")) : "";
    await page.goto(baseUrl + hashPart);
    await page.waitForFunction(() => Boolean(window.__studio?.session));
    for (const [width, height] of [[1440, 900], [1280, 800], [1280, 720], [1100, 760]]) {
      await page.setViewport({ width, height });
      const issues = await page.evaluate(async () => {
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const btn = document.getElementById("sd-session-btn");
        if (!btn) return ["missing #sd-session-btn"];
        const r = btn.getBoundingClientRect();
        const out = [];
        if (!r.width || !r.height) out.push("zero-size Compare button");
        if (r.right > innerWidth + 1 || r.left < -1 || r.top < -1) out.push("Compare button clipped");
        const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
        for (const sel of [".sd-steps", ".sd-modes", ".sd-title"]) {
          const el = document.querySelector(sel);
          if (el && overlaps(r, el.getBoundingClientRect())) out.push("Compare overlaps " + sel);
        }
        return out;
      });
      assert.deepEqual(issues, [], item.slug + " " + width + "x" + height + ": " + issues.join(", "));
    }

    // Verify URL hash hydrated baseline + focusEntity
    const hydrated = await page.evaluate(() => window.__studio.session.get());
    assert.ok(hydrated.baseline, item.slug + " URL hash did not hydrate baseline");
    assert.equal(hydrated.baseline.label, "Ref");
    assert.equal(hydrated.view.focusEntity, focusTarget);

    // 2. Open Compare split-view inspector rail, verify non-blocking stage separation & live delta tables
    await page.setViewport({ width: 1280, height: 800 });
    await page.click("#sd-session-btn");
    await page.waitForSelector("#sd-session[open]");
    const splitCheck = await page.evaluate(async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const stage = document.querySelector(".sd-stage").getBoundingClientRect();
      const rail = document.getElementById("sd-session").getBoundingClientRect();
      return {
        inspector: document.body.dataset.inspector,
        stageRight: stage.right,
        railLeft: rail.left,
        railRight: rail.right,
        innerWidth,
        tables: document.querySelectorAll("#sd-session .sd-sess-table").length,
        changedRows: document.querySelectorAll("#sd-session .sd-sess-changed").length,
      };
    });
    assert.equal(splitCheck.inspector, "session", item.slug + " expected docked split-view inspector");
    assert.ok(splitCheck.stageRight <= splitCheck.railLeft + 1, item.slug + " inspector overlaps live stage");
    assert.ok(splitCheck.railRight <= splitCheck.innerWidth + 1, item.slug + " inspector clipped off viewport");
    assert.ok(splitCheck.tables >= 2, item.slug + " expected parameter + telemetry compare tables");
    assert.ok(splitCheck.changedRows >= 1, item.slug + " expected changed delta rows");

    // 3. Upload valid agent session JSON via file picker
    const picker = await page.waitForSelector('#sd-session input[type="file"]');
    await picker.uploadFile(sessionJsonPath);
    await page.waitForFunction(() => document.getElementById("sd-session-btn")?.dataset.draft === "true");
    const overlayState = await page.evaluate(() => ({
      xss: window.__xss,
      banner: document.querySelector("#sd-session .sd-sess-banner")?.textContent || "",
      subtitle: document.getElementById("sd-subtitle-text")?.textContent || "",
      overlayButtons: document.querySelectorAll('.sd-variant-btn[data-session-overlay="true"]').length,
    }));
    assert.equal(overlayState.xss, undefined, item.slug + " XSS executed!");
    assert.match(overlayState.banner, /unreviewed draft/i);
    assert.match(overlayState.subtitle, /Session edited narration/);
    assert.equal(overlayState.overlayButtons, 1);

    // 4. Negative control: tampered sceneId rejected cleanly without corrupting live session
    const picker2 = await page.waitForSelector('#sd-session input[type="file"]');
    await picker2.uploadFile(tamperedPath);
    await page.waitForFunction(() => (document.querySelector("#sd-session .sd-sess-status")?.textContent || "").includes("Rejected"));
    const afterReject = await page.evaluate(() => window.__studio.session.get());
    assert.equal(afterReject.sceneId, loaded.config.sceneId);

    // 5. Undo / Redo through session API & verify subtitle restores and reapplies
    const undoRedo = await page.evaluate(() => {
      window.__studio.session.undo(); // undo add_note
      window.__studio.session.undo(); // undo update_step_copy
      const restored = document.getElementById("sd-subtitle-text")?.textContent || "";
      window.__studio.session.redo(); // redo update_step_copy
      const reapplied = document.getElementById("sd-subtitle-text")?.textContent || "";
      return { restored, reapplied };
    });
    assert.ok(!undoRedo.restored.includes("Session edited narration"), item.slug + " undo did not restore original narration");
    assert.ok(undoRedo.reapplied.includes("Session edited narration"), item.slug + " redo did not reapply edited narration");

    // 6. Close dialog and verify Play suppresses stale voice clip on edited step (no audio element created)
    await page.click("#sd-session form button");
    await page.evaluate(() => {
      window.__audioCreated = 0;
      const OrigAudio = window.Audio;
      window.Audio = function (...a) { window.__audioCreated++; return new OrigAudio(...a); };
    });
    await page.click("#sd-play");
    const audioCreated = await page.evaluate(() => {
      const n = window.__audioCreated;
      window.__studio.pause();
      return n;
    });
    assert.equal(audioCreated, 0, item.slug + " played stale voice audio despite edited step narration");

    assert.deepEqual(errors, [], item.slug + " browser errors: " + errors.join("; "));
    await page.close();
  }
  console.log("session: passed · 3 lessons, 4 laptop viewports, live baseline deltas, focus, undo/redo, draft overlays, stale-audio suppression, XSS & tamper guards");
} finally {
  try { await browser?.close(); } finally { rmSync(tmp, { recursive: true, force: true }); }
}
