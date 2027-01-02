import { MODES } from "../contracts/presentation.mjs";
import { extractStudioConfigFromHtml } from "../contracts/embedded.mjs";
import { inspectReview } from "../review/status.mjs";

// Read serialized data only. Never infer an engine from the topic or run a bundle.
export function inspectArtifact(bytes, { id, stage, reviewBytes } = {}) {
  const config = extractStudioConfigFromHtml(bytes.toString("utf8"));
  if (!config || typeof config.sceneId !== "string" || !config.sceneId.trim() ||
      !Array.isArray(config.steps) || !config.steps.length) throw Error("Invalid Studio lesson");
  const catalog = stage === "2d" ? "C" : stage === "3d" ? "A" : null;
  const declared = ["A", "C"].includes(config.engine) ? config.engine : null;
  const conflict = declared && catalog && declared !== catalog;
  const unknown = config.engine != null && !declared;
  const evidence = config.evidence;
  const { summary: review, proof } = inspectReview(bytes, reviewBytes);
  const manifest = {
    version: 1,
    id: id ?? config.sceneId,
    sceneId: config.sceneId,
    title: typeof config.title === "string" ? config.title : config.sceneId,
    engine: conflict || unknown ? "unknown" : declared ?? catalog ?? "unknown",
    engineSource: conflict ? "conflict" : unknown ? "unsupported" : declared ? "lesson" : catalog ? "catalog" : "absent",
    mode: MODES.includes(config.mode) ? config.mode : null,
    muted: MODES.includes(config.mode) && typeof config.muted === "boolean" ? config.muted : null,
    controlLinkVersion: MODES.includes(config.mode) && config.controlLinkVersion === 1 ? 1 : null,
    sessionVersion: MODES.includes(config.mode) && config.sessionVersion === 1 ? 1 : null,
    // Bounded search hints. Read the live lesson for actual IDs, ranges and stops.
    controlLabels: Array.isArray(config.controls) ? config.controls.slice(0, 16)
      .map(c => c?.label).filter(s => typeof s === "string" && s.length <= 64) : [],
    stepCount: config.steps.length,
    hasEvidence: Boolean(evidence),
    evidenceVersion: Number.isInteger(evidence?.version) ? evidence.version : null,
    evidenceStatus: !evidence ? "missing" : evidence.draft ? "draft" : evidence.version === 2 ? "present" : evidence.version === 1 ? "legacy" : "unsupported",
    domain: typeof evidence?.domain === "string" ? evidence.domain : null,
    claimCount: Array.isArray(evidence?.claims) ? evidence.claims.length : 0,
    sourceCount: Array.isArray(evidence?.sources) ? evidence.sources.length : 0,
    review,
  };
  return { manifest, config, proof };
}

export function readLessonManifest(bytes, options) {
  return inspectArtifact(bytes, options).manifest;
}
