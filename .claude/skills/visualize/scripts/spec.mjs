#!/usr/bin/env node
// Local CLI for declarative visualize.spec/1 authoring, validation, follow-up Q&A, and HTML compilation.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { readDrawing, requireResearch } from "../src/evidence/research.mjs";
import { planVisualWork } from "../src/spec/orchestration.mjs";
import { exploreRepresentations } from "../src/spec/concept.mjs";
import { evaluateVisualQuality } from "../src/validation/visual-quality.mjs";
import { compileSpecToStudio } from "../src/spec/compile.mjs";
import { knownComponentKinds } from "../src/spec/components.mjs";
import { answerFollowUp } from "../src/spec/followup.mjs";
import { applySpecEdit, validateSpec } from "../src/spec/schema.mjs";
import { voiceFor } from "../src/spec/speech.mjs";
import { readJson, sceneFor, voiceBeside } from "./lib/spec-files.mjs";
import { leftovers } from "./new-lesson.mjs";

const USAGE = [
  "node scripts/spec.mjs validate <spec.json>",
  "node scripts/spec.mjs edit <spec.json> --op <op> --json <patch> [--dry-run] [--out new.spec.json]",
  "node scripts/spec.mjs ask <spec.json> --question <text> [--session session.json]",
  "node scripts/spec.mjs explore <concept-or-spec.json>",
  "node scripts/spec.mjs review <spec.json> <strict.html> [--scene scene.mjs]",
  "node scripts/spec.mjs quality <spec.json>",
  "node scripts/spec.mjs plan <spec.json>",
  "node scripts/spec.mjs build <spec.json> [--strict-visual | --preview] [--scene scene.mjs] [--voice voice.json] [--sources folder] --out <new.html>",
].join("\n");

// Saved sources sit in .sources/<name>, or in the folder --sources names. They are never published.
function sourcesBeside(file, chosen) {
  const dir = chosen ?? join(dirname(file), ".sources", basename(file).replace(/(\.spec)?\.json$/, ""));
  if (!existsSync(dir)) { if (chosen) throw Error("Saved sources not found: " + dir); return undefined; }
  return dir;
}

function main() {
  const str = { type: "string" };
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { "strict-visual": { type:"boolean" }, preview: { type: "boolean" }, op: str, json: str, "dry-run": { type: "boolean" }, question: str, session: str, scene: str, voice: str, sources: str, out: str, help: { type: "boolean", short: "h" } },
  });
  if (values.help || positionals.length < 2) return console.log(USAGE);
  const [cmd, file] = positionals;
  const spec = readJson(file);

  if (cmd === "explore") {
    console.log(JSON.stringify(exploreRepresentations(spec), null, 2));
    return;
  }

  if (cmd === "review") {
    if (!positionals[2]) throw Error("Supply the exact strict HTML file for review.");
    const expected = Buffer.from(compileSpecToStudio(spec, {strictVisual:true, scenePath:sceneFor(spec,file,values.scene), voice: voiceBeside(file, values.voice)}));
    if (statSync(positionals[2]).size !== expected.length || !readFileSync(positionals[2]).equals(expected)) {
      throw Error("Review HTML differs from the strict build. Check the spec and compiler revision.");
    }
    const report = evaluateVisualQuality(spec);
    console.log(JSON.stringify({
      schema: "visualize.semantic-review/1", sceneId: spec.id,
      htmlSha256: createHash("sha256").update(expected).digest("hex"),
      mechanism: spec.concept?.mechanism ?? spec.mechanism, view: report.view,
      advisories: report.advisories, ...report.semanticReview,
    }, null, 2));
    return;
  }

  if (cmd === "quality") {
    const report = evaluateVisualQuality(spec);
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
    return;
  }

  if (cmd === "plan") {
    console.log(JSON.stringify(planVisualWork(spec), null, 2));
    return;
  }

  if (cmd === "validate") {
    validateSpec(spec, { knownKinds: knownComponentKinds() });
    console.log(JSON.stringify({ valid: true, id: spec.id, entities: spec.entities.length, relationships: spec.relationships.length, steps: spec.steps.length }, null, 2));
    return;
  }

  if (cmd === "edit") {
    if (!values.op) throw new Error("Specify --op.");
    const patch = values.json ? JSON.parse(values.json) : {};
    const baseRevision = Number.isSafeInteger(spec.revision) ? spec.revision : 0;
    const res = applySpecEdit(spec, { baseRevision, op: values.op, ...patch }, {
      dryRun: Boolean(values["dry-run"]), knownKinds: knownComponentKinds(),
    });
    if (!values["dry-run"] && values.out) {
      mkdirSync(dirname(values.out), { recursive: true });
      writeFileSync(values.out, JSON.stringify(res.spec, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    }
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "ask") {
    if (!values.question) throw new Error("Specify --question.");
    validateSpec(spec, { knownKinds: knownComponentKinds() });
    const session = values.session ? readJson(values.session, 64 * 1024) : null;
    console.log(JSON.stringify(answerFollowUp(spec, values.question, { session }), null, 2));
    return;
  }

  if (cmd === "build") {
    if (!values.out || !values.out.endsWith(".html")) throw new Error("Specify --out <new.html>.");
    if (values.preview && values["strict-visual"]) throw new Error("Choose --preview or --strict-visual.");
    const copied = values["strict-visual"] ? leftovers(spec) : [];
    if (copied.length) throw Error(copied.length + " sentences still come from the example this lesson was copied from. The first is: " + copied[0]);
    const scenePath = sceneFor(spec, file, values.scene);
    const research = requireResearch(spec, { preview: values.preview, scene: scenePath ? readDrawing(resolve(scenePath)) : undefined, snapshots: sourcesBeside(file, values.sources) });
    for (const w of research.warnings) console.error("Reminder. " + w);
    if (!research.ready) console.error("Unsourced draft. Do not share it yet.\n" + research.problems.map(p => "  - " + p).join("\n"));
    const spoken = voiceBeside(file, values.voice);
    const html = compileSpecToStudio(spec, { strictVisual: values["strict-visual"], scenePath, voice: spoken });
    const missing = spoken ? voiceFor(spec, spoken).missing.length : null;
    if (missing !== 0) console.error((spoken ? missing + " sentences have no recording. " : "This lesson is silent. ") + "Run studio-voice.mjs --from-spec " + file + ", then build again.");
    console.error(values["strict-visual"] ? "Review pending. Run spec.mjs review with the spec and built HTML before publication." : "Preview only. Use --strict-visual for export.");
    if (!spec.visual) console.error("Legacy diagram. Add a visual plan before release.");
    mkdirSync(dirname(values.out), { recursive: true });
    writeFileSync(values.out, html, { flag: "wx", mode: 0o600 });
    console.log("Built " + resolve(values.out) + " (" + (Buffer.byteLength(html) / 1024).toFixed(1) + " KB)");
    return;
  }

  throw new Error("Unknown command " + cmd + ".\n" + USAGE);
}

try {
  main();
} catch (err) {
  console.error("spec: " + (err.code === "EEXIST" ? "Output exists. Choose a new path." : err.message));
  process.exitCode = 1;
}
