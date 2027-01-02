// Deterministic Visual & Educational Quality Gate separated strictly from Human Review Rubric.
// Automated checks catch measurable technical, semantic, and rejection failures.
// Human judgment (aesthetics, pedagogy, comprehension) stays explicitly ungraded (null) until reviewed.
import { auditChallenges } from "./challenges.mjs";
import { normalizeLegacyPid } from "../spec/compatibility.mjs";
import { semanticReview } from "../spec/consistency.mjs";
import { replayScenarios } from "./guided-scenarios.mjs";
import { auditSpecEvidence } from "./spec-evidence.mjs";
import { checkSpecDimensions } from "../evidence/dimensions.mjs";
import { assessVisualFeasibility, visualCapabilities } from "../spec/planning.mjs";

export const QUALITY_SCHEMA = "visualize.visual-quality/1";

export const HUMAN_QUALITY_RUBRIC = Object.freeze([
  Object.freeze({ id: "conceptualAccuracy", label: "Conceptual accuracy", weight: 25, description: "Domain truth, honest assumptions, no misleading oversimplification." }),
  Object.freeze({ id: "mechanismVisibility", label: "Mechanism visibility", weight: 20, description: "Primary causal mechanism is immediately visible without prose." }),
  Object.freeze({ id: "interactionQuality", label: "Interaction quality", weight: 15, description: "Controls invite prediction, experimentation, and discovery." }),
  Object.freeze({ id: "causalClarity", label: "Causal clarity", weight: 15, description: "Motion and state transitions directly reflect underlying causality." }),
  Object.freeze({ id: "visualCraftsmanship", label: "Visual craftsmanship", weight: 10, description: "Lighting, material hierarchy, typography, and restraint." }),
  Object.freeze({ id: "readabilityComposition", label: "Readability and composition", weight: 10, description: "No clipped labels, occluded anchors, or cluttered chrome across laptop viewports." }),
  Object.freeze({ id: "performance", label: "Performance", weight: 5, description: "Smooth frame pacing, bounded memory, reduced-motion respect." }),
]);

export function createBlankHumanRubric() {
  return {
    totalWeight: HUMAN_QUALITY_RUBRIC.reduce((sum, r) => sum + r.weight, 0),
    scored: false,
    reviewer: null,
    totalScore: null,
    criteria: HUMAN_QUALITY_RUBRIC.map(c => ({ ...c, score: null, notes: "" })),
  };
}

const LEARNING_STAGES = ["observe", "predict", "manipulate", "discover", "explain", "test", "transfer"];

/**
 * Evaluates measurable hard rejection conditions and visual-semantic bindings on a spec
 * (and optional post-build runtime observation). Never infers or fabricates human grades.
 */
export function evaluateVisualQuality(spec, runtimeObservation = null) {
  if (spec?.model) spec = normalizeLegacyPid(spec);
  const blockers = [];
  const advisories = [];
  const block = (code, message) => blockers.push({ code, severity: "blocker", message });
  const advise = (code, message) => advisories.push({ code, severity: "advisory", message });

  // 1. Visual planning & generic-box rejection
  const plan = assessVisualFeasibility(spec);
  if (plan.status === "legacy") {
    const isDynamic = (spec?.parameters?.length ?? 0) > 0 || (spec?.model?.equations?.length ?? 0) > 0;
    if (spec?.visual && spec.visual.view !== "topology") {
      block("MISSING_MECHANISM_FACTS", plan.reason);
    } else if (isDynamic) {
      block("GENERIC_BOXES_FOR_MECHANISM", "Generic layered boxes cannot substitute for a dynamic or physical mechanism in release builds.");
    } else {
      advise("LEGACY_TOPOLOGY", "Uses explicit legacy layered-diagram-v1 compatibility path.");
    }
  } else if (plan.status !== "ready") {
    block("VISUAL_PLAN_NOT_READY", plan.reason || "Visual plan is not ready.");
  }

  if (plan.status !== "ready" && spec?.visual?.view === "topology") {
    block("GENERIC_BOXES_FOR_MECHANISM", "Static maps require declared dependencies or containment with no dynamic behavior.");
  }

  // 2. Dimensional & mathematical consistency
  if (spec?.model?.equations?.length) {
    const dims = checkSpecDimensions(spec);
    if (!dims.ok) {
      for (const issue of dims.issues) {
        block("MODEL_DIMENSIONAL_ERROR", `${issue.code}: ${issue.message}`);
      }
    }
    for (const warn of dims.warnings ?? []) {
      advise("MODEL_DIMENSIONAL_WARNING", `${warn.code}: ${warn.message}`);
    }
  }

  // 3. Visual-semantic encoding traceability
  const encodings = Array.isArray(plan.encodings) ? plan.encodings : [];
  if (plan.status === "ready" && plan.view !== "topology" && !encodings.length) {
    block("MISSING_VISUAL_SEMANTICS", "Dynamic visual representation must declare traceable visual-semantic encodings.");
  }
  const validBases = new Set(["measured", "computed", "simulated", "illustrative", "inferred", "declared", "unknown"]);
  for (const enc of encodings) {
    if (!validBases.has(enc.basis) || !Array.isArray(enc.fields) || !enc.fields.length) {
      block("INVALID_VISUAL_ENCODING", `Visual encoding "${enc.channel}" lacks valid basis or model field bindings.`);
    }
  }

  if (plan.view === "scene") advise("CUSTOM_SCENE", "This lesson runs its own scene code. Read the code, and compare each part, motion and proportion with the declared facts.");

  // 4. Synthetic input disclosure (never present synthetic weights/traces as measured fact)
  if (spec?.visual?.syntheticInputs || spec?.concept?.syntheticInputs || plan.view === "weights") {
    const source = spec?.model?.provenance;
    const disclosure = "Synthetic inputs generated by the lesson model.";
    if (source?.kind !== "synthetic" || source.origin !== "generated" ||
        source.disclosure !== disclosure || !spec.model.assumptions?.includes(disclosure) ||
        !spec.model.limits?.includes(source.limitation) || !source.limitation?.trim?.()) {
      block("UNGROUNDED_SYNTHETIC_DATA", "Declare the generated source, visible disclosure and matching model limitation.");
    }
  }

  const required = visualCapabilities()[plan.view]?.evidence;
  if (required && (spec.evidence?.version !== required.version ||
      (required.domain && spec.domain !== required.domain))) {
    block("MISSING_DOMAIN_EVIDENCE", "Provide version 2 reference cases and the applicable model domain.");
  }

  // 5. Learning loop evaluation (Brilliant-style Observe -> Predict -> Manipulate -> Discover -> Explain -> Test -> Transfer)
  const loop = spec?.learningLoop ?? null;
  const presentStages = loop ? LEARNING_STAGES.filter(k => typeof loop[k] === "string" && loop[k].trim().length > 0) : [];
  const missingStages = LEARNING_STAGES.filter(k => !presentStages.includes(k));
  const hasInteractiveChallenge = Array.isArray(spec?.steps) && spec.steps.some(s => Boolean(s?.tryOut));
  if (!hasInteractiveChallenge) {
    advise("MISSING_TRYOUT_CHECKPOINT", "No interactive tryOut checkpoint declared; add a falsifiable learner challenge.");
  }
  if (!loop) {
    advise("MISSING_LEARNING_LOOP", "No structured learningLoop declared (observe/predict/manipulate/discover/explain/test/transfer).");
  } else if (missingStages.length) {
    advise("INCOMPLETE_LEARNING_LOOP", "Learning loop omits stages: " + missingStages.join(", ") + ".");
  }

  const provenance = spec?.model?.provenance;
  if (provenance?.kind === "measured" && !(typeof provenance.sourceId === "string" &&
      Array.isArray(spec.evidence?.sources) && spec.evidence.sources.some(s => s?.id === provenance.sourceId))) {
    block("MISSING_DATA_PROVENANCE", "Measured inputs require provenance linked to an evidence source.");
  }
  if (!provenance?.kind) advise("UNDECLARED_PROVENANCE", "Verify whether the inputs are illustrative or require a source.");
  advise("SEMANTIC_REVIEW_REQUIRED", "Confirm all learner-facing statements against the model and sources before publication.");
  for (const stage of ["predictChoice", "transferChoice"]) {
    if (loop?.[stage] && !loop[stage].whyNot) advise("NO_REASON_FOR_WRONG_ANSWERS", `Say what is mistaken about each wrong option in ${stage}.whyNot, so a learner sees why their own idea failed.`);
  }
  if (spec.learningChecks?.version !== undefined) {
    if (!loop) block("INVALID_GUIDED_SCENARIOS", "Supply a learning loop with the scenario contract.");
    else try {
      const derived = replayScenarios(spec);
      advise("AUTHOR_GUIDE_SCENARIOS", "Scenario results check the declared model. Review stage text and expected answers independently." +
        (derived.length ? " No scenario produces these numbers, so work them out by hand. " + derived.join(", ") + "." : ""));
    }
    catch (error) { block("INVALID_GUIDED_SCENARIOS", error.message); }
  } else if (loop && !spec.evidence) block("MISSING_GUIDED_EVIDENCE", "Guided steps require replay references.");

  if (spec?.evidence != null && !blockers.length) {
    try {
      const result = auditSpecEvidence(spec);
      if (result.sampled) advise("SAMPLED_EVIDENCE", "Large control grid sampled. Review untested combinations independently.");
    } catch (error) {
      block("SPEC_EVIDENCE_MISMATCH", error.message);
    }
  }

  if (hasInteractiveChallenge && !blockers.length) {
    try { auditChallenges(spec); }
    catch (error) { block("INVALID_CHALLENGE", error.message); }
  }

  // 6. Optional post-build runtime observation checks
  if (runtimeObservation) {
    if (Array.isArray(runtimeObservation.runtimeIssues) && runtimeObservation.runtimeIssues.length > 0) {
      block("RUNTIME_ISSUES", `Runtime recorded ${runtimeObservation.runtimeIssues.length} issue(s): ${runtimeObservation.runtimeIssues[0]?.message ?? "unknown"}`);
    }
    if (Array.isArray(runtimeObservation.registeredIds) && Array.isArray(spec?.entities)) {
      const missingIds = spec.entities.map(e => e.id).filter(id => !runtimeObservation.registeredIds.includes(id));
      if (missingIds.length) {
        block("MISSING_RENDERED_ENTITIES", "Rendered scene omitted declared entities: " + missingIds.join(", "));
      }
    }
    if (runtimeObservation.experimentObservedChange === false) {
      block("INERT_INTERACTION", "Declared experiment control produced no observable visual or model change.");
    }
    if (runtimeObservation.overlapsDetected > 0) {
      block("OCCLUDED_COMPONENTS", `Post-build check detected ${runtimeObservation.overlapsDetected} layout/label overlap(s).`);
    }
  }

  return {
    schema: QUALITY_SCHEMA,
    ok: blockers.length === 0,
    automatedChecksPassed: blockers.length === 0,
    humanReviewComplete: false,
    semanticReview: semanticReview(spec,plan.view,true),
    planStatus: plan.status,
    engine: plan.engine ?? null,
    view: plan.view ?? null,
    blockers,
    advisories,
    encodings,
    learningLoop: {
      declared: Boolean(loop),
      presentStages,
      missingStages,
      hasInteractiveChallenge,
    },
    humanRubric: createBlankHumanRubric(),
  };
}
