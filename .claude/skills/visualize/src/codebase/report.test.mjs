import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { comparison, history } from "../../test/fixtures/codebase.mjs";
import { prepareCodeReview, reviewOutline } from "../sdk/index.mjs";
import { renderReview } from "./render.mjs";
import { callDiagram, importDiagram, positionNodes } from "./diagram.mjs";
import { indexGraph } from "./browse.mjs";

const hash = data => createHash("sha256").update(data).digest("hex");
const cli = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, "../../scripts/codebase.mjs"), ...args],
  { encoding: "utf8", timeout: 30000 });

test("a review binds the input, evidence and revision pair without sharing source or logs", async t => {
  const options = comparison(t);
  const report = await prepareCodeReview(options);
  const { sha256, ...payload } = report;
  assert.equal(sha256, hash(JSON.stringify(payload)));
  assert.equal(report.graph.base.commit, options.base);
  const outline = reviewOutline(report);
  assert.match(outline, /Intake .*pass → fail/);
  assert.match(outline, /Report .*unobserved → fail/);
  assert.match(outline, /src\/intake.ts:2 → allow/);
  assert.doesNotMatch(JSON.stringify(report), /log-body-sentinel|source body sentinel|return n >= 0/);
  assert.ok(!JSON.stringify(report).includes(options.repo));
  const without = await prepareCodeReview({ ...options, observations: undefined, logs: [] });
  assert.notEqual(without.sha256, report.sha256);
  assert.equal(without.graph.sha256, report.graph.sha256);
  assert.match(reviewOutline(without), /No observations attached/);
  const changed = structuredClone(options.observations);
  changed.scenarios[0].entries[0].base.outcome = "fail";
  const relabeled = await prepareCodeReview({ ...options, observations: changed });
  assert.notEqual(relabeled.sha256, report.sha256, "the digest must cover author interpretations");
});

test("observations reject stale commits, log substitutions, unknown fields, invalid locations and duplicates", async t => {
  const options = comparison(t);
  for (const [edit, pattern] of [
    [o => { o.head = o.base; }, /revisions/],
    [o => { o.scenarios[0].entries[0].base.sha256 = "a".repeat(64); }, /matching --log/],
    [o => { o.scenarios[1].entries[0].head.outcome = "maybe"; }, /pass or fail/],
    [o => { o.scenarios.push(o.scenarios[0]); }, /Duplicate scenario/],
    [o => { o.scenarios[0].entries.push(o.scenarios[0].entries[0]); }, /duplicate entry/],
    [o => { o.scenarios[0].entries[0].path = "../elsewhere"; }, /entry path/],
    [o => { o.notes[0].line = 999; }, /note location/],
    [o => { o.notes[0].side = "__proto__"; }, /note location/],
    [o => { o.notes[0].source = "private"; }, /Unexpected fields/],
  ]) {
    const observations = structuredClone(options.observations);
    edit(observations);
    await assert.rejects(prepareCodeReview({ ...options, observations }), pattern);
  }
  await assert.rejects(prepareCodeReview({ ...options, logs: [...options.logs, Buffer.from("extra")] }), /no matching observation/);
  await assert.rejects(prepareCodeReview({ ...options, focus: "../src/boundary.ts" }), /Focus/);
  await assert.rejects(prepareCodeReview({ ...options, symbol: "invisible" }), /declaration/);
  await assert.rejects(prepareCodeReview({ ...options, repo: join(options.repo, "src") }), /repository root/);
});

test("call layout compares actual sites on each side and keeps the added rule disconnected in base", async t => {
  const report = await prepareCodeReview(comparison(t));
  const before = indexGraph(report.graph, "base");
  const after = indexGraph(report.graph, "head");
  const entries = report.observations.scenarios[0].entries;
  const a = callDiagram(before, after, report.focus, entries);
  const b = callDiagram(after, before, report.focus, entries);
  assert.equal(a.edges.length, 3);
  assert.equal(b.edges.length, 4);
  const missing = a.nodes.find(n => n.role === "focus");
  assert.equal(missing.present, false);
  assert.ok(a.edges.every(edge => edge.to !== missing.key));
  for (const [w, h] of [[758, 190], [938, 210], [1024, 265]]) {
    const layout = positionNodes(a, w, h);
    assert.deepEqual(layout, positionNodes(b, w, h));
    for (const [id, rect] of layout) {
      assert.ok(rect.x >= 0 && rect.x + rect.w <= w && rect.y >= 0 && rect.y + rect.h <= h);
      for (const [other, box] of layout) if (id !== other) {
        assert.ok(Math.abs(rect.x - box.x) >= rect.w || Math.abs(rect.y - box.y) >= rect.h);
      }
    }
  }
  assert.equal(importDiagram(after, report.focus.path, false).total, 2);
});

test("standalone HTML is deterministic, inert for author strings and covered by a script hash", async t => {
  const opts = comparison(t);
  opts.question = "</script><b>Literal question</b>";
  opts.observations.notes[0].text = "<img src=bad>";
  const report = await prepareCodeReview(opts);
  const html = renderReview(report);
  assert.equal(html, renderReview(report));
  assert.doesNotMatch(html, /<b>Literal|<img src=bad>|log-body-sentinel|source body sentinel|return n >= 0/);
  assert.match(html, /connect-src 'none'/);
  const scriptOpens = html.split(/<script\b/i).slice(1).map(part => part.slice(0, part.indexOf(">")));
  assert.ok(scriptOpens.length >= 2);
  assert.ok(scriptOpens.every(attrs => !/\bsrc\s*=/i.test(attrs)));
  const appOpen = "<script>";
  const appStart = html.indexOf(appOpen);
  assert.ok(appStart >= 0);
  const script = html.slice(appStart + appOpen.length, html.indexOf("</script>", appStart));
  assert.ok(html.includes("script-src 'sha256-" + createHash("sha256").update(script).digest("base64") + "'"));
  const dataOpen = '<script id="data" type="application/json">';
  const dataStart = html.indexOf(dataOpen);
  assert.ok(dataStart >= 0);
  assert.deepEqual(JSON.parse(html.slice(dataStart + dataOpen.length, html.indexOf("</script>", dataStart))), report);
});

test("CLI preview, JSON and SDK agree, disk writes are exclusive and traversal never guesses the target", async t => {
  const opts = comparison(t);
  const manifest = join(opts.repo, "manifest.json");
  writeFileSync(manifest, JSON.stringify(opts.observations));
  const args = ["--repo", opts.repo, "--base", opts.base, "--head", opts.head, "--question", opts.question,
    "--focus", opts.focus, "--symbol", opts.symbol, "--observations", manifest];
  for (const [i, log] of opts.logs.entries()) {
    const file = join(opts.repo, i + ".log");
    writeFileSync(file, log);
    args.push("--log", file);
  }
  const report = await prepareCodeReview(opts);
  const preview = cli(...args);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(preview.stdout, reviewOutline(report));
  const out = join(opts.repo, "review.json");
  const result = cli(...args, "--out", out);
  assert.equal(result.status, 0, result.stderr);
  const saved = readFileSync(out, "utf8");
  assert.equal(saved, JSON.stringify(report) + "\n");
  assert.match(cli(...args, "--out", out).stderr, /Output exists/);
  assert.equal(readFileSync(out, "utf8"), saved);
  assert.match(cli(...args, "--base", "main").stderr, /Duplicate option/);
  assert.equal(cli("--head", "HEAD").status, 1);
});

test("three paths never stack a shared intermediate on top of a distinct one", () => {
  const diagram = { rows: 3, columns: 3, nodes: [
    { key: "outer", column: 1, rows: [0, 2] },
    { key: "middle", column: 1, rows: [1] },
  ] };
  const boxes = positionNodes(diagram, 825, 230);
  assert.ok(Math.abs(boxes.get("outer").y - boxes.get("middle").y) >= boxes.get("outer").h + 5);
});

test("a selected long path can be followed from the requested entry to the actual declaration", async t => {
  const tree = { "rule.ts": "export function valid(){ return true }" };
  for (let n = 1; n <= 6; n++) {
    const from = n === 1 ? "rule" : "gate" + (n - 1);
    const name = n === 1 ? "valid" : from;
    tree["gate" + n + ".ts"] = 'import {' + name + '} from "./' + from + '.ts";\nexport function gate' +
      n + '(){return ' + name + '()}';
  }
  tree["first.mjs"] = 'import {gate6} from "./gate6.ts";gate6()';
  const { graph, focus } = await prepareCodeReview({
    ...history(t, tree, { "rule.ts": "export function valid(){return false}" }),
    focus: "rule.ts", symbol: "valid",
  });
  const a = indexGraph(graph, "head"), b = indexGraph(graph, "base");
  const starts = new Set();
  for (const offset of [0, 3, 6]) {
    const d = callDiagram(a, b, focus, [], "first.mjs", offset);
    assert.equal(d.page.total, 7);
    assert.equal(d.page.first, Math.min(4, offset));
    assert.equal(d.edges.length, 3);
    for (const e of d.edges) starts.add(e.site.path);
    if (!offset) assert.equal(d.nodes[0].path, "first.mjs");
    if (offset === 6) assert.equal(d.nodes.at(-1).role, "focus");
  }
  assert.equal(starts.size, 7);
});

test("workspace and path patterns substitute every target star literally", async () => {
  const { resolveAliasCandidates } = await import("./aliases.mjs");
  const table = {
    baseUrls: [],
    pathRules: [{ pattern: "lib/*", base: "src", targets: ["*/*.ts"] }],
    workspaces: new Map([["lib", { dir: "pkg", exports: { "./*": "./*/*.js" } }]]),
  };
  assert.deepEqual(
    resolveAliasCandidates("lib/$&", table).map(c => c.candidate),
    ["src/$&/$&.ts", "pkg/$&/$&.js"],
  );
});
