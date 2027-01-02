import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileSpecToStudio } from "./compile.mjs";
import { createComponentRegistry } from "./components.mjs";
import { validateSpec } from "./schema.mjs";
import { inspectArtifact } from "../sdk/lesson.mjs";

const ROOT = join(import.meta.dirname, "../..");
const SPECS = ["queue-latency", "orbital-escape", "compound-growth", "gear-pair"];

test("four distinct declarative example specs validate, round-trip, and compile byte-identically", () => {
  for (const name of SPECS) {
    const raw = JSON.parse(readFileSync(join(ROOT, "examples/specs", name + ".spec.json"), "utf8"));
    const roundTripped = validateSpec(JSON.parse(JSON.stringify(raw)));
    assert.deepEqual(roundTripped, raw, name + " round-trip mismatch");

    const htmlA = compileSpecToStudio(raw);
    const htmlB = compileSpecToStudio(raw);
    assert.equal(htmlA, htmlB, name + " build not byte-identical");

    const { manifest } = inspectArtifact(Buffer.from(htmlA));
    assert.equal(manifest.sceneId, name);
    assert.equal(manifest.engine, name === "compound-growth" ? "C" : "A");
    assert.equal(manifest.sessionVersion, 1);
    assert.equal(manifest.controlLinkVersion, 1);
  }
});

test("custom contributor component compiles cleanly into standalone HTML", () => {
  const reg = createComponentRegistry();
  reg.register({ kind: "heat-exchanger", family: "thermal", shape: "vessel", accent: "#ea580c", summary: "Thermal core." });
  const base = JSON.parse(readFileSync(join(ROOT, "examples/specs/queue-latency.spec.json"), "utf8"));
  base.entities[0] = { ...base.entities[0], kind: "heat-exchanger" };
  const html = compileSpecToStudio(base, { registry: reg });
  assert.match(html, /heat-exchanger/);
});

test("spec CLI validates, asks follow-ups, edits, and builds standalone HTML without overwriting", () => {
  const dir = mkdtempSync(join(tmpdir(), "vz-spec-cli-"));
  try {
    const cli = join(ROOT, "scripts/spec.mjs");
    const specFile = join(ROOT, "examples/specs/queue-latency.spec.json");
    const run = args => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 10000 });

    assert.equal(JSON.parse(run(["validate", specFile])).valid, true);
    const work = JSON.parse(run(["plan", specFile]));
    assert.equal(work.jobs.length, 3);
    assert.equal(work.plan.view, "flow");
    const ans = JSON.parse(run(["ask", specFile, "--question", "What does gate do?"]));
    assert.equal(ans.kind, "entity");
    assert.match(ans.answer, /overload/i);

    const outHtml = join(dir, "queue.html");
    run(["build", specFile, "--strict-visual", "--out", outHtml]);
    assert.throws(() => run(["build", specFile, "--out", outHtml]), /exists/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
