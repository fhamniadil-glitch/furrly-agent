#!/usr/bin/env node
// Helion Polaris pulsed FRC fusion generator — Studio Director + Engine A (3D CAD cutaway)
//
//   node examples/helion-polaris/build.mjs [--out <page.html>]
//
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMode } from "../../scripts/lib/presentation.mjs";
import { studioPage } from "../../src/studio/director.mjs";
import { CHALLENGE_CHECK_SRC, STEP6_OFFSET_US } from "./model.mjs";

const { buildSync } = createRequire(new URL("../../package.json", import.meta.url))("esbuild");
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(ROOT, "dist", "helion-polaris.html");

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
  nodePaths: [join(ROOT, "node_modules")],
});
const engineBundle = bundleRes.outputFiles[0].text;

const ALL_PARTS = [
  "frame",
  "formation",
  "accelerator",
  "compression",
  "capacitors",
  "current",
  "field",
  "frc_west",
  "frc_east",
  "fusion",
  "neutrons",
];

// step.sim carries only step-progression keys: the firing offset for the story beat and the
// pulse-replay beat (phaseStart held for holdS seconds, then the loopFrom..loopTo window of the
// pulse replays every loopS seconds). The fuel is owned by the active variant.
const STEPS = [
  {
    step: 0,
    tab: "The machine",
    title: "A 19 m fusion machine with no steam turbine",
    narration:
      "Helion's Polaris is a nineteen-metre pulsed fusion machine. It fires two rings of plasma at each other from opposite ends at up to a million miles per hour, crushes them with magnets in the middle, and is designed to pull electricity straight back out of those magnets, with no boiler and no steam turbine. In February 2026 Helion reported 150 million degrees Celsius and measurable deuterium–tritium fusion.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "hero", zoom: 0.9 },
    sim: { timingOffsetUs: 0, phaseStart: 0.3, holdS: 7 },
    callouts: [
      { target: "formation", label: "Formation section (wide end)", place: "top" },
      { target: "compression", label: "Central compression coils", place: "top" },
    ],
    tryOut: null,
  },
  {
    step: 1,
    tab: "Form",
    title: "Two plasma rings form at the wide ends",
    narration:
      "At each wide end, fuel gas (deuterium, plus tritium in the D-T runs) is heated into plasma, and a fast pulse through the formation coils traps it as a field-reversed configuration, or FRC: a self-contained ring of plasma current that carries its own reversed magnetic field. That ring of current is the plasma donut. One forms at each end at the same moment.",
    focus: ["formation", "frc_west", "frc_east"],
    accents: { formation: "orange", frc_west: "orange", frc_east: "orange" },
    reveal: ALL_PARTS,
    camera: { preset: "formation", zoom: 1.8 },
    sim: { timingOffsetUs: 0, phaseStart: 0.07, holdS: 7, loopFrom: 0, loopTo: 0.14, loopS: 3.5 },
    callouts: [
      { target: "frc_west", label: "FRC: a ring of plasma current", place: "right" },
      { target: "formation", label: "Formation coils", place: "left" },
    ],
    tryOut: null,
  },
  {
    step: 2,
    tab: "Accelerate",
    title: "Coils fire in sequence to launch each ring",
    narration:
      "Next, coils along each narrowing section fire one after another, shoving both rings toward the centre. Helion says they reach up to a million miles per hour, about 447 kilometres per second, so each ring crosses a metre in just over two millionths of a second. The two rings now close on each other at nearly 900 kilometres per second.",
    focus: ["accelerator", "frc_west", "frc_east"],
    accents: { accelerator: "gold", frc_west: "orange", frc_east: "orange" },
    reveal: ALL_PARTS,
    camera: { preset: "accelerate", zoom: 1.32 },
    sim: { timingOffsetUs: 0, phaseStart: 0.24, holdS: 7, loopFrom: 0.1, loopTo: 0.42, loopS: 4.5 },
    callouts: [
      { target: "accelerator", label: "Accelerator coils fire in sequence", place: "bottom" },
      { target: "frc_west", label: "Up to ~1,000,000 mph", place: "top" },
    ],
    tryOut: null,
  },
  {
    step: 3,
    tab: "Merge & squeeze",
    title: "Collide, merge, then squeeze with 15+ tesla",
    narration:
      "The rings collide dead centre and merge into one plasma at roughly ten to twenty million degrees. Then the central coils fire. Polaris's coils are designed for fifteen tesla or more, and the whole pulse is over in well under a millisecond. Squeezed faster than it can lose heat, the plasma heats roughly as the field to the four-fifths power; in this model, fifteen tesla takes it to about 150 million degrees Celsius.",
    focus: ["compression", "field", "frc_west", "frc_east"],
    accents: { compression: "gold", field: "cobalt", frc_west: "orange", frc_east: "orange" },
    reveal: ALL_PARTS,
    camera: { preset: "compress", zoom: 2.8 },
    sim: { timingOffsetUs: 0, phaseStart: 0.53, holdS: 7, loopFrom: 0.38, loopTo: 0.555, loopS: 4 },
    callouts: [
      { target: "compression", label: "15+ T compression coils", place: "top" },
      { target: "field", label: "Field lines pinch inward", place: "top" },
    ],
    tryOut: null,
  },
  {
    step: 4,
    tab: "Fusion",
    title: "Hot enough to fuse: D-T today, D-He³ for the plant",
    narration:
      "In February 2026 Helion reported that Polaris reached about thirteen kilo-electron-volts, roughly 150 million degrees Celsius, and, separately, that it measured deuterium–tritium fusion. In D-T, eighty percent of the energy leaves in a neutron that flies through the magnets as heat; only the alpha's twenty percent pushes on the field. Helion's plant fuel, deuterium–helium-3, makes far fewer neutrons and puts almost all its energy into charged particles, but needs about 200 million degrees or more, so at Polaris conditions it barely burns.",
    focus: ["fusion", "neutrons", "frc_west", "frc_east"],
    accents: { fusion: "ember", neutrons: "ember", frc_west: "gold", frc_east: "gold" },
    reveal: ALL_PARTS,
    camera: { preset: "fusion", zoom: 2.0 },
    sim: { timingOffsetUs: 0, phaseStart: 0.63, holdS: 7, loopFrom: 0.55, loopTo: 0.7, loopS: 3 },
    callouts: [
      { target: "fusion", label: "~150 M°C (about 13 keV)", place: "left" },
      { target: "neutrons", label: "Neutrons: 80% of D-T energy", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 5,
    tab: "Push back",
    title: "The plasma pushes back and current flows home",
    narration:
      "Now the hot plasma expands and shoves the magnetic field back outward. That changing field through the coils induces current, by Faraday's law, which flows back to recharge the capacitor bank. An early Helion test system recovered over 95 percent of the energy in its magnet circuit, round trip; fusion electricity from Polaris has not been published. Tokamak plant designs plan to boil water instead, and ITER makes no electricity at all.",
    focus: ["current", "capacitors", "field", "compression"],
    accents: { current: "teal", capacitors: "teal", field: "cobalt", compression: "teal" },
    reveal: ALL_PARTS,
    camera: { preset: "recovery", zoom: 1.25 },
    sim: { timingOffsetUs: 0, phaseStart: 0.72, holdS: 7, loopFrom: 0.64, loopTo: 0.9, loopS: 4.5 },
    callouts: [
      { target: "capacitors", label: "50+ MJ capacitor bank", place: "left" },
      { target: "current", label: "Induced current returns", place: "bottom" },
    ],
    tryOut: null,
  },
  {
    step: 6,
    tab: "Firing sync",
    title: "Mistime by microseconds and the rings miss the squeeze",
    narration:
      "Timing is everything. Here the east ring fires eight microseconds late, so the rings meet 1.79 metres east of centre, beyond the compression coils. The coils still fire, but the plasma barely heats, nothing fuses, and only the circuit's own stored energy flows back. Helion's planned 50-megawatt Orion plant in Malaga, Washington, licensed by the state in June 2026, aims to repeat this pulse about once to a few times per second.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "sync", zoom: 0.9 },
    sim: { timingOffsetUs: STEP6_OFFSET_US, phaseStart: 0.57, holdS: 7 },
    callouts: [
      { target: "compression", label: "Coils fire for a dead-centre hit", place: "top" },
      { target: "frc_east", label: "Where the rings merge", place: "right" },
    ],
    tryOut: {
      prompt:
        "Open Tune and drag Firing sync back to 0 µs (D-T fuel, Magnetic pinch 15 T). Land the rings dead centre and bring back the squeeze, the fusion flash and the return current.",
      // Same source the model tests exercise: inSync && fusionRelPct >= 50
      checkSrc: CHALLENGE_CHECK_SRC,
      successText:
        "Verified! The rings merge within 5 cm of centre and the full squeeze brings D-T fusion back above half of a perfect 15 T pulse, so its push-back returns current to the bank.",
    },
  },
];

const mode = buildMode(process.argv);
const html = studioPage({
  ...(mode ? { engine: "A", mode } : {}),
  title: "Helion Polaris Pulsed Fusion",
  about: "Colliding plasma rings · direct energy recovery",
  hint: "Drag to orbit · Scroll to zoom",
  sceneId: "helion-polaris",
  themeDefault: "light",
  variants: [
    { name: "dt", label: "D-T · Polaris 2026", defaults: { compressionFieldT: 15 } },
    { name: "dhe3", label: "D-He³ · plant fuel", defaults: { compressionFieldT: 15 } },
  ],
  controls: [
    { id: "timingOffsetUs", label: "Firing sync", min: -10, max: 10, step: 0.1, unit: " µs" },
    { id: "compressionFieldT", label: "Magnetic pinch", min: 5, max: 20, step: 0.5, unit: " T" },
  ],
  telemetry: [
    {
      id: "mergeOffsetCm",
      label: "Merge",
      formatSrc: "(s) => `${s.mergeOffsetCm > 0 ? '+' : ''}${s.mergeOffsetCm} cm`",
    },
    { id: "peakTempMC", label: "Peak", formatSrc: "(s) => `${s.peakTempMC} M°C`" },
    { id: "fusionRelPct", label: "Fusion rel.", formatSrc: "(s) => `${s.fusionRelPct}%`" },
    { id: "chargedSharePct", label: "Charged share", formatSrc: "(s) => `${s.chargedSharePct}%`" },
  ],
  steps: STEPS,
  voice: VOICE,
  modelSrc,
  engineBundle,
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Built ${out} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
