import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractStudioConfigFromHtml } from "../../src/contracts/embedded.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { simModel } from "./model.mjs";
import { recencyFrame } from "./recency-frame.mjs";

test("spatial recency orders and references exactly match all 32 cache states", () => {
  for (const capacity of [2, 3, 4, 5]) {
    for (let accessStep = 0; accessStep < 8; accessStep++) {
      const result = simModel({ capacity, accessStep });
      const view = recencyFrame(result);
      assert.equal(view.entries.length, result.size);
      assert.equal(view.links.length, result.size);
      assert.equal(view.evicted, result.lastOp.evicted ?? null);
      assert.equal(view.operation, result.lastOp.shortLabel);
      for (const [i, key] of result.order.entries()) {
        assert.deepEqual(view.links[i], { key, rank: i + 1 });
        assert.equal(view.entries[i].value, result.values[key]);
        assert.equal(view.entries[i].key, key);
        if (i) assert.ok(view.entries[i].x > view.entries[i - 1].x);
      }
      assert.ok(view.entries.every(e => e.key !== view.evicted));
      assert.equal(view.positions.length, capacity);
    }
  }
});

test("the latest eviction marker must clear on a subsequent hit or miss", () => {
  const at = (capacity, accessStep) => recencyFrame(simModel({ capacity, accessStep }));
  assert.equal(at(4, 6).evicted, "B");
  assert.equal(at(3, 4).evicted, "B");
  assert.equal(at(3, 5).evicted, null);
  assert.equal(at(2, 5).evicted, null);
  assert.equal(at(4, 3).orderText, "A:42  →  C:89  →  B:17");
});

test("spatial LRU requires explicit dual-view mode and preserves the lesson contract", t => {
  const folder = mkdtempSync(join(tmpdir(), "visualize-lru-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const output = join(folder, "lesson.html");
  function build(...args) {
    execFileSync(process.execPath, [join(import.meta.dirname, "build.mjs"), "--out", output, ...args], { stdio: "pipe" });
    return extractStudioConfigFromHtml(readFileSync(output, "utf8"));
  }
  assert.throws(() => build("--spatial"), /requires --mode/);
  const baseline = build("--mode", "interactive");
  const spatial = build("--spatial", "--mode=interactive");
  assert.equal(baseline.engine, "C");
  assert.equal(spatial.engine, "A");
  for (const key of ["sceneId", "mode", "sessionVersion", "controlLinkVersion", "controls", "variants", "voice", "evidence", "telemetry"]) {
    assert.deepEqual(spatial[key], baseline[key], key);
  }
  const learningSteps = config => config.steps.map(({ callouts, reveal, ...step }) => step);
  assert.deepEqual(learningSteps(spatial), learningSteps(baseline));
});
