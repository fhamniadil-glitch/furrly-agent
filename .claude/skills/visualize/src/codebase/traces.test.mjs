import test from "node:test";
import assert from "node:assert/strict";
import { comparison } from "../../test/fixtures/codebase.mjs";
import { prepareCodeReview, reviewOutline } from "./report.mjs";
import { TRACE_SCHEMA } from "./traces.mjs";

test("binds a runtime trace to exact commit, separates observed vs unmatched spans, and supports single-revision architecture mode", async t => {
  const fixture = comparison(t);
  const traceObj = {
    schema: TRACE_SCHEMA,
    commit: fixture.head,
    scenario: "Run intake gate on sample payload",
    observedAt: "2026-12-17T19:00:00Z",
    redaction: "Payload values stripped.",
    spans: [
      { file: "src/intake.ts", symbol: "intake", line: 3, count: 4, durationMs: 0.8, status: "ok" },
      { file: "src/boundary.ts", symbol: "allowed", callerFile: "src/intake.ts", callerSymbol: "intake", count: 4, status: "error" },
      { file: "node_modules/external/index.js", count: 2, status: "ok" },
    ],
  };
  const traceBytes = Buffer.from(JSON.stringify(traceObj));
  const report = await prepareCodeReview({
    repo: fixture.repo, head: fixture.head,
    trace: traceObj, traceBytes,
  });
  assert.equal(report.mode, "architecture");
  assert.equal(report.graph.base.commit, report.graph.head.commit);
  assert.equal(report.trace.side, "head");
  assert.equal(report.trace.matchedSpans, 2);
  assert.equal(report.trace.unmatchedSpans, 1);
  assert.deepEqual(report.trace.unmatchedFiles, ["node_modules/external/index.js"]);
  assert.equal(report.trace.observedFiles["src/boundary.ts"].errors, 4);
  assert.equal(report.trace.observedEdges[0].from, "src/intake.ts");
  assert.equal(report.trace.observedEdges[0].to, "src/boundary.ts");

  const outline = reviewOutline(report);
  assert.match(outline, /RUNTIME TRACE/);
  assert.match(outline, /SUBSYSTEMS/);
  assert.match(outline, /src\/intake\.ts → src\/boundary\.ts/);

  // Negative control: mismatched commit rejected loudly
  await assert.rejects(() => prepareCodeReview({
    repo: fixture.repo, head: fixture.head,
    trace: { ...traceObj, commit: "0".repeat(40) },
  }), /commit must match/i);
});
