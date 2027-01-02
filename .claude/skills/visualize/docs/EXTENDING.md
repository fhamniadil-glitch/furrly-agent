# Extending Visualize (V5 Public Interfaces)

Contributors, domain specialists, and agent builders can extend Visualize using only the public Node SDK (`src/sdk/index.mjs`) and documented JSON contracts—without modifying core engine internals.

## 1. Add a custom visual component

Register a component with an isolated `createComponentRegistry([...])` instance (built-in kinds cannot be silently overwritten), validate a `visualize.spec/1` specification (declaring any physical constants under `model.constants` so numeric literals never bypass unit checks; note that torque `N*m` and energy `J` share identical SI base dimensions `L^2 M T^-2`), compile it into a standalone offline HTML page, and verify it through the export gate:

```js
import {
  createComponentRegistry,
  validateSpec,
  checkSpecDimensions,
  compileSpecToStudio,
  validateExportArtifact,
} from "./src/sdk/index.mjs";

const registry = createComponentRegistry([
  {
    kind: "heat-exchanger",
    family: "physics",
    shape: "vessel",
    accent: "#ea580c",
    summary: "Counter-flow thermal transfer stage between hot and cold streams.",
  },
]);

validateSpec(mySpec, { knownKinds: registry.kinds() });
const dims = checkSpecDimensions(mySpec);
if (!dims.ok) throw new Error(JSON.stringify(dims.issues));

const html = compileSpecToStudio(mySpec, { registry });
const receipt = validateExportArtifact(html);
if (!receipt.ok) throw new Error(JSON.stringify(receipt.errors));
```

## 2. Disprove a claim with a domain fixture

Keep domain knowledge and independent reference cases separate from lesson implementations under `domains/<id>/`:

1. Create `domains/<id>/cases.mjs` exporting a pure function returning `{ params, expected }` cases derived independently from primary references.
2. Create `domains/<id>/domain.json` matching `visualize.domain/1` (scope, units, assumptions, limits, terminology, misconceptions, and known `adversarialFaults`).
3. Explicitly register the generator in `domains/index.mjs` (never scan directories automatically).
4. Verify your model against `runBenchmarks(benchmarkCases(id), variants, model)` and verify negative controls fail loudly.
5. Run `node scripts/domain-quality.mjs adversarial` (`pnpm check:quality`).

Reviewer endorsements live solely in `trust/reviewers.json` and signed `trust/<id>.json` records. An unsigned pack always reports `endorsed: false`.

## 3. Resume an interactive session from another agent or client

Both Studio/Spec sessions (`visualize.session/1`) and Codebase Visualizer sessions (`visualize.codebase-session/1`) carry exact artifact SHA-256 bindings and monotonic `revision` counters for optimistic concurrency:

```js
import {
  catalogForArtifact,
  createSession,
  editSession,
  askLesson,
  undoSession,
} from "./src/sdk/index.mjs";

// Agent A creates a session bound to exact exported HTML bytes
const catalog = catalogForArtifact(Buffer.from(html), { id: "my-spec", filePath: "my-spec.html" });
const { session } = createSession(catalog, {
  lessonId: "my-spec",
  baseline: { label: "Initial" },
});

// Agent B resumes from the serialized session JSON, makes a scoped edit, asks a question, or undoes
const next = editSession(catalog, {
  session,
  edit: { baseRevision: session.revision, op: "add_note", target: { kind: "step", id: "0" }, text: "Verified thermal gradient.", author: "agent" },
});
const answer = askLesson(catalog, { lessonId: "my-spec", question: "What are the limits?", session: next.session });
const restored = undoSession(catalog, { session: next.session, baseRevision: next.session.revision, direction: "undo" });
```

If a third agent replays an edit with a stale `baseRevision`, `editSession` rejects it with a `CONFLICT` error instead of silently clobbering prior work.

## 4. Validate every offline export before sharing

Before distributing any Studio, Spec, or Codebase HTML file:

```sh
node scripts/export-check.mjs dist/specs/gear-pair.html dist/codebase/visualize-architecture.html
```

The gate checks offline self-containment (no external HTTP assets), privacy hygiene (no local user paths, PEM private keys, API tokens, or raw source bodies), and embedded report/config integrity.

## 5. Plan a mechanism and divide the work

Start with a prediction a learner can test. For the queue, hold service capacity at 100 requests per second. Raising arrivals from 60 to 90 per second raises the M/M/1 steady-state mean queue wait from 15 to 90 ms. A short simulated trace can disagree with the mean. At or above capacity no finite stationary mean exists.

Use `visualCapabilities()` in the Node SDK to inspect trusted views. A component definition describes an actor. A renderer supplies the behavior. Use `examples/specs/queue-latency.spec.json` as a working contract.

| View | Representation | What to test |
|---|---|---|
| `mesh` | Engine A external gears | Signed speed and ideal torque, integer tooth counts |
| `flow` | Engine A single-server FIFO and SVG wait curve | Requests per second, conservation of jobs, saturation |
| `orbit` | Engine A normalized orbit and escape paths | Earth multiples, common launch point and clock, km/s |
| `weights` | Engine A weighted arcs and synchronized softmax matrix | Normalized probabilities summing to 1, entropy, synthetic disclosure |
| `feedback` | Engine A 3D actuator carriage, error vector bar, P/I/D force bars and RK4 step-response curve | Single authoritative `pid-second-order-v1` RK4 integrator shared across 3D, plot, telemetry, challenge and follow-up |
| `curve` | Engine C two readouts on a shared axis | Equal units, at most 201 samples, hover previews and click commits |
| `topology` | Engine C directed links | Static containment or dependencies only |
| `scene` | Your own Engine A scene | Declared parts, cameras and the model values the scene reads |

Run `exploreRepresentations(concept)` before choosing a renderer. Use `representationContracts()` from `src/sdk/index.mjs` to inspect what each view assumes. Record facts under `concept.mechanism`. For example, a pair of external spur gears on fixed shafts can declare the following when the model uses these units.

```json
{"contact":"external-spur","axes":"fixed-parallel","members":2,"direction":"opposed","law":"no-slip","speedUnit":"rpm","torqueUnit":"N*m"}
```

Check each fact against the mechanism. A belt drive can have two shafts without external gear contact. A topic name alone cannot establish the law of motion. Keep unsupported facts absent and inspect the missing requirements. Only `ready` can proceed to delegation. A strict topology build requires a separate concept with an explicit static objective and relationships. Removing equations or controls cannot provide that objective. Use the same unit convention as the renderer. Equivalent spellings such as `N·m` and `N*m` match. Incidental facts such as material do not establish applicability.

A ready plan means the declared facts fit a renderer. The planner does not infer truth from an English sentence. It always returns a pending semantic review. A copied contract can describe the wrong system, and a legitimate comparison can name a different mechanism. Review both possibilities in context.

#### Review a strict build

Ordinary builds display **Preview** and fail the export gate, including pre-contract specs. A strict build displays **Review pending**. The export gate checks technical properties and returns a human review warning. A passing export receipt carries no approval. The badge records the build-time status and stays in the immutable artifact after a separate signed review.

Run the following commands with the same compiler revision. Choose a new output path for each build.

```sh
node scripts/spec.mjs build examples/specs/pid-control.spec.json --strict-visual --out dist/pid-review.html
node scripts/spec.mjs review examples/specs/pid-control.spec.json dist/pid-review.html > dist/pid-review.json
```

The second command rebuilds in memory and refuses a byte mismatch. The worksheet includes the HTML digest, declared mechanism, data origin, advice and text fields indexed by JSON Pointer. Keep this file local because it includes authoring text. Check the actual behavior against each claim, label, choice, caption and comparison. Record discrepancies and the decision in the [independent review process](../trust/README.md). Never infer approval from an edited worksheet.

#### Upgrade an earlier 1.0 spec

Ordinary builds and MCP validation support older `visualize.spec/1` documents with no mechanism facts. They return a preview-only `legacy` plan with no worker jobs. Keep the original file. For the old PID example, first serialize the value returned by `validateSpec(oldSpec)` to a new file. This converts the recognized legacy display equations to solver outputs and supplies their physical units in memory. Check those units against the actual plant. Then declare independently verified facts under `concept.mechanism` when a concept is present, otherwise under top-level `mechanism`. Run the plan and strict checks below. Keep existing reviews bound to their original bytes.

#### Verify guided answers

For new guided lessons, use the version 1 scenarios in [GUIDED.md](GUIDED.md). They need no registration. The rest of this section describes the older, unversioned form that the PID and attention lessons use. Supply `learningChecks.observationFields` in the order numbers appear in the opening observation. The strict checker compares these numbers to the default simulation. For a prediction choice, provide `learningChecks.prediction.caseId` for the demonstrated scenario and `answer` for the expected option text. The checker detects an incorrect index or missing case. A reviewer must still confirm that the expected answer follows from the scenario. The PID and attention specs show both bindings.

Unversioned guides require a trusted text reference in `src/validation/guided-references.json` and independent numerical scenarios in `src/validation/guided-replay.mjs`. PID and attention are registered. Review any change to the complete guide, including distractors and transfer explanations, before updating its reference. Exercise the default, prediction, intervention, challenge and transfer settings through the model. A matching reference detects drift but cannot guarantee the reference is correct.

Strict builds replay supplied evidence cases and compare each challenge with declared success criteria. Even without evidence, each challenge needs a reachable passing and failing state. Large grids use deterministic sampling of up to 8,192 settings plus presets and endpoints. Supply a reachable preset for a rare outcome. Two witnesses establish solvability only. A reviewer must check that success means what the prompt says.

The checker enforces declared measured provenance. It cannot detect every undeclared data claim in prose. Historical or measured claims need linked sources. Set `model.provenance.kind` to `measured` with a matching `sourceId` when appropriate. The browser checks remain necessary for rendering, controls and visible text.

`node scripts/eval-generalization.mjs` runs 34 development cases including explicitly annotated positives. This measures contract behavior on those fixtures. Measure unfamiliar requests separately and include supported examples to detect excess abstention. For PID, the same command compares RK4 against an independent Taylor recurrence. Run `node scripts/check-pid-grid.mjs <pid-control.html>` to compare the rendered readouts, plot, visual state and challenge over all 5,940 settings. Review the learning card and subject at laptop sizes separately.

See the PID and attention specs for Evidence V2 examples. The attention example declares synthetic inputs in `model.provenance` and discloses the limitation to learners. Evidence records and automated tests do not confer expert endorsement.

Strict compilation (`compileSpecToStudio(spec, { strictVisual: true })`) enforces both `assessVisualFeasibility(spec)` and `evaluateVisualQuality(spec)` (including synthetic-data disclosure and dimensional soundness), while post-build verification (`scripts/check-spec.mjs`) feeds actual browser observations (runtime issues, registered entities, live control deltas, and UI overlaps) into `evaluateVisualQuality` while keeping human rubric scores (`humanRubric`) ungraded (`null`). Specs that declare `learningLoop` (including optional interactive `predictChoice` and `transferChoice`) mount an optional Guided Learning Loop inside Studio mode while keeping Interactive mode freely explorable.

Declare `visual-plan-v1`, a `visual.question`, `view`, `strategy`, `why` and at least one distinct alternative. Explain the spatial alternative for an Engine C choice. Bind each dynamic view role to a distinct entity, parameter or equation ID. Give an `experiment` with a `control` and an `observe` field. Use `step.variant` for preset values. Use `step.sim` only for independent inputs. For a readout with a limited domain, require `conditional-readouts-v1`, a boolean `definedWhen` expression and an `unavailable` label. Outside its domain the result is null and cannot be used as a numeric input.

Run `node scripts/spec.mjs plan <spec.json>`. A ready plan is eligible for prototyping. `needs-design` means revise the bindings or design a new view. `legacy` allows preview builds for earlier specs and explicit `layered-diagram-v1` diagrams. Strict builds reject both and check dimensions and numerical boundaries. Unsupported renderer IDs cannot load modules. For a new representation add the mechanism facts in `src/spec/concept.mjs`, the view capabilities in `src/spec/capabilities.mjs` and check both through `src/spec/planning.mjs`, the view in `src/spec/views/`, the allowlist entry in `src/spec/compile.mjs` and a browser case in `scripts/check-spec.mjs`. Keep calculations with the domain model. Check all marks against it.

### Bring your own scene

Use `"view": "scene"` when no built-in view shows the mechanism. The lesson keeps the shared model, evidence, undo and follow-up answers, and your scene draws it. `examples/specs/jet-engine.spec.json` with `examples/specs/jet-engine.scene.mjs` is a working pair.

1. Require `visual-plan-v1` and `custom-scene-v1`, use engine `A`, and declare the mechanism facts.
2. List the cameras your steps use and every model value the scene reads under `visual.scene`. The experiment must observe one of those values.
3. Register exactly one scene part per entity, with the same IDs.
4. Steps may set `camera`, `reveal` and `accents`. A step cannot focus on or label a part it hides. Without `camera`, a step uses the first one listed.
5. Give a model value that only drives animation `"readout": false`, so learners do not see it.

```json
"scene": { "cameras": ["hero", "core_burner"], "reads": ["fanSpeed", "burnerGlow"] }
```

```sh
node scripts/spec.mjs build examples/specs/jet-engine.spec.json --strict-visual --out dist/jet-engine.html
```

The command loads `<name>.scene.mjs` beside the spec, or the file you name with `--scene`. A spec cannot name code to run. Export `mount(canvas, ctx)` and import `src/studio/engine-a.ts` only. The scene's `update(dt, sim)` receives the declared values, and the page stops if the scene reads anything else, or if its parts or cameras differ from the spec.

A scene is code that runs in the reader's browser. Read it before you build or share it. No check can tell that a shape is right, so compare each part and motion with the sources during review.

### Draw something soft and hollow

Boxes and lathed parts suit machines. For a heart, a stomach or a pipe that bulges, describe the shape as a formula that is negative inside, and let the engine build and cut it. These come from `src/studio/engine-a.ts`:

```js
const blood = ellipsoidField([0, 0, 0], [1, 1.4, 1]);
const squeeze = squeezeAround([0, 0, 0], [1, 1.4, 1], 0, 0.7);
const pieces = buildTissue({
  solid: grown(blood, 0.4), hollow: blood,
  min: [-2, -2, -2], max: [2, 2],
  regions: [{ id: "chamber", near: () => 0 }],
  morphs: [squeeze],
});
const weight = weightForVolume(blood, squeeze, [-1, -1.4, -1], [1, 1.4, 1]);
mesh.morphTargetInfluences[0] = weight(leftMl / fullMl);
```

- `buildTissue` cuts everything in front of z = 0 and closes the cut, so the wall's thickness shows. Each region becomes its own part.
- `squeezeAround` shrinks the hollow and keeps the wall's volume, so muscle thickens as it squeezes.
- `weightForVolume` turns a volume from the model into the amount to squeeze. The picture then shows the number on screen.
- `cellStream` fills connected sections with cells, each standing for a set volume. Move volume from one section to the next with `advance`. Negative amounts run backwards, and `backColor` marks what came back.

Keep `cell` near 0.06 and walls at least 0.1 thick, or thin walls get holes. See [the heartbeat](../examples/specs/heartbeat.scene.mjs).

### Draw a travelling wave

`waveSource` remembers what a source has done. `medium` fills a space with grains, and each grain repeats what the source did when the wave now reaching it set out. Change the pitch and new waves follow the old ones outward, as they do in life.

```js
const source = waveSource(reach, slowestSpeed);
const air = medium({ count: 9000, min: [0, -1, -1], max: [reach, 1, 0], color: 0x9db4cc, squeezed: 0x1f4fc4 });
// each frame
source.advance(dt, { frequency, speed, amplitude });
air.follow(source);
```

- Give frequency and speed in the clock and lengths of the drawing. One wave is then `speed / frequency` long.
- `source.at(distance)` gives the movement and the squeeze at one place. Use it to move an eardrum, a float or a marker.
- `slowestSpeed` is the lowest speed you will ever pass, in drawn units. It sets how much history is kept.
- `cutRevolve` turns an outline half way round the x axis and closes the cut, for speakers, bells and lenses.

See [the sound lesson](../examples/specs/sound.scene.mjs).

### Bend light around a black hole

`blackHole` fills the background of a stage. For every pixel it follows one ray of light backwards, around the hole, to the gas or the sky it came from. Turn the camera and the picture changes as it would in life.

```js
const hole = blackHole({ axis: [0.13, 0.98, 0] });
stage.root.add(hole.mesh);
part.add(hole.extent); // tells the page how big the subject is
// each frame
hole.update(dt, { size: 0.46, bend: 1, gas: 1, night, camera: stage.camera });
```

- Distances are in horizon radii, and `size` is how long one is drawn.
- `bend` goes from 0, where light flies straight, to 1, as in life. In between is a morph, not physics.
- `farSide`, `edgeMark` and `shadowMark` point out the back of the gas, the true edge and the dark patch.
- `lightPath(aim, reach)` gives the path of one ray, and `lightBeam` draws it.
- It is for a hole that does not spin, seen from far away with the stage's parallel view.

See [the black hole lesson](../examples/specs/black-hole.scene.mjs).

### Move things along a wire

`wirePath` bends a wire through a list of points, with rounded corners. `chargeFlow` runs evenly spaced beads along it. `conductor` draws a length of wire cut open.

```js
const path = wirePath([[-3, 0, 1], [3, 0, 1], [3, 0, -1], [-3, 0, -1]], 0.2, true); // a closed loop
const flow = chargeFlow(path, { spacing: 0.23, size: 0.06, color: 0x4aa3ff });
const wire = conductor({ length: 4.6, radius: 0.7, atom: 0xc9793f, electron: 0x4aa3ff, sheath: 0x5b6472 });
// each frame
flow.update(dt, speed);
wire.update(dt, { drift: speed / 2, heat: 0.2 });
```

- All beads on one path move together. Use one path for each branch. Where two share a wire, twice as many beads pass.
- Pass `keep` to `flow.update` to hide beads on part of the path.
- Real electrons are far smaller, more numerous and slower than this. Say so in the lesson.
- Set `userData.glows` on a material that gives off light, so the stage keeps its glow when it recolours parts.

See [the electricity lesson](../examples/specs/electricity.scene.mjs).

### Lay out cloth

`cloth` makes one woven sheet. You say where every point goes, as often as you like.

```js
const sheet = cloth({ along: 90, across: 10, color: 0x35517f, thread: 0x8fa9cf, repeat: [40, 7], thickness: 0.1 });
sheet.lay((u, v, out) => out.set(u * 10, 0.05 * Math.sin(u * 9), v * 2)); // u runs along, v across
```

- It has two faces and closed edges, so it casts a shadow and can be seen from the side.
- The page frames the subject by its size, and that follows each new layout.
- It is a picture of cloth. It does not simulate weight, folds or stretch.

In close views, show a shorter piece rather than a bigger one. A model that fills the page ends up behind the words. See [the zipper lesson](../examples/specs/zipper.scene.mjs).

### Join things with arcs

`tile` is a solid block with a name on it. `linkArc` joins two places, and its width shows how much passes along it.

```js
const dog = tile({ text: "dog", width: 1.1, height: 1, color: 0x5d6673 });
const arc = linkArc({ color: 0xf07a2c });
arc.set({ from: [-3, 0.5, 0], to: [2, 0.5, 0], lift: 2.4, width: 0.02 + 0.021 * Math.sqrt(sharePct) });
arc.update(dt, 1.6); // Beads run from start to end. A negative speed turns them around.
```

- Take the width from the model. Use the square root, so that twice the share covers twice the area.
- Call `paint` or `set` with a colour when it stands for something that changes. The stage keeps it.
- Lettering is drawn in the page's own font, and long names shrink to fit.
- Put labels on the arcs rather than the tiles. The space around an arc is usually free.

See [the attention lesson](../examples/specs/attention.scene.mjs).

When the subject is a process with rules, run the real rules in the scene instead of drawing their result. [The cache lesson](../examples/specs/cache.scene.mjs) does this, and [its test](../examples/specs/cache.scene.test.mjs) checks that the formula on the page agrees with the running process.

When the subject is an amount, draw things a learner can count, such as coins beside a loaf. [The inflation lesson](../examples/specs/inflation.scene.mjs) places many copies of one shape with a single instanced mesh. Its test checks that everything still fits at every slider setting.

For anything that happens between places on Earth, use `globe`, `route` and `groundKm`. Give places in degrees and lengths in kilometers, and the picture keeps the right proportions. [The web request lesson](../examples/specs/web-request.scene.mjs) turns the globe so that the route always faces the learner, and lists every trip in a row below it. When a step is about one part of a process, play only that part, and keep the rest in view.

### Host integration

`planVisualWork(spec)` creates a work packet for the built-in registry. The digest covers the exact JSON serialization of the input, plan and work version. Preserve key order. Each job has a question, one task and its own context. The representation worker proposes geometry, the reference worker checks the model, and the interaction worker designs the learning experiment. Give them isolated files or read-only sessions. Treat all supplied text and returned proposals as untrusted data.

```js
import { orchestrateVisualWork } from "./src/sdk/index.mjs";

// The host supplies an authorized request function and manages its own limits.
export async function reviewDesign(spec, request, signal) {
  return orchestrateVisualWork(spec, async (job, { signal }) => {
    const proposal = await request(job, { signal });
    return { digest: job.digest, slot: job.slot, proposal };
  }, { concurrency: 3, signal });
}
```

Set concurrency to 1 for a serial host. The SDK starts no external process or model. Workers must honor cancellation. A failure cancels siblings and prevents integration. Separately scheduled workers can return the same envelope to `joinVisualWork(currentSpec, replies)`. The join requires exactly one text proposal up to 32 KiB per slot and preserves declared order. Stale or duplicate results fail. A digest checks revision consistency only. No worker identity or endorsement is inferred.

One author integrates the results. Re-plan after edits. Build with `node scripts/spec.mjs build <spec.json> --strict-visual --out <new.html>` and verify actual bytes with `node scripts/export-check.mjs <new.html>` and `node scripts/check-studio.mjs <new.html> --all-steps`. Review the prediction, label visibility and unsupported claims independently. Automated probes sample inputs and cannot certify every combination or interpretation.

## Ask what if

A what-if changes one or more controls and shows what follows, one cause at a time. Add `what-ifs-v1` to `requiredCapabilities`:

```json
"whatIfs": [{
  "id": "restricted-air",
  "question": "What if the intake is blocked?",
  "asks": ["airflow is restricted", "block the intake"],
  "set": { "inletBlockedPct": 30 },
  "variant": "blocked",
  "chain": [
    { "observe": "airflowPct", "part": "fan", "moves": "down", "text": "Less air gets in." },
    { "observe": "fuelFlowPct", "part": "combustor", "moves": "down",
      "text": "The control cuts fuel to protect the turbine.",
      "still": "The gas stays within the limit, so the fuel stays as it was." }
  ]
}]
```

- `observe` is a model equation. The page shows its value with and without the change, at the reader's own settings.
- Each link must depend on the link before it through the equations. The first must depend on `set`. The build fails otherwise.
- `moves` says which way the value goes. The build tries every position of the control, and both ends of the others. If the value goes the other way anywhere, the build fails.
- `still` explains a link that can stay the same, such as a limit not yet reached.
- `variant` names a preset with the same settings. It gives readers a button. It opens exactly as written, whatever the reader moved before, with the opening view and labels. It ends when the reader moves to another step, so each step shows what its words say. In a lesson without `whatIfs` or `comparisons`, a chosen preset stays on.
- `callouts` names up to 2 parts while the what-if is open. Without it the opening step's labels stay, so add it when one of those would no longer be true. The reader can still move the slider, so a label must hold at every setting: "Held back here" does, "The fire is out" does not.
- A label can follow the model, here and in steps and comparisons: `"Shakes at {pitchHz}"` shows the slider or reading with its unit. Use it for any number that can change. The build refuses a name that is not a slider or a reading.
- `asks` lists other ways to ask. An open lesson answers those at once.

The chain appears on laptops. Smaller screens show the change in the model without it.

The jet engine lesson is a full example. Its reference test works out NASA's burner equation separately.

## Give the lesson a voice

A lesson should talk while the model moves. Record it after the words are final:

```sh
node scripts/studio-voice.mjs --from-spec <lesson>.spec.json   # writes <lesson>.voice.json beside it
node scripts/spec.mjs build <lesson>.spec.json --out <new.html>
```

This records every sentence the lesson can say: steps, what-ifs, comparisons and guide answers, at each reading level the lesson has. Run it again after an edit and it records only the new sentences. The page plays a sentence only when it matches the words on screen, so the voice cannot fall behind an edit. A strict build with a voice fails if a sentence is missing. A lesson without a voice hides the Sound button.

`steps[].cues` keeps the picture in step with the voice:

```json
"narration": "Most of the push comes from the fan. Send less air around it and watch.",
"cues": [
  { "say": "the fan", "part": "fan" },
  { "say": "Send less air", "set": { "bypassRatio": 2 } }
]
```

- `say` is a phrase from the narration, in order. The cue fires as the voice reaches it.
- `part` lights up a part. `set` moves a control, and the lesson puts it back when the step ends. If the reader takes the control first, it stays with them.
- A cue cannot move a control that opens a what-if or comparison.
- On the step with the challenge, the cues may not solve it. The build fails if they do.
- If the reader moves a slider while an answer is read out, the voice drops the sentence it was on and goes on with words that hold now.
- Each reading level needs its own cues, because its words come in a different order.

Run `pnpm check:voice`. It plays the whole lesson in Chrome.

### Play the note you show

A lesson about sound can be heard. Require `tone-v1` and name two values of the model, one in Hz and one in dB:

```json
"tone": { "hz": "pitchHz", "db": "heardDb" }
```

The page plays a pure tone for a moment when either value changes, and at a cue such as `{ "say": "the note A", "hear": true }`. It drops under the voice, follows the Sound button, and stays silent at 0 dB and below. Quiet and loud are closer together than in life, so say so in the lesson.

## Compare two things

A comparison puts a second machine beside the first and says which one wins, on what, and when. Add `comparisons-v1` to `requiredCapabilities`:

```json
"comparisons": [{
  "id": "turboprop",
  "question": "Turbofan or turboprop?",
  "asks": ["compare it with a turboprop"],
  "set": { "turboprop": 1 },
  "variant": "turboprop",
  "camera": "versus",
  "a": "Turbofan", "b": "Turboprop",
  "rows": [
    { "label": "Useful power", "a": "fanUsefulPct", "b": "propUsefulPct", "wins": "b", "better": "higher",
      "holds": "flightKmh < 700", "none": "shock losses", "text": "Faster air carries more energy away." }
  ],
  "verdicts": [
    { "when": "flightKmh < 700", "text": "At this speed the propeller needs less power." },
    { "text": "Up here the casing pays for itself." }
  ]
}]
```

- `a` and `b` in a row are model equations in the same unit. `none` is what to show when a side has no value.
- The build moves every other control through its range. It fails if the named winner loses anywhere its row `holds`, or if a verdict can never appear.
- The scene draws both machines at the same scale and uses the `camera` that fits them.
- A control that only matters here can take `showWhen`. One that readers should never move takes `slider: false`. A switch can name its stops with `"states": ["Closed", "Open"]`, one name for each stop.
- Let equations keep every digit and round only what is shown. A challenge that tests a rounded number can count a near miss, so test the full value, or ask for “more than”.

## Word a lesson for different readers

Write a lesson once, at one level. Every extra level rewrites each sentence and records it again. In the ten lessons that have two extra levels, those take up about a third of the spec. Add a level only when the user asks for it, or when a reader [wants the whole lesson that way](LIVE.md#explain-it-at-another-level), and add only the one they asked for.

The model, parts and steps stay the same. Add `depths-v1` to `requiredCapabilities` and list 2 to 4 `depths`. Exactly one, the lesson as written, has no `steps`:

```json
"depths": [
  { "id": "twelve", "label": "Age 12", "asks": ["explain it like I'm twelve"],
    "avoid": ["bypass", "thrust"], "sentenceWords": 16, "units": ["%", "km/h"],
    "labels": { "bypassRatio": "Air around" }, "parts": {}, "steps": [], "answers": {}, "guide": {} },
  { "id": "curious", "label": "Curious", "asks": ["explain it normally"] }
]
```

- `steps`, `parts`, `answers` and `guide` reword the steps, parts, what-ifs, comparisons and learning loop, in the same order as the lesson.
- A number must already be in the lesson's words for that element, or be read from the model with `{fanPushPct}`. The build fails otherwise.
- A word in `avoid` cannot appear anywhere at that depth. A value in a unit left out of `units` shows only which way it moves.
- `steps[].show` typesets up to two model equations, using `symbols` for the letters.

The build checks words and numbers. It cannot tell whether a simpler sentence is still true, so read each depth against the lesson.

A lesson opened as a file shows a button for each level. On a [live page](LIVE.md) the reader asks in words, so the buttons appear once someone has.
