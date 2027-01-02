// /visualize publish <slug>: put a lesson you built on the shelves of the Commons.
//
//   node scripts/publish.mjs <slug> --wing <wing> --shelf <shelf> [--title "..."] [--summary "..."] [--prompt "..."]
//                            [--agent "Claude Code"] [--minutes 14]   optional provenance shown on the card
//   node scripts/publish.mjs <slug> ... --dry-run      build the submission in .publish/<slug>/ and stop
//   node scripts/publish.mjs <slug> --preflight       verify the local record and stop before GitHub
//   node scripts/publish.mjs --shelves                 list every wing and shelf you can publish to
//
// It takes dist/<slug>.html (the built lesson) and the project review.json,
// writes the catalogue card (plate.json), renders a 760 × 460 preview in headless Chrome, films the
// card's moving loop (preview.mp4, only when ffmpeg is installed; the card stays still without it), and opens
// a pull request that adds gallery/commons/<your github>/<slug>/ to Aaryan1524/Visualize. The
// Commons check then runs on that pull request; once it's merged, the plate is live.
// Needs the GitHub CLI signed in (gh auth login) unless --dry-run.
import { projectPath } from "./lib/projects.mjs";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, SLUG, MAX_LESSON_BYTES, loadTaxonomy, isVisualizeLesson, lessonSteps } from "./lib/plates.mjs";
import { checkLesson } from "../src/validation/evidence-check.mjs";
import { extractStudioConfigFromHtml, isSpecPage } from "../src/contracts/embedded.mjs";
import { verifyReviewFile } from "./studio-review.mjs";
import { requireCurrent } from "../src/evidence/source-proof.mjs";
import { checkPlateIdentity } from "../src/sdk/catalog.mjs";
import { checkReviewRecord } from "../src/review/review-record.mjs";
import { reviewerConflicts, validateSpecPublication } from "../src/validation/spec-publication.mjs";
import { launch } from "./lib/browser.mjs";
import { hasFfmpeg, renderLoop } from "./lib/loop.mjs";

const UPSTREAM = "Aaryan1524/Visualize";
const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const preflight = argv.includes("--preflight");
const dry = argv.includes("--dry-run") && !preflight;
const tax = loadTaxonomy();
const die = (msg) => { console.error(`publish: ${msg}`); process.exit(1); };

if (argv.includes("--shelves")) {
  for (const w of tax.raw.wings) console.log(`${w.code}  --wing ${w.id}\n${w.shelves.map((s) => `  ${w.code}·${s.code}  --shelf ${s.id}  ${s.name}: ${s.blurb}`).join("\n")}`);
  process.exit(0);
}

const slug = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1]?.startsWith("--") !== true);
if (!slug || !SLUG.test(slug)) die("give the lesson's slug, e.g. node scripts/publish.mjs mechanical-watch --wing machines --shelf mechanisms");
let project;
try {
  project = projectPath(ROOT, slug);
} catch (err) {
  die(err.message);
}
const lesson = join(ROOT, "dist", `${slug}.html`);
if (!existsSync(lesson)) die(`dist/${slug}.html is missing. Build the lesson first.`);
const html = readFileSync(lesson, "utf8");
if (!isVisualizeLesson(html)) die(`dist/${slug}.html isn't a finished Visualize lesson (no studio director or steps).`);
if (Buffer.byteLength(html) > MAX_LESSON_BYTES) die(`dist/${slug}.html is over 25 MB, the Commons limit.`);

const review = join(project, "review.json");
let config, signedAuthor, approved, signed = false;
try {
  config = extractStudioConfigFromHtml(html);
  checkPlateIdentity(config, slug);
  checkLesson(config);
  requireCurrent(config.evidence);
  if (!dry) {
    const specPage = isSpecPage(html, config);
    const modelPath = arg("--model") ?? (specPage
      ? join(ROOT, "examples", "specs", slug + ".spec.json")
      : join(project, "model.mjs"));
    const result = verifyReviewFile({
      htmlPath: lesson, reviewPath: review, requireEvidence: true,
      shotsDir: arg("--shots") ?? join(project, "shots"),
      modelPath,
      sourcesDir: arg("--sources") ?? join(project, ".sources"),
    });
    if (!result.ok) throw new Error(result.errors.join("\n"));
    if (specPage) {
      const receipt = validateSpecPublication(readFileSync(lesson), {
        spec: JSON.parse(readFileSync(modelPath, "utf8")),
        recordBytes: Buffer.from(JSON.stringify(result.review)),
        author: arg("--author") ?? undefined,
        signatures: "optional",
      });
      if (!receipt.ok) throw Error(receipt.errors.map(e => e.message).join(" "));
      signedAuthor = result.review.publicationAuthor;
    }
    const proof = checkReviewRecord(readFileSync(lesson),result.review);
    // The maintainer reviews the pull request. Signatures only add the expert label.
    signed = proof.authenticated;
    approved = proof.approved;
  }
}
catch (err) { die(err.message + " See references/evidence.md before publishing."); }

if (preflight) { console.log("Local review and source checks passed."); process.exit(0); }

const wing = tax.wings.get(arg("--wing") ?? "");
const shelf = wing?.shelves.get(arg("--shelf") ?? "");
if (!wing || !shelf) die("pick where it goes with --wing and --shelf (see: node scripts/publish.mjs --shelves). To propose a new shelf, open an issue.");

const steps = lessonSteps(html);
const pageTitle = html.match(/<title>([^<]*)<\/title>/)?.[1]?.replace(/&amp;/g, "&") ?? slug;
const exampleBuild = join(project, "build.mjs");
const variants = [...html.matchAll(/"name":"[^"]*","label":"((?:[^"\\]|\\.)*)","defaults"/g)].map((m) => JSON.parse(`"${m[1]}"`));

// who is publishing
let login = "your-github", name = "You";
if (!dry) {
  try {
    login = execFileSync("gh", ["api", "user", "-q", ".login"], { encoding: "utf8" }).trim();
    name = execFileSync("gh", ["api", "user", "-q", ".name // .login"], { encoding: "utf8" }).trim() || login;
  } catch { die("the GitHub CLI isn't signed in. Run: gh auth login"); }
}

if (approved?.length && login !== "your-github") {
  const [conflict] = reviewerConflicts(approved, login);
  if (conflict) die(conflict.message);
}
if (signedAuthor && signedAuthor.toLowerCase() !== login.toLowerCase()) {
  die("The signed publicationAuthor differs from the authenticated GitHub account.");
}

const plate = {
  slug,
  title: arg("--title") ?? pageTitle,
  summary: arg("--summary") ?? steps.slice(0, 3).map((s) => s.title).join(". ") + ".",
  prompt: arg("--prompt") ?? `explain ${pageTitle.replace(/^How /i, "how ").replace(/^Inside /i, "what is inside ")}`,
  wing: wing.id,
  shelf: shelf.id,
  variants,
  voiced: /"audio":"/.test(html),
  author: { name, github: login },
  added: new Date().toISOString().slice(0, 10),
  builtFrom: existsSync(exampleBuild) ? relative(ROOT, exampleBuild).split(sep).join("/") : null,
};
if (arg("--agent")) plate.agent = arg("--agent");
if (arg("--minutes")) plate.buildMinutes = Number(arg("--minutes"));
if (plate.summary.length > 280) plate.summary = plate.summary.slice(0, 277) + "…";

// the submission folder
const out = join(ROOT, ".publish", slug);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(lesson, join(out, "lesson.html"));
if (existsSync(review)) {
  const r = JSON.parse(readFileSync(review, "utf8"));
  try { checkReviewRecord(readFileSync(lesson), r); }
  catch (err) { die("Review cannot be published: " + err.message + ". Recheck the final lesson."); }
  copyFileSync(review, join(out, "review.json"));
}

// preview: the lesson's own first frame with the page chrome hidden, the background keyed out,
// cropped to what is drawn and centred in 760 × 460 (the same cut-out look as the curated plates)
const browser = await launch({ webgl: true });
const page = await browser.newPage();
await page.setViewport({ width: 1520, height: 920 });
await page.goto(pathToFileURL(lesson).href, { waitUntil: "load" });
await page.waitForFunction(() => window.__studio?.steps?.length > 0, { timeout: 30000 });
// The renderer selects and mounts its stage at runtime.
plate.stage = await page.evaluate(() => window.__studio.diagnostics?.().engineKind === "C" || document.querySelector(".ec-svg") ? "2d" : "3d");
try { checkPlateIdentity(config, slug, plate.stage); }
catch (err) { await browser.close(); die(err.message); }
writeFileSync(join(out, "plate.json"), JSON.stringify(plate, null, 2) + "\n");
await page.addStyleTag({ content: `[class^="sd-"]:not(.sd-stage), #sd-callout-svg, .sd-callouts { visibility: hidden !important; } .sd-stage, .sd-stage canvas { visibility: visible !important; }` });
await new Promise((r) => setTimeout(r, 2500));
const shot = Buffer.from(await page.screenshot({ type: "png" })).toString("base64");
// key it out in a blank page: the lesson's own content policy may forbid data: images
const scratch = await browser.newPage();
const cut = await scratch.evaluate(async (b64) => {
  const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, W, H), px = d.data;
  // background = the median colour of the border
  const border = [];
  for (let x = 0; x < W; x += 7) border.push(x * 4, ((H - 1) * W + x) * 4);
  for (let y = 0; y < H; y += 7) border.push(y * W * 4, (y * W + W - 1) * 4);
  const med = (k) => border.map((i) => px[i + k]).sort((a, b) => a - b)[border.length >> 1];
  const bg = [med(0), med(1), med(2)];
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < W * H; i++) {
    const o = i * 4, dist = Math.hypot(px[o] - bg[0], px[o + 1] - bg[1], px[o + 2] - bg[2]);
    const a = Math.max(0, Math.min(1, (dist - 5) / 22));
    px[o + 3] = Math.round(a * 255);
    if (a > 0.3) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  g.putImageData(d, 0, 0);
  if (x1 <= x0) return null;
  const pad = 0.06 * Math.max(x1 - x0, y1 - y0);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W, x1 + pad); y1 = Math.min(H, y1 + pad);
  const out = document.createElement("canvas"); out.width = 760; out.height = 460;
  const s = Math.min(760 / (x1 - x0), 460 / (y1 - y0));
  const w = (x1 - x0) * s, h = (y1 - y0) * s;
  out.getContext("2d").drawImage(c, x0, y0, x1 - x0, y1 - y0, (760 - w) / 2, (460 - h) / 2, w, h);
  return out.toDataURL("image/webp", 0.9).split(",")[1];
}, shot);
await scratch.close();
await page.close();
// the moving card: a few seconds of the model running, the same cut as the curated lessons
let filmed = false;
if (hasFfmpeg()) {
  try {
    const r = await renderLoop(browser, pathToFileURL(lesson).href, { mp4: join(out, "preview.mp4"), stage: plate.stage });
    filmed = true;
    console.log(`publish: filmed the card loop (${(r.bytes / 1024).toFixed(0)} KB)`);
  } catch (e) { console.warn(`publish: couldn't film the card loop (${e.message}); the card will show the still preview.`); }
} else console.warn("publish: ffmpeg isn't installed, so the card will show the still preview. Install ffmpeg and publish again for a moving card.");
if (!filmed) rmSync(join(out, "preview.mp4"), { force: true });
await browser.close();
if (!cut) die("the preview came out blank; is the lesson drawing anything?");
writeFileSync(join(out, "preview.webp"), Buffer.from(cut, "base64"));

console.log(`Submission ready in .publish/${slug}/  (${steps.length} steps, ${(Buffer.byteLength(html) / 1048576).toFixed(1)} MB)`);
console.log(`  shelves as ${wing.code}·${shelf.code}·NNN in ${wing.name} / ${shelf.name}`);
if (dry) { console.log("Dry run: nothing was sent. Check plate.json and preview.webp, then run again without --dry-run."); process.exit(0); }

// open the pull request
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts });
const own = login.toLowerCase() === UPSTREAM.split("/")[0].toLowerCase();
const repo = own ? UPSTREAM : `${login}/Visualize`;
if (!own) {
  sh("gh", ["repo", "fork", UPSTREAM, "--clone=false"]);
  sh("gh", ["repo", "sync", repo, "--source", UPSTREAM]);
}
const work = mkdtempSync(join(tmpdir(), "visualize-publish-"));
sh("git", ["clone", "--depth", "1", "--filter=blob:none", "--sparse", `https://github.com/${repo}.git`, work]);
sh("git", ["-C", work, "sparse-checkout", "set", "gallery/commons"]);
const branch = `commons/${login}/${slug}`;
sh("git", ["-C", work, "checkout", "-b", branch]);
const dest = join(work, "gallery", "commons", login, slug);
mkdirSync(dest, { recursive: true });
for (const f of ["plate.json", "lesson.html", "preview.webp", "preview.mp4", "review.json"]) if (existsSync(join(out, f))) copyFileSync(join(out, f), join(dest, f));
sh("git", ["-C", work, "add", "gallery/commons"]);
sh("git", ["-C", work, "commit", "-m", `Commons: ${plate.title}`]);
sh("git", ["-C", work, "push", "-u", "origin", branch]);
const body = [
  `Adds **${plate.title}** to the Commons, on the ${wing.name} / ${shelf.name} shelf.`,
  "", `> ${plate.summary}`, "",
  `- Prompt: \`/visualize ${plate.prompt}\``,
  `- ${steps.length} steps${plate.voiced ? ", narrated" : ""}; ${plate.stage.toUpperCase()} stage`,
  `- Review record included for the final lesson${signed ? ", signed by two registered reviewers" : ""}`,
  "", "### For the maintainer",
  "The Commons check opens the lesson in a browser. Once it passes, download **lessons-to-review** from its run page, open the file and check:",
  "- [ ] The first view makes the idea clear without instructions",
  "- [ ] The facts and numbers agree with the sources under Evidence",
  "- [ ] Every step, control and challenge does what its text says",
  "- [ ] The author may share everything in it",
  "", "Merging publishes the lesson. If it isn't ready, say what to change on this pull request.",
  "", "Published with `/visualize publish`.",
].join("\n");
sh("gh", ["pr", "create", "--repo", UPSTREAM, "--head", `${own ? "" : `${login}:`}${branch}`, "--title", `Commons: ${plate.title}`, "--body", body]);
rmSync(work, { recursive: true, force: true });
