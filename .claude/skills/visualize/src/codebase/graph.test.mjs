import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, symlinkSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { history } from "../../test/fixtures/codebase.mjs";
import { analyzeCodebase } from "./graph.mjs";
import { indexGraph, unit, possibleImpact, pathsToSymbol, directCallers, symbolChanges, dependencyChanges, cycleFor } from "./browse.mjs";
import { callDiagram } from "./diagram.mjs";

const get = (g, p) => g.files.find(f => f.path === p);
const data = (g, path, side = "head") => unit(g, get(g, path), side);

test("the same rule, two entry points, shadowing, local aliases and nested callbacks", t => {
  const opts = history(t, {
    "rule.ts": "export function valid(x: boolean){return true}",
    "intake.ts": 'import {valid as accept} from "./rule.ts";\nexport function review(x: boolean){return accept(x)}',
    "start.ts": 'import {review} from "./intake.ts";\nreview(false)',
    "pages.ts": 'import * as api from "./rule.ts";\napi.valid(true)',
    "shadow.ts": 'import {valid} from "./rule.ts";function f(valid: Function){valid()}',
    "nested.ts": 'import {valid} from "./rule.ts";export function outer(){return () => valid(false)}',
    "later.ts": 'import {outer} from "./nested.ts";outer()',
    "unrelated.ts": 'import {valid} from "./rule.ts";console.log("valid(true)")',
    "checks/test.spec.ts": 'import "../intake.ts";',
  }, { "rule.ts": "// 🏠\nexport function valid(x: boolean){return x}\nexport const newThing = 0" });
  const graph = analyzeCodebase(opts);
  const idx = indexGraph(graph, "head");
  const paths = pathsToSymbol(idx, "rule.ts", "valid");
  assert.deepEqual(paths.get("start.ts").map(r => [r.name, r.local, r.line, r.targetLine]),
    [["review", "review", 2, 2], ["valid", "accept", 2, 2]]);
  assert.equal(paths.get("pages.ts")[0].name, "valid");
  assert.equal(paths.has("shadow.ts"), false);
  assert.equal(paths.has("nested.ts"), true);
  assert.equal(paths.has("later.ts"), false);
  assert.equal(paths.has("unrelated.ts"), false);
  assert.equal(paths.has("checks/test.spec.ts"), false);
  assert.equal(possibleImpact(idx, "rule.ts").get("checks/test.spec.ts").distance, 2);
  assert.equal(get(graph, "checks/test.spec.ts").test, true);
  assert.deepEqual(symbolChanges(graph, get(graph, "rule.ts")).map(s => [s.name, s.change]),
    [["valid", "modified"], ["newThing", "added"]]);
});

test("resolution is per tree, distinguishes types, candidates, externals and unknown targets, and terminates on cycles", t => {
  const opts = history(t, {
    "lib/a.ts": 'import "./b";\nimport "./a.ts";\nexport { value } from "./bar.js";\nimport type {X} from "./x.ts";\nimport("node:fs"); import(choice);',
    "lib/b.ts": 'import "./a.ts";',
    "lib/bar.ts": "export const value=4",
    "lib/x.ts": "export interface X {}",
    "lib/z.cts": 'const a = require("./x.ts"); function f(require: Function){require("./a.ts")}',
    "main.mjs": 'import("./lib/a.ts");import "@private/account";import "../../outside"; import "./unknown";',
    "src/types.ts": 'type X = import("../lib/x.ts").X;',
    "component.tsx": 'export const Page = () => <p>Welcome</p>',
    "view.jsx": 'export default function App() {return <div/>}',
  }, { "lib/b/index.ts": "export class B {}" });
  const g = analyzeCodebase(opts);
  const base = indexGraph(g, "base");
  const head = indexGraph(g, "head");
  const path = "lib/a.ts";
  assert.equal(get(g, path).resolutionChanged, true);
  assert.deepEqual(data(g, path).references.map(r => r.resolution), ["ambiguous", "literal", "candidate", "literal", "builtin", "computed"]);
  assert.deepEqual(data(g, "main.mjs").references.map(r => r.resolution), ["literal", "package-or-alias", "outside-root", "unresolved"]);
  assert.deepEqual(data(g, "lib/z.cts").references.map(r => r.form), ["require"]);
  assert.equal(data(g, path).references[3].typeOnly, true);
  assert.equal(data(g, "src/types.ts").references[0].typeOnly, true);
  assert.equal(data(g, "component.tsx").symbols[0].name, "Page");
  assert.equal(data(g, "view.jsx").symbols[0].default, true);
  assert.deepEqual(cycleFor(base, path), [path, "lib/b.ts"]);
  assert.deepEqual(cycleFor(head, path), [path]);
  assert.equal(possibleImpact(head, "lib/x.ts").has(path), false);
  assert.equal(possibleImpact(head, "lib/x.ts", true).get(path).typeOnly, true);
  assert.deepEqual(dependencyChanges(g, get(g, path)).map(r => [r.change, r.target]), [["removed", "lib/b.ts"]]);
  assert.ok(!JSON.stringify(g).includes("@private"));
});

test("committed blobs only, metadata privacy, digest stability, exclusions, same-content moves, syntax errors", t => {
  const opts = history(t, {
    "ok.js": 'throw Error("NEVER_EVALUATE_OR_EXPOSE");',
    ".env.js": "secret",
    "passwords.ts": "secret",
    "dist/out.js": "secret",
    "vendor/out.ts": "secret",
    "node_modules/install.js": "secret",
    "source.link.ts": dest => symlinkSync("ok.js", dest),
    "binary.js": Buffer.from([0, 1]),
    "old.mjs": "const old = 'do not embed';",
    "malformed.ts": "export const y = 1;",
    "large.js": "var n = 4;",
    "tsconfig.json": '{"extends": "./do-not-load","compilerOptions":{"plugins":[{"name":"never-run"}]}}',
  }, {
    "malformed.ts": "export const y = ;",
    "old.mjs": null, "new.mjs": "const old = 'do not embed';",
    "large.js": " ".repeat(512 * 1024 + 1),
  });
  const a = analyzeCodebase(opts);
  writeFileSync(join(opts.repo, "ok.js"), "private working changes");
  const b = analyzeCodebase({ ...opts, head: "HEAD", base: "HEAD^" });
  assert.deepEqual(a, b);
  assert.deepEqual(a.files.map(f => f.path), ["large.js", "malformed.ts", "new.mjs", "ok.js", "old.mjs"]);
  assert.equal(get(a, "new.mjs").possibleMove, "old.mjs");
  assert.equal(get(a, "large.js").change, "unavailable");
  assert.equal(a.head.omitted.oversize, 1);
  assert.equal(data(a, "malformed.ts").diagnostics[0].line, 1);
  assert.equal(symbolChanges(a, get(a, "malformed.ts"))[0].change, "unavailable");
  assert.equal(dependencyChanges(a, get(a, "malformed.ts")), null);
  assert.doesNotMatch(JSON.stringify(a), /NEVER_EVALUATE|do not embed|secret|private working|\/tmp\//);
  assert.equal(readFileSync(join(opts.repo, "ok.js"), "utf8"), "private working changes");
  assert.throws(() => analyzeCodebase({ ...opts, base: "--help" }), /local commit/);
  assert.throws(() => analyzeCodebase({ ...opts, scope: "../outside" }), /relative directory/);
  assert.throws(() => analyzeCodebase({ ...opts, scope: "absent" }), /No supported/);
});

test("a type declaration alone is never presented as an implementation call", t => {
  const opts = history(t, {
    "api.ts": "export interface Rule { check(): boolean }\nexport type Handler = () => void;",
    "external.d.ts": "export function load(): void;",
    "ambient.ts": "export declare function report(): void;",
    "consumer.ts": 'import { Rule, Handler } from "./api.ts";import {load} from "./external.d.ts";import {report} from "./ambient.ts";\nnew Rule(); Handler(); load(); report();',
  }, {});
  const graph = analyzeCodebase(opts);
  const idx = indexGraph(graph, "head");
  for (const [path, name] of [["api.ts", "Rule"], ["api.ts", "Handler"], ["external.d.ts", "load"], ["ambient.ts", "report"]]) {
    assert.equal(pathsToSymbol(idx, path, name).size, 0, name);
  }
  assert.equal(possibleImpact(idx, "api.ts").has("consumer.ts"), true);
});

test("overload signatures and merged types do not hide a single implementation or mark type-only targets present", t => {
  const opts = history(t, {
    "parse.ts": [
      "export function parse(input: string): number;",
      "export function parse(input: number): string;",
      "export function parse(input: string | number) { return helper(input); }",
      "function helper(x: unknown) { return String(x); }",
      "export function localCaller() { return parse('1'); }",
      "export interface Config { strict: boolean }",
      "export function Config() { return { strict: true }; }",
      "export function dup() { return 1; }",
      "export function dup() { return 2; }",
      "export function callDup() { return dup(); }",
      "export function retired() { return 1; }",
    ].join("\n"),
    "entry.ts": [
      'import { parse, Config, retired } from "./parse.ts";',
      "export function run() { parse('42'); Config(); retired(); }",
    ].join("\n"),
  }, {
    "parse.ts": [
      "export function parse(input: string): number;",
      "export function parse(input: number): string;",
      "export function parse(input: string | number) { return helper(String(input)); }",
      "function helper(x: unknown) { return String(x).trim(); }",
      "export function localCaller() { return parse('1'); }",
      "export interface Config { strict: boolean }",
      "export function Config() { return { strict: false }; }",
      "export function dup() { return 1; }",
      "export function dup() { return 2; }",
      "export function callDup() { return dup(); }",
      "export type retired = number;",
    ].join("\n"),
  });
  const graph = analyzeCodebase(opts);
  const base = indexGraph(graph, "base");
  const head = indexGraph(graph, "head");
  // Local caller of overloaded function is preserved.
  assert.equal(directCallers(head, "parse.ts", "parse").some(c => c.within === "localCaller"), true);
  // Multi-hop call chain passes through the single overloaded implementation.
  assert.deepEqual(pathsToSymbol(head, "parse.ts", "helper").get("entry.ts")?.map(s => [s.name, s.targetLine]),
    [["parse", 3], ["helper", 4]]);
  // Declaration merging (interface + function) preserves calls to the function.
  assert.equal(pathsToSymbol(head, "parse.ts", "Config").has("entry.ts"), true);
  // Invalid duplicate implementations remain excluded.
  assert.equal(directCallers(head, "parse.ts", "dup").length, 0);
  // Call diagram points to the implementation line, not the overload signature.
  const overloadDiagram = callDiagram(head, base, { path: "parse.ts", symbol: "parse" }, []);
  assert.equal(overloadDiagram.nodes.find(n => n.role === "focus")?.line, 3);
  // A function replaced by a type-only declaration is absent as a call target in head.
  const retiredDiagram = callDiagram(head, base, { path: "parse.ts", symbol: "retired" }, []);
  assert.equal(retiredDiagram.nodes.find(n => n.role === "focus")?.present, false);
  assert.equal(retiredDiagram.edges.length, 0);
});

test("resolves export lists, default export assignments, barrel re-exports, tsconfig paths and workspace packages", t => {
  const opts = history(t, {
    "tsconfig.json": '{\n  // comment preserved safely\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } }\n}',
    "packages/core/package.json": JSON.stringify({ name: "@acme/core", module: "./src/index.ts" }),
    "packages/core/src/impl.ts": "function compute(n: number) { return n * 2; }\nexport { compute as double };\nexport default compute;",
    "packages/core/src/index.ts": 'export * from "./impl.ts";',
    "src/barrel.ts": 'export { double as runDouble } from "@acme/core";',
    "src/app.ts": 'import { runDouble } from "@/barrel";\nimport defFn from "@acme/core/src/impl";\nexport function start() { return runDouble(2) + defFn(3); }',
  }, {
    "packages/core/src/impl.ts": "function compute(n: number) { return n * 3; }\nexport { compute as double };\nexport default compute;",
  });
  const graph = analyzeCodebase(opts);
  const idx = indexGraph(graph, "head");
  const appRefs = data(graph, "src/app.ts").references;
  assert.equal(appRefs[0].resolution, "alias");
  assert.equal(appRefs[0].target, "src/barrel.ts");
  assert.equal(appRefs[0].aliasSource, "tsconfig.json");
  assert.equal(appRefs[1].resolution, "alias");
  assert.equal(appRefs[1].target, "packages/core/src/impl.ts");
  assert.equal(appRefs[1].aliasSource, "packages/core/package.json");
  // Call from src/app.ts -> @/barrel -> @acme/core -> impl.ts:compute resolves through both barrels and aliases!
  const paths = pathsToSymbol(idx, "packages/core/src/impl.ts", "compute");
  assert.equal(paths.has("src/app.ts"), true);
  assert.equal(idx.counts.alias >= 3, true);
});

test("extracts Python modules, relative and package imports, call paths, test detection and explicit lexical limits", t => {
  const opts = history(t, {
    "pkg/__init__.py": "",
    "pkg/core.py": [
      '"""Docstring mentioning fake_call() and import fake."""',
      "def validate(value):",
      "    return _helper(value)",
      "def _helper(v):",
      "    return bool(v)",
    ].join("\n"),
    "pkg/service.py": [
      "import os",
      "from .core import validate as check",
      "def handle(req):",
      "    # check(req) inside comment must not count",
      '    msg = "check(req)"',
      "    return check(req)",
    ].join("\n"),
    "app.py": [
      "import pkg.service as svc",
      "def main():",
      "    return svc.handle('ok')",
    ].join("\n"),
    "tests/test_service.py": "from pkg.service import handle\ndef test_ok():\n    assert handle('x')\n",
  }, {
    "pkg/core.py": [
      '"""Docstring mentioning fake_call() and import fake."""',
      "def validate(value):",
      "    return _helper(str(value).strip())",
      "def _helper(v):",
      "    return bool(v)",
    ].join("\n"),
  });
  const graph = analyzeCodebase(opts);
  assert.ok(graph.parsers.some(p => p.name === "visualize-python-lexical" && p.limits === "lexical-top-level"));
  assert.equal(get(graph, "tests/test_service.py").test, true);
  const idx = indexGraph(graph, "head");
  const paths = pathsToSymbol(idx, "pkg/core.py", "validate");
  assert.equal(paths.has("app.py"), true);
  assert.equal(paths.has("tests/test_service.py"), true);
  // Comment/string calls in service.py must not produce extra call sites (only line 6).
  assert.deepEqual(paths.get("pkg/service.py").map(s => s.line), [6]);
  // Standard library `import os` stays package-or-alias (external).
  assert.equal(data(graph, "pkg/service.py").references[0].resolution, "package-or-alias");
});

test("L5 regression: Python extractor preserves imported names across backslash line continuations", t => {
  const opts = history(t, {
    "pkg/__init__.py": "",
    "pkg/util.py": "def helper(x):\n    return x\ndef other(y):\n    return y\n",
    "pkg/a.py": "def fa():\n    return 1\n",
    "pkg/b.py": "def fb():\n    return 2\n",
    "main.py": [
      "from pkg.util import \\",
      "    (helper as run_helper,",
      "     other)",
      "import pkg.a, \\",
      "    pkg.b",
      "",
      "def entry():",
      "    return run_helper(1)",
    ].join("\n"),
  }, {});
  const graph = analyzeCodebase(opts);
  const ref = data(graph, "main.py").references.find(r => r.target === "pkg/util.py");
  assert.ok(ref);
  assert.deepEqual(ref.bindings.map(b => [b.imported, b.local]), [["helper", "run_helper"], ["other", "other"]]);
  assert.ok(data(graph, "main.py").references.some(r => r.target === "pkg/a.py"));
  assert.ok(data(graph, "main.py").references.some(r => r.target === "pkg/b.py"));
  const idx = indexGraph(graph, "head");
  assert.equal(pathsToSymbol(idx, "pkg/util.py", "helper").has("main.py"), true);
});
