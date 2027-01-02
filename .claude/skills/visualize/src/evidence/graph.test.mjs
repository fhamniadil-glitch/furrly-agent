import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  buildClaimGraph,
  impactOfSource,
  impactOfField,
  impactOfClaim,
  traceOutput,
  assessEvidenceDimensions,
  CLAIM_GRAPH_SCHEMA,
} from "./graph.mjs";

const root = resolve(import.meta.dirname, "../..");

const sampleLesson = {
  sceneId: "sample-physics",
  controls: [{ id: "mass", min: 1, max: 10, step: 1 }],
  steps: [
    { title: "Horizon grows linearly", narration: "A 10 solar-mass horizon has radius 29.5 km." },
    { title: "Interior unknown", narration: "The interior singularity is outside general relativity." },
  ],
  evidence: {
    version: 2,
    domain: "schwarzschild",
    sources: [
      { id: "ref-a", title: "GR Textbook", location: "Ch. 6", url: "https://example.org/gr", accessed: "2026-01-01", recheckBy: "2027-01-01", sha256: "a".repeat(64) },
    ],
    claims: [
      {
        id: "linear-radius",
        kind: "sourced",
        text: "Radius is 29.5 km at 10 M_sun.",
        basis: "Schwarzschild metric.",
        steps: [0],
        sources: ["ref-a"],
        passages: { "ref-a": "The Schwarzschild radius at 10 solar masses is 29.5 km." },
        checks: [{ field: "radiusKm", eq: 29.5 }],
      },
      {
        id: "interior-gap",
        kind: "unknown",
        text: "Quantum gravity effects at r = 0 are unknown.",
        basis: "No confirmed theory of quantum gravity.",
        steps: [1],
      },
    ],
    coverage: [
      { title: ["linear-radius"], narration: ["linear-radius"] },
      { title: ["interior-gap"], narration: ["interior-gap"] },
    ],
    cases: [
      { id: "m10", claim: "linear-radius", step: 0, variant: "default", basis: "2.95 * 10", params: { mass: 10 }, checks: [{ field: "radiusKm", eq: 29.5 }] },
    ],
    limits: ["Static non-rotating mass only."],
  },
};

test("buildClaimGraph constructs reverse impact index for sources, fields, claims, and abstentions", () => {
  const graph = buildClaimGraph(sampleLesson);
  assert.equal(graph.schema, CLAIM_GRAPH_SCHEMA);
  assert.equal(graph.subjectId, "sample-physics");

  const srcImpact = impactOfSource(graph, "ref-a");
  assert.deepEqual(srcImpact.claims, ["linear-radius"]);
  assert.deepEqual(srcImpact.cases, ["m10"]);
  assert.deepEqual(srcImpact.steps, [0]);
  assert.deepEqual(srcImpact.copyFields, ["copy:0:narration", "copy:0:title"]);

  const fieldImpact = impactOfField(graph, "radiusKm");
  assert.deepEqual(fieldImpact.claims, ["linear-radius"]);
  assert.deepEqual(fieldImpact.cases, ["m10"]);

  const claimImpact = impactOfClaim(graph, "linear-radius");
  assert.deepEqual(claimImpact.sources, ["ref-a"]);
  assert.deepEqual(claimImpact.fields, ["radiusKm"]);

  const groundedTrace = traceOutput(graph, "copy:0:narration");
  assert.equal(groundedTrace.grounded, true);
  assert.equal(groundedTrace.abstained, false);
  assert.equal(groundedTrace.chain[0].sources[0].sourceId, "ref-a");

  const unknownTrace = traceOutput(graph, "copy:1:narration");
  assert.equal(unknownTrace.grounded, false);
  assert.equal(unknownTrace.abstained, true);
  assert.deepEqual(graph.gaps.unknownClaims, ["interior-gap"]);
});

test("buildClaimGraph traces transitive equation dependencies on visualize.spec/1 specs", () => {
  const spec = JSON.parse(readFileSync(resolve(root, "examples/specs/gear-pair.spec.json"), "utf8"));
  const graph = buildClaimGraph(spec);
  assert.equal(graph.domain, "gear-pair");
  const imp = impactOfField(graph, "inputRpm");
  assert.ok(imp.equations.includes("inputOmegaRadS"));
  assert.ok(imp.equations.includes("mechanicalPowerW"), "transitive equation dependency reached");
  assert.ok(imp.equations.includes("outputRpm"));

  const trace = traceOutput(graph, "entity:driven");
  assert.equal(trace.grounded, true);
  assert.ok(trace.chain.some(c => c.claimId === "external-reversal"));
});

test("assessEvidenceDimensions keeps all 7 trust dimensions independent", () => {
  const preview = assessEvidenceDimensions(sampleLesson, {
    reviewSummary: { status: "unsigned", integrity: "matched", authenticated: false },
    benchmark: { digest: "b".repeat(64), endorsed: false },
    modelChecksPassed: true,
  });
  assert.equal(preview.artifactIntegrity, "matched");
  assert.equal(preview.sourceCoverage, "complete");
  assert.equal(preview.modelChecks, "passed");
  assert.equal(preview.reviewIdentity, "ai-review");
  assert.equal(preview.benchmark, "tested");
  assert.equal(preview.publication, "preview");
  assert.ok(preview.reasons.includes("missing_human_signatures"));

  const blocked = assessEvidenceDimensions(sampleLesson, {
    reviewSummary: { status: "changed", integrity: "changed", authenticated: false },
    freshness: { summary: { due: 1, unavailable: 0 } },
    modelChecksPassed: false,
  });
  assert.equal(blocked.sourceCoverage, "expired");
  assert.equal(blocked.modelChecks, "failed");
  assert.equal(blocked.publication, "blocked");
  assert.ok(blocked.reasons.includes("source_recheck_due"));
  assert.ok(blocked.reasons.includes("model_or_dimension_check_failed"));
});
