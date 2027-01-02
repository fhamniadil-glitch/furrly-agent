import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { listDomains, inspectDomain, validateDomainManifest, DOMAIN_SCHEMA } from "./domains.mjs";
import { benchmarkCases, runBenchmarks } from "./benchmarks.mjs";
import { evaluateModelEquations } from "../spec/expr.mjs";
import { validateSpec } from "../spec/schema.mjs";

const root = resolve(import.meta.dirname, "../..");

test("all five pilot domain packages validate and report honest endorsement and reviewer coverage", () => {
  const domains = listDomains({ now: "2026-12-17T00:00:00Z" });
  assert.deepEqual(domains.map(d => d.id), ["schwarzschild", "lru-trace", "turbofan-split", "gear-pair", "pid-control"]);
  for (const d of domains) {
    assert.equal(d.schema, DOMAIN_SCHEMA);
    assert.ok(d.caseCount >= 10, `${d.id} has at least 10 independent cases`);
    assert.match(d.benchmark.digest, /^[a-f0-9]{64}$/);
    assert.equal(d.benchmark.endorsed, false, "unsigned pack must not claim endorsement");
    assert.equal(d.reviewerCoverage.independentPair, false, "empty registry must report false independentPair");
    assert.ok(d.assumptions.length > 0 && d.limits.length > 0);
    assert.ok(d.terminology.length > 0 && d.misconceptions.length > 0 && d.adversarialFaults.length > 0);
  }
  assert.throws(() => inspectDomain("../evil"), /Unknown benchmark domain/);
  assert.throws(() => validateDomainManifest({ schema: "bad", id: "gear-pair" }, "gear-pair"), /Invalid domain manifest/);
});

test("gear-pair declarative spec matches all 24 independent benchmark cases and catches wrong direction or inverted ratio", () => {
  const spec = JSON.parse(readFileSync(resolve(root, "examples/specs/gear-pair.spec.json"), "utf8"));
  validateSpec(spec);
  const cases = benchmarkCases("gear-pair");
  assert.equal(cases.length, 24);
  const model = params => evaluateModelEquations(spec.model.equations, params);
  assert.equal(runBenchmarks(cases, [{ name: "ideal", defaults: {} }], model), 24);

  // Planted fault 1: same-direction rotation (+outputRpm)
  assert.throws(
    () => runBenchmarks(cases, [{ name: "ideal", defaults: {} }], p => {
      const out = model(p);
      return { ...out, outputRpm: Math.abs(out.outputRpm) };
    }),
    /Benchmark mismatch outputRpm/
  );

  // Planted fault 2: inverted torque ratio (N1/N2 instead of N2/N1)
  assert.throws(
    () => runBenchmarks(cases, [{ name: "ideal", defaults: {} }], p => {
      const out = model(p);
      return { ...out, outputTorqueNm: Number((p.inputTorqueNm * p.driverTeeth / p.drivenTeeth).toFixed(2)) };
    }),
    /Benchmark mismatch outputTorqueNm/
  );
});
