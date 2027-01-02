# Visualize foundation

Use [the task map](../AGENTS.md) to find the implementation and focused tests. Existing lessons keep their imports and output paths. The compatibility baseline is v4.0.0 at `3f2a18f`.

## Choose the starting view

Call `routeTopic(prompt, { mode: "auto" })` from `src/sdk/index.mjs`. Pass its resolved `mode` and confirmed `engine` to `studioPage`. Handle ambiguous engines before building. Both presentations share one model and renderer. Omit `mode` to preserve legacy page output. For runtime behavior see the [player contract](../references/studio-director.md).

## Use Visualize from a Node agent

From the repository root, run this example with `node --input-type=module`. It reads the embedded JSON without loading the lesson in a browser or executing its model.

```js
import { readFileSync } from "node:fs";
import { extractStudioConfigFromHtml, checkLesson } from "./src/sdk/index.mjs";

const html = readFileSync("gallery/lessons/nvidia-rubin-nvl72.html", "utf8");
const config = extractStudioConfigFromHtml(html);
checkLesson(config);
console.log(config.title, config.steps.length, config.evidence.limits);
```

This is a local Node entry point. A consuming tool can choose each operation explicitly.

| Operation | API | What it establishes |
|---|---|---|
| Choose a renderer | `routeTopic(prompt)` | A recommendation. Handle `ambiguous` before scaffolding. |
| Look for an existing lesson | `routeTopicWithCatalog(createCatalog(), { prompt })` | Follow the [suggested action](MCP.md#decide-whether-to-reuse-a-lesson). Check the candidate's controls, evidence and review before reuse. |
| Resume an experiment | `resolveLessonLink(catalog, { lessonId, mode, step, variant, controls })` | Only `lessonId` is required. Returns a [validated relative link](MCP.md#resume-an-experiment). It never executes the model. |
| Prepare or build trusted input | `normalizeStudioConfig(spec)`, `studioPage(spec)` | A normalized configuration or offline HTML. See [director contract](../references/studio-director.md). |
| Inspect a build | `extractStudioConfigFromHtml(html)`, `checkLesson(config)` | Parse and check the declared lesson structure. Leave missing metadata unknown. |
| Recheck evidence | `verifySources(evidence, directory)`, `requireCurrent(evidence)` | Pinned excerpts and freshness under [evidence rules](../references/evidence.md). Meaning and source quality still require review. |
| Compare model answers | `benchmarkCases(domain)`, `runBenchmarks(cases, variants, model)` | Agreement on named fields in independent cases. Run trusted models only. |
| Check a portable review | `checkReviewRecord(htmlBuffer, review)` | Binding to those HTML bytes and applicable review rules. The full local review also needs the raw model, screenshots and browser results. |

Treat thrown errors as failed checks. Keep drafts distinct from reviewed work. Avoid inferring an engine from a topic when reading old HTML. Do not execute code from arbitrary HTML to recover missing data.

## Read a manifest

```js
import { createCatalog } from "./src/sdk/index.mjs";

const catalog = createCatalog();
const { manifest } = catalog.load("nvidia-rubin-nvl72");
console.log(manifest.engine, manifest.engineSource, manifest.review.status, manifest.review.why);
```

`catalog.list()` returns `{ lessons, skipped, nextScanOffset }`. Pass `{ expectedSha256: manifest.review.sha256 }` as the second argument to `catalog.load(id, options)` or include the same field in `resolveLessonLink` to reject changed bytes. A trusted Node caller can also read the raw `config` from `load()`. Keep that object local. For a single HTML buffer, use `readLessonManifest(bytes, { reviewBytes })`. For the review alone, use `reviewStatus(bytes, reviewBytes)`. Both inputs are file bytes. See [agent inspection](MCP.md) for scope and status meanings.

## Trace one parameter

1. In [the LRU builder](../examples/lru-studio/build.mjs), find `capacity` in the control and variant defaults. The builder declares Engine C and embeds the model.
2. [Normalization](../src/contracts/studio.mjs) prepares the controls. The [compiler](../src/compiler/studio-page.mjs) serializes them into the standalone page.
3. [The player](../src/runtime/director.mjs) passes the active parameters to `runSim`. [The model](../examples/lru-studio/model.mjs) clamps capacity to 2–5 and evicts the least recently used entry when the cache fills.
4. [Evidence tests](../scripts/evidence.test.mjs) compare the eviction order with independent timestamps. [Domain cases](../domains/lru-trace/cases.mjs) supply additional checks. Run `pnpm check:studio` for browser replay.
5. Inspect the resulting file with `node scripts/inspect-lesson.mjs --include-dist local:lru-studio`. The manifest identifies the engine without executing the model.

## Where changes belong

- The compiler writes the standalone document. The runtime controls playback, input, telemetry and evidence display. Keep serialized callbacks self-contained. Test a real HTML build when moving their dependencies.
- Import `src/studio/engine-a.ts` for a physical scene and `src/studio/engine-c.ts` for a diagram. Keep scene-specific code in the project. Reusable rendering belongs in the matching engine directory. The stage assembles camera, rendering and interaction state.
- Put independent reference cases in [domains](../domains/README.md). Neither renderer needs to know the topic. Reviewers maintain the trust registry separately.
- The files under `src/studio/` and the original CLI paths are supported entry points. Change the implementation once in its owning module. Keep old paths as thin adapters where necessary.
- New scaffolds use [examples/studio](../examples/studio/README.md) or [examples/legacy](../examples/legacy/README.md) by default. Use the generated paths printed by the CLI. Existing v4 directories stay in place. For tools that enumerate projects use `projectDirs(root)` from `scripts/lib/projects.mjs`. Use `projectPath(root, slug)` for lookup. Both helpers recognize a project by a `build.mjs` or `scene.ts` file. Empty folders and unrelated files do not reserve names. Each project slug must be unique across all three locations, ignoring case. Explicit output directories outside the tree are independent.

## Check a migration

1. Start with a clean copy of the base revision and a separate candidate checkout using the same Node version, lockfile and Chrome. Install each with `pnpm install --frozen-lockfile`.
2. Run the [CI commands](../.github/workflows/ci.yml). The export fixture checks the names of v4 runtime exports and three domain digests. The compile-only fixture imports 104 public type names across three v4 paths. Consumer tests exercise representative behavior. Reproducibility compares two builds **of the same revision**.
3. In each checkout run the following to build two representative pages. Change `out` to a different absolute directory for each checkout.

```sh
out=/tmp/visualize-base
mkdir -p "$out"
for id in lru-studio schwarzschild
do
  node "examples/$id/build.mjs" --out "$out/$id.html"
done
```

4. From the candidate compare the two builds with the same browser. Only use trusted local builds.

```sh
node scripts/compare-studio.mjs /tmp/visualize-base /tmp/visualize-candidate dist/comparison --added-engine lru-studio schwarzschild
```

Use `--added-engine` only when crossing the first engine metadata migration. It permits just the addition of C on LRU or A on turbofan and reports that exception. Omit the flag for strict comparison.

When comparing earlier dual-view files with their first control-link builds, pass `--added-control-links`. This allows only the new `controlLinkVersion: 1` declaration on files with an existing mode. States and screenshots must still agree exactly.

Use `--added-mute` to allow the initial `muted: false` declaration on a previously audible dual-view file. A changed audio track or an actual change to the playback default still fails the comparison.

The comparison checks serialized configuration and three sampled states per lesson, including telemetry and screenshots. It freezes the clock, seeds randomness and disables CSS animation. Inspect the saved PNGs and state JSON for differences. Run live Studio checks separately for interaction, timing and viewport behavior. Sampled frames cannot establish every animation or factual claim.

5. When generated bytes change, retain the old signed artifacts with their original review records. Obtain fresh checks and review for the exact replacement bytes before publication. Keep compatibility and implementation changes separable so an affected change can be reverted without rewriting evidence.
