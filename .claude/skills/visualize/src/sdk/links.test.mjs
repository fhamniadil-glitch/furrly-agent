import test from "node:test";
import assert from "node:assert/strict";
import { studioPage } from "../compiler/studio-page.mjs";
import { inspectArtifact } from "./lesson.mjs";
import { resolveLessonLink } from "./links.mjs";
import { controlPatch } from "../contracts/presentation.mjs";
import { callTool } from "../mcp/tools.mjs";

const controls = [
  { id: "capacity", min: 2, max: 5, step: 1 },
  { id: "offset", min: -1, max: 2, step: 0.1 },
  { id: "distance", values: [1, 10, 100] },
];
const lessonId = "local:demo";
const spec = { sceneId: "demo", engine: "C", mode: "studio", controls,
  variants: [{ name: "slow" }, { name: "fast" }], steps: [{}, { variant: "fast" }] };
const artifact = inspectArtifact(Buffer.from(studioPage(spec)), { id: lessonId });
const catalog = { load(id) {
  assert.equal(id, lessonId);
  return { ...artifact, manifest: { ...artifact.manifest, filePath: "dist/demo.html" } };
} };
const call = (args, scope = catalog) => callTool("open_lesson", { lessonId, ...args }, { catalog: scope });

test("link generation is deterministic, read-only and tied to exact lesson metadata", () => {
  const args = { lessonId, mode: "interactive", step: 1, variant: "fast", controls: { offset: -0.3, capacity: 3 } };
  const link = resolveLessonLink(catalog, args);
  assert.equal(link.href, "dist/demo.html#mode=interactive&step=1&variant=fast&p.capacity=3&p.offset=-0.3");
  assert.equal(link.filePath, "dist/demo.html");
  assert.equal(link.launched, false);
  assert.deepEqual(link.review, artifact.manifest.review);
  assert.deepEqual(call(args).structuredContent, link);
  assert.equal(call({}).structuredContent.href, "dist/demo.html");
  assert.equal(call({ mode: "studio", muted: true }).structuredContent.href, "dist/demo.html#mode=studio&mute=1");
  assert.equal(call({ muted: "yes" }).isError, true);
  assert.equal(call({ controls: { distance: 10 } }).structuredContent.href, "dist/demo.html#p.distance=10");
  assert.deepEqual(callTool("get_lesson", { lessonId }, { catalog }).structuredContent.controls[2].values, [1,10,100]);
  assert.equal(artifact.manifest.controlLinkVersion, 1);
  assert.deepEqual(artifact.manifest.controlLabels, ["capacity", "offset", "distance"]);
});

test("control values must be valid for the slider and all entries succeed together", () => {
  const normalized = artifact.config.controls;
  const patch = entries => controlPatch(normalized, entries);
  assert.equal(patch([["offset", 0.3]]).offset, 0.3);
  assert.equal(patch([["offset", 0.1 + 0.2]]).offset, 0.1 + 0.2);
  for (const [id, value] of [
    ["capacity", 0], ["capacity", 6], ["capacity", 3.5], ["capacity", "3"],
    ["distance", 11], ["distance", 0], ["offset", -0.15], ["offset", null],
    ["offset", Infinity], ["offset", NaN], ["unknown", 3],
  ]) {
    assert.equal(patch([[id, value]]), null, id + " " + value);
    assert.equal(call({ controls: { [id]: value } }).isError, true);
  }
  assert.equal(patch([["capacity", 3], ["capacity", 4]]), null);
  assert.equal(patch([["capacity", 2], ["distance", 11]]), null);
  assert.equal(controlPatch([controls[0], controls[0]], [["capacity", 2]]), null);
  for (const id of ["__proto__", "constructor", "prototype"]) {
    assert.equal(controlPatch([{ ...controls[0], id }], [[id, 2]]), null);
  }
});

test("unknown presets, conflicting steps and malformed input fail without a misleading link", () => {
  for (const options of [
    { step: -1 }, { step: 1.5 }, { step: 2 }, { variant: "missing" }, { mode: "quick" },
    { step: 1, variant: "slow" }, { controls: [] }, { controls: null }, { controls: {} },
    { controls: { capacity: 2, unknown: 0 } }, { controls: { capacity: true } },
    { controls: { capacity: { value: 3 } } }, { controls: { capacity: "4&p.distance=100" } },
  ]) {
    assert.throws(() => resolveLessonLink(catalog, { lessonId, ...options }));
    assert.equal(call(options).isError, true);
  }
});

test("older files retain step links but never advertise a new unsupported view or setting", () => {
  for (const [mode, controlLinkVersion] of [[undefined, undefined], ["studio", undefined], ["studio", 1]]) {
    const old = { ...artifact.config, mode, controlLinkVersion, muted: undefined };
    const bytes = Buffer.from("<script>const STUDIO_CONFIG = " + JSON.stringify(old) + ";</script>");
    const { config, manifest } = inspectArtifact(bytes, { id: lessonId });
    const legacy = { load: () => ({ config, manifest: { ...manifest, filePath: "dist/demo.html" } }) };
    assert.equal(call({ step: 0 }, legacy).structuredContent.href, "dist/demo.html#step=0");
    assert.equal(Boolean(call({ controls: { capacity: 3 } }, legacy).isError), !controlLinkVersion);
    assert.equal(manifest.muted, null);
    assert.equal(call({ muted: true }, legacy).isError, true);
    assert.equal(Boolean(call({ mode: "interactive" }, legacy).isError), !mode);
  }
});
