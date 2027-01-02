import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { studioPage } from "../src/compiler/studio-page.mjs";
import { createSessionState } from "../src/contracts/session.mjs";
import { inspectArtifact } from "../src/sdk/lesson.mjs";

const CLI = join(import.meta.dirname, "session.mjs");
const run = args => execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 10000 });

test("session CLI creates, edits, inspects, undoes, redoes, and refuses to overwrite", () => {
  const dir = mkdtempSync(join(tmpdir(), "vz-session-cli-"));
  try {
    const htmlPath = join(dir, "demo.html");
    const html = studioPage({
      title: "CLI Demo", sceneId: "cli-demo", engine: "A", mode: "interactive",
      variants: [
        { name: "base", label: "Base", defaults: { x: 2 } },
        { name: "alt", label: "Alt", defaults: { x: 8 } },
      ],
      controls: [{ id: "x", label: "X", min: 0, max: 10, step: 1, unit: "m" }],
      telemetry: [{ id: "y", label: "Y" }],
      steps: [{ tab: "One", title: "Step one", narration: "Original narration.", focus: ["partA"], sim: { x: 2 }, callouts: [{ target: "partA", label: "Part A" }] }],
      sceneBundle: "globalThis.STUDIO_SCENE = { mount() { return {}; } };",
    });
    writeFileSync(htmlPath, html);

    const s0Path = join(dir, "s0.json");
    const created = JSON.parse(run([
      "create", "--lesson", htmlPath, "--param", "x=6",
      "--baseline-variant", "base", "--baseline-param", "x=2", "--baseline-label", "Ref",
      "--focus", "partA", "--out", s0Path,
    ]));
    assert.equal(created.session.revision, 0);
    assert.equal(created.linkSupport, "full");
    assert.equal(created.impact.baselineParamDeltas[0].delta, 4);

    // Refuses to overwrite existing file
    assert.throws(() => run(["create", "--lesson", htmlPath, "--out", s0Path]), /exists|EEXIST/i);

    // Dry-run edit prints diff without writing
    const preview = JSON.parse(run([
      "edit", s0Path, "--lesson", htmlPath, "--op", "update_step_copy",
      "--json", JSON.stringify({ step: 0, narration: "Updated copy for check." }), "--dry-run",
    ]));
    assert.equal(preview.dryRun, true);
    assert.equal(preview.impact.reviewInvalidated, true);

    // Commit edit to s1.json
    const s1Path = join(dir, "s1.json");
    const edited = JSON.parse(run([
      "edit", s0Path, "--lesson", htmlPath, "--op", "update_step_copy",
      "--json", JSON.stringify({ step: 0, narration: "Updated copy for check." }), "--out", s1Path,
    ]));
    assert.equal(edited.session.revision, 1);

    // Inspect
    const inspected = JSON.parse(run(["inspect", s1Path, "--lesson", htmlPath]));
    assert.equal(inspected.impact.reviewInvalidated, true);
    assert.equal(inspected.requiresSessionFile, true);

    // Undo -> s2.json, Redo -> s3.json
    const s2Path = join(dir, "s2.json");
    const undone = JSON.parse(run(["undo", s1Path, "--lesson", htmlPath, "--out", s2Path]));
    assert.equal(undone.session.revision, 2);
    assert.equal(undone.impact.reviewInvalidated, false);

    const s3Path = join(dir, "s3.json");
    const redone = JSON.parse(run(["redo", s2Path, "--lesson", htmlPath, "--out", s3Path]));
    assert.equal(redone.session.revision, 3);
    assert.equal(redone.impact.reviewInvalidated, true);

    // Bind a browser-created session (htmlSha256: null)
    const { config } = inspectArtifact(readFileSync(htmlPath));
    const draftPath = join(dir, "browser.json");
    writeFileSync(draftPath, JSON.stringify(createSessionState(config, { htmlSha256: null })));
    const boundPath = join(dir, "bound.json");
    const bound = JSON.parse(run(["bind", draftPath, "--lesson", htmlPath, "--out", boundPath]));
    assert.match(bound.session.htmlSha256, /^[a-f0-9]{64}$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("session CLI works directly against curated catalog IDs", () => {
  const out = JSON.parse(run(["create", "--lesson", "turbofan-studio", "--param", "bypassRatio=4", "--baseline-label", "Ref"]));
  assert.equal(out.session.lessonId, "turbofan-studio");
  assert.equal(out.linkSupport, "step-only");
});
