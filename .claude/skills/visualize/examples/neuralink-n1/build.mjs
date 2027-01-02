#!/usr/bin/env node
// Standalone HTML Studio builder for "neuralink-n1" (3D Physical CAD Studio).
//
//   node build.mjs [--out <page.html>]
//
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMode } from "../../scripts/lib/presentation.mjs";
import { studioPage } from "../../src/studio/director.mjs";
import { DEFAULTS, VARIANTS } from "./model.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../..");
const { buildSync } = createRequire(new URL("../../package.json", import.meta.url))("esbuild");

const outArg = process.argv.indexOf("--out");
const out =
  outArg > 0
    ? resolve(process.argv[outArg + 1])
    : join(REPO_ROOT, "dist", "neuralink-n1.html");

const voicePath = join(HERE, "voice.json");
const VOICE = existsSync(voicePath) ? JSON.parse(readFileSync(voicePath, "utf8")) : null;

const modelSrc = readFileSync(join(HERE, "model.mjs"), "utf8");

const bundleRes = buildSync({
  entryPoints: [join(HERE, "scene.mjs")],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  nodePaths: [join(REPO_ROOT, "node_modules")],
});
const engineBundle = bundleRes.outputFiles[0].text;

const ALL_PARTS = [
  "brain_cortex",
  "skull_section",
  "titanium_shell",
  "power_stack",
  "n1_chip",
  "neural_threads",
  "wireless_link",
];

const STEPS = [
  {
    step: 0,
    tab: "Overview",
    title: "A coin-sized bridge between thought and screen",
    narration:
      "The Neuralink implant is about the size of a stack of five quarters. It sits completely flat inside the skull beneath the skin, listening to tiny electrical whispers from the brain and beaming them wirelessly to a phone or computer.",
    camera: { preset: "hero", zoom: 0.80 },
    focus: null,
    reveal: ALL_PARTS,
    sim: { thoughtPct: 72, chargingPct: 0, cutawayPct: 75 },
    callouts: [
      { target: "titanium_shell", label: "Coin-sized titanium shell", place: "top" },
      { target: "neural_threads", label: "Flexible threads · 1,024 sensors", place: "right" },
    ],
  },
  {
    step: 1,
    tab: "Under the Skin",
    title: "Seated completely flat inside the skull — nothing sticks out",
    narration:
      "Instead of wires poking through the head, the sealed titanium shell fits flush into a quarter-sized opening in the skull bone. Once healed, normal skin and hair cover it completely, keeping body fluids sealed out for good.",
    camera: { preset: "skull", zoom: 0.94 },
    focus: ["skull_section", "titanium_shell"],
    accents: { skull_section: "gold", titanium_shell: "cobalt" },
    reveal: ALL_PARTS,
    sim: { thoughtPct: 45, chargingPct: 0, cutawayPct: 35 },
    callouts: [
      { target: "skull_section", label: "Sits flush inside skull bone", place: "left" },
      { target: "titanium_shell", label: "Hermetic waterproof seal", place: "top" },
    ],
  },
  {
    step: 2,
    tab: "Hair-Thin Threads",
    title: "Flexible threads more than ten times thinner than a human hair",
    narration:
      "From the bottom of the coin, soft plastic threads drape gently into the part of the brain that plans hand movement. Each thread is thinner than a red blood cell is wide — over ten times finer than a human hair — and a precision surgical robot weaves every one right past surface blood vessels without bruising them.",
    camera: { preset: "threads", zoom: 0.92 },
    focus: ["neural_threads", "brain_cortex"],
    accents: { neural_threads: "teal", brain_cortex: "ember" },
    reveal: ALL_PARTS,
    sim: { thoughtPct: 68, chargingPct: 0, cutawayPct: 85 },
    callouts: [
      { target: "neural_threads", label: "Threads dodge blood vessels", place: "right" },
      { target: "brain_cortex", label: "Movement area of brain", place: "left" },
    ],
  },
  {
    step: 3,
    tab: "Reading Thoughts",
    title: "Over a thousand tiny microphones catch sparks of intent",
    narration:
      "When you simply imagine sliding a mouse cursor, nearby brain cells fire crisp electrical sparks. Over a thousand microscopic gold sensors dotted along those threads inside the brain listen to the pattern and carry those sparks up into the coin — reading intent without moving a muscle.",
    camera: { preset: "sparks", zoom: 0.85 },
    focus: ["neural_threads", "brain_cortex"],
    accents: { neural_threads: "teal", brain_cortex: "cobalt" },
    reveal: ALL_PARTS,
    sim: { thoughtPct: 92, chargingPct: 0, cutawayPct: 85 },
    callouts: [
      { target: "neural_threads", label: "Sparks climb toward the chip", place: "right" },
    ],
  },
  {
    step: 4,
    tab: "The Tiny Chip",
    title: "A custom brain chip cleans up the chatter on the spot",
    narration:
      "Raw brain noise is far too huge to send over Bluetooth without draining the battery or warming up. Right inside the sealed coin, a custom ultra-low-power chip filters out background chatter, spots only the meaningful sparks, and shrinks them into a light wireless stream.",
    camera: { preset: "chip", zoom: 1.44 },
    focus: ["n1_chip"],
    accents: { n1_chip: "orange" },
    reveal: ALL_PARTS,
    sim: { thoughtPct: 84, chargingPct: 0, cutawayPct: 85 },
    callouts: [
      { target: "n1_chip", label: "Custom low-power brain chip", place: "right" },
    ],
  },
  {
    step: 5,
    tab: "Wireless & Power",
    title: "Beamed to your screen, recharged like a smartwatch",
    narration:
      "Those cleaned-up signals pass silently through the skin over Bluetooth to move a cursor in milliseconds. To recharge the all-day battery, a small magnetic puck rests gently over the scalp, sending safe wireless power straight into the flat copper coil above a thin shield that keeps the battery cool.",
    camera: { preset: "wireless", zoom: 0.78 },
    focus: ["power_stack", "wireless_link"],
    accents: { power_stack: "gold", wireless_link: "cobalt" },
    reveal: ALL_PARTS,
    sim: { thoughtPct: 75, chargingPct: 80, cutawayPct: 75 },
    callouts: [
      { target: "power_stack", label: "Copper coil · wireless charge", place: "right" },
      { target: "wireless_link", label: "Bluetooth link through skin", place: "right" },
    ],
    tryOut: {
      prompt:
        "Focus strongly on moving a cursor (Thought intent ≥ 85%) and switch to 128 Threads (Gen 2) to push signal clarity to 90% or higher.",
      checkSrc:
        "(sim) => sim.thoughtPct >= 85 && sim.variant === 'gen2' && sim.signalClarityPct >= 90",
      successText:
        "Crystal clear! Spreading 1,024 sensors across 128 slimmer threads lifted clarity past 90% and quickened cursor response.",
    },
  },
];

const mode = buildMode(process.argv);
const html = studioPage({
  ...(mode ? { engine: "A", mode } : {}),
  title: "How the Neuralink Chip Works",
  about: "Coin-sized brain implant · 1,024 tiny sensors · wireless link",
  hint: "Drag to orbit · Scroll to zoom",
  sceneId: "neuralink-n1",
  themeDefault: "light",
  variants: [
    { name: "gen1", label: VARIANTS.gen1.label, defaults: {} },
    { name: "gen2", label: VARIANTS.gen2.label, defaults: {} },
  ],
  controls: [
    { id: "thoughtPct", label: "Thought intent", min: 0, max: 100, step: 1, unit: "%" },
    { id: "chargingPct", label: "Wireless charger", min: 0, max: 100, step: 5, unit: "%" },
    { id: "cutawayPct", label: "Scalp cutaway", min: 0, max: 100, step: 5, unit: "%" },
  ],
  telemetry: [
    { id: "threadCount", label: "Threads", formatSrc: "(s) => `${s.threadCount}`" },
    { id: "signalRateHz", label: "Signals", formatSrc: "(s) => `${s.signalRateHz}/s`" },
    { id: "signalClarityPct", label: "Clarity", formatSrc: "(s) => `${s.signalClarityPct}%`" },
    {
      id: "batteryHours",
      label: "Power",
      formatSrc: "(s) => s.isCharging ? `${s.chargePowerMw} mW` : `${s.batteryHours} hrs`",
    },
  ],
  steps: STEPS,
  voice: VOICE,
  modelSrc,
  engineBundle,
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html, "utf8");
console.log(`Built ${out} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
