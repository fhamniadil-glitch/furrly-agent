# Studio Director — Shell, Storyboard & QA Bridge Contract (`v4.0`)

`src/studio/director.mjs` compiles `modelSrc`, `engineBundle`, `steps`, `evidence`, and optional `voice` into one zero-dependency offline HTML file with Dim & Illuminate, Progressive Reveal, collision-aware callouts, Evidence drawer, and live-verified `tryOut` challenges.

## 1. `studioPage(options)` Contract (Strict Keys — Misnamed Keys Throw!)

```js
const html = studioPage({
  mode: "interactive",                       // or "studio" for guided entry
  title: "How a Jet Engine Works",           // Required: 3-6 words
  about: "High-bypass cutaway turbofan",     // Single-line caption (NOT 'subtitle')
  hint: "Drag to orbit · Scroll to zoom",    // Default for Engine A; pass "" for Engine C
  engine: "A",                              // A for spatial, C for diagrams. Older builds may omit it.
  sceneId: "turbofan-studio",                // Required slug
  themeDefault: "light",                     // "light" | "dark"
  variants: [                                // Use 'name' (NOT 'id'); never override variant keys in step.sim!
    { name: "airliner", label: "Airliner (8:1)", defaults: { bypassRatio: 8, throttlePct: 85 } },
    { name: "fighter",  label: "Fighter (1:1)",  defaults: { bypassRatio: 1, throttlePct: 85 } },
  ],
  controls: [                                // Use 'id' (NOT 'key'); optional `values: [8, 16, 32]` for discrete stops
    { id: "throttlePct", label: "Throttle", min: 20, max: 100, step: 1, unit: "%" },
  ],
  telemetry: [                               // 2-4 quiet top-right KPIs; formatSrc(sim, params, variant)
    { id: "fanPushPct", label: "Fan push", formatSrc: "(s) => `${s.fanPushPct}%`" },
  ],
  steps: STEPS,                              // 5-7 storyboard beats
  evidence: JSON.parse(readFileSync(join(HERE, "evidence.json"), "utf8")),
  voice: VOICE,                              // Parsed voice.json or null (--no-voice)
  modelSrc,                                  // Raw JS defining `function simModel(params, variant, t?)`
  engineBundle,                              // esbuild IIFE setting `globalThis.STUDIO_SCENE = { mount }`
});
```

## 2. Step Schema (`steps[]`)

```js
{
  step: 0,
  tab: "Squeeze & burn",                     // 1-3 words for top step pill
  title: "30× compression and steady burning",
  narration: "Plain, spoken explanation...", // Optional `narrationByVariant: { [variant]: "..." }`
  variant: undefined,                        // Optional: lock a preset on step entry; omit to keep learner's choice
  focus: ["compressor", "combustor"],        // string[] | null (null = all neutral)
  accents: { compressor: "gold", combustor: "ember" }, // NOT 'focusAccents'
  reveal: ["fan", "compressor", "combustor"],// string[] | null
  camera: { preset: "core_burner", zoom: 1.45 },
  sim: { throttlePct: 100 },                 // Step overrides ONLY — never override variant-owned keys!
  callouts: [                                // HARD MAX 2 (Engine A) / MAX 1 outer-margin (Engine C)
    { target: "compressor", label: "{squeeze} compressor", place: "top" }, // {id} shows a slider or reading live, with its unit. place: "top"|"bottom"|"left"|"right"
  ],
  tryOut: {                                  // Include 1-2 verified challenges (usually on final step)
    prompt: "Reach ≥ 90% throttle in Fighter mode.",
    checkSrc: "(sim, params, variant) => variant === 'fighter' && sim.throttlePct >= 90",
    successText: "Verified! Core jet dominates thrust at 1:1 bypass.",
  },
}
```

## 3. Single Source of Truth (`simModel`) & Voiceover

- Pure, deterministic `export function simModel(params, variant, t = 0)` — zero DOM, zero randomness, zero `NaN` (including when `t` is omitted). Drives animation, telemetry, and `tryOut.checkSrc`.
- Challenge verified status clears automatically if the learner moves sliders back out of the passing condition.
- Load voice conditionally in `build.mjs`:
  ```js
  const voicePath = join(HERE, "voice.json");
  const VOICE = !process.argv.includes("--no-voice") && existsSync(voicePath) ? JSON.parse(readFileSync(voicePath, "utf8")) : null;
  ```
- Keyboard & deep links: `←/→` steps, `Space` play/pause, `T` Tune, `D` Dark/Light, `M` mute, `C` captions, `R` reset; `#step=3&theme=dark&variant=fighter`.

## 4. Headless QA Bridge (`window.__studio`)

`steps`, `currentStep`, `variant`, `seekStep(k)`, `setVariant(name)`, `setSim(patch)`, `setTheme(t)`, `toggleControls(b)`, `state()`, and `diagnostics()` (`engineKind`, `registeredIds`, `cameraPresets`, `variantKeys`, `controls`, `stepsMeta`, `compileErrors`, `runtimeIssues`).

## Presentation and compatibility

`new-studio.mjs --mode auto` uses the question to choose an opening view. The builder stores the resolved choice. Pass `--mode interactive` or `--mode studio` to override it at scaffold or build time. Both commands also accept the equals form, such as `--mode=studio`. Only scaffolding takes `auto`. Existing builders without a mode keep their original output. The compiler accepts only resolved modes or an omitted field.

On opted-in pages, `window.__studio.state().mode` reports the current view and `window.__studio.setMode("studio")` switches in place without starting audio. Interactive pauses playback. Each mode remembers whether the controls and captions were open. The fragment `#mode=interactive&step=2&theme=dark` selects an opening view without editing the reviewed file. Invalid mode fragments leave the active view alone. Test both views, Play, a non-default slider value and a return to the original step.

New dual-view pages declare `controlLinkVersion: 1`. Use the [link resolver](../docs/MCP.md#resume-an-experiment) to set numeric inputs such as `#mode=interactive&p.capacity=3`. The player applies these after step and variant defaults. It ignores the entire group of `p.` settings if any entry is unsupported, repeated or invalid. Mode, step, variant and theme are handled independently. Use simple ASCII control IDs with letters, digits, underscores or hyphens, starting with a letter or underscore. When a distinguishing control changes, the scene retains its variant and clears the preset highlight until its identifying values match again.

On a phone, **Challenge** opens the current exercise or jumps to the next one. **Back to model** closes the dialog and keeps the experiment. Adjust a slider and reopen the exercise to see its live verification. Wide layouts keep the floating card. Check the last step on short screens as well as the opening view.

Use `muted: true` with a presentation mode to start the player silently, or append `#mode=studio&mute=1` to a supporting file. The link cannot enable sound. For new scaffolds a silent request also excludes cached voice clips. The generated builder accepts `--voice` to include available narration later. `--no-voice` always excludes it. Recheck any rebuilt HTML.
