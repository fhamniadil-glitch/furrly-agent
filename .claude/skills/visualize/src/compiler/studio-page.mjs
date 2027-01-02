// Frameless Cinema-Minimal Unified Director Shell.
// Build-time module emitting a standalone, zero-external-dependency HTML page.
//
//   import { studioPage } from "./studio-page.mjs";
//   writeFileSync(out, studioPage({ ... }));
//
import { normalizeStudioConfig } from "../contracts/studio.mjs";
import { controlPatch } from "../contracts/presentation.mjs";
import { installPresentation, pauseForSilentLink } from "../runtime/presentation.mjs";
import { planFrame, installFraming } from "../runtime/framing.mjs";
import { installNavigation } from "../runtime/navigation.mjs";
import { installCompactChallenge } from "../runtime/challenge-view.mjs";
import { directorRuntime } from "../runtime/director.mjs";
import { sourceLabels } from "../evidence/credibility.mjs";
import { numberOrigins } from "../evidence/numbers.mjs";
import { pictureNotes } from "../evidence/picture.mjs";
import { installEvidence } from "../runtime/evidence-view.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
const FONTS = join(HERE, "../render/fonts");

const fontBase64 = (name) => readFileSync(join(FONTS, name)).toString("base64");

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJson(data) {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// v4 embeds the Director function verbatim. Preserve the historical bytes
// for authors who omit --mode, including the original sound-button handler.
function directorSource(mode) {
  const source = directorRuntime.toString();
  if (mode) return source;
  return source
    .replace(/^ *\/\/ <dual-narration>\r?\n[\s\S]*?^ *\/\/ <\/dual-narration>\r?\n/gm, "")
    .replace(/^ *\/\/ <dual-session>\r?\n[\s\S]*?^ *\/\/ <\/dual-session>\r?\n/gm, "");
}

let cachedSessionBundle = null;
function sessionViewBundle() {
  if (cachedSessionBundle !== null) return cachedSessionBundle;
  cachedSessionBundle = safeScript(buildSync({
    entryPoints: [join(HERE, "../runtime/session-view.mjs")],
    bundle: true, write: false, platform: "browser", format: "iife",
    target: "es2022", minify: true, legalComments: "none",
  }).outputFiles[0].text);
  return cachedSessionBundle;
}

let cachedLearningBundle = null;
function learningViewBundle() {
  if (cachedLearningBundle !== null) return cachedLearningBundle;
  cachedLearningBundle = safeScript(buildSync({
    entryPoints: [join(HERE, "../runtime/learning-view.mjs")],
    bundle: true, write: false, platform: "browser", format: "iife",
    target: "es2022", minify: true, legalComments: "none",
  }).outputFiles[0].text);
  return cachedLearningBundle;
}

let cachedSpeechBundle = null;
function speechViewBundle() {
  return cachedSpeechBundle ??= safeScript(buildSync({
    entryPoints: [join(HERE, "../runtime/speech-view.mjs")],
    bundle: true, write: false, platform: "browser", format: "iife",
    target: "es2022", minify: true, legalComments: "none",
  }).outputFiles[0].text);
}

let cachedToneBundle = null;
function toneViewBundle() {
  return cachedToneBundle ??= safeScript(buildSync({
    entryPoints: [join(HERE, "../runtime/tone-view.mjs")],
    bundle: true, write: false, platform: "browser", format: "iife",
    target: "es2022", minify: true, legalComments: "none",
  }).outputFiles[0].text);
}

let cachedCauseBundle = null;
function causeViewBundle() {
  return cachedCauseBundle ??= safeScript(buildSync({
    entryPoints: [join(HERE, "../runtime/cause-view.mjs")],
    bundle: true, write: false, platform: "browser", format: "iife",
    target: "es2022", minify: true, legalComments: "none",
  }).outputFiles[0].text);
}

function safeScript(src) {
  return String(src ?? "").replace(/<\/(script)/gi, "<\\/$1");
}

// The page shows where each number comes from. The record of who checked what stays with the source files.
function readerEvidence({ trace, uses, numbers, picture, ...evidence }, model) {
  return { ...evidence, sources: evidence.sources.map(({ verified, ...s }) => s),
    ...(numbers ? { numbers: Array.isArray(numbers) ? numbers : numberOrigins({ numbers }, { model }) } : {}),
    ...(picture ? { picture: Array.isArray(picture) ? picture : pictureNotes({ ...evidence, picture }) } : {}),
  };
}

export function embeddedModel(src) {
  // CRLF -> LF: the built page must not depend on the checkout's line endings.
  return safeScript(stripExports(String(src ?? "").replace(/\r\n/g, "\n")));
}

function stripExports(src) {
  return String(src ?? "").replace(
    /^\s*export\s+(?:default\s+)?(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm,
    "",
  );
}

/** Inlines Manrope & IBM Plex Mono woff2 fonts as base64 into director.css. */
export function directorCss() {
  return readFileSync(join(HERE, "../studio/director.css"), "utf8").replace(
    /\$\{font\("([^"]+)"\)\}/g,
    (_, file) => fontBase64(file),
  );
}

/** Inlines monograph V5 fonts (Ballet & Instrument Serif) into presentation.css (dual-view only). */
function presentationCss() {
  return readFileSync(join(HERE, "../studio/presentation.css"), "utf8").replace(
    /\$\{font\("([^"]+)"\)\}/g,
    (_, file) => fontBase64(file),
  );
}

/** Condenses verbose lesson titles to 2-3 meaningful words for the calligraphic V5 header. */
/** In the title's script, an f reaches 8px lower than any other letter and would run into the line below. */
const scriptReachesDown = (shown) => Boolean(shown) && shown.includes("f");

function shortDisplayTitle(title, explicit) {
  if (typeof explicit === "string" && explicit.trim()) return explicit.trim();
  let s = String(title ?? "").trim();
  s = s.split(/\s*(?:—|–|:|\||·)\s*/)[0].trim();
  const amp = s.split(/\s+(?:&|and)\s+/i);
  if (amp.length > 1 && amp[0].trim().split(/\s+/).length >= 2) s = amp[0].trim();
  s = s
    .replace(/^(?:how\s+(?:a|an|the)?\s+|the\s+|understanding\s+|exploring\s+|inside\s+(?:a|an|the)?\s+)/i, "")
    .replace(/\s+(?:works?|explained|overview|simulator|visualizer|studio|lesson)$/i, "")
    .trim();
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length > 2 && s.length > 18) return words.slice(-2).join(" ");
  return s || String(title ?? "");
}

const ICONS = {
  prev: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h1.8v11H3zM13.5 2.5v11L5.8 8z"/></svg>`,
  next: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.2 2.5H13v11h-1.8zM2.5 2.5v11L10.2 8z"/></svg>`,
  play: `<svg class="i-play" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 2.4v11.2L13.4 8z"/></svg>`,
  pause: `<svg class="i-pause" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h2.8v11H4zM9.2 2.5H12v11H9.2z"/></svg>`,
  tune: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h3.5a1.5 1.5 0 0 0 3 0H14v1.4H8.5a1.5 1.5 0 0 0-3 0H2V4zm0 6.6h6.5a1.5 1.5 0 0 0 3 0H14V12h-2.5a1.5 1.5 0 0 0-3 0H2v-1.4z"/></svg>`,
  reset: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.8a5.2 5.2 0 1 1-5 6.5h1.6A3.6 3.6 0 1 0 8 4.4v2.3L4.4 3.6 8 .5z"/></svg>`,
  sound: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6.2h2.6l3.4-2.8v9.2L5.1 9.8H2.5z"/><path class="sd-sound-wave" d="M11 5.3a3.8 3.8 0 0 1 0 5.4M12.9 3.6a6.2 6.2 0 0 1 0 8.8"/></svg>`,
  theme: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.4"/><path d="M8 1.6v1.4M8 13v1.4M1.6 8H3M13 8h1.4M3.5 3.5l1 1M11.5 11.5l1 1M12.5 3.5l-1 1M4.5 11.5l-1 1"/></svg>`,
  compare: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h4.5v8H2.5zM9 4h4.5v8H9zM7 8h2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`,
};

/**
 * Generates a complete standalone HTML string for the frameless Cinema-Minimal Director shell.
 *
 * @param {object} o
 * @param {string} o.title
 * @param {string} [o.about]
 * @param {string} [o.sceneId]
 * @param {"A"|"C"} [o.engine]
 * @param {boolean} [o.shortKeys] Use the compact diagram strip and rail on phones and tablets.
 * @param {"light"|"dark"} [o.themeDefault="light"]
 * @param {{ name: string, label: string, defaults?: Record<string, number|string|boolean> }[]} [o.variants]
 * @param {{ id: string, label: string, min: number, max: number, step?: number, unit?: string }[]} [o.controls]
 * @param {object[]} [o.steps]
 * @param {{ id: string, label: string, formatSrc?: string|Function }[]} [o.telemetry]
 * @param {object|null} [o.voice]
 * @param {"interactive"|"studio"} [o.mode]
 * @param {boolean} [o.muted]
 * @param {string} [o.modelSrc]
 * @param {string} [o.engineBundle]
 * @param {boolean} [o.preview] Label the page as a draft. Final checks refuse it.
 */
export function studioPage(o = {}) {
  const config = normalizeStudioConfig(o);
  if (config.evidence) config.evidence = readerEvidence(config.evidence, config.modelSrc ?? o.modelSrc);
  const hint = o.hint === undefined ? "Drag to orbit · Scroll to zoom" : String(o.hint ?? "");
  const { title, about, sceneId, themeDefault, variants, controls, steps } = config;
  // Only compiler-generated metadata controls the badge. Never copy a
  // review assertion or markup from an authored spec.
  const strict = config.spec?.buildStatus === "strict";
  const buildBadge = config.spec ? `<span data-spec-build="${strict ? "strict" : "preview"}" style="display:inline-block;vertical-align:middle;margin-right:10px;padding:4px 7px;border-radius:6px;letter-spacing:.02em;font:600 11px/1.2 var(--sans);color:${strict ? "var(--ink)" : "#743c00"};background:${strict ? "var(--ios-track)" : "#ffe4ac"}">${strict ? "Review pending" : "Preview"}</span>` : config.preview ? `<span data-draft style="display:inline-block;vertical-align:middle;margin-right:10px;padding:4px 7px;border-radius:6px;font:600 11px/1.2 var(--sans);color:#743c00;background:#ffe4ac">Draft</span>` : "";
  const hasAnyChallenge = steps.some((s) => Boolean(s.tryOut));
  const stepPillsHtml = steps
    .map(
      (s, i) =>
        `<button type="button" class="sd-step" data-step="${i}" title="${esc(s.title)}"${i === 0 ? ' aria-current="step"' : ""}><span class="sd-step-num">${String(i + 1).padStart(2, "0")}</span><span class="sd-step-name">${esc(s.tab)}</span></button>`,
    )
    .join("");

  const variantsHtml = variants.length
    ? `<div class="sd-divider" aria-hidden="true"></div><div class="sd-variants" role="group" aria-label="What-if presets">${variants
        .map(
          (v, i) =>
            `<button type="button" class="sd-variant-btn" data-variant="${esc(v.name)}" aria-pressed="${i === 0}">${esc(v.label)}</button>`,
        )
        .join("")}</div>`
    : "";

  const controlsHtml = controls
    .map(
      (c) =>
        `<label class="sd-control"${c.hidden || c.showWhen ? " hidden" : ""}><span class="sd-control-label">${esc(c.label)}</span><input type="range" data-control="${esc(c.id)}" min="${c.values ? 0 : c.min}" max="${c.values ? c.values.length - 1 : c.max}" step="${c.step}" value="${c.values ? 0 : c.min}" aria-label="${esc(c.label)}"><span class="sd-control-val" data-control-val="${esc(c.id)}"></span></label>`,
    )
    .join("");

  const tuneToggleHtml = controls.length
    ? `<button type="button" class="sd-btn sd-btn-toggle" id="sd-tune-btn" aria-pressed="false" aria-controls="sd-tune">${ICONS.tune}<span>Tune</span></button>`
    : "";

  const challengeToggleHtml = hasAnyChallenge
    ? `<button type="button" class="sd-btn sd-btn-toggle" id="sd-challenge-btn" aria-pressed="false" aria-controls="sd-challenge"><span>Challenge</span></button>`
    : "";

  const extrasDivider = controls.length || hasAnyChallenge ? `<div class="sd-divider" aria-hidden="true"></div>` : "";
  const cleanedModel = embeddedModel(o.modelSrc);
  const cleanedBundle = safeScript(o.engineBundle);
  const shortKeys = config.mode && config.engine === "C" && o.shortKeys === true;
  // Keep the dock, rendered rows and challenge dialog on the same breakpoint.
  // Apply only to our own templates, never to authored lesson text or code.
  const fit = source => shortKeys ? source.replaceAll("(max-width: 700px)", "(max-width: 959px)") : source;
  const playerCss = config.mode ? presentationCss() : "";
  const diagramCss = shortKeys ? readFileSync(join(HERE, "../engines/diagram/short-keys.css"), "utf8") : "";
  const beforeDirector = config.mode ? `window.addEventListener("hashchange", ${pauseForSilentLink.toString()});\n` : "";
  const extensions = [
    config.evidence && `(${installEvidence.toString()})(STUDIO_CONFIG, window.__studio, window.__studio.pause, ${JSON.stringify(sourceLabels(config.evidence.sources))});`,
    config.mode && `\n(${installPresentation.toString()})(STUDIO_CONFIG, window.__studio, ${controlPatch.toString()});`,
    config.mode && `\n(${installNavigation.toString()})();`,
    config.mode && `\n(${installFraming.toString()})(window.__studio, ${planFrame.toString()});`,
    config.mode && hasAnyChallenge && `\n(${fit(installCompactChallenge.toString())})(window.__studio);`,
    config.mode && `\n${sessionViewBundle()}`,
    config.mode && (config.voice?.lines || o.cues) && `\n${speechViewBundle()}`,
    config.mode && config.tone && `\n${toneViewBundle()}`,
    config.mode && o.answers && `\n${causeViewBundle()}`,
    config.mode && o.spec?.learningLoop && `\n${learningViewBundle()}`,
  ].filter(Boolean).join("");

  return `<!doctype html>
<html lang="en" data-theme="${themeDefault}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${config.mode ? `
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'">` : ""}
<title>${esc(title)}</title>
<style>
${directorCss()}${fit(playerCss + diagramCss)}
</style>
</head>
<body data-theme="${themeDefault}" data-scene="${esc(sceneId)}" data-controls-open="false">
  <main class="sd-stage" aria-label="${esc(title)} interactive stage">
    <canvas id="studio-canvas"></canvas>
  </main>

  <div class="sd-callouts" id="sd-callouts" aria-hidden="true">
    <svg class="sd-callout-svg" id="sd-callout-svg"></svg>
  </div>

  <header class="sd-top">
    <div class="sd-brand">
      <h1 class="sd-title"${config.mode ? ` title="${esc(title)}"` : ""}>${buildBadge}${esc(config.mode ? shortDisplayTitle(title, o.shortTitle) : title)}</h1>
      ${!config.mode && about ? `<p class="sd-about">${esc(about)}</p>` : ""}
      ${hint ? `<span class="sd-hint"${scriptReachesDown(config.mode && shortDisplayTitle(title, o.shortTitle)) ? ' style="margin-top:12px"' : ""}>${esc(hint)}</span>` : ""}
      <button type="button" class="sd-inferred-pill" id="sd-inferred-pill" hidden title="Some internal structures are conceptual reconstructions"><span class="sd-inferred-dot" aria-hidden="true"></span><span class="sd-inferred-text">Translucent parts inferred</span></button>${config.mode ? `
      <div class="sd-modes" role="group" aria-label="Presentation">
        <button type="button" data-mode="interactive" title="Explore the model">Interactive</button>
        <button type="button" data-mode="studio" title="Follow the guided steps">Studio</button>
      </div>` : ""}
    </div>
    <nav class="sd-steps" id="sd-steps" aria-label="Story steps">${stepPillsHtml}</nav>
    <div class="sd-right">
      <div class="sd-telemetry" id="sd-telemetry" aria-live="polite"></div>
      <div class="sd-utils">
        ${config.evidence ? `<button type="button" class="sd-util-btn" id="sd-evidence-btn" aria-haspopup="dialog" aria-controls="sd-evidence">Evidence</button>` : ""}${config.mode ? `
        <button type="button" class="sd-util-btn sd-session-trigger" id="sd-session-btn" aria-haspopup="dialog" aria-controls="sd-session" aria-label="Compare and session">${ICONS.compare}<span>Compare</span></button>` : ""}
        <button type="button" class="sd-util-btn" id="sd-theme-btn" aria-label="Toggle color theme">${ICONS.theme}<span>${themeDefault === "dark" ? "Light" : "Dark"}</span></button>
        <button type="button" class="sd-util-btn" id="sd-sound-btn"${config.mode && !config.voice && !config.tone ? " hidden" : ""} aria-pressed="true" aria-label="Toggle narration sound">${ICONS.sound}<span>Sound</span></button>
      </div>
    </div>
  </header>

  ${config.evidence ? `<dialog id="sd-evidence" aria-labelledby="sd-evidence-title">
    <form method="dialog"><h2 id="sd-evidence-title">Evidence</h2><button class="sd-util-btn" autofocus>Close</button></form>
    <div id="sd-evidence-body"></div>
  </dialog>` : ""}${config.mode ? `
  <dialog id="sd-session" aria-labelledby="sd-session-title">
    <form method="dialog"><h2 id="sd-session-title">Compare &amp; Session</h2><button class="sd-util-btn" autofocus>Close</button></form>
    <div id="sd-session-body"></div>
  </dialog>` : ""}
  <aside class="sd-challenge" id="sd-challenge" data-verified="false" aria-live="polite" hidden>
    <div class="sd-challenge-head">
      <span class="sd-challenge-kicker">Now you try</span>
      <span class="sd-challenge-badge">✓ Verified</span>
    </div>
    <p class="sd-challenge-prompt" id="sd-challenge-prompt"></p>
    <p class="sd-challenge-status" id="sd-challenge-status"></p>
    <div class="sd-challenge-actions">
      <button type="button" class="sd-continue-btn" id="sd-continue-btn">Continue →</button>
    </div>
  </aside>

  <div class="sd-subtitle-wrap">
    <button type="button" class="sd-subtitle" id="sd-subtitle" data-collapsed="true" aria-pressed="false" title="Captions (C)">
      <span class="sd-subtitle-text" id="sd-subtitle-text"></span>
      <span class="sd-subtitle-cc">CC</span>
      <span class="sd-sub-progress" aria-hidden="true"><i id="sd-sub-progress-fill"></i></span>
    </button>
  </div>

  <section class="sd-tune" id="sd-tune" aria-label="Live simulation controls" hidden>${controlsHtml}</section>

  <footer class="sd-dock" role="toolbar" aria-label="Playback and controls">
    <div class="sd-dock-group">
      <button type="button" class="sd-btn sd-btn-icon" id="sd-prev" aria-label="Previous step">${ICONS.prev}</button>
      <button type="button" class="sd-btn sd-btn-play" id="sd-play" data-playing="false" aria-label="Play narration">${ICONS.play}${ICONS.pause}<span class="sd-play-label">Play</span></button>
      <button type="button" class="sd-btn sd-btn-icon" id="sd-next" aria-label="Next step">${ICONS.next}</button>
    </div>
    ${variantsHtml}
    ${extrasDivider}
    <div class="sd-dock-group">
      ${tuneToggleHtml}
      ${challengeToggleHtml}
      <button type="button" class="sd-btn sd-btn-icon" id="sd-reset-btn" aria-label="Reset camera view" title="Reset view">${ICONS.reset}</button>
    </div>
  </footer>

<script>
${cleanedModel}
${cleanedBundle}
const STUDIO_CONFIG = ${safeJson(config)};
${beforeDirector}(${directorSource(config.mode)})(STUDIO_CONFIG, typeof simModel === "function" ? simModel : null);
${extensions}
</script>
</body>
</html>
`;
}
