import { sha256 } from "./git.mjs";
import { buildArchitectureMap } from "./architecture.mjs";
import { changed, defaultFocus, dependencyChanges, indexGraph, pathsToSymbol, possibleImpact,
  sides, symbolChanges, unit } from "./browse.mjs";
import { normalizeTrace } from "./traces.mjs";

function label(value, limit) {
  if (typeof value !== "string" || !value.trim() || value.length > limit || /[\p{Cc}\p{Cf}]/u.test(value)) {
    throw new Error("Expected a nonempty, single-line label up to " + limit + " characters.");
  }
  return value.trim();
}

function fields(input, allowed) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(k => !allowed.includes(k))) throw new Error("Unexpected fields in the observation manifest.");
}

function bounded(list, max, min = 0) {
  if (!Array.isArray(list) || list.length > max || list.length < min) {
    throw new Error("Expected " + min + " to " + max + " entries in the observation manifest.");
  }
  return list;
}

function observationsFor(graph, manifest, logs) {
  if (!manifest && logs.length === 0) return { scenarios: [], notes: [] };
  fields(manifest, ["base", "head", "notes", "scenarios"]);
  if (sides.some(side => manifest[side] !== graph[side].commit)) {
    throw new Error("Observation revisions must match both full commit IDs.");
  }
  const files = new Map(graph.files.map(f => [f.path, f]));
  const hashes = new Set(bounded(logs, 64).map(log => {
    if (!Buffer.isBuffer(log) || !log.length || log.length > 2 * 1024 * 1024) {
      throw new Error("Each observation log must contain 1 byte to 2 MiB.");
    }
    return sha256(log);
  }));
  const used = new Set();
  const seen = new Set();
  const entryLabels = new Map();
  const scenarios = bounded(manifest.scenarios ?? [], 12).map(scenario => {
    fields(scenario, ["input", "entries"]);
    const input = label(scenario.input, 100);
    if (seen.has(input)) throw new Error("Duplicate scenario.");
    seen.add(input);
    const paths = new Set();
    const entries = bounded(scenario.entries, 8, 1).map(entry => {
      fields(entry, ["path", "label", "base", "head"]);
      if (!files.has(entry.path) || paths.has(entry.path)) throw new Error("Unknown or duplicate entry path.");
      paths.add(entry.path);
      const row = { path: entry.path, label: label(entry.label, 46) };
      if ((entryLabels.has(row.path) && entryLabels.get(row.path) !== row.label) ||
          [...entryLabels].some(([p, l]) => p !== row.path && l === row.label)) {
        throw new Error("Keep entry labels unique and consistent across scenarios.");
      }
      entryLabels.set(row.path, row.label);
      for (const side of sides) {
        const obs = entry[side];
        if (obs === undefined) continue;
        fields(obs, ["outcome", "sha256"]);
        if (!unit(graph, files.get(row.path), side)) throw new Error("The recorded entry must exist at that revision.");
        if (!["pass", "fail"].includes(obs.outcome)) throw new Error("Use pass or fail. Omit an unobserved result.");
        if (!hashes.has(obs.sha256)) throw new Error("A recorded result has no matching --log SHA-256.");
        used.add(obs.sha256);
        row[side] = { outcome: obs.outcome, sha256: obs.sha256 };
      }
      return row;
    });
    return { input, entries };
  });
  if (hashes.size !== used.size) throw new Error("A supplied log has no matching observation.");
  const notes = bounded(manifest.notes ?? [], 24).map(note => {
    fields(note, ["side", "path", "line", "text"]);
    const { path, side, line } = note;
    const file = sides.includes(side) && unit(graph, files.get(path), side);
    if (!file || !Number.isSafeInteger(line) || line < 1 || line > file.lines) throw new Error("Invalid note location.");
    return { path, side, line, text: label(note.text, 320) };
  });
  return { scenarios, notes };
}

export async function prepareCodeReview({ repo, base, head, scope, focus, symbol,
  question, observations, logs = [], trace = null, traceBytes = null } = {}) {
  // Lazy by design. Conventional lessons and the gallery never need the parser.
  const { analyzeCodebase } = await import("./graph.mjs");
  const singleRevision = base === undefined;
  const graph = analyzeCodebase({ repo, base: singleRevision ? head : base, head, scope });
  const mode = singleRevision || graph.base.commit === graph.head.commit ? "architecture" : "diff";
  const resolvedQuestion = question ?? (mode === "architecture"
    ? "How are the subsystems and modules structured?"
    : "Which paths might this change affect?");
  if (symbol !== undefined && !focus) throw new Error("Specify --focus with --symbol.");
  const selection = focus === undefined ? defaultFocus(graph) : { path: focus, symbol: symbol ?? null };
  const file = graph.files.find(f => f.path === selection.path);
  if (!file) throw new Error("Focus must be a supported repository-relative code path in this comparison.");
  if (selection.symbol !== null && !symbolChanges(graph, file).some(s => s.name === selection.symbol)) {
    throw new Error("No top-level declaration with that name in the focused file.");
  }
  const normalizedTrace = normalizeTrace(graph, trace, traceBytes);
  const review = {
    schema: "visualize.code-review/1",
    ...(mode === "architecture" ? { mode } : {}),
    graph,
    question: label(resolvedQuestion, 140),
    focus: selection,
    observations: observationsFor(graph, observations, logs),
    ...(normalizedTrace ? { trace: normalizedTrace } : {}),
  };
  return { ...review, sha256: sha256(JSON.stringify(review)) };
}

const location = site => site.path + ":" + site.line;
const chain = sites => sites.map(s => location(s) + " → " + s.name).join(" · ");

export function reviewOutline(report) {
  const { graph, focus, question, observations } = report;
  const file = graph.files.find(f => f.path === focus.path);
  const changes = graph.files.filter(changed);
  const lines = [
    question, "", "Committed source comparison · working tree excluded",
    "Base " + graph.base.commit, "Head " + graph.head.commit,
    "TypeScript " + graph.parser.version + " · " + graph.files.length + " included paths · " +
      changes.length + " changed or newly resolved", "Report SHA-256 " + report.sha256,
    "", "FOCUS   " + focus.path + (focus.symbol ? " · " + focus.symbol : ""),
  ];
  for (const item of symbolChanges(graph, file).filter(s => changed(s) || s.name === focus.symbol)) {
    const refs = sides.map(side => item[side].map(s => s.line + "–" + s.end).join(", ") || "—");
    lines.push("  " + item.change + "  " + item.name + "   " + refs.join(" → "));
  }
  for (const item of dependencyChanges(graph, file) ?? []) {
    lines.push("  " + item.change + "  " + item.form + " at " + item.line + " → " + item.target + " (" + item.resolution + ")");
  }
  for (const side of sides) {
    const idx = indexGraph(graph, side);
    const { literal, candidate, alias = 0, unknown, external, errors } = idx.counts;
    const impact = possibleImpact(idx, file.path);
    const tests = [...impact.keys()].filter(p => idx.files.get(p).test);
    lines.push("", side.toUpperCase() + "   " + literal + " literal links · " + candidate + " candidates · " +
      (alias ? alias + " aliases · " : "") + unknown + " unresolved · " + external + " external or alias · " + errors + " parse failures",
    "  Omitted files " + JSON.stringify(graph[side].omitted));
    if (!unit(graph, file, side)) { lines.push("  Focus absent or excluded."); continue; }
    lines.push("  Possible upstream files " + impact.size + " · potential test files " + tests.length);
    for (const path of tests.slice(0, 10)) lines.push("    " + path);
    if (tests.length > 10) lines.push("    +" + (tests.length - 10) + " more");
    if (focus.symbol) {
      const paths = pathsToSymbol(idx, file.path, focus.symbol);
      lines.push("  Static call paths to " + focus.symbol + " (" + paths.size + "). Execution unknown.");
      for (const sites of [...paths.values()].slice(0, 16)) lines.push("    " + chain(sites));
      if (paths.size > 16) lines.push("    +" + (paths.size - 16) + " more");
    }
  }
  lines.push("", "RECORDED OUTCOMES   Log hashes identify bytes. The author supplies the labels.");
  if (!observations.scenarios.length) lines.push("  No observations attached. No execution inferred.");
  for (const s of observations.scenarios) {
    lines.push(s.input);
    for (const e of s.entries) {
      lines.push("  " + e.label + " · " + e.path + "   " + sides.map(side => e[side]?.outcome ?? "unobserved").join(" → "));
      for (const side of sides) if (e[side]) lines.push("    " + side + " log  " + e[side].sha256);
    }
  }
  for (const note of observations.notes) lines.push("Author note · " + note.side + " " + location(note) + "   " + note.text);
  const arch = buildArchitectureMap(indexGraph(graph, "head"));
  lines.push("", "SUBSYSTEMS (directory-grouped · " + arch.subsystems.length + " groups · " + arch.cycles.length + " cycle(s))");
  for (const s of arch.subsystems.slice(0, 12)) {
    lines.push("  " + s.id + " · " + s.files.length + " files · in " + s.incomingCount + " · out " + s.outgoingCount + (s.inCycle ? " · cycle" : ""));
  }
  if (report.trace) {
    const tr = report.trace;
    lines.push("", "RUNTIME TRACE   " + tr.scenario + " · " + tr.side + " · SHA-256 " + tr.sha256);
    lines.push("  Matched spans " + tr.matchedSpans + " · unmatched " + tr.unmatchedSpans + " · Observed only for this scenario; unobserved paths remain unknown.");
    for (const e of tr.observedEdges.slice(0, 12)) {
      lines.push("  " + e.from + " → " + e.to + " · " + e.count + "x" + (e.errors ? " (" + e.errors + " error)" : ""));
    }
  }
  lines.push("", "CHANGED PATHS");
  for (const f of changes) lines.push("  " + (f.resolutionChanged ? "resolution changed" : f.change) + "  " + f.path);
  lines.push("", "Exports include relative paths, symbol names, lines, hashes and any supplied labels and notes.",
    "Source bodies, raw logs, working changes, runtime traces and approvals are excluded.");
  return lines.join("\n") + "\n";
}
