// Static read-only alias extraction from committed tsconfig.json and workspace package.json blobs.
// Never executes JS configs, never follows external extends, and never touches the filesystem.
import { posix } from "node:path";

const MAX_RULES = 64;
const MAX_TARGETS = 8;

// Strip // comments, /* */ comments and trailing commas without altering string contents.
export function stripJsonComments(text) {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; out += ch; continue; }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      if (i < text.length) out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

function safeJson(text) {
  try {
    const value = JSON.parse(stripJsonComments(text));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

function joinSafe(baseDir, rel) {
  if (typeof rel !== "string" || !rel || /[?#\\\p{Cc}\p{Cf}%]/u.test(rel)) return null;
  const cleaned = rel.replace(/^\.\//, "");
  const joined = baseDir ? posix.join(baseDir, cleaned) : posix.normalize(cleaned);
  if (joined === ".." || joined.startsWith("../") || joined.startsWith("/")) return null;
  return joined === "." ? "" : joined;
}

export function buildAliasTable(configs) {
  const pathRules = [];
  const baseUrls = [];
  const workspaces = new Map();

  for (const { path, text } of configs ?? []) {
    const name = posix.basename(path).toLowerCase();
    const dir = posix.dirname(path) === "." ? "" : posix.dirname(path);
    const data = safeJson(text);
    if (!data) continue;

    if (name === "tsconfig.json" || name === "jsconfig.json") {
      const opts = data.compilerOptions;
      if (!opts || typeof opts !== "object") continue;
      const base = typeof opts.baseUrl === "string" ? joinSafe(dir, opts.baseUrl) : dir;
      if (base === null) continue;
      if (typeof opts.baseUrl === "string" && baseUrls.length < 8) {
        baseUrls.push({ base, source: path });
      }
      if (opts.paths && typeof opts.paths === "object" && !Array.isArray(opts.paths)) {
        for (const [pattern, rawTargets] of Object.entries(opts.paths)) {
          if (pathRules.length >= MAX_RULES) break;
          if (!Array.isArray(rawTargets) || typeof pattern !== "string" || !pattern) continue;
          const stars = (pattern.match(/\*/g) ?? []).length;
          if (stars > 1) continue;
          const targets = rawTargets.slice(0, MAX_TARGETS)
            .filter(t => typeof t === "string" && (t.match(/\*/g) ?? []).length <= 1);
          if (!targets.length) continue;
          pathRules.push({ pattern, targets, base, source: path });
        }
      }
    } else if (name === "package.json" && dir && typeof data.name === "string" && data.name.trim()) {
      const pkgName = data.name.trim();
      if (!workspaces.has(pkgName)) {
        const entry = typeof data.module === "string" ? data.module
          : typeof data.main === "string" ? data.main
            : typeof data.exports === "string" ? data.exports
              : typeof data.exports?.["."]?.import === "string" ? data.exports["."].import
                : typeof data.exports?.["."]?.default === "string" ? data.exports["."].default
                  : typeof data.exports?.["."] === "string" ? data.exports["."]
                    : "src/index";
        workspaces.set(pkgName, {
          name: pkgName, dir, entry, source: path,
          exports: data.exports && typeof data.exports === "object" && !Array.isArray(data.exports) ? data.exports : null,
        });
      }
    }
  }
  return { pathRules, baseUrls, workspaces };
}

function exportTarget(pkg, subpath) {
  if (!subpath) return joinSafe(pkg.dir, pkg.entry);
  if (pkg.exports) {
    const key = "./" + subpath;
    const direct = pkg.exports[key];
    const resolved = typeof direct === "string" ? direct : direct?.import || direct?.default;
    if (typeof resolved === "string") return joinSafe(pkg.dir, resolved);
    for (const [pat, val] of Object.entries(pkg.exports)) {
      if (!pat.startsWith("./") || !pat.includes("*")) continue;
      const [pre, post] = pat.slice(2).split("*");
      if (subpath.startsWith(pre) && subpath.endsWith(post) && subpath.length >= pre.length + post.length) {
        const mid = subpath.slice(pre.length, subpath.length - post.length);
        const raw = typeof val === "string" ? val : val?.import || val?.default;
        if (typeof raw === "string") return joinSafe(pkg.dir, raw.replaceAll("*", () => mid));
      }
    }
  }
  return joinSafe(pkg.dir, subpath);
}

export function resolveAliasCandidates(spec, table) {
  if (!table || typeof spec !== "string" || !spec || spec.startsWith(".") || spec.startsWith("node:")) return [];
  if (/[?#\\\p{Cc}\p{Cf}%]/u.test(spec)) return [];
  const out = [];

  for (const rule of table.pathRules) {
    if (rule.pattern.includes("*")) {
      const [pre, post] = rule.pattern.split("*");
      if (spec.startsWith(pre) && spec.endsWith(post) && spec.length >= pre.length + post.length) {
        const star = spec.slice(pre.length, spec.length - post.length);
        for (const t of rule.targets) {
          const candidate = joinSafe(rule.base, t.replaceAll("*", () => star));
          if (candidate) out.push({ candidate, source: rule.source });
        }
      }
    } else if (spec === rule.pattern) {
      for (const t of rule.targets) {
        const candidate = joinSafe(rule.base, t);
        if (candidate) out.push({ candidate, source: rule.source });
      }
    }
  }

  for (const [pkgName, pkg] of table.workspaces) {
    if (spec === pkgName || spec.startsWith(pkgName + "/")) {
      const subpath = spec === pkgName ? "" : spec.slice(pkgName.length + 1);
      const candidate = exportTarget(pkg, subpath);
      if (candidate) out.push({ candidate, source: pkg.source });
    }
  }

  for (const { base, source } of table.baseUrls) {
    const candidate = joinSafe(base, spec);
    if (candidate) out.push({ candidate, source });
  }
  return out;
}
