import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileSpecToStudio } from "../spec/compile.mjs";
import { evaluateVisualQuality } from "./visual-quality.mjs";
import { validateSpec } from "../spec/schema.mjs";
import { guidedMoves } from "./guided-scenarios.mjs";
const load = (id) =>
  JSON.parse(
    readFileSync(
      new URL("../../examples/specs/" + id + ".spec.json", import.meta.url),
    ),
  );
const strict = (spec) => compileSpecToStudio(spec, { strictVisual: true });
function build() {
  const spec = load("gear-pair");
  spec.id = "new-lesson";
  spec.steps.reverse();
  const step = spec.steps[0].title;
  spec.learningLoop = {
    observe: "Watch the driven gear.",
    predict: "Which way?",
    manipulate: "Pick high torque.",
    discover: "Compare output torque.",
    explain: "Opposite motion at the mesh.",
    test: "Exceed the torque threshold.",
    transfer: "Try another ratio.",
    predictChoice: {
      prompt: "Output rotation?",
      options: ["Reverse", "Forward"],
      correctIndex: 0,
      explanation: "External contact reverses rotation.",
    },
  };
  spec.learningChecks = {
    version: 1,
    scenarios: [
      {
        id: "base",
        step,
        params: {},
        checks: [{ field: "outputTorqueNm", eq: 22.5, unit: "N*m" }],
        accepted: false,
      },
      {
        id: "boost",
        step,
        preset: "high-torque",
        checks: [{ field: "outputTorqueNm", eq: 100, unit: "N*m" }],
        accepted: true,
        choiceChecks: ["outputRpm < 0", "outputRpm > 0"],
      },
    ],
    stages: {
      observe: "base",
      predict: "boost",
      manipulate: "boost",
      discover: "boost",
      explain: "base",
      test: "boost",
      transfer: "base",
    },
  };
  return spec;
}
test("unregistered guided lesson with challenge first builds strictly", () =>
  assert.ok(strict(build()).length));
test("legacy pilot reference follows the mechanism across renames and whitespace", () => {
  const s = load("pid-control");
  s.id = "pid-servo-lab";
  s.learningLoop.explain += " ";
  assert.ok(strict(s).length);
});
test("invalid guide references and wrong solutions block strict validation", () => {
  for (const edit of [
    (c) => (c.stages.transfer = "absent"),
    (c) => (c.scenarios[1].id = "base"),
    (c) => (c.scenarios[0].step = "bad"),
    (c) => (c.scenarios[1].checks[0].unit = "m"),
    (c) => (c.scenarios[1].params = { inputRpm: 601 }),
    (c) => (c.scenarios[1].checks[0].eq = 90),
    (c) => (c.scenarios[1].accepted = false),
    (c) => (c.scenarios[1].caseId = "absent"),
    (c) => (c.scenarios[1].choiceChecks = ["1 > 0", "1 < 0"]),
    (c, s) => (s.learningLoop.predictChoice.correctIndex = 1),
    (c) => (c.scenarios[0].checks[0].tolerance = -1),
  ]) {
    const s = build();
    edit(s.learningChecks, s);
    assert.equal(evaluateVisualQuality(s).ok, false, String(edit));
  }
});
test("guides propagate to the interaction worker and malformed input fails schema validation", async () => {
  const { validateSpec } = await import("../spec/schema.mjs");
  const { planVisualWork } = await import("../spec/orchestration.mjs");
  const s = build();
  assert.deepEqual(
    planVisualWork(s).jobs[2].context.learningChecks,
    s.learningChecks,
  );
  s.learningChecks.version = 42;
  assert.throws(() => validateSpec(s), /INVALID_GUIDED_SCENARIOS/);
  s.learningChecks.version = 1;
  delete s.learningLoop;
  assert.throws(() => validateSpec(s), /INVALID_GUIDED_SCENARIOS/);
});

test("unfamiliar guided egg-beater and small-moon lessons compile strictly without core edits", () => {
  // 1. Egg-beater (mesh view): hand crank drives fast whisk pinion with predict + transfer choices
  const beater = load("gear-pair");
  beater.id = "kitchen-egg-beater";
  delete beater.numbers["high-torque.inputTorqueNm"];
  beater.title = "How a Hand Egg Beater Spins Whisks Faster";
  beater.visual.shortTitle = "Egg beater";
  beater.visual.question = "Why does one slow crank turn spin the beater whisks several times?";
  beater.variants = [
    { name: "whip", label: "Fast whip", defaults: { driverTeeth: 48, drivenTeeth: 12, inputRpm: 120, inputTorqueNm: 4 } },
    { name: "fold", label: "Slow fold", defaults: { driverTeeth: 24, drivenTeeth: 24, inputRpm: 120, inputTorqueNm: 4 } },
  ];
  Object.assign(beater.parameters[0], { min: 12, max: 48, step: 4, default: 48 });
  Object.assign(beater.parameters[1], { min: 12, max: 48, step: 4, default: 12 });
  Object.assign(beater.parameters[2], { min: 60, max: 600, step: 60, default: 120 });
  Object.assign(beater.parameters[3], { min: 2, max: 20, step: 2, default: 4 });
  beater.steps[1].tryOut.expr = "abs(outputRpm) >= 400";
  beater.learningLoop = {
    observe: "At 48 crank teeth meshing with 12 whisk teeth, the whisk turns four times faster in reverse.",
    predict: "If the crank and whisk have equal 24-tooth gears, how does whisk speed compare?",
    manipulate: "Switch to Slow fold and compare output speed and torque.",
    discover: "Equal tooth counts give equal speed magnitude and torque, while 48:12 quadruples speed.",
    explain: "Pitch-circle contact fixes speed ratio as -driverTeeth / drivenTeeth.",
    test: "Reach at least 400 rpm at the whisk.",
    transfer: "Which choice doubles whisk speed from the equal-gear baseline?",
    predictChoice: {
      prompt: "In Slow fold (24:24 at 120 rpm), what is outputRpm?",
      options: ["-120 rpm (equal magnitude, opposite direction)", "-480 rpm (four times faster)"],
      correctIndex: 0,
      explanation: "Equal tooth counts keep speed magnitude equal while external meshing reverses direction.",
    },
    transferChoice: {
      prompt: "At 48:12 and 120 rpm input, which statement holds?",
      options: ["Whisk speed magnitude reaches 480 rpm while torque drops to 1 N*m", "Torque rises to 16 N*m"],
      correctIndex: 0,
      explanation: "Speed multiplies by 4 while ideal torque divides by 4.",
    },
  };
  beater.learningChecks = {
    version: 1,
    scenarios: [
      {
        id: "beater-default",
        step: beater.steps[1].title,
        checks: [
          { field: "outputRpm", eq: -480, unit: "rpm" },
          { field: "outputTorqueNm", eq: 1, unit: "N*m" },
        ],
        accepted: true,
        choiceChecks: ["outputRpm == -480 && outputTorqueNm == 1", "outputTorqueNm == 16"],
      },
      {
        id: "beater-fold",
        step: beater.steps[1].title,
        preset: "fold",
        checks: [{ field: "outputRpm", eq: -120, unit: "rpm" }],
        accepted: false,
        choiceChecks: ["outputRpm == -120", "outputRpm == -480"],
      },
    ],
    stages: {
      observe: "beater-default",
      predict: "beater-fold",
      manipulate: "beater-fold",
      discover: "beater-default",
      explain: "beater-default",
      test: "beater-default",
      transfer: "beater-default",
    },
  };
  assert.ok(strict(beater).length > 0);

  // False transfer answer blocks strict validation
  const badTransfer = structuredClone(beater);
  badTransfer.learningLoop.transferChoice.correctIndex = 1;
  assert.equal(evaluateVisualQuality(badTransfer).ok, false);

  // 2. Small-moon lesson (orbit view): rare passing witness reached via preset + partial params
  const moon = load("orbital-escape");
  moon.id = "small-moon-escape";
  // A made-up world, so it rests on its own model and cites nothing.
  delete moon.evidence;
  moon.selfContained = "An invented small moon. Only the ratios to Earth matter here.";
  moon.claims = moon.claims.map(({ sources, passages, ...c }) => ({ ...c, kind: c.kind === "sourced" ? "illustrative" : c.kind }));
  moon.numbers = Object.fromEntries(Object.entries(moon.numbers).map(([key, n]) => [key.replace("super-earth", "tiny-moon"), n]));
  for (const key of Object.keys(moon.numbers)) moon.numbers[key] = { chosen: "A starting value for the invented moon." };
  moon.title = "Escaping a Small Airless Moon";
  moon.visual.shortTitle = "Small moon";
  moon.visual.question = "How does shrinking planet mass cut escape speed on a small moon?";
  Object.assign(moon.parameters[0], { min: 0.01, max: 20, step: 0.01 });
  Object.assign(moon.parameters[1], { min: 0.25, max: 5, step: 0.01 });
  moon.variants = [
    { name: "earth-like", label: "Earth baseline", defaults: { massEarth: 1, radiusEarth: 1 } },
    { name: "tiny-moon", label: "Tiny moon", defaults: { massEarth: 0.01, radiusEarth: 0.25 } },
  ];
  for (const s of moon.steps) delete s.variant;
  moon.steps.at(-1).tryOut.expr = "massEarth == 0.01 && radiusEarth == 0.27";
  moon.learningLoop = {
    observe: "At 1 Earth mass and 1 Earth radius, escape speed is 11.19 km/s.",
    predict: "Does shrinking mass to 0.01 Earth masses lower escape speed?",
    manipulate: "Switch to Tiny moon and nudge radius to 0.27 Earth radii.",
    discover: "Lower mass and larger radius both reduce escape velocity.",
    explain: "Escape velocity scales as sqrt(2GM / R).",
    test: "Hit the small-moon target mass 0.01 and radius 0.27.",
    transfer: "Compare circular speed with escape speed on the small moon.",
    predictChoice: {
      prompt: "On Tiny moon (0.01 M_E, 0.27 R_E), is escape speed under 3 km/s?",
      options: ["Yes, under 3 km/s", "No, over 10 km/s"],
      correctIndex: 0,
      explanation: "With M/R = 0.01/0.27, escape speed drops well below 3 km/s.",
    },
    transferChoice: {
      prompt: "Which ratio holds between escape and circular speed?",
      options: ["Escape exceeds circular speed", "Circular exceeds escape speed"],
      correctIndex: 0,
      explanation: "Escape velocity is always sqrt(2) times circular velocity.",
    },
  };
  moon.learningChecks = {
    version: 1,
    scenarios: [
      {
        id: "moon-base",
        step: moon.steps.at(-1).title,
        checks: [{ field: "escapeKmS", eq: 11.19, unit: "km/s", tolerance: 0.02 }],
        accepted: false,
      },
      {
        id: "moon-target",
        step: moon.steps.at(-1).title,
        preset: "tiny-moon",
        params: { radiusEarth: 0.27 },
        checks: [{ field: "escapeKmS", eq: 2.15, unit: "km/s", tolerance: 0.05 }],
        accepted: true,
        choiceChecks: ["escapeKmS < 3", "escapeKmS > 10"],
      },
      {
        id: "moon-transfer",
        step: moon.steps.at(-1).title,
        preset: "tiny-moon",
        params: { radiusEarth: 0.27 },
        checks: [{ field: "orbitKmS", eq: 1.52, unit: "km/s", tolerance: 0.05 }],
        accepted: true,
        choiceChecks: ["escapeKmS > orbitKmS", "orbitKmS > escapeKmS"],
      },
    ],
    stages: {
      observe: "moon-base",
      predict: "moon-target",
      manipulate: "moon-target",
      discover: "moon-target",
      explain: "moon-target",
      test: "moon-target",
      transfer: "moon-transfer",
    },
  };
  assert.ok(strict(moon).length > 0);
});

test("simultaneous legacy answer-key edits, prototype keys, and null-readout distractors are handled safely", () => {
  // Simultaneous edit of legacy PID option text, correctIndex, and learningChecks.prediction.answer is still caught
  const pid = load("pid-control");
  pid.learningLoop.predictChoice.options[0] = "Zero overshoot guaranteed";
  pid.learningLoop.predictChoice.correctIndex = 0;
  pid.learningChecks.prediction.answer = "Zero overshoot guaranteed";
  assert.equal(evaluateVisualQuality(pid).ok, false);

  // Prototype key inside scenario params is rejected
  const proto = build();
  proto.learningChecks.scenarios[0].params = JSON.parse('{"__proto__":{"polluted":1}}');
  assert.equal(evaluateVisualQuality(proto).ok, false);

  // Distractor referencing an unavailable (null) readout evaluates cleanly to false instead of crashing
  const queue = load("queue-latency");
  queue.id = "guided-queue-null";
  const step = queue.steps.at(-1).title;
  queue.learningLoop = {
    observe: "Observe default queue wait.",
    predict: "What happens above capacity?",
    manipulate: "Push arrival above capacity.",
    discover: "No steady state exists at overload.",
    explain: "Queue grows without bound when arrival >= capacity.",
    test: "Keep wait below threshold.",
    transfer: "Check overload vs steady state.",
    predictChoice: {
      prompt: "At arrival 120 > capacity 100, is mean wait finite?",
      options: ["No finite steady-state wait (utilization >= 100%)", "Finite wait under 50 ms"],
      correctIndex: 0,
      explanation: "Overloaded M/M/1 queues have no finite stationary mean wait.",
    },
  };
  queue.learningChecks = {
    version: 1,
    scenarios: [
      {
        id: "q-base",
        step,
        checks: [{ field: "waitMs", eq: 15, unit: "ms" }],
        accepted: false,
      },
      {
        id: "q-pass",
        step,
        params: { arrival: 90 },
        checks: [{ field: "waitMs", eq: 90, unit: "ms" }],
        accepted: true,
      },
      {
        id: "q-over",
        step,
        params: { arrival: 120 },
        checks: [{ field: "waitMs", eq: null, unit: "ms" }],
        accepted: true,
        choiceChecks: ["rho >= 1", "waitMs < 50"],
      },
    ],
    stages: {
      observe: "q-base",
      predict: "q-over",
      manipulate: "q-over",
      discover: "q-over",
      explain: "q-over",
      test: "q-pass",
      transfer: "q-over",
    },
  };
  assert.ok(strict(queue).length > 0);
});

test("shipped guides are data only and break when a number or answer drifts", () => {
  for (const [id, stage, field] of [
    ["queue-latency", "predictChoice", "waitMs"],
    ["compound-growth", "transferChoice", "real"],
  ]) {
    assert.equal(evaluateVisualQuality(load(id)).ok, true, id);
    const answer = load(id);
    const choice = answer.learningLoop[stage];
    choice.correctIndex = (choice.correctIndex + 1) % choice.options.length;
    assert.equal(evaluateVisualQuality(answer).ok, false, id + " answer");
    const model = load(id);
    model.model.equations.find((e) => e.id === field).expr = "round(1, 0)";
    assert.equal(evaluateVisualQuality(model).ok, false, id + " model");
  }
});

test("a guide must describe the page as it opens", () => {
  for (const edit of [
    (s) => s.variants.reverse(),
    (s) => (s.steps[0].variant = "knee"),
    (s) => (s.steps[0].sim = { arrival: 80 }),
    (s) => (s.learningLoop.observe = s.learningLoop.observe.replace("15 ms", "150 ms")),
  ]) {
    const s = load("queue-latency");
    edit(s);
    assert.match(JSON.stringify(evaluateVisualQuality(s).blockers), /observation/, String(edit));
  }
  // A guide may open on a preset that differs from the control defaults.
  const s = load("queue-latency");
  s.parameters[0].default = 30;
  for (const c of s.learningChecks.scenarios) if (!c.preset && !c.params) c.preset = "healthy";
  assert.equal(evaluateVisualQuality(s).ok, true);
});

test("empty proofs and misspelled fields are rejected", () => {
  for (const edit of [
    (c) => Object.assign(c.scenarios[0].checks[0], { eq: -777, tolerance: 1e9 }),
    (c) => (c.scenarios[0].checks[0].tolerence = 1),
    (c) => (c.scenarios[1].choiceChecks = ["waitMs != waitMs", "waitMs != waitMs", "waitMs == waitMs"]),
    (c) => (c.scenarios[0].choiceChecks = ["waitMs == 15"]),
    (c) => (c.scenarios[0].step = 4),
    (c) => (c.scenarios[0] = null),
    (c) => (c.observationFields = ["arrival"]),
    (c) => (c.stages.transfer = c.stages.predict),
  ]) {
    const s = load("queue-latency");
    edit(s.learningChecks);
    const { ok, blockers } = evaluateVisualQuality(s);
    assert.equal(ok, false, String(edit));
    assert.match(blockers.map((b) => b.message).join(), /Guided replay failed for/, String(edit));
  }
  const s = load("queue-latency");
  delete s.learningLoop;
  assert.equal(evaluateVisualQuality(s).ok, false);
});

test("the report lists numbers a reviewer must work out", () => {
  const s = load("queue-latency");
  s.learningLoop.predictChoice.explanation = "The wait goes from 15 ms to 900 ms.";
  const note = evaluateVisualQuality(s).advisories?.find((a) => a.code === "AUTHOR_GUIDE_SCENARIOS");
  assert.match(note.message, /predictChoice 900/);
});

test("each wrong answer has its own reason", () => {
  for (const spoil of [
    (c) => (c.whyNot[0] = c.whyNot[1]),
    (c) => (c.whyNot[0] = null),
    (c) => (c.whyNot[2] = "The right answer is not wrong."),
    (c) => c.whyNot.pop(),
  ]) {
    const s = load("queue-latency");
    spoil(s.learningLoop.predictChoice);
    assert.throws(() => validateSpec(s), /one different reason per wrong option/);
  }
  const s = load("queue-latency");
  delete s.learningLoop.predictChoice.whyNot;
  assert.ok(evaluateVisualQuality(s).advisories.some((a) => a.code === "NO_REASON_FOR_WRONG_ANSWERS"));
});

test("an answer runs from the state its question describes", () => {
  const drawn = load("queue-latency"), own = drawn.parameters.find((p) => p.step > 0), at = guidedMoves(drawn).predict.after.step;
  drawn.steps[at].sim = { ...drawn.steps[at].sim, [own.id]: own.max };
  drawn.variants = drawn.variants?.map((v) => ({ ...v, defaults: Object.fromEntries(Object.entries(v.defaults ?? {}).filter(([k]) => k !== own.id)) }));
  for (const c of drawn.learningChecks.scenarios) delete c.params?.[own.id];
  assert.equal(guidedMoves(drawn).predict.before.params[own.id], own.max, "a question keeps what its step sets");
  const s = load("queue-latency"), { predict, transfer } = guidedMoves(s);
  assert.deepEqual([predict.before.params.arrival, predict.after.params.arrival], [60, 90]);
  assert.deepEqual([transfer.before.params, transfer.after.params], [{ arrival: 90, capacity: 100 }, { arrival: 90, capacity: 120 }]);
  assert.deepEqual(transfer.watch, ["waitMs", "headroom"]);
  const choice = s.learningChecks.scenarios.find((c) => c.before);
  for (const before of ["nowhere", choice.id]) {
    choice.before = before;
    assert.throws(() => validateSpec(s), /before\./);
  }
});

test("Try starts where Observe left its control, and Discover shows the result it talks about", () => {
  const { observe, manipulate, discover } = guidedMoves(load("jet-engine"));
  assert.deepEqual([observe, manipulate, discover].map((m) => m.params.bypassRatio), [8, 8, 2]);
  assert.ok(manipulate.step === discover.step && manipulate.step !== observe.step);
});

test("a reading level words the guide without changing its answers", () => {
  const s = load("jet-engine"), twelve = s.depths.find((d) => d.id === "twelve");
  validateSpec(s);
  const spoil = (edit, pattern) => {
    const copy = structuredClone(s);
    edit(copy.depths.find((d) => d.id === "twelve").guide);
    assert.throws(() => validateSpec(copy), pattern);
  };
  assert.equal(twelve.guide.predictChoice.options.length, s.learningLoop.predictChoice.options.length);
  spoil((g) => delete g.explain, /Word this part of the guide/);
  spoil((g) => g.predictChoice.options.reverse().pop(), /in the same order/);
  spoil((g) => (g.predictChoice.explanation = "The fan now gives 45% of the push."), /does not say "45"/);
  spoil((g) => (g.explain = "The core throws air back very fast."), /"core" is a word this depth avoids/);
});
