#!/usr/bin/env node
// LRU Cache (O(1) Hash Map + Recency Rail) — Tactile Kinetic Instrument Golden Benchmark
//
//   node examples/lru-studio/build.mjs [--out <page.html>] [--spatial --mode interactive|studio]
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
const spatial = process.argv.includes("--spatial");
const mode = buildMode(process.argv);
if (spatial && !mode) throw Error("--spatial requires --mode interactive or studio");
const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? process.argv[outArg + 1] : join(ROOT, "dist", spatial ? "lru-studio-spatial.html" : "lru-studio.html");
const voicePath = join(HERE, "voice.json");
const VOICE = !process.argv.includes("--no-voice") && existsSync(voicePath) ? JSON.parse(readFileSync(voicePath, "utf8")) : null;

/**
 * Single Source of Truth deterministic LRU Cache simulation model.
 * Replays recency order in an array over 8 operations
 * for any capacity in [2..5] and accessStep in [0..7].
 */
const modelSrc = readFileSync(join(HERE, "model.mjs"), "utf8");

// Keep both exports self-contained. Only bundle the selected runtime.
const bundleRes = buildSync({
  entryPoints: [join(HERE, spatial ? "spatial.mjs" : "scene.mjs")],
  // Omit the responsive layout entirely from legacy exports.
  inject: mode && !spatial ? [join(HERE, "phone-layout.mjs")] : [],
  define: { "import.meta.dualView": String(Boolean(mode)) },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: ["es2022"],
  minify: true,
});
const engineBundle = bundleRes.outputFiles[0].text;

// Progressive reveal layer sets (strictly 2 calm instruments + 1 tension-thread layer)
const REVEAL_STRIP = ["hashmap"];
const REVEAL_RAIL = ["hashmap", "recency_rail"];
const REVEAL_ALL = ["hashmap", "recency_rail", "threads"];

const STEPS = [
  {
    step: 0,
    tab: "Switchboard",
    title: "Expected O(1) key lookup",
    narration:
      "A hash index can locate a cache entry in constant time on average. Start with a Hash Map switchboard: each key maps straight to its slot without scanning through cached entries.",
    focus: ["hashmap"],
    reveal: REVEAL_STRIP,
    camera: { preset: "strip_focus", zoom: 1.08 },
    sim: { accessStep: 2 },
    callouts: [{ target: "slot_C_top", label: "Hash index", place: "top" }],
    tryOut: null,
  },
  {
    step: 1,
    tab: "Recency Rail",
    title: "Ordered MRU to LRU sliding track",
    narration:
      "A Hash Map alone cannot tell which item is oldest. Beneath it sits a doubly-linked recency rail: the most recently used entry rests in slot 1 on the left, while colder entries slide right toward eviction.",
    focus: ["recency_rail"],
    reveal: REVEAL_RAIL,
    camera: { preset: "rail_focus", zoom: 1.04 },
    sim: { accessStep: 2 },
    callouts: [{ target: "tile_C_bottom", label: "Most recent sits left", place: "bottom" }],
    tryOut: null,
  },
  {
    step: 2,
    tab: "Direct Thread",
    title: "Zero-scan O(1) jump from key to tile",
    narration:
      "Each occupied switchboard key holds a direct memory reference to its tile on the rail. When key C is accessed, the cache follows that single thread straight to C in one constant-time jump.",
    focus: null,
    reveal: REVEAL_ALL,
    camera: { preset: "overview", zoom: 1.0 },
    sim: { accessStep: 2 },
    callouts: [{ target: "slot_C_top", label: "Single O(1) jump", place: "top" }],
    tryOut: null,
  },
  {
    step: 3,
    tab: "Cache Hit",
    title: 'GET("A") lifts and arcs straight to slot 1',
    narration:
      'Watch a live cache hit: GET("A") depresses key A on the switchboard, follows its direct thread straight to tile A, unlinks it, and lifts it cleanly over its neighbors into slot 1.',
    focus: null,
    reveal: REVEAL_ALL,
    camera: { preset: "overview", zoom: 1.0 },
    sim: { accessStep: 3 },
    callouts: [{ target: "tile_A_bottom", label: "Lifted to slot 1", place: "bottom" }],
    tryOut: null,
  },
  {
    step: 4,
    variant: "balanced",
    tab: "Tail Eviction",
    title: 'Inserting E into a full cache',
    narration:
      'When PUT("E", 71) arrives and every cavity on the rail is full, there is no search for the coldest key. In the balanced preset, B leaves the rail and E takes slot 1.',
    focus: null,
    reveal: REVEAL_ALL,
    camera: { preset: "evict_focus", zoom: 1.0 },
    sim: { accessStep: 6 },
    callouts: [{ target: "recency_rail_evict", label: "Oldest slides off", place: "bottom" }],
    tryOut: null,
  },
  {
    step: 5,
    tab: "Capacity Lab",
    title: "Test memory pressure across capacities",
    narration:
      "Every slot you remove from the rail tightens eviction pressure. Switch to Tight Memory (Cap 3) or open Tune to drag Capacity and scrub through each access step live.",
    focus: null,
    reveal: REVEAL_ALL,
    camera: { preset: "overview", zoom: 0.98 },
    sim: { accessStep: 4 },
    callouts: [{ target: "recency_rail_evict", label: "Eviction drop-off", place: "bottom" }],
    tryOut: {
      prompt:
        "Switch to Tight Memory (Cap 3) — or drag Capacity to 2 in Tune — and scrub Access step to 6 to trigger 2+ evictions.",
      checkSrc: "(sim) => sim.capacity <= 3 && sim.accessStep === 6 && sim.evictions >= 2",
      successText:
        "At access step 6 this cache has evicted at least two entries.",
    },
  },
];

// Directional labels describe the current rank even after a slider edit.
// Keep the order readout clear and preserve each step's original evidence binding.
function spatialStep(step) {
  const callouts = step.callouts.map(c => {
    if (c.target === "recency_rail_evict") return { ...c, label: "Eviction end", place: "right" };
    if (c.target.startsWith("tile_")) return { ...c, target: "recency_head", label: "Most recent", place: "left" };
    return { ...c, target: "lookup_key", label: step.step === 0 ? "Hash index" : "Lookup key" };
  });
  return { ...step, reveal: REVEAL_ALL, callouts };
}

const html = studioPage({
  mode,
  engine: spatial ? "A" : "C",
  shortKeys: !spatial,
  title: "How an LRU Cache Works",
  about: spatial ? "Direct references and recency order · conceptual view" : "O(1) Hash Map + Recency Rail · Tactile Instrument",
  hint: spatial ? "Drag to orbit · Scroll to zoom" : "",
  sceneId: "lru-studio",
  themeDefault: "light",
  variants: [
    { name: "balanced", label: "Balanced (Cap 4)", defaults: { capacity: 4, accessStep: 2 } },
    { name: "tight", label: "Tight Memory (Cap 3)", defaults: { capacity: 3, accessStep: 2 } },
  ],
  controls: [
    { id: "capacity", label: "Capacity", min: 2, max: 5, step: 1, unit: "" },
    { id: "accessStep", label: "Access step", min: 0, max: 7, step: 1, unit: "" },
  ],
  telemetry: [
    { id: "capacity", label: "CAPACITY", formatSrc: "(s) => `${s.size}/${s.capacity}`" },
    { id: "hitRatePct", label: "HIT RATE", formatSrc: "(s) => `${s.hitRatePct}%`" },
    {
      id: "lastOp",
      label: "LAST OP",
      formatSrc: "(s) => (s.lastOp && s.lastOp.shortLabel ? s.lastOp.shortLabel : '—')",
    },
    {
      id: "evictions",
      label: "EVICTED",
      formatSrc:
        "(s) => (s.evictions > 0 && s.lastEvicted ? `${s.evictions} (${s.lastEvicted})` : String(s.evictions ?? 0))",
    },
  ],
  evidence: JSON.parse(readFileSync(join(HERE, "evidence.json"), "utf8")),
  steps: spatial ? STEPS.map(spatialStep) : STEPS,
  voice: VOICE,
  modelSrc,
  engineBundle,
});

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Built ${out} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
