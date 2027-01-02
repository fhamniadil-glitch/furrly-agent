import { posix } from "node:path";
import { buildAliasTable, resolveAliasCandidates } from "./aliases.mjs";
import { limits, snapshots, sha256 } from "./git.mjs";
import { extractPython, pythonParserInfo, resolvePythonTarget } from "./python.mjs";
import { parseKey, parseSnapshots, parserVersion } from "./syntax.mjs";

const extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const substitutes = { ".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };

function matchInTree(target, side) {
  if (side.files.has(target)) return { target, exact: true };
  if (side.unavailable.has(target)) return { excluded: true };
  const suffix = posix.extname(target);
  const options = suffix
    ? (substitutes[suffix] ?? []).map(ext => target.slice(0, -suffix.length) + ext)
    : extensions.flatMap(ext => [target + ext, posix.join(target, "index" + ext)]);
  const hits = options.filter(p => side.files.has(p) || side.unavailable.has(p));
  if (hits.length > 1) return { ambiguous: true };
  if (!hits.length) return null;
  if (!side.files.has(hits[0])) return { excluded: true };
  return { target: hits[0], exact: false };
}

function resolveTarget(path, spec, side, aliasTable) {
  if (spec === null) return { resolution: "computed" };
  if (spec.startsWith("node:")) return { resolution: "builtin" };
  if (!/^\.{1,2}\//.test(spec)) {
    const candidates = resolveAliasCandidates(spec, aliasTable);
    if (candidates.length) {
      const matched = new Map();
      let sawAmbiguous = false;
      let sawExcluded = false;
      for (const { candidate, source } of candidates) {
        const hit = matchInTree(candidate, side);
        if (!hit) continue;
        if (hit.ambiguous) sawAmbiguous = true;
        else if (hit.excluded) sawExcluded = true;
        else if (!matched.has(hit.target)) matched.set(hit.target, source);
      }
      if (matched.size > 1 || sawAmbiguous) return { resolution: "ambiguous" };
      if (matched.size === 1) {
        const [[target, aliasSource]] = matched.entries();
        return { target, resolution: "alias", aliasSource };
      }
      if (sawExcluded) return { resolution: "excluded" };
    }
    return { resolution: "package-or-alias" };
  }
  if (/[?#\\\p{Cc}\p{Cf}%]/u.test(spec)) return { resolution: "unsupported" };
  const target = posix.join(posix.dirname(path), spec);
  if (target === ".." || target.startsWith("../")) return { resolution: "outside-root" };
  const hit = matchInTree(target, side);
  if (!hit) return { resolution: "unresolved" };
  if (hit.ambiguous) return { resolution: "ambiguous" };
  if (hit.excluded) return { resolution: "excluded" };
  return { target: hit.target, resolution: hit.exact ? "literal" : "candidate" };
}

function summarize(side) {
  return { commit: side.commit, included: side.files.size, omitted: side.counts };
}

function changeKind(path, before, after) {
  if (before.unavailable.has(path) || after.unavailable.has(path)) return "unavailable";
  if (!before.files.has(path)) return "added";
  if (!after.files.has(path)) return "removed";
  return before.files.get(path).oid === after.files.get(path).oid ? "unchanged" : "modified";
}

function pairMoves(files, units) {
  const byHash = new Map();
  for (const f of files) {
    if (f.change !== "added" && f.change !== "removed") continue;
    const hash = units[f.base ?? f.head].sha256;
    if (!byHash.has(hash)) byHash.set(hash, []);
    byHash.get(hash).push(f);
  }
  for (const group of byHash.values()) {
    if (group.length !== 2 || group[0].change === group[1].change) continue;
    group[0].possibleMove = group[1].path;
    group[1].possibleMove = group[0].path;
  }
}

// File paths identify modules. A unit is the parsed content *and* the local
// resolution for one path in one tree. Adding a second candidate can change an
// unchanged import. Always resolve both sides before sharing a unit.
export function analyzeCodebase(options = {}) {
  const input = snapshots(options);
  const { before, after, blobs } = input;
  const parsed = parseSnapshots(input);
  const pyCache = new Map();
  let hasPython = false;
  const aliases = new Map([
    [before, buildAliasTable(before.configTexts)],
    [after, buildAliasTable(after.configTexts)],
  ]);
  const units = [];
  function read(path, side, reuse) {
    const file = side.files.get(path);
    if (!file) return null;
    const isPy = /\.py$/i.test(path);
    let extracted;
    if (isPy) {
      hasPython = true;
      if (!pyCache.has(file.oid)) pyCache.set(file.oid, extractPython(blobs.get(file.oid).text));
      extracted = pyCache.get(file.oid);
    } else {
      extracted = parsed.get(parseKey(path, file));
    }
    const { symbols, diagnostics, refs } = extracted;
    const aliasTable = aliases.get(side);
    const references = refs.map(({ spec, ...other }) => ({
      ...other,
      ...(isPy ? resolvePythonTarget(path, spec, other.bindings, side) : resolveTarget(path, spec, side, aliasTable)),
    }));
    if (reuse != null && units[reuse].oid === file.oid &&
        JSON.stringify(units[reuse].references) === JSON.stringify(references)) return reuse;
    const unit = {
      oid: file.oid, sha256: blobs.get(file.oid).sha256, bytes: file.size,
      lines: 1 + (blobs.get(file.oid).text.match(/\r\n|[\r\n\u2028\u2029]/g)?.length ?? 0),
      ...(isPy ? { language: "python" } : {}),
      symbols, references, diagnostics,
    };
    return units.push(unit) - 1;
  }
  const paths = new Set([...before.files.keys(), ...after.files.keys()]);
  const files = [...paths].sort().map(path => {
    const base = read(path, before);
    const head = read(path, after, base);
    const change = changeKind(path, before, after);
    return {
      path, base, head, change,
      test: /(?:^|\/)(?:__tests__|tests?|spec)\//i.test(path) || /[._-](?:test|spec)\.[^.]+$/i.test(path) || /(?:^|\/)test_[^/]+\.py$/i.test(path),
      ...(change === "unchanged" && base !== head ? { resolutionChanged: true } : {}),
    };
  });
  pairMoves(files, units);
  const data = {
    schema: "visualize.codebase/1", parser: { name: "typescript", version: parserVersion },
    ...(hasPython ? { parsers: [{ name: "typescript", version: parserVersion }, pythonParserInfo] } : {}),
    scope: options.scope || "", worktree: "excluded", limits,
    base: summarize(before), head: summarize(after), files, units,
  };
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json) > 32 * 1024 * 1024) throw new Error("Graph exceeds 32 MiB. Narrow the comparison with --scope.");
  return { ...data, sha256: sha256(json) };
}
