// Flat v4 projects and grouped projects share one case-insensitive namespace.
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const groups = ["studio", "legacy"];

function isProject(path) {
  return ["build.mjs", "scene.ts"].some(file =>
    statSync(join(path, file), { throwIfNoEntry: false })?.isFile()
  );
}

// A single lookup checks only its own slug. Bulk commands check the whole tree.
function projectIndex(base, onlyKey) {
  const projects = new Map();
  for (const group of ["", ...groups]) {
    const parent = join(base, group);
    if (!existsSync(parent)) continue;
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory() || (!group && groups.includes(entry.name))) continue;
      const key = entry.name.toLowerCase();
      if (onlyKey !== undefined && key !== onlyKey) continue;
      const path = join(parent, entry.name);
      if (!isProject(path)) continue;
      if (projects.has(key)) throw Error("Duplicate project slug: " + projects.get(key) + ", " + path);
      projects.set(key, path);
    }
  }
  return projects;
}

export function projectPath(root, slug, group) {
  if ((group !== undefined && !groups.includes(group)) || typeof slug !== "string" ||
      !/^[a-z0-9][a-z0-9_-]*$/i.test(slug) || groups.includes(slug.toLowerCase())) {
    throw Error("Invalid or reserved project slug: " + slug);
  }
  const base = join(root, "examples");
  const key = slug.toLowerCase();
  const path = projectIndex(base, key).get(key);
  if (!path) return join(base, group ?? "studio", slug);
  if (basename(path) !== slug) throw Error("Project slug differs only by case: " + basename(path));
  if (group && dirname(path) !== base && dirname(path) !== join(base, group)) {
    throw Error("Project already belongs to another group: " + path);
  }
  return path;
}

export function projectDirs(root) {
  return [...projectIndex(join(root, "examples")).values()].sort();
}
