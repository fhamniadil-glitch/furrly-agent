import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { compileSpecToStudio } from "../src/spec/compile.mjs";
import { validateSpec } from "../src/spec/schema.mjs";
import { createLesson, leftovers, starterFor, STARTERS } from "./new-lesson.mjs";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "vz new lesson "));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

for (const from of Object.keys(STARTERS)) {
  test("a lesson started from " + from + " builds at once with every V5 feature and one reading level", () => {
    const lesson = createLesson({ slug: "new-" + from, topic: "How does it work?", from, dir: join(tmp, from) });
    const spec = read(lesson.spec);
    validateSpec(spec); // Throws on a fault.
    assert.equal(spec.domain, "general");
    assert.equal(spec.depths, undefined);
    // Records of someone checking the example say nothing about the copy.
    assert.equal(spec.evidence.trace, undefined);
    assert.equal(spec.picture?.looked, undefined);
    assert.ok(spec.evidence.sources.every(source => !source.verified && !source.sha256));
    assert.ok(spec.whatIfs.length && spec.comparisons.length && spec.learningLoop.predictChoice);
    assert.ok(spec.steps.some(step => step.cues?.length));
    assert.match(compileSpecToStudio(spec, { scenePath: lesson.scene }), /<title>Draft · /);
    assert.throws(() => compileSpecToStudio(spec, { strictVisual: true, scenePath: lesson.scene }), /remove draft/);
  });
}

test("a strict build refuses a draft, and sentences left over from the example", () => {
  const { spec: file } = createLesson({ slug: "left-over", topic: "How do bats hear?", from: "sound", dir: join(tmp, "left") });
  const spec = read(file);
  assert.ok(leftovers(spec).length > 10);
  const out = join(tmp, "left.html");
  const build = () => spawnSync(process.execPath, [join(import.meta.dirname, "spec.mjs"), "build", file, "--strict-visual", "--out", out], { encoding: "utf8" });
  assert.match(build().stderr, /still come from the example/);
  delete spec.evidence.draft;
  writeFileSync(file, JSON.stringify(spec));
  assert.match(build().stderr, /still come from the example/);
  assert.equal(existsSync(out), false);
});

test("the ten finished lessons share no sentences", () => {
  for (const name of Object.keys(STARTERS)) {
    assert.deepEqual(leftovers({ ...starterFor(name), id: name }), [], name);
  }
});

test("it explains a missing choice and never writes over a folder", () => {
  assert.throws(() => createLesson({ slug: "x", topic: "Q?", dir: join(tmp, "x") }), /sound +waves/);
  assert.throws(() => createLesson({ slug: "x", topic: "Q?", from: "sound", dir: join(tmp, "left") }), /not empty/);
  assert.throws(() => createLesson({ slug: "../x", topic: "Q?", from: "sound" }), /slug/);
  assert.throws(() => createLesson({ slug: "x", topic: " ", from: "sound" }), /--topic/);
});
