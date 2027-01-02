// The Commons intake check: runs on every pull request that adds or changes a community plate.
//
//   node scripts/check-commons.mjs --all                         check every community plate
//   node scripts/check-commons.mjs --author <github> --files <list.txt>
//        CI mode: <list.txt> holds the paths the pull request changes, one per line. Every path
//        must sit inside gallery/commons/<author>/, so a submission can only add its own plates.
//
// A plate passes when: its catalogue card is valid; its lesson was built by Visualize; it is at
// most 25 MB; it opens in a real browser with no errors and no network requests (lessons work
// offline, so any request is either a bug or a tracker); and its preview is 760 × 460.
// Submissions require a current author-supplied review for the exact final HTML. The maintainer who
// merges the pull request approves it. Signatures are optional, and any that are present must be valid.
//   --save <dir>   also write a sandboxed, offline copy of each passing lesson for the maintainer to open
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { SITE, GITHUB_LOGIN, reviewCopy, loadTaxonomy, loadPlates, validatePlate, isVisualizeLesson, lessonSteps, reviewFor, offlineLesson } from "./lib/plates.mjs";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { launch } from "./lib/browser.mjs";
import { benchmarkCases, runBenchmarks } from "../src/review/benchmarks.mjs";
import { extractStudioConfigFromHtml, isSpecPage } from "../src/contracts/embedded.mjs";
import { reviewerConflicts, verifyCommonsSpec } from "../src/validation/spec-publication.mjs";
import { checkLesson, auditStates, replayCases } from "../src/validation/evidence-check.mjs";
import { LOOP } from "./lib/loop.mjs";

const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const author = arg("--author");
// --site: check another checkout's gallery (CI runs this script from main against the pull request's files)
const site = arg("--site") ? resolve(arg("--site")) : SITE;
const filesArg = arg("--files");
const saveDir = arg("--save");
const failures = [];
const report = [];

let wanted = null; // folder keys "<login>/<slug>" to check
if (filesArg) {
  if (!author || !GITHUB_LOGIN.test(author)) throw new Error("--author <github login> is required with --files");
  const changed = readFileSync(filesArg, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
  wanted = new Set();
  for (const f of changed) {
    const m = f.match(/^gallery\/commons\/([^/]+)\/([^/]+)\/(plate\.json|lesson\.html|preview\.webp|preview\.mp4|review\.json)$/);
    if (!m) { failures.push(`${f}: a Commons pull request may only add plate.json, lesson.html, preview.webp, preview.mp4 and review.json under gallery/commons/${author}/<slug>/`); continue; }
    if (m[1].toLowerCase() !== author.toLowerCase()) { failures.push(`${f}: you can only publish into gallery/commons/${author}/`); continue; }
    wanted.add(`${m[1]}/${m[2]}`);
  }
}

const tax = loadTaxonomy(site);
const all = loadPlates(site);
const community = all.filter((p) => p.source === "community" && (!wanted || wanted.has(`${p._login}/${p._folderSlug}`)));
if (wanted) for (const key of wanted) if (!community.some((p) => `${p._login}/${p._folderSlug}` === key)) {
  if (existsSync(join(site, "commons", key))) failures.push(`gallery/commons/${key}: plate.json is missing`);
}
const slugOwners = new Map();
for (const p of all) slugOwners.set(p.slug, [...(slugOwners.get(p.slug) ?? []), p]);

const browser = community.length ? await launch({ webgl: true }) : null;
for (const p of community) {
  const where = `gallery/commons/${p._login}/${p._folderSlug}`;
  const bad = validatePlate(p, tax, site).map((b) => `${where}: ${b}`);
  if ((slugOwners.get(p.slug) ?? []).length > 1) bad.push(`${where}: the slug "${p.slug}" is already on the shelves; pick another`);
  let steps = 0, config;
  const lessonFile = join(site, p.lesson);
  if (existsSync(lessonFile)) {
    const html = readFileSync(lessonFile, "utf8");
    if (!isVisualizeLesson(html)) bad.push(`${where}: lesson.html was not built by Visualize (no studio director or step list)`);
    steps = lessonSteps(html).length;
    try {
      config = extractStudioConfigFromHtml(html);
      checkLesson(config);
      if (!bad.length && isSpecPage(html, config)) {
        verifyCommonsSpec(readFileSync(lessonFile),
          readFileSync(join(site, "commons", p._login, p._folderSlug, "review.json")), p._login);
      }
    }
    catch (err) { bad.push(where + ": " + err.message); }
  }
  const review = reviewFor(p, site);
  if (!["unsigned", "authenticated"].includes(review.status)) {
    bad.push(where + ": " + review.why.replace(/[\r\n|]/g, " "));
  } else if (review.approved.length) {
    // Whatever kind of page it is, nobody signs their own lesson.
    for (const { message } of reviewerConflicts(review.approved, p._login)) {
      const line = where + ": " + message;
      if (!bad.includes(line)) bad.push(line);
    }
  }
  if (!bad.length && browser) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    const errors = [], network = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("requestfailed", (r) => { if (r.failure()?.errorText === "csp") network.push(r.url()); });
    // the offline policy blocks some requests before they exist as requests; its violations name them
    page.on("console", (m) => {
      const hit = m.text().match(/(?:Connecting to|Refused to (?:load|connect to)[^']*) '([^']+)' violates the following Content Security Policy/);
      if (hit) network.push(hit[1]);
    });
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const u = req.url();
      if (/^(file|data|blob|about):/.test(u)) return req.continue();
      network.push(u);
      req.abort();
    });
    try {
      // test the copy the site will serve: the lesson locked offline by its content policy
      const locked = join(mkdtempSync(join(tmpdir(), "commons-")), "lesson.safe.html");
      writeFileSync(locked, offlineLesson(readFileSync(lessonFile, "utf8")));
      await page.goto(pathToFileURL(locked).href, { waitUntil: "load", timeout: 60000 });
      await page.waitForFunction(() => window.__studio && window.__studio.steps?.length > 0, { timeout: 30000 });
      await page.evaluate(`(${auditStates.toString()})(STUDIO_CONFIG, simModel)`);
      await page.evaluate(runBenchmarks, benchmarkCases(config.evidence.domain), config.variants);
      if (config.evidence.version === 2) await page.evaluate(replayCases, config.evidence.cases, config.controls);
      // watch it run for a while; the content policy blocks anything later at runtime anyway
      await new Promise((r) => setTimeout(r, 8000));
      const blank = await browser.newPage();
      const pv = await blank.evaluate(async (src) => {
        const img = new Image(); img.src = src;
        try { await img.decode(); return [img.naturalWidth, img.naturalHeight]; } catch { return null; }
      }, `data:image/webp;base64,${readFileSync(join(site, p.preview)).toString("base64")}`);
      if (!pv) bad.push(`${where}: preview.webp does not open as an image`);
      else if (pv[0] !== 760 || pv[1] !== 460) bad.push(`${where}: preview.webp is ${pv[0]} × ${pv[1]}; it must be 760 × 460`);
      // the optional card loop: a short, silent 760 × 460 MP4 (H.264) that Chrome can play
      const loopFile = join(site, "commons", p._login, p._folderSlug, "preview.mp4");
      if (existsSync(loopFile)) {
        const buf = readFileSync(loopFile);
        if (buf.length > LOOP.maxBytes) bad.push(`${where}: preview.mp4 is ${(buf.length / 1048576).toFixed(1)} MB; the limit is ${LOOP.maxBytes / 1048576} MB`);
        else if (buf.toString("latin1", 4, 8) !== "ftyp") bad.push(`${where}: preview.mp4 is not an MP4 file`);
        else if (/hdlr[\s\S]{8}soun/.test(buf.toString("latin1"))) bad.push(`${where}: preview.mp4 has a sound track; the card loop must be silent`);
        else {
          const lv = await blank.evaluate(async (src) => {
            const v = document.createElement("video"); v.muted = true; v.preload = "metadata"; v.src = src;
            try {
              await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error("no decode")); setTimeout(() => rej(new Error("timeout")), 15000); });
              return [v.videoWidth, v.videoHeight, v.duration];
            } catch { return null; }
          }, `data:video/mp4;base64,${buf.toString("base64")}`);
          if (!lv) bad.push(`${where}: preview.mp4 does not play in Chrome (it must be H.264 video)`);
          else if (lv[0] !== LOOP.w || lv[1] !== LOOP.h) bad.push(`${where}: preview.mp4 is ${lv[0]} × ${lv[1]}; it must be ${LOOP.w} × ${LOOP.h}`);
          else if (!(lv[2] >= 2 && lv[2] <= 12)) bad.push(`${where}: preview.mp4 runs ${lv[2].toFixed(1)} s; a card loop runs 2–12 s`);
        }
      }
      await blank.close();
    } catch (e) {
      bad.push(`${where}: the lesson did not start in a browser (${e.message.split("\n")[0]})`);
    }
    if (errors.length) bad.push(`${where}: the lesson threw ${errors.length} error(s), first: ${errors[0]}`);
    if (network.length) bad.push(`${where}: the lesson tried to load ${network.length} thing(s) from the network, first: ${network[0]}. Lessons must work offline.`);
    await page.close();
  }
  if (!bad.length && saveDir) {
    mkdirSync(saveDir, { recursive: true });
    writeFileSync(join(saveDir, `${p._login}--${p.slug}.html`), reviewCopy(p, readFileSync(lessonFile, "utf8")));
  }
  failures.push(...bad);
  report.push(`| ${bad.length ? "✗" : "✓"} | \`${p._login}/${p.slug}\` | ${p.title.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ")} | ${p.wing} / ${p.shelf} | ${steps} | ${review.authenticated ? "Expert verified" : review.status === "unsigned" ? "Needs the maintainer's review" : `Record rejected (${review.why.replace(/[\r\n|]/g, " ")})`} |`);
}
await browser?.close();

const summary = [
  `### The Commons intake check`,
  community.length ? `| | Plate | Title | Shelf | Steps | Review |\n|---|---|---|---|---|---|\n${report.join("\n")}` : "_No community plates in this change._",
  failures.length ? `\n**${failures.length} problem(s) to fix:**\n${failures.map((f) => `- ${f}`).join("\n")}` : `\nThe automated checks pass. They can't judge whether a lesson is true or clear, so the maintainer reviews it next. Merging publishes it.`,
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
process.exit(failures.length ? 1 : 0);
