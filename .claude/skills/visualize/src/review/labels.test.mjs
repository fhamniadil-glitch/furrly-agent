import assert from "node:assert/strict";
import { test } from "node:test";
import { staleLabels } from "./labels.mjs";

const run = ({ params }) => ({ speed: 331 + 0.6 * params.warm, waveM: 343 / params.pitch, gravity: 9.81 });
const lesson = (label, cues, more = {}) => ({
  variants: [{ name: "a", label: "Everyday", defaults: { pitch: 440, warm: 20 } }],
  controls: [{ id: "pitch", label: "Pitch", min: 110, max: 880 }, { id: "warm", label: "Temperature", min: 0, max: 40, hidden: true }],
  telemetry: [{ id: "speed", label: "Speed" }], steps: [{ sim: {}, callouts: [{ target: "x", label }] }], spec: { steps: [{ cues }] }, ...more,
});

test("a label that states a slider's value goes stale when the voice or a reader moves it", () => {
  const [found] = staleLabels(lesson("Shakes 440 times", [{ say: "twice", set: { pitch: 880 } }]), run);
  assert.deepEqual([found.id, found.now, found.after], ["pitch", 880, "the voice moves the sliders"]);
  assert.equal(staleLabels(lesson("Shakes 440 times"), run)[0].after, "moving Pitch");
});

test("a preset can make a result in a label stale, at any reading level", () => {
  const variants = [{ name: "a", label: "Everyday", defaults: { pitch: 440, warm: 20 } }, { name: "hot", label: "Hot", defaults: { pitch: 440, warm: 40 } }];
  assert.equal(staleLabels(lesson("Moves at 343 m/s", undefined, { variants }), run)[0].after, "choosing Hot");
  const spec = { steps: [{}], depths: [{ id: "base" }, { id: "twelve", steps: [{ callouts: ["Goes 343 metres"] }] }] };
  assert.equal(staleLabels(lesson("Moves", undefined, { variants, spec }), run).length, 1);
});

test("an answer with labels of its own replaces the opening ones, and its own are checked too", () => {
  const variants = [{ name: "a", label: "Everyday", defaults: { pitch: 440, warm: 20 } }, { name: "hot", label: "Hot", defaults: { pitch: 440, warm: 40 } }];
  const spec = label => ({ steps: [{}], whatIfs: [{ id: "hot", variant: "hot", set: { warm: 40 }, callouts: [{ target: "x", label }] }] });
  assert.equal(staleLabels(lesson("Moves at 343 m/s", undefined, { variants, spec: spec("Faster now") }), run).length, 0);
  assert.equal(staleLabels(lesson("Moves", undefined, { variants, spec: spec("Still 440") }), run)[0].after, "moving Pitch");
});

test("a constant, a live value, a goal and a setting that names itself stay true", () => {
  for (const label of ["Pulls at 9.81", "Shakes {pitch} times", "At least 440 times", "440 at rest", "One wave", "Room 7"]) assert.deepEqual(staleLabels(lesson(label), run), [], label);
});
