#!/usr/bin/env node
// Record a scene's narration with a local voice (Kokoro, open source, offline
// after a one-time model download). Writes <scene dir>/voice/<variant>.json:
// one AAC clip per step, and when each [linked phrase|ids] is spoken. The
// build embeds it, and the page offers "Listen".
//
//   node scripts/voice.mjs examples/lru [--voice af_heart] [--speed 0.95]
//
// The text never leaves the machine. Words are timed within each sentence by
// letters, which is close enough to light a part as it is named.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const dir = resolve(args.find((a) => !a.startsWith("--")) ?? "");
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const VOICE = opt("voice", "af_heart"), SPEED = Number(opt("speed", "0.95"));

const mod = await import(pathToFileURL(join(dir, "scene.ts")).href);
const only = opt("only", null);
const files = Object.fromEntries(Object.entries(mod.variants ?? { [mod.default.id]: mod.default }).filter(([n]) => !only || n === only));
const { compile } = await import(pathToFileURL(join(ROOT, "src/core/scene.ts")).href);

let KokoroTTS;
try { ({ KokoroTTS } = await import("kokoro-js")); }
catch { console.error("voice: kokoro-js is not installed. Run `node scripts/setup.mjs --voice` in the skill folder."); process.exit(1); }
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });

const parse = (say) => {
  const out = [], re = /\[([^\]|]+)\|([^\]]+)\]/g;
  let last = 0, m;
  while ((m = re.exec(say))) {
    if (m.index > last) out.push({ text: say.slice(last, m.index), ids: [] });
    out.push({ text: m[1], ids: m[2].trim().split(/\s+/) });
    last = m.index + m[0].length;
  }
  if (last < say.length) out.push({ text: say.slice(last), ids: [] });
  return out;
};

mkdirSync(join(dir, "voice"), { recursive: true });

// Single letters are a weak spot of the voice model ("A" comes out "uh", "B" as "ba"), so a letter
// that stands for a name is spoken as its sound. Authors mark it: [A|entry-A] or {A}.
const LETTER = { A: "ay", B: "bee", C: "see", D: "dee", E: "ee", F: "eff", G: "jee", H: "aitch", I: "eye", J: "jay", K: "kay", L: "ell", M: "em", N: "en", O: "oh", P: "pee", Q: "cue", R: "ar", S: "ess", T: "tee", U: "you", V: "vee", W: "double you", X: "ex", Y: "why", Z: "zee" };
const speak = (text, linked) => text
  .replace(/\{([A-Z])\}/g, (_, l) => LETTER[l])
  .replace(/\{([^}]+)\}/g, "$1")
  .replace(linked ? /^([A-Z])$/ : /(?!)/, (l) => LETTER[l]);

for (const [name, scene] of Object.entries(files)) {
  const steps = compile(scene).steps;
  if (!steps.some((s) => s.voice)) { console.log(`${name}: no voice() in the scene, skipped`); continue; }
  const tracks = [];
  for (const [k, step] of steps.entries()) {
    let plain = "";
    const links = [];
    for (const seg of parse(step.voice ?? "")) {
      const said = speak(seg.text, seg.ids.length > 0);
      if (seg.ids.length) links.push({ from: plain.length, to: plain.length + said.length, ids: seg.ids });
      plain += said;
    }
    if (!plain.trim()) { tracks.push(null); continue; }
    // One pass for the whole step, so the voice keeps its own rhythm and sentence melody.
    const audio = await tts.generate(plain, { voice: VOICE, speed: SPEED });
    const rate = audio.sampling_rate, x = audio.audio;
    // Nothing is trimmed. A little silence at each end keeps the encoder's lead-in off the speech,
    // and a short fade keeps the edges free of clicks.
    const lead = Math.round(0.15 * rate), tail = Math.round(0.35 * rate), fade = Math.round(0.02 * rate);
    const all = new Float32Array(lead + x.length + tail);
    all.set(x, lead);
    for (let i = 0; i < fade; i++) { all[lead + i] *= i / fade; all[lead + x.length - 1 - i] *= i / fade; }
    const t = all.length / rate;
    // When each phrase is spoken: letters share the speech time, pauses weigh more than letters.
    const weight = (c) => (/[a-z0-9]/i.test(c) ? 1 : c === "," ? 3 : /[.!?:]/.test(c) ? 7 : 0.4);
    const w = [...plain].map(weight), total = w.reduce((a, b) => a + b, 0), speech = x.length / rate;
    const at = []; let acc = 0;
    [...plain].forEach((_, i) => { at[i] = 0.15 + (acc / total) * speech; acc += w[i]; });
    at[plain.length] = 0.15 + speech;
    const wav = Buffer.alloc(44 + all.length * 2);
    wav.write("RIFF", 0); wav.writeUInt32LE(36 + all.length * 2, 4); wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(all.length * 2, 40);
    all.forEach((v, i) => wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2));
    const tmp = join(dir, "voice", `.${name}-${k}`);
    writeFileSync(`${tmp}.wav`, wav);
    let encoded, type;
    try { execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "64000", `${tmp}.wav`, `${tmp}.m4a`], { stdio: "ignore" }); encoded = readFileSync(`${tmp}.m4a`); type = "audio/mp4"; }
    catch { encoded = wav; type = "audio/wav"; }
    rmSync(`${tmp}.wav`, { force: true }); rmSync(`${tmp}.m4a`, { force: true });
    tracks.push({ duration: t, type, audio: encoded.toString("base64"), links: links.map((l) => ({ start: at[l.from], end: at[l.to] ?? t, ids: l.ids })), text: plain });
    process.stdout.write(`${name} step ${k}: ${t.toFixed(1)} s\n`);
  }
  writeFileSync(join(dir, "voice", `${name}.json`), JSON.stringify({ voice: VOICE, steps: tracks }));
  console.log(`${name}: wrote ${join(dir, "voice", `${name}.json`)}`);
}
