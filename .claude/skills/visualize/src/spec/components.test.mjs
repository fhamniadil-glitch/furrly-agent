import test from "node:test";
import assert from "node:assert/strict";
import { createComponentRegistry } from "./components.mjs";
import { SPEC_SCHEMA, SPEC_VERSION, validateSpec } from "./schema.mjs";
import { answerFollowUp } from "./followup.mjs";

test("outside contributor can register a custom component kind using only documented registry APIs", () => {
  const reg = createComponentRegistry();
  reg.register({
    kind: "heat-exchanger",
    family: "thermal",
    shape: "vessel",
    accent: "#ea580c",
    summary: "Counter-flow thermal transfer core.",
    defaultProps: { effectiveness: 0.85 },
  });
  assert.ok(reg.get("heat-exchanger"));
  assert.ok(reg.list().some(c => c.kind === "heat-exchanger" && c.family === "thermal"));

  const spec = validateSpec({
    schema: SPEC_SCHEMA, schemaVersion: SPEC_VERSION,
    id: "thermal-loop", title: "Heat Exchanger", intent: "simulate", domain: "thermal",
    entities: [{ id: "hx", kind: "heat-exchanger", label: "Core HX" }],
    relationships: [],
    parameters: [{ id: "flow", label: "Flow", min: 1, max: 10, step: 1, default: 5, unit: " L/s" }],
    model: { id: "thermal/hx", version: "1.0.0", assumptions: ["Steady flow"], equations: [{ id: "q", expr: "flow * 4.2" }], limits: ["No phase change"] },
    steps: [{ tab: "Flow", title: "Transfer", narration: "Heat moves across plates.", focus: ["hx"] }],
  }, { knownKinds: reg.kinds() });
  assert.equal(spec.entities[0].kind, "heat-exchanger");

  // L4 regression: built-in kinds cannot be silently overwritten
  assert.throws(() => reg.register({ kind: "queue", family: "evil", shape: "card" }), /Cannot overwrite built-in/i);
});

test("answerFollowUp grounds entity, dependency, assumption, delta, and claim answers without guessing", () => {
  const spec = {
    schema: SPEC_SCHEMA, schemaVersion: SPEC_VERSION,
    id: "queue-demo", title: "Request Queue", intent: "simulate", domain: "systems",
    entities: [
      { id: "client", kind: "service-node", label: "Clients", description: "Sends requests." },
      { id: "queue", kind: "queue", label: "FIFO Queue", description: "Buffers excess load.", claimIds: ["knee"] },
      { id: "worker", kind: "service-node", label: "Workers", description: "Processes items." },
    ],
    relationships: [
      { from: "client", to: "queue", kind: "flows-to", label: "arrivals" },
      { from: "queue", to: "worker", kind: "flows-to", label: "dispatch" },
    ],
    parameters: [
      { id: "arrival", label: "Arrival", min: 10, max: 100, step: 10, default: 50, unit: "/s" },
      { id: "capacity", label: "Capacity", min: 20, max: 100, step: 10, default: 100, unit: "/s" },
    ],
    model: {
      id: "systems/mm1", version: "1.0.0",
      assumptions: ["Poisson arrivals"],
      equations: [{ id: "rho", label: "Utilization", unit: "", expr: "round(arrival / capacity, 2)" }],
      limits: ["Infinite buffer assumed"],
    },
    steps: [{ tab: "S1", title: "Flow", narration: "Queue buffers load.", focus: ["queue"] }],
    claims: [{ id: "knee", text: "Delay spikes near rho=1.", basis: "M/M/1 law.", kind: "simulated", steps: [0], entityIds: ["queue"] }],
  };
  const session = {
    view: { step: 0, params: { arrival: 90, capacity: 100 }, focusEntity: null },
    baseline: { label: "Healthy", variant: "default", params: { arrival: 50, capacity: 100 } },
  };

  const a1 = answerFollowUp(spec, "What does queue do?", { session });
  assert.equal(a1.kind, "entity");
  assert.match(a1.answer, /Buffers excess load/);
  assert.deepEqual(a1.highlightEntities, ["queue"]);

  const a2 = answerFollowUp(spec, "What depends on queue?", { session });
  assert.deepEqual(a2.highlightEntities, ["queue", "client", "worker"]);

  const a3 = answerFollowUp(spec, "What are the assumptions?", { session });
  assert.equal(a3.kind, "assumptions");
  assert.match(a3.answer, /Poisson arrivals/);
  assert.match(a3.answer, /Infinite buffer/);

  const a4 = answerFollowUp(spec, "Why did rho change?", { session });
  assert.equal(a4.kind, "delta");
  assert.match(a4.answer, /0\.5 → 0\.9/);

  const a5 = answerFollowUp(spec, "Which claims cover this step?", { session });
  assert.equal(a5.kind, "evidence");
  assert.match(a5.answer, /knee/);
});

test("a claim named after a question word does not answer every question", () => {
  const spec = {
    title: "Cache", intent: "mechanism", relationships: [],
    entities: [{ id: "chip", kind: "stage", label: "Chip", description: "Waits for each answer." }],
    claims: [{ id: "what", kind: "sourced", text: "A cache keeps copies.", basis: "Textbook." }],
  };
  assert.match(answerFollowUp(spec, "What does the chip do?").answer, /Waits for each answer/);
});

test("a part answers for itself even when a claim has the same name", () => {
  const spec = {
    title: "Zip", intent: "mechanism", relationships: [],
    entities: [{ id: "wedge", kind: "boundary", label: "Wedge", description: "Splits the two rows." }],
    claims: [{ id: "wedge", kind: "sourced", text: "A narrow wedge multiplies force.", basis: "Textbook.", entityIds: ["wedge"] }],
  };
  assert.match(answerFollowUp(spec, "What does the wedge do?").answer, /Splits the two rows/);
  assert.match(answerFollowUp(spec, "What is the evidence for the wedge?").answer, /multiplies force/);
});
