import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { missing, npmArguments } from "./setup.mjs";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const read = name => readFileSync(join(ROOT, name), "utf8");

test("setup never runs a package's install script, and leaves the narrator out unless asked", () => {
  for (const voice of [false, true]) assert.ok(npmArguments({ voice }).includes("--ignore-scripts"));
  assert.ok(npmArguments().includes("--omit=dev"));
  assert.ok(!npmArguments({ voice: true }).includes("--omit=dev"));
});

test("setup finds what is missing or at another version", t => {
  const dir = mkdtempSync(join(tmpdir(), "visualize-setup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": { dependencies: { a: "1.0.0", b: "^1.0.0" } },
    "node_modules/a": { version: "1.0.0" }, "node_modules/b": { version: "1.2.0" }, "node_modules/kokoro-js": { version: "1.2.1" } } }));
  const put = (name, version) => { mkdirSync(join(dir, "node_modules", name), { recursive: true }); writeFileSync(join(dir, "node_modules", name, "package.json"), JSON.stringify({ version })); };
  assert.deepEqual(missing(dir), ["a", "b"]);
  put("a", "1.0.0"); put("b", "1.1.0");
  assert.deepEqual(missing(dir), ["b"]);
  put("b", "1.2.0");
  assert.deepEqual(missing(dir), []);
  assert.deepEqual(missing(dir, { voice: true }), ["kokoro-js"]);
});

test("the npm lock matches package.json and the pnpm lock, and every package has a hash from the npm registry", () => {
  const pkg = JSON.parse(read("package.json")), { packages } = JSON.parse(read("package-lock.json")), pnpm = read("pnpm-lock.yaml").replaceAll("\r\n", "\n");
  assert.deepEqual(packages[""].dependencies, pkg.dependencies);
  assert.deepEqual(packages[""].devDependencies, pkg.devDependencies);
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const { version } = packages["node_modules/" + name];
    const key = name.startsWith("@") ? `'${name}'` : name;
    const locked = pnpm.split(/^packages:/m)[0].split(`\n      ${key}:\n`)[1]?.match(/version: ([^\s(]+)/)?.[1];
    assert.equal(version, locked, name + " differs between package-lock.json and pnpm-lock.yaml");
  }
  for (const [path, entry] of Object.entries(packages)) if (path) {
    assert.match(entry.integrity ?? "", /^sha512-/, path);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//, path);
  }
});
