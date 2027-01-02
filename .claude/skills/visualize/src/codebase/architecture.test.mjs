import test from "node:test";
import assert from "node:assert/strict";
import { history } from "../../test/fixtures/codebase.mjs";
import { analyzeCodebase } from "./graph.mjs";
import { indexGraph } from "./browse.mjs";
import { buildArchitectureMap, architectureDiagram, subsystemOf, findCycles } from "./architecture.mjs";

test("groups files into observed directory subsystems, detects SCC cycles and builds layered architecture diagram", t => {
  const opts = history(t, {
    "src/app/main.ts": 'import { route } from "../router/index.ts";\nroute();',
    "src/router/index.ts": 'import { validate } from "../contracts/schema.ts";\nimport { load } from "../sdk/store.ts";\nexport function route() { return validate(load()); }',
    "src/sdk/store.ts": 'import { validate } from "../contracts/schema.ts";\nimport { route } from "../router/index.ts";\nexport function load() { return validate(1) || route; }',
    "src/contracts/schema.ts": "export function validate(x: unknown) { return Boolean(x); }",
    "scripts/cli.mjs": 'import "../src/app/main.ts";',
  }, {});
  const graph = analyzeCodebase(opts);
  const idx = indexGraph(graph, "head");
  const arch = buildArchitectureMap(idx);
  assert.equal(arch.grouping, "directory");
  assert.equal(subsystemOf("src/contracts/schema.ts"), "src/contracts");
  assert.equal(subsystemOf("scripts/cli.mjs"), "scripts");
  assert.equal(subsystemOf("index.ts"), "root");
  // src/router <-> src/sdk form a 2-subsystem cycle
  assert.equal(arch.cycles.length, 1);
  assert.deepEqual(arch.cycles[0], ["src/router", "src/sdk"]);
  assert.equal(arch.subsystems.find(s => s.id === "src/contracts").incomingCount, 2);
  assert.equal(arch.subsystems.find(s => s.id === "src/router").inCycle, true);

  const diag = architectureDiagram(arch, "src/contracts");
  assert.equal(diag.kind, "architecture");
  assert.ok(diag.nodes.some(n => n.subsystem === "src/contracts" && n.role === "focus"));
  assert.ok(diag.edges.length >= 2);
  assert.ok(diag.columns >= 2 && diag.columns <= 4);
});

test("findCycles identifies multi-node SCCs without false positives on DAGs", () => {
  const dag = findCycles(["a", "b", "c"], [{ from: "a", to: "b" }, { from: "b", to: "c" }]);
  assert.deepEqual(dag.cycles, []);
  const cyc = findCycles(["a", "b", "c", "d"], [
    { from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }, { from: "c", to: "d" },
  ]);
  assert.deepEqual(cyc.cycles, [["a", "b", "c"]]);
  // L5 regression: self-importing node (c -> c) is reported as a cycle
  const selfLoop = findCycles(["a", "c"], [{ from: "a", to: "c" }, { from: "c", to: "c" }]);
  assert.deepEqual(selfLoop.cycles, [["c"]]);
});
