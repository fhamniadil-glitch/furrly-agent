import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { drawingMark, markLooked, needsPicture, pictureIssues, pictureNotes, pictureWarnings, readDrawing } from "./picture.mjs";
import { requireResearch, researchReport } from "./research.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SPECS = join(ROOT, "examples/specs");
const read = file => JSON.parse(readFileSync(file, "utf8"));
const cache = () => read(join(SPECS, "cache.spec.json"));
const issues = patch => { const doc = cache(); patch(doc); return pictureIssues(doc).join(" "); };
const shot = (scene, findings = [], accepted = {}) => ({ facts: { drawing: drawingMark(scene), findings }, notes: { accepted } });
const SAW = "The core and the cache sit on one chip, and main memory stands apart from it.";

test("every drawn lesson says what is real and what is simplified", () => {
  for (const f of readdirSync(SPECS).filter(f => f.endsWith(".spec.json"))) {
    const doc = read(join(SPECS, f));
    assert.deepEqual(pictureIssues(doc), [], f);
    if (needsPicture(doc)) assert.ok(doc.picture.parts.length >= 3 && doc.picture.parts.length <= 6, f);
  }
});

test("a missing or empty note stops a new drawing, and simplifying is always allowed", () => {
  assert.match(issues(d => { delete d.picture; }), /Add a picture note/);
  assert.match(issues(d => { d.picture.parts = []; }), /names 0 of the parts/);
  assert.equal(issues(d => { for (const p of d.picture.parts) { delete p.claims; p.simplified = "Drawn this way so it is easy to follow."; } }), "");
  const plan = read(join(SPECS, "gear-pair.spec.json"));
  assert.equal(needsPicture(plan), false);
  assert.deepEqual(pictureIssues(plan), [], "a built-in diagram needs no note");
});

test("a part that is called true needs a claim with a source", () => {
  const first = (d, patch) => Object.assign(d.picture.parts[0], patch);
  assert.match(issues(d => { delete d.picture.parts[0].claims; delete d.picture.parts[0].simplified; }), /needs the claims it follows, or simplified/);
  assert.match(issues(d => first(d, { claims: ["nothing"] })), /not a claim/);
  assert.match(issues(d => { d.claims.push({ id: "made-up", kind: "illustrative", text: "It is so." }); first(d, { claims: ["made-up"] }); }), /has no source/);
  assert.match(issues(d => first(d, { simplified: "" })), /needs a reason/);
  assert.match(issues(d => first(d, { part: "engine" })), /not a part of this lesson/);
  assert.match(issues(d => first(d, { real: true })), /unknown field real/);
  assert.match(issues(d => { d.picture.parts.push(d.picture.parts[0]); }), /own ID/);
});

test("a changed drawing or source stops the finished build until somebody looks again", () => {
  const doc = cache();
  markLooked(doc, "scene", SAW, shot("scene"));
  assert.deepEqual(pictureWarnings(doc, "scene"), []);
  assert.match(pictureWarnings(doc, "scene moved").join(), /has changed since/);
  const moved = researchReport(doc, { scene: "scene moved" });
  assert.equal(moved.ready, true, moved.problems.join(" "));
  assert.match(moved.warnings.join(" "), /has changed since/, "a draft is only reminded");
  assert.throws(() => requireResearch(doc, { scene: "scene moved" }), /has changed since/);
  assert.match(requireResearch(doc, { scene: "scene moved", preview: true }).problems.join(), /has changed since/);
  const repinned = structuredClone(doc);
  repinned.evidence.sources.find(s => s.id === "memory").sha256 = "0".repeat(64);
  assert.match(pictureWarnings(repinned, "scene").join(), /has changed since/);
  delete doc.picture.looked;
  assert.match(pictureWarnings(doc, "scene").join(), /Nobody has compared/);
  assert.throws(() => markLooked(doc, "scene", "Looks good.", shot("scene")), /what you saw/);
});

test("a look counts only with pictures of this drawing, and with every measured fault fixed or explained", () => {
  const dead = { id: "page.dead-size", level: "fix", text: "Moving “Size” changes nothing." }, hint = { id: "step-1.small", level: "look", text: "Small." };
  const record = look => markLooked(cache(), "scene", SAW, look).picture.looked;
  assert.throws(() => record(), /not of this drawing/);
  assert.throws(() => record(shot("an older scene")), /not of this drawing/);
  assert.throws(() => record(shot("scene", [dead])), /page\.dead-size.*Fix it and look again/);
  assert.throws(() => record(shot("scene", [dead], { "page.dead-size": "ok" })), /say under accepted/);
  assert.equal(record(shot("scene", [hint])).kept, undefined);
  assert.deepEqual(record(shot("scene", [dead], { "page.dead-size": "Size only changes the reading beside it." })).kept,
    ["Moving “Size” changes nothing. Size only changes the reading beside it."]);
});

test("an older Studio record gets a reminder, and a build from the scaffold stops", () => {
  const file = join(ROOT, "examples/lru-studio/evidence.json");
  const report = researchReport(read(file));
  assert.equal(report.ready, true, report.problems.join(" "));
  assert.match(report.warnings.join(" "), /Add a picture note/);
  assert.throws(() => requireResearch(read(file)), /Add a picture note/);
  assert.match(researchReport({ ...read(file), picture: { parts: [] } }).problems.join(" "), /names 0 of the parts/);
});

test("readers get the note with its sources and none of the bookkeeping", () => {
  const notes = pictureNotes(cache());
  assert.deepEqual(notes[0].sources, ["memory"]);
  assert.equal(notes[0].label, "Chip");
  assert.ok(notes.every(n => !("claims" in n) && !("looked" in n)));
  assert.deepEqual(pictureNotes({ picture: { parts: [{}, { part: "a" }, null] } }), [], "a half written draft can still be previewed");
});

test("a drawing includes the lesson files it draws from, and leaves the shared engine out", t => {
  const top = mkdtempSync(join(tmpdir(), "viz-drawing-")), dir = join(top, "lesson");
  t.after(() => rmSync(top, { recursive: true, force: true }));
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "scene.mjs"), 'import {\n  a,\n} from "./part.mjs";\nimport { e } from "../engine.mjs";\nmain();\r\n');
  writeFileSync(join(dir, "part.mjs"), 'import "./scene.mjs"; // around\nexport const a = "PART";\n');
  writeFileSync(join(top, "engine.mjs"), 'export const e = "ENGINE";');
  const text = readDrawing(join(dir, "scene.mjs"));
  assert.match(text, /main\(\);\n/); assert.match(text, /PART/); assert.doesNotMatch(text, /ENGINE/);
  assert.equal(readDrawing(join(dir, "gone.mjs")), "");
  const home = join(dir, "src", "projects");
  mkdirSync(home);
  writeFileSync(join(home, "scene.mjs"), 'import "./part.mjs";\n');
  writeFileSync(join(home, "part.mjs"), '"BESIDE";');
  assert.match(readDrawing(join(home, "scene.mjs")), /BESIDE/, "a project kept under a folder called src");
});

test("the command shows the note, records a look and changes nothing else", t => {
  const dir = mkdtempSync(join(tmpdir(), "viz-picture-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "cache.spec.json"), scene = join(dir, "cache.scene.mjs");
  const doc = cache(); delete doc.picture.looked;
  writeFileSync(file, JSON.stringify(doc, null, 2)); copyFileSync(join(SPECS, "cache.scene.mjs"), scene);
  const run = (...args) => execFileSync(process.execPath, [join(ROOT, "scripts/evidence-sources.mjs"), "--picture", file, ...args], { encoding: "utf8", stdio: "pipe" });
  const before = readFileSync(file, "utf8");
  assert.match(run(), /chip\n {2}shows:[\s\S]*on-chip[\s\S]*Nobody has compared[\s\S]*4\. Does anything in the picture contradict/);
  assert.equal(readFileSync(file, "utf8"), before, "looking records nothing");
  const shots = join(dir, "critique"), round = join(shots, "round-1");
  assert.throws(() => run("--saw", SAW, "--look", shots), /no pictures in/);
  mkdirSync(round, { recursive: true });
  writeFileSync(join(round, "facts.json"), JSON.stringify(shot(readDrawing(scene), [{ id: "a.b", level: "fix", text: "Say {it}." }]).facts));
  writeFileSync(join(round, "notes.json"), JSON.stringify({ accepted: { "a.b": 'It is "right" {here} because the words say so.' } }));
  assert.throws(() => run("--saw", "Fine.", "--look", shots), /what you saw/);
  assert.throws(() => run("--saw", SAW), /--look/);
  const said = SAW + ' It said "chip" {here}, and \\ was fine.';
  run("--saw", said, "--look", shots); run("--saw", said + " Twice.", "--look", shots);
  const { looked } = read(file).picture;
  assert.equal(looked.saw, said + " Twice.");
  const after = read(file); delete after.picture.looked;
  assert.deepEqual(after, doc);
  assert.doesNotMatch(run(), /Nobody has compared|has changed since/);
  writeFileSync(scene, readFileSync(scene, "utf8") + "\n// moved\n");
  assert.match(run(), /has changed since/);
});

test("somebody has compared every finished drawing here with its note, and read every reworded line", () => {
  for (const f of readdirSync(SPECS).filter(f => f.endsWith(".scene.mjs"))) {
    const doc = read(join(SPECS, f.replace(".scene.mjs", ".spec.json")));
    assert.deepEqual(researchReport(doc, { scene: readDrawing(join(SPECS, f)) }).warnings, [], f);
  }
});
