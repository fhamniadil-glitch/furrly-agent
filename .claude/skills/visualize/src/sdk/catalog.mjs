// Only the host selects a workspace. Clients supply a catalog ID, never a path.
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { inspectArtifact } from "./lesson.mjs";

const slug = /^[a-z0-9][a-z0-9-]{0,79}$/;
const SCAN_BYTES = 256 * 1024 * 1024;
const MAX_JSON = 1024 * 1024;
export const MAX_LESSON_BYTES = 25 * 1024 * 1024;

export class CatalogError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function file(root, parts, maxBytes, budget) {
  let path = root;
  for (const [i, part] of parts.entries()) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part)) throw new CatalogError("UNSAFE_PATH", "Invalid catalog entry.");
    path = join(path, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return null;
    if (i === parts.length - 1 && maxBytes) {
      if (!stat.isFile() || stat.size > maxBytes) throw new CatalogError("UNSAFE_FILE", "Unsupported file or size.");
      if (budget) {
        if (stat.size > budget.remaining) throw new CatalogError("LIMIT", "Scan budget exhausted.");
        budget.remaining -= stat.size;
      }
      return { path, stamp: [stat.dev, stat.ino, stat.size, stat.ctimeMs, stat.mtimeMs].join(":") };
    }
    if (!stat.isDirectory()) throw new CatalogError("UNSAFE_PATH", "Expected a regular directory.");
  }
  return path;
}

// Only list() reuses summaries. Check paths and charge the same byte budget
// on hits so pagination stays stable. Never cache trust or time-sensitive decisions.
function readPair(lesson, review, id, stage, budget) {
  const cache = budget?.cache;
  const stamp = JSON.stringify([lesson.stamp, review?.stamp, stage]);
  const previous = cache?.get(id);
  if (previous?.stamp === stamp) return structuredClone(previous.summary);
  const bytes = readFileSync(lesson.path);
  const reviewBytes = review && readFileSync(review.path);
  const result = inspectArtifact(bytes, { id, stage, reviewBytes });
  const { manifest, config: { sceneId, engine } } = result;
  if (cache && ["missing", "changed"].includes(manifest.review.status)) {
    const summary = { manifest, config: { sceneId, engine } };
    if (Buffer.byteLength(JSON.stringify(summary)) <= 8192) {
      if (cache.size >= 512) cache.delete(cache.keys().next().value);
      cache.set(id, { stamp, summary: structuredClone(summary) });
    }
  }
  return { ...result, bytes };
}

// One publication rule for the author, Commons intake and Pages build.
// A legacy lesson can rely on the stage recorded in its plate.
export function checkPlateIdentity(config, slug, stage) {
  if (config.sceneId !== slug) throw new CatalogError("ID_MISMATCH", "Lesson sceneId must match the plate slug.");
  if (config.engine == null) return;
  const expected = config.engine === "A" ? "3d" : config.engine === "C" ? "2d" : null;
  if (!expected) throw new CatalogError("INVALID_ENGINE", "Use engine A or C in the lesson.");
  if (stage !== undefined && stage !== expected) {
    throw new CatalogError("STAGE_MISMATCH", `Lesson engine ${config.engine} requires plate stage "${expected}".`);
  }
}

export function inspectPlate(site, plate, budget) {
  const { slug: id, stage } = plate;
  if (typeof id !== "string" || !slug.test(id)) throw new CatalogError("INVALID_ID", "Invalid lesson slug.");
  const community = plate.source === "community";
  const folder = ["commons", plate._login, plate._folderSlug];
  const parts = community ? [...folder, "lesson.html"] : ["lessons", id + ".html"];
  if (plate.lesson !== parts.join("/")) throw new CatalogError("INVALID_PATH", "Lesson path must match the catalog ID.");
  const lesson = file(site, parts, MAX_LESSON_BYTES, budget);
  if (!lesson) throw new CatalogError("NOT_FOUND", "Lesson file missing.");
  const review = file(site, community ? [...folder, "review.json"] : ["catalog", "reviews", id + ".json"], MAX_JSON, budget);
  const { bytes, config, manifest, proof } = readPair(lesson, review, id, stage, budget);
  checkPlateIdentity(config, id, stage);
  const text = (value, fallback = "") => typeof value === "string" ? value : fallback;
  return { bytes, config, proof, manifest: { ...manifest, filePath: "gallery/" + plate.lesson,
    source: community ? "community" : "curated", wing: text(plate.wing), shelf: text(plate.shelf),
    // Curated vocabulary helps discovery only. It is not part of a signed artifact.
    ...(!community && Array.isArray(plate.searchPhrases) ? {
      searchPhrases: plate.searchPhrases.slice(0, 12).filter(s => typeof s === "string" && s.length <= 64),
    } : {}),
    title: text(plate.title, manifest.title), about: text(plate.summary) } };
}

// Published lessons are the default scope. A local file cannot inherit a
// gallery review or hide a published lesson with the same name.
export function createCatalog({ root = join(import.meta.dirname, "../.."), includeDist = false, scanBytes = SCAN_BYTES } = {}) {
  const workspace = realpathSync(root);
  if (!Number.isSafeInteger(scanBytes) || scanBytes < 1 || scanBytes > SCAN_BYTES) throw Error("Invalid scan byte budget.");
  const cache = new Map();

  function load(id, budget) {
    if (typeof id !== "string" || !/^(?:local:)?[a-z0-9][a-z0-9-]{0,79}$/.test(id)) {
      throw new CatalogError("INVALID_ID", "Use a lesson ID from list_lessons.");
    }
    const local = id.startsWith("local:");
    if (local && includeDist) {
      const name = id.slice(6);
      const lesson = file(workspace, ["dist", name + ".html"], MAX_LESSON_BYTES, budget);
      if (lesson) {
        const review = file(workspace, ["dist", name + ".review.json"], MAX_JSON, budget);
        const { config, manifest } = readPair(lesson, review, id, undefined, budget);
        return { config, manifest: { ...manifest, source: "local", filePath: "dist/" + name + ".html" } };
      }
    } else if (!local) {
      const metadata = file(workspace, ["gallery", "catalog", "plates", id + ".json"], MAX_JSON, budget);
      if (metadata) {
        const plate = JSON.parse(readFileSync(metadata.path));
        if (plate.slug !== id) throw new CatalogError("ID_MISMATCH", "Catalog filename and slug disagree.");
        const { config, manifest } = inspectPlate(join(workspace, "gallery"), { ...plate, source: "curated" }, budget);
        return { config, manifest };
      }
    }
    throw new CatalogError("NOT_FOUND", "Lesson unavailable. Use list_lessons to find an ID.");
  }

  function list({ scanOffset = 0 } = {}) {
    if (!Number.isSafeInteger(scanOffset) || scanOffset < 0) throw Error("Invalid scan offset.");
    const lessons = [];
    let skipped = 0, nextScanOffset = null, position = 0;
    const budget = { remaining: scanBytes, cache };
    const scopes = [[["gallery", "catalog", "plates"], ".json", ""]];
    if (includeDist) scopes.push([["dist"], ".html", "local:"]);
    for (const [parts, ext, prefix] of scopes) {
      let names;
      try {
        const dir = file(workspace, parts);
        if (!dir) continue;
        names = readdirSync(dir).filter(n => n.endsWith(ext)).sort();
      } catch (err) {
        if (!prefix) throw err;
        skipped++;
        continue;
      }
      let attempted = 0;
      for (const name of names) {
        const index = position++;
        if (index < scanOffset) continue;
        if (nextScanOffset !== null || attempted++ >= 256) {
          nextScanOffset ??= index;
          skipped++;
          continue;
        }
        const key = name.slice(0, -ext.length);
        if (!slug.test(key)) { skipped++; continue; }
        try { lessons.push(load(prefix + key, budget).manifest); }
        catch (err) {
          // Retry a partially read entry on a fresh budget. If one entry
          // exceeds a custom host budget by itself, skip it to ensure progress.
          if (err.code === "LIMIT" && index > scanOffset) nextScanOffset = index;
          skipped++;
        }
      }
    }
    return { lessons, skipped, nextScanOffset };
  }
  // Never use listing summaries to satisfy a pinned read. Recheck the
  // current HTML and its review, even when the caller already knows the ID.
  function read(id, { expectedSha256 } = {}) {
    if (expectedSha256 !== undefined &&
        (typeof expectedSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(expectedSha256))) {
      throw new CatalogError("INVALID_INPUT", "Use the 64-character SHA-256 digest from review.sha256.");
    }
    const entry = load(id);
    if (expectedSha256 !== undefined && entry.manifest.review.sha256 !== expectedSha256.toLowerCase()) {
      throw new CatalogError("ARTIFACT_CHANGED", "The lesson changed. Inspect the current file and its evidence again.");
    }
    return entry;
  }
  return { list, load: read };
}
