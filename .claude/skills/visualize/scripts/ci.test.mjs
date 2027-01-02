import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const ci = read("../.github/workflows/ci.yml");

test("CI still runs every check after being split between machines", () => {
  const parts = [...ci.matchAll(/check:spec --part (\d+)\/(\d+)/g)].map(m => [Number(m[1]), Number(m[2])]);
  const total = parts[0][1];
  assert.deepEqual(parts, Array.from({ length: total }, (_, i) => [i + 1, total]));
  for (const name of ["test", "typecheck", "verify", "verify:controls", "check:reproducible", "check:studio", "check:session",
    "check:live", "check:voice", "check:review-viewer", "check:quality", "check:export", "check:codebase", "check:embed", "check:drawing"]) {
    assert.match(ci, new RegExp("pnpm " + name + "(?![:\\w-])"), name);
  }
  for (const command of ["check-pid-grid.mjs", "dist/schwarzschild.html --evidence", "nvidia-rubin-nvl72.html --evidence"]) {
    assert.ok(ci.includes(command), command);
  }
});

test("the required check fails unless every part passed", () => {
  const gate = ci.slice(ci.indexOf("\n  check:"));
  assert.match(gate, /needs: \[install, part\]\s+if: always\(\)/);
  assert.ok(gate.includes('= "success success"'));
});
