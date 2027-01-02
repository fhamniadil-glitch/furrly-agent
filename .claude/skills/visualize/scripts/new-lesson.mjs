#!/usr/bin/env node
// Start a new V5 lesson from a working one.
//
//   node scripts/new-lesson.mjs <slug> --topic "<question>" --from <example> [--dir <folder>]
//
// The copy already has a what-if, a comparison, a guess and voice cues that work together.
// Replace its subject. A strict build refuses sentences left over from the example.

import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { isMain } from "./lib/main.mjs";
import { projectPath } from "./lib/projects.mjs";
import { startUsage } from "./studio-usage.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const SPECS = join(ROOT, "examples", "specs");

// What each one shows how to draw. Pick by shape, not by subject.
export const STARTERS = Object.freeze({
  "jet-engine": "a machine cut open, with parts that turn and air or gas flowing through",
  zipper: "small parts that slide, press and lock together, and cloth",
  sound: "waves, a device beside a body part cut open, and a note you can hear",
  heartbeat: "soft, hollow or living things, and fluid moving through them",
  electricity: "a circuit, wires, and things moving along a path",
  "black-hole": "space, light and gravity",
  "web-request": "the Earth, places on it and trips between them",
  cache: "a process with rules that runs step by step",
  attention: "named things with stronger and weaker links",
  inflation: "amounts, shown as things you can count",
});

const listing = () => Object.entries(STARTERS).map(([name, shows]) => `  ${name.padEnd(12)} ${shows}`).join("\n");

export function starterFor(from) {
  if (!Object.hasOwn(STARTERS, from ?? "")) throw Error("Choose --from by what you need to draw:\n" + listing());
  const spec = JSON.parse(readFileSync(join(SPECS, from + ".spec.json"), "utf8"));
  // Another reading level is only for someone who asks for it.
  delete spec.depths;
  spec.requiredCapabilities = spec.requiredCapabilities.filter(name => name !== "depths-v1");
  return spec;
}

export function createLesson({ slug, topic, from, dir }) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug ?? "")) throw Error("Give the lesson a slug such as noise-cancellation.");
  if (!topic?.trim()) throw Error("Pass the question with --topic.");
  const spec = starterFor(from);
  const folder = resolve(dir ?? projectPath(ROOT, slug, "studio"));
  if (existsSync(folder) && readdirSync(folder).length) throw Error("Folder is not empty: " + folder);
  spec.id = slug;
  spec.visual.question = topic.trim();
  spec.evidence.draft = true;
  // The example's checks say nothing about the new lesson.
  delete spec.evidence.trace;
  delete spec.picture?.looked;
  for (const source of spec.evidence.sources) for (const mark of ["sha256", "verified", "accessed", "recheckBy"]) delete source[mark];
  spec.domain = "general"; // Reference cases for turbofans say nothing about another subject.
  mkdirSync(folder, { recursive: true });
  // Imports resolve from the real folder, so a linked one needs its real path.
  const here = realpathSync(folder), examples = realpathSync(SPECS);
  const scene = readFileSync(join(SPECS, from + ".scene.mjs"), "utf8").replace(/(from\s+")(\.[^"]+)(")/g, (_, a, path, b) => {
    const moved = relative(here, resolve(examples, path)).replaceAll("\\", "/");
    return a + (moved.startsWith(".") ? moved : "./" + moved) + b;
  });
  const files = { spec: join(folder, slug + ".spec.json"), scene: join(folder, slug + ".scene.mjs") };
  writeFileSync(files.spec, JSON.stringify(spec, null, 2) + "\n");
  writeFileSync(files.scene, scene);
  return { folder, ...files };
}

function words(spec) {
  const loop = Object.values(spec.learningLoop ?? {}).filter(value => typeof value === "string");
  return [...(spec.steps ?? []).map(step => step.narration), ...(spec.whatIfs ?? []).flatMap(w => [w.question, ...w.chain.map(link => link.text)]),
    ...(spec.comparisons ?? []).flatMap(c => [c.question, ...c.rows.map(row => row.text)]), ...loop].filter(Boolean);
}

/** Sentences a lesson still shares with the example it was copied from. */
export function leftovers(spec) {
  const own = words(spec);
  return [...new Set(Object.keys(STARTERS).filter(name => name !== spec.id)
    .flatMap(name => { const theirs = new Set(words(starterFor(name))); return own.filter(text => theirs.has(text)); }))];
}

function main() {
  const text = { type: "string" };
  const { positionals: [slug], values } = parseArgs({ allowPositionals: true,
    options: { topic: text, from: text, dir: text, help: { type: "boolean", short: "h" } } });
  if (values.help || !slug) {
    console.log('node scripts/new-lesson.mjs <slug> --topic "<question>" --from <example> [--dir <folder>]\n\n' + listing());
    return;
  }
  const started = Date.now();
  const { folder, spec, scene } = createLesson({ slug, ...values });
  startUsage(folder, started);
  const run = name => "node " + join(ROOT, "scripts", name);
  const html = join(folder, "draft-1.html");
  console.log(`New lesson in ${folder}
It is a copy of "${values.from}" and works now. Replace its subject, not its structure.

  Words, model, evidence   ${spec}
  Drawing                  ${scene}

Build the real thing, so that someone recognizes it at first glance. Then follow "The commands, in order"
in ${join(ROOT, "SKILL.md")}. A draft builds now:

  ${run("spec.mjs")} build ${spec} --preview --out ${html}`);
}

if (isMain(import.meta.url)) {
  try { main(); } catch (error) { console.error("new-lesson: " + error.message); process.exitCode = 1; }
}
