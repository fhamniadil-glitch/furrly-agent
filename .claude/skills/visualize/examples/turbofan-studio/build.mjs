#!/usr/bin/env node
// Cutaway Turbofan — Studio Director + Engine A (Three.js Architectural CAD) Benchmark
//
//   node examples/turbofan-studio/build.mjs [--out <page.html>]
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
const out = outArg > 0 ? process.argv[outArg + 1] : join(ROOT, "dist", "turbofan-studio.html");

const voicePath = join(HERE, "voice.json");
const VOICE = !process.argv.includes("--no-voice") && existsSync(voicePath) ? JSON.parse(readFileSync(voicePath, "utf8")) : null;

// Single Source of Truth math model — reuses examples/turbofan/model.mjs formulas verbatim
const turbofanModelSrc = readFileSync(join(ROOT, "examples", "turbofan", "model.mjs"), "utf8");
const modelSrc = `${turbofanModelSrc}

function simModel(params, variant) {
  const spec = VARIANTS[variant] || VARIANTS[BASE];
  const throttlePct = params && params.throttlePct != null ? Number(params.throttlePct) : spec.cruiseThrottlePct;
  const bypassRatio = params && params.bypassRatio != null ? Number(params.bypassRatio) : spec.bypassRatio;
  return simulateEngine(spec, throttlePct, bypassRatio);
}
`;

// Bundle Engine A + Three.js + scene.mjs into one self-contained IIFE script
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
  "nacelle",
  "fan",
  "core_casing",
  "compressor",
  "combustor",
  "turbine",
  "shaft",
  "bypass_flow",
  "core_flow",
];

const CORE_ONLY_PARTS = [
  "fan",
  "core_casing",
  "compressor",
  "combustor",
  "turbine",
  "shaft",
  "core_flow",
];

const STEPS = [
  {
    step: 0,
    tab: "Overview",
    title: "Two air streams inside one cutaway",
    narration: "How does a turbofan push an aircraft forward? The fan divides the incoming air between a bypass duct and a central core.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "hero", zoom: 1.02 },
    sim: { throttlePct: 85 },
    callouts: [
      { target: "fan", label: "Giant front fan" },
      { target: "combustor", label: "Burning core" },
    ],
    tryOut: null,
  },
  {
    step: 1,
    tab: "Giant fan",
    title: "Splitting incoming air into two paths",
    narration: "The bypass ratio compares the mass of air going around the core to the mass flowing through it in the same time. Try changing the ratio in Tune.",
    focus: ["fan", "bypass_flow"],
    accents: { fan: "orange", bypass_flow: "cobalt" },
    reveal: ALL_PARTS,
    camera: { preset: "intake", zoom: 1.24 },
    sim: { throttlePct: 85 },
    callouts: [
      { target: "fan", label: "Fan blades (schematic)" },
      { target: "bypass_flow", label: "Cool outer bypass duct" },
    ],
    tryOut: null,
  },
  {
    step: 2,
    tab: "Bypass vs core",
    title: "Cool outer river vs blazing core jet",
    narration: "Both streams accelerate air backwards. Which one supplies more forward thrust in the airliner preset?",
    focus: ["bypass_flow", "core_flow"],
    accents: { bypass_flow: "cobalt", core_flow: "ember" },
    reveal: ALL_PARTS,
    camera: { preset: "bypass_side", zoom: 1.06 },
    sim: { throttlePct: 85 },
    callouts: [
      { target: "bypass_flow", label: "Cool bypass stream" },
      { target: "core_flow", label: "Compact hot core jet" },
    ],
    tryOut: null,
  },
  {
    step: 3,
    tab: "Cool push",
    title: "How the bypass ratio changes thrust",
    narration: "In the airliner preset, the model assigns eighty percent of the thrust to the fan. Change the bypass ratio to see how the split changes.",
    focus: ["bypass_flow", "fan", "nacelle"],
    accents: { bypass_flow: "cobalt", fan: "cobalt", nacelle: "cobalt" },
    reveal: ALL_PARTS,
    camera: { preset: "bypass_cutaway", zoom: 1.18 },
    sim: { throttlePct: 85 },
    callouts: [
      { target: "bypass_flow", label: "Fan contribution" },
      { target: "nacelle", label: "Bypass cowling" },
    ],
    tryOut: null,
  },
  {
    step: 4,
    tab: "Squeeze & burn",
    title: "Compression and combustion",
    narration: "Inside the core, the compressor raises the pressure of the air. Fuel burns in the compressed air and the resulting hot gas expands through the turbines.",
    focus: ["compressor", "combustor", "core_flow"],
    accents: { compressor: "gold", combustor: "ember", core_flow: "ember" },
    // Progressive Reveal: peel back the outer bypass cowling for an unobstructed macro look at the core!
    reveal: CORE_ONLY_PARTS,
    camera: { preset: "core_burner", zoom: 1.52 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "compressor", label: "Axial compressor" },
      { target: "combustor", label: "Steady annular burner" },
    ],
    tryOut: null,
  },
  {
    step: 5,
    tab: "Turbine shaft",
    title: "Hot exhaust powers the front fan",
    narration: "The turbines extract power from the hot gas. Shafts carry that power to the compressor and the front fan.",
    focus: ["turbine", "shaft", "fan"],
    accents: { turbine: "gold", shaft: "orange", fan: "orange" },
    reveal: CORE_ONLY_PARTS,
    camera: { preset: "turbine_shaft", zoom: 1.26 },
    sim: { throttlePct: 100 },
    callouts: [
      { target: "turbine", label: "Rear power turbine" },
      { target: "shaft", label: "Center drive shaft" },
    ],
    tryOut: null,
  },
  {
    step: 6,
    tab: "Airliner vs fighter",
    title: "Compare modeled thrust shares",
    narration: "Compare the two presets. In this model the bypass ratio determines the split. Changing the throttle adjusts the total push. Try making the core contribute sixty-five percent.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "compare", zoom: 0.96 },
    sim: { throttlePct: 85 },
    callouts: [
      { target: "bypass_flow", label: "Cool bypass stream" },
      { target: "core_flow", label: "Hot core exhaust" },
    ],
    tryOut: {
      prompt:
        "Set bypass to 1:1 and raise throttle to at least 90% in Tune.",
      checkSrc: "(sim) => sim.bypassRatio === 1 && sim.throttlePct >= 90",
      successText:
        "At 1:1 bypass and ≥90% throttle, the model assigns 65% of thrust to the core.",
    },
  },
];

const html = studioPage({
  mode: buildMode(process.argv),
  engine: "A",
  title: "How a Jet Engine Works",
  about: "High-bypass cutaway turbofan · Interactive 3D CAD studio",
  sceneId: "turbofan-studio",
  themeDefault: "light",
  variants: [
    { name: "airliner", label: "Airliner (8:1)", defaults: { bypassRatio: 8, throttlePct: 85 } },
    { name: "fighter", label: "Fighter (1:1)", defaults: { bypassRatio: 1, throttlePct: 85 } },
  ],
  controls: [
    { id: "throttlePct", label: "Throttle", min: 20, max: 100, step: 1, unit: "%" },
    { id: "bypassRatio", label: "Bypass ratio", min: 1, max: 10, step: 1, unit: ":1" },
  ],
  telemetry: [
    { id: "bypassRatio", label: "Bypass", formatSrc: "(s) => `${s.bypassRatio}:1`" },
    { id: "fanPushPct", label: "Fan push", formatSrc: "(s) => `${s.fanPushPct}%`" },
    { id: "corePushPct", label: "Core jet", formatSrc: "(s) => `${s.corePushPct}%`" },
    { id: "squeezeFactor", label: "Squeeze", formatSrc: "(s) => `${s.squeezeFactor}×`" },
  ],
  evidence: JSON.parse(readFileSync(join(HERE, "evidence.json"), "utf8")),
  steps: STEPS,
  voice: VOICE,
  modelSrc,
  engineBundle,
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Built ${out} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
