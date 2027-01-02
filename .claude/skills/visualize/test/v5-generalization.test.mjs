import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CONCEPT_SCHEMA,
  decomposeConcept,
  exploreRepresentations,
  evaluateVisualQuality,
  HUMAN_QUALITY_RUBRIC,
  validateSpec,
  checkSpecDimensions,
  assessVisualFeasibility,
  compileSpecToStudio,
  answerFollowUp,
  planVisualWork,
  orchestrateVisualWork,
  validateExportArtifact,
  prepareCodeReview,
  renderReview,
  answerCodebaseQuestion,
  simulateUnavailable,
} from "../src/sdk/index.mjs";
import { weightProfile } from "../src/spec/views/weights-model.mjs";
import { simulatePidResponse } from "../src/spec/views/feedback-model.mjs";
import { indexGraph } from "../src/codebase/browse.mjs";
import { comparison } from "./fixtures/codebase.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const loadSpec = name => JSON.parse(readFileSync(resolve(ROOT, "examples/specs", name + ".spec.json"), "utf8"));

test("Phase 3: concept explorer evaluates Engine A first, rejects BS boxes for dynamic topics, and reports missing primitives on unseen concepts", () => {
  // Unseen concept 1: Acoustic Wave Interference (propagation -> no built-in wave renderer yet)
  const wave = exploreRepresentations({
    schema: CONCEPT_SCHEMA,
    question: "Why do two coherent speakers create silent dead zones in a room?",
    learningObjective: "Predict constructive and destructive interference nodes from path-length difference.",
    entities: ["Speaker A", "Speaker B", "Listening Field", "Interference Nodes"],
    behaviors: ["propagation"],
    controls: ["Frequency", "Speaker spacing"],
    observables: ["amplitude", "phaseDiff"],
  });
  assert.equal(wave.spatialEvaluatedFirst, true);
  assert.equal(wave.candidates[0].engine, "A");
  assert.equal(wave.status, "needs-primitive");
  assert.ok(wave.missingCapabilities.includes("wavefronts"));
  assert.equal(wave.candidates.find(c => c.view === "topology").status, "rejected");

  // Unseen concept 2: Distributed Raft Consensus (ordering-replacement + dependency-causality)
  const raft = exploreRepresentations({
    schema: CONCEPT_SCHEMA,
    question: "How does a leader election prevent split-brain log commits?",
    learningObjective: "Predict when a partitioned minority cannot commit new log entries.",
    entities: ["Nodes", "Term Clock", "Replicated Log", "Quorum"],
    behaviors: ["ordering-replacement", "dependency-causality"],
    controls: ["Partition group", "Election timeout"],
    observables: ["commitIndex", "quorumCount"],
  });
  assert.equal(raft.spatialEvaluatedFirst, true);
  assert.notEqual(raft.recommended.view, "topology");
  assert.ok(raft.missingCapabilities.length > 0);
});

test("Phase 3: visual quality gate separates deterministic blockers from ungraded human rubric and enforces hard rejections", () => {
  assert.equal(HUMAN_QUALITY_RUBRIC.reduce((s, c) => s + c.weight, 0), 100);

  for (const name of ["gear-pair", "queue-latency", "orbital-escape", "compound-growth", "transformer-attention", "pid-control"]) {
    const spec = loadSpec(name);
    const q = evaluateVisualQuality(spec);
    assert.equal(q.ok, true, name + " quality blockers: " + JSON.stringify(q.blockers));
    assert.equal(q.humanReviewComplete, false);
    assert.equal(q.humanRubric.totalScore, null);
    assert.ok(q.humanRubric.criteria.every(c => c.score === null));
  }

  // Hard rejection 1: Generic layered boxes on a dynamic simulation
  const legacyDynamic = loadSpec("queue-latency");
  delete legacyDynamic.visual;
  legacyDynamic.engine = "C";
  legacyDynamic.requiredCapabilities = ["expressions-v1", "layered-diagram-v1", "conditional-readouts-v1", "session-v1"];
  const legacyRes = evaluateVisualQuality(legacyDynamic);
  assert.equal(legacyRes.ok, false);
  assert.ok(legacyRes.blockers.some(b => b.code === "GENERIC_BOXES_FOR_MECHANISM"));

  // Hard rejection 2: Synthetic attention inputs without explicit synthetic disclosure
  const undisclosed = loadSpec("transformer-attention");
  undisclosed.model.assumptions = ["Exact softmax normalization"];
  undisclosed.model.limits = ["Single head only"];
  const synRes = evaluateVisualQuality(undisclosed);
  assert.equal(synRes.ok, false);
  assert.ok(synRes.blockers.some(b => b.code === "UNGROUNDED_SYNTHETIC_DATA"));

  // Hard rejection 3: Post-build runtime failure & occlusion
  const postRes = evaluateVisualQuality(loadSpec("gear-pair"), {
    runtimeIssues: [{ message: "Expression throw" }],
    registeredIds: ["motor"],
    experimentObservedChange: false,
    overlapsDetected: 2,
  });
  assert.equal(postRes.ok, false);
  for (const code of ["RUNTIME_ISSUES", "MISSING_RENDERED_ENTITIES", "INERT_INTERACTION", "OCCLUDED_COMPONENTS"]) {
    assert.ok(postRes.blockers.some(b => b.code === code), "missing blocker " + code);
  }
});

test("Phase 4 Pilot 1: Transformer Attention generalizes via reusable weights hybrid view, softmax math, learning loop, orchestration, and export gate", async () => {
  const spec = loadSpec("transformer-attention");
  validateSpec(spec);
  assert.equal(checkSpecDimensions(spec).ok, true);

  const explored = exploreRepresentations(decomposeConcept(spec));
  assert.equal(explored.status, "ready");
  assert.equal(explored.recommended.view, "weights");
  assert.equal(explored.recommended.engine, "A");
  assert.equal(explored.recommended.hybrid, true);

  const plan = assessVisualFeasibility(spec);
  assert.equal(plan.status, "ready");
  assert.equal(plan.view, "weights");

  // Independent softmax math verification vs model
  const sharp = weightProfile(1, 0.25, 2);
  const soft = weightProfile(1, 2.5, 2);
  assert.ok(sharp.peakWeight > 0.9 && sharp.entropy < soft.entropy);
  assert.ok(Math.abs(sharp.weights.reduce((a, b) => a + b, 0) - 1) < 1e-9);

  // Brilliant learning loop Q&A
  const pred = answerFollowUp(spec, "What should I predict?");
  assert.equal(pred.kind, "learning-loop");
  assert.match(pred.answer, /Temperature/i);
  const transfer = answerFollowUp(spec, "How does this transfer to a new situation?");
  assert.match(transfer.answer, /sqrt\(d_k\)/i);

  // Parallel 3-worker orchestration & strict offline HTML export
  const work = planVisualWork(spec);
  assert.equal(work.jobs.length, 3);
  assert.ok(work.jobs[2].context.learningLoop?.predict);
  const joined = await orchestrateVisualWork(spec, async job => ({
    digest: job.digest, slot: job.slot, proposal: "verified:" + job.slot,
  }), { concurrency: 3 });
  assert.equal(joined.proposals.length, 3);

  const html = compileSpecToStudio(spec, { strictVisual: true });
  const receipt = validateExportArtifact(html);
  assert.equal(receipt.ok, true, JSON.stringify(receipt.errors));
  assert.equal(receipt.offlineSafe, true);
  assert.equal(receipt.privacyClean, true);
});

test("Phase 4 Pilot 2: PID Feedback Control generalizes via reusable feedback hybrid view, discrete ODE response, stability guard, and export gate", () => {
  const spec = loadSpec("pid-control");
  validateSpec(spec);
  assert.equal(checkSpecDimensions(spec).ok, true);

  const explored = exploreRepresentations(decomposeConcept(spec));
  assert.equal(explored.status, "ready");
  assert.equal(explored.recommended.view, "feedback");
  assert.equal(explored.recommended.engine, "A");
  assert.equal(explored.recommended.hybrid, true);

  // Verify discrete closed-loop ODE physics: P-only rings, PD damps overshoot, PID removes steady offset
  const pOnly = simulatePidResponse(10, 0, 0, 1);
  const pdDamped = simulatePidResponse(4, 0, 1.5, 1);
  const pidZeroErr = simulatePidResponse(4, 2.0, 2.5, 1);
  assert.ok(pOnly.overshootPct > 40, "expected strong overshoot for P-only");
  assert.ok(pdDamped.overshootPct < pOnly.overshootPct, "expected derivative damping to cut overshoot");
  assert.ok(pdDamped.steadyError > 0.02, "expected load offset with Ki=0");
  assert.ok(pidZeroErr.steadyError < 0.015, "expected integral term to eliminate steady-state offset");

  const html = compileSpecToStudio(spec, { strictVisual: true });
  const receipt = validateExportArtifact(html);
  assert.equal(receipt.ok, true, JSON.stringify(receipt.errors));
  assert.equal(receipt.offlineSafe, true);
});

test("Phase 4 Pilot 3: Codebase Execution generalizes through concept exploration, runtime trace provenance, failure lab, and validated export", async t => {
  const concept = exploreRepresentations({
    schema: CONCEPT_SCHEMA,
    question: "Which module actually ran in production versus what could fail statically?",
    learningObjective: "Distinguish observed runtime trace spans from static dependency impact.",
    entities: ["Entry Point", "Boundary Module", "Downstream Callers"],
    behaviors: ["dependency-causality"],
    controls: [],
    observables: ["observedSpans", "staticCallers"],
  });
  assert.equal(concept.recommended.view, "topology");

  const fixture = comparison(t);
  const report = await prepareCodeReview({
    repo: fixture.repo,
    base: fixture.base,
    head: fixture.head,
    trace: {
      schema: "visualize.trace/1",
      commit: fixture.head,
      scenario: "Generalization trace test",
      redaction: "Test fixture",
      spans: [
        { file: "src/intake.ts", symbol: "intake", count: 4, status: "ok" },
        { file: "src/boundary.ts", symbol: "allowed", callerFile: "src/intake.ts", count: 4, status: "error" },
      ],
    },
  });
  const idx = indexGraph(report.graph, "head");
  const ran = answerCodebaseQuestion(report, idx, { focus: report.focus, side: "head" }, "Which paths actually ran?");
  assert.equal(ran.intent, "runtime-trace");
  assert.match(ran.answer, /src\/intake\.ts -> src\/boundary\.ts/);

  const fault = simulateUnavailable(idx, "src/boundary.ts");
  assert.ok(fault.affectedPaths.has("src/intake.ts"));

  const html = renderReview(report);
  const receipt = validateExportArtifact(html);
  assert.equal(receipt.ok, true, JSON.stringify(receipt.errors));
  assert.equal(receipt.offlineSafe, true);
});
