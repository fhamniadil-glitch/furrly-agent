// Host-owned delegation. No model, process, filesystem or network access here.
import { createHash } from "node:crypto";
import { SpecValidationError, validateSpec } from "./schema.mjs";
import { assessVisualFeasibility } from "./planning.mjs";
import { evaluateVisualQuality } from "../validation/visual-quality.mjs";
import { knownComponentKinds } from "./components.mjs";

export function planVisualWork(input, { registry = null } = {}) {
  let spec = structuredClone(input);
  const knownKinds = registry ? registry.kinds() : knownComponentKinds();
  try {
    spec = validateSpec(spec, { knownKinds });
  } catch (err) {
    // A missing visual capability is actionable design work. Malformed
    // equations or structural errors still fail normal validation.
    if (!(err instanceof SpecValidationError) || err.issues.some(e => e.code !== "INVALID_VISUAL")) throw err;
  }
  const plan = assessVisualFeasibility(spec);
  if (plan.status === "ready") {
    const quality = evaluateVisualQuality(spec);
    if (!quality.ok) {
      plan.status = "needs-design";
      plan.reason = quality.blockers.map(b => b.message).join(" ");
    }
  }
  const version = "visualize.work/1";
  const digest = createHash("sha256").update(JSON.stringify([version, spec, plan])).digest("hex");
  const work = { version, id: spec.id, revision: spec.revision ?? 0, digest, plan, jobs: [] };
  if (plan.status !== "ready") return work;

  const { entities, relationships, parameters, model, claims, steps, variants, visual } = spec;
  const job = (slot, task, context) => ({
    version, digest, slot, task, question: plan.question, context: structuredClone(context),
  });
  work.jobs = [
    job("representation", "Describe geometry, motion and direct labels for each bound role. Flag missing primitives.",
      { entities, relationships, parameters, visual, encodings: plan.encodings }),
    job("reference", "Independently derive reference cases and boundary conditions. Identify unsupported claims and units.",
      { parameters, model, claims: claims ?? [], relationships }),
    job("interaction", "Specify a prediction, intervention and observable counterexample. Include keyboard and laptop checks.",
      {
        parameters,
        variants: variants ?? [],
        experiment: plan.experiment,
        ...(spec.learningLoop ? { learningLoop: spec.learningLoop } : {}),
        ...(spec.learningChecks ? { learningChecks: spec.learningChecks } : {}),
        steps: steps.map(({title, variant, focus, sim, tryOut}) => ({title, ...(variant ? { variant } : {}), focus, sim, tryOut})),
      }),
  ];
  return work;
}

// A coordinator can also collect responses from separately scheduled workers.
// Bind to the current spec again at integration time. Never run proposed code.
export function joinVisualWork(spec, replies, { registry = null } = {}) {
  const { digest, jobs } = planVisualWork(spec, { registry });
  if (!jobs.length || !Array.isArray(replies) || replies.length !== jobs.length) {
    throw Error("Incomplete visual work");
  }
  const slots = new Map();
  for (const reply of replies) {
    if (reply?.digest !== digest) throw Error("Stale visual work");
    if (!jobs.some(j => j.slot === reply.slot) || slots.has(reply.slot)) throw Error("Unexpected or duplicate slot");
    if (typeof reply.proposal !== "string" || !reply.proposal.trim() || Buffer.byteLength(reply.proposal) > 32768) {
      throw Error("Expected a text proposal up to 32 KiB");
    }
    slots.set(reply.slot, reply.proposal);
  }
  return { digest, verified: false, proposals: jobs.map(({ slot }) => ({ slot, proposal: slots.get(slot) })) };
}

export async function orchestrateVisualWork(spec, delegate, { concurrency = 3, signal, registry = null } = {}) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 3) throw Error("Expected concurrency 1–3");
  const { jobs, plan } = planVisualWork(spec, { registry });
  if (!jobs.length) throw Error(plan.reason);
  const controller = new AbortController();
  const stop = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const replies = [];
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      stop.throwIfAborted();
      const job = jobs[cursor++];
      const reply = await delegate(structuredClone(job), { signal: stop });
      stop.throwIfAborted();
      if (reply?.slot !== job.slot || reply.digest !== job.digest) throw Error("Stale or misassigned visual work");
      if (typeof reply.proposal !== "string" || !reply.proposal.trim() || Buffer.byteLength(reply.proposal) > 32768) {
        throw Error("Expected a text proposal up to 32 KiB");
      }
      replies.push({ slot: job.slot, digest: job.digest, proposal: reply.proposal });
    }
  }
  try {
    await Promise.all(Array.from({ length: concurrency }, worker));
    return joinVisualWork(spec, replies, { registry });
  } catch (error) {
    controller.abort(error);
    throw error;
  }
}
