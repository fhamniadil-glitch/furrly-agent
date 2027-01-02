// Pure zero-Node-dependency claim dependency graph, reverse impact index,
// and 7-dimension evidence assessment for both Studio configs and visualize.spec/1 specs.
import { stepCopy } from "./validate.mjs";
import { collectExprIdentifiers, parseExpr } from "../spec/expr.mjs";

export const CLAIM_GRAPH_SCHEMA = "visualize.claim-graph/1";

function uniq(list) {
  return [...new Set(list)].sort((a, b) => String(a).localeCompare(String(b)));
}

function addToMapSet(map, key, val) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(val);
}

function normalizeInput(input) {
  if (!input || typeof input !== "object") throw new Error("Claim graph requires a Studio config or visualize.spec/1 object.");
  const isSpec = input.schema === "visualize.spec/1";
  if (isSpec) {
    return {
      isSpec: true,
      subjectId: input.id ?? "unknown",
      domain: input.domain ?? "general",
      intent: input.intent ?? "explain",
      steps: Array.isArray(input.steps) ? input.steps : [],
      entities: Array.isArray(input.entities) ? input.entities : [],
      relationships: Array.isArray(input.relationships) ? input.relationships : [],
      equations: Array.isArray(input.model?.equations) ? input.model.equations : [],
      parameters: Array.isArray(input.parameters) ? input.parameters : [],
      evidence: {
        version: 2,
        domain: input.domain ?? "general",
        sources: Array.isArray(input.sources) ? input.sources : [],
        claims: Array.isArray(input.claims) ? input.claims : [],
        coverage: null,
        cases: Array.isArray(input.cases) ? input.cases : [],
        limits: Array.isArray(input.model?.limits) ? input.model.limits : [],
      },
    };
  }
  const e = input.evidence ?? {};
  return {
    isSpec: false,
    subjectId: input.sceneId ?? input.id ?? "unknown",
    domain: e.domain ?? "general",
    intent: input.intent ?? "explain",
    steps: Array.isArray(input.steps) ? input.steps : [],
    entities: [],
    relationships: [],
    equations: [],
    parameters: Array.isArray(input.controls) ? input.controls : [],
    evidence: {
      version: e.version ?? null,
      draft: Boolean(e.draft),
      domain: e.domain ?? "general",
      sources: Array.isArray(e.sources) ? e.sources : [],
      claims: Array.isArray(e.claims) ? e.claims : [],
      coverage: Array.isArray(e.coverage) ? e.coverage : null,
      cases: Array.isArray(e.cases) ? e.cases : [],
      limits: Array.isArray(e.limits) ? e.limits : [],
    },
  };
}

export function buildClaimGraph(input) {
  const norm = normalizeInput(input);
  const { evidence } = norm;
  const nodes = [];
  const edges = [];
  const nodeIds = new Set();
  const addNode = node => {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    nodes.push(node);
  };
  const addEdge = (from, to, kind) => edges.push({ from, to, kind });

  const sourceToClaims = new Map();
  const fieldToClaims = new Map();
  const fieldToEquations = new Map();
  const claimToSources = new Map();
  const claimToFields = new Map();
  const claimToCases = new Map();
  const claimToSteps = new Map();
  const claimToCopyFields = new Map();
  const claimToEntities = new Map();
  const claimToRelationships = new Map();
  const outputToClaims = new Map();

  // Sources
  for (const s of evidence.sources) {
    const id = `source:${s.id}`;
    addNode({
      id,
      type: "source",
      sourceId: s.id,
      title: s.title ?? s.id,
      location: s.location ?? null,
      url: s.url ?? null,
      revision: s.revision ?? null,
      sha256: s.sha256 ?? null,
      accessed: s.accessed ?? null,
      recheckBy: s.recheckBy ?? null,
    });
  }

  // Parameters and equations (field dependency graph)
  for (const p of norm.parameters) {
    addNode({ id: `field:${p.id}`, type: "field", field: p.id, role: "parameter", unit: p.unit ?? null });
  }
  for (const eq of norm.equations) {
    addNode({ id: `field:${eq.id}`, type: "field", field: eq.id, role: "equation", unit: eq.unit ?? null, expr: eq.expr });
    try {
      const deps = new Set(collectExprIdentifiers(parseExpr(eq.expr)));
      if (eq.definedWhen) for (const id of collectExprIdentifiers(parseExpr(eq.definedWhen))) deps.add(id);
      for (const dep of deps) {
        addNode({ id: `field:${dep}`, type: "field", field: dep, role: "variable" });
        addEdge(`field:${eq.id}`, `field:${dep}`, "depends-on");
        addToMapSet(fieldToEquations, dep, eq.id);
      }
    } catch {
      // Unparseable expressions are caught by validateSpec/checkDimensions.
    }
  }

  // Claims
  const claimMap = new Map();
  for (const c of evidence.claims) {
    claimMap.set(c.id, c);
    const cid = `claim:${c.id}`;
    addNode({
      id: cid,
      type: "claim",
      claimId: c.id,
      kind: c.kind ?? "unknown",
      text: c.text ?? "",
      basis: c.basis ?? "",
      when: c.when ?? "always",
      variant: c.variant ?? null,
    });

    for (const sId of c.sources ?? []) {
      addEdge(cid, `source:${sId}`, "cited-by");
      addToMapSet(sourceToClaims, sId, c.id);
      addToMapSet(claimToSources, c.id, sId);
    }

    const fields = new Set([
      ...(c.checks ?? []).map(r => r.field).filter(Boolean),
      ...(Array.isArray(c.fields) ? c.fields : []),
    ]);
    for (const f of fields) {
      addNode({ id: `field:${f}`, type: "field", field: f, role: "checked" });
      addEdge(cid, `field:${f}`, "checks-field");
      addToMapSet(fieldToClaims, f, c.id);
      addToMapSet(claimToFields, c.id, f);
    }

    for (const stepIdx of c.steps ?? []) {
      const sid = `step:${stepIdx}`;
      addNode({ id: sid, type: "step", step: stepIdx, title: norm.steps[stepIdx]?.title ?? `Step ${stepIdx}` });
      addEdge(sid, cid, "covered-by");
      addToMapSet(claimToSteps, c.id, stepIdx);
      addToMapSet(outputToClaims, sid, c.id);
    }

    for (const entId of c.entityIds ?? []) {
      const eid = `entity:${entId}`;
      addEdge(eid, cid, "covered-by");
      addToMapSet(claimToEntities, c.id, entId);
      addToMapSet(outputToClaims, eid, c.id);
    }
  }

  // Reference cases
  for (const t of evidence.cases) {
    const tid = `case:${t.id}`;
    addNode({
      id: tid,
      type: "case",
      caseId: t.id,
      claim: t.claim,
      step: t.step,
      variant: t.variant,
      accepted: t.accepted,
    });
    if (t.claim) {
      addEdge(`claim:${t.claim}`, tid, "verified-by");
      addToMapSet(claimToCases, t.claim, t.id);
    }
    for (const r of t.checks ?? []) {
      if (r.field) {
        addNode({ id: `field:${r.field}`, type: "field", field: r.field, role: "checked" });
        addEdge(tid, `field:${r.field}`, "checks-field");
        if (t.claim) {
          addToMapSet(fieldToClaims, r.field, t.claim);
          addToMapSet(claimToFields, t.claim, r.field);
        }
      }
    }
  }

  // Step copy fields (Evidence V2 coverage map)
  const ungroundedCopy = [];
  for (const [i, step] of norm.steps.entries()) {
    const sid = `step:${i}`;
    addNode({ id: sid, type: "step", step: i, title: step.title ?? `Step ${i}` });
    const copy = stepCopy(step);
    const cov = evidence.coverage?.[i] ?? null;
    for (const [fieldName, textVal] of Object.entries(copy)) {
      const copyId = `copy:${i}:${fieldName}`;
      addNode({ id: copyId, type: "copy", step: i, field: fieldName, preview: String(textVal ?? "").slice(0, 120) });
      addEdge(copyId, sid, "part-of");
      const linked = Array.isArray(cov?.[fieldName]) ? cov[fieldName] : [];
      if (linked.length) {
        for (const claimId of linked) {
          addEdge(copyId, `claim:${claimId}`, "covered-by");
          addToMapSet(claimToCopyFields, claimId, copyId);
          addToMapSet(outputToClaims, copyId, claimId);
        }
      } else if (evidence.coverage) {
        ungroundedCopy.push(copyId);
      }
    }
  }

  // Spec entities & relationships
  const ungroundedEntities = [];
  for (const ent of norm.entities) {
    const eid = `entity:${ent.id}`;
    addNode({ id: eid, type: "entity", entityId: ent.id, kind: ent.kind, label: ent.label });
    const cids = new Set(ent.claimIds ?? []);
    for (const cid of outputToClaims.get(eid) ?? []) cids.add(cid);
    for (const claimId of cids) {
      addEdge(eid, `claim:${claimId}`, "covered-by");
      addToMapSet(claimToEntities, claimId, ent.id);
      addToMapSet(outputToClaims, eid, claimId);
    }
    if (ent.props?.metric) {
      addEdge(eid, `field:${ent.props.metric}`, "displays-field");
    }
    if (!cids.size) ungroundedEntities.push(ent.id);
  }
  for (const [idx, rel] of norm.relationships.entries()) {
    const rid = `rel:${idx}:${rel.from}->${rel.to}`;
    addNode({ id: rid, type: "relationship", from: rel.from, to: rel.to, kind: rel.kind, label: rel.label ?? null });
    for (const claimId of rel.claimIds ?? []) {
      addEdge(rid, `claim:${claimId}`, "covered-by");
      addToMapSet(claimToRelationships, claimId, rid);
      addToMapSet(outputToClaims, rid, claimId);
    }
  }

  const ungroundedSteps = norm.steps
    .map((_, i) => i)
    .filter(i => !(outputToClaims.get(`step:${i}`)?.size));
  const unknownClaims = evidence.claims.filter(c => c.kind === "unknown").map(c => c.id);
  const disputedClaims = evidence.claims.filter(c => c.kind === "disputed").map(c => c.id);

  const mapToObj = m => Object.fromEntries([...m.entries()].map(([k, v]) => [k, uniq([...v])]));

  return {
    schema: CLAIM_GRAPH_SCHEMA,
    subjectId: norm.subjectId,
    domain: norm.domain,
    intent: norm.intent,
    nodes,
    edges,
    reverseIndex: {
      sourceToClaims: mapToObj(sourceToClaims),
      fieldToClaims: mapToObj(fieldToClaims),
      fieldToEquations: mapToObj(fieldToEquations),
      claimToSources: mapToObj(claimToSources),
      claimToFields: mapToObj(claimToFields),
      claimToCases: mapToObj(claimToCases),
      claimToSteps: Object.fromEntries([...claimToSteps.entries()].map(([k, v]) => [k, [...v].sort((a, b) => a - b)])),
      claimToCopyFields: mapToObj(claimToCopyFields),
      claimToEntities: mapToObj(claimToEntities),
      claimToRelationships: mapToObj(claimToRelationships),
      outputToClaims: mapToObj(outputToClaims),
    },
    gaps: {
      ungroundedSteps,
      ungroundedCopy,
      ungroundedEntities,
      unknownClaims,
      disputedClaims,
    },
  };
}

export function impactOfClaim(graph, claimId) {
  const r = graph.reverseIndex;
  const own = (map, k) => (map && Object.hasOwn(map, k) ? map[k] : []);
  return {
    claimId,
    sources: own(r.claimToSources, claimId),
    fields: own(r.claimToFields, claimId),
    cases: own(r.claimToCases, claimId),
    steps: own(r.claimToSteps, claimId),
    copyFields: own(r.claimToCopyFields, claimId),
    entities: own(r.claimToEntities, claimId),
    relationships: own(r.claimToRelationships, claimId),
  };
}

export function impactOfSource(graph, sourceId) {
  const claims = Object.hasOwn(graph.reverseIndex.sourceToClaims, sourceId) ? graph.reverseIndex.sourceToClaims[sourceId] : [];
  const cases = new Set();
  const steps = new Set();
  const copyFields = new Set();
  const entities = new Set();
  const relationships = new Set();
  for (const cid of claims) {
    const imp = impactOfClaim(graph, cid);
    imp.cases.forEach(x => cases.add(x));
    imp.steps.forEach(x => steps.add(x));
    imp.copyFields.forEach(x => copyFields.add(x));
    imp.entities.forEach(x => entities.add(x));
    imp.relationships.forEach(x => relationships.add(x));
  }
  return {
    sourceId,
    claims,
    cases: uniq([...cases]),
    steps: [...steps].sort((a, b) => a - b),
    copyFields: uniq([...copyFields]),
    entities: uniq([...entities]),
    relationships: uniq([...relationships]),
  };
}

export function impactOfField(graph, fieldName) {
  // Transitive closure over equation dependencies
  const impactedFields = new Set([fieldName]);
  const queue = [fieldName];
  while (queue.length) {
    const cur = queue.shift();
    const deps = Object.hasOwn(graph.reverseIndex.fieldToEquations, cur) ? graph.reverseIndex.fieldToEquations[cur] : [];
    for (const eq of deps) {
      if (!impactedFields.has(eq)) {
        impactedFields.add(eq);
        queue.push(eq);
      }
    }
  }
  const equations = uniq([...impactedFields].filter(f => f !== fieldName));
  const claims = new Set();
  const cases = new Set();
  const steps = new Set();
  const copyFields = new Set();
  const entities = new Set();
  for (const f of impactedFields) {
    const cids = Object.hasOwn(graph.reverseIndex.fieldToClaims, f) ? graph.reverseIndex.fieldToClaims[f] : [];
    for (const cid of cids) {
      claims.add(cid);
      const imp = impactOfClaim(graph, cid);
      imp.cases.forEach(x => cases.add(x));
      imp.steps.forEach(x => steps.add(x));
      imp.copyFields.forEach(x => copyFields.add(x));
      imp.entities.forEach(x => entities.add(x));
    }
  }
  return {
    field: fieldName,
    equations,
    claims: uniq([...claims]),
    cases: uniq([...cases]),
    steps: [...steps].sort((a, b) => a - b),
    copyFields: uniq([...copyFields]),
    entities: uniq([...entities]),
  };
}

export function traceOutput(graph, target) {
  const claimMap = new Map(graph.nodes.filter(n => n.type === "claim").map(n => [n.claimId, n]));
  const sourceMap = new Map(graph.nodes.filter(n => n.type === "source").map(n => [n.sourceId, n]));
  let claimIds = [];
  if (target.startsWith("claim:")) {
    const id = target.slice("claim:".length);
    if (claimMap.has(id)) claimIds = [id];
  } else {
    claimIds = Object.hasOwn(graph.reverseIndex.outputToClaims, target) ? graph.reverseIndex.outputToClaims[target] : [];
  }
  const chain = claimIds.map(cid => {
    const c = claimMap.get(cid);
    const imp = impactOfClaim(graph, cid);
    return {
      claimId: cid,
      kind: c?.kind ?? "unknown",
      text: c?.text ?? "",
      basis: c?.basis ?? "",
      fields: imp.fields,
      cases: imp.cases,
      sources: imp.sources.map(sid => ({
        sourceId: sid,
        title: sourceMap.get(sid)?.title ?? sid,
        location: sourceMap.get(sid)?.location ?? null,
        url: sourceMap.get(sid)?.url ?? null,
        revision: sourceMap.get(sid)?.revision ?? null,
      })),
    };
  });
  return {
    target,
    grounded: chain.length > 0 && chain.some(c => c.kind !== "unknown"),
    abstained: chain.length === 0 || chain.every(c => c.kind === "unknown"),
    chain,
  };
}

// 7-dimension independent trust assessment (never collapses into a single trust score).
export function assessEvidenceDimensions(input, context = {}) {
  const norm = normalizeInput(input);
  const { evidence } = norm;
  const {
    reviewSummary = null,
    benchmark = null,
    freshness = null,
    modelChecksPassed = null,
    dimensionCheckPassed = null,
    outOfRange = false,
  } = context;

  // 1. Artifact integrity
  const artifactIntegrity = reviewSummary?.integrity ?? "missing";

  // 2. Source coverage
  let sourceCoverage = "partial";
  if (norm.intent === "imagine") {
    sourceCoverage = "intentionally-fictional";
  } else if (freshness?.summary?.due > 0) {
    sourceCoverage = "expired";
  } else if (freshness?.summary?.unavailable > 0) {
    sourceCoverage = "unavailable";
  } else if (evidence.version === 2 && !evidence.draft && evidence.claims.length > 0 &&
    (!evidence.coverage || evidence.coverage.length === norm.steps.length)) {
    sourceCoverage = "complete";
  } else if (!evidence.claims.length) {
    sourceCoverage = "unavailable";
  }

  // 3. Model checks
  let modelChecks = "absent";
  if (outOfRange) modelChecks = "outside-validated-range";
  else if (modelChecksPassed === false || dimensionCheckPassed === false) modelChecks = "failed";
  else if (modelChecksPassed === true || (evidence.cases.length > 0 && modelChecksPassed !== false)) modelChecks = "passed";

  // 4. Interpretation
  let interpretation = "unreviewed";
  const kinds = new Set(evidence.claims.map(c => c.kind));
  if (kinds.has("disputed")) interpretation = "disputed";
  else if (kinds.has("unknown") && evidence.claims.every(c => c.kind === "unknown")) interpretation = "insufficient";
  else if (reviewSummary?.authenticated) {
    interpretation = ["estimated", "illustrative", "analogy", "unknown"].some(k => kinds.has(k))
      ? "qualified"
      : "supported";
  } else if (evidence.claims.length > 0 && ["estimated", "illustrative", "analogy"].some(k => kinds.has(k))) {
    interpretation = "qualified";
  }

  // 5. Review identity
  let reviewIdentity = "none";
  if (reviewSummary?.status === "authenticated") reviewIdentity = "authenticated-human-review";
  else if (["invalid", "revoked", "expired"].includes(reviewSummary?.status)) reviewIdentity = "invalid-or-revoked";
  else if (reviewSummary?.status === "unsigned") reviewIdentity = "ai-review";

  // 6. Benchmark
  let benchmarkState = "unavailable";
  if (benchmark?.error) benchmarkState = "changed";
  else if (benchmark?.endorsed) benchmarkState = "maintainer-endorsed";
  else if (benchmark?.digest) benchmarkState = "tested";

  // 7. Publication readiness with explicit machine-readable reasons
  const reasons = [];
  if (evidence.draft) reasons.push("evidence_draft");
  if (artifactIntegrity === "changed") reasons.push("artifact_changed");
  if (sourceCoverage === "expired") reasons.push("source_recheck_due");
  if (sourceCoverage === "unavailable") reasons.push("source_unavailable");
  if (modelChecks === "failed") reasons.push("model_or_dimension_check_failed");
  if (modelChecks === "outside-validated-range") reasons.push("input_extrapolated");
  if (reviewIdentity === "invalid-or-revoked") reasons.push("review_invalid_or_revoked");
  if (reviewIdentity !== "authenticated-human-review") reasons.push("missing_human_signatures");
  if (benchmarkState === "changed") reasons.push("benchmark_digest_changed");

  let publication = "preview";
  if (evidence.draft) publication = "local-draft";
  else if (reasons.some(r => ["artifact_changed", "source_recheck_due", "model_or_dimension_check_failed", "review_invalid_or_revoked", "benchmark_digest_changed"].includes(r))) {
    publication = "blocked";
  } else if (reasons.length === 0) {
    publication = "eligible";
  }

  return {
    artifactIntegrity,
    sourceCoverage,
    modelChecks,
    interpretation,
    reviewIdentity,
    benchmark: benchmarkState,
    publication,
    reasons,
  };
}
