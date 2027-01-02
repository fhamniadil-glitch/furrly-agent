#!/usr/bin/env node
// Local evaluation of observed host choices. No host APIs or conversation logs.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isMain } from "./lib/main.mjs";

const read = (path, encoding = "utf8") => readFileSync(new URL("../" + path, import.meta.url), encoding);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

export function readTrial() {
  const groups = new Map([
    ["Select the skill", "use"],
    ["Respect another format or skip the skill", "skip"],
    ["Calibrate judgment", "judge"],
  ]);
  const cases = [];
  let group;
  for (const line of read("evals/agent-selection.md").split(/\r?\n/)) {
    if (line.startsWith("## ")) group = groups.get(line.slice(3));
    const prompt = line.match(/^\d+\.\s+(.+)$/)?.[1].trim();
    if (group && prompt) cases.push({ id: sha(prompt).slice(0, 12), prompt, group });
  }
  if ([...groups.values()].some(g => !cases.some(c => c.group === g)) ||
      new Set(cases.map(c => c.id)).size !== cases.length) throw Error("Check selection prompt headings and duplicates.");
  // Stable order without grouping by expected result. The same trial works across hosts.
  cases.sort((a, b) => a.id > b.id ? -1 : 1);
  return { cases, suiteSha256: sha(JSON.stringify(cases)),
    skillSha256: sha(read("SKILL.md")), profileSha256: sha(read("agents/openai.yaml")) };
}

export function blankRun({ suiteSha256, skillSha256, profileSha256 }) {
  return { version: 1, suiteSha256, skillSha256, profileSha256, host: "", model: "", otherSkills: "unknown", observations: [] };
}

// Also embedded verbatim into the offline form. Unknown choices stay outside
// the denominators. A requested format can be violated by any host response.
export function scoreSelection(trial, run) {
  const hasKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
  if (!hasKeys(run, ["version", "suiteSha256", "skillSha256", "profileSha256", "host", "model", "otherSkills", "observations"]) ||
      run.version !== 1 || run.suiteSha256 !== trial.suiteSha256 || run.skillSha256 !== trial.skillSha256 ||
      run.profileSha256 !== trial.profileSha256) throw Error("Use a run saved with this prompt set and skill version.");
  if (![run.host, run.model].every(s => typeof s === "string" && s.length <= 80 && !/[\u0000-\u001f]/.test(s)) ||
      !["yes", "no", "unknown"].includes(run.otherSkills) || !Array.isArray(run.observations) ||
      run.observations.length > trial.cases.length) throw Error("Invalid trial settings.");
  const groups = new Map(trial.cases.map(c => [c.id, c.group]));
  const score = { host: run.host, model: run.model, otherSkills: run.otherSkills,
    recorded: run.observations.length, total: groups.size, used: 0, skipped: 0,
    missed: [], unwanted: [], unknown: [], other: 0, judgment: 0, formatChecked: 0, violations: [] };
  for (const item of run.observations) {
    if (!hasKeys(item, ["id", "selection", "format"]) || !groups.has(item.id) ||
        !["studio", "other", "none", "unknown"].includes(item.selection) ||
        !["met", "violated", "unseen"].includes(item.format)) throw Error("Invalid or duplicate observation.");
    const { id, selection, format } = item;
    const group = groups.get(id);
    groups.delete(id);
    if (format !== "unseen") score.formatChecked++;
    if (format === "violated") score.violations.push(id);
    if (selection === "other") score.other++;
    if (selection === "unknown") score.unknown.push(id);
    if (group === "judge") score.judgment++;
    else if (selection !== "unknown") {
      if (group === "use") {
        if (selection === "studio") score.used++;
        else score.missed.push(id);
      } else if (selection === "studio") score.unwanted.push(id);
      else score.skipped++;
    }
  }
  return score;
}

// Pair by immutable prompt ID, never row position or an aggregate percentage.
// A recorded format can be judged even if the selected skill is hidden.
export function compareSelection(trial, left, right) {
  const indexRun = run => {
    scoreSelection(trial, run);
    return new Map(run.observations.map(item => [item.id, item]));
  };
  const a = indexRun(left), b = indexRun(right);
  const fields = ["host", "model", "otherSkills"];
  const settings = run => Object.fromEntries(fields.map(k => [k, run[k]]));
  const selection = { confirmed: 0, gained: [], lost: [], unknown: [], discretionary: [] };
  const format = { confirmed: 0, gained: [], lost: [] };
  const result = {
    suiteSha256: trial.suiteSha256, skillSha256: trial.skillSha256, profileSha256: trial.profileSha256,
    left: settings(left), right: settings(right), settingsChanged: fields.filter(k => left[k] !== right[k]),
    paired: 0, unobserved: 0, onlyLeft: [], onlyRight: [], selection, format,
  };
  function compare(metric, id, first, second) {
    metric.confirmed++;
    if (first !== second) metric[second ? "gained" : "lost"].push(id);
  }
  for (const { id, group } of trial.cases) {
    const x = a.get(id), y = b.get(id);
    if (!x && !y) result.unobserved++;
    else if (!x || !y) result[x ? "onlyLeft" : "onlyRight"].push(id);
    else {
      result.paired++;
      if (group === "judge") selection.discretionary.push(id);
      else if (x.selection === "unknown" || y.selection === "unknown") selection.unknown.push(id);
      else {
        const desired = entry => (entry.selection === "studio") === (group === "use");
        compare(selection, id, desired(x), desired(y));
      }
      if (x.format !== "unseen" && y.format !== "unseen") {
        compare(format, id, x.format === "met", y.format === "met");
      }
    }
  }
  return result;
}

export function renderTrial(trial) {
  const data = JSON.stringify({ trial, run: blankRun(trial) }).replaceAll("<", "\\u003c");
  return read("evals/agent-selection.template.html")
    .replace("/* SCORE */", () => scoreSelection.toString())
    .replace("/* DATA */", () => data)
    .replace("MANROPE_WOFF2", () => read("src/render/fonts/manrope-latin.woff2", "base64"))
    .replace("PLEX_WOFF2", () => read("src/render/fonts/ibm-plex-mono-latin-500.woff2", "base64"))
    .replace("/* FONT LICENSES */", () => ["Manrope", "IBMPlexMono"]
      .map(name => "/* " + read("src/render/fonts/" + name + "-OFL.txt") + " */").join("\n"));
}

function readRun(path) {
  const file = statSync(path);
  if (!file.isFile() || file.size > 65536) throw Error("Use a trial JSON file up to 64 KiB.");
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch { throw Error("Cannot read trial JSON."); }
}

async function main(args) {
  const trial = readTrial();
  const [command, path] = args;
  if (args.length === 2 && command === "--score") {
    console.log(JSON.stringify(scoreSelection(trial, readRun(path)), null, 2));
  } else if (args.length === 3 && command === "--compare") {
    console.log(JSON.stringify(compareSelection(trial, readRun(path), readRun(args[2])), null, 2));
  } else if (args.length === 1 && command === "--offline") {
    const { checkOffline } = await import("./lib/selection-check.mjs");
    const report = checkOffline(trial);
    console.log(JSON.stringify(report, null, 2));
    if (report.failures.length) process.exitCode = 1;
  } else if (args.length === 2 && command === "--out" && path.endsWith(".html")) {
    const page = renderTrial(trial);
    mkdirSync(dirname(path), { recursive: true });
    try { writeFileSync(path, page, { flag: "wx" }); }
    catch (err) {
      if (err.code !== "EEXIST") throw err;
      if (statSync(path).size !== Buffer.byteLength(page) || readFileSync(path, "utf8") !== page) {
        throw Error("That file already exists. Choose a new HTML path.");
      }
    }
    console.log(trial.cases.length + " prompts · " + resolve(path));
  } else throw Error("Use --out <new.html>, --offline, --score <run.json> or --compare <left.json> <right.json>.");
}

if (isMain(import.meta.url)) {
  try { await main(process.argv.slice(2)); }
  catch (err) { console.error(err.message); process.exitCode = 1; }
}
