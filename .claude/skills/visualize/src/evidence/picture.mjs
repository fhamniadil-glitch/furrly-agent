// Says what a drawing shows as it really is, and what it simplifies. Only the parts the
// explanation depends on need a note. A drawing may simplify anything, as long as it says so.
// Code can check that the note is there and has sources. It cannot see the picture, so
// somebody has to look at the finished one and compare.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { buildSync } from "esbuild";
import { sourceIdentity } from "./credibility.mjs";

const filled = (v, n) => typeof v === "string" && v.trim().length >= n;
const list = v => Array.isArray(v) ? v : [];
const FROM_SOURCE = new Set(["sourced", "observed", "disputed", "derived"]);
const FEWEST = 2;

/** What to ask when looking at the finished picture. */
export const LOOK = ["Is each of these parts there, and easy to find?", "Is each one in the right place, and the right size beside the others unless the note says otherwise?",
  "Does each one move the right way, in every step and what-if?", "Does anything in the picture contradict the words or a source?"];

// Follow only what the bundler would really load, and only code in the lesson's own folder. The
// lessons in this repository may also draw from one another.
const EXAMPLES = resolve(import.meta.dirname, "../../examples");
function lessonFiles(file) {
  const home = resolve(file).startsWith(EXAMPLES + sep) ? EXAMPLES : dirname(resolve(file));
  let inputs;
  try {
    ({ inputs } = buildSync({ entryPoints: [file], bundle: true, write: false, metafile: true, packages: "external", absWorkingDir: home, logLevel: "silent", format: "esm" }).metafile);
  } catch { return [file]; }
  const byPath = new Map(Object.entries(inputs).map(([path, { imports }]) => [resolve(home, path), imports.filter(i => !i.external).map(i => resolve(home, i.path))]));
  const found = new Set();
  const visit = path => {
    const from = relative(home, path);
    if (found.has(path) || from.startsWith("..") || from.split(sep).includes("node_modules") || !/\.(m?js|m?ts|json)$/.test(path) || statSync(path).size > 2 * 1024 * 1024) return;
    found.add(path);
    byPath.get(path)?.forEach(visit);
  };
  visit(resolve(file));
  return [...found];
}

/** The source of a drawing, with any other lesson files it draws from. The shared engine is left out. */
export function readDrawing(file) {
  return existsSync(file) ? lessonFiles(file).map(f => readFileSync(f, "utf8").replace(/\r\n/g, "\n")).join("") : "";
}

const claimsOf = doc => new Map(list(doc?.claims ?? doc?.evidence?.claims).map(c => [c.id, c]));

/** A lesson with its own scene needs a note. The built-in diagram types follow their visual plan instead. */
export const needsPicture = doc => doc?.schema === "visualize.spec/1" ? doc.visual?.view === "scene" : true;

/** Everything in the note that has to be put right. */
export function pictureIssues(doc) {
  const note = doc?.picture;
  if (note === undefined) return needsPicture(doc)
    ? [`Add a picture note. Name the parts the explanation depends on, usually 3 to 6, and say what is true to a source and what is simplified.`] : [];
  if (!note || !Array.isArray(note.parts)) return ["picture needs a list of parts."];
  const claims = claimsOf(doc), entities = doc.schema === "visualize.spec/1" ? new Set(list(doc.entities).map(e => e.id)) : null;
  const problems = [], seen = new Set(), fewest = Math.min(FEWEST, entities?.size ?? FEWEST);
  for (const p of note.parts) {
    const name = `The picture note for ${p?.part ?? "a part"}`;
    if (!filled(p?.part, 1) || seen.has(p.part)) { problems.push("Each part in the picture note needs its own ID."); continue; }
    seen.add(p.part);
    const extra = Object.keys(p).find(k => !["part", "label", "shows", "claims", "simplified"].includes(k));
    if (extra) problems.push(`${name} has an unknown field ${extra}.`);
    if (entities && !entities.has(p.part)) problems.push(`${name} names something that is not a part of this lesson.`);
    if (!filled(p.shows, 8)) problems.push(`${name} needs shows, a sentence on what the drawing shows.`);
    if (!list(p.claims).length && p.simplified === undefined) problems.push(`${name} needs the claims it follows, or simplified with the reason.`);
    if (p.simplified !== undefined && !filled(p.simplified, 12)) problems.push(`${name} needs a reason in simplified.`);
    for (const id of list(p.claims)) {
      const c = claims.get(id);
      if (!c) problems.push(`${name} follows ${id}, which is not a claim.`);
      else if (!FROM_SOURCE.has(c.kind) || !list(c.sources).length) problems.push(`${name} follows ${id}, which has no source. Name a claim with one, or say what is simplified.`);
    }
  }
  if (seen.size < fewest) problems.push(`The picture note names ${seen.size} of the parts the explanation depends on. Name at least ${fewest}.`);
  return problems;
}

/** Changes when the drawing, its note or the evidence under it changes. */
export function pictureMark(doc, scene) {
  const claims = claimsOf(doc), record = doc?.evidence ?? doc ?? {};
  const sources = new Map(list(record.sources).map(s => [s.id, sourceIdentity(s)]));
  const under = [...new Set(list(doc?.picture?.parts).flatMap(p => list(p.claims)))].map(id => {
    const c = claims.get(id);
    return [id, c?.text ?? null, list(c?.sources).map(s => [s, sources.get(s) ?? null, c.passages?.[s] ?? null])];
  });
  return createHash("sha256").update(JSON.stringify([String(scene), doc?.picture?.parts ?? null, under])).digest("hex").slice(0, 12);
}

/** Names one version of a drawing, so pictures of an older one cannot pass for it. */
export const drawingMark = scene => createHash("sha256").update(String(scene)).digest("hex").slice(0, 12);

/** Whether somebody still has to look. A finished build stops on this. A draft only says so. */
export function pictureWarnings(doc, scene) {
  if (!doc?.picture || scene === undefined || scene === null) return [];
  const { looked } = doc.picture;
  if (!looked?.of) return ["Nobody has compared the finished picture with its note yet. Use evidence-sources.mjs --picture."];
  return looked.of === pictureMark(doc, scene) ? [] : ["The drawing or its evidence has changed since somebody last looked at it. Use evidence-sources.mjs --picture."];
}

/** Record what somebody saw when they compared the finished picture with its note.
 *  `look` is one round of critique.mjs: { facts, notes }. Every fault it measured has to be gone or explained. */
export function markLooked(doc, scene, saw, look) {
  const problems = pictureIssues(doc);
  if (problems.length) throw new Error(problems.join(" "));
  if (!doc.picture) throw new Error("This lesson has no picture note.");
  if (!filled(saw, 40)) throw new Error("Say in a sentence or two what you saw, and what you corrected.");
  if (look?.facts?.drawing !== drawingMark(scene)) throw new Error("The pictures are not of this drawing. Build it with --preview, take new ones with critique.mjs look, and name that folder with --look.");
  const kept = [];
  for (const f of list(look.facts.findings).filter(f => f.level === "fix")) {
    const why = look.notes?.accepted?.[f.id];
    if (!filled(why, 20)) throw new Error(`${f.id}: ${f.text} Fix it and look again, or say under accepted in notes.json why it is right for this lesson.`);
    kept.push(`${f.text} ${why.trim()}`);
  }
  doc.picture.looked = { of: pictureMark(doc, scene), saw: saw.trim(), ...(kept.length ? { kept } : {}) };
  return doc;
}

/** The note as a reader sees it. */
export function pictureNotes(doc) {
  const claims = claimsOf(doc), labels = new Map(list(doc?.entities).map(e => [e.id, e.label]));
  // A draft may hold parts that are only half written.
  return list(doc?.picture?.parts).filter(p => filled(p?.part, 1) && filled(p.shows, 1)).map(p => ({
    part: p.part, label: p.label ?? labels.get(p.part) ?? p.part.replace(/[-_]/g, " ").replace(/^./, c => c.toUpperCase()), shows: p.shows,
    sources: [...new Set(list(p.claims).flatMap(id => list(claims.get(id)?.sources)))],
    ...(p.simplified ? { simplified: p.simplified } : {}),
  }));
}
