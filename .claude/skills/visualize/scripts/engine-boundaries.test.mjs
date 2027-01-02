import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSync } from "esbuild";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
for (const [entry, folder] of [["a", "spatial"], ["c", "diagram"]]) {
  test("Engine " + entry.toUpperCase() + " bundles independently without import cycles", () => {
    const start = "src/studio/engine-" + entry + ".ts";
    const { inputs } = buildSync({
      absWorkingDir: root,
      entryPoints: [start],
      bundle: true,
      write: false,
      platform: "browser",
      external: ["three", "three/*"],
      metafile: true,
    }).metafile;
    const visited = new Set();
    const stack = [];
    function visit(path) {
      if (visited.has(path)) return;
      assert.ok(!stack.includes(path), "Cycle: " + [...stack, path].join(" -> "));
      stack.push(path);
      for (const dep of inputs[path].imports) {
        if (dep.external) continue;
        assert.ok(dep.path.startsWith("src/engines/" + folder + "/") ||
          dep.path.startsWith("src/contracts/"), path + " depends on " + dep.path);
        visit(dep.path);
      }
      stack.pop();
      visited.add(path);
    }
    visit(start);
    assert.ok(visited.has("src/engines/" + folder + "/stage.ts"));
  });
}

test("inspection CLIs have no cycles, renderers, compiler, lesson imports or process launchers", () => {
  const entryPoints = ["scripts/mcp-server.mjs", "scripts/inspect-lesson.mjs"];
  const { inputs } = buildSync({
    absWorkingDir: root, entryPoints, bundle: true, write: false, platform: "node",
    format: "esm", outdir: "dist", metafile: true,
  }).metafile;
  const visited = new Set();
  const active = new Set();
  function visit(path) {
    if (visited.has(path)) return;
    assert.ok(!active.has(path), "Cycle at " + path);
    active.add(path);
    for (const dep of inputs[path].imports) {
      // Only the argument parser for the inspection CLI needs Node's parseArgs.
      if (path === "scripts/inspect-lesson.mjs" && dep.external && dep.path === "node:util") continue;
      const allowed = dep.external
        ? /^node:(fs|path|crypto|events)$/
        : /^(domains\/|src\/(sdk|mcp|contracts|review|validation|evidence)\/|src\/spec\/(expr|schema|components|followup|planning|capabilities|concept|integrators|compatibility|consistency|whatif|comparison|depth|speech)\.mjs$|src\/studio\/router\.mjs$)/;
      assert.match(dep.path, allowed, path + " imports " + dep.path);
      if (!dep.external) visit(dep.path);
    }
    active.delete(path);
    visited.add(path);
  }
  entryPoints.forEach(visit);
  assert.ok(visited.has("src/review/review-record.mjs"));
});

test("public Node SDK never imports lesson code under examples/", () => {
  const { inputs } = buildSync({
    absWorkingDir: root,
    entryPoints: ["src/sdk/index.mjs"],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    packages: "external",
    metafile: true,
  }).metafile;
  const leaked = Object.keys(inputs).filter(p => p.startsWith("examples/"));
  assert.deepEqual(leaked, [], "src/sdk/index.mjs must not import lesson code: " + leaked.join(", "));
});
