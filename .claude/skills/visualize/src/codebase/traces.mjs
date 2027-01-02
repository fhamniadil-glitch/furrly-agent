// Revision-bound runtime execution trace overlay (visualize.trace/1).
// Separates observed runtime spans from static possibilities without running target code.
import { sha256 } from "./git.mjs";
import { sides, unit } from "./browse.mjs";

export const TRACE_SCHEMA = "visualize.trace/1";
const MAX_SPANS = 512;

function label(value, max, field) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\p{Cc}\p{Cf}]/u.test(value)) {
    throw new Error("Invalid " + field + " in trace manifest.");
  }
  return value.trim();
}

function exact(obj, allowed) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj) ||
      Object.keys(obj).some(k => !allowed.includes(k))) {
    throw new Error("Unexpected fields in trace manifest.");
  }
}

export function normalizeTrace(graph, raw, rawBytes = null) {
  if (!raw) return null;
  exact(raw, ["schema", "commit", "scenario", "observedAt", "redaction", "spans"]);
  if (raw.schema !== TRACE_SCHEMA) throw new Error("Expected trace schema " + TRACE_SCHEMA + ".");
  const side = graph.head.commit === raw.commit ? "head" : graph.base.commit === raw.commit ? "base" : null;
  if (!side) throw new Error("Trace commit must match full base or head commit ID.");
  const scenario = label(raw.scenario, 120, "scenario");
  const observedAt = raw.observedAt !== undefined ? label(raw.observedAt, 64, "observedAt") : null;
  const redaction = raw.redaction !== undefined ? label(raw.redaction, 200, "redaction") : null;
  if (!Array.isArray(raw.spans) || !raw.spans.length || raw.spans.length > MAX_SPANS) {
    throw new Error("Trace requires 1 to " + MAX_SPANS + " spans.");
  }

  const files = new Map(graph.files.map(f => [f.path, f]));
  const observedFiles = {};
  const observedSymbols = {};
  const observedEdges = {};
  let matchedSpans = 0;
  let unmatchedSpans = 0;
  const unmatchedFiles = new Set();

  const spans = raw.spans.map(sp => {
    exact(sp, ["file", "symbol", "line", "callerFile", "callerSymbol", "count", "durationMs", "status"]);
    const file = label(sp.file, 512, "span.file");
    const symbol = sp.symbol !== undefined ? label(sp.symbol, 128, "span.symbol") : null;
    const callerFile = sp.callerFile !== undefined ? label(sp.callerFile, 512, "span.callerFile") : null;
    const callerSymbol = sp.callerSymbol !== undefined ? label(sp.callerSymbol, 128, "span.callerSymbol") : null;
    const count = sp.count === undefined ? 1 : sp.count;
    if (!Number.isSafeInteger(count) || count < 1 || count > 1_000_000_000) {
      throw new Error("Trace span count must be a positive integer.");
    }
    const line = sp.line === undefined ? null : sp.line;
    if (line !== null && (!Number.isSafeInteger(line) || line < 1)) throw new Error("Invalid trace span line.");
    const durationMs = sp.durationMs === undefined ? null : sp.durationMs;
    if (durationMs !== null && (!Number.isFinite(durationMs) || durationMs < 0)) {
      throw new Error("Invalid trace span durationMs.");
    }
    const status = sp.status ?? "ok";
    if (status !== "ok" && status !== "error") throw new Error("Trace span status must be ok or error.");

    const fileRec = files.get(file);
    const data = fileRec ? unit(graph, fileRec, side) : null;
    const matched = Boolean(data);
    const symbolMatched = Boolean(matched && symbol && data.symbols.some(s => s.name === symbol));
    if (matched) {
      matchedSpans++;
      const cur = observedFiles[file] ?? { count: 0, errors: 0 };
      cur.count += count;
      if (status === "error") cur.errors += count;
      observedFiles[file] = cur;
      if (symbol) {
        const sKey = file + "::" + symbol;
        const sc = observedSymbols[sKey] ?? { count: 0, errors: 0, matched: symbolMatched };
        sc.count += count;
        if (status === "error") sc.errors += count;
        observedSymbols[sKey] = sc;
      }
      if (callerFile && files.has(callerFile) && unit(graph, files.get(callerFile), side)) {
        const eKey = callerFile + "->" + file;
        const ec = observedEdges[eKey] ?? { from: callerFile, to: file, count: 0, errors: 0 };
        ec.count += count;
        if (status === "error") ec.errors += count;
        observedEdges[eKey] = ec;
      }
    } else {
      unmatchedSpans++;
      unmatchedFiles.add(file);
    }
    return { file, symbol, line, callerFile, callerSymbol, count, durationMs, status, matched, symbolMatched };
  });

  const digest = sha256(Buffer.isBuffer(rawBytes) ? rawBytes : JSON.stringify(raw));
  return {
    schema: TRACE_SCHEMA,
    side,
    commit: raw.commit,
    scenario,
    observedAt,
    redaction,
    sha256: digest,
    matchedSpans,
    unmatchedSpans,
    unmatchedFiles: [...unmatchedFiles].sort().slice(0, 32),
    observedFiles,
    observedSymbols,
    observedEdges: Object.values(observedEdges).sort((a, b) => b.count - a.count || a.from.localeCompare(b.from)),
    spans,
  };
}
