import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

export function history(t, original, edits) {
  const repo = mkdtempSync(join(tmpdir(), "visualize-tree-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=Fixture",
    "-c", "user.email=offline@example.invalid", "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", ...args],
    { encoding: "utf8", stdio: "pipe", env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LC_ALL: "C",
      GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      GIT_AUTHOR_DATE: "2026-01-01T01:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T01:00:00Z",
    } }).trim();
  git("init", "-q");
  function update(files) {
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      if (contents == null) rmSync(join(repo, path));
      else if (typeof contents === "function") contents(join(repo, path));
      else writeFileSync(join(repo, path), contents);
    }
    git("add", "-Af");
    git("commit", "-qm", "fixture", "--allow-empty");
    return git("rev-parse", "HEAD");
  }
  return { repo, base: update(original), head: update(edits) };
}

// Only test data. The scanner never invokes either example entry point.
export function comparison(t) {
  const versions = history(t, {
    "src/boundary.ts": "export function valid(n: number) { return true }\n",
    "src/wrapper.ts": 'import {valid} from "./boundary.ts";\nexport const allow = (n:number) => valid(n);\n',
    "src/intake.ts": 'import {allow} from "./wrapper.ts";\nallow(-1);\n',
    "src/report.mjs": 'import {valid as check} from "./boundary.ts";\ncheck(-1);\n',
    "src/audit.test.ts": 'import "./wrapper.ts";\nimport(provider());\n',
    "src/read-only.ts": 'throw Error("source body sentinel");',
    "docs/notes.md": "not analyzed",
  }, {
    "src/boundary.ts": "export function allowed(n: number) { return n >= 0 }\nexport function valid(n: number) { return allowed(n) }\n",
    "src/report.mjs": 'import {valid as check} from "./boundary.ts";\ncheck(-1);\ncheck(0);\n',
  });
  const logs = [];
  const record = outcome => {
    const log = Buffer.from("log-body-sentinel-" + logs.length);
    logs.push(log);
    return { outcome, sha256: createHash("sha256").update(log).digest("hex") };
  };
  const entry = { path: "src/intake.ts", label: "Intake" };
  return {
    ...versions, focus: "src/boundary.ts", symbol: "allowed",
    question: "What happens at the lower boundary?",
    observations: {
      base: versions.base, head: versions.head,
      notes: [{ side: "head", path: "src/boundary.ts", line: 1, text: "Synthetic data for the offline UI check." }],
      scenarios: [
        { input: "Negative value", entries: [
          { ...entry, base: record("pass"), head: record("fail") },
          { label: "Report", path: "src/report.mjs", head: record("fail") },
        ] },
        { input: "Zero", entries: [{ ...entry, head: record("pass") }] },
      ],
    },
    logs,
  };
}
