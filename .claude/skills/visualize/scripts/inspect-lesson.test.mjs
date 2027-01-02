import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { createCatalog } from "../src/sdk/catalog.mjs";
import { routeTopicWithCatalog } from "../src/sdk/routing.mjs";

const run = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, "inspect-lesson.mjs"), ...args],
  { cwd: tmpdir(), timeout: 10000, encoding: "utf8" });

test("topic CLI matches the SDK from outside the checkout and supports both flag styles", () => {
  const prompt = "Let me change the bypass ratio.";
  const result = run("--topic", prompt);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), routeTopicWithCatalog(createCatalog(), { prompt }));
  const noOutput = run("--topic=Text only. Show a jet engine", "--scan-offset=0");
  assert.equal(JSON.parse(noOutput.stdout).action, "skip");
  const incident = run("--topic", "Why did the queue grow yesterday? We have no metrics yet.");
  assert.equal(JSON.parse(incident.stdout).action, "clarify");
  const last = run("--scan-offset=1000000", "--topic", "Show a jet engine");
  assert.equal(JSON.parse(last.stdout).action, "build");
});

test("bad topic and scan flags produce one diagnostic and no JSON", () => {
  for (const args of [
    ["--topic"], ["--topic", "--include-dist"], ["--topic="], ["--topic", "a", "--topic=b"],
    ["demo", "--topic", "jet engine"], ["demo", "--scan-offset=1"], ["--scan-offset="],
    ["--scan-offset=1.5"], ["--scan-offset=-1"], ["--scan-offset=0", "--scan-offset=1"],
  ]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2, args.join(" "));
    assert.equal(stdout, "");
    assert.match(stderr, /^Usage:/);
  }
});

test("link flags are scoped to exact lesson IDs and reject unsupported views", () => {
  const step = run("turbofan-studio", "--step", "2", "--variant=airliner");
  assert.equal(step.status, 0, step.stderr);
  const link = JSON.parse(step.stdout);
  assert.equal(link.href, "gallery/lessons/turbofan-studio.html#step=2&variant=airliner");
  assert.equal(link.launched, false);
  for (const args of [
    ["--topic", "test", "--mode=studio"], ["--mute"], ["--step=1"], ["--step", "-1", "demo"],
    ["--step=0.5", "demo"], ["--set=foo", "demo"], ["--set", "foo=true", "demo"],
    ["--set", "foo=1", "--set=foo=2", "demo"], ["--mode=studio", "--mode", "interactive", "demo"],
  ]) assert.equal(run(...args).status, 2, args.join(" "));
  for (const arg of ["--mode=quick", "--set=missing=6", "--step=72"]) {
    const response = run("turbofan-studio", arg);
    assert.equal(response.status, 1);
    assert.match(response.stderr, /^inspect:/);
    assert.equal(response.stdout, "");
  }
});

test("agents without MCP can check actual controls, claims and limitations before linking", () => {
  const id = "nvidia-rubin-nvl72";
  const details = run(id, "--details");
  assert.equal(details.status, 0, details.stderr);
  const lesson = JSON.parse(details.stdout);
  assert.equal(lesson.steps.length, lesson.stepCount);
  assert.ok(lesson.controls.find(c => c.id === "inletTempC"));
  assert.doesNotMatch(details.stdout, /modelSrc|checkSrc|formatSrc|originalPrompt|data:audio/);
  const proof = run(id, "--evidence", "--step=4", "--claim-id", "fabric", "--expected-sha256", lesson.review.sha256);
  assert.equal(proof.status, 0, proof.stderr);
  const evidence = JSON.parse(proof.stdout);
  assert.equal(evidence.claims[0].kind, "disputed");
  assert.equal(evidence.claims[0].resolvedSources.length, 2);
  assert.deepEqual(evidence.review, lesson.review);
  for (const flags of [[], ["--details"], ["--evidence"], ["--step=1"]]) {
    const stale = run(id, ...flags, "--expected-sha256=" + "0".repeat(64));
    assert.equal(stale.status, 1);
    assert.equal(stale.stdout, "");
    assert.match(stale.stderr, /lesson changed/i);
  }
  assert.equal(JSON.parse(run(id, "--evidence", "--offset=999").stdout).claims.length, 0);
  for (const args of [
    ["--details"], [id, "--details", "--evidence"], [id, "--details", "--step=2"],
    [id, "--evidence", "--set=value=3"], [id, "--claim-id", "fabric"], ["--offset", "1"],
  ]) assert.equal(run(...args).status, 2, args.join(" "));
});
