# Studio QA — Automated Chrome, Evidence V2 & Dual Blind Verifiers (`v4.0`)

## 1. End-to-End Verification Sequence

Finish the research and the line check first, as in [SKILL.md](../SKILL.md#the-commands-in-order). Then build the finished page without voice, verify pinned sources and Evidence V2, synthesize offline Kokoro voiceover, rebuild the final file, and run full Chrome QA + 4 screenshots (`check-studio.mjs` auto-uses native GPU on local macOS with virtual-clock settling and prints pre-review `[lint]` HUD-clearance advisories; pass `--software` to force SwiftShader, as in Linux CI):

```bash
node --test <dir>/model.test.mjs
node <dir>/build.mjs --no-voice
node scripts/evidence-sources.mjs dist/<slug>.html --sources <dir>/.sources   # refuses a --preview page
node scripts/check-studio.mjs dist/<slug>.html --fast --evidence --gpu
node scripts/studio-voice.mjs --from-html dist/<slug>.html --out <dir>/voice.json
node <dir>/build.mjs
node scripts/check-studio.mjs dist/<slug>.html --evidence --shots <dir>/shots --gpu
```

`check-studio.mjs` checks across `1440×900` and `1280×800`: zero console/page/WebGL errors, non-blank canvas, valid `diagnostics()`, finite telemetry, callout budget/bounds/chrome clearance, variant separation, Light/Dark themes, evidence scopes, reference cases, transcript parity, and challenge true/false checks, saving `step0-light.png`, `step0-dark.png`, `mid-focus.png`, and `final-step.png`.

Mode-enabled pages also exercise the switch with a changed input and verify that Play enters Studio and Interactive pauses it. The first two screenshots show the opening panels in each theme. Later frames include captions. For dual-view exports the full check also tries 1280×720 and 1100×760. It samples the first, middle and last steps, checks for player overlaps and off-screen controls, and exercises keyboard navigation at the first and last steps. On supported stages it focuses the canvas and checks that move and zoom change the camera while preserving the experiment. Inspect the busiest step in each lesson separately. Check the camera and captions in both views with Tune open.

In a dual-view 3D export, framing reserves room for captions, controls and the challenge card using projected bounds. Close-ups retain full magnification. An orbit or zoom suspends fitting until a reset or a new step. A custom shader without the shared stage keeps its own projection. Put `data-studio-readout` on a custom HTML measurement or equation so the laptop check exercises every step for collisions with the interface.

The full check also resizes the live page to 844×390 and 360×640 with reduced motion enabled. It checks the Interactive opening step for callout collisions, tap target size, control bounds, canvas aspect ratio and invalid mode links. For Engine C, the check measures on-screen SVG type using the camera transform. Paired strip and rail keys below 11.5px and values below 9px fail laptop and compact-layout checks. Free-form text below 9px gets an advisory on laptops and on the two phone sizes. No measurement here covers text drawn into a canvas or a texture. Inspect other steps separately for wrapping and cropping.

### Look at it yourself first

```bash
node scripts/critique.mjs look dist/<slug>.html --out <dir>/critique
node scripts/critique.mjs judge <dir>/critique
```

`look` photographs every step and each setting its voice moves to, dark mode, a busy short window, each preset, what-if, comparison, reading level and guided question. It puts them on sheets beside a published lesson. It also measures what it can: labels in the way, text cut off, the model behind a button, two steps with the same picture, a slider or an answer that changes nothing, a label that points at empty space, and a label whose number is wrong once a slider, a preset or the voice has moved.

It also makes three strips, for what a single picture hides:

- `sliders.png` shows each slider at six settings. Faults often sit between the ends.
- `changes.png` follows each preset and each voice cue over 3 seconds.
- `motion.png` follows each step over a second and a half.

Open the sheets and strips and fill in `notes.json`. For each picture say whether it `matches` the words filled in under `says`: the right number of things, in the right order, moving the right way. For each strip, follow one part along a row and write what vanishes, jumps or passes through something solid, or that nothing does. Score each picture from 1 to 5, name the weakest and say what you will change. `judge` refuses empty notes and asks for another round until the weakest picture is better, nothing measured is worse and every picture scores at least 4. After 3 rounds it stops, and you hand over a draft with what is still open. If a measured problem is right for this lesson, say why under `accepted`.

The scores are your own judgment. They are not a review.

## 2. Dual Parallel Fresh-Context Blind Verifiers (Never Self-Review)

```bash
node scripts/studio-review.mjs brief dist/<slug>.html --shots <dir>/shots --model <dir>/model.mjs --out <dir>/review.json
```

Dispatch **both** read-only verifiers in parallel with zero build context (prefer a distinct model family or `pro` tier):
- **Verifier 1 (Concept, Evidence & Physics Auditor):** inspects `model.mjs`, `STUDIO_CONFIG`, `evidence`, and `step0-light.png` / `mid-focus.png`. Returns `verifiedFacts[]`, `claimChecks`, `stepChecks`, `caseChecks`, `blockers[]`, and `nits[]`.
- **Verifier 2 (Visual Design Director):** inspects **only** the 4 fresh PNGs (zero code bias). Grades silhouette/proportions, mechanical joints, HUD/callout clearance, and Light/Dark contrast.
- **Fix loop (`max_rounds = 2`):** Any `blockers[]` triggers targeted fix → rebuild (re-record audio if narration changed) → fresh `--evidence --shots` → re-verify both. If blockers remain after round 2, stop: give the user the lesson as an unreviewed draft, list the open blockers and ask whether to continue. Run another round only if they say yes. `verify` accepts a later round, with a note, once no blockers remain.

## 3. Seal Review Gate

Merge both passing verdicts into `<dir>/review.json` (`"reviewer": "independent"`) with exact `htmlSha256`, `modelSha256`, and `shotSha256s`, then verify:

```bash
node scripts/studio-review.mjs verify dist/<slug>.html --review <dir>/review.json --shots <dir>/shots --model <dir>/model.mjs --evidence
```

A Commons submission needs this final review record, and the maintainer reviews the lesson before merging it. Ed25519 signatures from two registered human reviewers ([trust/README.md](../trust/README.md)) are optional and earn an “expert verified” label. Finish the usage timer after QA: `node scripts/studio-usage.mjs finish <dir> --artifact dist/<slug>.html`.

## 4. Fast Failure-Recovery Triage

| Symptom | Likely Root Cause | One-Step Fix |
| :--- | :--- | :--- |
| Subject overlaps bottom subtitle / dock | Camera `target[1]` too high or `zoom` too tight | Lower `target[1]` slightly negative (Engine A) and reduce `zoom` by `0.08–0.12`. |
| `label … keeps moving` warning | Anchor sits on a spinning or travelling part | Fine if the label names a part that visibly travels, such as a piston, and stays readable. Otherwise register the anchor on a still part, such as the housing. |
| Callout crosses geometry or HUD | Auto-side placed chip across parts | Set explicit `place: "top"\|"bottom"\|"left"\|"right"` and anchor on outer surface (Engine C: max 1 outer-margin callout). |
| Part ignores `group.visible = false` | `stage.render()` overwrites root reveal visibility | Set `obj.userData.hiddenBySim = true` or toggle a child group inside the registered root. |
| Variants look identical or reset when stepping | Used `id` instead of `name`, or put variant key in `step.sim` | Use `variants[].name` (`studioPage` now throws on `id`) and keep variant keys out of `step.sim`. |
| `studioPage` throws schema error | Misnamed `focusAccents`, `subtitle`, `variants[].id`, or `controls[].key` | Rename to `accents`, `about`, `variants[].name`, `controls[].id`. |
| Stale nodes/arcs in Engine C | Missing prune step in `update()` | Track `activeIds` each frame and call `stage.removeMissing(activeIds)`. |
| `studio-review.mjs verify` rejects `review.json` | Stale SHA-256 hashes after edit, missing `claimChecks`/`stepChecks`/`caseChecks`, or open `blockers[]` | Rebuild, re-shoot, re-run fresh verifiers on the new artifact, and update `review.json`. |
