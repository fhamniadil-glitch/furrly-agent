import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planVisualWork, orchestrateVisualWork, joinVisualWork, validateSpecReport } from "../sdk/index.mjs";

const load = () => JSON.parse(readFileSync(new URL("../../examples/specs/queue-latency.spec.json", import.meta.url)));
const propose = ({ digest, slot }) => ({ digest, slot, proposal: "Review " + slot });

test("bounded parallel briefs stay isolated and merge exactly like serial proposals", async () => {
  const spec = load();
  const { jobs, plan } = planVisualWork(spec);
  assert.deepEqual(validateSpecReport({ spec }).visual, plan);
  assert.equal(jobs[1].context.steps, undefined);
  assert.equal(jobs[2].context.model, undefined);
  const { promise, resolve } = Promise.withResolvers();
  const started = [];
  const work = orchestrateVisualWork(spec, async job => {
    started.push(job.slot);
    if (job.slot === "representation") {
      job.context.parameters.length = 0;
      await promise;
    } else {
      assert.ok(job.context.parameters.length);
    }
    return propose(job);
  }, { concurrency: 2 });
  assert.deepEqual(started, ["representation", "reference"]);
  resolve();
  const result = await work;
  assert.deepEqual(result, await orchestrateVisualWork(spec, propose, { concurrency: 1 }));
  assert.deepEqual(result, joinVisualWork(spec, jobs.map(propose).reverse()));
  assert.deepEqual(result.proposals.map(p => p.slot), jobs.map(j => j.slot));
  assert.equal(result.verified, false);
  assert.deepEqual(spec, load());
});

test("integration rejects missing, duplicate, stale and out-of-scope contributions", async () => {
  const spec = load();
  const [a,b,c] = planVisualWork(spec).jobs.map(propose);
  for (const replies of [[a,b], [a,a,c], [a,b,{ ...c, slot:"publish" }], [a,b,{ ...c, proposal:"a".repeat(32769) }]]) {
    assert.throws(() => joinVisualWork(spec, replies));
  }
  await assert.rejects(orchestrateVisualWork(spec, () => a), /misassigned/);
  await assert.rejects(orchestrateVisualWork(spec, job => {
    spec.title += "!";
    return propose(job);
  }), /Stale/);
});

test("failure cancels siblings and stops the queue, including pre-cancelled serial runs", async () => {
  const spec = load();
  const seen = [];
  await assert.rejects(orchestrateVisualWork(spec, async (job, { signal }) => {
    seen.push(signal);
    if (job.slot === "representation") throw Error("failed");
    return new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
  }, { concurrency: 2 }), /failed/);
  assert.equal(seen.length, 2);
  assert.ok(seen.every(s => s.aborted));
  await assert.rejects(orchestrateVisualWork(spec, assert.fail, { signal: AbortSignal.abort() }), /abort/i);
});

test("missing renderers and conflicting presets require design, malformed equations still throw", () => {
  const spec = load();
  // Its guide describes the original opening state, which this test changes.
  delete spec.learningLoop;
  delete spec.learningChecks;
  spec.visual.view = "imaginary";
  assert.equal(planVisualWork(spec).plan.status, "needs-design");
  assert.deepEqual(planVisualWork(spec).jobs, []);
  spec.visual.view = "flow";
  spec.steps[0].sim = { arrival: 55 };
  assert.match(planVisualWork(spec).plan.reason, /preset/);
  spec.model.equations[0].expr = "missing";
  assert.throws(() => planVisualWork(spec), /variable/i);
});

test("audit regression: planVisualWork and orchestrateVisualWork accept custom component registries", async () => {
  const { createComponentRegistry } = await import("./components.mjs");
  const registry = createComponentRegistry([
    { kind: "pid-actuator", family: "control", shape: "ring", accent: "#181816", summary: "Closed-loop actuator" },
  ]);
  const spec = load();
  spec.entities[0].kind = "pid-actuator";
  assert.throws(() => planVisualWork(spec), /Unknown component kind/);
  const work = planVisualWork(spec, { registry });
  assert.equal(work.plan.status, "ready");
  assert.equal(work.jobs.length, 3);
  const res = await orchestrateVisualWork(spec, async job => ({
    digest: job.digest, slot: job.slot, proposal: "ok:" + job.slot,
  }), { concurrency: 2, registry });
  assert.equal(res.proposals.length, 3);

  // Invalid proposal fails fast and stops serial queue before calling remaining slots
  let calls = 0;
  await assert.rejects(orchestrateVisualWork(spec, async job => {
    calls++;
    return { digest: job.digest, slot: job.slot, proposal: "" };
  }, { concurrency: 1, registry }), /proposal/i);
  assert.equal(calls, 1);
});
