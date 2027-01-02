// Local Node API for agents and authoring tools. Browser scenes import the
// appropriate engine entry point directly to keep Node dependencies out.
export { routeTopic, ENGINES } from "../studio/router.mjs";
export { routeTopicWithCatalog } from "./routing.mjs";
export { resolveLessonLink } from "./links.mjs";
export { normalizeStudioConfig } from "../contracts/studio.mjs";
export { studioPage, embeddedModel } from "../compiler/studio-page.mjs";
export { extractStudioConfigFromHtml } from "../contracts/embedded.mjs";
export { SOURCE_TYPES, classifySource } from "../evidence/credibility.mjs";
export { researchReport, requireResearch } from "../evidence/research.mjs";
export { modelNumbers, numberIssues } from "../evidence/numbers.mjs";
export { lessonLines, markChecked, traceReport } from "../evidence/trace.mjs";
export { markLooked, pictureIssues, pictureNotes, pictureWarnings, readDrawing } from "../evidence/picture.mjs";
export { validateEvidence } from "../evidence/validate.mjs";
export { verifySources, requireCurrent } from "../evidence/source-proof.mjs";
export {
  buildClaimGraph, impactOfSource, impactOfField, impactOfClaim, traceOutput, assessEvidenceDimensions,
} from "../evidence/graph.mjs";
export {
  parseUnit, sameDimension, checkSpecDimensions, checkNumericalBoundaries, detectExtrapolation,
} from "../evidence/dimensions.mjs";
export {
  evaluateSourceFreshness, evaluateRegistryFreshness, evaluateFreshness,
} from "../evidence/freshness.mjs";
export { checkLesson } from "../validation/evidence-check.mjs";
export { runAdversarialSuite } from "../validation/adversarial.mjs";
export { validateExportArtifact } from "../validation/export-gate.mjs";
export { checkReviewRecord } from "../review/review-record.mjs";
export { benchmarkCases, packRecord, runBenchmarks } from "../review/benchmarks.mjs";
export { listDomains, inspectDomain, validateDomainManifest } from "../review/domains.mjs";
export { readLessonManifest } from "./lesson.mjs";
export { createCatalog } from "./catalog.mjs";
export { reviewStatus } from "../review/status.mjs";
export { prepareCodeReview, reviewOutline } from "../codebase/report.mjs";
export { renderReview } from "../codebase/render.mjs";
export { analyzeCodebase } from "../codebase/graph.mjs";
export { buildArchitectureMap } from "../codebase/architecture.mjs";
export {
  CODEBASE_SESSION_SCHEMA, createCodebaseSession, applyCodebaseAction,
  undoCodebaseSession, redoCodebaseSession, exportCodebaseSession,
  importCodebaseSession, encodeCodebaseSessionHash, decodeCodebaseSessionHash,
  simulateUnavailable, answerCodebaseQuestion,
} from "../codebase/reasoning.mjs";
export {
  createSession, bindSession, editSession, undoSession,
  inspectSessionImpact, resolveSessionLink, catalogForArtifact,
} from "./session.mjs";
export {
  searchComponentsTool, askLesson, validateSpecReport, authorSpecEdit,
} from "./reasoning.mjs";
export { evaluateExpr, evaluateModelEquations } from "../spec/expr.mjs";
export { SPEC_SCHEMA, SPEC_VERSION, validateSpec, applySpecEdit } from "../spec/schema.mjs";
export { createComponentRegistry, registerComponent, getComponent, listComponents } from "../spec/components.mjs";
export { answerFollowUp } from "../spec/followup.mjs";
export { compileSpecToStudio } from "../spec/compile.mjs";
export { visualCapabilities, assessVisualFeasibility } from "../spec/planning.mjs";
export { planVisualWork, joinVisualWork, orchestrateVisualWork } from "../spec/orchestration.mjs";
export {
  CONCEPT_SCHEMA, BEHAVIOR_FAMILIES, KNOWN_BEHAVIORS,
  representationContracts, validateConcept, decomposeConcept, exploreRepresentations,
} from "../spec/concept.mjs";
export {
  QUALITY_SCHEMA, HUMAN_QUALITY_RUBRIC, createBlankHumanRubric, evaluateVisualQuality,
} from "../validation/visual-quality.mjs";
