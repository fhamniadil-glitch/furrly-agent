// Builds the public site (gallery/) from the lesson catalogue.
//
//   node scripts/build-site.mjs            write data/catalog.json and every generated page
//   node scripts/build-site.mjs --check    validate only; exit 1 on any problem
//
// Hand-written: gallery/assets/*, gallery/catalog/*, gallery/lessons/*, gallery/previews/*,
// gallery/commons/<github>/<slug>/*. Everything else this script owns and rewrites.
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { inspectPlate } from "../src/sdk/catalog.mjs";
import { communityReview } from "../src/review/status.mjs";
import { SITE, loadTaxonomy, loadPlates, validatePlate, lessonSteps, assignCallNumbers, isVisualizeLesson, offlineLesson } from "./lib/plates.mjs";

const CHECK = process.argv.includes("--check");
const REPO = "https://github.com/Aaryan1524/Visualize";
const SITE_URL = "https://aaryan1524.github.io/Visualize/";
const VERSION = JSON.parse(readFileSync(join(SITE, "..", "package.json"), "utf8")).version;

// ---------------------------------------------------------------- catalogue
const tax = loadTaxonomy();
const plates = loadPlates();
const problems = [];
const seen = new Map();
for (const p of plates) {
  const where = p.source === "community" ? `commons/${p._login}/${p._folderSlug}` : `catalog/plates/${p.slug}.json`;
  for (const b of validatePlate(p, tax)) problems.push(`${where}: ${b}`);
  if (seen.has(p.slug)) problems.push(`${where}: slug "${p.slug}" is already used by ${seen.get(p.slug)}`);
  seen.set(p.slug, where);
  try {
    const { bytes, manifest } = inspectPlate(SITE, p);
    const html = bytes.toString("utf8");
    if (!isVisualizeLesson(html)) problems.push(`${where}: ${p.lesson} is not a lesson built by Visualize`);
    p.stepList = lessonSteps(html);
    p.sizeMB = +(bytes.length / 1048576).toFixed(1);
    p.review = manifest.review;
    p.engine = manifest.engine;
    p.evidenceStatus = manifest.evidenceStatus;
    if (!p.stepList.length) problems.push(`${where}: no steps found in ${p.lesson}`);
  } catch (error) {
    problems.push(`${where}: ${error.message}`);
  }
}
if (problems.length) {
  console.error(`The Stacks has ${problems.length} problem(s):\n  ` + problems.join("\n  "));
  process.exit(1);
}
assignCallNumbers(plates, tax);
for (const p of plates) {
  // Merging was the maintainer's approval. It covers only the bytes in the review record.
  if (p.source === "community") {
    const merged = communityReview(p.review);
    if (!merged) throw Error("The Commons review does not cover " + p.slug + " (" + p.review.why + ")");
    p.review = merged;
  }
  const r = p.review;
  // community lessons are only ever served locked offline (see OFFLINE_CSP); the deploy leaves out the raw file
  if (p.source === "community" && !CHECK) {
    const safe = p.lesson.replace(/lesson\.html$/, "lesson.safe.html");
    writeFileSync(join(SITE, safe), offlineLesson(readFileSync(join(SITE, p.lesson), "utf8")));
    p.lesson = safe;
  }
  p.reviewed = r.reviewed;
  p.reviewByAuthor = p.source === "community";
  // the moving card: a curated lesson's loop is filmed by render-loops.mjs; a community lesson brings preview.mp4
  const loop = p.source === "community" ? `commons/${p._login}/${p._folderSlug}/preview.mp4` : `loops/${p.slug}.mp4`;
  if (existsSync(join(SITE, loop))) {
    p.loop = loop;
    const still = loop.replace(/\.mp4$/, ".webp");
    p.poster = p.source === "community" ? p.preview : existsSync(join(SITE, still)) ? still : p.preview;
  }
  p.url = `library/${p.wing}/${p.shelf}/${p.slug}/`;
}
plates.sort((a, b) => a.wing.localeCompare(b.wing) || a.shelf.localeCompare(b.shelf) || a.seq - b.seq);
// shelf order follows the taxonomy, not the alphabet
const wingOrder = [...tax.wings.keys()];
const shelfOrder = (w) => [...tax.wings.get(w).shelves.keys()];
plates.sort((a, b) => wingOrder.indexOf(a.wing) - wingOrder.indexOf(b.wing) || shelfOrder(a.wing).indexOf(a.shelf) - shelfOrder(b.wing).indexOf(b.shelf) || a.seq - b.seq);

// One measured run. Keep the public summary and detailed breakdown in sync.
const receipt = "media/black-hole-run.json";
const run = JSON.parse(readFileSync(join(SITE, receipt), "utf8"));
const [model] = run.models;
const cost = ((model.input - model.cached) * model.ratesPerMillion.input +
  model.cached * model.ratesPerMillion.cached + model.output * model.ratesPerMillion.output) / 1e6;
if (run.models.length !== 1 || model.cached > model.input || model.input + model.output !== run.totalTokens ||
    model.total !== run.totalTokens || cost !== run.estimatedUsd || !Number.isSafeInteger(run.durationMs) || run.durationMs <= 0) {
  throw Error("Inconsistent black hole benchmark receipt");
}
const minutes = Math.floor(run.durationMs / 60000);
const seconds = run.durationMs % 60000 / 1000;
const elapsed = `${minutes}m ${Math.floor(seconds)}s`;
const price = `$${cost.toFixed(2)}`;
const formatCount = n => n.toLocaleString("en-US");

if (CHECK) {
  console.log(`The Stacks: ${plates.length} plates OK (${plates.filter((p) => p.source === "community").length} from the Commons).`);
  process.exit(0);
}

const count = (w, s) => plates.filter((p) => p.wing === w && (!s || p.shelf === s)).length;
const catalog = {
  generated: new Date().toISOString().slice(0, 10),
  version: VERSION,
  repo: REPO,
  wings: tax.raw.wings.map((w) => ({
    id: w.id, code: w.code, name: w.name, blurb: w.blurb, count: count(w.id),
    shelves: w.shelves.map((s) => ({ id: s.id, code: s.code, name: s.name, blurb: s.blurb, count: count(w.id, s.id) })),
  })),
  plates: plates.map((p) => ({
    slug: p.slug, call: p.call, title: p.title, summary: p.summary, prompt: p.prompt,
    wing: p.wing, shelf: p.shelf, stage: p.stage, steps: p.stepList.length, tabs: p.stepList.map((s) => s.tab),
    variants: p.variants ?? [], voiced: !!p.voiced, reviewed: p.reviewed,
    review: p.review, engine: p.engine, evidenceStatus: p.evidenceStatus, source: p.source,
    author: { name: p.author.name, github: p.author.github ?? null }, added: p.added,
    url: p.url, lesson: p.lesson, preview: p.preview, loop: p.loop ?? null, sizeMB: p.sizeMB, featured: !!p.featured,
    stepList: p.stepList.map((s) => [s.tab, s.title]), reviewByAuthor: p.reviewByAuthor,
  })),
};



// ---------------------------------------------------------------- helpers
// Four pages and a constant-height rail. Every page sets <base href> to the site root, so one link works
// from any page whether the site is served at / or /Visualize/ (SITE_BASE). Lessons never appear in the
// rail: they live in the manifest (data/lessons.json), the library grid and the command palette.
const ROOT_PATH = process.env.SITE_BASE ?? "/Visualize/";
const ISSUES = `${REPO}/issues/new?title=${encodeURIComponent("Lesson request: how … works")}`;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const wingOf = (id) => tax.wings.get(id);
const shelfOf = (w, s) => tax.wings.get(w).shelves.get(s);
const fileHash = (rel) => createHash("sha256").update(readFileSync(join(SITE, rel))).digest("hex").slice(0, 10);
const ASSET_V = { css: fileHash("assets/site.css"), js: fileHash("assets/app.js") };
const official = plates.filter((p) => p.source !== "community");
const community = plates.filter((p) => p.source === "community");
const openWings = catalog.wings.filter((w) => w.count);
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const bySlug = (s) => plates.find((p) => p.slug === s);
const reviewedCount = official.filter((p) => p.reviewed).length;

const PAGES = [
  { key: "home", label: "Overview", href: "" },
  { key: "library", label: "Library", href: "library/" },
  { key: "community", label: "Community", href: "community/" },
  { key: "how", label: "How I built it", href: "how-i-built-it/" },
];

const written = [];
function write(rel, html) {
  const file = join(SITE, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  written.push(rel);
}

/** Section anchors of a page, read from its own h2[id] headings, so the rail can never drift from them. */
function sectionsOf(main) {
  const out = [];
  for (const m of main.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)) {
    const id = m[1].match(/\bid="([^"]+)"/)?.[1];
    if (!id || /\bdata-nospy\b/.test(m[1])) continue;
    let text = m[2].replace(/<span class="soft">[\s\S]*?<\/span>/g, "");
    for (let prev; prev !== text;) { prev = text; text = text.replace(/<[^<>]*>/g, ""); } // until no tag is left
    const label = m[1].match(/\bdata-label="([^"]+)"/)?.[1] ?? text.trim();
    // one pass over the entities, so "&amp;lt;" becomes "&lt;" and not "<"; the rail escapes labels again when it prints them
    out.push({ id, label: label.replace(/&(amp|lt|gt|quot);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[e]) });
  }
  return out;
}

function rail(page, main) {
  const sub = sectionsOf(main);
  const href = PAGES.find((pg) => pg.key === page)?.href ?? "";
  const links = PAGES.map((pg) => `<li><a href="${pg.href}" data-nav data-page="${pg.key}"${pg.key === page ? ' aria-current="page"' : ""}>${pg.label}</a></li>`).join("");
  return `<header class="topbar"><a class="wordmark" href="" data-nav>Visualize</a><button type="button" class="tb-btn" data-palette aria-label="Find a lesson">Find <kbd>/</kbd></button><button type="button" class="tb-btn" data-menu aria-expanded="false" aria-controls="rail">Menu</button></header>
  <nav class="rail" id="rail" aria-label="Site">
    <a class="wordmark" href="" data-nav aria-label="Visualize, home">Visualize</a>
    <ul class="pages">${links}</ul>
    <div class="onpage"${sub.length ? "" : " hidden"}><p class="onpage-label">On this page</p><ol class="spy" data-spy>${sub.map((x) => `<li><a href="${href}#${x.id}" data-nav data-spy-id="${x.id}">${esc(x.label)}</a></li>`).join("")}</ol></div>
    <div class="rail-foot">
      <button type="button" data-palette>Find a lesson <kbd>/</kbd></button>
      <a href="#install" data-nav data-install>Install</a>
      <a href="${REPO}" rel="noopener">GitHub ↗</a>
    </div>
  </nav>`;
}

function shell({ rel, page, path, open, domain, title, description, main, image }) {
  const canonical = SITE_URL + rel.replace(/index\.html$/, "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <base href="${ROOT_PATH}">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(SITE_URL + (image ?? "media/hero-turbofan.jpg"))}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='5' fill='%23181816'/%3E%3C/svg%3E">
  <link rel="preload" href="fonts/ballet-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="assets/site.css?v=${ASSET_V.css}">
</head>
<body>
  <div class="page">
  ${rail(page, main)}
    <main id="main" class="main" data-page="${page}" data-path="${esc(path)}"${open ? ` data-open="${esc(open)}"` : ""}${domain ? ` data-domain="${esc(domain)}"` : ""}>
${main}
    </main>
  </div>
  <script src="assets/app.js?v=${ASSET_V.js}" defer></script>
</body>
</html>
`;
}

const modeOf = (p) => (p.stage === "2d" ? "2D" : "3D");
/**
 * A lesson's picture: its first frame, and over it the loop of the model running, which app.js
 * loads and plays only while it is on screen (and never under reduced motion).
 */
const fig = (p, lazy = true) => `<span class="fig"><img src="${esc(p.poster ?? p.preview)}" alt="" width="760" height="460"${lazy ? ' loading="lazy"' : ""} decoding="async">${p.loop ? `<video data-loop="${esc(p.loop)}" muted loop playsinline preload="none" disablepictureinpicture aria-hidden="true" tabindex="-1"></video>` : ""}</span>`;
/** A lesson card: the render on the paper, its title, one line, and a quiet mono footer. */
const reviewLine = (p) => `<span class="review-line" data-review="${p.review.status}" title="${esc(p.review.why)}">${esc(p.review.label)}</span>`;
const card = (p, { provenance = false } = {}) => {
  const line = (toks) => toks.filter(Boolean).map((t) => `<span class="tok">${esc(t)}</span>`).join('<span class="sep"> · </span>');
  // community cards carry provenance on its own line, so a long handle or agent name never orphans a word
  const foot = provenance
    ? `<span class="line">${line([shelfOf(p.wing, p.shelf).name, `${p.stepList.length} steps`, modeOf(p)])}</span><span class="line">${line([`@${p.author.github}`, p.agent, p.buildMinutes ? `${p.buildMinutes} min build` : null])}</span><span class="line">${reviewLine(p)}</span>`
    : `${line([shelfOf(p.wing, p.shelf).name, `${p.stepList.length} steps`, modeOf(p)])} · ${reviewLine(p)}`;
  return `<a class="card" href="${p.url}" data-lesson="${p.slug}" data-domain="${p.wing}" data-mode="${p.stage}">
  <span class="card-fig">${fig(p)}</span>
  <span class="card-title">${esc(p.title)}</span>
  <span class="card-sum">${esc(p.summary)}</span>
  <span class="card-foot">${foot}</span>
</a>`;
};
const grid = (list, opts) => `<div class="grid">${list.map((p) => card(p, opts)).join("")}</div>`;
const copyLine = (cmd) => `<button type="button" class="cmd" data-copy="${esc(cmd)}"><code>${esc(cmd)}</code><span data-copy-label>copy</span></button>`;
const filterBar = (list) => {
  const wings = openWings.filter((w) => list.some((p) => p.wing === w.id));
  return `<div class="filters" data-filters>
        <div class="pills" role="group" aria-label="Field"><button type="button" data-f-domain="" aria-pressed="true">All <span>${list.length}</span></button>${wings.map((w) => `<button type="button" data-f-domain="${w.id}" aria-pressed="false">${esc(w.name)} <span>${list.filter((p) => p.wing === w.id).length}</span></button>`).join("")}</div>
        <div class="pills mode" role="group" aria-label="Kind"><button type="button" data-f-mode="" aria-pressed="true">All</button><button type="button" data-f-mode="3d" aria-pressed="false">3D</button><button type="button" data-f-mode="2d" aria-pressed="false">2D</button></div>
      </div>
      <p class="none" data-none hidden>Nothing here matches both filters. <button type="button" data-f-reset>Show everything</button></p>`;
};
const AGENT_TABS = `<p class="tabs" data-agents><button type="button" aria-pressed="true" data-agent="claude">Claude Code</button><button type="button" aria-pressed="false" data-agent="codex">Codex</button><button type="button" aria-pressed="false" data-agent="agy">Antigravity</button></p>
          <div class="cmds"><div data-cmd="clone"></div><div data-cmd="deps"></div><div data-cmd="ask"></div></div>`;
const COLOPHON = `<footer class="colophon"><p><em>Built by Aaryan Gajula because walls of AI text are a terrible way to learn how machines work. Open source — install it, break it, or publish a lesson.</em></p><p class="soft">Visualize v${esc(VERSION)} · MIT · <a href="${REPO}">source</a></p></footer>`;
const pageSections = [];

// ---------------------------------------------------------------- page 1: Visualize
{
  const raptor = bySlug("raptor-engine") ?? official[0];
  const a3 = bySlug("turbofan-studio") ?? official.find((p) => p.stage === "3d");
  const c2 = official.find((p) => p.stage === "2d");
  const inside = [
    [1, 33.5, 47, "A model you can turn", "Drag to orbit, scroll to zoom. Parts are named with at most two labels a step, so the drawing never turns into a parts list."],
    [2, 37.6, 3.8, "A step rail", "Five to seven steps, one idea each. Jump to any of them; the camera and the highlighted part move with you."],
    [3, 24.2, 86.5, "Spoken and written narration", "Every step is read aloud by a voice that runs offline. Captions start off; press CC or C to read along under the model."],
    [4, 69.8, 3.6, "Live readouts", "Quiet mono numbers in the corner, computed by the same model that moves the parts."],
    [5, 63.4, 95.3, "Controls and a challenge", "Switch variants (here Airliner and Fighter), open Tune to drag the inputs, then take a challenge the model checks."],
  ];
  const main = `
      <h1 class="vh">Visualize</h1>
      <section class="hero">
        <h2 id="overview" data-nospy class="display">Lessons, not <em>walls of text</em>.</h2>
        <p class="lede">Visualize is a skill for Claude Code, Codex and Antigravity. Ask how something works in one line, and your agent builds a model you can turn, a narrator who walks you through it, and numbers that move when you do — one HTML file you keep.</p>
        <ol class="flow">
          <li><span class="n">1</span><b>Ask in one line</b><span class="soft"><span class="mono">/visualize how black holes bend light</span></span></li>
          <li><span class="n">2</span><b>Your agent builds it</b><span class="soft">a tested model, a 3D or 2D scene, five to seven narrated steps</span></li>
          <li><span class="n">3</span><b>Two fresh reviewers check it</b><span class="soft">one for the facts, one for the design, before you see it</span></li>
        </ol>
        <p class="links"><a href="library/" data-nav>Browse the library</a><a href="community/#publish" data-nav>Publish yours</a><a href="#install" data-nav>Install ↓</a></p>
      </section>
      <figure class="disk" data-disk="./black-hole.js?v=${fileHash("assets/black-hole.js")}">
        <h2 id="black-hole" data-label="Black hole preview">The edge of a black hole</h2>
        <div class="disk-stage">
          <img src="media/black-hole.webp" width="1944" height="1080" alt="A bright disk of gas curves over and under a black hole’s shadow" fetchpriority="high">
          <canvas hidden width="1296" height="720" role="img" aria-label="Light from the far side of a black hole’s disk bends around its shadow"></canvas>
        </div>
        <figcaption>
          <div class="disk-controls" hidden>
            <label class="slider"><span>Viewing angle</span><input type="range" min="5" max="24" step="1" value="14"><output>14°</output></label>
            <button type="button" aria-label="Pause disk animation">Pause</button>
          </div>
          <a class="go" href="#time" data-nav>${elapsed} to build · ${price} estimated ↘</a>
        </figcaption>
        <p class="note">Light from the far side of the disk bends around the black hole, forming the bright arch. This preview assumes zero spin and charge. Color and motion are illustrative.</p>
      </figure>
      <section class="sec">
        <h2 id="ask">Ask in one line</h2>
        <p class="prose">Name the thing and ask how it works. The agent picks the medium: a 3D cutaway for anything you could hold, a 2D instrument for ideas you can't.</p>
        <div class="asks">
          <div>${copyLine("/visualize explain how a black hole bends light")}<span class="soft">Astrophysics · <a href="#black-hole" data-nav>See the preview ↑</a></span></div>
          <div>${copyLine("/visualize explain how a Raptor rocket engine works")}<span class="soft">Aerospace · 3D cutaway</span></div>
          <div>${copyLine("/visualize explain how an EUV lithography machine prints a chip")}<span class="soft">Hardware · 3D cutaway</span></div>
          <div>${copyLine("/visualize explain how an LRU cache achieves O(1) lookup and eviction")}<span class="soft">Software · 2D rails</span></div>
          <div>${copyLine("/visualize explain how multi-agent orchestration works")}<span class="soft">Systems · 2D rails</span></div>
        </div>
      </section>
      <section class="sec">
        <h2 id="inside">Inside a lesson</h2>
        <div class="inside">
          <div class="inside-shot"><span class="fig"><img src="media/inside-lesson.webp" alt="The jet engine lesson at step 2, Giant fan, with captions switched on" width="1440" height="900" loading="lazy"><video data-loop="media/inside-lesson.mp4" muted loop playsinline preload="none" disablepictureinpicture aria-hidden="true" tabindex="-1"></video></span>${inside.map(([n, x, y]) => `<span class="mark" style="left:${x}%;top:${y}%">${n}</span>`).join("")}</div>
          <ol class="inside-key">${inside.map(([n, , , t, d]) => `<li><span class="n">${n}</span><b>${t}</b><span>${d}</span></li>`).join("")}</ol>
        </div>
      </section>
      <section class="sec">
        <h2 id="engines">3D cutaways &amp; 2D rails</h2>
        <div class="pair">
          <div>${card(a3)}<p class="note">Physical things go to Engine A: Three.js, orthographic, matte clay with the casing cut away where it teaches. Air and flame are volumetric shaders, not tubes.</p></div>
          <div>${card(c2)}<p class="note">Ideas go to Engine C: tactile instruments on drafting paper — switchboard strips, milled rails, packet pipes and one active thread at a time.</p></div>
        </div>
        <p class="more"><a href="library/" data-nav>See all ${plural(plates.length, "lesson")} in the library →</a></p>
      </section>
      <section class="sec">
        <h2 id="numbers">Numbers that answer back</h2>
      <figure class="live" data-live data-slug="${raptor.slug}" data-src="${esc(raptor.lesson)}">
        <div class="live-stage"><img class="live-poster" src="${esc(raptor.preview)}" alt="${esc(raptor.title)}" width="760" height="460"></div>
        <figcaption class="live-bar">
          <label class="slider"><span>Throttle</span><input type="range" min="40" max="100" step="1" value="100" data-throttle disabled><output data-throttle-out>100 %</output></label>
          <dl class="readouts" data-readouts><div><dt>Chamber</dt><dd>—</dd></div><div><dt>Thrust</dt><dd>—</dd></div><div><dt>Isp</dt><dd>—</dd></div></dl>
          <a href="${raptor.url}" data-lesson="${raptor.slug}" class="go">Open the full ${raptor.stepList.length}-step lesson →</a>
        </figcaption>
      </figure>

        <div class="split">
          <div class="prose">
            <p>The pipeline starts a lesson with one pure function, <span class="mono">simModel(params, variant, t)</span>, and its unit tests, before any scene exists. The animation, the readouts in the corner and the end-of-lesson challenge all call it. There is no second copy of the physics to fall out of step.</p>
            <p>So when you drag the Raptor's throttle above, the chamber pressure, thrust and Isp you read are the values the plume is drawn from. The headless check fails a lesson outright if any readout shows <span class="mono">NaN</span> or a <span class="mono">?</span> placeholder.</p>
          </div>
          <pre class="code"><code>${esc([
            "// examples/raptor-engine/build.mjs",
            "controls: [",
            "  { id: \"throttlePct\", label: \"Throttle\",",
            "    min: 40, max: 100, unit: \"%\" },",
            "],",
            "telemetry: [",
            "  { id: \"chamberBar\", label: \"Chamber\",",
            "    formatSrc: \"(s) => `${s.chamberBar} bar`\" },",
            "  { id: \"thrustKn\", label: \"Thrust\",",
            "    formatSrc: \"(s) => `${s.thrustKn} kN`\" },",
            "],",
          ].join("\n"))}</code></pre>
        </div>
      </section>
      <section class="sec">
        <h2 id="reviewers">Two fresh reviewers</h2>
        <div class="split">
          <div class="prose">
            <p>First a headless Chrome run (<span class="mono">check-studio.mjs</span>) opens the page and fails it on any runtime error, unknown part or camera name, broken readout, callout off the canvas, step that doesn't land, or a challenge that's already solved on arrival. It saves four screenshots.</p>
            <p>Then two reviewers with no memory of the build read it in parallel. The <b>Concept &amp; Physics Auditor</b> reads the model and the script, lists the real-world facts first, then tries to break the math and the layout. The <b>Visual Design Director</b> sees only the four screenshots, never the code. Any blocker means fix, rebuild, re-shoot and review again, up to two rounds.</p>
          </div>
          <div class="prose">
            <p><span class="mono">studio-review.mjs verify</span> seals both verdicts with SHA-256 hashes of the page, the model and the screenshots, and refuses without the Chrome pass stamp. ${reviewedCount} of the ${official.length} lessons have a signed review for the current file. Older records remain archived. The badge requires two distinct registered signers for the lesson domain. Benchmark approval is separate.</p>
          </div>
        </div>
      </section>
      <section class="sec">
        <h2 id="time">Build time &amp; cost</h2>
        <div class="run">
          <a href="#black-hole" data-nav><img src="media/black-hole.webp" width="1944" height="1080" loading="lazy" alt="Return to the interactive black hole preview"></a>
          <div>
            <p class="kicker">One measured run · Five narrated steps</p>
            <p class="run-title">The edge of a <em>black hole</em></p>
            <dl class="run-stats">
              <div><dt>Build &amp; review</dt><dd>${elapsed}</dd></div>
              <div><dt>Est. model cost</dt><dd>${price}</dd></div>
              <div><dt>Total tokens</dt><dd>${formatCount(run.totalTokens)}</dd></div>
            </dl>
            <p class="note">${esc(model.model)} · Local Kokoro-82M narration</p>
          </div>
        </div>
        <p class="prose">This run included development, browser tests and two rounds of AI review. Independent expert review is pending. Other lessons can take more or less time.</p>
        <details class="run-details">
          <summary>How we measured it</summary>
          <dl class="facts">
            <div><dt>Active time</dt><dd>${minutes}m ${seconds.toFixed(3)}s from the first build work through testing and review. Parallel work counts once. Unrelated work and pauses are excluded.</dd></div>
            <div><dt>Model calls</dt><dd>${formatCount(model.requests)} requests across the builder and reviewers. ${formatCount(model.input - model.cached)} uncached input tokens, ${formatCount(model.cached)} cached input tokens and ${formatCount(model.output)} output tokens.</dd></div>
            <div><dt>Estimated cost in USD</dt><dd>$${cost.toFixed(6)} at standard short-context API rates. Per million tokens, the rates were $${model.ratesPerMillion.input} for input, $${model.ratesPerMillion.cached.toFixed(2)} for cached input and $${model.ratesPerMillion.output} for output.</dd></div>
            <div><dt>What the estimate excludes</dt><dd>Local speech synthesis, tools and the website build. Actual billing depends on the plan and was unavailable.</dd></div>
          </dl>
          <p class="links"><a href="${receipt}">View the run data ↗</a><a href="https://developers.openai.com/api/docs/pricing">API pricing ↗</a></p>
        </details>
      </section>
      <section class="sec" id="install-wrap">
        <h2 id="install">Install</h2>
        <div class="split">
          <div class="prose"><p>Run the first command in a terminal, or tell your agent the second line. Then start a new session and ask. It needs Node 24 or later, and Chrome for the checks. Update any time with <span class="mono">npx skills update visualize -g</span>.</p></div>
          <div>${AGENT_TABS}</div>
        </div>
      </section>
      <section class="sec">
        <h2 id="limits">Limits</h2>
        <ul class="plain">
          <li><b>Desktop first.</b> Lessons open on phones, but the orbit and the dock are tuned for 1280 × 800 and up. 3D lessons need WebGL.</li>
          <li><b>Big files.</b> Each lesson carries its engine, textures and voice inside one HTML file: 3 to 19 MB in this library.</li>
          <li><b>A teaching model.</b> The numbers come from a simplified model that reviewers check for consistency and order of magnitude, not a certified simulation. Check a source before you quote one.</li>
          <li><b>Only as grounded as its references.</b> A 3D layout is verified against what the agent can find. Obscure or classified hardware gets a less certain shape.</li>
          <li><b>A fixed vocabulary for ideas.</b> 2D lessons are built from strips, rails, pipes, arcs and nodes. A topic that doesn't map onto them gets forced into them.</li>
          <li><b>Sandboxes.</b> Codex's sandbox can block the Chrome checks; the page still builds, and you approve the check outside it.</li>
        </ul>
      </section>
      <section class="sec">
        <h2 id="questions">Questions</h2>
        <dl class="faq">
          <div><dt>What do I actually get?</dt><dd>One standalone HTML file in <span class="mono">dist/</span>, plus the folder that made it (<span class="mono">model.mjs</span>, <span class="mono">scene.mjs</span>, <span class="mono">build.mjs</span>) so you can change it and rebuild.</dd></div>
          <div><dt>Does it work offline?</dt><dd>Yes. Scripts, voice and textures are inside the file. Community lessons are even checked with the network switched off.</dd></div>
          <div><dt>Can I share a lesson?</dt><dd>Send the file or host it anywhere static. To put it in this library, run <span class="mono">/visualize publish &lt;slug&gt;</span>.</dd></div>
          <div><dt>Which agents does it run in?</dt><dd>Claude Code and Antigravity with <span class="mono">/visualize</span>, Codex with <span class="mono">$visualize</span>. It follows the open Agent Skills format.</dd></div>
          <div><dt>Does it need an API key for the voice?</dt><dd>No. Narration is Kokoro running locally through <span class="mono">kokoro-js</span>.</dd></div>
          <div><dt>What's the license?</dt><dd>MIT, for the skill and the lessons it makes.</dd></div>
        </dl>
      </section>
      ${COLOPHON}`;
  write("index.html", shell({ rel: "index.html", page: "home", path: "", title: "Visualize · lessons, not walls of text", description: "Ask how something works and your agent builds a narrated, interactive lesson you can turn and question.", main }));
  pageSections.push(["Visualize", "", main]);
}

// ---------------------------------------------------------------- page 2: Library
const spot = official.find((p) => p.featured) ?? official[0];
const libraryMain = () => `
      <header class="head">
        <p class="kicker">Library · ${plural(official.length, "lesson")}</p>
        <p class="lede">Every official lesson, filed by field. Click one to open it beside the rail; press <kbd>/</kbd> to find one by name.</p>
      </header>
      ${filterBar(official)}
      <section class="sec" data-spot data-domain="${spot.wing}" data-mode="${spot.stage}">
        <h2 id="spotlight">Spotlight</h2>
        <a class="spot" href="${spot.url}" data-lesson="${spot.slug}">
          <span class="spot-fig">${fig(spot, false)}</span>
          <span class="spot-text">
            <span class="card-title">${esc(spot.title)}</span>
            <span class="card-sum">${esc(spot.summary)}</span>
            <span class="note">The flagship lesson the 3D engine was built around. Seven steps from the intake to the exhaust, with an airliner and a fighter engine to compare: the same parts at a very different bypass ratio.</span>
            <span class="card-foot">${esc(shelfOf(spot.wing, spot.shelf).name)} · ${spot.stepList.length} steps · ${modeOf(spot)} · ${reviewLine(spot)}</span>
            <span class="go">Open the lesson →</span>
          </span>
        </a>
      </section>
      ${openWings.filter((w) => official.some((p) => p.wing === w.id)).map((w) => `
      <section class="sec" data-group="${w.id}">
        <h2 id="${w.id}" data-label="${esc(w.name)}">${esc(w.name)} <span class="soft">· ${esc(w.blurb)}</span></h2>
        ${catalog.wings.find((x) => x.id === w.id).shelves.filter((s) => official.some((p) => p.wing === w.id && p.shelf === s.id)).map((s) => `
        <div class="sub" data-sub>
          <h3>${esc(s.name)}</h3>
          ${grid(official.filter((p) => p.wing === w.id && p.shelf === s.id))}
        </div>`).join("")}
      </section>`).join("")}
      <section class="sec">
        <h2 id="request">Request a lesson</h2>
        <p class="prose">In progress · <a href="#black-hole" data-nav>Preview the black hole model</a> and see <a href="#time" data-nav>what it cost to build</a>.</p>
        <p class="prose">Nothing yet on ${catalog.wings.filter((w) => !w.count).map((w) => esc(w.name.toLowerCase())).join(", ")}. <a href="${ISSUES}">Ask for one on GitHub</a>, or build it yourself and <a href="community/#publish" data-nav>publish it</a>.</p>
      </section>
      ${COLOPHON}`;
write("library/index.html", shell({ rel: "library/index.html", page: "library", path: "library/", title: "Library · Visualize", description: "Every official Visualize lesson, filed by field.", main: libraryMain() }));
pageSections.push(["Library", "library/", libraryMain()]);
// old field addresses keep working: the library, filtered to that field
for (const w of openWings) write(`library/${w.id}/index.html`, shell({ rel: `library/${w.id}/index.html`, page: "library", path: `library/${w.id}/`, domain: w.id, title: `${w.name} · Visualize`, description: w.blurb, main: libraryMain() }));
// a lesson's own address: the library behind it, the lesson open on top
for (const p of plates) {
  write(`${p.url}index.html`, shell({ rel: `${p.url}index.html`, page: p.source === "community" ? "community" : "library", path: p.source === "community" ? "community/" : "library/", open: p.slug, title: `${p.title} · Visualize`, description: p.summary, image: p.preview, main: p.source === "community" ? communityMain() : libraryMain() }));
}

// ---------------------------------------------------------------- page 3: Community
function communityMain() {
  const standouts = community.filter((p) => p.reviewed);
  const sample = bySlug("v6-engine") ?? official[0];
  return `
      <header class="head">
        <p class="kicker">Community · ${community.length ? plural(community.length, "lesson") : "Open for submissions"}</p>
        <p class="lede">Lessons built by people using Visualize, credited to them, checked by machine and reviewed by the maintainer.</p>
      </header>
      ${community.length ? filterBar(community) : ""}
      <section class="sec">
        <h2 id="gallery">Gallery</h2>
        ${community.length ? grid(community, { provenance: true }) : `
        <div class="starter">
          <div class="sample" aria-label="Example card">${card({ ...sample, author: { github: "your-handle" }, agent: "Claude Code", buildMinutes: null }, { provenance: true }).replace(/<a class="card" href="[^"]*" data-lesson="[^"]*"/, '<div class="card sample-card"').replace(/<\/a>$/, "</div>")}<span class="sample-tag">Example — how your card will read</span></div>
          <div class="prose"><p>No community lessons yet. The first one merged lands here, with your handle, the agent you used and how long it took on its card.</p><p><a href="community/#publish" data-nav>Publish the first one →</a></p></div>
        </div>`}
      </section>
      ${standouts.length >= 2 ? `
      <section class="sec">
        <h2 id="standouts">Standouts</h2>
        ${grid(standouts.slice(0, 3), { provenance: true })}
      </section>` : ""}
      <section class="sec">
        <h2 id="publish">Publish yours</h2>
        <ol class="steps-list">
          <li><span class="n">1</span><div><b>Build a lesson as usual.</b><p>Let the whole pipeline run: the Chrome check, both reviewers and the voice. It leaves <span class="mono">dist/&lt;slug&gt;.html</span> and a <span class="mono">review.json</span>.</p>${copyLine("/visualize explain how a mechanical watch works")}</div></li>
          <li><span class="n">2</span><div><b>Ask your agent to publish it.</b><p>It lists the shelves, picks one, writes a one-line summary, renders a 760 × 460 preview and films a six-second loop of the model running for the card (if ffmpeg is installed) — then shows you a dry run and waits for your yes.</p>${copyLine("/visualize publish mechanical-watch")}</div></li>
          <li><span class="n">3</span><div><b>It opens a pull request from your account.</b><p>Under the hood: <span class="mono">scripts/publish.mjs</span> forks the repo and adds <span class="mono">gallery/commons/&lt;you&gt;/&lt;slug&gt;/</span>. You need the GitHub CLI signed in (<span class="mono">gh auth login</span>).</p></div></li>
          <li><span class="n">4</span><div><b>The Commons check runs, then the maintainer reviews it.</b><p>If something needs fixing, you get the reason on the pull request. Once it is merged, the site rebuilds and your lesson appears here and in search.</p></div></li>
        </ol>
      </section>
      <section class="sec">
        <h2 id="merged">What gets merged</h2>
        <div class="split">
          <div><h3>Before you publish</h3><ul class="checks">
            <li>Numbers come from the lesson's own model — no <span class="mono">NaN</span>, no <span class="mono">?</span> readouts</li>
            <li>Narration on every step, spoken and written</li>
            <li>No clipped or colliding labels, every step lands, every variant switches</li>
            <li>A final review record for the exact file you submit. Two signatures from registered reviewers are optional and earn an “expert verified” label</li>
          </ul></div>
          <div><h3>At the pull request</h3><ul class="checks">
            <li>It's a lesson built by Visualize, and it starts without errors</li>
            <li>It makes no network requests; it plays sandboxed and offline</li>
            <li>Evidence for every step. Under 25 MB, with a 760 × 460 preview; an optional card loop is a silent 760 × 460 MP4 under 4 MB</li>
            <li>It only touches your own folder, <span class="mono">gallery/commons/&lt;you&gt;/</span></li>
          </ul></div>
        </div>
      </section>
      ${COLOPHON}`;
}
write("community/index.html", shell({ rel: "community/index.html", page: "community", path: "community/", title: "Community · Visualize", description: "Lessons built and shared by people using Visualize.", main: communityMain() }));
pageSections.push(["Community", "community/", communityMain()]);


// ---------------------------------------------------------------- marginalia for How I built it
// Quiet notes in the right margin, each beside its section; every path and name here exists in the repo.
const MARGIN = {
  why: `<p class="m-label">Since</p><p>First commit 10 November 2026.</p>`,
  skill: `<p class="m-label">The folder</p><pre>visualize/
├─ SKILL.md
├─ src/studio/
│  ├─ router.mjs
│  ├─ engine-a.ts
│  ├─ engine-c.ts
│  └─ director.mjs
├─ scripts/
│  ├─ new-studio.mjs
│  ├─ check-studio.mjs
│  ├─ studio-review.mjs
│  ├─ studio-voice.mjs
│  └─ publish.mjs
└─ examples/</pre>`,
  engines: `<p class="m-label">Routing</p><pre>physical  → Engine A  3D
  machine · device · vehicle · organ
conceptual → Engine C  2D
  algorithm · protocol · ML · finance
unsure    → --engine A|C</pre>`,
  model: `<p class="m-label">One function, three readers</p><pre>simModel(params, variant, t?)
  ├─ the motion
  ├─ the readouts
  └─ the challenge check</pre>`,
  look: `<p class="m-label">Colour lock</p><pre>structure  clayLight · clayMid
           clayDark · graphite
focus      orange · cobalt · ember
           teal · gold
paper      #f6f5f0   dark #111317
labels     ≤ 2 per step</pre>`,
  voice: `<p class="m-label">Voice</p><pre>Kokoro-82M (ONNX)
kokoro-js 1.2.1
voice  af_heart
speed  0.95
~90 MB, downloaded once</pre>`,
  checking: `<p class="m-label">check-studio fails on</p><ul class="m-list"><li>uncaught runtime errors</li><li>unknown part, reveal or camera names</li><li>invalid readout labels or values</li><li>callout boxes off the canvas</li><li>a step that doesn't land</li><li>a variant that doesn't switch</li><li>a challenge solved on arrival</li></ul><p class="m-label">then shoots</p><pre>step0-light · step0-dark
mid-focus · final-step</pre>`,
  trace: `<p class="m-label">examples/raptor-engine/</p><pre>model.mjs        the physics
model.test.mjs   its tests
scene.mjs        the geometry
build.mjs        7 steps
shots/           4 screenshots
review.json      round 1 · pass
voice.json       narration</pre>`,
  broke: `<p class="m-label">The commit</p><p><span class="mono">148cf5c</span> fix(review-gate): require check-studio pass stamp and remove pre-filled pass placeholders</p>`,
  colophon: `<p class="m-label">Versions</p><pre>three        0.187.0
kokoro-js    1.2.1
esbuild      0.28
puppeteer    25
Node         24+</pre>`,
};
/** Splits the essay at each h2 and sets its note beside it. */
const withMargins = (html) => html.split(/(?=<h2 id=")/).map((chunk) => {
  const id = chunk.match(/^<h2 id="([^"]+)"/)?.[1];
  if (!id) return chunk;
  return `<section class="row"><div class="text">${chunk}</div><aside class="marg" aria-label="Note">${MARGIN[id] ?? ""}</aside></section>`;
}).join("");

// ---------------------------------------------------------------- page 4: How I built it
{
  const r = bySlug("raptor-engine") ?? official[0];
  const main = `
      <header class="head">
        <p class="kicker">How I built it</p>
        <p class="lede">A founder's note, then the engineering: what Visualize does between your one line and the lesson you watch.</p>
      </header>
      <article class="essay">${withMargins(`
        <h2 id="why">Why I made this</h2>
        <!-- TODO: personal tweak — add the specific moment this started -->
        <p>I kept asking AI models how things work — a jet engine, an EUV lithography machine — and getting back eight hundred careful words. Every one of them was right, and none of them stuck. A turbine isn't a paragraph. It's something that spins, and you understand it the moment you can see what spins, what pushes and what gets hot.</p>
        <p>So I wanted the answer to be the machine: a self-contained model you can turn, listen to and poke until it clicks, made from the same one-line question you'd have typed anyway.</p>

        <h2 id="skill">A skill, not a SaaS</h2>
        <p>Visualize is a folder: <span class="mono">SKILL.md</span>, a handful of scripts and two rendering engines. It follows the open Agent Skills format, so Claude Code, Codex and Antigravity can all read the same instructions and run the same commands on your machine.</p>
        <p>What comes out is one HTML file with the engine, the textures and the voice inside it. No account, no server, no key. You can email it, host it anywhere static, or open it in ten years. The trade-off is honest: it runs locally, it takes real minutes, and the checks need Node 24 and Chrome.</p>

        <h2 id="engines">3D cutaways vs. 2D rails</h2>
        <p><span class="mono">src/studio/router.mjs</span> scores the prompt against physical and conceptual signals. Anything you could hold — a machine, a device, an organ — goes to <b>Engine A</b> (<span class="mono">engine-a.ts</span>): Three.js, orthographic, matte clay, cut away where it teaches. Anything you can't — an algorithm, a protocol, a market — goes to <b>Engine C</b> (<span class="mono">engine-c.ts</span>): tactile instruments on drafting paper built from five parts: <span class="mono">strip</span>, <span class="mono">track</span>, <span class="mono">flowPipe</span>, <span class="mono">arcLink</span> and <span class="mono">stageNode</span>.</p>
        <p>When the router isn't sure, the agent passes <span class="mono">--engine A</span> or <span class="mono">C</span> itself. There used to be an Engine B that drew physical things as flat schematics. I retired it: a flat jet engine loses exactly the depth that explains it.</p>

        <h2 id="model">One honest model</h2>
        <p>For <a href="#black-hole" data-nav>the black hole preview</a>, the renderer traces light paths back to a thin disk. A separate scale view in the lesson shows how the horizon radius changes with mass. That five-step lesson took ${elapsed} to build and review, with an estimated ${price} in model usage. <a href="#time" data-nav>See the measurement</a>.</p>
        <p>Every lesson starts with <span class="mono">model.mjs</span>: one pure function, <span class="mono">simModel(params, variant, t?)</span>, and its tests in <span class="mono">model.test.mjs</span>. Only then does the agent write <span class="mono">scene.mjs</span> (the geometry, 60 to 140 lines) and <span class="mono">build.mjs</span> (five to seven steps).</p>
        <p>The player, <span class="mono">src/studio/director.mjs</span>, embeds the model's source and calls it for everything: what moves, what the readouts say, and whether you solved the challenge. The rule that keeps variants honest is blunt — a step may never override a parameter that a variant owns.</p>

        <h2 id="look">Cutaways, light &amp; framing</h2>
        <p>Structure is painted in four clay tones — <span class="mono">clayLight</span>, <span class="mono">clayMid</span>, <span class="mono">clayDark</span>, <span class="mono">graphite</span>. Saturated colour is reserved for the part being explained and for forces you can't normally see: air, flame, pressure, liquid. Ambient occlusion shades the crevices, plates get small bevels, and air and exhaust are volumetric shaders rather than solid tubes.</p>
        <p>The canvas stays at least 85% clear. A step gets at most two labels, pushed apart so they never collide. The highlighted part lights up while the rest dims. Light mode sits on the same warm paper as this site, <span class="mono">#f6f5f0</span>, so a lesson can float on the page with no frame.</p>

        <h2 id="voice">A voice that runs offline</h2>
        <p><span class="mono">scripts/studio-voice.mjs</span> reads each step's narration and speaks it with Kokoro-82M through <span class="mono">kokoro-js</span>, on your machine. The model downloads once, about 90 MB. The default voice is <span class="mono">af_heart</span> at 0.95 speed.</p>
        <p>Engineers write <span class="mono">O(1)</span>, <span class="mono">8:1</span>, <span class="mono">µm</span> and <span class="mono">kPa</span>; a voice shouldn't say them letter by letter. The script rewrites those for speech while the subtitle keeps the original, then encodes compact audio into the page. Voice is recorded last, after the review is sealed, so the reviewers judge the words and not the delivery.</p>

        <h2 id="checking">Checking without eyes</h2>
        <p>An agent can't look at what it made, and grading your own work is how mistakes survive. So there are two gates. First <span class="mono">check-studio.mjs</span> opens the page in headless Chrome and fails it on uncaught errors, unknown part or camera names, invalid readouts, broken callout boxes, steps that don't land, variants that don't switch, and challenges already solved on arrival. It saves four screenshots: light, dark, a mid-step focus and the final step.</p>
        <p>Then <span class="mono">studio-review.mjs brief</span> writes two prompts for two reviewers that start with no memory of the build and run in parallel — on a different or stronger model when the agent offers one. The Concept &amp; Physics Auditor reads the model and the script, lists three to five real-world facts first, then tries to falsify the math, the narration and the layout. The Visual Design Director sees only the screenshots. <span class="mono">studio-review.mjs verify</span> seals both verdicts against SHA-256 hashes of the page, the model and the shots.</p>

        <h2 id="trace">One lesson, start to finish</h2>
        <p>The Raptor lesson began as <span class="mono">/visualize ${esc(r.prompt)}</span>. The router sent it to Engine A. Before any geometry, the agent checked the real engine: a coaxial oxygen-rich preburner, a methane-rich one on the side, regenerative cooling with cryogenic methane, gas meeting gas at about 300 bar.</p>
        <p>Then the builder wrote <span class="mono">examples/raptor-engine/model.mjs</span> with its tests — throttle 40 to 100%, altitude 0 to 100 km, bell ratio 34 to 95:1 — and a scene and a ${r.stepList.length}-step script:</p>
        <ol class="trace">${r.stepList.map((s) => `<li><b>${esc(s.tab)}</b> <span class="soft">${esc(s.title)}</span></li>`).join("")}</ol>
        <p>Two variants, Sea level and Vacuum, swap the bell. The Chrome check passed; both reviewers passed it in the first round. The auditor swept every slider bound plus <span class="mono">NaN</span> and infinite inputs and found no non-finite value. Then the voice, the final build, and a ${r.sizeMB} MB file: <a href="${r.url}" data-lesson="${r.slug}">open it</a>.</p>

        <h2 id="broke">What broke along the way</h2>
        <p><b>Reviews that passed themselves.</b> Early review records could arrive pre-filled with "pass". Now <span class="mono">verify</span> refuses any record without the Chrome check's pass stamp and matching hashes, and the brief ships with no verdict filled in.</p>
        <p><b>Readouts that disagreed with the picture.</b> Numbers computed in one place and motion in another drifted, and sometimes printed <span class="mono">? %</span>. Now one <span class="mono">simModel</span> drives both, and the check fails on any <span class="mono">NaN</span> or placeholder.</p>
        <p><b>Labels piling up.</b> Long scenes collected labels until they covered the part they named. Now the player caps a step at two callouts, repels them from each other and clamps them to the viewport.</p>
        <p><b>Boxes pretending to be machines.</b> Left alone, a model will draw a symmetric textbook diagram out of stacked slabs. Now real machines must be checked against references first, curved bodies use sculpted primitives, and the auditor treats invented layout as a blocker.</p>

        <h2 id="colophon">Colophon</h2>
        <p>Built on <a href="https://threejs.org">three.js</a> for the 3D engine, <a href="https://github.com/hexgrad/kokoro">Kokoro</a> through kokoro-js for the voice, esbuild for bundling, Puppeteer with Chrome for the checks, and KaTeX for the math. Set in Manrope, IBM Plex Mono, Instrument Serif and Ballet, all under the SIL Open Font License. Visualize is MIT licensed.</p>
        <!-- TODO: personal tweak — sign-off line -->
        <p>Thanks for reading. If a lesson taught you something, build the next one. <em>— Aaryan</em></p>
      `)}</article>
      ${COLOPHON}`;
  write("how-i-built-it/index.html", shell({ rel: "how-i-built-it/index.html", page: "how", path: "how-i-built-it/", title: "How I built it · Visualize", description: "Why Visualize exists and how it turns one line into a checked, narrated lesson.", main }));
  pageSections.push(["How I built it", "how-i-built-it/", main]);
}

write("404.html", shell({ rel: "404.html", page: "", path: "404.html", title: "Not found · Visualize", description: "That page isn't here.", main: `
      <header class="head"><p class="kicker">Not found</p><p class="lede">That page isn't here. It may have moved when the site was reorganised.</p></header>
      <p class="prose"><a href="library/" data-nav>Open the library</a> or press <kbd>/</kbd> to find a lesson.</p>` }));

// ---------------------------------------------------------------- manifest + search data
const manifest = plates.map((p) => ({
  slug: p.slug, title: p.title, summary: p.summary, prompt: p.prompt,
  domain: p.wing, domainName: wingOf(p.wing).name, subtopic: p.shelf, subtopicName: shelfOf(p.wing, p.shelf).name,
  steps: p.stepList.length, stepList: p.stepList.map((s) => [s.tab, s.title]),
  mode: p.stage, source: p.source === "community" ? "community" : "official",
  author: p.source === "community" ? `@${p.author.github}` : p.author.name, agent: p.agent ?? null, buildMinutes: p.buildMinutes ?? null,
  variants: p.variants ?? [], voiced: !!p.voiced, reviewed: p.reviewed,
  review: p.review, engine: p.engine, evidenceStatus: p.evidenceStatus, reviewByAuthor: !!p.reviewByAuthor, featured: !!p.featured,
  thumbnail: p.preview, loop: p.loop ?? null, url: p.url, lesson: p.lesson, sizeMB: p.sizeMB,
}));
const sections = pageSections.flatMap(([page, href, main]) => sectionsOf(main).map((s) => ({ page, title: s.label, url: `${href}#${s.id}` })));
mkdirSync(join(SITE, "data"), { recursive: true });
writeFileSync(join(SITE, "data", "lessons.json"), JSON.stringify({ generated: catalog.generated, lessons: manifest, sections }));
writeFileSync(join(SITE, "data", "catalog.json"), JSON.stringify(catalog));
written.push("data/lessons.json", "data/catalog.json");
// pages from earlier layouts
for (const old of ["lessons.js", "site.js", "gallery.css", "stacks", "room", "commons/index.html"]) rmSync(join(SITE, old), { recursive: true, force: true });

console.log(`Built the site: 4 pages, ${plural(plates.length, "lesson")}, ${written.length} files.`);
