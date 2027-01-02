// Pure-data conversational reasoning, component discovery, and scoped spec authoring
// services shared across the Node SDK and read-only MCP server. Executes no lesson code.
import { assessVisualFeasibility } from "../spec/planning.mjs";
import { CatalogError } from "./catalog.mjs";
import { inspectSessionImpact } from "./session.mjs";
import { createComponentRegistry, listComponents } from "../spec/components.mjs";
import { validateSpec, applySpecEdit, SpecValidationError, SpecError } from "../spec/schema.mjs";
import { answerFollowUp } from "../spec/followup.mjs";
import { checkSpecDimensions } from "../evidence/dimensions.mjs";
import { buildClaimGraph, assessEvidenceDimensions } from "../evidence/graph.mjs";

export function searchComponentsTool({ family, shape, query } = {}) {
  let items = listComponents();
  if (family) {
    const f = family.trim().toLowerCase();
    items = items.filter(c => c.family.toLowerCase() === f);
  }
  if (shape) {
    const s = shape.trim().toLowerCase();
    items = items.filter(c => c.shape.toLowerCase() === s);
  }
  if (query) {
    const q = query.trim().toLowerCase();
    items = items.filter(c =>
      c.kind.toLowerCase().includes(q) ||
      c.family.toLowerCase().includes(q) ||
      c.summary.toLowerCase().includes(q)
    );
  }
  return { components: items, count: items.length };
}

function lessonToSyntheticSpec(lesson) {
  const { manifest, config } = lesson;
  if (config.spec && typeof config.spec === "object") return config.spec;
  const targets = new Set();
  for (const step of config.steps ?? []) {
    for (const c of step.callouts ?? []) if (c.target) targets.add(c.target);
  }
  return {
    schema: "visualize.spec/1",
    schemaVersion: "1.0",
    id: manifest.id,
    title: manifest.title,
    intent: "simulate",
    domain: config.evidence?.domain ?? "general",
    entities: [...targets].map(id => ({
      id,
      kind: "stage",
      label: id,
      description: `Annotated scene component "${id}" in ${manifest.title}.`,
    })),
    relationships: [],
    parameters: (config.controls ?? []).map(c => ({
      id: c.id,
      label: c.label ?? c.id,
      unit: c.unit ?? "",
      min: c.min ?? 0,
      max: c.max ?? 1,
      step: c.step ?? 1,
      default: config.variants?.[0]?.defaults?.[c.id] ?? c.min ?? 0,
    })),
    model: {
      id: manifest.id,
      readoutsAvailable: false,
      assumptions: [
        `Lesson "${manifest.title}" uses Engine ${manifest.engine} with ${manifest.stepCount} step(s).`,
      ],
      equations: [],
      telemetryLabels: (config.telemetry ?? []).map(t => ({ id: t.id, label: t.label ?? t.id })),
      limits: config.evidence?.limits ?? ["No explicit model limits are recorded in this lesson."],
    },
    claims: config.evidence?.claims ?? [],
  };
}

export function askLesson(catalog, { lessonId, expectedSha256, question, session = null } = {}) {
  const { manifest, config } = catalog.load(lessonId, { expectedSha256 });
  const q = String(question ?? "").trim();
  if (!q) throw new CatalogError("INVALID_INPUT", "Supply a non-empty question.");

  let sessionImpact = null;
  let params = {};
  let baseline = null;
  let focusEntity = null;

  if (session) {
    const inspected = inspectSessionImpact(catalog, { session });
    sessionImpact = inspected.impact;
    params = session.view?.params ?? {};
    baseline = session.baseline ?? null;
    focusEntity = session.view?.focusEntity ?? null;
  } else if (config.variants?.[0]?.defaults) {
    params = { ...config.variants[0].defaults };
  }

  const spec = lessonToSyntheticSpec({ manifest, config });
  const graph = buildClaimGraph(config);
  const rawAnswer = answerFollowUp(spec, q, { session });

  // Also match cited claims directly by keyword so evidence-heavy questions always surface exact claim IDs & sources.
  const qLower = q.toLowerCase();
  const matchedClaims = (config.evidence?.claims ?? [])
    .filter(c =>
      qLower.includes(c.id.toLowerCase()) ||
      (c.kind === "disputed" && /disput|disagre|conflict|debat/i.test(qLower)) ||
      (c.kind === "unknown" && /unknown|missing|uncertain|abstain/i.test(qLower)) ||
      qLower.split(/\W+/).filter(w => w.length >= 4).some(w => (c.text + " " + c.basis).toLowerCase().includes(w))
    )
    .slice(0, 6)
    .map(c => ({
      id: c.id,
      kind: c.kind,
      text: c.text,
      steps: c.steps ?? [],
      sources: c.sources ?? [],
    }));

  return {
    lessonId: manifest.id,
    question: q,
    intent: rawAnswer.kind ?? "general",
    answer: rawAnswer.answer,
    matchedClaims,
    limits: config.evidence?.limits ?? [],
    gaps: graph.gaps,
    sessionImpact,
    review: manifest.review,
  };
}

export function validateSpecReport({ spec, checkDimensions = true } = {}) {
  const registry = createComponentRegistry();
  const issues = [];
  let valid = true;
  try {
    spec = validateSpec(spec, { knownKinds: registry.kinds() });
  } catch (err) {
    valid = false;
    if (err instanceof SpecValidationError) {
      issues.push(...err.issues);
    } else {
      issues.push({ code: "INVALID_SPEC", path: "$", message: err.message });
    }
  }

  let dimensions = null;
  let claimGraphSummary = null;
  let assessment = null;
  if (valid) {
    if (checkDimensions) {
      dimensions = checkSpecDimensions(spec);
      if (!dimensions.ok) {
        valid = false;
        issues.push(...dimensions.issues);
      }
    }
    const graph = buildClaimGraph(spec);
    claimGraphSummary = {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      gaps: graph.gaps,
    };
    assessment = assessEvidenceDimensions(spec, {
      dimensionCheckPassed: dimensions ? dimensions.ok : null,
      modelChecksPassed: dimensions ? dimensions.ok : null,
    });
  }

  return {
    valid,
    visual: valid ? assessVisualFeasibility(spec) : null,
    id: spec?.id ?? null,
    revision: Number.isSafeInteger(spec?.revision) ? spec.revision : 0,
    issues,
    dimensions,
    claimGraphSummary,
    assessment,
  };
}

export function authorSpecEdit({ spec, edit, dryRun = false, checkDimensions = true } = {}) {
  const registry = createComponentRegistry();
  try {
    const result = applySpecEdit(spec, edit, { dryRun: Boolean(dryRun), knownKinds: registry.kinds() });
    const dimensions = checkDimensions ? checkSpecDimensions(result.spec) : null;
    return {
      spec: result.spec,
      diff: result.diff,
      dryRun: result.dryRun,
      dimensions,
    };
  } catch (err) {
    if (err instanceof SpecError) throw new CatalogError(err.code, err.message);
    if (err instanceof SpecValidationError) throw new CatalogError("INVALID_INPUT", err.message);
    throw new CatalogError("INVALID_INPUT", err.message);
  }
}
