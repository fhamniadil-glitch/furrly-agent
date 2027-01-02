#!/usr/bin/env node
// Get a fresh copy of the skill ready. Safe to run every time: it returns at once when nothing is missing.
// Installs the exact versions in package-lock.json, checks each one against its recorded hash, and runs
// none of the packages' own install scripts.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib/main.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "node scripts/setup.mjs [--voice]   --voice also installs the narrator (about 450 MB)";

/** The packages that are missing or not at the locked version. */
export function missing(root = ROOT, { voice = false } = {}) {
  const { packages } = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const names = [...Object.keys(packages[""].dependencies), ...(voice ? ["kokoro-js"] : [])];
  return names.filter(name => {
    try { return JSON.parse(readFileSync(join(root, "node_modules", name, "package.json"), "utf8")).version !== packages["node_modules/" + name].version; }
    catch { return true; }
  });
}

export function npmArguments({ voice = false } = {}) {
  return ["ci", "--ignore-scripts", "--no-audit", "--no-fund", ...(voice ? [] : ["--omit=dev"])];
}

function main(args) {
  if (args.some(arg => arg !== "--voice")) { console.error(USAGE); return 1; }
  const voice = args.includes("--voice");
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 24) { console.error(`Visualize needs Node.js 24 or newer. This is ${process.versions.node}. Get it from https://nodejs.org`); return 1; }
  if (!missing(ROOT, { voice }).length) { console.log("Visualize is ready."); return 0; }
  if (existsSync(join(ROOT, "node_modules", ".pnpm"))) { console.error("This copy uses pnpm. Run: pnpm install --frozen-lockfile"); return 1; }
  console.log(voice ? "Installing the narrator. This happens once." : "Installing what Visualize needs. This happens once.");
  // npm is a .cmd file on Windows, which only a shell can start. Every argument is fixed above.
  const windows = process.platform === "win32";
  const result = windows
    ? spawnSync(["npm", ...npmArguments({ voice })].join(" "), { cwd: ROOT, stdio: "inherit", shell: true })
    : spawnSync("npm", npmArguments({ voice }), { cwd: ROOT, stdio: "inherit" });
  const left = result.status === 0 ? missing(ROOT, { voice }) : ["npm"];
  if (left.length) { console.error("Setup did not finish" + (result.error ? ": " + result.error.message : ". If the connection dropped, run it again. Otherwise see the npm message above.")); return 1; }
  console.log("Visualize is ready.");
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
