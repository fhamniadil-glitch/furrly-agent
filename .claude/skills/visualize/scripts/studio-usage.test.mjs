import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activeIntervals } from "./studio-usage.mjs";

const entry = (ms, type, info = null) => JSON.stringify({
  timestamp: new Date(ms).toISOString(), type: "event_msg", payload: { type, info },
});
const gap = (a, b) => [entry(a, "task_complete"), entry(b, "task_started")].join("\n");

test("measure only confirmed gaps, even across explicit pause and resume intervals", () => {
  const trace = [gap(10, 32), "partial line", gap(50, 60), entry(88, "task_complete")].join("\n");
  const timer = [[5, 20], [25, 27], [30, 80], [85, 90]];
  assert.deepEqual(activeIntervals(timer, trace), [[5, 10], [32, 50], [60, 80], [85, 90]]);
  assert.deepEqual(activeIntervals(timer, ""), timer);
  assert.deepEqual(activeIntervals(timer, entry(82, "task_started")), timer);
  assert.deepEqual(activeIntervals(timer, gap(20, 25)), timer);
  assert.deepEqual(activeIntervals(timer, JSON.stringify({ type: "message", payload: { type: "task_complete" } })), timer);
  assert.deepEqual(activeIntervals([[1, 90]], [entry(5, "turn_aborted"), entry(80, "task_started")].join("\n")),
    [[1, 5], [80, 90]]);
});

test("a real CLI receipt ignores inter-turn idle time and out-of-range usage", t => {
  const dir = mkdtempSync(join(tmpdir(), "studio-clock-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const id = "11111111-0000-4000-8000-222222222222";
  const home = join(dir, "sessions/2000/01/01");
  mkdirSync(home, { recursive: true });
  const run = command => execFileSync(process.execPath,
    [join(import.meta.dirname, "studio-usage.mjs"), command, dir],
    { env: { ...process.env, CODEX_THREAD_ID: id, CODEX_HOME: dir }, encoding: "utf8" });
  run("start");
  const clock = join(dir, ".studio-timer.json");
  const event = ms => entry(ms, "token_count", {
    total_token_usage: { total_tokens: ms },
    last_token_usage: { input_tokens: 6, cached_input_tokens: 2, output_tokens: 3, total_tokens: 9 },
  });
  writeFileSync(clock, JSON.stringify({ ...JSON.parse(readFileSync(clock)), start: null, intervals: [[100, 950]] }));
  writeFileSync(join(home, "trial-" + id + ".jsonl"), [
    event(101), entry(150, "task_complete"), event(300), entry(910, "task_started"), event(922),
  ].join("\n"));
  const preview = JSON.parse(run("status"));
  assert.equal(preview.durationMs, 90);
  assert.equal(preview.totalTokens, 18);
  assert.equal(preview.intervals.length, 2);
  assert.deepEqual(JSON.parse(run("finish")), preview);
});

test("an inherited aborted turn does not hide a completed worker or count as development", async () => {
  const { workerRanges } = await import("./studio-usage.mjs");
  const trace = [entry(9,"task_complete"),entry(10,"task_started"), entry(10,"task_complete"),
    entry(10,"task_started"),entry(11,"turn_aborted"),entry(20,"task_started"),entry(60,"task_complete")];
  assert.deepEqual(workerRanges(trace, 5, 65), [[20,60]]);
  assert.throws(() => workerRanges(trace.slice(0,-1), 5,65));
  assert.throws(() => workerRanges(trace, 5,59));
  assert.throws(() => workerRanges([...trace,entry(61,"task_started"),entry(62,"turn_aborted")],5,65));
});
