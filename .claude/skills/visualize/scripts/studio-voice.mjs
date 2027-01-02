#!/usr/bin/env node
// Offline Kokoro TTS narrator for Antigravity Studio pages.
//
//   node scripts/studio-voice.mjs <steps-or-config.json> --out <voice.json> [--voice af_heart] [--speed 0.95]
//   node scripts/studio-voice.mjs --from-spec <lesson.spec.json> [--out <lesson.voice.json>]   every sentence a spec lesson can say
//   node scripts/studio-voice.mjs --from-html <dist/page.html> --out <folder>/voice.json [--voice af_heart] [--speed 0.95]
//
// Extracts STUDIO_CONFIG steps & variants (or reads a JSON file), synthesizes every step's
// narration offline with kokoro-js (applying spoken-text normalization for TTS while keeping
// original crisp subtitle text in voice.json), encodes to compact AAC m4a (with WAV fallback),
// and writes:
//   { voice, variants: { [name]: [{ duration, type, audio, text }] } }

import { extractStudioConfigFromHtml, normalizeDisplayText } from "../src/contracts/embedded.mjs";
import { isMain } from "./lib/main.mjs";
export { extractStudioConfigFromHtml, normalizeDisplayText };
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const LETTER = {
  A: "ay", B: "bee", C: "see", D: "dee", E: "ee", F: "eff", G: "jee",
  H: "aitch", I: "eye", J: "jay", K: "kay", L: "ell", M: "em", N: "en",
  O: "oh", P: "pee", Q: "cue", R: "ar", S: "ess", T: "tee", U: "you",
  V: "vee", W: "double you", X: "ex", Y: "why", Z: "zee",
};

function parseArgs(argv) {
  let inputJson = null;
  let fromHtml = null;
  let fromSpec = null;
  let outPath = null;
  let voice = "af_heart";
  let speed = 0.95;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--from-html") fromHtml = argv[++i] ?? null;
    else if (arg === "--from-spec") fromSpec = argv[++i] ?? null;
    else if (arg === "--out") outPath = argv[++i] ?? null;
    else if (arg === "--voice") voice = argv[++i] ?? voice;
    else if (arg === "--speed") speed = Number(argv[++i] ?? speed);
    else if (arg === "-h" || arg === "--help") {
      console.log(
        [
          "Usage:",
          "  node scripts/studio-voice.mjs <steps-or-config.json> --out <voice.json> [--voice af_heart] [--speed 0.95]",
          "  node scripts/studio-voice.mjs --from-html <dist/page.html> --out <folder>/voice.json [--voice af_heart] [--speed 0.95]",
        ].join("\n"),
      );
      process.exit(0);
    } else if (!arg.startsWith("--") && !inputJson) {
      inputJson = arg;
    }
  }
  return { inputJson, fromHtml, fromSpec, outPath: outPath ?? fromSpec?.replace(/(\.spec)?\.json$/i, ".voice.json") ?? null, voice, speed: Number.isFinite(speed) && speed > 0 ? speed : 0.95 };
}

/**
 * Normalize technical/math/physics notation into natural spoken phrasing for Kokoro TTS,
 * without altering the crisp on-screen subtitle stored in `voice.json`.
 */
export function normalizeSpokenText(raw) {
  let out = String(raw ?? "")
    // Explicit phonetic markers from Studio narration scripts
    .replace(/\[([^\]|]+)\|[^\]]+\]/g, (_, phrase) =>
      /^[A-Z]$/.test(phrase.trim()) ? LETTER[phrase.trim()] : phrase,
    )
    .replace(/\{([A-Z])\}/g, (_, l) => LETTER[l])
    .replace(/\{([^}]+)\}/g, "$1");

  // Big-O complexity notation: O(1), O(n), O(log n), O(n log n), O(n^2), etc.
  out = out.replace(/\bO\(\s*([^)]+?)\s*\)/g, (_, inner) => {
    const expr = inner
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\^2\b|²/g, " squared")
      .replace(/\^3\b|³/g, " cubed")
      .replace(/\s*\+\s*/g, " plus ");
    return `big O of ${expr}`;
  });

  // Ratios such as 8:1, 1:1, 16:9 (skip timestamps like 12:30:45)
  out = out.replace(/(?<!\d:)\b(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\b(?!:\d)/g, "$1 to $2");

  // Multipliers such as 26×, 30x, 2.5× (avoid hex like 0x1F or CSS units like 16px)
  out = out.replace(
    /(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*(?:×|(?<![A-Za-z])[xX](?![A-Za-z0-9]))/g,
    "$1 times",
  );

  // Units and physics/math symbols
  out = out
    .replace(/[\u0394\u2206]P\b/g, "pressure drop")
    .replace(/(\d+(?:\.\d+)?)\s*[\u00b5\u03bc]m\b/g, "$1 micrometers")
    .replace(/(?<![A-Za-z])[\u00b5\u03bc]m\b/g, "micrometers")
    .replace(/(\d)\s*km\/h\b/g, "$1 kilometers per hour")
    .replace(/(\d)\s*kg\/s\b/g, "$1 kilograms per second")
    .replace(/(\d)\s*g\/kg\b/g, "$1 grams per kilogram")
    .replace(/(\d)\s*ms\b/g, "$1 milliseconds")
    .replace(/(\d)\s*K\b/g, "$1 kelvin")
    .replace(/(\d)\s*kN\b/g, "$1 kilonewtons")
    .replace(/(\d)\s*km\b/g, "$1 kilometers")
    .replace(/(\d+(?:\.\d+)?)\s*kPa\b/g, "$1 kilopascals")
    .replace(/\bkPa\b/g, "kilopascals")
    .replace(/(\d+(?:\.\d+)?)\s*m\/s\b/g, "$1 meters per second")
    .replace(/\bm\/s\b/g, "meters per second")
    .replace(/(\d+(?:\.\d+)?)\s*mm\b/g, "$1 millimeters")
    .replace(/\bmm\b/g, "millimeters")
    .replace(/(\d)\s*m\b(?!\/)/g, "$1 meters")
    .replace(/≥\s*/g, "at least ")
    .replace(/≤\s*/g, "at most ")
    .replace(/↔/g, " and ")
    .replace(/→/g, " to ");

  return out.replace(/\s+/g, " ").trim();
}

function resolveVariantSteps(config) {
  if (Array.isArray(config)) {
    return { default: config };
  }
  if (config && typeof config === "object") {
    if (Array.isArray(config.steps)) {
      const variants =
        Array.isArray(config.variants) && config.variants.length > 0
          ? config.variants.map((v) => String(v?.name ?? "default"))
          : ["default"];
      const out = {};
      for (const name of variants) {
        out[name] = config.steps.map((step) => {
          const perVariant = step?.narrationByVariant?.[name];
          return {
            ...step,
            narration: perVariant != null ? String(perVariant) : String(step?.narration ?? step?.voice ?? ""),
          };
        });
      }
      return out;
    }
    if (config.variants && typeof config.variants === "object" && !Array.isArray(config.variants)) {
      const out = {};
      for (const [name, list] of Object.entries(config.variants)) {
        if (Array.isArray(list)) out[name] = list;
      }
      if (Object.keys(out).length > 0) return out;
    }
  }
  throw new Error("Input must contain `steps` array (or be a JSON array of step objects).");
}

function encodeFloatPcmToWav(samples, rate) {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples.length * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767)));
    wav.writeInt16LE(clamped, 44 + i * 2);
  }
  return wav;
}

function encodeWavCompact(wav, tag, bitrate = 64000) {
  const base = join(tmpdir(), `studio-voice-${process.pid}-${Date.now()}-${tag}`);
  const wavPath = `${base}.wav`;
  const m4aPath = `${base}.m4a`;
  try {
    writeFileSync(wavPath, wav);
    try {
      execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", String(bitrate), wavPath, m4aPath], {
        stdio: "ignore",
      });
      return { encoded: readFileSync(m4aPath), type: "audio/mp4" };
    } catch {
      try {
        execFileSync(
          "ffmpeg",
          ["-y", "-loglevel", "error", "-i", wavPath, "-c:a", "aac", "-b:a", String(bitrate), m4aPath],
          { stdio: "ignore" },
        );
        return { encoded: readFileSync(m4aPath), type: "audio/mp4" };
      } catch {
        return { encoded: wav, type: "audio/wav" };
      }
    }
  } finally {
    rmSync(wavPath, { force: true });
    rmSync(m4aPath, { force: true });
  }
}

async function synthesizeClip(tts, rawNarration, { voice, speed, tag, lead: leadSec = 0.15, tail: tailSec = 0.35, bitrate }) {
  const displayText = normalizeDisplayText(rawNarration);
  const spokenText = normalizeSpokenText(rawNarration);
  if (!spokenText) return null;

  const generated = await tts.generate(spokenText, { voice, speed });
  const rate = generated.sampling_rate;
  const x = generated.audio;

  const lead = Math.round(leadSec * rate);
  const tail = Math.round(tailSec * rate);
  const fade = Math.min(Math.round(0.02 * rate), Math.floor(x.length / 2));
  const all = new Float32Array(lead + x.length + tail);
  all.set(x, lead);
  for (let i = 0; i < fade; i++) {
    const gain = i / fade;
    all[lead + i] *= gain;
    all[lead + x.length - 1 - i] *= gain;
  }

  const duration = Number((all.length / rate).toFixed(3));
  const wav = encodeFloatPcmToWav(all, rate);
  const { encoded, type } = encodeWavCompact(wav, tag, bitrate);

  return {
    duration,
    type,
    audio: encoded.toString("base64"),
    text: displayText,
  };
}

async function narrator() {
  try {
    return await import("kokoro-js");
  } catch {
    throw new Error("The narrator is not installed yet. Run `node scripts/setup.mjs --voice` in the skill folder once, then try again.");
  }
}

/** Loads the voice once. Returns a function that records one sentence. */
export async function createNarrator({ voice = "af_heart", speed = 0.95 } = {}) {
  const { KokoroTTS } = await narrator();
  const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
  let n = 0;
  return async sentence => {
    const { duration, type, audio } = await synthesizeClip(tts, sentence, { voice, speed, tag: "line-" + n++, lead: 0.08, tail: 0.22, bitrate: 32000 });
    return { duration, type, audio };
  };
}

// Records only sentences that are new or changed, and drops ones no longer said.
async function recordSpec(opts) {
  const { spokenSentences } = await import("../src/spec/speech.mjs");
  const { validateSpec } = await import("../src/spec/schema.mjs");
  const spec = JSON.parse(readFileSync(resolve(opts.fromSpec), "utf8")), out = resolve(opts.outPath);
  const same = existsSync(out) && realpathSync(out) === realpathSync(resolve(opts.fromSpec));
  if (same || !/\.json$/i.test(out)) throw new Error("The recordings need a .json file of their own. Name one with --out.");
  validateSpec(spec);
  const old = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
  const kept = old.voice === opts.voice && old.speed === opts.speed ? old.lines : {};
  const all = spokenSentences(spec), lines = {}, fresh = all.filter(s => !kept[s]);
  const save = () => writeFileSync(out, JSON.stringify({ voice: opts.voice, speed: opts.speed, lines: Object.fromEntries(all.filter(s => lines[s] ?? kept[s]).map(s => [s, lines[s] ?? kept[s]])) }, null, 0).replaceAll('},"', '},\n"') + "\n");
  if (fresh.length) {
    const record = await createNarrator(opts);
    for (const [i, s] of fresh.entries()) {
      lines[s] = await record(s);
      if (i % 20 === 19) { save(); console.log(`studio-voice: ${i + 1} of ${fresh.length}`); }
    }
  }
  save();
  const seconds = all.reduce((sum, s) => sum + (lines[s] ?? kept[s]).duration, 0);
  console.log(`studio-voice: ${all.length} sentences, ${fresh.length} new, ${Math.round(seconds)} seconds in ${out}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.fromSpec) return recordSpec(opts);
  if ((!opts.inputJson && !opts.fromHtml) || !opts.outPath) {
    console.error(
      "Usage: node scripts/studio-voice.mjs (<steps.json> | --from-html <page.html>) --out <voice.json> [--voice af_heart] [--speed 0.95]",
    );
    process.exit(1);
  }

  let config;
  if (opts.fromHtml) {
    const htmlPath = resolve(opts.fromHtml);
    if (!existsSync(htmlPath)) {
      console.error(`studio-voice: HTML file not found: ${htmlPath}`);
      process.exit(1);
    }
    config = extractStudioConfigFromHtml(readFileSync(htmlPath, "utf8"));
  } else {
    const jsonPath = resolve(opts.inputJson);
    if (!existsSync(jsonPath)) {
      console.error(`studio-voice: JSON file not found: ${jsonPath}`);
      process.exit(1);
    }
    config = JSON.parse(readFileSync(jsonPath, "utf8"));
  }

  const variantSteps = resolveVariantSteps(config);

  const { KokoroTTS } = await narrator();

  const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
    dtype: "q8",
    device: "cpu",
  });

  const clipCache = new Map();
  const variantsOut = {};
  let synthCount = 0;

  for (const [variantName, steps] of Object.entries(variantSteps)) {
    const tracks = [];
    for (let k = 0; k < steps.length; k++) {
      const raw = steps[k]?.narration ?? steps[k]?.voice ?? steps[k]?.text ?? "";
      const key = `${opts.voice}|${opts.speed}|${normalizeSpokenText(raw)}`;
      let clip;
      if (clipCache.has(key)) {
        clip = clipCache.get(key);
        if (clip) clip = { ...clip, text: normalizeDisplayText(raw) };
      } else {
        clip = await synthesizeClip(tts, raw, {
          voice: opts.voice,
          speed: opts.speed,
          tag: `${variantName}-${k}`,
        });
        clipCache.set(key, clip);
        if (clip) {
          synthCount += 1;
          process.stdout.write(`studio-voice: ${variantName} step ${k} -> ${clip.duration.toFixed(1)}s (${clip.type})\n`);
        }
      }
      tracks.push(clip);
    }
    variantsOut[variantName] = tracks;
  }

  const absOut = resolve(opts.outPath);
  mkdirSync(dirname(absOut), { recursive: true });
  const payload = {
    voice: opts.voice,
    variants: variantsOut,
  };
  writeFileSync(absOut, JSON.stringify(payload));
  console.log(
    `studio-voice: wrote ${absOut} (${synthCount} unique clip${synthCount === 1 ? "" : "s"}, ${Object.keys(variantsOut).length} variant${Object.keys(variantsOut).length === 1 ? "" : "s"})`,
  );
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`studio-voice: ${err?.message ?? err}`);
    process.exit(1);
  });
}
