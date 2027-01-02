#!/usr/bin/env node
// SpaceX Mechazilla "Chopsticks" Booster Catch — Studio Director + Engine A
//
//   node examples/mechazilla-catch/build.mjs [--out <page.html>]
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
const out = outArg > 0 ? process.argv[outArg + 1] : join(ROOT, "dist", "mechazilla-catch.html");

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
  "tower_truss",
  "drawworks",
  "carriage",
  "chopstick_arms",
  "cushion_rails",
  "super_heavy",
  "grid_fins",
  "catch_pins",
  "raptor_cluster",
  "landing_plume",
];

const STEPS = [
  {
    step: 0,
    tab: "Overview",
    title: "Catching Super Heavy mid-air without legs",
    narration:
      "How does SpaceX catch a seventy-one-meter Super Heavy booster without landing legs? Look at the Stage Zero Mechazilla tower: a cable-hoisted sliding carriage swings two giant chopstick arms around the hovering rocket so two forward catch fittings settle onto shock-absorbing rails.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "hero", zoom: 0.86 },
    sim: { catchProgress: 75 },
    callouts: [
      { target: "chopstick_arms", label: "Articulating chopstick arms", place: "right" },
      { target: "catch_pins", label: "2 opposing catch fittings", place: "top" },
    ],
    tryOut: null,
  },
  {
    step: 1,
    tab: "Tower & hoist",
    title: "Steel lattice tower, drawworks, and carriage",
    narration:
      "Start with the tower. A roughly one-hundred-forty-six-meter steel lattice carries guide rails along three tower legs. Steel hoist cables loop over top crown sheaves down to a ground-level drawworks winch at the base, suspending the wrap-around carriage while hydraulic rams swing the arms.",
    focus: ["tower_truss", "drawworks", "carriage"],
    accents: { tower_truss: "cobalt", drawworks: "gold", carriage: "orange" },
    reveal: ALL_PARTS,
    camera: { preset: "tower_carriage", zoom: 1.04 },
    sim: { catchProgress: 50 },
    callouts: [
      { target: "drawworks", label: "Crown sheaves & drawworks", place: "top" },
      { target: "carriage", label: "3-leg wrap-around carriage", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 2,
    tab: "Braking burn",
    title: "Paired grid fins steer, 13 inner Raptors brake",
    narration:
      "On final descent, four electric grid fins—arranged in asymmetric pairs that leave wide one-hundred-twenty-degree gaps facing the tower—steer the booster and lock its roll alignment. Thirteen inner Raptors ignite past three-to-one thrust-to-weight, delivering over two g of net upward braking while the arms wait wide open.",
    focus: ["grid_fins", "raptor_cluster", "landing_plume"],
    accents: { grid_fins: "gold", raptor_cluster: "ember", landing_plume: "ember" },
    reveal: ALL_PARTS,
    camera: { preset: "approach_burn", zoom: 0.86 },
    sim: { catchProgress: 15 },
    callouts: [
      { target: "grid_fins", label: "120°–60° paired grid fins", place: "top" },
      { target: "landing_plume", label: "13-engine >2g net brake", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 3,
    tab: "3-engine divert",
    title: "Center Raptors steer sideways into the arms",
    narration:
      "Near the tower, the ten middle-ring landing engines shut down—the twenty outer engines stay off throughout landing—leaving only the three gimbaling center Raptors. Even on a nominal catch, the booster approaches offset from the tower for safety and actively gimbals sideways into the arms like balancing a broomstick on your palm.",
    focus: ["raptor_cluster", "landing_plume", "super_heavy"],
    accents: { raptor_cluster: "orange", landing_plume: "ember", super_heavy: "cobalt" },
    reveal: ALL_PARTS,
    camera: { preset: "tvc_gimbal", zoom: 1.24 },
    sim: { catchProgress: 50 },
    callouts: [
      { target: "raptor_cluster", label: "3 gimbaling center Raptors", place: "left" },
      { target: "landing_plume", label: "Lateral divert thrust vector", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 4,
    tab: "Arms close",
    title: "Chopsticks swing shut beneath the catch fittings",
    narration:
      "As the booster eases down toward a slow hover directly between the open arms, the hydraulic rams swing both chopsticks parallel. The arms never crush the thin stainless tank—they close just outside the nine-meter hull, directly underneath two reinforced catch fittings nestled below each sixty-degree fin pair.",
    focus: ["chopstick_arms", "catch_pins", "carriage"],
    accents: { chopstick_arms: "orange", catch_pins: "gold", carriage: "cobalt" },
    reveal: ALL_PARTS,
    camera: { preset: "arms_close", zoom: 1.28 },
    sim: { catchProgress: 75 },
    callouts: [
      { target: "catch_pins", label: "Fittings below 60° fin pairs", place: "top" },
      { target: "chopstick_arms", label: "Arms close outside hull", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 5,
    tab: "Rail touchdown",
    title: "Shock-absorbing cushion rails soak the arrest",
    narration:
      "Now the two catch fittings settle onto the inner cushion rails. Heavy shock-absorbing dampers compress to soak up the residual downward momentum as the booster's weight transfers onto the arms and the three center Raptors shut down.",
    focus: ["catch_pins", "cushion_rails"],
    accents: { catch_pins: "orange", cushion_rails: "teal" },
    reveal: ALL_PARTS,
    camera: { preset: "pin_contact", zoom: 1.56 },
    sim: { catchProgress: 86 },
    callouts: [
      { target: "catch_pins", label: "Structural catch fitting", place: "top" },
      { target: "cushion_rails", label: "Shock-absorbing dampers", place: "right" },
    ],
    tryOut: null,
  },
  {
    step: 6,
    tab: "Caught & test",
    title: "Zero thrust, full weight held on two fittings",
    narration:
      "With engines shut down, the booster's entire modeled landing weight hangs silently from just two catch fittings—supported by the carriage and drawworks. Switch to Crosswind below and scrub Approach between thirty-five and sixty percent to see how wider lateral offsets demand steeper center-Raptor gimbal authority.",
    focus: null,
    reveal: ALL_PARTS,
    camera: { preset: "caught_overview", zoom: 0.86 },
    sim: { catchProgress: 100 },
    callouts: [
      { target: "cushion_rails", label: "Dampers bearing full weight", place: "top" },
      { target: "chopstick_arms", label: "Ready to lower to mount", place: "right" },
    ],
    tryOut: {
      prompt:
        "Switch to Crosswind (7 m) below and open Tune to drag Approach between 35% and 60% — watch gimbal authority climb to steer back onto the rails.",
      checkSrc:
        "(sim) => Math.abs(sim.lateralOffsetM) >= 5 && sim.catchProgress >= 35 && sim.catchProgress <= 60 && Math.abs(sim.gimbalDeg) >= 1.5",
      successText:
        "Verified! Under a strong crosswind offset during hover approach, the 3 center Raptors deflect steeply to steer Super Heavy cleanly onto the catch rails.",
    },
  },
];

const mode = buildMode(process.argv);
const html = studioPage({
  ...(mode ? { engine: "A", mode } : {}),
  title: "How Mechazilla Catches Super Heavy",
  about: "Stage 0 chopsticks & TVC divert · 3D CAD studio",
  hint: "Drag to orbit · Scroll to zoom",
  sceneId: "mechazilla-catch",
  themeDefault: "light",
  variants: [
    {
      name: "nominal",
      label: "Nominal Divert (3 m)",
      defaults: { lateralOffsetM: 3, boosterMassT: 275, catchProgress: 75 },
    },
    {
      name: "crosswind",
      label: "Crosswind (7 m)",
      defaults: { lateralOffsetM: 7, boosterMassT: 295, catchProgress: 75 },
    },
  ],
  controls: [
    { id: "catchProgress", label: "Approach", min: 0, max: 100, step: 1, unit: "%" },
    { id: "lateralOffsetM", label: "Divert offset", min: -8, max: 8, step: 0.5, unit: " m" },
    { id: "boosterMassT", label: "Modeled mass", min: 240, max: 310, step: 5, unit: " t" },
  ],
  telemetry: [
    {
      id: "activeEngines",
      label: "Raptors",
      formatSrc: "(s) => s.activeEngines === 0 ? '0 (caught)' : `${s.activeEngines} active`",
    },
    { id: "descentMs", label: "Speed", formatSrc: "(s) => `${s.descentMs.toFixed(1)} m/s`" },
    {
      id: "gimbalDeg",
      label: "Gimbal",
      formatSrc: "(s) => `${s.gimbalDeg > 0 ? '+' : ''}${s.gimbalDeg.toFixed(1)}°`",
    },
    { id: "pinLoadKn", label: "Rail load", formatSrc: "(s) => `${s.pinLoadKn.toLocaleString()} kN`" },
  ],
  steps: STEPS,
  voice: VOICE,
  modelSrc,
  engineBundle,
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Built ${out} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
