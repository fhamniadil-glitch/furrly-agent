import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createCatalog, readLessonManifest, reviewStatus } from "./index.mjs";
import { callTool } from "../mcp/tools.mjs";

const page = (extra = {}) => Buffer.from("<script>const STUDIO_CONFIG = " + JSON.stringify({
  sceneId: "demo", steps: [{ title: "A test" }], ...extra,
}) + "; globalThis.lessonLoaded = true;</script>");

test("engine provenance stays explicit, including v4, missing and contradictory metadata", () => {
  assert.equal(readLessonManifest(page()).engine, "unknown");
  assert.equal(readLessonManifest(page(), { stage: "2d" }).engine, "C");
  assert.equal(readLessonManifest(page({engine:"A"})).engineSource, "lesson");
  assert.equal(readLessonManifest(page({engine:"B"}), {stage:"3d"}).engine, "unknown");
  const conflict = readLessonManifest(page({engine:"A"}), {stage:"2d"});
  assert.equal(conflict.engine, "unknown");
  assert.equal(conflict.engineSource, "conflict");
  assert.throws(() => readLessonManifest(page({steps:[]})), /Invalid Studio/);
  for (const [record, status] of [[undefined,"missing"], ["{","malformed"], ["{}","unbound"]]) {
    assert.equal(reviewStatus(page(), record).status, status);
  }
});

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "inspect-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["dist", "gallery/lessons", "gallery/catalog/plates"]) mkdirSync(join(root, dir), {recursive:true});
  writeFileSync(join(root, "gallery/catalog/plates/demo.json"), JSON.stringify({slug:"demo", lesson:"lessons/demo.html", stage:"3d"}));
  writeFileSync(join(root, "gallery/lessons/demo.html"), page());
  return root;
}

test("local opt-in keeps IDs and reviews separate and projects metadata without loading scripts", t => {
  const root = workspace(t);
  const source = "(() => { globalThis.lessonLoaded = true; throw Error('private-marker') })()";
  writeFileSync(join(root, "dist/demo.html"), page({
    engine:"C", modelSrc:source, originalPrompt:"private-marker", voice:{ audio:"private-marker" },
    evidence: { version:2, draft:true, sources:[{id:"x",url:"https://private-marker@example.org"}],
      claims:[{id:"c",sources:["x"],passages:{x:"private-marker"}}] },
  }));
  writeFileSync(join(root, "dist/demo.review.json"), "{");
  const onlyPublic = createCatalog({root});
  assert.deepEqual(onlyPublic.list().lessons.map(m => m.id), ["demo"]);
  assert.throws(() => onlyPublic.load("local:demo"), /unavailable/);
  const catalog = createCatalog({root, includeDist:true});
  assert.deepEqual(catalog.list().lessons.map(m => [m.id,m.engine,m.review.status]), [
    ["demo","A","missing"], ["local:demo","C","malformed"],
  ]);
  for (const name of ["get_lesson", "inspect_evidence", "open_lesson"]) {
    const result = callTool(name, {lessonId:"local:demo"}, {catalog});
    assert.ok(result.structuredContent);
    assert.doesNotMatch(JSON.stringify(result), /private-marker|modelSrc|originalPrompt/);
    assert.ok(!JSON.stringify(result).includes(root));
  }
  assert.equal(globalThis.lessonLoaded, undefined);
});

test("malformed, oversized, redirected and symlinked entries never become readable lessons", t => {
  const root = workspace(t);
  const catalog = createCatalog({root, includeDist:true});
  writeFileSync(join(root,"dist/invalid.html"), "not a lesson");
  writeFileSync(join(root,"dist/large.html"), page({title:"x".repeat(100000)}));
  symlinkSync(join(root,"gallery/lessons/demo.html"), join(root,"dist/link.html"));
  symlinkSync(join(root,"dist"), join(root,"gallery/catalog/reviews"), "dir");
  assert.throws(() => catalog.load("local:link"), /Unsupported/);
  assert.throws(() => catalog.load("demo"), /directory/);
  assert.equal(callTool("get_lesson", {lessonId:"local:large"}, {catalog}).isError, true);
  assert.equal(catalog.list().skipped, 3);
  writeFileSync(join(root,"gallery/catalog/plates/demo.json"), JSON.stringify({slug:"demo", lesson:"../dist/large.html"}));
  assert.throws(() => catalog.load("demo"), /path must match/);
});

test("an oversized draft scope leaves curated results and routing usable, with a scan continuation", t => {
  const root = workspace(t);
  const catalog = createCatalog({root, includeDist:true});
  for (let i = 0; i < 257; i++) writeFileSync(join(root, "dist/d" + i + ".html"), page());
  const first = callTool("list_lessons", {limit:1}, {catalog}).structuredContent;
  assert.equal(first.items[0].id, "demo");
  assert.equal(first.skipped, 1);
  const tail = callTool("list_lessons", {scanOffset:first.nextScanOffset}, {catalog}).structuredContent;
  assert.equal(tail.items.length, 1);
  assert.equal(tail.nextScanOffset, null);
  const route = callTool("route_topic", {prompt:"demo"}, {catalog}).structuredContent;
  assert.equal(route.existingMatches[0].id, "demo");
  assert.equal(route.skipped, 1);
});

test("draft byte limits preserve earlier results, and each request can resume", t => {
  const root = workspace(t);
  const catalog = createCatalog({root, includeDist:true, scanBytes:1024});
  writeFileSync(join(root, "dist/a.html"), page({title:"a".repeat(520)}));
  writeFileSync(join(root, "dist/b.html"), page({title:"b".repeat(520)}));
  const first = catalog.list();
  assert.deepEqual(first.lessons.map(m => m.id), ["demo","local:a"]);
  assert.equal(first.skipped, 1);
  assert.deepEqual(catalog.list({scanOffset:first.nextScanOffset}).lessons.map(m=>m.id), ["local:b"]);
});

test("listing recognizes changes to HTML, review sidecars and plate metadata", t => {
  const root = workspace(t);
  const catalog = createCatalog({root});
  const list = () => catalog.list().lessons[0];
  assert.equal(list().review.status, "missing");
  list().review.reviewed = true;
  assert.equal(list().review.reviewed, false);
  writeFileSync(join(root, "gallery/lessons/demo.html"), page({title:"New title"}));
  assert.equal(list().title, "New title");
  writeFileSync(join(root,"gallery/catalog/plates/demo.json"), JSON.stringify({slug:"demo",lesson:"lessons/demo.html",stage:"2d"}));
  assert.equal(list().engine,"C");
  mkdirSync(join(root,"gallery/catalog/reviews"));
  writeFileSync(join(root,"gallery/catalog/reviews/demo.json"), "{");
  assert.equal(list().review.status, "malformed");
});

test("pinning an inspected digest rejects stale follow-ups, even with the same ID and controls", t => {
  const root = workspace(t);
  const catalog = createCatalog({root});
  const expectedSha256 = catalog.list().lessons[0].review.sha256;
  const args = { lessonId:"demo", expectedSha256 };
  const read = name => callTool(name, args, {catalog});
  for (const name of ["get_lesson", "inspect_evidence", "open_lesson"]) {
    assert.equal(read(name).structuredContent?.review.sha256, expectedSha256);
  }
  // A new review must be reported even when HTML bytes have stayed the same.
  mkdirSync(join(root, "gallery/catalog/reviews"));
  writeFileSync(join(root, "gallery/catalog/reviews/demo.json"), "{");
  assert.equal(read("open_lesson").structuredContent.review.status, "malformed");
  writeFileSync(join(root, "gallery/lessons/demo.html"), page({title:"Corrected lesson"}));
  assert.throws(() => catalog.load("demo", {expectedSha256}), {code:"ARTIFACT_CHANGED"});
  assert.throws(() => catalog.load("demo", {expectedSha256:"not-a-digest"}), {code:"INVALID_INPUT"});
  for (const name of ["get_lesson", "inspect_evidence", "open_lesson"]) {
    const stale = read(name);
    assert.ok(stale.isError);
    assert.match(stale.content[0].text, /changed.*inspect/i);
    assert.equal(stale.structuredContent, undefined);
  }
  assert.notEqual(catalog.load("demo").manifest.review.sha256, expectedSha256);
});
