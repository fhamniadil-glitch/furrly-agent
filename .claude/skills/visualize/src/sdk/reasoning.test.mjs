import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { createCatalog } from "./catalog.mjs";
import { createSession, catalogForArtifact } from "./session.mjs";
import { searchComponentsTool, askLesson, validateSpecReport, authorSpecEdit } from "./reasoning.mjs";
import { studioPage } from "../compiler/studio-page.mjs";

const root = resolve(import.meta.dirname, "../..");

test("searchComponentsTool filters built-in visual components by family, shape, and query", () => {
  const all = searchComponentsTool();
  assert.ok(all.count >= 13);
  const phys = searchComponentsTool({ family: "physics" });
  assert.ok(phys.count >= 4);
  assert.ok(phys.components.every(c => c.family === "physics"));
  const q = searchComponentsTool({ query: "eviction" });
  assert.ok(q.components.some(c => c.kind === "cache-rail"));
});

test("askLesson answers grounded questions about cataloged lessons without executing lesson code", () => {
  const catalog = createCatalog({ rootDir: root });
  const ans = askLesson(catalog, {
    lessonId: "nvidia-rubin-nvl72",
    question: "Which claim is disputed and what are the limits?",
  });
  assert.equal(ans.lessonId, "nvidia-rubin-nvl72");
  assert.ok(ans.matchedClaims.some(c => c.kind === "disputed"));
  assert.ok(ans.limits.length > 0);
  assert.ok(ans.review.sha256);

  assert.throws(
    () => askLesson(catalog, { lessonId: "nvidia-rubin-nvl72", expectedSha256: "0".repeat(64), question: "What are the limits?" }),
    /changed/i
  );
});

test("validateSpecReport and authorSpecEdit validate dimensions, apply scoped edits, and catch stale revisions", () => {
  const spec = JSON.parse(readFileSync(resolve(root, "examples/specs/gear-pair.spec.json"), "utf8"));
  const report = validateSpecReport({ spec });
  assert.equal(report.valid, true);
  assert.equal(report.dimensions.ok, true);
  assert.ok(report.claimGraphSummary.nodes > 0);

  const edited = authorSpecEdit({
    spec,
    edit: { baseRevision: 0, op: "add_equation", equation: { id: "outputOmegaRadS", label: "Output Omega", unit: "rad/s", expr: "round(outputRpm * 0.104719755, 3)" } },
  });
  assert.equal(edited.spec.revision, 1);
  assert.equal(edited.dimensions.ok, true);

  // Adding a dimensionally invalid equation is flagged immediately in dimensions
  const badDim = authorSpecEdit({
    spec: edited.spec,
    edit: { baseRevision: 1, op: "add_equation", equation: { id: "brokenMix", label: "Broken", unit: "N*m", expr: "inputTorqueNm + inputRpm" } },
  });
  assert.equal(badDim.dimensions.ok, false);
  assert.ok(badDim.dimensions.issues.some(i => i.code === "DIMENSIONAL_MISMATCH"));

  // Stale baseRevision throws CONFLICT
  assert.throws(
    () => authorSpecEdit({ spec: edited.spec, edit: { baseRevision: 0, op: "set_assumption", text: "Stale" } }),
    /revision mismatch/i
  );
});

test("H1 regression: askLesson never fabricates 0 readouts for HTML lessons, answers current parameter queries, and routes conceptual why-questions to claims", () => {
  const html = studioPage({
    title: "LRU Cache",
    sceneId: "lru-test",
    engine: "C",
    mode: "interactive",
    variants: [{ name: "default", label: "Default", defaults: { capacity: 5 } }],
    controls: [{ id: "capacity", label: "Capacity", min: 2, max: 5, step: 1, unit: " slots" }],
    telemetry: [{ id: "hitRate", label: "Hit Rate", formatSrc: "s => String(s.hitRate)" }],
    steps: [{ tab: "Evict", title: "Evict LRU", narration: "Evicts the least recently used key when full.", sim: { capacity: 5 } }],
    evidence: {
      version: 1,
      sources: [],
      claims: [{ id: "lru-policy", kind: "derived", text: "LRU evicts the least recently used key when inserting into a full cache.", basis: "LRU replacement definition.", steps: [0] }],
      limits: ["Fixed canonical trace only."],
    },
    modelSrc: "function simModel(p) { return { hitRate: p.capacity * 10 }; }",
    engineBundle: "function createScene(){ return { render(){} }; }",
  });

  const catalog = catalogForArtifact(Buffer.from(html), { id: "lru-test", filePath: "lru-test.html" });
  const { session } = createSession(catalog, {
    lessonId: "lru-test",
    baseline: { label: "Base", params: { capacity: 5 } },
    controls: { capacity: 3 },
  });

  // 1. Baseline comparison must NOT fabricate 0 -> 0 readouts
  const delta = askLesson(catalog, { lessonId: "lru-test", session, question: "What changed compared to the baseline?" });
  assert.match(delta.answer, /5.*→.*3|5.*->.*3/);
  assert.match(delta.answer, /unavailable without (?:running|executing)/i);
  assert.doesNotMatch(delta.answer, /0\s*(?:→|->)\s*0|\bcurrently 0\b/i);

  // 2. Conceptual "why does..." question must NOT be misrouted as a fake 0 -> 0 delta
  const why = askLesson(catalog, { lessonId: "lru-test", session, question: "Why does LRU evict the least recently used key?" });
  assert.notEqual(why.intent, "delta");
  assert.match(why.answer, /least recently used/i);
  assert.doesNotMatch(why.answer, /0\s*(?:→|->)\s*0|\bcurrently 0\b/i);

  // 3. Parameter query must return the actual session parameter value
  const paramQ = askLesson(catalog, { lessonId: "lru-test", session, question: "What is the current capacity?" });
  assert.match(paramQ.answer, /Capacity.*3/i);
  assert.match(paramQ.answer, /5/);
});
