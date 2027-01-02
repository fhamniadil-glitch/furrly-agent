import { test } from "node:test";
import assert from "node:assert/strict";
import { quickCommand } from "./commands.mjs";

const part = (id, kind, label, names = [], hidden = false) => ({ id, kind, label, description: label + " does its job.", names: [label, id.replace(/_/g, " "), ...names], hidden });
const engine = (over = {}) => ({
  step: 0, variant: "airliner", scene: null, canUndo: true, canFinish: true, params: {},
  parts: [
    part("nacelle", "boundary", "Bypass cowling"), part("fan", "rotor", "Front fan", ["Giant front fan", "Fan blades (schematic)"]),
    part("core_casing", "boundary", "Core casing"), part("compressor", "rotor", "Compressor", ["Axial compressor"]),
    part("combustor", "stage", "Combustor", ["Burning core", "Steady annular burner"]), part("turbine", "rotor", "Turbine", ["Rear power turbine"]),
    part("shaft", "stage", "Drive shaft"), part("bypass_flow", "stage", "Bypass stream"), part("core_flow", "stage", "Core stream"),
  ], ...over,
});
const lesson = {
  steps: [{ title: "Overview" }, { title: "The fan" }],
  controls: [{ id: "throttlePct", label: "Throttle", min: 20, max: 100, step: 1, unit: "%" }, { id: "bypassRatio", label: "Bypass ratio", min: 1, max: 10, step: 1, unit: "x" }],
  variants: [{ name: "airliner", label: "Airliner (8:1)" }, { name: "fighter", label: "Fighter (1:1)" }],
};
const ask = (text, over) => quickCommand(text, engine(over), lesson);
const view = (text, over) => ask(text, over)?.edits.at(-1);

test("plain requests are carried out at once", () => {
  const casing = { op: "set_view", scene: { hidden: ["nacelle", "core_casing"] } };
  for (const text of ["Take the casing off", "take the casting off", "Can you take off the casing please?", "remove the casing", "Hide the cover"]) assert.deepEqual(view(text), casing, text);
  const only = view("Only the compressor").scene;
  assert.deepEqual(only.frame, ["compressor"]);
  assert.equal(only.hidden.length, 8);
  assert.deepEqual(view("just the compressor").scene, only);
  assert.deepEqual(view("show me only the burner").scene.frame, ["combustor"]);
  assert.deepEqual(view("hide the fan and the turbine").scene.hidden, ["fan", "turbine"]);
  assert.deepEqual(view("throttle to 50%").params, { throttlePct: 50 });
  assert.deepEqual(view("full throttle").params, { throttlePct: 100 });
  assert.deepEqual(view("set the bypass ratio to 3").params, { bypassRatio: 3 });
  assert.equal(view("make it silver").scene.finish, "steel");
  assert.equal(view("dark mode").theme, "dark");
  assert.equal(view("next step").step, 1);
  assert.equal(ask("undo").undo, 1);
  assert.deepEqual(ask("Compare it with a fighter jet").edits, [{ op: "set_baseline", label: "Airliner (8:1)" }, { op: "set_view", variant: "fighter" }]);
});

test("a request builds on what is already shown", () => {
  const bare = engine().parts.map(p => ({ ...p, hidden: p.kind === "boundary" }));
  const scene = { hidden: ["nacelle", "core_casing"], finish: "steel" };
  assert.deepEqual(view("hide the fan", { parts: bare, scene }).scene, { hidden: ["nacelle", "core_casing", "fan"], finish: "steel" });
  assert.deepEqual(view("put the casing back on", { parts: bare, scene }).scene, { finish: "steel" });
  assert.deepEqual(view("add the casing on again", { parts: bare, scene }).scene, { finish: "steel" });
  assert.equal(ask("take the casing off", { parts: bare, scene }).edits, undefined);
  assert.equal(view("put it back", { parts: bare, scene }).scene, null);
});

test("anything unclear or beyond the lesson goes to the agent", () => {
  for (const text of [
    "What if airflow is restricted?", "Compare it with a turboprop", "Explain it like I'm twelve", "Why does the fan spin?",
    "take the wings off", "take the core off", "throttle to 500", "bypass ratio to 2.5", "hide everything", "only",
    "Add the casing on again & make it look like SpaceX", "make it look like SpaceX", "do not take the casing off", "take the casing off and explain why it matters", "",
  ]) assert.equal(ask(text), null, text);
  assert.equal(ask("make it silver", { canFinish: false }), null);
});

test("a what-if is recognised in the lesson's own words, and only then", () => {
  const comparisons = [{ question: "Turbofan or turboprop?", asks: ["compare with a turboprop"], variant: "turboprop" }];
  const whatIfs = [{ id: "restricted-air", question: "What if the intake is blocked?", asks: ["airflow is restricted", "block the intake"], set: { inletBlockedPct: 30 }, variant: "blocked" }];
  const say = (text, over) => quickCommand(text, engine(over), { ...lesson, whatIfs, comparisons })?.edits[0];
  for (const text of ["Compare it with a turboprop", "compare with a turboprop", "Turbofan or turboprop?"]) assert.deepEqual(say(text), { op: "set_view", variant: "turboprop" }, text);
  assert.equal(say("compare it with a rocket"), undefined);
  // A what-if asked while two engines are side by side leaves the comparison.
  assert.deepEqual(say("block the intake", { variant: "turboprop", whatIf: { rows: [] } }), { op: "set_view", variant: "blocked" });
  for (const text of ["What if airflow is restricted?", "what happens when the airflow gets restricted", "Block the intake", "What if the intake is blocked?"]) {
    assert.deepEqual(say(text), { op: "set_view", variant: "blocked" }, text);
  }
  assert.deepEqual(say("What if airflow is restricted?", { variant: "fighter" }), { op: "set_view", params: { inletBlockedPct: 30 } }, "keeps the engine you chose");
  for (const text of ["What if half the intake is blocked?", "What if the fan stops?", "Why is airflow restricted at altitude?", "What if airflow is not restricted?"]) assert.equal(say(text), undefined, text);
});

test("a depth is asked for in plain words", () => {
  const named = { ...lesson, controls: [{ ...lesson.controls[1], names: ["Bypass ratio", "Air around"] }] };
  assert.deepEqual(quickCommand("air around to 1", engine(), named), { edits: [{ op: "set_view", params: { bypassRatio: 1 } }], say: "Air around: 1x." });
  const depths = [
    { id: "twelve", asks: ["explain it like i m twelve", "make it simpler"] },
    { id: "curious", asks: ["explain it normally"], asWritten: true },
    { id: "engineer", asks: ["show me the equations"] },
  ];
  const say = text => quickCommand(text, engine(), { ...lesson, depths })?.edits[0];
  for (const text of ["Explain it like I'm twelve", "explain it like I’m twelve.", "Make it simpler please"]) assert.deepEqual(say(text), { op: "set_view", depth: "twelve" }, text);
  assert.deepEqual(say("Show me the equations"), { op: "set_view", depth: "engineer" });
  assert.deepEqual(say("explain it normally"), { op: "set_view", depth: "curious" });
  for (const text of ["Explain like i am 10", "explain it to a 7 year old", "Explain this like I'm five", "explain it to a child"]) assert.deepEqual(say(text), { op: "set_view", depth: "twelve" }, text);
  for (const text of ["explain it like a pirate", "explain it like I'm 40"]) assert.equal(say(text), undefined, text);
});
