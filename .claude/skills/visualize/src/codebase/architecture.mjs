// Deterministic, DOM-free repository architecture map: observed directory subsystems,
// Tarjan SCC cycle detection, topological layering, and bounded diagram projection.
import { changed, unit } from "./browse.mjs";

const CONTAINERS = new Set([
  "src", "lib", "packages", "apps", "services", "modules",
  "examples", "domains", "tests", "test", "scripts",
]);

export function subsystemOf(path) {
  const parts = path.split("/");
  if (parts.length <= 1) return "root";
  if (CONTAINERS.has(parts[0]) && parts.length >= 3) return parts[0] + "/" + parts[1];
  return parts[0];
}

// Tarjan's strongly connected components (deterministic order).
export function findCycles(nodeIds, edges) {
  const adj = new Map(nodeIds.map(id => [id, []]));
  for (const e of edges) adj.get(e.from)?.push(e.to);
  for (const list of adj.values()) list.sort();

  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const stack = [];
  const onStack = new Set();
  const sccs = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }
    if (lowlink.get(v) === indices.get(v)) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      sccs.push(comp.sort());
    }
  }

  for (const id of [...nodeIds].sort()) {
    if (!indices.has(id)) strongConnect(id);
  }
  const cycles = sccs.filter(c => c.length > 1 || (c.length === 1 && (adj.get(c[0])?.includes(c[0]) ?? false)));
  return { sccs, cycles };
}

export function buildArchitectureMap(index, { includeTypes = false } = {}) {
  const { graph, side } = index;
  const groups = new Map();

  for (const file of graph.files) {
    const data = unit(graph, file, side);
    if (!data) continue;
    const sub = subsystemOf(file.path);
    if (!groups.has(sub)) {
      groups.set(sub, {
        id: sub, grouping: "directory", files: [], testFiles: 0,
        changedFiles: 0, symbols: 0, incomingCount: 0, outgoingCount: 0,
        entryFiles: [], hotspots: [], inCycle: false,
      });
    }
    const g = groups.get(sub);
    g.files.push(file.path);
    if (file.test) g.testFiles++;
    if (changed(file)) g.changedFiles++;
    g.symbols += data.symbols.length;
  }

  const edgeMap = new Map();
  for (const file of graph.files) {
    const data = unit(graph, file, side);
    if (!data) continue;
    const fromSub = subsystemOf(file.path);
    const inc = (index.incoming.get(file.path) ?? []).filter(r => includeTypes || !r.typeOnly);
    if (!file.test && inc.length === 0) groups.get(fromSub).entryFiles.push(file.path);
    groups.get(fromSub).hotspots.push({ path: file.path, incoming: inc.length, test: file.test });

    for (const ref of data.references) {
      if (!ref.target || (!includeTypes && ref.typeOnly)) continue;
      const toSub = subsystemOf(ref.target);
      if (fromSub === toSub || !groups.has(toSub)) continue;
      const key = fromSub + "->" + toSub;
      if (!edgeMap.has(key)) {
        edgeMap.set(key, {
          from: fromSub, to: toSub, count: 0, literal: 0, candidate: 0, alias: 0, typeOnly: true,
          sample: { fromFile: file.path, toFile: ref.target, line: ref.line },
        });
      }
      const edge = edgeMap.get(key);
      edge.count++;
      if (ref.resolution === "literal") edge.literal++;
      else if (ref.resolution === "candidate") edge.candidate++;
      else if (ref.resolution === "alias") edge.alias++;
      if (!ref.typeOnly) edge.typeOnly = false;
    }
  }

  const edges = [...edgeMap.values()].sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  for (const e of edges) {
    groups.get(e.from).outgoingCount += e.count;
    groups.get(e.to).incomingCount += e.count;
  }

  const ids = [...groups.keys()].sort();
  const { cycles } = findCycles(ids, edges);
  const cyclicSet = new Set(cycles.flat());
  for (const g of groups.values()) {
    g.inCycle = cyclicSet.has(g.id);
    g.entryFiles.sort();
    g.hotspots = g.hotspots.filter(h => !h.test && h.incoming > 0)
      .sort((a, b) => b.incoming - a.incoming || a.path.localeCompare(b.path)).slice(0, 5);
  }

  // Assign topological layer (0 = callers/entries -> right = foundational dependencies).
  const layer = new Map(ids.map(id => [id, 0]));
  for (let pass = 0; pass < ids.length; pass++) {
    let moved = false;
    for (const e of edges) {
      if (cyclicSet.has(e.from) && cyclicSet.has(e.to)) continue;
      const next = Math.min(3, (layer.get(e.from) ?? 0) + 1);
      if (next > (layer.get(e.to) ?? 0)) { layer.set(e.to, next); moved = true; }
    }
    if (!moved) break;
  }

  const subsystems = [...groups.values()]
    .map(g => ({ ...g, layer: layer.get(g.id) ?? 0 }))
    .sort((a, b) => (b.incomingCount + b.outgoingCount + b.changedFiles * 3) - (a.incomingCount + a.outgoingCount + a.changedFiles * 3) || a.id.localeCompare(b.id));

  return { grouping: "directory", side, subsystems, edges, cycles };
}

// Project a bounded subset of subsystems (up to 9 nodes, 2-4 columns) for Engine C orthogonal layout.
export function architectureDiagram(arch, focusSubsystem = null) {
  if (!arch.subsystems.length) return null;
  const byId = new Map(arch.subsystems.map(s => [s.id, s]));
  const chosen = [];
  const picked = new Set();
  const add = id => {
    if (!id || picked.has(id) || !byId.has(id) || chosen.length >= 9) return;
    picked.add(id);
    chosen.push(byId.get(id));
  };

  if (focusSubsystem && byId.has(focusSubsystem)) {
    add(focusSubsystem);
    for (const e of arch.edges) {
      if (e.from === focusSubsystem) add(e.to);
      if (e.to === focusSubsystem) add(e.from);
    }
  }
  for (const s of arch.subsystems) add(s.id);

  // Normalize columns into contiguous 0..k (at least 2 columns for positionNodes).
  const rawCols = [...new Set(chosen.map(s => s.layer))].sort((a, b) => a - b);
  const colIndex = new Map(rawCols.map((c, i) => [c, i]));
  const perCol = new Map();
  for (const s of chosen) {
    const col = colIndex.get(s.layer);
    if (!perCol.has(col)) perCol.set(col, []);
    perCol.get(col).push(s);
  }
  // Keep at most 3 nodes per column for clean laptop vertical spacing.
  const visible = [];
  const visibleSet = new Set();
  for (const [col, items] of [...perCol.entries()].sort((a, b) => a[0] - b[0])) {
    items.slice(0, 3).forEach((s, row) => {
      visibleSet.add(s.id);
      visible.push({
        key: "sub:" + s.id,
        subsystem: s.id,
        path: s.hotspots[0]?.path ?? s.files[0],
        title: s.id,
        subLabel: s.files.length + (s.files.length === 1 ? " file" : " files") +
          (s.changedFiles ? " · " + s.changedFiles + " chg" : "") + (s.inCycle ? " · cycle" : ""),
        column: col,
        rows: [row],
        role: s.id === focusSubsystem ? "focus" : s.inCycle ? "truncated" : s.incomingCount === 0 ? "entry" : "symbol",
        present: true,
        inCycle: s.inCycle,
      });
    });
  }

  const edges = arch.edges
    .filter(e => visibleSet.has(e.from) && visibleSet.has(e.to))
    .filter(e => {
      const a = visible.find(n => n.subsystem === e.from);
      const b = visible.find(n => n.subsystem === e.to);
      return a && b && a.column !== b.column;
    })
    .map(e => {
      const a = visible.find(n => n.subsystem === e.from);
      const b = visible.find(n => n.subsystem === e.to);
      const forward = a.column < b.column;
      return {
        from: forward ? a.key : b.key,
        to: forward ? b.key : a.key,
        site: { path: e.sample.fromFile, line: e.sample.line, target: e.sample.toFile, count: e.count },
        candidate: e.literal === 0 && (e.candidate > 0 || e.alias > 0),
        typeOnly: e.typeOnly,
        reverse: !forward,
        count: e.count,
      };
    });

  const columns = Math.max(2, rawCols.length);
  const rows = Math.max(1, ...[...perCol.values()].map(list => Math.min(3, list.length)));
  return {
    kind: "architecture",
    nodes: visible,
    edges,
    columns,
    rows,
    shown: visible.length,
    total: arch.subsystems.length,
    clipped: arch.subsystems.length - visible.length,
    cycles: arch.cycles,
  };
}
