// Deterministic, zero-execution lexical extractor for Python (.py) modules.
// Limitations: tracks top-level def/async def/class declarations, static import/from
// statements, and direct lexical calls; does not evaluate decorators, metaclasses,
// dynamic __import__/importlib calls, or runtime attribute dispatch.
import { posix } from "node:path";
import { sha256 } from "./git.mjs";

export const pythonParserInfo = Object.freeze({
  name: "visualize-python-lexical",
  version: "1",
  limits: "lexical-top-level",
});

// Replace comments and string literals with spaces while preserving line breaks.
export function maskPython(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === "#") {
      while (i < n && text[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const triple = text[i + 1] === ch && text[i + 2] === ch;
      const quote = triple ? ch + ch + ch : ch;
      out += " ".repeat(quote.length);
      i += quote.length;
      while (i < n) {
        if (text[i] === "\\" && i + 1 < n) {
          out += text[i + 1] === "\n" ? " \n" : "  ";
          i += 2;
          continue;
        }
        if (triple && text.startsWith(quote, i)) {
          out += "   ";
          i += 3;
          break;
        }
        if (!triple && text[i] === ch) {
          out += " ";
          i++;
          break;
        }
        out += text[i] === "\n" ? "\n" : " ";
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function indentOf(line) {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

function parseDunderAll(rawText) {
  const m = rawText.match(/^__all__\s*=\s*[\[(]([\s\S]*?)[\])]/m);
  if (!m) return null;
  const names = new Set();
  for (const hit of m[1].matchAll(/['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g)) names.add(hit[1]);
  return names.size ? names : null;
}

export function extractPython(rawText) {
  const rawLines = rawText.split(/\r\n|\r|\n/);
  const masked = maskPython(rawText);
  const lines = masked.split(/\r\n|\r|\n/);
  const dunderAll = parseDunderAll(rawText);

  const symbols = [];
  const refs = [];
  const named = new Map();
  const bind = (name, owner) => {
    if (!name || name.length > 128) return;
    named.set(name, named.has(name) ? null : owner);
  };

  // Pass 1: top-level declarations (def, async def, class) and imports.
  const declStarts = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;
    const indent = indentOf(line);

    if (indent === 0) {
      const defMatch = /^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(line);
      const clsMatch = /^class\s+([A-Za-z_][A-Za-z0-9_]*)\b/.exec(line);
      if (defMatch || clsMatch) {
        const name = (defMatch || clsMatch)[1];
        const kind = defMatch ? "function" : "class";
        declStarts.push({ name, kind, startIdx: i });
        continue;
      }
    }

    // Parse `from <mod> import ...` (single-line, backslash-continued, and/or parenthesized multi-line)
    const fromMatch = /^from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z_][A-Za-z0-9_.]*)\s+import\s+(.*)$/.exec(trimmed);
    if (fromMatch) {
      const spec = fromMatch[1];
      let clause = fromMatch[2].trim();
      let j = i;
      while (clause.endsWith("\\") && j + 1 < lines.length) {
        clause = clause.slice(0, -1).trim() + " " + lines[++j].trim();
      }
      if (clause.includes("(") && !clause.includes(")")) {
        while (++j < lines.length) {
          clause += " " + lines[j].trim();
          if (lines[j].includes(")")) break;
        }
      }
      clause = clause.replace(/[()]/g, "").trim();
      const ref = { line: i + 1, column: indent + 1, spec, form: "py-from", typeOnly: false, bindings: [], calls: [] };
      if (clause === "*") {
        ref.bindings.push({ local: "*", imported: "*", typeOnly: false });
      } else {
        for (const part of clause.split(",")) {
          const item = /^([A-Za-z_][A-Za-z0-9_]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?$/.exec(part.trim());
          if (!item) continue;
          const imported = item[1];
          const local = item[2] ?? item[1];
          const b = { local, imported, typeOnly: false };
          ref.bindings.push(b);
          if (indent === 0) bind(local, { ref, item: b });
        }
      }
      refs.push(ref);
      i = j;
      continue;
    }

    // Parse `import a, b as c` (including backslash line continuations)
    const impMatch = /^import\s+(.+)$/.exec(trimmed);
    if (impMatch) {
      let clause = impMatch[1].trim();
      let j = i;
      while (clause.endsWith("\\") && j + 1 < lines.length) {
        clause = clause.slice(0, -1).trim() + " " + lines[++j].trim();
      }
      for (const part of clause.split(",")) {
        const item = /^([A-Za-z_][A-Za-z0-9_.]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?$/.exec(part.trim());
        if (!item) continue;
        const spec = item[1];
        const local = item[2] ?? spec.split(".")[0];
        const b = { local, imported: "*", typeOnly: false };
        const ref = { line: i + 1, column: indent + 1, spec, form: "py-import", typeOnly: false, bindings: [b], calls: [] };
        refs.push(ref);
        if (indent === 0) bind(local, { ref, item: b });
      }
      i = j;
    }
  }

  // Compute declaration end lines and build symbols.
  const lineScope = new Array(lines.length).fill(null);
  for (let idx = 0; idx < declStarts.length; idx++) {
    const { name, kind, startIdx } = declStarts[idx];
    let endIdx = startIdx;
    for (let j = startIdx + 1; j < lines.length; j++) {
      const trimmed = lines[j].trim();
      if (!trimmed) continue;
      if (indentOf(lines[j]) === 0 && !trimmed.startsWith("@")) break;
      endIdx = j;
    }
    const rawSlice = rawLines.slice(startIdx, endIdx + 1).join("\n");
    const exported = dunderAll ? dunderAll.has(name) : !name.startsWith("_");
    const sym = {
      name, kind, line: startIdx + 1, end: endIdx + 1,
      exported, default: false, digest: sha256(rawSlice), calls: [],
    };
    symbols.push(sym);
    bind(name, { symbol: sym });
    let nestedAt = null;
    for (let j = startIdx + 1; j <= endIdx; j++) {
      const trimmed = lines[j].trim();
      if (!trimmed) continue;
      const ind = indentOf(lines[j]);
      if (nestedAt !== null && ind <= nestedAt) nestedAt = null;
      if (nestedAt === null && /^(?:(?:async\s+)?def|class)\s+[A-Za-z_]/.test(trimmed)) nestedAt = ind;
      lineScope[j] = { within: kind === "function" ? name : undefined, nested: kind !== "function" || nestedAt !== null };
    }
  }

  // Pass 2: direct lexical call sites `name(` and `alias.member(`.
  const callRe = /(?<![A-Za-z0-9_.])([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_]*))?\s*\(/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || /^(?:(?:async\s+)?def|class|import|from)\s/.test(trimmed)) continue;
    const scope = lineScope[i];
    for (const m of line.matchAll(callRe)) {
      const name = m[1];
      const member = m[2];
      const owner = named.get(name);
      if (!owner) continue;
      const call = {
        line: i + 1, local: name,
        ...(scope?.nested ? { nested: true } : scope?.within ? { within: scope.within } : {}),
      };
      if (owner.symbol && !member) owner.symbol.calls.push(call);
      if (owner.ref && (!member ? owner.item.imported !== "*" : owner.item.imported === "*")) {
        owner.ref.calls.push({ ...call, imported: member ?? owner.item.imported });
      }
    }
  }

  return { symbols, refs: refs.sort((a, b) => a.line - b.line || a.column - b.column), diagnostics: [] };
}

export function resolvePythonTarget(path, spec, bindings, side) {
  if (!spec || typeof spec !== "string") return { resolution: "computed" };
  const dots = spec.match(/^\.+/)?.[0].length ?? 0;
  const modPart = spec.slice(dots);
  const segs = modPart ? modPart.split(".").filter(Boolean) : [];

  const checkBase = base => {
    const options = [base + ".py", posix.join(base, "__init__.py")];
    const hits = options.filter(p => side.files.has(p) || side.unavailable.has(p));
    if (hits.length > 1) return { resolution: "ambiguous" };
    if (!hits.length) return null;
    if (!side.files.has(hits[0])) return { resolution: "excluded" };
    return { target: hits[0] };
  };

  if (dots > 0) {
    let dir = posix.dirname(path);
    if (dir === ".") dir = "";
    for (let k = 1; k < dots; k++) {
      if (!dir) return { resolution: "outside-root" };
      dir = posix.dirname(dir);
      if (dir === ".") dir = "";
    }
    const base = segs.length ? (dir ? posix.join(dir, ...segs) : posix.join(...segs)) : dir;
    if (!base && bindings?.length === 1 && bindings[0].imported !== "*") {
      const hit = checkBase(bindings[0].imported);
      if (hit?.target) return { target: hit.target, resolution: "literal" };
    }
    const hit = base ? checkBase(base) : null;
    if (hit?.resolution) return hit;
    if (hit?.target) return { target: hit.target, resolution: "literal" };
    if (base && bindings?.length === 1 && bindings[0].imported !== "*") {
      const subHit = checkBase(posix.join(base, bindings[0].imported));
      if (subHit?.target) return { target: subHit.target, resolution: "candidate" };
    }
    return { resolution: "unresolved" };
  }

  // Absolute import: check repo root first, then src/ layout.
  const rel = posix.join(...segs);
  for (const [prefix, resKind] of [["", "literal"], ["src", "candidate"]]) {
    const base = prefix ? posix.join(prefix, rel) : rel;
    const hit = checkBase(base);
    if (hit?.resolution) return hit;
    if (hit?.target) return { target: hit.target, resolution: resKind };
  }
  return { resolution: "package-or-alias" };
}
