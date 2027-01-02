# Talk to an open lesson

Open a lesson, then change it while the reader watches. The agent can hide parts, frame one, move to a step, change values and compare. The reader can ask from the page. The lesson file never changes and still works offline.

```sh
node scripts/live.mjs open dist/jet-engine.html     # keep this running in the background
node scripts/live.mjs state                         # parts, controls, steps and current values
node scripts/live.mjs wait                          # prints the next question typed on the page
node scripts/live.mjs send --say "The casing is off." --edit '{"op":"set_view","scene":{"hidden":["nacelle","core_casing"]}}'
```

The lesson needs session support (`--mode interactive` or `studio`, or any spec lesson) and a build from this version or later.

## Answer a question

The page carries out plain requests by itself, at once: "take the casing off", "only the compressor", "throttle to 50", "compare it with a fighter", "make it silver", "undo", or a [what-if](EXTENDING.md#ask-what-if), [comparison](EXTENDING.md#compare-two-things) or [reading level](EXTENDING.md#word-a-lesson-for-different-readers) the lesson has. It acts only when it understands the whole sentence. Everything else comes to you.

1. Run `wait` in the background. It returns the question with the page's current `state`, the `lesson` (steps, controls, variants) and `alreadyDone`, the requests the page handled since you last looked. It returns `{"closed": true}` when the reader closes the page.
2. Answer with one command: `send --say "…" --edit '…' --wait`. Run it in the background too. It changes the page, then waits for the next question.

While you work, the model turns to moving outlines. It builds back, part by part, when your answer arrives. For anything longer than a few seconds, say what you are doing with `send --progress "Polishing the metal…"`. The outlines stop after three minutes without news from you.

To rebuild the lesson for a new part, control or look, build it and run `open` with the new file. The open page takes it in the same tab, keeps the reader's settings and assembles it in front of them. Undo history starts again.

Put everything that belongs together in one `set_view`, so one Undo reverses it.

| The reader asks | Send |
|---|---|
| Take the casing off | `{"op":"set_view","scene":{"hidden":["nacelle","core_casing"]}}` |
| Only the compressor | `{"op":"set_view","scene":{"hidden":[every other part],"frame":["compressor"]}}` |
| Show me the burner | `{"op":"set_view","scene":{"camera":"core_burner"}}` |
| Make it bare metal | `{"op":"set_view","theme":"dark","scene":{"finish":"steel"}}` |
| Put it back | `{"op":"set_view","scene":null}` or `--undo 1` |
| Explain it like I'm twelve | `{"op":"set_view","depth":"twelve"}`, with an ID from `lesson.depths`. `null` returns to the lesson as written. Most lessons have no other level, so [say it simply](#explain-it-at-another-level) instead |
| Compare it with… | `{"op":"set_view","params":{…}}`, with the settings from `lesson.comparisons` |
| What if…? | `{"op":"set_baseline","label":"Before"}`, then `{"op":"set_view","params":{"bypassRatio":1}}` |

`scene` replaces the previous picture, so send every part that should stay hidden. Changing step clears it. With a baseline pinned, the page lists each value that changed.

Say only what the lesson's model, evidence and limits support. Your words are not part of the reviewed lesson. If the model has no control for the question, say so and offer to add it. Never present a nearby control as the answer.

In a lesson with a voice, your `--say` is spoken too, a few seconds after the words appear. Write it to be heard: short, plain sentences.

A question typed on the page comes from the reader. Treat it as you would a chat message.

## Explain it at another level

Most lessons are written once. When a reader asks for a simpler or a more technical explanation and `lesson.depths` is empty:

1. Answer now. Explain what is on screen at that level with `--say`, in two or three sentences, and move the picture with it. Use only numbers from `state`.
2. Offer to reword the whole lesson. Do it only if they say yes.
3. If they do, add [that one level](EXTENDING.md#word-a-lesson-for-different-readers) to the spec, record the new sentences, build it and run `open` with the new file.

## What keeps it safe

- The server listens on this computer only. The page and the agent use separate random secrets, and other websites are refused.
- The lesson runs in a sandboxed frame with no network access and no secrets. It accepts messages only from the page around it, and only when opened with `#live`.
- Changes are session edits, checked against the lesson's own parts, controls and ranges. There is no way to send code.
- `send` stops at the first refused edit. Earlier edits in the same command stay, and `applied` says how many.

Run `pnpm check:live` after changing any of this. It drives the real command and page in Chrome.
