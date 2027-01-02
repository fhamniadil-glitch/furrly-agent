// Deterministic, DOM-free queries shared by the outline and interactive report.
export const sides = ["base", "head"];
export const changed = file => file.change !== "unchanged" || file.resolutionChanged;
export const unit = (graph, file, side) => graph.units[file?.[side]];

export function symbolChanges(graph, file) {
  const byName = new Map();
  const incomplete = file.change === "unavailable" ||
    sides.some(side => unit(graph, file, side)?.diagnostics.length);
  for (const side of sides) for (const symbol of unit(graph, file, side)?.symbols ?? []) {
    if (!byName.has(symbol.name)) byName.set(symbol.name, { name: symbol.name, base: [], head: [] });
    byName.get(symbol.name)[side].push(symbol);
  }
  const signature = definitions => JSON.stringify(definitions.map(s => [s.kind, s.digest, s.exported, s.default, s.noCallTarget]));
  return [...byName.values()].map(item => ({
    ...item,
    change: incomplete ? "unavailable" : !item.base.length ? "added" : !item.head.length ? "removed" :
      signature(item.base) === signature(item.head) ? "unchanged" : "modified",
  }));
}

export function dependencyChanges(graph, file) {
  if (file.change === "unavailable" || sides.some(side => unit(graph, file, side)?.diagnostics.length)) return null;
  const changes = [];
  const pending = new Map();
  for (const side of sides) for (const ref of unit(graph, file, side)?.references ?? []) {
    if (!ref.target) continue;
    const key = JSON.stringify([ref.form, ref.typeOnly, ref.target, ref.resolution, ref.bindings]);
    if (side === "base") {
      if (!pending.has(key)) pending.set(key, []);
      pending.get(key).push(ref);
    } else if (pending.get(key)?.length) pending.get(key).pop();
    else changes.push({ change: "added", ...ref });
  }
  for (const refs of pending.values()) for (const ref of refs) changes.push({ change: "removed", ...ref });
  return changes;
}

const id = (path, name) => JSON.stringify([path, name]);
const push = (map, key, entry) => {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(entry);
};

export function indexGraph(graph, side) {
  const files = new Map(graph.files.map(f => [f.path, f]));
  const incoming = new Map();
  const callers = new Map();
  const definitions = new Map();
  const exported = new Map();
  const reexports = new Map();
  const counts = { literal: 0, candidate: 0, alias: 0, unknown: 0, external: 0, errors: 0 };
  for (const file of graph.files) {
    const data = unit(graph, file, side);
    if (!data) continue;
    if (data.diagnostics.length) counts.errors++;
    for (const symbol of data.symbols) {
      if (symbol.noCallTarget) continue;
      push(definitions, id(file.path, symbol.name), symbol);
      if (symbol.exported) {
        const names = new Set([symbol.default ? "default" : symbol.name, ...(symbol.exportedNames ?? [])]);
        if (symbol.default && symbol.name !== "default") names.add(symbol.name);
        for (const exportName of names) push(exported, id(file.path, exportName), { path: file.path, symbol });
      }
    }
    for (const ref of data.references) {
      if (ref.form === "re-export" && ref.target && !ref.typeOnly) {
        push(reexports, file.path, ref);
      }
    }
  }
  function resolveExport(filePath, exportName, depth = 0, visited = new Set()) {
    const key = id(filePath, exportName);
    if (depth > 6 || visited.has(key)) return null;
    visited.add(key);
    const direct = exported.get(key);
    if (direct?.length === 1) return { ...direct[0], viaBarrel: depth > 0 ? filePath : null };
    if (direct?.length > 1) return null;
    const hits = [];
    for (const ref of reexports.get(filePath) ?? []) {
      for (const b of ref.bindings ?? []) {
        if (b.typeOnly) continue;
        if (b.local === exportName && b.imported) {
          const hit = resolveExport(ref.target, b.imported, depth + 1, new Set(visited));
          if (hit) hits.push({ ...hit, viaBarrel: filePath });
        } else if (b.imported === "*" && exportName !== "default") {
          const hit = resolveExport(ref.target, exportName, depth + 1, new Set(visited));
          if (hit) hits.push({ ...hit, viaBarrel: filePath });
        }
      }
    }
    const unique = new Map(hits.map(h => [id(h.path, h.symbol.name), h]));
    return unique.size === 1 ? [...unique.values()][0] : null;
  }
  for (const { path, ...file } of graph.files) {
    const data = unit(graph, file, side);
    if (!data) continue;
    for (const symbol of data.symbols) {
      if (symbol.noCallTarget) continue;
      const key = id(path, symbol.name);
      if (definitions.get(key)?.length !== 1) continue;
      for (const call of symbol.calls) push(callers, key, {
        ...call, path, target: path, name: symbol.name, targetLine: symbol.line, resolution: "local",
      });
    }
    for (const ref of data.references) {
      if (!ref.target) {
        counts[["builtin", "package-or-alias"].includes(ref.resolution) ? "external" : "unknown"]++;
        continue;
      }
      counts[ref.resolution] = (counts[ref.resolution] ?? 0) + 1;
      push(incoming, ref.target, { ...ref, path });
      for (const call of ref.calls) {
        const hit = resolveExport(ref.target, call.imported);
        if (!hit) continue;
        const { path: targetPath, symbol, viaBarrel } = hit;
        push(callers, id(targetPath, symbol.name), {
          ...call, path, target: targetPath, name: symbol.name, targetLine: symbol.line,
          importLine: ref.line, resolution: ref.resolution,
          ...(viaBarrel ? { viaBarrel } : {}),
        });
      }
    }
  }
  return { graph, files, side, counts, incoming, callers, definitions };
}

// One shortest chain of syntactic call sites per file. Calls nested inside a
// function need not run. No barrel, alias flow, callback or dispatch guessing.
export const directCallers = (index, path, name) => index.callers.get(id(path, name)) ?? [];

export function pathsToSymbol(index, path, name) {
  const key = id(path, name);
  // Share suffixes in memory. Copy only the first path exposed for each
  // source file, even on a long chain of declarations within one module.
  const queue = [{ target: key, suffix: null }];
  const seen = new Set([key]);
  const paths = new Map();
  for (const { target, suffix } of queue) {
    for (const site of index.callers.get(target) ?? []) {
      const link = { site, suffix };
      if (!paths.has(site.path)) {
        const steps = [];
        for (let part = link; part; part = part.suffix) steps.push(part.site);
        paths.set(site.path, steps);
      }
      if (!site.within) continue;
      const parent = id(site.path, site.within);
      const defs = index.definitions.get(parent);
      if (!seen.has(parent) && defs?.length === 1 && defs[0].kind === "function") {
        seen.add(parent);
        queue.push({ target: parent, suffix: link });
      }
    }
  }
  return paths;
}

// Reverse imports are possible review leads, never assertions of runtime use.
export function possibleImpact(index, path, includeTypes = false) {
  const reached = new Map();
  const queue = [path];
  for (const target of queue) {
    for (const edge of index.incoming.get(target) ?? []) {
      if ((!includeTypes && edge.typeOnly) || reached.has(edge.path) || edge.path === path) continue;
      const prev = reached.get(target);
      reached.set(edge.path, {
        next: target, line: edge.line, distance: (prev?.distance ?? 0) + 1,
        candidate: !!(prev?.candidate || edge.resolution === "candidate"),
        typeOnly: !!(prev?.typeOnly || edge.typeOnly),
      });
      queue.push(edge.path);
    }
  }
  return reached;
}

export function cycleFor(index, path, includeTypes = false) {
  const reverse = possibleImpact(index, path, includeTypes);
  const found = new Set([path]);
  let loop = false;
  for (const from of found) {
    const data = unit(index.graph, index.files.get(from), index.side);
    for (const ref of data?.references ?? []) {
      if (!includeTypes && ref.typeOnly) continue;
      if (ref.target === path) loop = true;
      if (reverse.has(ref.target)) found.add(ref.target);
    }
  }
  return loop ? [...found].sort() : [];
}

export function defaultFocus(graph) {
  const indices = sides.map(side => indexGraph(graph, side));
  const candidates = graph.files.filter(changed);
  let highest = -1;
  let focus;
  for (const file of candidates.length ? candidates : graph.files) {
    const symbols = symbolChanges(graph, file).filter(changed);
    const score = (file.test ? 0 : 10000) + Math.max(...indices.map(i => i.incoming.get(file.path)?.length || 0));
    if (score <= highest) continue;
    highest = score;
    const symbol = symbols.find(s => s.head.some(d => d.exported)) ?? symbols[0];
    focus = { path: file.path, symbol: symbol?.name ?? null };
  }
  return focus;
}
