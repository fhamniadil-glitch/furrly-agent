#!/usr/bin/env node
// Trusted local CLI only. All paths come explicitly from the operator.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { parseArgs } from "node:util";
import { prepareCodeReview, reviewOutline } from "../src/codebase/report.mjs";

const usage = [
  "node scripts/codebase.mjs --repo DIR [--base REF] --head REF [--scope DIR]",
  "  [--focus relative/file.ts [--symbol NAME]] [--question TEXT]",
  "  [--observations FILE.json --log FILE ...] [--trace TRACE.json] [--out NEW.html|NEW.json|NEW.md|NEW.txt]",
  "Reads one or two local commit trees without executing their code. Omit --base for a full-repo architecture map.",
].join("\n");

function read(path, limit) {
  if (!lstatSync(path).isFile()) throw new Error("Use a regular local file for observations and logs.");
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > limit) throw new Error("Empty or oversized evidence file.");
    const buffer = Buffer.alloc(stat.size);
    let start = 0;
    while (start < buffer.length) {
      const n = readSync(fd, buffer, start, buffer.length - start);
      if (!n) throw new Error("Evidence file changed while reading.");
      start += n;
    }
    if (fstatSync(fd).size !== stat.size) throw new Error("Evidence file changed while reading.");
    return buffer;
  } finally { closeSync(fd); }
}

async function main() {
  const string = { type: "string" };
  const { values, tokens } = parseArgs({ tokens: true, options: {
    repo: string, base: string, head: string, scope: string, focus: string, symbol: string,
    question: string, observations: string, log: { ...string, multiple: true }, trace: string, out: string,
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) return console.log(usage);
  const seen = new Set();
  for (const { name } of tokens) {
    if (name !== "log" && seen.has(name)) throw new Error("Duplicate option --" + name);
    seen.add(name);
  }
  const { observations, log = [], trace, out, ...options } = values;
  if (!options.repo || !options.head) throw new Error(usage);
  if (log.length > 64 || (log.length && !observations)) throw new Error("Supply --observations and at most 64 logs.");
  const ext = out === undefined ? null : extname(out);
  if (ext !== null && ![".html", ".json", ".md", ".txt"].includes(ext)) throw new Error(usage);
  let manifest;
  if (observations !== undefined) {
    const bytes = read(observations, 128 * 1024);
    try { manifest = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { throw new Error("Expected a UTF-8 JSON observation manifest."); }
    if (!manifest) throw new Error("Empty observation manifest.");
  }
  let traceObj = null;
  let traceBytes = null;
  if (trace !== undefined) {
    traceBytes = read(trace, 2 * 1024 * 1024);
    try { traceObj = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(traceBytes)); }
    catch { throw new Error("Expected a UTF-8 JSON trace manifest."); }
  }
  const report = await prepareCodeReview({
    ...options, observations: manifest, logs: log.map(path => read(path, 2 * 1024 * 1024)),
    trace: traceObj, traceBytes,
  });
  if (!out) return process.stdout.write(reviewOutline(report));
  let content;
  if (ext === ".html") content = (await import("../src/codebase/render.mjs")).renderReview(report);
  else if (ext === ".json") content = JSON.stringify(report) + "\n";
  else if (ext === ".md") content = reviewOutline(report).trimEnd().split("\n").map(line => "    " + line).join("\n") + "\n";
  else content = reviewOutline(report);
  writeFileSync(out, content, { flag: "wx", mode: 0o600 });
  console.log("Created " + out + " · report SHA-256 " + report.sha256);
}

main().catch(error => {
  console.error("codebase: " + (error.code === "EEXIST" ? "Output exists. Choose a new path." : error.message));
  process.exitCode = 1;
});
