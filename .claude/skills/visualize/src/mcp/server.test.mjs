import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable, PassThrough } from "node:stream";
import { handleJsonRpcMessage, startStdioServer } from "./server.mjs";

const request = (method, params = {}, id = 1) => ({ jsonrpc: "2.0", id, method, params });
const rpc = (method, params) => handleJsonRpcMessage(request(method, params));
const call = (name, args) => rpc("tools/call", { name, arguments: args });
function read(name, args) {
  const { result } = call(name, args);
  assert.ok(!result.isError, result.content[0].text);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
}
const lessonId = "nvidia-rubin-nvl72";

test("only read-only actions are advertised and unexpected arguments fail closed", () => {
  const tools = rpc("tools/list").result.tools;
  assert.deepEqual(tools.map(t => t.name), [
    "list_lessons","get_lesson","inspect_evidence","route_topic","open_lesson",
    "create_session","edit_session","undo_session","inspect_session_impact","list_domains",
    "search_components","ask_lesson","validate_spec","edit_spec",
  ]);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.inputSchema.additionalProperties));
  for (const [name, args] of [
    ["open_lesson", { lessonId, launch: true }],
    ["get_lesson", {}], ["list_lessons", { limit: 51 }], ["list_lessons", { offset: 0.5 }],
    ["list_lessons", { reviewed: "false" }], ["inspect_evidence", { lessonId, kind: "true" }],
    ["route_topic", { prompt: " " }], ["route_topic", { prompt: "a".repeat(2049) }],
  ]) assert.equal(call(name, args).result.isError, true);
  assert.equal(call("run_experiment", {lessonId}).error.code, -32602);
  assert.equal(call("get_lesson", []).error.code, -32602);
  assert.match(call("list_lessons", {limit:51}).result.content[0].text, /limit.*50/);
  for (const id of ["../outside", "dist/test.html", "/etc", "local:missing"]) {
    assert.equal(call("open_lesson", { lessonId: id }).result.isError, true);
  }
  assert.ok(rpc("resources/read", { uri: "visualize://lesson/..%2Foutside" }).error);
  assert.equal(rpc("resources/read", { uri: "visualize://lesson/%ff" }).error.code, -32602);
});

test("metadata, review filters, diagram classification and pagination agree", () => {
  const first = read("list_lessons", { limit: 1 });
  assert.equal(first.pagination.hasMore, true);
  assert.equal(first.skipped, 0);
  assert.notEqual(first.items[0].id, read("list_lessons", { offset: 1, limit: 1 }).items[0].id);
  assert.ok(read("list_lessons", { engine: "C" }).items.some(m => m.id === "multiagent-orchestration"));
  const filtered = read("list_lessons", { hasEvidence: true, query: "Rubin" });
  assert.equal(filtered.items[0].id, lessonId);
  const lesson = read("get_lesson", { lessonId });
  assert.equal(lesson.controls[0].unit, "%");
  assert.equal(lesson.steps.length, lesson.stepCount);
  assert.deepEqual(lesson.review, filtered.items[0].review);
  assert.ok(read("list_lessons", { reviewed: lesson.review.reviewed }).items.some(m => m.id === lessonId));
  const ref = read("open_lesson", { lessonId });
  assert.equal(ref.filePath, "gallery/lessons/" + lessonId + ".html");
  assert.equal(ref.launched, false);
});

test("trace a disputed claim to both sources, distinguish absent evidence and empty matches", () => {
  const disputed = read("inspect_evidence", { lessonId, kind: "disputed", step: 4, claimId: "fabric" });
  assert.equal(disputed.matchedCount, 1);
  assert.deepEqual(disputed.claims[0].resolvedSources.map(s => s.id), ["specs", "architecture"]);
  assert.equal(read("inspect_evidence", { lessonId, query: "fabric", step: 0, claimId: "fabric" }).matchedCount, 0);
  assert.equal(read("inspect_evidence", { lessonId, limit: 1 }).pagination.hasMore, true);
  assert.equal(call("inspect_evidence", { lessonId, step: 100 }).result.isError, true);
  assert.equal(read("inspect_evidence", { lessonId: "asml-euv" }).evidenceStatus, "missing");
});

test("routing respects manual choices, ambiguity and real catalog matches", () => {
  const answer = read("route_topic", { prompt: "Explain NVIDIA Rubin", engine: "C" });
  assert.equal(answer.routing.engine, "C");
  assert.equal(answer.routing.mode, "interactive");
  assert.equal(read("route_topic", { prompt: "Explain NVIDIA Rubin", mode: "studio" }).routing.mode, "studio");
  assert.equal(call("route_topic", { prompt: "LRU", mode: "quick" }).result.isError, true);
  assert.equal(answer.existingMatches[0].id, lessonId);
  assert.equal(answer.action, "inspect");
  assert.equal(answer.existingMatches[0].engine, "A");
  assert.ok(answer.existingMatches[0].matchBasis.includes("rubin"));
  assert.equal(answer.existingMatches[0].evidenceStatus, "present");
  assert.deepEqual(answer.existingMatches[0].review, read("get_lesson", {lessonId}).review);
  assert.equal(read("route_topic", { prompt: "quux" }).routing.ambiguous, true);
  assert.equal(read("route_topic", { prompt: "Text only. Show an LRU cache" }).action, "skip");
  assert.equal(read("route_topic", { prompt: "Show me a turbine cache" }).action, "clarify");
  const change = read("route_topic", { prompt: "/visualize this PR" });
  assert.equal(change.workflow, "code-review");
  assert.equal(change.action, "clarify");
  assert.deepEqual(change.existingMatches, []);
  assert.equal(call("route_topic", { prompt: "/visualize this PR", repo: "." }).result.isError, true);
  const incident = read("route_topic", { prompt: "Why did our jet engine fail? We have no data." });
  assert.equal(incident.action, "clarify");
  assert.deepEqual(incident.existingMatches, []);
  const related = read("route_topic", { prompt: "How does an aircraft engine produce thrust?" });
  assert.equal(related.action, "inspect");
  assert.equal(related.existingMatches[0]?.id, "turbofan-studio");
  assert.notEqual(read("route_topic", { prompt: "How does a query only return some rows?" }).action, "skip");
  const quiet = read("route_topic", { prompt: "Step by step, explain the jet engine without voice." });
  assert.equal(quiet.routing.mode, "studio");
  assert.equal(quiet.routing.muted, true);
});

test("resources and prompt refer to the same catalog", () => {
  const resource = uri => JSON.parse(rpc("resources/read", { uri }).result.contents[0].text);
  const entries = resource(rpc("resources/list").result.resources[0].uri).lessons;
  const uri = rpc("resources/templates/list").result.resourceTemplates[0].uriTemplate.replace("{lessonId}", lessonId);
  assert.equal(resource(uri).review.status, entries.find(m => m.id === lessonId).status);
  const name = rpc("prompts/list").result.prompts[0].name;
  const prompt = rpc("prompts/get", { name, arguments: { question: "Why is it disputed?", lessonId } });
  assert.match(prompt.result.messages[0].content.text, /inspect_evidence/);
  assert.match(prompt.result.messages[0].content.text, /route_topic/);
});

const ready = [
  request("initialize", { protocolVersion: "2025-03-26" }, 2),
  { jsonrpc: "2.0", method: "notifications/initialized" },
];
for (const legacy of [false, true]) test("real stdio session, no write grant, legacy=" + legacy, () => {
  const messages = [request("tools/list"), ...ready,
    request("tools/call", { name: "get_lesson", arguments: { lessonId } }, "🌍"),
    request("initialize", { protocolVersion: "2025-03-26" }), request("ping")];
  const input = messages.map(m => {
    const s = JSON.stringify(m);
    return legacy ? "Content-Length: " + Buffer.byteLength(s) + "\r\nContent-Type: application/json; charset=utf-8\r\n\r\n" + s : s + "\n";
  }).join("");
  const root = join(import.meta.dirname, "../..");
  const r = spawnSync(process.execPath, ["--permission", "--allow-fs-read=" + root,
    join(root, "scripts/mcp-server.mjs")], { input, encoding: "utf8", cwd: tmpdir(), timeout: 10000 });
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.split(legacy ? /Content-Length: \d+\r\n\r\n/ : /\n/).filter(Boolean).map(s => JSON.parse(s));
  assert.equal(rows.length, 5);
  assert.equal(rows[0].error.code, -32002);
  assert.equal(rows[1].result.protocolVersion, "2025-03-26");
  assert.equal(rows[2].id, "🌍");
  assert.equal(rows[2].result.structuredContent.id, lessonId);
  assert.equal(rows[3].error.code, -32600);
  assert.deepEqual(rows[4].result, {});
});

test("separate sessions recover from broken JSON, handle split UTF-8 and bound incomplete input", async () => {
  async function session(chunks) {
    const output = new PassThrough();
    let text = "";
    output.on("data", b => text += b);
    await startStdioServer({ input: Readable.from(chunks), output });
    return text.trim().split("\n").map(line => JSON.parse(line));
  }
  const frame = Buffer.from("bad\n" + JSON.stringify(request("ping", {}, "🌍")) + "\n");
  const [a, b, c] = await Promise.all([
    session([frame.subarray(0, -4), frame.subarray(-4)]),
    session([Buffer.alloc(65537, 65)]), session([Buffer.from("{")]),
  ]);
  assert.equal(a[0].error.code, -32700);
  assert.equal(a[1].id, "🌍");
  assert.match(b[0].error.message, /64 KiB/);
  assert.match(c[0].error.message, /Incomplete/);
});

test("fatal transport failures return an error and a nonzero exit code", () => {
  for (const input of ["Content-Length: 1\r\nContent-Length: 8\r\n\r\n{}", "a".repeat(65537)]) {
    const r = spawnSync(process.execPath, [join(import.meta.dirname,"../../scripts/mcp-server.mjs")],
      { input, encoding:"utf8", timeout:5000 });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /-32700/);
  }
});

test("stateless MCP session tools create, edit, inspect impact, undo/redo, and enforce conflicts & digest pins", () => {
  const created = read("create_session", {
    lessonId: "turbofan-studio",
    baseline: { label: "Airliner" },
    controls: { bypassRatio: 4 },
  });
  assert.equal(created.session.revision, 0);
  assert.equal(created.impact.reviewInvalidated, false);
  assert.equal(created.impact.baselineParamDeltas.length >= 1, true);

  const dry = read("edit_session", {
    session: created.session,
    edit: { baseRevision: 0, op: "add_note", target: { kind: "step", id: "0" }, text: "Compare low bypass exhaust velocity.", author: "agent" },
    dryRun: true,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.session.overlays.notes.length, 1);

  const edited = read("edit_session", {
    session: created.session,
    edit: { baseRevision: 0, op: "update_step_copy", step: 0, narration: "Edited narration for follow-up." },
  });
  assert.equal(edited.session.revision, 1);
  assert.equal(edited.impact.reviewInvalidated, true);

  const conflict = call("edit_session", {
    session: edited.session,
    edit: { baseRevision: 0, op: "clear_baseline" },
  });
  assert.equal(conflict.result.isError, true);
  assert.match(conflict.result.content[0].text, /revision mismatch/i);

  const unbound = call("inspect_session_impact", { session: { ...edited.session, htmlSha256: null } });
  assert.equal(unbound.result.isError, true);
  assert.match(unbound.result.content[0].text, /htmlSha256|Bind/i);

  const stale = call("inspect_session_impact", { session: { ...edited.session, htmlSha256: "0".repeat(64) } });
  assert.equal(stale.result.isError, true);
  assert.match(stale.result.content[0].text, /changed/i);

  const inspected = read("inspect_session_impact", { session: edited.session });
  assert.equal(inspected.impact.reviewInvalidated, true);

  const undone = read("undo_session", { session: edited.session, baseRevision: 1, direction: "undo" });
  assert.equal(undone.session.revision, 2);
  assert.equal(undone.impact.reviewInvalidated, false);

  const redone = read("undo_session", { session: undone.session, baseRevision: 2, direction: "redo" });
  assert.equal(redone.session.revision, 3);
  assert.equal(redone.impact.reviewInvalidated, true);
});

test("list_domains exposes registered pilot domain packs without fabricating endorsements", () => {
  const all = read("list_domains", {});
  assert.equal(all.count, 5);
  assert.deepEqual(all.domains.map(d => d.id), ["schwarzschild", "lru-trace", "turbofan-split", "gear-pair", "pid-control"]);
  assert.ok(all.domains.every(d => d.benchmark.endorsed === false));

  const mech = read("list_domains", { discipline: "mechanics" });
  assert.equal(mech.count, 1);
  assert.equal(mech.domains[0].id, "gear-pair");

  const one = read("list_domains", { domainId: "gear-pair" });
  assert.equal(one.count, 1);
  assert.equal(one.domains[0].caseCount, 24);

  const missing = call("list_domains", { domainId: "../escape" });
  assert.equal(missing.result.isError, true);
});

test("V5 MCP tools support search_components, ask_lesson, validate_spec, and scoped edit_spec", async () => {
  const { readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const comps = read("search_components", { family: "systems" });
  assert.ok(comps.count >= 4);

  const ans = read("ask_lesson", { lessonId, question: "Which claim is disputed?" });
  assert.equal(ans.lessonId, lessonId);
  assert.ok(ans.matchedClaims.some(c => c.kind === "disputed"));

  const spec = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../examples/specs/gear-pair.spec.json"), "utf8"));
  const checked = read("validate_spec", { spec });
  assert.equal(checked.valid, true);
  assert.equal(checked.dimensions.ok, true);

  const edited = read("edit_spec", {
    spec,
    edit: { baseRevision: 0, op: "set_assumption", text: "Ambient temperature 20 C" },
  });
  assert.equal(edited.spec.revision, 1);
  assert.equal(edited.dryRun, false);

  const stale = call("edit_spec", {
    spec: edited.spec,
    edit: { baseRevision: 0, op: "set_assumption", text: "Conflict" },
  });
  assert.equal(stale.result.isError, true);
  assert.match(stale.result.content[0].text, /revision mismatch/i);
});
