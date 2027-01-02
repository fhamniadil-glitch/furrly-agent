// Read committed objects only. Never check out, import or build the target.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { TextDecoder } from "node:util";

export const sha256 = data => createHash("sha256").update(data).digest("hex");
export const limits = Object.freeze({ fileBytes: 512 * 1024, totalBytes: 24 * 1024 * 1024, filesPerTree: 1800 });
const oidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const extensions = /\.(?:[cm]?[jt]s|[jt]sx|py)$/i;
const skipFolder = /^(?:node_modules|bower_components|vendor|third_party|dist|out|build|coverage|generated|target|__generated__|__pycache__|venv|secrets?|credentials?|keys?)$/i;
const skipFile = /(?:^|[._-])(?:secrets?|credentials?|passwords?|private[-_]?key|tokens?|env|generated|min|bundle)(?:[._-]|$)/i;
const invisible = /[\p{Cc}\p{Cf}]/u;
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function runner(repo) {
  const directory = resolve(repo);
  return (args, input, maxBuffer = 12 * 1024 * 1024) => {
    try {
      return execFileSync("git", [
        "--no-pager", "--no-replace-objects", "-C", directory,
        "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", ...args,
      ], {
        input, maxBuffer, timeout: 20000, killSignal: "SIGKILL",
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LC_ALL: "C",
          GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
          GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "",
          GIT_OPTIONAL_LOCKS: "0",
        },
      });
    } catch (error) {
      throw new Error("Cannot read local Git " + args[0] +
        ". Check the repository, local revisions, available objects and scan limits (" +
        (error.code || error.status || "failed") + ").");
    }
  };
}

function revision(run, ref) {
  if (typeof ref !== "string" || !/^[a-zA-Z0-9_][\w./^~-]{0,240}$/.test(ref) || ref.includes("..")) {
    throw new Error("Use a local commit, tag or branch name for each revision.");
  }
  const sha = run(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]).toString().trim();
  if (!oidPattern.test(sha)) throw new Error("A local commit is required.");
  return sha;
}

function exclusion(path, mode, size, scope) {
  if (scope && !path.startsWith(scope + "/")) return "outsideScope";
  if (!/^100(?:644|755)$/.test(mode)) return "linkOrSubmodule";
  if (path.length > 512 || invisible.test(path) || path.includes("\\")) return "unsupportedName";
  const parts = path.split("/");
  const file = parts.pop();
  if (!extensions.test(file)) return "otherLanguageOrAsset";
  if (parts.some(p => p.startsWith(".") || skipFolder.test(p)) ||
      file.startsWith(".") || skipFile.test(file)) return "excluded";
  if (size > limits.fileBytes) return "oversize";
}

const configName = /^(?:tsconfig|jsconfig|package)\.json$/i;
const MAX_CONFIG_FILES = 64;
const MAX_CONFIG_BYTES = 64 * 1024;

function isConfigManifest(path, mode, size) {
  if (!/^100(?:644|755)$/.test(mode) || !size || size > MAX_CONFIG_BYTES) return false;
  if (path.length > 512 || invisible.test(path) || path.includes("\\")) return false;
  const parts = path.split("/");
  const file = parts.pop();
  if (!configName.test(file)) return false;
  return !parts.some(p => p.startsWith(".") || skipFolder.test(p));
}

function tree(run, commit, scope) {
  const counts = {};
  const files = new Map();
  const configs = new Map();
  const unavailable = new Set();
  const omit = reason => { counts[reason] = (counts[reason] || 0) + 1; };
  // mode/type/object id/size then TAB and the unquoted raw filename.
  const bytes = run(["ls-tree", "-rlz", "--full-tree", commit]);
  let start = 0;
  while (start < bytes.length) {
    const end = bytes.indexOf(0, start);
    const tab = bytes.indexOf(9, start);
    if (end < 0 || tab < 0 || tab >= end) throw new Error("Incomplete Git tree.");
    const [mode, , oid, length] = bytes.toString("ascii", start, tab).trim().split(/\s+/);
    let path;
    try { path = decoder.decode(bytes.subarray(tab + 1, end)); }
    catch { omit("unsupportedName"); }
    start = end + 1;
    if (!path) continue;
    const size = Number(length);
    if (configs.size < MAX_CONFIG_FILES && isConfigManifest(path, mode, size) && oidPattern.test(oid)) {
      configs.set(path, { oid, size });
    }
    const reason = exclusion(path, mode, size, scope);
    if (reason) {
      omit(reason);
      if (reason === "oversize" || reason === "linkOrSubmodule") unavailable.add(path);
      continue;
    }
    if (!oidPattern.test(oid) || !Number.isSafeInteger(size) || size < 0) throw new Error("Missing local blob.");
    files.set(path, { oid, size });
    if (files.size > limits.filesPerTree) throw new Error("Too many code files. Narrow the comparison with --scope.");
  }
  return { commit, files, configs, counts, omit, unavailable };
}

function readBlobs(run, wanted) {
  const blobs = new Map();
  if (!wanted.size) return blobs;
  let total = 0;
  for (const bytes of wanted.values()) total += bytes;
  if (total > limits.totalBytes) throw new Error("Code exceeds 24 MiB. Narrow the comparison with --scope.");
  const batch = run(["cat-file", "--batch"], [...wanted.keys()].join("\n") + "\n", total + wanted.size * 100);
  let offset = 0;
  for (const [oid, size] of wanted) {
    const header = oid + " blob " + size + "\n";
    if (batch.toString("ascii", offset, offset + header.length) !== header) throw new Error("Unexpected Git blob header.");
    offset += header.length;
    const content = batch.subarray(offset, offset + size);
    offset += size;
    if (batch[offset++] !== 10) throw new Error("Incomplete Git blob.");
    if (content.includes(0)) continue;
    let text;
    try { text = decoder.decode(content); } catch { continue; }
    if (text.startsWith("version https://git-lfs.github.com/spec/v1\n")) continue;
    blobs.set(oid, { text, sha256: sha256(content) });
  }
  return blobs;
}

export function snapshots({ repo = ".", base, head, scope = "" }) {
  if (typeof scope !== "string" || (scope && (invisible.test(scope) || scope.includes("\\") ||
      scope.split("/").some(p => !p || p.startsWith("."))))) throw new Error("Use a relative directory for --scope.");
  const run = runner(repo);
  // Git walks up parent directories by default. An explicit child folder must
  // never expand silently to its entire enclosing repository.
  if (run(["rev-parse", "--show-prefix"]).toString() !== "\n") {
    throw new Error("Use the repository root for --repo and an optional relative directory for --scope.");
  }
  const before = tree(run, revision(run, base), scope);
  const after = tree(run, revision(run, head), scope);
  // Ignore unrelated manifests when neither tree has source in scope.
  // The check also runs after filtering binary files and pointers.
  function requireSource() {
    if (!before.files.size && !after.files.size) throw new Error("No supported JS/TS/Python files in these trees and scope.");
  }
  requireSource();
  const needed = new Map();
  for (const side of [before, after]) {
    for (const { oid, size } of side.files.values()) needed.set(oid, size);
    for (const { oid, size } of side.configs.values()) needed.set(oid, size);
  }
  const blobs = readBlobs(run, needed);
  for (const side of [before, after]) {
    for (const [path, file] of side.files) {
      if (!blobs.has(file.oid)) {
        side.files.delete(path);
        side.unavailable.add(path);
        side.omit("binaryOrPointer");
      }
    }
    side.configTexts = [...side.configs.entries()]
      .filter(([, cfg]) => blobs.has(cfg.oid))
      .map(([path, cfg]) => ({ path, text: blobs.get(cfg.oid).text }));
  }
  requireSource();
  return { before, after, blobs };
}
