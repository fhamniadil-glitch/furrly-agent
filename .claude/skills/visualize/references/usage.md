# Per-lesson usage

Scaffolding starts a local timer. For an existing project, start it immediately before the first development action. Use a separate directory for every deliverable. Pause while waiting for external input or switching to unrelated work. Resume in the same session. End as soon as development and QA finish, before posting, publishing or waiting for human signatures.

```sh
node scripts/studio-usage.mjs start <folder>
node scripts/studio-usage.mjs pause <folder>
node scripts/studio-usage.mjs resume <folder>
node scripts/studio-usage.mjs status <folder>
node scripts/studio-usage.mjs finish <folder> --artifact <lesson.html>
```

Deliver the generated `usage.json` next to the exact HTML. It binds the report to the file hash without modifying a reviewed document. Report all models, total tokens (cached input counted once), active elapsed time and estimated model USD. Preserve each previous receipt before starting a new generation. For each dedicated Codex reviewer (including any follow-up turns) add `--worker <thread-id>` to finish. The tracker validates parentage and combines their calls once using the union of active intervals. Never sum overlapping wall times.

Only active intervals in the current thread count. When the local Codex log contains both the end of one turn and the start of another, the timer excludes that gap automatically. Quiet time during a build still counts. Use explicit pause and resume for unrelated work within a turn or when supplying external events. Avoid unrelated calls in the same session. Usage events are attributed by their completion timestamp. The tracker reads local Codex usage counters. Other hosts can pass `--events file.json`, an array of objects containing `at` (epoch milliseconds), `model`, `input`, `cached`, `output` and `total` for each request. Missing counters or unknown prices must be reported as unavailable. The estimate assumes standard short-context [OpenAI API rates](https://developers.openai.com/api/docs/pricing) on the recorded rate date. Billing plans, other service tiers, local speech and tools are outside this estimate.
