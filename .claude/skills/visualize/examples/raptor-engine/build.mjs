#!/usr/bin/env node
// SpaceX Raptor 2 / Raptor Vacuum (RVac) — Studio Director + Engine A
//
//   node examples/raptor-engine/build.mjs [--out <page.html>]
//
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMode } from "../../scripts/lib/presentation.mjs";
import { studioPage } from "../../src/studio/director.mjs";

const { buildSync } = createRequire(new URL("../../package.json", import.meta.url))("esbuild");
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? process.argv[outArg + 1] : join(ROOT, "dist", "raptor-engine.html");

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
});
const engineBundle = bundleRes.outputFiles[0].text;

const ALL_PARTS = [
  "gimbal_mount",
  "lox_turbopump",
  "ch4_turbopump",
  "main_injector",
  "combustion_chamber",
  "bell_nozzle",
  "regen_cooling",
  "propellant_flow",
  "exhaust_plume",
];

const STEPS = [
  {
    step: 0,
    tab: "Overview",
    title: "Full-flow Raptor engine in cutaway",
    narration:
      "How does a SpaceX Raptor rocket engine burn fuel at three hundred bar without melting itself or wasting a drop of propellant? Look inside this cutaway: a coaxial oxygen turbopump on axis, a side-mounted methane turbopump below, a regeneratively cooled bell nozzle, and a supersonic shock-diamond jet.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "hero", zoom: 0.96 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "combustion_chamber", label: "300 bar main chamber", place: "top" },
      { target: "exhaust_plume", label: "Mach shock diamonds", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 1,
    tab: "Dual preburners",
    title: "Two preburners burn 100% of propellant",
    narration:
      "Unlike open-cycle rockets that dump pump exhaust overboard, Raptor burns nearly all its liquid oxygen with a small methane bleed in the coaxial oxygen-rich preburner, and nearly all its methane with a small oxygen bleed in the side-mounted fuel-rich preburner. One hundred percent of the propellant drives the turbopumps and still enters the main chamber.",
    focus: ["lox_turbopump", "ch4_turbopump", "propellant_flow"],
    accents: { lox_turbopump: "cobalt", ch4_turbopump: "teal", propellant_flow: "gold" },
    reveal: ALL_PARTS,
    camera: { preset: "powerheads", zoom: 1.24 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "lox_turbopump", label: "Coaxial O₂-rich preburner", place: "top" },
      { target: "ch4_turbopump", label: "Side CH₄-rich preburner", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 2,
    tab: "Regen cooling",
    title: "Cryogenic methane cools the nozzle wall",
    narration:
      "How does a thin metal bell survive a three thousand six hundred kelvin flame? Cryogenic liquid methane at minus one hundred sixty two degrees Celsius—one hundred eleven kelvin—races upstream through channels milled inside the nozzle wall, holding the metal near eight hundred twenty kelvin while preheating the fuel.",
    focus: ["regen_cooling", "bell_nozzle", "ch4_turbopump"],
    accents: { regen_cooling: "cobalt", bell_nozzle: "teal", ch4_turbopump: "teal" },
    reveal: ALL_PARTS,
    camera: { preset: "regen_side", zoom: 1.12 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "bell_nozzle", label: "Wall held near 820 K", place: "top" },
      { target: "regen_cooling", label: "−162°C (111 K) methane jacket", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 3,
    tab: "300 bar core",
    title: "Gas-on-gas mixing at 300 bar",
    narration:
      "Hot oxygen-rich gas enters straight down the centerline while fuel-rich gas curves up the side transfer duct into the coaxial swirl injector plate. Mixing gas with gas instead of liquid droplets lets the main chamber burn smoothly at three hundred bar—three hundred times sea-level air pressure.",
    focus: ["main_injector", "combustion_chamber", "propellant_flow"],
    accents: { main_injector: "gold", combustion_chamber: "ember", propellant_flow: "orange" },
    reveal: ALL_PARTS,
    camera: { preset: "core_macro", zoom: 1.46 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "main_injector", label: "Gas-on-gas swirl injector", place: "left" },
      { target: "combustion_chamber", label: "3,600 K combustion core", place: "top" },
    ],
    tryOut: null,
  },
  {
    step: 4,
    tab: "Sonic throat",
    title: "Pinching hot gas past Mach 1",
    narration:
      "Next, the converging throat chokes the scorching gas to exactly Mach 1. Once supersonic, expanding inside the widening De Laval bell paradoxically accelerates the jet past Mach 4, turning three hundred bar of chamber pressure into over two thousand two hundred kilonewtons of thrust.",
    focus: ["combustion_chamber", "bell_nozzle", "exhaust_plume"],
    accents: { combustion_chamber: "gold", bell_nozzle: "orange", exhaust_plume: "ember" },
    reveal: ALL_PARTS,
    camera: { preset: "throat_bell", zoom: 1.18 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "combustion_chamber", label: "Mach 1 sonic throat", place: "top" },
      { target: "bell_nozzle", label: "Supersonic De Laval bell", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 5,
    tab: "Mach diamonds",
    title: "Air pressure squeezes the exhaust plume",
    narration:
      "At sea level, dense outside air squeezes the exiting jet inward, triggering standing compression shock waves called Mach diamonds. As Starship climbs toward space, outside air pressure vanishes and the glowing plume blooms wide.",
    focus: ["exhaust_plume", "bell_nozzle"],
    accents: { exhaust_plume: "ember", bell_nozzle: "gold" },
    reveal: ALL_PARTS,
    camera: { preset: "plume_view", zoom: 1.02 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "bell_nozzle", label: "Expansion bell nozzle", place: "top" },
      { target: "exhaust_plume", label: "Standing Mach diamonds", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 6,
    tab: "Sea level vs space",
    title: "Stretch the bell for vacuum efficiency",
    narration:
      "Nozzle shape trades sea-level stability for space efficiency. A compact 34:1 sea-level bell delivers 338 seconds of specific impulse and 2,277 kilonewtons at launch, while a 90:1 Raptor Vacuum bell captures escaping pressure in space to reach 376 seconds and 2,531 kilonewtons. Try switching to Vacuum below.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "compare", zoom: 0.88 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "bell_nozzle", label: "Morphing expansion bell", place: "top" },
      { target: "exhaust_plume", label: "Altitude-reactive plume", place: "right" },
    ],
    tryOut: {
      prompt:
        "Switch to Vacuum (90:1) below — watch the Raptor Vacuum bell extend, Isp climb to 376 s, and thrust top 2,500 kN.",
      checkSrc:
        "(sim) => sim.nozzleAreaRatio >= 90 && sim.altitudeKm >= 60 && sim.throttlePct >= 95 && sim.thrustKn >= 2500",
      successText:
        "Verified! With a 90:1+ Raptor Vacuum bell in space at full thrust, Isp climbs past 376 s and thrust surges past 2,500 kN.",
    },
  },
];

const mode = buildMode(process.argv);
const html = studioPage({
  ...(mode ? { engine: "A", mode } : {}),
  title: "How a Raptor Rocket Engine Works",
  about: "Full-flow staged combustion · 3D CAD studio",
  hint: "Drag to orbit · Scroll to zoom",
  sceneId: "raptor-engine",
  themeDefault: "light",
  variants: [
    {
      name: "sealevel",
      label: "Sea Level (34:1)",
      defaults: { nozzleAreaRatio: 34, altitudeKm: 0, throttlePct: 100 },
    },
    {
      name: "vacuum",
      label: "Vacuum (90:1)",
      defaults: { nozzleAreaRatio: 90, altitudeKm: 80, throttlePct: 100 },
    },
  ],
  controls: [
    { id: "throttlePct", label: "Throttle", min: 40, max: 100, step: 1, unit: "%" },
    { id: "altitudeKm", label: "Altitude", min: 0, max: 100, step: 1, unit: " km" },
    { id: "nozzleAreaRatio", label: "Bell ratio", min: 34, max: 95, step: 1, unit: ":1" },
  ],
  telemetry: [
    { id: "chamberBar", label: "Chamber", formatSrc: "(s) => `${s.chamberBar} bar`" },
    { id: "ispS", label: "Isp", formatSrc: "(s) => `${s.ispS} s`" },
    { id: "thrustKn", label: "Thrust", formatSrc: "(s) => `${s.thrustKn.toLocaleString()} kN`" },
    { id: "nozzleAreaRatio", label: "Bell", formatSrc: "(s) => `${s.nozzleAreaRatio}:1`" },
  ],
  steps: STEPS,
  voice: VOICE,
  modelSrc,
  engineBundle,
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Built ${out} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
