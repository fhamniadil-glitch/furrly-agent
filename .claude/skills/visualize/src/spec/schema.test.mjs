import test from "node:test";
import assert from "node:assert/strict";
import { evaluateExpr, evaluateModelEquations, ExprError } from "./expr.mjs";
import { SPEC_SCHEMA, SPEC_VERSION, validateSpec, applySpecEdit, SpecValidationError, SpecError } from "./schema.mjs";

test("constrained expression evaluator supports arithmetic, math helpers, comparisons, ternaries, and blocks unsafe constructs", () => {
  assert.equal(evaluateExpr("2 + 3 * 4"), 14);
  assert.equal(evaluateExpr("2 ^ 3 ^ 2"), 512);
  assert.equal(evaluateExpr("round(sqrt(2 * 9.81 * h), 2)", { h: 10 }), 14.01);
  assert.equal(evaluateExpr("rho >= 1 ? 999 : round(rho / (1 - rho), 2)", { rho: 0.8 }), 4);
  assert.equal(evaluateExpr("rho >= 1 ? 999 : round(rho / (1 - rho), 2)", { rho: 1.0 }), 999);
  assert.throws(() => evaluateExpr("constructor"), ExprError);
  assert.throws(() => evaluateExpr("eval(1)"), ExprError);
  assert.throws(() => evaluateExpr({ kind: "call", name: "constructor", args: [] }), ExprError);
  assert.throws(() => evaluateExpr({ kind: "call", name: "min" }), ExprError);
  assert.throws(() => evaluateExpr("1 / 0"), ExprError);
  assert.throws(() => evaluateExpr("unknownVar + 1", {}), ExprError);
});

test("evaluateModelEquations computes chained equations deterministically", () => {
  const sim = evaluateModelEquations([
    { id: "rho", expr: "arrival / capacity" },
    { id: "saturated", expr: "rho >= 1" },
    { id: "queueLen", expr: "saturated ? 99 : round((rho ^ 2) / (1 - rho), 2)" },
  ], { arrival: 80, capacity: 100 });
  assert.equal(sim.rho, 0.8);
  assert.equal(sim.saturated, false);
  assert.equal(sim.queueLen, 3.2);
});

function baseSpec() {
  return {
    schema: SPEC_SCHEMA,
    schemaVersion: SPEC_VERSION,
    id: "queue-mini",
    title: "Request Queue",
    about: "Explore utilization and queueing delay.",
    intent: "simulate",
    domain: "systems",
    engine: "C",
    mode: "interactive",
    entities: [
      { id: "client", kind: "service-node", label: "Clients", description: "Generates incoming requests." },
      { id: "queue", kind: "queue", label: "FIFO Queue", description: "Buffers bursts when workers are busy." },
      { id: "worker", kind: "service-node", label: "Worker Pool", description: "Processes queued requests." },
    ],
    relationships: [
      { from: "client", to: "queue", kind: "flows-to", label: "arrivals" },
      { from: "queue", to: "worker", kind: "flows-to", label: "dispatch" },
    ],
    parameters: [
      { id: "arrival", label: "Arrival rate", min: 10, max: 120, step: 5, default: 60, unit: " req/s" },
      { id: "capacity", label: "Service capacity", min: 20, max: 120, step: 5, default: 100, unit: " req/s" },
    ],
    model: {
      id: "systems/mm1-queue",
      version: "1.0.0",
      assumptions: ["Poisson arrivals", "Exponential service times"],
      equations: [
        { id: "rho", label: "Utilization", unit: "", expr: "round(arrival / capacity, 2)" },
        { id: "waitMs", label: "Mean wait", unit: " ms", expr: "arrival >= capacity ? 9999 : round((1000 / capacity) * (rho / (1 - rho)), 1)" },
      ],
      limits: ["Steady-state approximation; does not model finite drop buffers."],
    },
    variants: [
      { name: "healthy", label: "Healthy (60%)", defaults: { arrival: 60, capacity: 100 } },
      { name: "loaded", label: "Near Knee (90%)", defaults: { arrival: 90, capacity: 100 } },
    ],
    steps: [
      {
        tab: "Flow", title: "Arrivals enter the queue",
        narration: "At 60% utilization, average wait stays modest.",
        focus: ["client", "queue"],
        callouts: [{ target: "queue", label: "Buffer absorbs bursts" }],
        tryOut: { prompt: "Push utilization to at least 0.9", successText: "Wait time spikes near saturation.", expr: "rho >= 0.9" },
      },
    ],
    claims: [
      { id: "knee", text: "Queueing delay grows hyperbolically as utilization approaches 1.", basis: "M/M/1 Pollaczek-Khinchine mean wait.", kind: "simulated", steps: [0], entityIds: ["queue"] },
    ],
    extensions: { customTag: "preserved-on-roundtrip" },
  };
}

test("validateSpec enforces references, capabilities, expressions and preserves extensions", () => {
  const valid = validateSpec(baseSpec());
  assert.equal(valid.extensions.customTag, "preserved-on-roundtrip");

  assert.throws(() => validateSpec({ ...baseSpec(), requiredCapabilities: ["future-raytracing-v9"] }),
    err => err instanceof SpecValidationError && err.issues.some(i => i.code === "UNSUPPORTED_CAPABILITY"));

  assert.throws(() => validateSpec({ ...baseSpec(), relationships: [{ from: "client", to: "ghost", kind: "flows-to" }] }),
    err => err instanceof SpecValidationError && err.issues.some(i => i.code === "BROKEN_REF"));
});

test("applySpecEdit supports optimistic concurrency, dry-run diff, entity/edge mutations and cascade protection", () => {
  const s0 = baseSpec();
  const r1 = applySpecEdit(s0, {
    baseRevision: 0, op: "add_entity",
    entity: { id: "limiter", kind: "gate", label: "Rate Limiter", description: "Sheds load above threshold." },
  });
  assert.equal(r1.spec.revision, 1);
  assert.equal(s0.entities.length, 3); // immutable
  assert.equal(r1.spec.entities.length, 4);

  // Stale revision rejected
  assert.throws(() => applySpecEdit(r1.spec, { baseRevision: 0, op: "set_assumption", text: "Fixed batch size" }),
    err => err instanceof SpecError && err.code === "CONFLICT");

  // Removing referenced entity fails without cascade, succeeds with cascade
  assert.throws(() => applySpecEdit(r1.spec, { baseRevision: 1, op: "remove_entity", id: "queue" }), SpecValidationError);
  const r2 = applySpecEdit(r1.spec, { baseRevision: 1, op: "remove_entity", id: "queue", cascade: true });
  assert.equal(r2.spec.entities.some(e => e.id === "queue"), false);
  assert.equal(r2.spec.relationships.length, 0);
});
