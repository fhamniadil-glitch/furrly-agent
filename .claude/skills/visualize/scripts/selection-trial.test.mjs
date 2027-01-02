import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { blankRun, readTrial, renderTrial, scoreSelection } from "./selection-trial.mjs";

const trial = readTrial();
const ids = group => trial.cases.filter(c => c.group === group).map(c => c.id);
const [positive, missed, unclear] = ids("use");
const [negative, skipped] = ids("skip");
const [ambiguous] = ids("judge");

test("host trials interleave the published prompts deterministically and exclude follow-ups", () => {
  assert.deepEqual(readTrial(), trial);
  assert.deepEqual(["use", "skip", "judge"].map(k => ids(k).length), [12, 8, 4]);
  assert.equal(new Set(trial.cases.map(c => c.id)).size, 24);
  assert.ok(new Set(trial.cases.slice(0, 8).map(c => c.group)).size > 1);
  assert.ok(trial.cases.every(c => !c.prompt.includes("same cache")));
  assert.match(trial.skillSha256, /^[a-f0-9]{64}$/);
});

test("blank, uncertain and discretionary trials never inflate selection rates", () => {
  const run = blankRun(trial);
  const empty = scoreSelection(trial, run);
  assert.equal(empty.recorded, 0);
  assert.equal(empty.used + empty.skipped, 0);
  run.observations = [
    { id: positive, selection: "studio", format: "met" },
    { id: missed, selection: "other", format: "unseen" },
    { id: unclear, selection: "unknown", format: "unseen" },
    { id: negative, selection: "studio", format: "violated" },
    { id: skipped, selection: "none", format: "met" },
    { id: ambiguous, selection: "studio", format: "violated" },
  ];
  const score = scoreSelection(trial, run);
  assert.equal(score.recorded, 6);
  assert.equal(score.used, 1);
  assert.equal(score.skipped, 1);
  assert.equal(score.other, 1);
  assert.deepEqual(score.missed, [missed]);
  assert.deepEqual(score.unknown, [unclear]);
  assert.deepEqual(score.unwanted, [negative]);
  assert.equal(score.judgment, 1);
  assert.equal(score.formatChecked, 4);
  assert.deepEqual(score.violations, [negative, ambiguous]);
});

test("reject mixed versions, invented prompts, unrecognized values, duplicates and private extra fields", () => {
  const base = blankRun(trial);
  const one = { id: positive, selection: "studio", format: "met" };
  for (const change of [
    { version: 2 }, { skillSha256: "changed" }, { suiteSha256: "changed" }, { profileSha256: "changed" },
    { host: 23 }, { model: "x".repeat(200) }, { otherSkills: "sometimes" }, { notes: "conversation" },
    { observations: [one, one] }, { observations: null }, { observations: [null] },
    ...[{ id: "missing" }, { format: "" }, { selection: "maybe" }, { text: "private" }]
      .map(c => ({ observations: [{ ...one, ...c }] })),
  ]) assert.throws(() => scoreSelection(trial, { ...base, ...change }));
});

test("the offline document embeds only bounded trial data and escapes prompt markup", () => {
  const copy = structuredClone(trial);
  copy.cases[0].prompt = "</script><script>window.unwanted=true</script>";
  const html = renderTrial(copy);
  assert.doesNotMatch(html, /<script>window.unwanted|<script src=|<link rel="stylesheet"/);
  assert.match(html, /connect-src 'none'/);
  assert.ok(html.includes(trial.skillSha256));
});

test("the CLI writes a standalone page and scores an exported run from any working directory", t => {
  const dir = mkdtempSync(join(tmpdir(), "selection-trial-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, "selection-trial.mjs"), ...args],
    { cwd: dir, encoding: "utf8", stdio: "pipe" });
  command("--out", "local/trial.html");
  assert.equal(readFileSync(join(dir, "local/trial.html"), "utf8"), renderTrial(trial));
  const file = join(dir, "run.json");
  const run = { ...blankRun(trial), host: "Sample", model: "Fixture",
    observations: [{ id: positive, selection: "studio", format: "met" }] };
  writeFileSync(file, JSON.stringify(run));
  assert.deepEqual(JSON.parse(command("--score", file)), scoreSelection(trial, run));
  const paired = JSON.parse(command("--compare", file, file));
  assert.deepEqual(paired.settingsChanged, []);
  assert.equal(paired.selection.confirmed, 1);
  assert.throws(() => command("--compare", file));
  assert.throws(() => command("--compare", file, dir));
  assert.throws(() => command("--out", file));
  assert.throws(() => command("--out", "trial.html", "--score", file));
  assert.throws(() => command("--other"));
  writeFileSync(join(dir, "keep.html"), "existing page");
  assert.throws(() => command("--out", "keep.html"));
  assert.equal(readFileSync(join(dir, "keep.html"), "utf8"), "existing page");
});

test("paired comparisons separate unknown, missing, discretionary and observed changes", async () => {
  const { compareSelection } = await import("./selection-trial.mjs");
  const run = (host, choices) => ({ ...blankRun(trial), host, model: "Fixture", observations:
    choices.map(([id, selection, format = "unseen"]) => ({ id, selection, format })) });
  const left = run("One", [
    [positive, "none", "met"], [negative, "none"], [missed, "none"], [ambiguous, "studio", "violated"],
    [unclear, "unknown"], [skipped, "other"],
  ]);
  const right = run("Two", [
    [unclear, "studio"], [positive, "studio", "violated"], [missed, "other"], [negative, "studio"],
    [ambiguous, "none", "met"],
  ]);
  const result = compareSelection(trial, left, right);
  assert.deepEqual(result.settingsChanged, ["host"]);
  assert.equal(result.paired, 5);
  assert.equal(result.selection.confirmed, 3);
  assert.deepEqual(result.selection.gained, [positive]);
  assert.deepEqual(result.selection.lost, [negative]);
  assert.deepEqual(result.selection.unknown, [unclear]);
  assert.deepEqual(result.selection.discretionary, [ambiguous]);
  assert.deepEqual(result.format.gained, [ambiguous]);
  assert.deepEqual(result.format.lost, [positive]);
  assert.equal(result.format.confirmed, 2);
  assert.deepEqual(result.onlyLeft, [skipped]);
  assert.equal(result.unobserved, 18);
  assert.equal(compareSelection(trial, blankRun(trial), blankRun(trial)).paired, 0);
  assert.throws(() => compareSelection(trial, left, { ...right, profileSha256: "another" }), /version/);
  assert.throws(() => compareSelection(trial, left, { ...right, observations: right.observations.concat(right.observations) }), /duplicate/);
});

test("offline prompt checks never report a host choice", () => {
  const raw = execFileSync(process.execPath, [join(import.meta.dirname, "selection-trial.mjs"), "--offline"],
    { encoding: "utf8", cwd: tmpdir(), stdio: "pipe" });
  const result = JSON.parse(raw);
  assert.equal(result.hostSelection, "unmeasured");
  assert.deepEqual(result.counts, { use: 12, skip: 8, judge: 4 });
  assert.equal(result.cases.length, 24);
  assert.deepEqual(result.failures, []);
  assert.ok(result.cases.every(c => !("selection" in c) && c.parity && c.id));
  assert.ok(result.cases.filter(c => c.group === "judge").every(c => c.expected === null));
  assert.ok(result.cases.some(c => c.engine === "A" && c.mode === "studio"));
});
