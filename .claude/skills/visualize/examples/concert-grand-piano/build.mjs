#!/usr/bin/env node
// Standalone HTML Studio builder for "concert-grand-piano" (3D Physical CAD Studio).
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
    : join(REPO_ROOT, "dist", "concert-grand-piano.html");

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
  "rim_case",
  "soundboard",
  "harp_plate",
  "strings",
  "keyboard",
  "key_wippen",
  "repetition_lever",
  "hammer_assembly",
  "damper_assembly",
];

const STEPS = [
  {
    step: 0,
    tab: "Overview",
    title: "An eighteen-ton acoustic engine inside an ebony S-curve rim",
    narration:
      "A nine-foot concert grand piano is an acoustic machine: its gloss-ebony laminated maple rim frames a bronze-lacquered cast-iron harp under 184 kilonewtons of tension, a crowned Sitka spruce soundboard, and eighty-eight actions that launch felt hammers at five times finger speed.",
    camera: { preset: "hero", zoom: 0.94 },
    focus: null,
    reveal: ALL_PARTS,
    sim: { keyTravelPct: 86, velocityMs: 0.75, sustainPedal: 0 },
    callouts: [
      { target: "harp_plate", label: "Cast-iron harp · 184 kN load", place: "top" },
      { target: "hammer_assembly", label: "Cutaway action · 5:1 leverage", place: "right" },
    ],
  },
  {
    step: 1,
    tab: "18-Ton Harp",
    title: "Bronze-lacquered cast-iron harp plate & overstrung bass fan",
    narration:
      "Two hundred thirty steel and copper-wound strings pull with 184 kilonewtons — nearly 18.8 metric tons of tension. A bronze-lacquered cast-iron harp plate absorbs that load, while copper-wound bass strings cross diagonally over the treble fan onto the widest Sitka spruce soundboard.",
    camera: { preset: "harp", zoom: 1.22 },
    focus: ["harp_plate", "strings"],
    accents: { harp_plate: "orange", strings: "cobalt" },
    reveal: ALL_PARTS,
    sim: { keyTravelPct: 86, velocityMs: 0.85, sustainPedal: 0 },
    callouts: [
      { target: "harp_plate", label: "Cast-iron struts hold 18.8 t", place: "top" },
      { target: "strings", label: "Overstrung bass over treble fan", place: "bottom" },
    ],
  },
  {
    step: 2,
    tab: "Key & Wippen",
    title: "Ten millimeters of key dip drives fivefold hammer leverage",
    narration:
      "Pressing a key dips its front ten millimeters on the brass balance pin. The tail rises, pushing the brass capstan into the wippen beam and lifting the L-shaped escapement jack — multiplying finger speed fivefold across a forty-seven millimeter blow distance.",
    camera: { preset: "wippen", zoom: 1.78 },
    focus: ["key_wippen", "keyboard"],
    accents: { key_wippen: "cobalt", keyboard: "cobalt" },
    reveal: ALL_PARTS,
    sim: { keyTravelPct: 56, velocityMs: 0.70, sustainPedal: 0 },
    callouts: [
      { target: "key_wippen", label: "Wippen & jack · 5:1 throw", place: "top" },
    ],
  },
  {
    step: 3,
    tab: "Let-Off",
    title: "Let-off escapement releases the hammer for ballistic flight",
    narration:
      "At eighty-two percent travel — just two millimeters below the strings — the jack toe strikes the crimson let-off button and kicks clear of the leather knuckle. Shown here in an accessible front cutaway modeled on middle A4 at 440 hertz, the Merino wool hammer flies ballistically into the trichord and rebounds onto the leather backcheck without muting the note.",
    camera: { preset: "letoff", zoom: 1.72 },
    focus: ["hammer_assembly", "key_wippen", "strings"],
    accents: { hammer_assembly: "orange", key_wippen: "cobalt", strings: "gold" },
    reveal: ALL_PARTS,
    sim: { keyTravelPct: 83, velocityMs: 0.90, sustainPedal: 0 },
    callouts: [
      { target: "hammer_assembly", label: "Free flight · 2 mm let-off", place: "top" },
    ],
  },
  {
    step: 4,
    tab: "Double-Escapement",
    title: "Érard's repetition lever unlocks fourteen notes per second",
    narration:
      "Sébastien Érard's spring-loaded repetition lever unlocks concert speed. On partial release back to sixty-five percent travel, the lever cradles the leather knuckle while the jack snaps cleanly underneath — enabling fourteen notes per second. Switch to Single-Escapement to remove the repetition lever and watch the jack stay locked clear until full release.",
    camera: { preset: "double", zoom: 1.88 },
    focus: ["repetition_lever", "key_wippen", "hammer_assembly"],
    accents: { repetition_lever: "teal", key_wippen: "cobalt", hammer_assembly: "orange" },
    reveal: ALL_PARTS,
    sim: { keyTravelPct: 65, velocityMs: 0.75, sustainPedal: 0, partialRelease: true },
    callouts: [
      { target: "key_wippen", label: "Jack reset · 14/s vs 6/s", place: "top" },
    ],
  },
  {
    step: 5,
    tab: "Soundboard & Sustain",
    title: "Lifted dampers & Sitka spruce soundboard projection",
    narration:
      "Depressing the right brass sustain pedal lifts every crimson felt damper clear of the strings, stretching acoustic decay from 0.6 to 8.5 seconds. Vibrations drive down through the curved maple bridges into the Sitka spruce soundboard, projecting warm sound off the propped acoustic lid.",
    camera: { preset: "sustain", zoom: 0.88 },
    focus: ["soundboard", "damper_assembly", "strings"],
    accents: { soundboard: "gold", damper_assembly: "ember", strings: "cobalt" },
    reveal: ALL_PARTS,
    sim: { keyTravelPct: 95, velocityMs: 0.90, sustainPedal: 85 },
    callouts: [
      { target: "damper_assembly", label: "Dampers lifted · 8.5 s decay", place: "top" },
      { target: "soundboard", label: "Sitka spruce board & bridges", place: "bottom" },
    ],
    tryOut: {
      prompt:
        "Hold Key travel ≥ 92% (backcheck caught), Sustain pedal ≥ 60%, and Strike speed ≥ 1.0 m/s for ≥ 135 mJ fortissimo energy.",
      checkSrc:
        "(sim) => sim.backcheckEngaged && sim.sustainPedal >= 60 && sim.strikeEnergyMj >= 135",
      successText:
        "Full concert fortissimo! The leather backcheck prevents double-strike while lifted crimson dampers let the Sitka spruce soundboard ring for 8.5 seconds.",
    },
  },
];

const mode = buildMode(process.argv);
const html = studioPage({
  ...(mode ? { engine: "A", mode } : {}),
  title: "How an Exotic Concert Grand Piano Works",
  about: "Double-escapement action & 18-ton harp · 3D CAD",
  hint: "Drag to orbit · Scroll to zoom",
  sceneId: "concert-grand-piano",
  themeDefault: "light",
  variants: [
    {
      name: "double",
      label: VARIANTS.double.label,
      defaults: {},
    },
    {
      name: "single",
      label: VARIANTS.single.label,
      defaults: {},
    },
  ],
  controls: [
    { id: "keyTravelPct", label: "Key travel", min: 0, max: 100, step: 1, unit: "%" },
    { id: "velocityMs", label: "Strike speed", min: 0.2, max: 1.2, step: 0.05, unit: " m/s" },
    { id: "sustainPedal", label: "Sustain pedal", min: 0, max: 100, step: 5, unit: "%" },
  ],
  telemetry: [
    { id: "harpTensionKn", label: "Harp", formatSrc: "(s) => `${s.harpTensionKn} kN`" },
    { id: "hammerSpeedMs", label: "Hammer", formatSrc: "(s) => `${s.hammerSpeedMs.toFixed(1)} m/s`" },
    { id: "strikeEnergyMj", label: "Energy", formatSrc: "(s) => `${s.strikeEnergyMj.toFixed(0)} mJ`" },
    { id: "effectiveNotesPerSec", label: "Repeat", formatSrc: "(s) => `${s.effectiveNotesPerSec}/s`" },
  ],
  steps: STEPS,
  voice: VOICE,
  modelSrc,
  engineBundle,
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Built ${out} (${(Buffer.byteLength(html, "utf8") / 1024).toFixed(1)} KB)`);
