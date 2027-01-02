import { semanticReview, equivalentFact } from "./consistency.mjs";
// Engine-independent concept decomposition and deep semantic representation exploration.
// Pure JS (zero Node dependencies) so CLI, SDK, and browser tooling share one contract.
import { visualCapabilities } from "./capabilities.mjs";

export const CONCEPT_SCHEMA = "visualize.concept/1";
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

export const BEHAVIOR_FAMILIES = Object.freeze({
  "rotation-transmission": Object.freeze({
    primitives: ["pitch circles", "tooth profiles", "shafts", "angular motion"],
    views: ["mesh"],
    spatialAffinity: "literal",
  }),
  "accumulation-depletion": Object.freeze({
    primitives: ["fluid/buffer reservoir", "inflow/outflow rates", "level or backlog indicator"],
    views: ["flow", "curve", "feedback"],
    spatialAffinity: "behavioral",
  }),
  "propagation": Object.freeze({
    primitives: ["wavefronts", "phase field", "interference envelope"],
    views: [],
    spatialAffinity: "behavioral",
  }),
  "attraction-repulsion": Object.freeze({
    primitives: ["central field source", "closed vs open trajectory", "radial potential"],
    views: ["orbit"],
    spatialAffinity: "literal",
  }),
  "transformation": Object.freeze({
    primitives: ["parameter sweep", "shared value axis", "state transformation"],
    views: ["curve", "weights"],
    spatialAffinity: "mathematical",
  }),
  "selection-weighting": Object.freeze({
    primitives: ["source nodes", "weighted arcs", "normalized matrix", "output vector"],
    views: ["weights"],
    spatialAffinity: "structural",
  }),
  "dependency-causality": Object.freeze({
    primitives: ["nodes", "directed edges", "causal trace"],
    views: ["topology"],
    spatialAffinity: "structural",
  }),
  "conservation-transfer": Object.freeze({
    primitives: ["conserved quantity", "transfer boundary", "flux or exchange coupling"],
    views: ["mesh", "orbit", "curve"],
    spatialAffinity: "literal",
  }),
  "feedback": Object.freeze({
    primitives: ["spatial actuator", "setpoint marker", "time-response curve", "control components"],
    views: ["feedback"],
    spatialAffinity: "behavioral",
  }),
  "ordering-replacement": Object.freeze({
    primitives: ["indexed lookup", "ordered track", "promotion arc", "eviction slot"],
    views: [],
    spatialAffinity: "structural",
  }),
});

export const KNOWN_BEHAVIORS = Object.freeze(Object.keys(BEHAVIOR_FAMILIES));

const isObj = v => Boolean(v) && typeof v === "object" && !Array.isArray(v) &&
  !Object.keys(v).some(k => FORBIDDEN.has(k));
const nonEmptyText = v => typeof v === "string" && v.trim().length > 0 && v.length <= 400;
const textList = (arr, min = 0, max = 32) =>
  Array.isArray(arr) && arr.length >= min && arr.length <= max && arr.every(nonEmptyText);

export function validateConcept(input) {
  if (!isObj(input)) throw Error("Concept must be a plain object without forbidden keys.");
  const schema = input.schema ?? CONCEPT_SCHEMA;
  if (schema !== CONCEPT_SCHEMA) throw Error(`Expected concept schema "${CONCEPT_SCHEMA}".`);
  if (!nonEmptyText(input.question)) throw Error("Concept requires a clear learning question.");
  if (!nonEmptyText(input.learningObjective)) throw Error("Concept requires a learningObjective.");
  if (!textList(input.entities, 1, 64)) throw Error("Concept requires 1..64 entity names.");
  if (!Array.isArray(input.behaviors) || !input.behaviors.length || input.behaviors.length > 10 ||
      input.behaviors.some(b => !Object.hasOwn(BEHAVIOR_FAMILIES, b))) {
    throw Error("Concept behaviors must be 1..10 values from: " + KNOWN_BEHAVIORS.join(", "));
  }
  for (const field of ["relationships", "state", "transformations", "constraints", "controls", "observables"]) {
    if (input[field] !== undefined && !textList(input[field], 0, 32)) {
      throw Error(`Concept.${field} must be an array of short strings.`);
    }
  }
  const facts = input.mechanism === undefined ? {} : input.mechanism;
  if (!isObj(facts) || Object.keys(facts).length > 32 ||
      Object.values(facts).some(v => !(Number.isFinite(v) || typeof v==="boolean" || nonEmptyText(v)))) {
    throw Error("Declare mechanism properties as a flat record of scalar facts.");
  }
  return {
    mechanism: { ...facts },
    missingEvidence: input.missingEvidence === true,
    schema: CONCEPT_SCHEMA,
    question: input.question.trim(),
    learningObjective: input.learningObjective.trim(),
    entities: input.entities.map(s => s.trim()),
    behaviors: [...new Set(input.behaviors)],
    relationships: (input.relationships ?? []).map(s => s.trim()),
    state: (input.state ?? []).map(s => s.trim()),
    transformations: (input.transformations ?? []).map(s => s.trim()),
    constraints: (input.constraints ?? []).map(s => s.trim()),
    controls: (input.controls ?? []).map(s => s.trim()),
    observables: (input.observables ?? []).map(s => s.trim()),
    ...(input.syntheticInputs === true ? { syntheticInputs: true } : {}),
  };
}

/**
 * Extracts a normalized engine-independent visualize.concept/1 model from either
 * a raw concept object (with or without explicit schema) or a visualize.spec/1 specification.
 */
export function decomposeConcept(input) {
  if (isObj(input) && (input.schema === CONCEPT_SCHEMA || (!input.schema && Array.isArray(input.behaviors) && typeof input.question === "string"))) {
    return validateConcept({ schema: CONCEPT_SCHEMA, ...input });
  }
  if (isObj(input) && input.concept !== undefined) {
    if (!isObj(input.concept) || input.mechanism !== undefined) throw Error("Supply one mechanism inside concept.");
    return validateConcept({ schema: CONCEPT_SCHEMA, ...input.concept });
  }
  if (!isObj(input) || !Array.isArray(input.entities)) {
    throw Error("Expected a visualize.concept/1 object or visualize.spec/1 specification.");
  }
  const viewToBehaviors = {
    mesh: ["rotation-transmission", "conservation-transfer"],
    flow: ["accumulation-depletion"],
    orbit: ["attraction-repulsion", "conservation-transfer"],
    curve: ["transformation"],
    weights: ["selection-weighting", "transformation"],
    feedback: ["feedback", "accumulation-depletion"],
    topology: ["dependency-causality"],
  };
  const view = input.visual?.view;
  const inferredBehaviors = view && Object.hasOwn(viewToBehaviors, view)
    ? viewToBehaviors[view]
    : (input.model?.equations?.length ? ["transformation"] : ["dependency-causality"]);
  return validateConcept({
    schema: CONCEPT_SCHEMA,
    mechanism: input.mechanism,
    question: input.visual?.question || input.title || "How does this mechanism work?",
    learningObjective: input.learningLoop?.discover || input.about || input.title || "Predict how changing a control affects the observed state.",
    entities: input.entities.map(e => e.label || e.id),
    behaviors: inferredBehaviors,
    relationships: (input.relationships ?? []).map(r => `${r.from} ${r.kind} ${r.to}`),
    state: (input.model?.equations ?? []).map(eq => eq.label || eq.id),
    transformations: (input.model?.equations ?? []).map(eq => `${eq.id} = ${eq.expr ?? eq.output}`),
    constraints: [...(input.model?.assumptions ?? []), ...(input.model?.limits ?? [])].slice(0, 16),
    controls: (input.parameters ?? []).map(p => p.label || p.id),
    observables: (input.model?.equations ?? []).map(eq => eq.id),
    ...(input.visual?.syntheticInputs ? { syntheticInputs: true } : {}),
  });
}

// Declared physical and mathematical facts, never words from the question.
// Open-world rule: unknown properties cannot prove a renderer applicable.
const contracts = {
  mesh: {"contact":"external-spur","axes":"fixed-parallel","members":2,"direction":"opposed","law":"no-slip","speedUnit":"rpm","torqueUnit":"N*m"},
  flow: {"discipline":"FIFO","servers":1,"inputProcess":"poisson","service":"exponential","buffer":"unbounded","rateUnit":"req/s"},
  orbit: {"force":"inverse-square","launch":"tangential","paths":"circular-parabolic","drag":false,"speedUnit":"km/s"},
  weights: {"normalization":"softmax","sources":4,"queryCount":1,"values":"scalar","scores":"synthetic-gaussian"},
  feedback: {"plant":"unit-mass","controller":"pid","derivative":"measurement","drag":0.4,"disturbance":"constant","timeUnit":"s"},
  curve: {"axis":"single-parameter","series":2,"scale":"shared","units":"equal"},
  topology: {"time":"static","links":"dependency-or-containment"},
};
export function representationContracts() {
  return structuredClone(contracts);
}

function candidate(view, meta, concept, dynamic, input) {
  const requirements = contracts[view];
  const facts = concept.mechanism;
  const missing = Object.keys(requirements).filter(k => !Object.hasOwn(facts,k));
  const conflicts = Object.keys(requirements).filter(k => Object.hasOwn(facts,k) && !equivalentFact(facts[k],requirements[k]));
  // Incidental metadata (e.g. material) does not satisfy a missing contract.
  // A complete, incompatible declaration must not degrade into a partial
  // match for another view with no corresponding facts.
  if (missing.length === Object.keys(requirements).length &&
      Object.values(contracts).some(r => Object.keys(r).every(k => Object.hasOwn(facts,k)))) {
    conflicts.push("unrelated mechanism");
  }
  const matched = concept.behaviors.filter(b => BEHAVIOR_FAMILIES[b].views.includes(view));
  const uncovered = concept.behaviors.filter(b => !matched.includes(b));
  const contextual = [];
  if (view === "topology") {
    if (dynamic) conflicts.push("dynamic behavior");
    if (input.visual && !input.concept) contextual.push("independent static objective");
    if (!concept.relationships.length) contextual.push("static edges");
  } else {
    if (new Set(concept.controls).size < meta.controls.length || concept.controls.every(v => /^[a-z]$/i.test(v))) contextual.push("control roles");
    if (concept.observables.length < 2) contextual.push("observable roles");
  }
  const missingPrimitives = [...new Set(uncovered.flatMap(b => BEHAVIOR_FAMILIES[b].primitives))];
  const status = view === "topology" && dynamic ? "rejected"
    : conflicts.length || !matched.length ? "incompatible"
    : missing.length || contextual.length ? "needs-design"
    : uncovered.length ? "composable" : "ready";
  return {
    view, engine: meta.engine, strategy: meta.strategy, hybrid: Boolean(meta.hybrid), status,
    matchedBehaviors: matched, uncoveredBehaviors: uncovered,
    compatibility: { missing: [...missing,...contextual], conflicts },
    availablePrimitives: [...meta.primitives], missingPrimitives,
    why: status === "ready" ? "Declared facts match. Prototype only. Human review of meaning and sources is pending."
      : "Check missing properties, conflicts and uncovered behaviors."
  };
}

export function exploreRepresentations(input) {
  const concept = decomposeConcept(input);
  const dynamic = concept.behaviors.some(b => b !== "dependency-causality") ||
    Boolean(concept.controls.length || input.parameters?.length || input.model?.equations?.length ||
      input.model?.integrator || input.steps?.some?.(s=>s.tryOut));
  const capabilities = Object.entries(visualCapabilities()).sort(([,a],[,b])=>a.engine.localeCompare(b.engine));
  const candidates = capabilities.map(([view, meta])=>candidate(view,meta,concept,dynamic,input));
  const evidence = concept.missingEvidence || input.missingEvidence === true;
  const sparse = concept.entities.length < 2 || !(concept.controls.length || concept.observables.length || concept.relationships.length);
  const facts = Object.keys(concept.mechanism);
  const order = ["ready","composable","needs-design","incompatible","rejected"];
  candidates.sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status));
  let recommended = candidates[0];
  if (evidence || sparse || !["ready","composable"].includes(recommended.status)) {
    const status = evidence ? "needs-evidence" : sparse ? "needs-design"
      : !facts.length ? (dynamic ? "needs-primitive" : "needs-design")
      : recommended.status === "needs-design" ? "needs-design" : "incompatible";
    const gaps = [...new Set(concept.behaviors.flatMap(b=>BEHAVIOR_FAMILIES[b].primitives))];
    recommended = {
      status, engine:dynamic ? "A" : "C", view:dynamic ? null : "topology",
      missingPrimitives: gaps, why: "Supply missing mechanism properties or design a faithful representation. No build approved."
    };
    candidates.unshift(recommended);
  }
  for (const [index,c] of candidates.entries()) {
    c.rank = index + 1;
    if (evidence && ["ready","composable"].includes(c.status)) c.status = "needs-evidence";
  }
  return {
    schema:"visualize.representation-exploration/1", semanticReview:semanticReview(input,recommended.view), concept, status:recommended.status,
    recommended, candidates, missingCapabilities:recommended.missingPrimitives,
    spatialEvaluatedFirst: capabilities[0][1].engine === "A",
  };
}
