#!/usr/bin/env node
// Explicit local snapshots keep QA offline and avoid fetching arbitrary lesson URLs.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { SOURCE_TYPES } from "../src/evidence/credibility.mjs";
import { LOOK, markLooked, needsPicture, readDrawing } from "../src/evidence/picture.mjs";
import { researchReport } from "../src/evidence/research.mjs";
import { markChecked, traceReport } from "../src/evidence/trace.mjs";
import { markQuotations, sourceHash, verifySources, requireCurrent } from "../src/evidence/source-proof.mjs";
import { extractStudioConfigFromHtml } from "../src/contracts/embedded.mjs";
import { stepCopy } from "../src/studio/evidence.mjs";
import { checkLesson } from "../src/validation/evidence-check.mjs";

// The drawing sits beside its record. Null before it exists.
function sceneBeside(file, doc) {
  if (!needsPicture(doc)) return null;
  const scene = doc.schema === "visualize.spec/1" ? file.replace(/(\.spec)?\.json$/, ".scene.mjs") : join(dirname(file), "scene.mjs");
  return existsSync(scene) ? readDrawing(resolve(scene)) : null;
}

// Accept an evidence.json record or a declarative spec, before anything is built.
function ready(file, dir) {
  const before = readFileSync(file, "utf8"), doc = JSON.parse(before);
  const list = (doc.evidence ?? doc).sources ?? [], old = JSON.stringify(list);
  let missing;
  if (dir && list.length) try { markQuotations(doc, dir); } catch (err) { missing = err.message; }
  // The saved texts stay on this computer, so the record has to say they were compared.
  if (!missing && JSON.stringify(list) !== old) writeVerified(file, before, doc, list);
  const report = researchReport(doc, { scene: sceneBeside(file, doc) });
  for (const s of report.sources) {
    console.log(`${s.status === "credible" ? "ok " : "NO "} ${s.id} · ${SOURCE_TYPES[s.type] ?? s.status} · ${s.title} · ${s.claims.length} claims`);
  }
  if (!report.ready) throw new Error("Not ready to build.\n" + report.problems.map(p => "  - " + p).join("\n"));
  if (missing) throw new Error(missing);
  for (const w of report.warnings) console.log("Reminder. " + w);
  console.log("Ready to build." + (!list.length ? " It cites no source." : dir ? " Every quotation is in its saved source." : " Add --sources <directory> to check passages against the saved text."));
}

// Put each mark beside the hash it belongs to.
function writeVerified(file, before, doc, list) {
  let after = before;
  for (const s of list) {
    after = after.replace(new RegExp(`("sha256":\\s*"${s.sha256}")(,\\s*"verified":\\s*"[0-9a-f]*")?`, "g"), (all, hash, mark, at) => {
      const id = after.slice(0, at).match(/"id":\s*"([^"]*)"(?![\s\S]*"id":)/)?.[1];
      if (id !== s.id) return all;
      const gap = after.slice(0, at).match(/\n[ \t]*$/)?.[0] ?? " ";
      return `${hash},${gap}"verified": "${s.verified}"`;
    });
  }
  if (!isDeepStrictEqual(JSON.parse(after), JSON.parse(JSON.stringify(doc)))) throw new Error("Could not record the check in " + file + ". Put id before sha256 in every source.");
  writeFileSync(file, after);
}

// Swap only one record, so the rest of a hand-formatted file stays as it was.
function writeRecord(file, before, doc, key, value, pad, old, start) {
  const block = `"${key}": ` + JSON.stringify(value, null, 2).replace(/\n/g, "\n" + pad);
  const after = old.test(before) ? before.replace(old, () => block) : before.replace(start, m => `${m}\n${pad}${block},`);
  if (!isDeepStrictEqual(JSON.parse(after), JSON.parse(JSON.stringify(doc)))) throw new Error("Could not update the record in " + file + ".");
  writeFileSync(file, after);
}
function writeTrace(file, before, doc) {
  const spec = doc.schema === "visualize.spec/1";
  writeRecord(file, before, doc, "trace", (spec ? doc.evidence : doc).trace, spec ? "    " : "  ", /"trace":\s*\{(?:[^{}]|\{[^{}]*\})*\}/, spec ? /"evidence":\s*\{/ : /\{/);
}

function lastRound(dir) {
  const rounds = existsSync(dir) ? readdirSync(dir).filter(n => /^round-\d+$/.test(n)).sort((a, b) => a.slice(6) - b.slice(6)) : [];
  if (!rounds.length) throw new Error("There are no pictures in " + dir + ". Take them with critique.mjs look <page.html> --out " + dir);
  const [facts, notes] = ["facts.json", "notes.json"].map(name => JSON.parse(readFileSync(join(dir, rounds.at(-1), name), "utf8")));
  return { facts, notes };
}

// Show the note beside its evidence, with what to ask. A look is only recorded with what was seen.
function picture(file, args) {
  const before = readFileSync(file, "utf8"), doc = JSON.parse(before), scene = sceneBeside(file, doc);
  if (args.length && (args[0] !== "--saw" || args[2] !== "--look" || args.length !== 4)) throw new Error('Use --picture <evidence.json|spec.json> [--saw "<what you saw>" --look <critique folder>]');
  if (args.length) {
    if (scene === null) throw new Error("There is no drawing beside " + file + " yet.");
    markLooked(doc, scene, args[1], lastRound(args[3]));
    writeRecord(file, before, doc, "looked", doc.picture.looked, "    ", /"looked":\s*\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*\}/, /"picture":\s*\{/);
    return console.log("Recorded. It is due again when the drawing, its note or its evidence changes.");
  }
  const claims = new Map((doc.claims ?? doc.evidence?.claims ?? []).map(c => [c.id, c]));
  for (const p of doc.picture?.parts ?? []) {
    console.log(`\n${p.part}\n  shows: ${p.shows}`);
    for (const c of (p.claims ?? []).map(id => claims.get(id)).filter(Boolean)) {
      console.log(`  - ${c.id} [${c.kind}] ${c.text}`);
      for (const [id, passage] of Object.entries(c.passages ?? {})) console.log(`      ${id}: “${passage}”`);
    }
    if (p.simplified) console.log(`  simplified: ${p.simplified}`);
  }
  const { problems, warnings } = researchReport(doc, { scene });
  for (const p of [...problems, ...warnings].filter(p => /picture|drawing/.test(p))) console.log("\n" + p);
  console.log("\nBuild the page with --preview and look at every step, what-if and slider. critique.mjs look <page.html> --out <folder> takes the pictures and measures what it can.\n" + LOOK.map((q, i) => `  ${i + 1}. ${q}`).join("\n")
    + '\nCorrect the drawing or the note, then record it with --saw "<what you saw>" --look <folder>. The finished build stops until that is done.');
}

// Show each due line beside its evidence. A line is only recorded when it is named.
function recheck(file, args) {
  const named = [], options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--line" && args[i + 1]) named.push(args[++i]);
    else if (args[i] === "--page" && args[i + 1]) { const page = extractStudioConfigFromHtml(readFileSync(args[++i], "utf8")); Object.assign(options, { steps: page.steps, page }); }
    else throw new Error("Use --recheck <evidence.json|spec.json> [--page <draft.html>] [--line <id> ...]");
  }
  const before = readFileSync(file, "utf8"), doc = JSON.parse(before);
  const model = join(dirname(file), "model.mjs");
  if (doc.schema === "visualize.spec/1") {
    if (!doc.evidence) throw new Error("This lesson has no evidence record, so there are no lines to check against one.");
  } else {
    if (!options.steps) throw new Error("A Studio lesson keeps its lines in build.mjs. Build a draft with --preview and name it with --page.");
    if (existsSync(model)) options.model = readFileSync(model, "utf8");
  }
  if (named.length) {
    writeTrace(file, before, markChecked(doc, named, options));
    const left = traceReport(doc, options).due.length;
    return console.log(`Recorded ${named.length} checked ${named.length === 1 ? "line" : "lines"}. ${left} still due.`);
  }
  const report = traceReport(doc, options);
  const claims = new Map((doc.claims ?? doc.evidence?.claims ?? []).map(c => [c.id, c]));
  const rows = [...report.due, ...report.reworded];
  for (const l of rows) {
    console.log(`\n${l.id} (${l.state})\n  ${l.text.replaceAll("\n", "\n  ")}`);
    if (l.source) console.log(`  from ${l.source}`);
    if (l.claims.length > 1 && l.claims.length === claims.size) console.log("  rests on every claim. Name fewer in evidence.uses if it needs fewer.");
    for (const c of l.claims.map(id => claims.get(id)).filter(Boolean)) {
      console.log(`  - ${c.id} [${c.kind}] ${c.text} ${c.basis}`);
      for (const [id, passage] of Object.entries(c.passages ?? {})) console.log(`      ${id}: “${passage}”`);
    }
  }
  console.log(`\n${rows.length} to read. Read each line against its evidence, correct it if needed, then record it with --line <id>.`);
}

const [input, arg, dir] = process.argv.slice(2);
try {
  if (input === "--hash" && arg) console.log(sourceHash(readFileSync(arg, "utf8")));
  else if (input === "--ready" && arg) ready(arg, dir === "--sources" ? process.argv[5] : null);
  else if (input === "--recheck" && arg) recheck(arg, process.argv.slice(4));
  else if (input === "--picture" && arg) picture(arg, process.argv.slice(4));
  else if (input === "--outline" && arg) {
    const {steps} = extractStudioConfigFromHtml(readFileSync(arg, "utf8"));
    const coverage = steps.map(step => Object.fromEntries(Object.keys(stepCopy(step)).map(key => [key, []])));
    console.log(JSON.stringify({copy:steps.map(stepCopy), coverage}, null, 2));
  } else {
    if (arg !== "--sources" || !input || !dir) throw new Error("Use --ready <evidence.json|spec.json> [--sources <directory>], --recheck <evidence.json|spec.json> [--line <id> ...], --picture <evidence.json|spec.json> [--saw '<what you saw>' --look <critique folder>], --outline <draft.html>, --hash <snapshot.txt> or <page.html> --sources <directory>");
    const config = extractStudioConfigFromHtml(readFileSync(input, "utf8"));
    if (config.preview || config.spec?.buildStatus === "preview") throw new Error("This page is a preview. Build the finished lesson, then check that file.");
    checkLesson(config);
    const matches = verifySources(config.evidence, dir);
    requireCurrent(config.evidence);
    console.log(JSON.stringify({matches, scope:"Exact text and snapshot identity. Check meaning and context independently."}, null, 2));
  }
} catch (err) {
  console.error("Source verification failed. " + err.message);
  process.exitCode = 1;
}
