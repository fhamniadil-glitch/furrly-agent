import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const run = promisify(execFile);

// An agent often opens the skill through a link, and the path may hold a space.
// A junction needs no special rights on Windows. Elsewhere it is an ordinary link.
test("a command answers when it is run through a linked folder with a space in its name", async t => {
  const dir = mkdtempSync(join(tmpdir(), "visualize main "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "my skills"));
  const linked = join(dir, "my skills", "visualize");
  symlinkSync(ROOT, linked, "junction");
  for (const root of [ROOT, linked]) {
    const domains = await run(process.execPath, [join(root, "scripts/domain-quality.mjs"), "domains", "--as-of", "2026-12-17"]);
    assert.ok(domains.stdout.trim(), "domain-quality printed nothing from " + root);
    JSON.parse(domains.stdout);
    for (const name of ["new-studio", "studio-review", "check-studio"]) {
      const { stdout, stderr } = await run(process.execPath, [join(root, "scripts", name + ".mjs")]).catch(error => error);
      assert.match(stdout + stderr, /usage/i, name + " printed nothing from " + root);
    }
  }
});

test("every command decides whether it was run with isMain", () => {
  const files = ["scripts", "examples"].flatMap(top => readdirSync(join(ROOT, top), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".mjs") && !entry.parentPath.includes("node_modules"))
    .map(entry => join(entry.parentPath, entry.name)));
  const own = files.filter(file => !/[\\/]lib[\\/]main(\.test)?\.mjs$/.test(file) && /process\.argv\[1\]/.test(readFileSync(file, "utf8")));
  assert.deepEqual(own.map(file => relative(ROOT, file)), [], "Use isMain(import.meta.url) from scripts/lib/main.mjs");
});

test("npm installs a TypeScript that has the parts the code comparison imports", async () => {
  const { dependencies } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  // These entry points are unstable and moved in 7.1, so a range would let npm install a version without them.
  assert.match(dependencies.typescript, /^\d+\.\d+\.\d+$/);
  assert.equal(createRequire(import.meta.url)("typescript/package.json").version, dependencies.typescript);
  await import("../../src/codebase/syntax.mjs");
});

// npm runs onnxruntime-node's install script, which pnpm blocks. On Linux it unpacks one archive
// and works only with tar 7, so npm keeps the version that package asks for.
test("npm gets the same security floors as pnpm, except for tar", () => {
  const { overrides } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const block = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8").split(/^overrides:\r?\n/m)[1] ?? "";
  const floors = Object.fromEntries([...block.matchAll(/^ {2}(\S+): (\S+)/gm)].map(([, name, range]) => [name, range]));
  assert.ok(floors.tar);
  delete floors.tar;
  assert.deepEqual(overrides, floors);
});
