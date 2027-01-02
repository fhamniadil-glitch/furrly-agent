import test from "node:test";
import assert from "node:assert/strict";
import {
  SESSION_SCHEMA, MAX_SESSION_BYTES, SessionError,
  createSessionState, validateSession, applySessionEdit,
  undoSessionEdit, redoSessionEdit, diffSessions, computeSessionImpact,
  encodeSessionHash, decodeSessionHash,
} from "./session.mjs";

const SHA = "a".repeat(64);

function sampleConfig(overrides = {}) {
  return {
    sceneId: "turbofan-studio",
    title: "High-Bypass Turbofan",
    engine: "A",
    mode: "interactive",
    muted: false,
    controlLinkVersion: 1,
    sessionVersion: 1,
    themeDefault: "light",
    variants: [
      { name: "airliner", label: "Airliner (8:1)", defaults: { bypassRatio: 8, throttle: 0.8 } },
      { name: "fighter", label: "Fighter (1:1)", defaults: { bypassRatio: 1, throttle: 0.9 } },
    ],
    controls: [
      { id: "bypassRatio", label: "Bypass ratio", min: 1, max: 12, step: 0.5, unit: ":1" },
      { id: "throttle", label: "Throttle", min: 0.2, max: 1, step: 0.1, unit: "" },
    ],
    telemetry: [
      { id: "tsfc", label: "Fuel burn" },
      { id: "thrust", label: "Net thrust" },
    ],
    steps: [
      {
        step: 0, tab: "Intake", title: "Air enters the fan",
        narration: "Most air bypasses the core.",
        focus: ["fan", "bypass-duct"],
        sim: { bypassRatio: 8, throttle: 0.8 },
        callouts: [{ target: "fan", label: "Front fan" }],
      },
      {
        step: 1, tab: "Fighter", title: "Low-bypass core",
        narration: "A fighter pushes air through the core.",
        variant: "fighter",
        focus: ["core", "nozzle"],
        sim: { bypassRatio: 1, throttle: 0.9 },
        callouts: [{ target: "core", label: "Hot core" }, { target: "nozzle", label: "Exhaust nozzle" }],
      },
    ],
    evidence: {
      version: 2,
      domain: "propulsion",
      claims: [
        { id: "c-bypass", kind: "simulated", when: "always", steps: [0], checks: [{ field: "tsfc", max: 18 }] },
        { id: "c-airliner", kind: "simulated", when: "preset", variant: "airliner", steps: [0], checks: [{ field: "bypassRatio", eq: 8 }] },
        { id: "c-fighter", kind: "simulated", when: "preset", variant: "fighter", steps: [1], checks: [{ field: "bypassRatio", eq: 1 }] },
        { id: "c-fact", kind: "fact", when: "always", steps: [0, 1] },
      ],
      coverage: [
        { title: ["c-fact"], narration: ["c-bypass", "c-airliner"], "callout.0": ["c-fact"] },
        { title: ["c-fighter"], narration: ["c-fighter"], "callout.0": ["c-fact"], "callout.1": ["c-fact"] },
      ],
      sources: [],
      cases: [],
      limits: ["Idealized sea-level static model."],
    },
    ...overrides,
  };
}

test("createSessionState builds a valid visualize.session/1 record with step defaults", () => {
  const config = sampleConfig();
  const session = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });
  assert.equal(session.schema, SESSION_SCHEMA);
  assert.equal(session.revision, 0);
  assert.equal(session.htmlSha256, SHA);
  assert.equal(session.view.step, 0);
  assert.equal(session.view.variant, "airliner");
  assert.equal(session.view.mode, "interactive");
  assert.deepEqual(session.view.params, { bypassRatio: 8, throttle: 0.8 });
  assert.equal(session.baseline, null);
  assert.deepEqual(session.history, { past: [], future: [] });
  validateSession(config, session);
});

test("supports legacy no-mode lessons with view.mode null", () => {
  const config = sampleConfig({ mode: undefined, muted: undefined, controlLinkVersion: undefined, sessionVersion: undefined });
  const session = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });
  assert.equal(session.view.mode, null);
  assert.equal(session.view.muted, false);
  assert.throws(() => applySessionEdit(config, session, { baseRevision: 0, op: "set_view", mode: "studio" }),
    err => err instanceof SessionError && err.code === "INVALID_INPUT");
});

test("optimistic concurrency rejects stale baseRevision and dryRun is immutable", () => {
  const config = sampleConfig();
  const s0 = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });
  const preview = applySessionEdit(config, s0, { baseRevision: 0, op: "set_view", params: { bypassRatio: 4 } }, { dryRun: true });
  assert.equal(preview.dryRun, true);
  assert.equal(s0.view.params.bypassRatio, 8);
  assert.equal(preview.session.view.params.bypassRatio, 4);
  assert.equal(preview.diff.view.params.bypassRatio.before, 8);
  assert.equal(preview.diff.view.params.bypassRatio.after, 4);

  const committed = applySessionEdit(config, s0, { baseRevision: 0, op: "set_view", params: { bypassRatio: 4 } });
  assert.equal(committed.session.revision, 1);
  assert.throws(() => applySessionEdit(config, committed.session, { baseRevision: 0, op: "set_view", params: { bypassRatio: 6 } }),
    err => err instanceof SessionError && err.code === "CONFLICT");
});

test("baseline comparison, parameter deltas, notes, focusEntity, and undo/redo work with monotonic revisions", () => {
  const config = sampleConfig();
  const s0 = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });
  const s1 = applySessionEdit(config, s0, { baseRevision: 0, op: "set_baseline", label: "Cruise 8:1" }).session;
  const s2 = applySessionEdit(config, s1, { baseRevision: 1, op: "set_view", params: { bypassRatio: 4 }, focusEntity: "fan" }).session;
  const s3 = applySessionEdit(config, s2, { baseRevision: 2, op: "add_note", target: { kind: "callout", id: "fan" }, text: "Check lower bypass jet velocity.", author: "agent" }).session;

  const impact = computeSessionImpact(config, s3);
  assert.equal(impact.reviewInvalidated, false);
  assert.equal(impact.status, "clean");
  assert.deepEqual(impact.baselineParamDeltas, [{ id: "bypassRatio", label: "Bypass ratio", unit: ":1", baseline: 8, current: 4, delta: -4 }]);
  assert.equal(s3.overlays.notes.length, 1);
  assert.equal(s3.overlays.notes[0].id, "note-1");

  const u1 = undoSessionEdit(config, s3, { baseRevision: 3 }).session;
  assert.equal(u1.revision, 4);
  assert.equal(u1.overlays.notes.length, 0);
  const u2 = undoSessionEdit(config, u1, { baseRevision: 4 }).session;
  assert.equal(u2.revision, 5);
  assert.equal(u2.view.params.bypassRatio, 8);
  assert.equal(u2.view.focusEntity, null);

  const r1 = redoSessionEdit(config, u2, { baseRevision: 5 }).session;
  assert.equal(r1.revision, 6);
  assert.equal(r1.view.params.bypassRatio, 4);
  assert.equal(r1.view.focusEntity, "fan");
  assert.equal(diffSessions(u2, r1).view.focusEntity.after, "fan");
});

test("add_variant and update_step_copy invalidate review, compute exact affectedClaims, and honor baseVariant constraints", () => {
  const config = sampleConfig();
  const s0 = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });
  const r1 = applySessionEdit(config, s0, {
    baseRevision: 0, op: "add_variant",
    name: "geared", label: "Geared (12:1)", baseVariant: "airliner",
    defaults: { bypassRatio: 12, throttle: 0.7 },
  });
  assert.equal(r1.impact.reviewInvalidated, true);
  assert.equal(r1.impact.status, "modified-in-session");
  // Must flag c-bypass and c-airliner, NOT c-fighter (scoped to another built-in variant) or c-fact (non-simulated without checks)
  assert.deepEqual(r1.impact.affectedClaims, ["c-airliner", "c-bypass"]);

  // Step 1 fixes variant: "fighter", so selecting an airliner-based overlay variant on step 1 must fail.
  assert.throws(() => applySessionEdit(config, r1.session, {
    baseRevision: 1, op: "set_view", step: 1, variant: "geared",
  }), err => err instanceof SessionError && err.code === "INVALID_INPUT");

  const r2 = applySessionEdit(config, r1.session, {
    baseRevision: 1, op: "update_step_copy", step: 0,
    narration: "Higher bypass ratios move more mass flow at lower exhaust speed.",
    callouts: [{ target: "fan", label: "Geared fan" }, { target: "bypass-duct", label: "Bypass duct" }],
  });
  assert.deepEqual(r2.impact.audioInvalidatedSteps, [0]);
  assert.deepEqual(r2.impact.affectedSteps, [0]);
  assert.ok(r2.impact.affectedClaims.includes("c-bypass"));
  assert.ok(r2.impact.affectedClaims.includes("c-fact"));
  assert.ok(!r2.impact.affectedClaims.includes("c-fighter"));

  // Undo step copy and variant restores clean state.
  const u1 = undoSessionEdit(config, r2.session, { baseRevision: 2 }).session;
  assert.deepEqual(u1.overlays.stepCopy, {});
  const u2 = undoSessionEdit(config, u1, { baseRevision: 3 }).session;
  assert.equal(computeSessionImpact(config, u2).reviewInvalidated, false);
});

test("rejects prototype keys, invalid controls, >2 callouts, unknown focus/targets, and enforces 48 KiB + 32-entry history cap", () => {
  const config = sampleConfig();
  const s0 = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });
  assert.throws(() => applySessionEdit(config, s0, { baseRevision: 0, op: "set_view", params: { bypassRatio: 99 } }), /control/i);
  assert.throws(() => applySessionEdit(config, s0, { baseRevision: 0, op: "set_view", params: JSON.parse('{"__proto__":1}') }), /control|invalid/i);
  assert.throws(() => applySessionEdit(config, s0, { baseRevision: 0, op: "set_view", focusEntity: "nonexistent" }), /focus/i);
  assert.throws(() => applySessionEdit(config, s0, {
    baseRevision: 0, op: "update_step_copy", step: 0,
    callouts: [{ target: "fan", label: "A" }, { target: "core", label: "B" }, { target: "nozzle", label: "C" }],
  }), /2 callouts|at most 2/i);
  assert.throws(() => applySessionEdit(config, s0, {
    baseRevision: 0, op: "add_note", target: { kind: "claim", id: "unknown-claim" }, text: "Bad target",
  }), /target/i);

  // 40 sequential edits keep history capped at 32 and size well under 48 KiB
  let cur = s0;
  for (let i = 0; i < 40; i++) {
    const val = 1 + (i % 10);
    cur = applySessionEdit(config, cur, { baseRevision: cur.revision, op: "set_view", params: { bypassRatio: val } }).session;
  }
  assert.equal(cur.history.past.length, 32);
  assert.ok(new TextEncoder().encode(JSON.stringify(cur)).length < MAX_SESSION_BYTES);

  // Oversized session rejected (> 48 KiB)
  const bigNotes = Array.from({ length: 32 }, (_, i) => ({
    id: "note-" + (i + 1), target: { kind: "step", id: "0" }, text: "x".repeat(600), author: "user",
  }));
  const big = { ...s0, overlays: { ...s0.overlays, notes: bigNotes } };
  // 32 * 600 = ~20 KB fits; pad stepCopy narrations + history to exceed 48 KB
  const oversized = { ...big, history: { past: Array.from({ length: 32 }, (_, i) => ({
    revision: i, op: "update_step_copy", summary: "s".repeat(100),
    before: { stepCopy: { 0: { narration: "a".repeat(1100) } } },
    after: { stepCopy: { 0: { narration: "b".repeat(1100) } } },
  })), future: [] } };
  assert.throws(() => validateSession(config, oversized), err => err instanceof SessionError && err.code === "LIMIT");
});

test("encodeSessionHash and decodeSessionHash degrade honestly by capability version", () => {
  const config = sampleConfig();
  let s = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });
  s = applySessionEdit(config, s, { baseRevision: 0, op: "set_baseline", label: "Airliner ref" }).session;
  s = applySessionEdit(config, s, { baseRevision: 1, op: "set_view", params: { bypassRatio: 4 }, focusEntity: "fan" }).session;

  const full = encodeSessionHash(config, s, { sessionVersion: 1, controlLinkVersion: 1, mode: "interactive" });
  assert.equal(full.linkSupport, "full");
  assert.equal(full.requiresSessionFile, false);
  assert.match(full.hash, /b\.variant=airliner/);
  assert.match(full.hash, /b\.p\.bypassRatio=8/);
  assert.match(full.hash, /focus=fan/);
  const decoded = decodeSessionHash(config, "#" + full.hash);
  assert.equal(decoded.focusEntity, "fan");
  assert.deepEqual(decoded.baseline, { label: "Airliner ref", variant: "airliner", params: { bypassRatio: 8, throttle: 0.8 } });

  const legacy = encodeSessionHash(config, s, { sessionVersion: null, controlLinkVersion: null, mode: null });
  assert.equal(legacy.linkSupport, "step-only");
  assert.equal(legacy.requiresSessionFile, true);
  assert.ok(!legacy.hash.includes("b.variant") && !legacy.hash.includes("p.bypassRatio"));
});

test("baseline can compare a different variant even when the active step pins a variant", () => {
  const config = sampleConfig();
  let s = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA, step: 1 });
  assert.equal(s.view.variant, "fighter");
  s = applySessionEdit(config, s, { baseRevision: 0, op: "set_baseline", label: "Airliner", variant: "airliner" }).session;
  assert.equal(s.baseline.variant, "airliner");
  assert.equal(s.baseline.params.bypassRatio, 8);
  assert.equal(computeSessionImpact(config, s).baselineParamDeltas[0].delta, -7);
});

test("M1 & L6 regression: crafted history deltas (__proto__ injection, malformed ops) and MAX_SAFE_INTEGER revision are rejected", () => {
  const config = sampleConfig();
  const s0 = createSessionState(config, { lessonId: "turbofan-studio", htmlSha256: SHA });

  // M1: __proto__ injection via JSON-parsed history.past[0].before.stepCopy
  const craftedProto = JSON.parse(JSON.stringify(s0));
  craftedProto.revision = 1;
  craftedProto.history.past = [{
    revision: 0,
    op: "update_step_copy",
    summary: "Edit step 1 copy",
    before: JSON.parse('{"stepCopy":{"__proto__":{"1":{"title":"<img onerror=1>","narration":"INJECTED"}}}}'),
    after: { stepCopy: { 0: { narration: "Valid narration" } } },
  }];
  assert.throws(() => validateSession(config, craftedProto), /forbidden|invalid/i);
  assert.throws(() => undoSessionEdit(config, craftedProto, { baseRevision: 1 }), /forbidden|invalid/i);

  // M1: mismatched op / forged unvalidated delta payload in history
  const craftedOp = structuredClone(s0);
  craftedOp.revision = 1;
  craftedOp.history.past = [{
    revision: 0,
    op: "set_view",
    summary: "Forged",
    before: { view: { step: 999, variant: "ghost", mode: "interactive", muted: false, theme: "light", params: {}, focusEntity: null } },
    after: { view: structuredClone(s0.view) },
  }];
  assert.throws(() => validateSession(config, craftedOp), /step|invalid/i);

  // L6: MAX_SAFE_INTEGER revision rejected before overflow
  const maxRev = { ...structuredClone(s0), revision: Number.MAX_SAFE_INTEGER };
  assert.throws(() => validateSession(config, maxRev), /revision/i);
});

test("hidden parts and a framed view are checked, undoable and dropped on a new step", () => {
  const config = sampleConfig();
  config.steps[0].camera = { preset: "hero", zoom: 1 };
  config.steps[0].reveal = ["fan", "bypass-duct", "shaft"];
  const start = createSessionState(config, {});
  assert.ok(!Object.hasOwn(start.view, "scene"), "sessions without a scene keep their earlier shape");
  const set = (session, patch) => applySessionEdit(config, session, { baseRevision: session.revision, op: "set_view", ...patch }).session;
  const framed = set(start, { scene: { hidden: ["bypass-duct"], frame: ["shaft"] } });
  assert.deepEqual(framed.view.scene, { hidden: ["bypass-duct"], frame: ["shaft"] });
  assert.deepEqual(diffSessions(start, framed).view.scene, { before: null, after: framed.view.scene });
  assert.equal(encodeSessionHash(config, framed, { sessionVersion: 1, controlLinkVersion: 1, mode: "interactive" }).requiresSessionFile, true);
  assert.deepEqual(set(framed, { params: { bypassRatio: 4 } }).view.scene, framed.view.scene, "a slider keeps the picture");
  assert.ok(!Object.hasOwn(set(framed, { step: 1 }).view, "scene"));
  assert.ok(!Object.hasOwn(set(framed, { scene: null }).view, "scene"));
  assert.deepEqual(undoSessionEdit(config, framed, { baseRevision: framed.revision }).session.view, start.view);
  assert.doesNotThrow(() => validateSession(config, structuredClone(framed)));
  const all = ["fan", "bypass-duct", "shaft", "core", "nozzle"];
  for (const [scene, reason] of [
    [{}, /accepts hidden/], [{ hidden: ["wing"] }, /must list parts/], [{ hidden: ["fan", "fan"] }, /must list parts/],
    [{ hidden: all }, /at least one part/], [{ hidden: ["fan"], frame: ["fan"] }, /while it is hidden/], [{ frame: [] }, /at least one part/],
    [{ frame: ["fan"], camera: "hero" }, /not both/], [{ camera: "moon" }, /one of: hero/], [{ finish: "spacex" }, /must be steel/], [{ code: "alert(1)" }, /accepts hidden/],
  ]) assert.throws(() => set(start, { scene }), reason, JSON.stringify(scene));
});

test("a preset chosen on a step brings its own picture, and a step chosen later keeps its own", () => {
  const config = sampleConfig({ spec: { id: "turbofan" } });
  config.controls.push({ id: "view", label: "What is drawn", min: 1, max: 3, step: 1, unit: "", hidden: true });
  for (const v of config.variants) v.defaults.view = 1;
  config.steps[0].sim = { ...config.steps[0].sim, view: 3 };
  const start = createSessionState(config, {}), set = (session, patch) => applySessionEdit(config, session, { baseRevision: session.revision, op: "set_view", ...patch }).session;
  assert.equal(start.view.params.view, 3);
  const asked = set(start, { variant: "fighter" });
  assert.equal(asked.view.params.view, 1, "the answer is not drawn in the step's special view");
  assert.equal(set(asked, { step: 0, variant: "airliner" }).view.params.view, 3);
});

test("an answer ends when the reader moves to another step, but a chosen model stays", () => {
  const moved = spec => {
    const config = sampleConfig({ spec });
    const set = (session, patch) => applySessionEdit(config, session, { baseRevision: session.revision, op: "set_view", ...patch }).session;
    delete config.steps[1].variant;
    return set(set(createSessionState(config, {}), { variant: "fighter" }), { step: 1 }).view.variant;
  };
  assert.equal(moved({ id: "turbofan", whatIfs: [{ id: "x" }] }), "airliner");
  assert.equal(moved({ id: "turbofan" }), "fighter");
});
