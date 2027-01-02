#!/usr/bin/env node
// Films the moving card loops for the curated lessons: gallery/loops/<slug>.mp4 and its first frame
// <slug>.webp, plus the "Inside a lesson" clip on the Overview (gallery/media/inside-lesson.mp4).
// Community lessons bring their own loop (scripts/publish.mjs films it as preview.mp4).
//
//   node scripts/render-loops.mjs                 every curated lesson that has no loop yet
//   node scripts/render-loops.mjs --all           film them all again
//   node scripts/render-loops.mjs v6-engine ...   just these
//   node scripts/render-loops.mjs --inside        the Overview's "Inside a lesson" clip
//
// Needs ffmpeg on PATH and Google Chrome (H.264), the same browser the other scripts use.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launch } from "./lib/browser.mjs";
import { LOOP, hasFfmpeg, renderLoop } from "./lib/loop.mjs";
import { SITE, loadPlates } from "./lib/plates.mjs";

const args = process.argv.slice(2);
if (!hasFfmpeg()) { console.error("render-loops: ffmpeg is not on PATH."); process.exit(1); }
const all = args.includes("--all"), inside = args.includes("--inside");
const only = args.filter((a) => !a.startsWith("--"));
const plates = loadPlates().filter((p) => p.source === "curated")
  .filter((p) => (only.length ? only.includes(p.slug) : !inside || all))
  .filter((p) => all || only.length || !existsSync(join(SITE, "loops", `${p.slug}.mp4`)));

const browser = await launch({ webgl: true });
let failed = 0;
try {
  for (const p of plates) {
    const t = Date.now();
    try {
      const r = await renderLoop(browser, pathToFileURL(join(SITE, p.lesson)).href, {
        mp4: join(SITE, "loops", `${p.slug}.mp4`), poster: join(SITE, "loops", `${p.slug}.webp`), stage: p.stage, step: p.loopStep ?? 0,
      });
      const warn = r.bytes > LOOP.maxBytes ? "  (over the size budget)" : "";
      console.log(`${p.slug}: ${(r.bytes / 1024).toFixed(0)} KB in ${((Date.now() - t) / 1000).toFixed(0)} s${warn}`);
    } catch (e) { failed++; console.error(`${p.slug}: ${e.message}`); }
  }
  if (inside) {
    // the same lesson, step and size as the marks on the Overview were placed against: the jet engine at "Giant fan", 1440 × 900
    const r = await renderLoop(browser, pathToFileURL(join(SITE, "lessons", "turbofan-studio.html")).href, {
      mp4: join(SITE, "media", "inside-lesson.mp4"), poster: join(SITE, "media", "inside-lesson.webp"),
      whole: true, captions: true, stage: "2d", step: 1, viewport: [1440, 900], size: [1440, 900], crf: 29,
    });
    console.log(`inside-lesson: ${(r.bytes / 1024).toFixed(0)} KB`);
  }
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
