// The Stacks catalogue: one record per plate (lesson), shelved by wing and shelf.
// Shared by the site build (scripts/build-site.mjs), the Commons intake check
// (scripts/check-commons.mjs) and the publish command (scripts/publish.mjs).
//
//   gallery/catalog/taxonomy.json           wings → shelves, with call-number codes
//   gallery/catalog/plates/<slug>.json      curated plates (lesson in gallery/lessons/)
//   gallery/commons/<github>/<slug>/        community plates: plate.json, lesson.html,
//                                           preview.webp and review.json
import { extractStudioConfigFromHtml } from "../../src/contracts/embedded.mjs";
import { CatalogError, inspectPlate, MAX_LESSON_BYTES } from "../../src/sdk/catalog.mjs";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "..", "..");
export const SITE = join(ROOT, "gallery");

/** Biggest lesson file the Commons accepts while lessons are served from GitHub Pages. */
export { MAX_LESSON_BYTES };
export const SLUG = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
export const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

export function loadTaxonomy(site = SITE) {
  const tax = JSON.parse(readFileSync(join(site, "catalog", "taxonomy.json"), "utf8"));
  const wings = new Map();
  for (const w of tax.wings) wings.set(w.id, { ...w, shelves: new Map(w.shelves.map((s) => [s.id, s])) });
  return { raw: tax, wings };
}

/** Every plate record, curated then community, with the paths the site serves. */
export function loadPlates(site = SITE) {
  const plates = [];
  const dir = join(site, "catalog", "plates");
  for (const f of existsSync(dir) ? readdirSync(dir).sort() : []) {
    if (!f.endsWith(".json")) continue;
    const rec = JSON.parse(readFileSync(join(dir, f), "utf8"));
    plates.push({ ...rec, source: "curated", _file: join(dir, f) });
  }
  const commons = join(site, "commons");
  for (const login of existsSync(commons) ? readdirSync(commons).sort() : []) {
    const userDir = join(commons, login);
    if (!statSync(userDir).isDirectory()) continue;
    for (const slug of readdirSync(userDir).sort()) {
      const plateDir = join(userDir, slug);
      const file = join(plateDir, "plate.json");
      if (!statSync(plateDir).isDirectory() || !existsSync(file)) continue;
      const rec = JSON.parse(readFileSync(file, "utf8"));
      plates.push({
        ...rec,
        source: "community",
        // community files are always where the folder says, whatever the record claims
        lesson: `commons/${login}/${slug}/lesson.html`,
        preview: `commons/${login}/${slug}/preview.webp`,
        _login: login,
        _folderSlug: slug,
        _file: file,
      });
    }
  }
  return plates;
}

/** Problems with one plate record, as plain sentences. Empty means it can be shelved. */
export function validatePlate(p, tax, site = SITE) {
  const bad = [];
  const need = (k) => (typeof p[k] === "string" && p[k].trim() ? true : (bad.push(`${k} is missing`), false));
  need("slug") && !SLUG.test(p.slug) && bad.push(`slug "${p.slug}" must be 3–64 lowercase letters, digits and dashes`);
  need("title") && p.title.length > 90 && bad.push("title is longer than 90 characters");
  need("summary") && p.summary.length > 280 && bad.push("summary is longer than 280 characters");
  need("prompt") && p.prompt.length > 200 && bad.push("prompt is longer than 200 characters");
  need("added") && !/^\d{4}-\d{2}-\d{2}$/.test(p.added) && bad.push("added must be a YYYY-MM-DD date");
  const wing = tax.wings.get(p.wing);
  if (!wing) bad.push(`wing "${p.wing}" is not in catalog/taxonomy.json`);
  else if (!wing.shelves.get(p.shelf)) bad.push(`shelf "${p.shelf}" is not a shelf of ${wing.name}`);
  if (!["3d", "2d"].includes(p.stage)) bad.push('stage must be "3d" or "2d"');
  if (p.variants != null && (!Array.isArray(p.variants) || p.variants.some((v) => typeof v !== "string"))) bad.push("variants must be a list of names");
  if (p.agent != null && !["Claude Code", "Codex", "Antigravity"].includes(p.agent)) bad.push('agent must be "Claude Code", "Codex" or "Antigravity"');
  if (p.buildMinutes != null && !(Number.isFinite(p.buildMinutes) && p.buildMinutes > 0 && p.buildMinutes < 1000)) bad.push("buildMinutes must be a number of minutes");
  if (!p.author || typeof p.author.name !== "string" || !p.author.name.trim()) bad.push("author.name is missing");
  if (p.source === "community") {
    if (p.author?.github !== p._login) bad.push(`author.github must be "${p._login}", the folder it sits in`);
    if (p.slug !== p._folderSlug) bad.push(`slug must match its folder name "${p._folderSlug}"`);
  }
  const lesson = join(site, p.lesson ?? "");
  if (!p.lesson || !existsSync(lesson)) bad.push(`lesson file ${p.lesson} is missing`);
  else if (statSync(lesson).size > MAX_LESSON_BYTES) bad.push(`lesson file is ${(statSync(lesson).size / 1048576).toFixed(1)} MB; the limit is 25 MB`);
  if (!p.preview || !existsSync(join(site, p.preview))) bad.push(`preview ${p.preview} is missing`);
  return bad;
}

/** A lesson page built by Visualize carries its director and step list. */
export function isVisualizeLesson(html) {
  return /window\.__studio\s*=/.test(html) && /"tab":"[^"]*","title":"/.test(html);
}

/** The step tabs and titles inside a built lesson page. */
export function lessonSteps(html) {
  // A spec page embeds its steps twice, in the config and in the spec, so read the config first.
  try {
    const { steps } = extractStudioConfigFromHtml(html);
    if (steps?.length) return steps.map(({ tab, title }) => ({ tab, title }));
  } catch { /* older pages have no readable config */ }
  const out = [];
  const re = /"tab":"((?:[^"\\]|\\.)*)","title":"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(html))) out.push({ tab: JSON.parse(`"${m[1]}"`), title: JSON.parse(`"${m[2]}"`) });
  return out;
}

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** The scene id a built lesson carries ("sceneId":"…"). */
export const lessonSceneId = (html) => html.match(/"sceneId":"([^"]+)"/)?.[1] ?? null;

// Old pre-voice verdicts remain in the archive, without a current badge.
export function reviewFor(p, site = SITE) {
  try {
    const { manifest, proof } = inspectPlate(site, { ...p, slug: p.slug ?? p._folderSlug });
    const { diagnostic, ...details } = proof;
    const why = diagnostic && p.source === "community" ? diagnostic : manifest.review.why;
    return { ...details, ...manifest.review, why, byAuthor: p.source === "community" };
  } catch (err) {
    const why = err instanceof CatalogError ? err.message : "Lesson or review unavailable.";
    return { reviewed: false, authenticated: false, status: "unavailable", why };
  }
}

/**
 * Call numbers: WING·SHELF·NNN, numbered within the shelf by the day the plate was shelved
 * (then its order, then its slug). New plates always get the next number, so existing call
 * numbers never move as the library grows.
 */
export function assignCallNumbers(plates, tax) {
  const byShelf = new Map();
  for (const p of plates) {
    const k = `${p.wing}/${p.shelf}`;
    if (!byShelf.has(k)) byShelf.set(k, []);
    byShelf.get(k).push(p);
  }
  for (const [k, list] of byShelf) {
    const [w, s] = k.split("/");
    const wing = tax.wings.get(w), shelf = wing.shelves.get(s);
    list.sort((a, b) => a.added.localeCompare(b.added) || (a.order ?? 1e9) - (b.order ?? 1e9) || a.slug.localeCompare(b.slug));
    list.forEach((p, i) => { p.call = `${wing.code}·${shelf.code}·${String(i + 1).padStart(3, "0")}`; p.seq = i + 1; });
  }
  return plates;
}

/**
 * Community lessons are published with this policy as the first thing in <head>: everything a
 * Visualize lesson needs is inline (scripts, styles, voice, textures), so nothing may leave the page.
 */
export const OFFLINE_CSP = [
  "default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval' blob: data:", "style-src 'unsafe-inline' data:",
  "img-src data: blob:", "font-src data:", "media-src data: blob:", "connect-src data: blob:", "worker-src blob: data:",
  "form-action 'none'", "base-uri 'none'",
].join("; ");
/** One file a maintainer can open to judge a submission: the locked lesson inside the site's own sandbox. */
export function reviewCopy(p, html) {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return `<!doctype html><meta charset="utf-8"><title>Review: ${esc(p.title)}</title>
<style>html,body{margin:0;height:100%;display:flex;flex-direction:column;font:14px system-ui}p{margin:0;padding:8px 14px}iframe{flex:1;border:0}</style>
<p>Unpublished lesson from <b>@${esc(p._login)}</b>: ${esc(p.title)}. File ${sha256(html).slice(0, 12)}</p>
<iframe title="Submitted lesson" sandbox="allow-scripts allow-pointer-lock" srcdoc="${esc(offlineLesson(html))}"></iframe>
`;
}
export function offlineLesson(html) {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${OFFLINE_CSP}">`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${meta}`) : meta + html;
}
