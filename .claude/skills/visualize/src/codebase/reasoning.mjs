// Pure zero-Node-dependency interactive visual reasoning, failure lab, and portable session
// controller for the Codebase Visualizer (Milestone 5.0).
// Works identically in Node (SDK/CLI/tests) and offline browser bundles.
import { changed, possibleImpact, symbolChanges, unit } from "./browse.mjs";
import { buildArchitectureMap, subsystemOf } from "./architecture.mjs";

export const CODEBASE_SESSION_SCHEMA = "visualize.codebase-session/1";
export const HASH_PREFIX = "#v5s=";
const MAX_HISTORY = 32;
const MAX_NOTES = 24;
const ALLOWED_AUTHORS = new Set(["user", "agent", "shared-link"]);

function validateNoteItem(note, report, { forceAuthor = null } = {}) {
  if (!note || typeof note !== "object" || Array.isArray(note)) {
    throw new Error("Invalid session note entry.");
  }
  const id = typeof note.id === "string" && /^[a-z0-9_-]{1,32}$/i.test(note.id) ? note.id : null;
  if (!id) throw new Error("Invalid session note id.");
  const target = typeof note.target === "string" && report.graph.files.some(f => f.path === note.target) ? note.target : null;
  if (!target) throw new Error("Session note target does not exist in this report: " + String(note.target));
  const rawText = typeof note.text === "string" ? note.text.trim() : "";
  if (!rawText || rawText.length > 280 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(rawText)) {
    throw new Error("Session note text must be 1..280 clean characters.");
  }
  const author = forceAuthor ?? (ALLOWED_AUTHORS.has(note.author) ? note.author : null);
  if (!author) throw new Error("Invalid session note author: " + String(note.author));
  return { id, target, text: rawText, author };
}

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(b64) {
  const norm = b64.replaceAll("-", "+").replaceAll("_", "/");
  const pad = norm.length % 4 ? "=".repeat(4 - (norm.length % 4)) : "";
  const bin = atob(norm + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function snapshot(s) {
  return {
    focus: { path: s.focus.path, symbol: s.focus.symbol ?? null },
    side: s.side,
    view: s.view,
    panel: s.panel,
    selected: s.selected ?? null,
    types: Boolean(s.types),
    faultTarget: s.faultTarget ?? null,
    notes: s.notes.map(n => ({ ...n })),
  };
}

export function createCodebaseSession(report, initial = {}) {
  const defaultFocus = initial.focus ?? report.focus;
  const isArch = report.mode === "architecture";
  return {
    schema: CODEBASE_SESSION_SCHEMA,
    reportSha256: report.sha256,
    headCommit: report.graph.head.commit,
    baseCommit: report.graph.base.commit,
    revision: 0,
    focus: { path: defaultFocus.path, symbol: defaultFocus.symbol ?? null },
    side: initial.side === "base" ? "base" : "head",
    view: ["calls", "imports", "architecture"].includes(initial.view) ? initial.view : (isArch ? "architecture" : "calls"),
    panel: typeof initial.panel === "string" ? initial.panel : (report.trace ? "trace" : isArch ? "subsystems" : "changes"),
    selected: initial.selected ?? null,
    types: Boolean(initial.types),
    faultTarget: initial.faultTarget ?? null,
    notes: Array.isArray(initial.notes) ? initial.notes.slice(0, MAX_NOTES).map(n => ({ ...n })) : [],
    history: [],
    redoStack: [],
  };
}

function assertValidPath(report, filePath) {
  if (!report.graph.files.some(f => f.path === filePath)) {
    throw new Error("Unknown file path in report: " + String(filePath));
  }
}

export function applyCodebaseAction(session, report, action, { requireBaseRevision = false } = {}) {
  if (!action || typeof action !== "object") throw new Error("Action must be an object.");
  if (requireBaseRevision || action.baseRevision !== undefined) {
    if (!Number.isSafeInteger(action.baseRevision) || action.baseRevision !== session.revision) {
      throw new Error(`Codebase session revision mismatch (expected ${session.revision}).`);
    }
  }
  const prev = snapshot(session);
  const next = {
    ...session,
    focus: { ...session.focus },
    notes: session.notes.map(n => ({ ...n })),
    history: [...session.history.slice(-(MAX_HISTORY - 1)), prev],
    redoStack: [],
    revision: session.revision + 1,
  };

  if (action.op === "set_focus") {
    assertValidPath(report, action.path);
    next.focus = { path: action.path, symbol: action.symbol ?? null };
    if (action.side === "base" || action.side === "head") next.side = action.side;
    if (["calls", "imports", "architecture"].includes(action.view)) next.view = action.view;
    next.selected = null;
  } else if (action.op === "set_view") {
    if (!["calls", "imports", "architecture"].includes(action.view)) throw new Error("Invalid view: " + String(action.view));
    next.view = action.view;
    next.selected = null;
  } else if (action.op === "set_side") {
    if (action.side !== "base" && action.side !== "head") throw new Error("Invalid side: " + String(action.side));
    next.side = action.side;
  } else if (action.op === "set_selected") {
    next.selected = action.selected ?? null;
  } else if (action.op === "set_types") {
    next.types = Boolean(action.types);
  } else if (action.op === "simulate_fault") {
    assertValidPath(report, action.path);
    next.faultTarget = action.path;
  } else if (action.op === "clear_fault") {
    next.faultTarget = null;
  } else if (action.op === "add_note") {
    const text = String(action.text ?? "").trim();
    if (!text || text.length > 280) throw new Error("Note text must be 1..280 characters.");
    if (next.notes.length >= MAX_NOTES) throw new Error("Note limit reached.");
    const target = action.target ?? next.focus.path;
    next.notes.push({ id: `n${next.revision}`, target, text, author: action.author === "agent" ? "agent" : "user" });
  } else if (action.op === "remove_note") {
    next.notes = next.notes.filter(n => n.id !== action.id);
  } else {
    throw new Error("Unsupported codebase action: " + String(action.op));
  }

  return next;
}

export function undoCodebaseSession(session) {
  if (!session.history.length) return session;
  const prev = session.history[session.history.length - 1];
  return {
    ...session,
    ...prev,
    revision: session.revision + 1,
    history: session.history.slice(0, -1),
    redoStack: [...session.redoStack.slice(-(MAX_HISTORY - 1)), snapshot(session)],
  };
}

export function redoCodebaseSession(session) {
  if (!session.redoStack.length) return session;
  const restored = session.redoStack[session.redoStack.length - 1];
  return {
    ...session,
    ...restored,
    revision: session.revision + 1,
    history: [...session.history.slice(-(MAX_HISTORY - 1)), snapshot(session)],
    redoStack: session.redoStack.slice(0, -1),
  };
}

export function exportCodebaseSession(session) {
  return {
    schema: CODEBASE_SESSION_SCHEMA,
    reportSha256: session.reportSha256,
    headCommit: session.headCommit,
    baseCommit: session.baseCommit,
    revision: session.revision,
    focus: { ...session.focus },
    side: session.side,
    view: session.view,
    panel: session.panel,
    selected: session.selected,
    types: Boolean(session.types),
    faultTarget: session.faultTarget,
    notes: session.notes.map(n => ({ ...n })),
  };
}

export function importCodebaseSession(raw, report) {
  if (!raw || typeof raw !== "object" || raw.schema !== CODEBASE_SESSION_SCHEMA) {
    throw new Error("Expected a " + CODEBASE_SESSION_SCHEMA + " payload.");
  }
  if (raw.reportSha256 !== report.sha256) {
    throw new Error("Session report digest mismatch; this session belongs to a different revision or report.");
  }
  if (!raw.focus?.path || !report.graph.files.some(f => f.path === raw.focus.path)) {
    throw new Error("Session focus path does not exist in this report.");
  }
  if (raw.focus.symbol !== undefined && raw.focus.symbol !== null) {
    if (typeof raw.focus.symbol !== "string" || !raw.focus.symbol.trim() || raw.focus.symbol.length > 128 ||
        /[<>]|[\u0000-\u001f\u007f]/.test(raw.focus.symbol)) {
      throw new Error("Session focus symbol is invalid.");
    }
  }
  if (raw.selected !== undefined && raw.selected !== null) {
    if (typeof raw.selected !== "string" || !report.graph.files.some(f => f.path === raw.selected)) {
      throw new Error("Session selected path does not exist in this report.");
    }
  }
  if (raw.faultTarget && !report.graph.files.some(f => f.path === raw.faultTarget)) {
    throw new Error("Session faultTarget path does not exist in this report.");
  }
  if (raw.notes !== undefined && (!Array.isArray(raw.notes) || raw.notes.length > MAX_NOTES)) {
    throw new Error("Session notes must be an array of at most " + MAX_NOTES + " entries.");
  }
  const validNotes = (raw.notes ?? []).map(n => validateNoteItem(n, report));
  const base = createCodebaseSession(report, { ...raw, notes: validNotes });
  base.revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  return base;
}

export function encodeCodebaseSessionHash(session) {
  const compact = {
    s: session.reportSha256.slice(0, 16),
    r: session.revision,
    p: session.focus.path,
    y: session.focus.symbol ?? null,
    d: session.side,
    v: session.view,
    l: session.selected ?? null,
    t: session.types ? 1 : 0,
    f: session.faultTarget ?? null,
    n: session.notes.map(n => [n.id, n.target, n.text, n.author]),
  };
  return HASH_PREFIX + toBase64Url(JSON.stringify(compact));
}

export function decodeCodebaseSessionHash(hash, report) {
  if (typeof hash !== "string" || !hash.startsWith(HASH_PREFIX)) return null;
  let compact;
  try {
    compact = JSON.parse(fromBase64Url(hash.slice(HASH_PREFIX.length)));
  } catch {
    return null;
  }
  if (!compact || compact.s !== report.sha256.slice(0, 16)) return null;
  try {
    if (compact.n !== undefined && (!Array.isArray(compact.n) || compact.n.length > MAX_NOTES)) return null;
    // Notes carried in an untrusted URL link cannot claim agent authorship; mark as "shared-link".
    const linkNotes = (compact.n ?? []).map(tuple => {
      if (!Array.isArray(tuple) || tuple.length < 3) throw new Error("Malformed link note.");
      return validateNoteItem({ id: tuple[0], target: tuple[1], text: tuple[2], author: tuple[3] }, report, { forceAuthor: "shared-link" });
    });
    return importCodebaseSession({
      schema: CODEBASE_SESSION_SCHEMA,
      reportSha256: report.sha256,
      revision: Number.isSafeInteger(compact.r) ? compact.r : 0,
      focus: { path: compact.p, symbol: compact.y ?? null },
      side: compact.d,
      view: compact.v,
      selected: compact.l ?? null,
      types: Boolean(compact.t),
      faultTarget: compact.f ?? null,
      notes: linkNotes,
    }, report);
  } catch {
    return null;
  }
}

// Explicit rule-based failure simulation stopping cleanly at unknown boundaries.
export function simulateUnavailable(index, targetPath, { includeTypes = false, maxHops = 6 } = {}) {
  if (!index.files.has(targetPath)) throw new Error("Unknown file path: " + targetPath);
  const impact = possibleImpact(index, targetPath, includeTypes);
  const directlyAffected = [];
  const transitivelyAffected = [];
  const affectedMap = new Map();

  for (const [path, info] of impact.entries()) {
    if (info.distance > maxHops) continue;
    const entry = { path, distance: info.distance, via: info.next, line: info.line, candidate: info.candidate, typeOnly: info.typeOnly };
    affectedMap.set(path, entry);
    if (info.distance === 1) directlyAffected.push(entry);
    else transitivelyAffected.push(entry);
  }
  directlyAffected.sort((a, b) => a.path.localeCompare(b.path));
  transitivelyAffected.sort((a, b) => a.distance - b.distance || a.path.localeCompare(b.path));

  // Identify explicit unknown boundaries: files in the affected set (or target) with unresolved imports or diagnostics
  const unknownBoundary = [];
  for (const checkPath of [targetPath, ...affectedMap.keys()]) {
    const file = index.files.get(checkPath);
    const data = unit(index.graph, file, index.side);
    if (!data) continue;
    const unresolved = data.references.filter(r => !r.target && !["builtin", "package-or-alias"].includes(r.resolution));
    if (unresolved.length || data.diagnostics.length) {
      unknownBoundary.push({
        path: checkPath,
        unresolvedRefs: unresolved.map(r => ({ line: r.line, form: r.form, resolution: r.resolution })),
        diagnostics: data.diagnostics.length,
      });
    }
  }

  return {
    target: targetPath,
    side: index.side,
    includeTypes,
    maxHops,
    rule: "Static import propagation: direct and transitive local importers are marked potentially affected up to maxHops, stopping at unresolved/dynamic references.",
    directlyAffected,
    transitivelyAffected,
    affectedPaths: new Set(affectedMap.keys()),
    unknownBoundary,
    disclaimer: "Simulated static propagation under explicit rules only. Does not establish production failure or account for runtime fallbacks.",
  };
}

function matchFileMentions(graph, question) {
  const q = question.toLowerCase();
  const hits = [];
  for (const f of graph.files) {
    const p = f.path.toLowerCase();
    const base = p.split("/").pop();
    const stem = base.replace(/\.[^.]+$/, "");
    if (q.includes(p)) hits.push({ path: f.path, score: p.length + 100 });
    else if (base.length >= 4 && q.includes(base)) hits.push({ path: f.path, score: base.length + 20 });
    else if (stem.length >= 4 && new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(q)) {
      hits.push({ path: f.path, score: stem.length });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return [...new Set(hits.map(h => h.path))];
}

// Deterministic, grounded follow-up Q&A over any Codebase Visualizer report.
export function answerCodebaseQuestion(report, index, state, rawQuestion) {
  const question = String(rawQuestion ?? "").trim();
  if (!question) {
    return {
      intent: "empty",
      answer: "Ask which paths actually ran, inspect evidence behind an edge, simulate an unavailable file, or review assumptions and limits.",
      evidence: [],
      unknowns: [],
      suggestedAction: null,
    };
  }
  const q = question.toLowerCase();
  const tr = report.trace && report.trace.side === state.side ? report.trace : null;
  const mentions = matchFileMentions(report.graph, question);
  const focusPath = mentions[0] ?? state.focus.path;

  // 1. Execution / trace question: "Which paths actually ran?"
  if (/(which paths?|what|did\b.*)\s+(actually\s+)?(ran|run|execut|observ|trace|happen)/i.test(q) || /\b(trace|actually ran|observed paths?)\b/i.test(q)) {
    if (!tr) {
      return {
        intent: "runtime-trace",
        answer: `No runtime trace is attached for ${state.side} (${report.graph[state.side].commit.slice(0, 7)}). All ${report.graph.files.length} files and visible links come from static syntax analysis only; runtime execution is unknown.`,
        evidence: [
          { kind: "static-only", detail: `${index.counts.literal} literal, ${index.counts.candidate} candidate, ${index.counts.alias} alias imports across ${report.graph.files.length} files.` },
        ],
        unknowns: ["Runtime execution is missing — attach a revision-bound visualize.trace/1 file with --trace to verify executed paths."],
        suggestedAction: null,
      };
    }
    const obsFiles = Object.entries(tr.observedFiles).sort((a, b) => b[1].count - a[1].count);
    const obsEdges = tr.observedEdges;
    const edgeSummary = obsEdges.length
      ? obsEdges.slice(0, 6).map(e => `${e.from} -> ${e.to} (${e.count}x${e.errors ? `, ${e.errors} err` : ""})`).join("; ")
      : "none";
    const staticFileCount = report.graph.files.length;
    const unobservedCount = Math.max(0, staticFileCount - obsFiles.length);
    return {
      intent: "runtime-trace",
      answer: `Observed in trace "${tr.scenario}" on ${tr.side} (${tr.commit.slice(0, 7)}): ${obsFiles.length} of ${staticFileCount} files and ${obsEdges.length} call edges executed (${tr.matchedSpans} matched spans). Observed edges: ${edgeSummary}. The remaining ${unobservedCount} static file(s) were unobserved in this scenario and stay unknown.`,
      evidence: obsEdges.map(e => ({
        kind: "observed-trace-edge",
        from: e.from,
        to: e.to,
        count: e.count,
        errors: e.errors,
        traceSha256: tr.sha256,
      })),
      unknowns: [
        `${unobservedCount} file(s) in the static graph had zero spans in trace "${tr.scenario}"; absence from one trace does not prove dead code.`,
        ...(tr.unmatchedSpans ? [`${tr.unmatchedSpans} trace span(s) fell outside the analyzed repository tree.`] : []),
      ],
      suggestedAction: { op: "set_view", view: "architecture" },
    };
  }

  // 2. Failure simulation: "What if X is unavailable / fails?"
  if (/(what if|simulat|unavailab|fails?|down|breaks?|remove|outage|fault)/i.test(q)) {
    const sim = simulateUnavailable(index, focusPath, { includeTypes: state.types });
    const directNames = sim.directlyAffected.slice(0, 6).map(x => x.path).join(", ") || "none";
    const totalAffected = sim.directlyAffected.length + sim.transitivelyAffected.length;
    const boundaryNote = sim.unknownBoundary.length
      ? ` Propagation stops at ${sim.unknownBoundary.length} unknown boundary file(s) with unresolved/computed imports (${sim.unknownBoundary.slice(0, 3).map(b => b.path).join(", ")}).`
      : " No unresolved import boundaries were encountered inside the affected subgraph.";
    return {
      intent: "failure-simulation",
      answer: `If ${focusPath} becomes unavailable (${state.side}), static propagation marks ${totalAffected} file(s) potentially affected (${sim.directlyAffected.length} direct: ${directNames}; ${sim.transitivelyAffected.length} transitive). Rule: ${sim.rule}${boundaryNote}`,
      evidence: sim.directlyAffected.map(d => ({
        kind: "static-importer",
        from: d.path,
        to: focusPath,
        line: d.line,
        candidate: d.candidate,
      })),
      unknowns: [
        sim.disclaimer,
        ...sim.unknownBoundary.map(b => `${b.path}: ${b.unresolvedRefs.length} unresolved reference(s), ${b.diagnostics} diagnostic(s).`),
      ],
      suggestedAction: { op: "simulate_fault", path: focusPath },
    };
  }

  // 3. Edge evidence: "evidence behind edge A -> B" / "why does A depend on B"
  if (/(evidence|edge|link|depend|import|call|between|->|→)/i.test(q)) {
    const fromPath = mentions.length >= 2 ? mentions[0] : focusPath;
    const toPath = mentions.length >= 2 ? mentions[1] : null;
    const file = index.files.get(fromPath);
    const data = unit(report.graph, file, state.side);
    const outgoing = (data?.references ?? []).filter(r => r.target && (!toPath || r.target === toPath));
    const incoming = (index.incoming.get(fromPath) ?? []).filter(r => !toPath || r.path === toPath);
    const matches = toPath
      ? [...outgoing.map(r => ({ from: fromPath, to: r.target, ...r })), ...incoming.filter(r => r.path === toPath).map(r => ({ from: r.path, to: fromPath, ...r }))]
      : outgoing.map(r => ({ from: fromPath, to: r.target, ...r }));

    if (toPath && !matches.length) {
      const obsDirect = tr?.observedEdges.find(e =>
        (e.from === fromPath && e.to === toPath) || (e.from === toPath && e.to === fromPath)
      ) ?? null;
      if (obsDirect) {
        return {
          intent: "edge-evidence",
          answer: `No direct static import links ${fromPath} and ${toPath} on ${state.side}, but trace "${tr.scenario}" observed ${obsDirect.from} -> ${obsDirect.to} (${obsDirect.count}x${obsDirect.errors ? `, ${obsDirect.errors} err` : ""}), indicating an indirect, re-exported, or dynamic call path.`,
          evidence: [{
            kind: "observed-trace-only",
            from: obsDirect.from,
            to: obsDirect.to,
            observedCount: obsDirect.count,
            observedErrors: obsDirect.errors,
            traceSha256: tr.sha256,
          }],
          unknowns: ["Static direct import is absent; verify intermediate wrapper or dynamic dispatch between these files."],
          suggestedAction: { op: "set_focus", path: obsDirect.from, view: "imports" },
        };
      }
      return {
        intent: "edge-evidence",
        answer: `No direct static import edge was found between ${fromPath} and ${toPath} on ${state.side}. Any relationship would be indirect, dynamic, or absent.`,
        evidence: [],
        unknowns: ["Dynamic imports, reflection, or runtime DI containers are not resolved statically."],
        suggestedAction: null,
      };
    }

    const evidence = matches.slice(0, 8).map(m => {
      const obs = tr?.observedEdges.find(e => e.from === m.from && e.to === m.to) ?? null;
      return {
        kind: obs ? "static-and-observed" : "static-only",
        from: m.from,
        to: m.to,
        line: m.line,
        form: m.form,
        resolution: m.resolution,
        typeOnly: Boolean(m.typeOnly),
        observedCount: obs?.count ?? 0,
        observedErrors: obs?.errors ?? 0,
      };
    });

    const summary = evidence.map(e =>
      `${e.from}:${e.line} -> ${e.to} [${e.form}, ${e.resolution}${e.typeOnly ? ", type-only" : ""}; ${
        e.observedCount ? `observed ${e.observedCount}x in trace` : (tr ? "unobserved in trace" : "no runtime trace")
      }]`
    ).join("; ");

    return {
      intent: "edge-evidence",
      answer: evidence.length
        ? `Edge evidence on ${state.side}: ${summary}.`
        : `${fromPath} has no resolved outgoing local imports on ${state.side}.`,
      evidence,
      unknowns: tr
        ? evidence.filter(e => !e.observedCount).map(e => `${e.from} -> ${e.to} is a static dependency not observed in trace "${tr.scenario}".`)
        : ["No runtime trace attached; static import evidence does not confirm runtime invocation."],
      suggestedAction: { op: "set_focus", path: fromPath, view: "imports" },
    };
  }

  // 4. Assumptions, limits, unknowns, architecture cycles
  if (/(assumpt|limit|unknown|omit|cycle|parser|scope)/i.test(q)) {
    const parsers = (report.graph.parsers ?? [report.graph.parser]).map(p => `${p.name} ${p.version}${p.limits ? ` (${p.limits})` : ""}`).join("; ");
    const arch = buildArchitectureMap(index, { includeTypes: state.types });
    const snap = report.graph[state.side];
    const omitted = Object.entries(snap.omitted).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(", ") || "none";
    return {
      intent: "assumptions-and-limits",
      answer: `Scope on ${state.side} (${snap.commit.slice(0, 7)}): ${snap.included} analyzed files across ${arch.subsystems.length} observed directory subsystems (${arch.cycles.length} dependency cycle(s)). Parsers: ${parsers}. Unresolved refs: ${index.counts.unknown}; syntax errors: ${index.counts.errors}; omitted files: ${omitted}. Working tree changes are excluded and repository code is never executed.`,
      evidence: [
        { kind: "scope", commit: snap.commit, included: snap.included, subsystems: arch.subsystems.length, cycles: arch.cycles.length },
      ],
      unknowns: [
        `${index.counts.unknown} unresolved/computed import(s) have no guessed destination.`,
        "Re-exports beyond barrel depth 6, dynamic dispatch, and build-time codegen remain outside static analysis.",
      ],
      suggestedAction: null,
    };
  }

  // 5. General file/symbol explanation & changes
  const file = index.files.get(focusPath);
  const defs = symbolChanges(report.graph, file);
  const changedDefs = defs.filter(changed);
  const incoming = index.incoming.get(focusPath) ?? [];
  const data = unit(report.graph, file, state.side);
  const outgoing = (data?.references ?? []).filter(r => r.target);
  const obs = tr?.observedFiles[focusPath] ?? null;

  return {
    intent: "explain-file",
    answer: `${focusPath} (subsystem ${subsystemOf(focusPath)}, ${file.change}) declares ${defs.length} top-level symbol(s) (${changedDefs.length} changed), imports ${outgoing.length} local file(s), and is imported by ${incoming.length} file(s) on ${state.side}. Runtime trace: ${obs ? `observed ${obs.count}x (${obs.errors} error(s))` : (tr ? "unobserved in attached trace" : "no trace attached")}.`,
    evidence: [
      { kind: "file-summary", path: focusPath, change: file.change, symbols: defs.length, changedSymbols: changedDefs.length, incoming: incoming.length, outgoing: outgoing.length, observed: Boolean(obs) },
    ],
    unknowns: tr && !obs
      ? [`${focusPath} was not observed during trace "${tr.scenario}".`]
      : (!tr ? ["No runtime trace attached; static dependencies only."] : []),
    suggestedAction: focusPath !== state.focus.path ? { op: "set_focus", path: focusPath } : null,
  };
}
