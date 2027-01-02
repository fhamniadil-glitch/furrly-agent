import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const cli = resolve(root, "scripts/domain-quality.mjs");

function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8" });
}

test("domain-quality CLI lists all five pilot domains with honest endorsement", () => {
  const res = run("domains", "--as-of", "2026-12-17");
  assert.equal(res.status, 0, res.stderr);
  const data = JSON.parse(res.stdout);
  assert.deepEqual(data.domains.map(d => d.id), ["schwarzschild", "lru-trace", "turbofan-split", "gear-pair", "pid-control"]);
  assert.ok(data.domains.every(d => d.benchmark.endorsed === false));
});

test("domain-quality CLI builds claim graph and traces field impact on gear-pair spec", () => {
  const res = run("graph", "examples/specs/gear-pair.spec.json", "--impact-field", "inputRpm");
  assert.equal(res.status, 0, res.stderr);
  const data = JSON.parse(res.stdout);
  assert.ok(data.equations.includes("mechanicalPowerW"));
  assert.ok(data.equations.includes("outputRpm"));
});

test("domain-quality CLI passes dimensional audit on gear-pair spec and runs adversarial suite", () => {
  const dim = run("dimensions", "examples/specs/gear-pair.spec.json");
  assert.equal(dim.status, 0, dim.stderr);
  assert.equal(JSON.parse(dim.stdout).ok, true);

  const adv = run("adversarial");
  assert.equal(adv.status, 0, adv.stderr);
  const report = JSON.parse(adv.stdout);
  assert.equal(report.falsePositives, 0);
  assert.equal(report.escaped, 0);
  assert.equal(report.detectionRate, 1);
});

test("domain-quality CLI generates deterministic freshness report across gallery/lessons", () => {
  const res = run("freshness", "gallery/lessons", "--as-of", "2026-12-17");
  assert.equal(res.status, 0, res.stderr);
  const data = JSON.parse(res.stdout);
  assert.ok(data.checked >= 1);
  assert.equal(data.today, "2026-12-17");
});
