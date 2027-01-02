import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { projectDirs, projectPath } from "./projects.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "visualize-projects-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("flat and grouped projects share one slug namespace", t => {
  const root = fixture(t);
  const base = join(root, "examples");
  const flat = join(base, "existing");
  const studio = join(base, "studio", "new");
  const legacy = join(base, "legacy", "queue");
  assert.equal(projectPath(root, "new", "studio"), studio);
  assert.equal(projectPath(root, "queue", "legacy"), legacy);
  for (const dir of [flat, studio, legacy]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, dir === legacy ? "scene.ts" : "build.mjs"), "");
  }
  assert.deepEqual(projectDirs(root), [flat, legacy, studio]);
  assert.equal(projectPath(root, "existing", "studio"), flat);
  assert.equal(projectPath(root, "queue"), legacy);
  assert.throws(() => projectPath(root, "queue", "studio"), /another group/);
  for (const slug of ["studio", "legacy", ".", "..", "../outside", "a/b"]) {
    assert.throws(() => projectPath(root, slug), /Invalid or reserved/);
  }
  assert.throws(() => projectPath(root, "New"), /case/);
  mkdirSync(join(base, "new"));
  writeFileSync(join(base, "new", "build.mjs"), "");
  assert.throws(() => projectPath(root, "new"), /Duplicate/);
  assert.throws(() => projectDirs(root), /Duplicate/);
});

test("empty folders and ordinary files cannot shadow a project", t => {
  const root = fixture(t);
  const base = join(root, "examples");
  const flat = join(base, "foo");
  const grouped = join(base, "studio", "foo");
  mkdirSync(flat, { recursive: true });
  writeFileSync(join(flat, "build.mjs"), "");
  mkdirSync(grouped, { recursive: true });
  mkdirSync(join(base, "legacy"));
  writeFileSync(join(base, "legacy", "foo"), "");
  assert.deepEqual(projectDirs(root), [flat]);
  assert.equal(projectPath(root, "foo"), flat);
  assert.equal(projectPath(root, "foo", "studio"), flat);

  // A directory named like an entry file is not a runnable project.
  mkdirSync(join(grouped, "scene.ts"));
  assert.deepEqual(projectDirs(root), [flat]);
  assert.equal(projectPath(root, "foo"), flat);
});

test("only a real project reserves a slug, including across groups and case variants", t => {
  const root = fixture(t);
  const base = join(root, "examples");
  const legacy = join(base, "legacy", "demo");
  const studio = join(base, "studio", "Demo");
  mkdirSync(legacy, { recursive: true });
  writeFileSync(join(legacy, "notes.md"), "");
  assert.equal(projectPath(root, "Demo", "studio"), studio);
  mkdirSync(studio, { recursive: true });
  writeFileSync(join(studio, "build.mjs"), "");
  assert.equal(projectPath(root, "Demo"), studio);
  writeFileSync(join(legacy, "scene.ts"), "");
  assert.throws(() => projectDirs(root), /Duplicate project slug/);
  assert.throws(() => projectPath(root, "Demo"), /Duplicate project slug/);
  assert.equal(projectPath(root, "other"), join(base, "studio", "other"));
});

test("publish reports lookup errors through its CLI before checking the build", () => {
  const cli = join(import.meta.dirname, "..", "publish.mjs");
  const result = spawnSync(process.execPath, [cli, "studio", "--preflight"], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), "publish: Invalid or reserved project slug: studio");
});
