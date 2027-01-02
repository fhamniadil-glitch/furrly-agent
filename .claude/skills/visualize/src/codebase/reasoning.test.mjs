import assert from "node:assert/strict";
import { test } from "node:test";
import { indexGraph } from "./browse.mjs";
import {
  CODEBASE_SESSION_SCHEMA,
  createCodebaseSession,
  applyCodebaseAction,
  undoCodebaseSession,
  redoCodebaseSession,
  exportCodebaseSession,
  importCodebaseSession,
  encodeCodebaseSessionHash,
  decodeCodebaseSessionHash,
  simulateUnavailable,
  answerCodebaseQuestion,
} from "./reasoning.mjs";

const sampleReport = {
  sha256: "a".repeat(64),
  mode: "architecture",
  question: "Architecture map",
  focus: { path: "src/app.mjs", symbol: "handle" },
  graph: {
    parser: { name: "typescript", version: "7.0.2" },
    base: { commit: "1111111111111", included: 4, omitted: { ignored: 2 } },
    head: { commit: "2222222222222", included: 4, omitted: { ignored: 2 } },
    files: [
      { path: "src/app.mjs", base: "u1", head: "u1", change: "unchanged", test: false },
      { path: "src/auth.mjs", base: "u2", head: "u2", change: "modified", test: false },
      { path: "src/db.mjs", base: "u3", head: "u3", change: "unchanged", test: false },
      { path: "src/worker.mjs", base: "u4", head: "u4", change: "unchanged", test: false },
    ],
    units: {
      u1: {
        bytes: 100, sha256: "1".repeat(64), diagnostics: [],
        symbols: [{ name: "handle", kind: "function", exported: true, line: 1, end: 10, digest: "d1", calls: [] }],
        references: [{ form: "import", target: "src/auth.mjs", resolution: "literal", line: 1, typeOnly: false, bindings: [], calls: [] }],
      },
      u2: {
        bytes: 120, sha256: "2".repeat(64), diagnostics: [],
        symbols: [{ name: "verify", kind: "function", exported: true, line: 1, end: 12, digest: "d2", calls: [] }],
        references: [
          { form: "import", target: "src/db.mjs", resolution: "literal", line: 1, typeOnly: false, bindings: [], calls: [] },
          { form: "dynamic-import", target: null, resolution: "computed", line: 8, typeOnly: false, bindings: [], calls: [] },
        ],
      },
      u3: {
        bytes: 80, sha256: "3".repeat(64), diagnostics: [],
        symbols: [{ name: "query", kind: "function", exported: true, line: 1, end: 8, digest: "d3", calls: [] }],
        references: [],
      },
      u4: {
        bytes: 60, sha256: "4".repeat(64), diagnostics: [],
        symbols: [{ name: "run", kind: "function", exported: true, line: 1, end: 6, digest: "d4", calls: [] }],
        references: [],
      },
    },
  },
  trace: {
    scenario: "login-smoke",
    side: "head",
    commit: "2222222222222",
    sha256: "b".repeat(64),
    matchedSpans: 2,
    unmatchedSpans: 0,
    observedFiles: { "src/app.mjs": { count: 3, errors: 0 }, "src/auth.mjs": { count: 3, errors: 1 } },
    observedSymbols: {},
    observedEdges: [{ from: "src/app.mjs", to: "src/auth.mjs", count: 3, errors: 1 }],
    unmatchedFiles: [],
  },
  observations: { scenarios: [], notes: [] },
};

test("codebase session supports actions, conflict checks, undo/redo, export/import, and URL hash resume", () => {
  let s = createCodebaseSession(sampleReport);
  assert.equal(s.schema, CODEBASE_SESSION_SCHEMA);
  assert.equal(s.revision, 0);

  s = applyCodebaseAction(s, sampleReport, { baseRevision: 0, op: "simulate_fault", path: "src/db.mjs" }, { requireBaseRevision: true });
  assert.equal(s.faultTarget, "src/db.mjs");
  assert.equal(s.revision, 1);

  assert.throws(
    () => applyCodebaseAction(s, sampleReport, { baseRevision: 0, op: "clear_fault" }, { requireBaseRevision: true }),
    /revision mismatch/i
  );

  s = applyCodebaseAction(s, sampleReport, { baseRevision: 1, op: "add_note", text: "Check fallback cache when db is down", author: "agent" });
  const exported = exportCodebaseSession(s);
  const resumed = importCodebaseSession(exported, sampleReport);
  assert.equal(resumed.faultTarget, "src/db.mjs");
  assert.equal(resumed.notes.length, 1);

  const hash = encodeCodebaseSessionHash(s);
  const fromHash = decodeCodebaseSessionHash(hash, sampleReport);
  assert.equal(fromHash.faultTarget, "src/db.mjs");
  assert.equal(fromHash.notes[0].text, "Check fallback cache when db is down");

  // Wrong report digest must fail closed
  assert.throws(() => importCodebaseSession(exported, { ...sampleReport, sha256: "f".repeat(64) }), /digest mismatch/i);

  // L1 regression: notes decoded from #v5s= URL hash cannot spoof agent authorship and invalid note targets fail closed
  assert.equal(fromHash.notes[0].author, "shared-link");
  const badHashPayload = Buffer.from(JSON.stringify({
    s: sampleReport.sha256.slice(0, 16), r: 1, p: "src/app.mjs", y: null, d: "head", v: "calls", l: null, t: 0, f: null,
    n: [["n1", "src/does-not-exist.mjs", "spoof", "agent"]],
  })).toString("base64url");
  assert.equal(decodeCodebaseSessionHash("#v5s=" + badHashPayload, sampleReport), null);
  assert.throws(() => importCodebaseSession({ ...exported, notes: [{ id: "n1", target: "src/app.mjs", text: "ok", author: "spoofed" }] }, sampleReport), /author/i);
  assert.throws(() => importCodebaseSession({ ...exported, selected: "src/nonexistent.mjs" }, sampleReport), /selected/i);
  assert.throws(() => importCodebaseSession({ ...exported, focus: { path: "src/app.mjs", symbol: "<img onerror=1>" } }, sampleReport), /symbol/i);

  // Undo & redo preserve monotonic revision
  const undone = undoCodebaseSession(s);
  assert.equal(undone.notes.length, 0);
  assert.equal(undone.faultTarget, "src/db.mjs");
  const undone2 = undoCodebaseSession(undone);
  assert.equal(undone2.faultTarget, null);
  const redone = redoCodebaseSession(undone2);
  assert.equal(redone.faultTarget, "src/db.mjs");
});

test("simulateUnavailable propagates statically and stops explicitly at unknown computed-import boundaries", () => {
  const idx = indexGraph(sampleReport.graph, "head");
  const sim = simulateUnavailable(idx, "src/db.mjs");
  assert.deepEqual(sim.directlyAffected.map(x => x.path), ["src/auth.mjs"]);
  assert.deepEqual(sim.transitivelyAffected.map(x => x.path), ["src/app.mjs"]);
  assert.equal(sim.unknownBoundary.length, 1);
  assert.equal(sim.unknownBoundary[0].path, "src/auth.mjs");
  assert.match(sim.disclaimer, /does not establish production failure/i);
});

test("answerCodebaseQuestion passes the First Test of V5: trace vs static, edge evidence, fault lab, and missing trace", () => {
  const idx = indexGraph(sampleReport.graph, "head");
  const state = createCodebaseSession(sampleReport);

  // 1. "Which paths actually ran?" with trace
  const ran = answerCodebaseQuestion(sampleReport, idx, state, "Which paths actually ran?");
  assert.equal(ran.intent, "runtime-trace");
  assert.match(ran.answer, /login-smoke/);
  assert.match(ran.answer, /src\/app\.mjs -> src\/auth\.mjs/);
  assert.match(ran.answer, /unobserved/i);

  // 2. "Which paths actually ran?" WITHOUT trace
  const noTrace = answerCodebaseQuestion({ ...sampleReport, trace: null }, idx, state, "Which paths actually ran?");
  assert.match(noTrace.answer, /No runtime trace is attached/i);

  // 3. "Evidence behind edge src/app.mjs -> src/auth.mjs" (observed) vs "src/auth.mjs -> src/db.mjs" (static-only)
  const obsEdge = answerCodebaseQuestion(sampleReport, idx, state, "What is the evidence behind edge src/app.mjs -> src/auth.mjs?");
  assert.equal(obsEdge.intent, "edge-evidence");
  assert.equal(obsEdge.evidence[0].kind, "static-and-observed");
  assert.equal(obsEdge.evidence[0].observedCount, 3);

  const staticEdge = answerCodebaseQuestion(sampleReport, idx, state, "Why does src/auth.mjs depend on src/db.mjs?");
  assert.equal(staticEdge.evidence[0].kind, "static-only");
  assert.match(staticEdge.answer, /unobserved in trace/i);

  // 4. "What if src/db.mjs is unavailable?"
  const fault = answerCodebaseQuestion(sampleReport, idx, state, "What if src/db.mjs is unavailable?");
  assert.equal(fault.intent, "failure-simulation");
  assert.equal(fault.suggestedAction.op, "simulate_fault");
  assert.equal(fault.suggestedAction.path, "src/db.mjs");
  assert.match(fault.answer, /2 file\(s\) potentially affected/i);

  // 5. "What are the assumptions and limits?"
  const limits = answerCodebaseQuestion(sampleReport, idx, state, "What are the assumptions and limits?");
  assert.equal(limits.intent, "assumptions-and-limits");
  assert.match(limits.answer, /Unresolved refs: 1/);
});
