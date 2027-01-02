import { changed, cycleFor, dependencyChanges, pathsToSymbol, sides, symbolChanges, unit } from "./browse.mjs";
import { buildArchitectureMap } from "./architecture.mjs";
import { encodeCodebaseSessionHash, exportCodebaseSession, importCodebaseSession } from "./reasoning.mjs";
import { $, button, cap, code, count, dialog, digest, el, grouped, icon, marker, ref, span, strip, text } from "./ui.mjs";

const unknown = r => !r.target && !["builtin", "package-or-alias"].includes(r.resolution);
const caption = (graph, side) => cap(side) + " · " + graph[side].commit.slice(0, 7);
const help = value => el("p", "help", value);
const lead = (title, action) => el("div", "filterline", el("h3", "", title), action);
const pathButton = (path, line, open) => button(code(ref(path, line)), open, "plain-row");
const action = (label, handler) => button(label, handler, "link");
const recordCount = scenarios => scenarios.reduce((sum, s) => sum + s.entries.reduce((n, entry) =>
  n + sides.filter(side => entry[side]).length, 0), 0);

async function hash(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map(b => b.toString(16).padStart(2, "0")).join("");
}

function observation(ctx, scenario, entry, side) {
  const record = entry[side];
  const picker = el("input");
  picker.type = "file";
  picker.setAttribute("aria-label", "Original log");
  const result = el("p", "help", "Select a local log to compare its bytes. It stays on this device.");
  result.setAttribute("role", "status");
  let generation = 0;
  picker.onchange = async () => {
    const file = picker.files[0];
    const current = ++generation;
    if (!file || file.size > 2 * 1024 * 1024) { result.textContent = "Choose a log of at most 2 MiB."; return; }
    result.textContent = "Checking…";
    try {
      const value = await hash(await file.arrayBuffer());
      if (current === generation) result.textContent = value === record.sha256 ? "Log bytes match." : "Different log bytes.";
    } catch { result.textContent = "Could not compare this file in this browser."; }
  };
  dialog(entry.label + " · " + cap(record.outcome),
    text(scenario.input), code(entry.path), digest(cap(side) + "  " + ctx.report.graph[side].commit),
    text("The author labeled this outcome. The supplied log matched the recorded digest at export. The log cannot prove which functions ran."),
    el("h3", "", "Log SHA-256"), digest(record.sha256), picker, result,
    button("Inspect this entry point", () => ctx.navigate(entry.path, null, side), "primary"));
}

function checks(ctx) {
  const { report, state } = ctx;
  const { scenarios, notes } = report.observations;
  if (!scenarios.length) {
    return el("div", "padded stack", el("h3", "", "No recorded checks"),
      text("These paths come from syntax. The comparison has no observations of the program running."),
      help("Attach a revision-bound observation manifest and the corresponding local logs to compare outcomes."));
  }
  const scenario = scenarios[state.scenario];
  const select = el("select", "pick");
  select.id = "scenario";
  scenarios.forEach((s, i) => select.add(new Option(s.input, i)));
  select.value = String(state.scenario);
  select.onchange = () => {
    state.scenario = select.selectedIndex;
    state.selected = null;
    ctx.refresh();
    $("scenario").focus({ preventScroll: true });
  };
  const label = el("label", "", "Input");
  label.htmlFor = select.id;
  const table = el("table");
  table.setAttribute("aria-label", "Author-recorded command outcomes");
  const headings = el("tr", "", el("th", "", "Entry point"));
  for (const side of sides) {
    const cell = el("th", "", cap(side));
    cell.title = caption(report.graph, side);
    headings.append(cell);
  }
  table.append(el("thead", "", headings));
  const body = el("tbody");
  for (const entry of scenario.entries) {
    const name = el("th", "", entry.label);
    name.scope = "row";
    name.title = entry.path;
    const row = el("tr", "", name);
    for (const side of sides) {
      const record = entry[side];
      if (!record) { row.append(el("td", "missing", "Unobserved")); continue; }
      const result = button(cap(record.outcome), () => observation(ctx, scenario, entry, side), record.outcome);
      result.prepend(icon(record.outcome === "pass" ? "ok" : "close", 14));
      result.setAttribute("aria-label", entry.label + " · " + side + " · " + record.outcome);
      row.append(el("td", "", result));
    }
    body.append(row);
  }
  table.append(body);
  const matrix = el("div", "matrix", el("div", "row", label, select), table,
    help("Author-recorded outcomes. Select a result to inspect its log hash."));
  if (!notes.length) return matrix;
  function renderNote(note) {
    return button(el("span", "two", note.text, code(cap(note.side) + " · " + ref(note.path, note.line))),
      () => ctx.navigate(note.path, null, note.side), "note");
  }
  const title = el("div", "note-title", icon("info"), "Author interpretation", el("span", "spacer"));
  if (notes.length > 2) title.append(action("All " + notes.length + " notes", () =>
    dialog("Author interpretation", text("These are supplied notes. Select a location to explore its file."), ...notes.map(renderNote))));
  const visible = [...new Set([...sides.map(s => notes.find(n => n.side === s)), ...notes].filter(Boolean))].slice(0, 2);
  return el("div", "checks", matrix, el("div", "notes", title, ...visible.map(renderNote)));
}

function changes(ctx) {
  const { report: { graph }, file, state } = ctx;
  const defs = symbolChanges(graph, file).filter(changed);
  const deps = dependencyChanges(graph, file);
  const host = el("div", "padded");
  host.append(lead(file.path, action("File evidence", () => ctx.evidenceFor({ path: file.path }))));
  if (file.possibleMove) host.append(action("Possible move · " + file.possibleMove, () => ctx.navigate(file.possibleMove)));
  if (!deps) {
    host.append(text("This file could not be compared completely. Check omissions and syntax diagnostics."));
    return host;
  }
  if (!defs.length && !deps.length) {
    host.append(text(changed(file)
      ? "The file changed outside the tracked declarations or local dependency bindings."
      : "No change in file bytes or mapped references."), help("Select an incoming path under Review leads to inspect its context."));
  }
  host.append(grouped(defs, item => {
    const b = button(marker(item.change), () => ctx.navigate(file.path, item.name, item.head.length ? "head" : "base"), "plain-row");
    const spans = sides.map(s => item[s].map(span).join(", ") || "—");
    b.append(code(item.name), el("span", "end", "Lines " + spans.join(" → ")));
    if (item.name === state.focus.symbol) b.append(icon("fork"));
    return b;
  }));
  if (deps.length) {
    host.append(el("h3", "", "Local import changes"));
    host.append(grouped(deps, r => {
      const side = r.change === "added" ? "head" : "base";
      const b = button(marker(r.change), () => ctx.navigate(r.target, undefined, side), "plain-row");
      b.append(code(r.target), el("span", "end", cap(side) + " · " + r.form + " at line " + r.line));
      return b;
    }));
  }
  return host;
}

function leads(ctx) {
  const { impact, index, file, state } = ctx;
  const items = [...impact].sort(([a], [b]) => Number(index.files.get(b).test) - Number(index.files.get(a).test));
  const tests = items.filter(([p]) => index.files.get(p).test).length;
  const types = el("input");
  types.type = "checkbox";
  types.id = "types";
  types.checked = state.types;
  types.onchange = () => { state.types = types.checked; ctx.refresh(); $("types").focus({ preventScroll: true }); };
  const title = lead(count(tests, "potential test file") + " across " + count(items.length, "upstream file"),
    el("label", "mini", types, "Include type imports"));
  const host = el("div", "padded", title, help("Reachable through local imports in " + state.side +
    ". These files may warrant review. A test filename establishes no coverage."));
  const cycle = cycleFor(index, file.path, state.types);
  if (cycle.length) host.append(action("Import cycle · " + count(cycle.length, "file"), () =>
    dialog("Mutually reachable files", ...cycle.map(p => pathButton(p, null, () => ctx.navigate(p))))));
  host.append(grouped(items, ([path, hint]) => {
    const b = button(el("span", "two", code(ref(path, hint.line)), el("small", "", "Imports " + hint.next)),
      () => ctx.navigate(path), "plain-row");
    if (index.files.get(path).test) b.append(el("span", "mark", "Test"));
    b.append(el("span", "end", (hint.candidate ? "Candidate · " : "") + (hint.typeOnly ? "Type · " : "") + count(hint.distance, "hop")));
    return b;
  }));
  return host;
}

function limits(ctx) {
  const { graph, side, counts } = ctx.index;
  const rows = [];
  for (const file of graph.files) {
    const data = unit(graph, file, side);
    if (!data) continue;
    for (const r of data.references.filter(unknown)) rows.push({ path: file.path, line: r.line, label: r.form + " · " + r.resolution });
    for (const d of data.diagnostics) rows.push({ path: file.path, line: d.line, label: "Syntax error · TS" + d.code });
  }
  const host = el("div", "padded", lead(cap(side) + " · " + count(rows.length, "location") + " to check",
    action("Scope details", () => showScope(ctx))), help("Across this snapshot. " + counts.external +
    " built-ins, packages or aliases are outside the resolver. Computed imports have no guessed destination."));
  host.append(grouped(rows, r => {
    const b = pathButton(r.path, r.line, () => ctx.navigate(r.path, null));
    b.append(el("span", "end", r.label));
    return b;
  }));
  return host;
}

function subsystemsPanel(ctx) {
  const arch = ctx.arch ?? buildArchitectureMap(ctx.index, { includeTypes: ctx.state.types });
  const host = el("div", "padded",
    lead(count(arch.subsystems.length, "observed directory subsystem") + " · " + count(arch.cycles.length, "cycle"),
      action("Scope details", () => showScope(ctx))),
    help("Directory-grouped (observed). Click a subsystem to inspect its entry points and files."));
  host.append(grouped(arch.subsystems, s => {
    const b = button(el("span", "two", code(s.id),
      el("small", "", count(s.files.length, "file") + " · " + s.symbols + " symbols" +
        (s.entryFiles.length ? " · " + count(s.entryFiles.length, "entry") : ""))),
      () => showSubsystem(ctx, s), "plain-row");
    if (s.inCycle) b.append(el("span", "mark removed", "Cycle"));
    b.append(el("span", "end", "in " + s.incomingCount + " · out " + s.outgoingCount));
    return b;
  }));
  return host;
}

function tracePanel(ctx) {
  const tr = ctx.report.trace;
  const host = el("div", "padded stack");
  if (!tr) {
    host.append(el("h3", "", "No runtime trace attached"),
      text("Static imports and calls establish possibilities only. Attach a revision-bound visualize.trace/1 file with --trace to highlight observed paths."));
    return host;
  }
  const picker = el("input");
  picker.type = "file";
  picker.accept = ".json";
  picker.setAttribute("aria-label", "Verify local trace JSON");
  const verifyStatus = el("p", "help", "Select the original trace JSON to verify its SHA-256 locally.");
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file || file.size > 2 * 1024 * 1024) { verifyStatus.textContent = "Choose a trace file up to 2 MiB."; return; }
    try {
      const actual = await hash(await file.arrayBuffer());
      verifyStatus.textContent = actual === tr.sha256 ? "Trace bytes match." : "Different trace bytes.";
    } catch { verifyStatus.textContent = "Could not hash file in this browser."; }
  };
  host.append(
    lead(tr.scenario + " · " + cap(tr.side), action("Verify trace hash", () =>
      dialog("Runtime trace evidence",
        text("Observed only for this scenario on " + tr.side + " (" + tr.commit.slice(0, 10) + "). Unobserved static paths remain unknown."),
        tr.observedAt ? help("Observed at " + tr.observedAt) : el("span"),
        tr.redaction ? help("Redaction: " + tr.redaction) : el("span"),
        el("h3", "", "Trace SHA-256"), digest(tr.sha256), picker, verifyStatus))),
    help(count(tr.matchedSpans, "matched span") + " · " + count(tr.unmatchedSpans, "unmatched span") +
      " · Observed only for this trace scenario; unobserved paths remain unknown."),
  );
  if (tr.observedEdges.length) {
    host.append(grouped(tr.observedEdges, e => {
      const b = button(el("span", "two", code(e.from + " → " + e.to)),
        () => ctx.navigate(e.to, undefined, tr.side), "plain-row");
      b.append(el("span", "end", e.count + "x" + (e.errors ? " · " + e.errors + " error" : " · ok")));
      return b;
    }));
  }
  if (tr.unmatchedFiles.length) {
    host.append(help("Unmatched trace files outside analyzed tree: " + tr.unmatchedFiles.join(", ")));
  }
  return host;
}

export function showSubsystem(ctx, sub) {
  const parts = [
    text("Observed directory grouping (" + cap(ctx.state.side) + ") · " + count(sub.files.length, "file") +
      " · " + sub.incomingCount + " incoming · " + sub.outgoingCount + " outgoing links."),
  ];
  if (sub.inCycle) parts.push(text("This subsystem participates in a mutual dependency cycle."));
  if (sub.hotspots.length) {
    parts.push(el("h3", "", "Most imported files"));
    for (const h of sub.hotspots) {
      const b = pathButton(h.path, null, () => ctx.navigate(h.path));
      b.append(el("span", "end", count(h.incoming, "importer")));
      parts.push(b);
    }
  }
  parts.push(el("h3", "", "Files in " + sub.id),
    grouped(sub.files, p => pathButton(p, null, () => ctx.navigate(p))));
  dialog("Subsystem · " + sub.id, ...parts);
}

function askPanel(ctx) {
  const { state, session, faultSim } = ctx;
  const host = el("div", "padded stack ask-panel");
  const input = el("input");
  input.type = "search";
  input.id = "ask-input";
  input.placeholder = "Ask: Which paths actually ran? What if this fails? Evidence behind edge?";
  input.setAttribute("aria-label", "Ask a follow-up question about this codebase");
  const submit = button("Ask", () => {
    const q = input.value.trim();
    if (q) ctx.ask(q);
  }, "primary");
  submit.id = "ask-btn";
  input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); submit.click(); } };

  const form = el("div", "ask-row", input, submit);
  const presets = el("div", "ask-chips",
    button("Which paths ran?", () => ctx.ask("Which paths actually ran?"), "secondary"),
    button("Simulate unavailable", () => ctx.dispatchAction({ op: "simulate_fault", path: state.focus.path }), "secondary"),
    button("Assumptions & limits", () => ctx.ask("What are the assumptions and limits?"), "secondary"),
    button("Undo", () => ctx.undoSession(), "secondary"),
    button("Redo", () => ctx.redoSession(), "secondary"),
  );
  presets.children[3].disabled = !session.history.length;
  presets.children[4].disabled = !session.redoStack.length;
  host.append(form, presets);

  if (faultSim) {
    const total = faultSim.directlyAffected.length + faultSim.transitivelyAffected.length;
    host.append(el("div", "ask-card fault-card",
      el("strong", "", "Failure Lab · " + faultSim.target),
      text(count(total, "potentially affected file") + " (" + faultSim.directlyAffected.length + " direct, " + faultSim.transitivelyAffected.length + " transitive)."),
      help(faultSim.rule),
      help(faultSim.disclaimer),
      button("Clear fault simulation", () => ctx.dispatchAction({ op: "clear_fault" }), "secondary"),
    ));
  }

  if (state.lastAnswer) {
    const ans = state.lastAnswer;
    const card = el("div", "ask-card",
      el("strong", "", "Answer · " + ans.intent),
      el("p", "ask-answer", ans.answer),
    );
    if (ans.unknowns?.length) {
      for (const u of ans.unknowns.slice(0, 3)) card.append(help("Unknown / limit: " + u));
    }
    if (ans.suggestedAction) {
      const label = ans.suggestedAction.op === "simulate_fault"
        ? "Apply: Simulate " + ans.suggestedAction.path + " unavailable"
        : ans.suggestedAction.op === "set_view"
          ? "Apply: Open " + ans.suggestedAction.view + " view"
          : "Apply: Focus " + ans.suggestedAction.path;
      card.append(button(label, () => ctx.dispatchAction(ans.suggestedAction), "secondary"));
    }
    host.append(card);
  } else {
    host.append(help("Deterministic offline Q&A grounded in syntax analysis and attached runtime traces. Page text never executes actions automatically."));
  }

  // Session onboarding notes
  const noteInput = el("input");
  noteInput.type = "text";
  noteInput.id = "ask-note-input";
  noteInput.placeholder = "Add onboarding note for " + state.focus.path;
  noteInput.setAttribute("aria-label", "Add session note");
  const addNoteBtn = button("Add note", () => {
    const val = noteInput.value.trim();
    if (!val) return;
    ctx.dispatchAction({ op: "add_note", text: val, target: state.focus.path, author: "user" });
    noteInput.value = "";
  }, "secondary");
  host.append(el("div", "ask-row", noteInput, addNoteBtn));
  if (session.notes.length) {
    host.append(grouped(session.notes, n => {
      const row = el("div", "plain-row",
        el("span", "two", el("span", "", n.text), code(n.target + " · " + n.author)),
        button("Remove", () => ctx.dispatchAction({ op: "remove_note", id: n.id }), "link"));
      return row;
    }));
  }
  return host;
}

export function renderPanel(ctx) {
  const { state, index, file, report } = ctx;
  const defs = symbolChanges(report.graph, file).filter(changed).length;
  const deps = dependencyChanges(report.graph, file);
  const attached = report.observations.scenarios.length > 0;
  const checksTab = ["checks", "Recorded checks", recordCount(report.observations.scenarios)];
  const tabs = [
    ["changes", "File changes", deps ? defs + deps.length : null],
    ["leads", "Review leads", ctx.impact.size],
    ["limits", "Unknowns", index.counts.unknown + index.counts.errors],
    ["ask", "Ask", ctx.session.notes.length || null],
  ];
  if (report.mode === "architecture") {
    tabs.unshift(["subsystems", "Subsystems", ctx.arch?.subsystems.length ?? 0]);
  }
  if (report.trace) {
    tabs.unshift(["trace", "Trace", report.trace.matchedSpans]);
  }
  if (attached) tabs.unshift(checksTab);
  else if (report.mode !== "architecture" && !report.trace) tabs.push(checksTab);
  if (!tabs.some(([k]) => k === state.panel)) state.panel = tabs[0][0];
  strip("tabs", tabs, state.panel, key => { state.panel = key; renderPanel(ctx); });
  $("panel").replaceChildren(({ checks, changes, leads, limits, subsystems: subsystemsPanel, trace: tracePanel, ask: askPanel })[state.panel](ctx));
}

export function showPaths(ctx) {
  const { diagram, index, state, file, callMode } = ctx;
  const { path, symbol } = state.focus;
  const elements = [
    text(caption(index.graph, state.side) + " · " + (callMode ? symbol : file.path)),
    help("A source location is a lead. No execution is inferred. Select a path to bring it into the diagram."),
  ];
  function select(path) {
    state.selected = path;
    state.offset = 0;
    $("modal").close();
    ctx.refresh();
  }
  if (callMode) {
    const paths = [...pathsToSymbol(index, path, symbol)].filter(([p]) => p !== path);
    if (paths.length) elements.push(grouped(paths, ([start, steps]) => {
      const chain = el("span", "two", code(start));
      for (const site of steps) chain.append(el("small", "",
        ref(site.path, site.line) + " → " + site.name + " · " + ref(site.target, site.targetLine) +
        (site.importLine ? " via import at " + site.importLine : "") +
        (site.resolution === "candidate" ? " · candidate" : "") + (site.nested ? " · nested" : "")));
      return button(chain, () => select(start), "plain-row");
    }));
    else elements.push(text("No complete external call path was found for this declaration in " + state.side + "."));
    if (diagram.edges.length) {
      elements.push(el("h3", "", "Visible call sites"));
      for (const { site } of diagram.edges) elements.push(
        pathButton(site.path, site.line, () => ctx.navigate(site.path, site.within ?? null)));
    }
  } else {
    const data = unit(index.graph, file, state.side);
    const refs = [...(index.incoming.get(path) ?? []), ...(data?.references ?? []).map(r => ({ ...r, path }))];
    elements.push(grouped(refs.filter(r => r.target && (state.types || !r.typeOnly)), r => {
      const b = pathButton(r.path, r.line, () => select(r.path === path ? r.target : r.path));
      b.append(code("→ " + r.target), el("small", "", r.form + " · " + r.resolution + (r.typeOnly ? " · type" : "")));
      return b;
    }));
  }
  dialog(callMode ? "Static call paths" : "Local import links", ...elements);
}

export function showScope(ctx) {
  const { graph } = ctx.report;
  const verify = button("Verify report digest", async () => {
    try {
      const { sha256, ...data } = ctx.report;
      const actual = await hash(new TextEncoder().encode(JSON.stringify(data)));
      verify.textContent = actual === sha256 ? "Report digest matches" : "Report has changed";
    } catch { verify.textContent = "Digest unavailable in this browser"; }
  }, "secondary");
  const parsers = (graph.parsers ?? [graph.parser]).map(p => p.name + " " + p.version + (p.limits ? " (" + p.limits + ")" : "")).join(" · ");
  const parts = [
    text("Local commits only. This report excludes the working tree and never executes project code."),
    help(parsers + " · " + (graph.scope || "Repository root") +
      " · " + graph.limits.filesPerTree + " code files per tree · 512 KiB per file · 24 MiB combined parser input."),
  ];
  for (const side of sides) {
    const snapshot = graph[side];
    parts.push(el("h3", "", cap(side) + " · " + count(snapshot.included, "included path")), digest(snapshot.commit));
    const omitted = Object.entries(snapshot.omitted).map(([reason, n]) =>
      n + " " + reason.replace(/[A-Z]/g, c => " " + c.toLowerCase()));
    parts.push(help("Omitted files · " + (omitted.join(" · ") || "none")));
  }
  parts.push(el("h3", "", "What a link means"),
    text("A solid link uses an exact local path or local binding. A dashed link has one candidate under the built-in extension rules. Runtime resolution can differ."),
    text("The analyzer tracks top-level declarations and direct calls. Re-exports, callbacks, dynamic dispatch, aliases and build configuration can hide paths. Unknowns are incomplete by nature."),
    el("h3", "", "Report SHA-256"), digest(ctx.report.sha256), verify,
    help("This checks consistency with the embedded digest. It provides no proof of authorship or correctness."),
    help("Press / to search, Escape to retrace your choices and Tab to reach controls."));
  dialog("Scope and limits", ...parts);
}

export function showExport(ctx) {
  const { report, session } = ctx;
  const download = button("Download report JSON", () => {
    const link = el("a");
    link.download = "visualize-" + report.graph.head.commit.slice(0, 7) + ".json";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report) + "\n"], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }, "primary");
  const downloadSession = button("Export onboarding session", () => {
    const payload = exportCodebaseSession(session);
    const link = el("a");
    link.download = "visualize-session-" + report.graph.head.commit.slice(0, 7) + ".json";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2) + "\n"], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }, "secondary");
  const resumeStatus = el("p", "help", "Load a saved visualize.codebase-session/1 JSON to resume selection, fault lab and notes.");
  const picker = el("input");
  picker.type = "file";
  picker.accept = ".json";
  picker.setAttribute("aria-label", "Import onboarding session JSON");
  picker.onchange = async () => {
    const f = picker.files[0];
    if (!f || f.size > 256 * 1024) { resumeStatus.textContent = "Choose a session file up to 256 KiB."; return; }
    try {
      const parsed = JSON.parse(await f.text());
      ctx.syncFromSession(importCodebaseSession(parsed, report), true);
      $("modal").close();
    } catch (err) {
      resumeStatus.textContent = err.message;
    }
  };
  const hashVal = encodeCodebaseSessionHash(session);
  dialog("Export review & session data",
    text("The HTML and JSON contain the full comparison, including files outside the current view."),
    text("Includes repository-relative paths, declaration names, line numbers, commit IDs, hashes and any supplied scenario labels, outcomes and notes."),
    text("Excludes raw source, private log contents and local checkout paths. Inspect the metadata and your own notes before sharing."),
    digest(report.sha256),
    el("div", "ask-chips", download, downloadSession),
    el("h3", "", "Portable session hash"),
    digest(hashVal),
    el("h3", "", "Resume a saved session"),
    picker,
    resumeStatus);
}

// Keep inspected code outside the serialized report and discard it on close.
export function sourcePreview(graph, file, item, activeSide) {
  const picker = el("input");
  picker.type = "file";
  picker.setAttribute("aria-label", "Local source file");
  const output = el("div", "stack");
  output.setAttribute("role", "status");
  let generation = 0;
  picker.onchange = async () => {
    const local = picker.files[0];
    const request = ++generation;
    const order = [activeSide, ...sides.filter(s => s !== activeSide)];
    const candidates = order.filter(side => unit(graph, file, side)?.bytes === local?.size);
    const reject = () => output.replaceChildren(help("File bytes do not match either revision. No source displayed."));
    if (!local || !candidates.length) return reject();
    output.replaceChildren(help("Verifying local file…"));
    try {
      const bytes = await local.arrayBuffer();
      const sha = await hash(bytes);
      if (request !== generation || !output.isConnected) return;
      const matches = candidates.filter(side => unit(graph, file, side).sha256 === sha);
      if (!matches.length) return reject();
      const side = matches[0];
      const data = unit(graph, file, side);
      const def = item.name && data.symbols.find(s => s.name === item.name);
      const start = def?.line || (side === activeSide && item.line) || 1;
      const end = def?.end || start;
      const lines = new TextDecoder("utf-8", { fatal: true }).decode(bytes).split(/\r\n|[\r\n\u2028\u2029]/u);
      const pre = el("pre");
      pre.tabIndex = 0;
      const last = Math.min(lines.length, end + 3, start + 79);
      for (let n = Math.max(1, start - 3); n <= last; n++) {
        pre.append(el("span", n >= start && n <= end ? "hit" : "", el("b", "", String(n)), lines[n - 1]));
      }
      output.replaceChildren(help("Bytes match " + matches.join(" and ") + " · " + ref(file.path, start) +
        (last < end ? " · preview truncated" : "")), pre);
    } catch {
      if (request === generation) output.replaceChildren(help("Cannot verify this source in the current browser."));
    }
  };
  return el("div", "local-source", el("h3", "", "Inspect a local copy"),
    help("Only matching bytes open here. Source stays in this window and is omitted from exports."), picker, output);
}
