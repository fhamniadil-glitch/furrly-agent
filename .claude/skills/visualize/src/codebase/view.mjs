import { routeOrthogonal } from "../engines/diagram/routing.ts";
import { architectureDiagram, buildArchitectureMap, subsystemOf } from "./architecture.mjs";
import { changed, indexGraph, possibleImpact, sides, symbolChanges, unit } from "./browse.mjs";
import { callDiagram, importDiagram, positionNodes } from "./diagram.mjs";
import { $, button, cap, code, count, dialog, digest, el, folder, icon, leaf, marker, ref, span, strip, svg, text } from "./ui.mjs";
import { renderPanel, showPaths, showScope, showExport, showSubsystem, sourcePreview } from "./evidence.mjs";
import {
  answerCodebaseQuestion, applyCodebaseAction, createCodebaseSession, decodeCodebaseSessionHash,
  encodeCodebaseSessionHash, exportCodebaseSession, importCodebaseSession, redoCodebaseSession,
  simulateUnavailable, undoCodebaseSession,
} from "./reasoning.mjs";

const report = JSON.parse($("data").textContent);
const { graph, observations } = report;
const isArch = report.mode === "architecture";
const indices = Object.fromEntries(sides.map(s => [s, indexGraph(graph, s)]));
const files = indices.head.files;
const changes = graph.files.filter(changed);
const initialPanel = report.trace ? "trace" : observations.scenarios.length ? "checks" : isArch ? "subsystems" : "changes";
let session = decodeCodebaseSessionHash(location.hash, report) ?? createCodebaseSession(report, { panel: initialPanel });
const state = {
  focus: { ...session.focus }, side: session.side, view: session.view, panel: session.panel, scenario: 0,
  filter: !isArch && changes.length ? "changed" : "all", types: session.types, selected: session.selected, offset: 0,
  faultTarget: session.faultTarget, notes: session.notes, lastAnswer: null,
};
const current = () => indices[state.side];
const other = () => indices[state.side === "head" ? "base" : "head"];
const symbols = f => symbolChanges(graph, f);
const nameOf = f => {
  const options = symbols(f);
  return (options.find(item => changed(item) && item.head.some(d => d.exported)) ??
    options.find(changed) ?? options.find(item => item.head.some(d => d.exported)))?.name ?? null;
};
const searchIndex = graph.files.map(file => ({ file, names: symbols(file).map(s => s.name) }));
// Keep the initial question's file discoverable across laptop resizes.
searchIndex.sort((a, b) => Number(b.file.path === report.focus.path) - Number(a.file.path === report.focus.path));
const activeFile = () => files.get(state.focus.path);
let diagram;
let archMap;
let faultSim = null;
let callMode;
let history = [];

function syncFromSession(next, reveal = false) {
  session = next;
  state.focus = { ...session.focus };
  state.side = session.side;
  state.view = session.view;
  state.selected = session.selected;
  state.types = session.types;
  state.faultTarget = session.faultTarget;
  state.notes = session.notes;
  try {
    if (session.revision > 0 || session.faultTarget || session.notes.length) {
      globalThis.history?.replaceState(null, "", encodeCodebaseSessionHash(session));
    } else if (location.hash.startsWith("#v5s=")) {
      globalThis.history?.replaceState(null, "", location.pathname + location.search);
    }
  } catch { /* ignore restricted history environments */ }
  refresh(reveal);
}

function dispatchAction(action) {
  const next = applyCodebaseAction(session, report, action);
  syncFromSession(next, action.op === "set_focus");
  return next;
}

function undoSession() {
  if (!session.history.length) return false;
  syncFromSession(undoCodebaseSession(session), true);
  return true;
}

function redoSession() {
  if (!session.redoStack.length) return false;
  syncFromSession(redoCodebaseSession(session), true);
  return true;
}

function activeTrace() {
  return report.trace && report.trace.side === state.side ? report.trace : null;
}

function traceNodeStatus(item, tr) {
  if (!tr) return null;
  if (item.subsystem && archMap) {
    const sub = archMap.subsystems.find(s => s.id === item.subsystem);
    let countSum = 0, errs = 0;
    for (const f of sub?.files ?? []) {
      const hit = tr.observedFiles[f];
      if (hit) { countSum += hit.count; errs += hit.errors; }
    }
    return countSum ? { count: countSum, errors: errs } : null;
  }
  const symHit = item.name && tr.observedSymbols[item.path + "::" + item.name];
  if (symHit) return symHit;
  return tr.observedFiles[item.path] ?? null;
}

function traceEdgeStatus(edge, tr) {
  if (!tr || !edge.site) return null;
  const fromPath = edge.site.path;
  const toPath = edge.site.target;
  if (!fromPath || !toPath) return null;
  if (diagram.kind === "architecture") {
    const fromSub = subsystemOf(fromPath);
    const toSub = subsystemOf(toPath);
    let countSum = 0, errs = 0;
    for (const e of tr.observedEdges) {
      if (subsystemOf(e.from) === fromSub && subsystemOf(e.to) === toSub) {
        countSum += e.count;
        errs += e.errors;
      }
    }
    return countSum ? { count: countSum, errors: errs } : null;
  }
  return tr.observedEdges.find(e => e.from === fromPath && e.to === toPath) ?? null;
}

function faultNodeStatus(item) {
  if (!faultSim) return null;
  if (item.subsystem && archMap) {
    const sub = archMap.subsystems.find(s => s.id === item.subsystem);
    if (sub?.files.includes(faultSim.target)) return "source";
    if (sub?.files.some(f => faultSim.affectedPaths.has(f))) return "impact";
    return null;
  }
  if (item.path === faultSim.target) return "source";
  if (faultSim.affectedPaths.has(item.path)) return "impact";
  return null;
}

function navigate(path, symbol, side, save = true) {
  if (save) history.push({ ...state });
  const targetSide = side || (files.get(path)[state.side] != null ? state.side : other().side);
  const targetSym = symbol === undefined ? nameOf(files.get(path)) : symbol;
  state.focus = { path, symbol: targetSym };
  state.view = "calls";
  state.selected = null;
  state.offset = 0;
  state.side = targetSide;
  state.panel = "changes";
  if (!changed(files.get(path))) state.filter = "all";
  session = applyCodebaseAction(session, report, { op: "set_focus", path, symbol: targetSym, side: targetSide, view: "calls" });
  $("search").value = "";
  $("modal").close();
  refresh(true);
}

function evidenceFor(item) {
  const file = files.get(item.path);
  const contents = [code(file.path), marker(file.resolutionChanged ? "resolved" : file.change)];
  for (const side of sides) {
    const data = unit(graph, file, side);
    const matches = item.name && data?.symbols.filter(s => s.name === item.name);
    contents.push(el("h3", "", cap(side) + " · " + graph[side].commit.slice(0, 10)));
    if (!data) { contents.push(text("File absent or excluded.")); continue; }
    if (data.diagnostics.length) contents.push(text("Syntax errors. Declarations and outgoing links unavailable."));
    else if (item.name) {
      if (!matches.length) contents.push(text("No matching top-level declaration."));
      for (const def of matches) contents.push(text(cap(def.kind) + " · " + ref(item.path, span(def))),
        digest("Declaration SHA-256  " + def.digest));
    } else {
      const hit = state.side === side && item.line;
      contents.push(text((hit ? "Source at line " + hit + " · " : "") + data.bytes.toLocaleString("en-US") + " bytes"),
        digest("File SHA-256  " + data.sha256));
    }
  }
  if (file.possibleMove) contents.push(text("Matching content at " + file.possibleMove + ". Possible move."));
  contents.push(sourcePreview(graph, file, item, state.side));
  contents.push(button("Explore " + leaf(file.path), () => navigate(file.path, item.name || undefined), "primary"));
  dialog(item.name || leaf(file.path), ...contents);
}

function renderTree(reveal = false) {
  const q = $("search").value.trim().toLowerCase();
  const results = [];
  for (const { file, names } of searchIndex) {
    if (!q && state.filter === "changed" && !changed(file)) continue;
    const symbol = q && !file.path.toLowerCase().includes(q) ? names.find(n => n.toLowerCase().includes(q)) : null;
    if (q && !symbol && !file.path.toLowerCase().includes(q)) continue;
    const item = button(icon("file", 16), () => navigate(file.path, symbol || undefined), "file");
    const label = el("span", "two",
      el("span", "ellipsis", symbol || leaf(file.path)),
      el("small", "ellipsis", symbol ? file.path : folder(file.path)));
    item.append(label);
    item.title = file.path + (symbol ? " · " + symbol : "");
    item.dataset.path = file.path;
    item.setAttribute("aria-current", String(state.focus.path === file.path));
    if (changed(file)) item.append(marker(file.resolutionChanged ? "resolved" : file.change, true));
    results.push(item);
  }
  $("tree").replaceChildren(...(results.length ? results : [el("p", "empty", "No matching paths or symbols.")]));
  if (reveal) {
    const item = $("tree").querySelector('[aria-current="true"]');
    if (item) {
      const a = item.getBoundingClientRect();
      const b = $("tree").getBoundingClientRect();
      if (a.top < b.top || a.bottom > b.bottom) $("tree").scrollTop += a.top - b.top - (b.height - a.height) / 2;
    }
  }
}

function draw() {
  if (!diagram) return;
  const tr = activeTrace();
  const area = $("canvas");
  const boxes = positionNodes(diagram, area.clientWidth, area.clientHeight);
  const wires = $("wires");
  const defs = svg("defs", {});
  const makeTip = (id, fill) => {
    const m = svg("marker", { id, markerWidth: 6, markerHeight: 7, refX: 5, refY: 3.5, orient: "auto" });
    m.append(svg("path", { d: "M0 0L5.7 3.5L0 7Z", fill }));
    return m;
  };
  defs.append(makeTip("tip", "#7d7b74"), makeTip("tip-obs", "#157a59"), makeTip("tip-err", "#b83b28"));
  wires.replaceChildren(defs);
  for (const edge of diagram.edges) {
    const obs = traceEdgeStatus(edge, tr);
    const route = routeOrthogonal(boxes.get(edge.from), boxes.get(edge.to), [...boxes.values()],
      { fromSide: "right", toSide: "left", radius: 8, padding: 5, stub: 10 });
    const stroke = obs ? (obs.errors ? "#b83b28" : "#157a59") : "#8c8a84";
    const markerId = obs ? (obs.errors ? "url(#tip-err)" : "url(#tip-obs)") : "url(#tip)";
    wires.append(svg("path", {
      d: route.path, fill: "none", stroke, "stroke-width": obs ? "2.1" : "1.5", "marker-end": markerId,
      "stroke-dasharray": edge.candidate ? "5 4" : edge.typeOnly ? "2 4" : "none",
    }));
  }
  const previous = document.activeElement?.dataset?.node;
  const nodes = diagram.nodes.map((item, i) => {
    const { x, y, w, h } = boxes.get(item.key);
    const obs = traceNodeStatus(item, tr);
    const fault = faultNodeStatus(item);
    const role = { entry: "Call site", symbol: "Declaration", focus: "Focus",
      dependency: "Dependency", importer: "Importer", truncated: "Partial path" }[item.role];
    const title = item.title;
    const obsTag = obs ? (obs.errors ? " · Err " + obs.errors + "x" : " · Run " + obs.count + "x") : "";
    const faultTag = fault === "source" ? " · Simulated down" : fault === "impact" ? " · Impacted" : "";
    const sub = item.subLabel ? item.subLabel + obsTag + faultTag
      : (!item.present ? "Absent in " + state.side : item.name || title !== leaf(item.path)
        ? ref(leaf(item.path), item.line) : folder(item.path) + (item.line ? " · L" + item.line : "")) + obsTag + faultTag;
    const onClick = item.subsystem
      ? () => showSubsystem(context(), archMap.subsystems.find(s => s.id === item.subsystem))
      : () => evidenceFor(item);
    const traceCls = obs ? (obs.errors ? " trace-err" : " observed") : "";
    const faultCls = fault === "source" ? " fault-source" : fault === "impact" ? " fault-impact" : "";
    const node = button(el("span", "node-name ellipsis", title), onClick,
      "node " + (item.present ? item.role : "absent") + traceCls + faultCls);
    node.append(el("small", "ellipsis", sub));
    node.dataset.node = String(i);
    node.dataset.path = item.path;
    if (item.subsystem) node.dataset.subsystem = item.subsystem;
    node.title = (item.subsystem ? "Subsystem · " + item.subsystem : role + " · " + ref(item.path, item.line) + (item.name ? " · " + item.name : "")) + obsTag;
    node.setAttribute("aria-label", title + " · " + node.title + (item.present ? "" : " · absent in " + state.side));
    Object.assign(node.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    return node;
  });
  $("nodes").replaceChildren(...nodes);
  if (previous) nodes[Number(previous)]?.focus({ preventScroll: true });
}

const context = () => ({
  report, state, session, index: current(), file: activeFile(), arch: archMap, faultSim,
  navigate, refresh, evidenceFor, diagram, callMode,
  dispatchAction, undoSession, redoSession, syncFromSession,
  ask: q => {
    state.lastAnswer = answerCodebaseQuestion(report, current(), state, q);
    state.panel = "ask";
    renderPanel(context());
    return state.lastAnswer;
  },
  impact: possibleImpact(current(), state.focus.path, state.types),
});

function traceBar(page) {
  const bar = $("trace");
  const showFault = Boolean(faultSim && !page);
  bar.hidden = !page && !showFault;
  bar.replaceChildren();
  if (showFault) {
    const total = faultSim.directlyAffected.length + faultSim.transitivelyAffected.length;
    bar.append(
      el("span", "mark removed", "Simulated fault"),
      el("code", "ellipsis", faultSim.target),
      el("span", "", count(total, "potentially affected file") + (faultSim.unknownBoundary.length ? " · stops at " + count(faultSim.unknownBoundary.length, "unknown boundary") : "")),
      button("Undo", () => undoSession(), "secondary"),
      button("Clear", () => dispatchAction({ op: "clear_fault" }), "link"),
    );
    return;
  }
  if (!page) return;
  const path = el("code", "ellipsis", page.path);
  path.title = page.path;
  bar.append(path);
  if (page.source !== state.side) bar.append("Layout from " + page.source + " · path incomplete");
  if (page.total > 3) {
    const move = by => {
      state.offset = page.first + by;
      refresh();
      const buttons = $("trace").querySelectorAll("button");
      const same = buttons[by < 0 ? 0 : 1];
      (same?.disabled ? buttons[by < 0 ? 1 : 0] : same)?.focus({ preventScroll: true });
    };
    const prev = button("← Earlier", () => move(-1), "secondary");
    const next = button("Later →", () => move(1), "secondary");
    prev.disabled = page.first === 0;
    next.disabled = page.first + 3 >= page.total;
    bar.append(prev, "Calls " + (page.first + 1) + "–" + (page.first + 3) + " of " + page.total, next);
  }
  bar.append(button("Overview", () => {
    state.selected = null;
    state.offset = 0;
    refresh();
    $("details").focus({ preventScroll: true });
  }, "link"));
}

function refresh(reveal = false) {
  const file = activeFile();
  const options = symbols(file);
  const entries = observations.scenarios[state.scenario]?.entries ?? [];
  archMap = buildArchitectureMap(current(), { includeTypes: state.types });
  faultSim = state.faultTarget ? simulateUnavailable(current(), state.faultTarget, { includeTypes: state.types }) : null;
  const calls = callDiagram(current(), other(), state.focus, entries, state.selected, state.offset);
  const archMode = state.view === "architecture";
  callMode = !archMode && !!calls && state.view === "calls";
  diagram = archMode ? architectureDiagram(archMap, subsystemOf(file.path))
    : callMode ? calls : importDiagram(current(), file.path, state.types, state.selected);
  strip("filter", [["changed", "Changed", changes.length], ["all", "All", graph.files.length]], state.filter, key => {
    state.filter = key;
    $("search").value = "";
    refresh(true);
  });
  renderTree(reveal);
  $("path").textContent = file.path;
  $("path").title = file.path;
  $("path").onclick = () => evidenceFor({ path: file.path });
  $("symbol").replaceChildren(new Option("Whole file", ""), ...options.map(s => new Option(s.name, s.name)));
  $("symbol").value = state.focus.symbol ?? "";
  $("symbol").title = state.focus.symbol ?? "Select a top-level declaration";
  strip("views", [["calls", "Calls"], ["imports", "Imports"], ["architecture", "Map"]],
    archMode ? "architecture" : callMode ? "calls" : "imports", view => {
    dispatchAction({ op: "set_view", view });
  });
  if (!calls) {
    $("views").firstChild.disabled = true;
    $("views").firstChild.title = "Select a declaration with a caller in another file.";
  }
  strip("revision", [["base", "Base"], ["head", "Head"]], state.side, side => { dispatchAction({ op: "set_side", side }); });
  traceBar(diagram.page);
  $("canvas").dataset.rows = diagram.rows;
  $("canvas").dataset.cols = diagram.columns;
  draw();
  const hasAbsent = diagram.nodes.some(n => !n.present);
  const tr = activeTrace();
  const suffix = (tr ? " · Green = observed in trace" : "") +
    (diagram.edges.some(e => e.candidate) ? " · Dashed = candidate" : "") +
    (diagram.edges.some(e => e.typeOnly) ? " · Dotted = type" : "") +
    (diagram.clipped ? (archMode ? " · " + diagram.clipped + " more subsystems" : " · Long paths shortened") : "");
  const description = archMode ? "Directory subsystems (observed) · " + count(archMap.cycles.length, "cycle")
    : hasAbsent ? "Absent nodes show context from " + other().side
      : callMode ? "Static call sites · " + (tr ? "unhighlighted paths unobserved" : "execution unverified")
        : "File imports · potential dependencies";
  $("legend").replaceChildren(icon("fork"), description + suffix);
  const detailLabel = archMode
    ? "Subsystems · " + diagram.shown + " of " + diagram.total
    : callMode && !diagram.total
      ? "No complete path · " + count(diagram.edges.length, "visible call")
      : (callMode ? "Call paths" : "Import links") + " · " + diagram.shown + " of " + diagram.total;
  $("details").replaceChildren(detailLabel, icon("arrow"));
  $("details").onclick = archMode
    ? () => { state.panel = "subsystems"; renderPanel(context()); }
    : () => showPaths(context());
  renderPanel(context());
  $("status").textContent = state.side + " · " + file.path + " · " + (state.focus.symbol ?? "whole file");
}

for (const tag of document.querySelectorAll("[data-icon]")) tag.replaceWith(icon(tag.dataset.icon));
document.title = report.question + " · Visualize";
$("question").textContent = report.question;
$("brief").textContent = isArch
  ? count(graph.files.length, "file") + " at " + graph.head.commit.slice(0, 7) + "  ·  Working tree excluded"
  : count(changes.length, "changed code path") + "  ·  " + count(graph.files.length, "file") +
    " across two commits  ·  Working tree excluded";
$("meta").replaceChildren(icon("commit"),
  ...(isArch ? [graph.head.commit.slice(0, 7)] : [graph.base.commit.slice(0, 7), icon("arrow"), graph.head.commit.slice(0, 7)]));
$("meta").onclick = $("coverage").onclick = () => showScope(context());
$("coverage").replaceChildren("Scope and limits", icon("arrow", 14));
$("export").onclick = () => showExport(context());
$("reset").onclick = () => {
  history = [];
  session = createCodebaseSession(report, { panel: initialPanel });
  Object.assign(state, { focus: { ...session.focus }, side: "head", view: isArch ? "architecture" : "calls", selected: null, offset: 0,
    panel: initialPanel, scenario: 0, filter: !isArch && changes.length ? "changed" : "all", types: false,
    faultTarget: null, notes: [], lastAnswer: null });
  try { globalThis.history?.replaceState(null, "", location.pathname + location.search); } catch { /* ignore */ }
  $("search").value = "";
  refresh(true);
};
$("close").onclick = () => $("modal").close();
$("modal").addEventListener("close", () => { if (!$("modal").open) $("dialog-body").replaceChildren(); });
$("search").oninput = () => renderTree();
$("search").onkeydown = event => {
  if (event.key === "Enter") {
    event.preventDefault();
    $("tree").querySelector("button")?.click();
    $("path").focus();
  }
  if (event.key === "Escape") { $("search").value = ""; renderTree(true); }
};
$("symbol").onchange = event => {
  navigate(state.focus.path, event.target.value || null, state.side);
  $("symbol").focus({ preventScroll: true });
};
document.addEventListener("keydown", event => {
  if ($("modal").open || event.ctrlKey || event.metaKey || event.altKey || event.target.closest("select,input,textarea")) return;
  if (event.key === "/") {
    event.preventDefault();
    $("search").focus();
  } else if (event.key === "Escape" && history.length) {
    Object.assign(state, history.pop());
    refresh(true);
    $("path").focus({ preventScroll: true });
  }
});
refresh(true);
new ResizeObserver(draw).observe($("canvas"));

globalThis.__codebase = {
  state: () => ({ ...state, revision: session.revision, canUndo: session.history.length > 0, canRedo: session.redoStack.length > 0 }),
  ask: q => context().ask(q),
  act: action => dispatchAction(action),
  simulateFault: path => dispatchAction({ op: "simulate_fault", path: path || state.focus.path }),
  clearFault: () => dispatchAction({ op: "clear_fault" }),
  undo: () => undoSession(),
  redo: () => redoSession(),
  exportSession: () => exportCodebaseSession(session),
  importSession: raw => { syncFromSession(importCodebaseSession(raw, report), true); return exportCodebaseSession(session); },
  sessionHash: () => encodeCodebaseSessionHash(session),
};
