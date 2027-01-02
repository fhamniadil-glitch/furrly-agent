import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

export function renderReview(report) {
  const read = (file, encoding = "utf8") => readFileSync(new URL(file, import.meta.url), encoding);
  const app = buildSync({
    entryPoints: [fileURLToPath(new URL("view.mjs", import.meta.url))],
    bundle: true, write: false, platform: "browser", format: "iife",
    target: "es2022", minify: true, legalComments: "none",
  }).outputFiles[0].text;
  const hash = createHash("sha256").update(app).digest("base64");
  const fonts = ["Manrope", "IBMPlexMono", "InstrumentSerif", "Ballet"].map(name =>
    "/* " + read("../render/fonts/" + name + "-OFL.txt") + " */").join("\n");
  const css = read("view.css")
    .replace("SANS_WOFF2", () => read("../render/fonts/manrope-latin.woff2", "base64"))
    .replace("MONO_WOFF2", () => read("../render/fonts/ibm-plex-mono-latin-500.woff2", "base64"))
    .replace("SERIF_WOFF2", () => read("../render/fonts/instrument-serif-italic.woff2", "base64"))
    .replace("SCRIPT_WOFF2", () => read("../render/fonts/ballet-latin.woff2", "base64"));
  const json = JSON.stringify(report).replaceAll("<", "\\u003c");
  return read("view.html")
    .replace("SCRIPT_HASH", () => hash)
    .replace("/* STYLE */", () => fonts + "\n" + css)
    .replace("/* APP */", () => app)
    .replace("/* DATA */", () => json);
}
