#!/usr/bin/env node
// Trusted local CLI for visualize.session/1 records. Executes no lesson code.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import { MAX_SESSION_BYTES } from "../src/contracts/session.mjs";
import { createCatalog } from "../src/sdk/catalog.mjs";
import {
  bindSession, catalogForArtifact, createSession, editSession,
  inspectSessionImpact, undoSession,
} from "../src/sdk/session.mjs";

const USAGE = [
  "node scripts/session.mjs create --lesson <id|file.html> [--include-dist] [--step N] [--variant V]",
  "  [--mode interactive|studio] [--muted] [--theme light|dark] [--param k=v ...]",
  "  [--baseline-label TEXT] [--baseline-variant V] [--baseline-param k=v ...] [--focus ID] [--out new.json]",
  "node scripts/session.mjs bind <session.json> --lesson <id|file.html> [--include-dist] [--out new.json]",
  "node scripts/session.mjs edit <session.json> --op <op> --json <patch> [--lesson <id|file.html>] [--include-dist] [--dry-run] [--out new.json]",
  "node scripts/session.mjs undo|redo <session.json> [--lesson <id|file.html>] [--include-dist] [--out new.json]",
  "node scripts/session.mjs inspect <session.json> [--lesson <id|file.html>] [--include-dist]",
].join("\n");

function readBounded(path, limit) {
  const stat = statSync(path);
  if (!stat.isFile() || !stat.size || stat.size > limit) {
    throw new Error("Expected a regular file up to " + limit + " bytes.");
  }
  return readFileSync(path);
}

function readJson(path) {
  const raw = readBounded(path, MAX_SESSION_BYTES + 16 * 1024);
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); }
  catch { throw new Error("Expected a UTF-8 JSON session file."); }
}

function parseParams(list) {
  if (!list?.length) return undefined;
  const out = {};
  for (const item of list) {
    const eq = item.indexOf("=");
    if (eq <= 0) throw new Error("Expected --param key=number.");
    const key = item.slice(0, eq);
    const val = Number(item.slice(eq + 1));
    if (!Number.isFinite(val)) throw new Error("Control value for " + key + " must be a finite number.");
    out[key] = val;
  }
  return out;
}

function resolveCatalog(lessonArg, includeDist) {
  if (lessonArg && lessonArg.endsWith(".html")) {
    const bytes = readBounded(lessonArg, 25 * 1024 * 1024);
    const cat = catalogForArtifact(bytes, { filePath: basename(lessonArg) });
    return { catalog: cat, lessonId: cat.list().lessons[0].id };
  }
  const catalog = createCatalog({ includeDist: Boolean(includeDist) });
  return { catalog, lessonId: lessonArg };
}

function writeOut(outPath, session) {
  if (!outPath) return;
  if (!outPath.endsWith(".json")) throw new Error("Session --out path must end in .json.");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(session, null, 2) + "\n", { flag: "wx", mode: 0o600 });
}

function main() {
  const str = { type: "string" };
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      lesson: str, "include-dist": { type: "boolean" },
      step: str, variant: str, mode: str, muted: { type: "boolean" }, theme: str,
      param: { ...str, multiple: true },
      "baseline-label": str, "baseline-variant": str, "baseline-param": { ...str, multiple: true },
      focus: str, op: str, json: str, "dry-run": { type: "boolean" }, out: str,
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || !positionals.length) return console.log(USAGE);
  const [cmd, file] = positionals;
  const includeDist = values["include-dist"];

  if (cmd === "create") {
    if (!values.lesson) throw new Error("Specify --lesson <id|file.html>.");
    const { catalog, lessonId } = resolveCatalog(values.lesson, includeDist || values.lesson.startsWith("local:"));
    const step = values.step !== undefined ? Number(values.step) : undefined;
    const controls = parseParams(values.param);
    const bParams = parseParams(values["baseline-param"]);
    const hasBaseline = values["baseline-label"] !== undefined || values["baseline-variant"] !== undefined || bParams !== undefined;
    const baseline = hasBaseline ? {
      ...(values["baseline-label"] !== undefined ? { label: values["baseline-label"] } : {}),
      ...(values["baseline-variant"] !== undefined ? { variant: values["baseline-variant"] } : {}),
      ...(bParams !== undefined ? { params: bParams } : {}),
    } : null;
    const result = createSession(catalog, {
      lessonId, step, variant: values.variant, mode: values.mode,
      muted: values.muted ? true : undefined, theme: values.theme,
      controls, baseline, focusEntity: values.focus ?? null,
    });
    writeOut(values.out, result.session);
    return console.log(JSON.stringify(result, null, 2));
  }

  if (!file) throw new Error("Supply a session JSON file.\n" + USAGE);
  const session = readJson(file);
  const { catalog, lessonId } = resolveCatalog(
    values.lesson,
    includeDist || String(values.lesson ?? session.lessonId ?? "").startsWith("local:"),
  );

  if (cmd === "bind") {
    if (!values.lesson) throw new Error("Specify --lesson <id|file.html> to bind a session.");
    const result = bindSession(catalog, { session, lessonId });
    writeOut(values.out, result.session);
    return console.log(JSON.stringify(result, null, 2));
  }

  if (cmd === "edit") {
    if (!values.op) throw new Error("Specify --op <operation>.");
    let patch = {};
    if (values.json !== undefined) {
      try { patch = JSON.parse(values.json); }
      catch { throw new Error("Expected valid JSON for --json."); }
    }
    const result = editSession(catalog, {
      session,
      edit: { baseRevision: session.revision, op: values.op, ...patch },
      dryRun: Boolean(values["dry-run"]),
    });
    if (!values["dry-run"]) writeOut(values.out, result.session);
    return console.log(JSON.stringify(result, null, 2));
  }

  if (cmd === "undo" || cmd === "redo") {
    const result = undoSession(catalog, { session, baseRevision: session.revision, direction: cmd });
    writeOut(values.out, result.session);
    return console.log(JSON.stringify(result, null, 2));
  }

  if (cmd === "inspect") {
    const result = inspectSessionImpact(catalog, { session });
    return console.log(JSON.stringify(result, null, 2));
  }

  throw new Error("Unknown command " + cmd + ".\n" + USAGE);
}

try {
  main();
} catch (err) {
  console.error("session: " + (err.code === "EEXIST" ? "Output exists. Choose a new .json path." : err.message));
  process.exitCode = 1;
}
