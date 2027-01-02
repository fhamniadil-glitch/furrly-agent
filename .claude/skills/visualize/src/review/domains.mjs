// Trusted reader & validator for versioned pilot domain packages in domains/<id>/domain.json.
// Never scans arbitrary directories or fabricates endorsements: reviewer authority stays in trust/reviewers.json.
import { readFileSync } from "node:fs";
import { DOMAIN_IDS, benchmarkCases } from "../../domains/index.mjs";
import { benchmarkStatus } from "./benchmarks.mjs";
import { registry, reviewerCoverage } from "./attestation.mjs";

export const DOMAIN_SCHEMA = "visualize.domain/1";
const text = v => typeof v === "string" && v.trim().length > 0;
const list = v => Array.isArray(v) && v.length > 0;

export function validateDomainManifest(meta, expectedId) {
  const errors = [];
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    throw new Error("Domain manifest must be a JSON object.");
  }
  if (meta.schema !== DOMAIN_SCHEMA) errors.push(`expected schema ${DOMAIN_SCHEMA}`);
  if (meta.id !== expectedId) errors.push(`manifest id "${meta.id}" does not match registered domain "${expectedId}"`);
  if (!text(meta.title)) errors.push("missing title");
  if (!text(meta.discipline)) errors.push("missing discipline");
  if (!text(meta.version)) errors.push("missing version");
  if (!text(meta.owner)) errors.push("missing owner");
  if (!text(meta.license)) errors.push("missing license");
  if (!text(meta.scope)) errors.push("missing scope");
  if (!list(meta.assumptions) || !meta.assumptions.every(text)) errors.push("assumptions must be a non-empty string list");
  if (!list(meta.limits) || !meta.limits.every(text)) errors.push("limits must be a non-empty string list");
  if (!meta.units || typeof meta.units !== "object" || Array.isArray(meta.units) || !Object.keys(meta.units).length) {
    errors.push("units map is required");
  }
  if (!list(meta.terminology) || !meta.terminology.every(t => text(t?.term) && text(t?.definition))) {
    errors.push("terminology entries require term and definition");
  }
  if (!list(meta.misconceptions) || !meta.misconceptions.every(m => text(m?.myth) && text(m?.correction))) {
    errors.push("misconceptions entries require myth and correction");
  }
  if (!list(meta.adversarialFaults) || !meta.adversarialFaults.every(f => text(f?.id) && text(f?.description))) {
    errors.push("adversarialFaults entries require id and description");
  }
  if (errors.length) {
    throw new Error(`Invalid domain manifest for ${expectedId}: ${errors.join("; ")}`);
  }
  return meta;
}

export function loadDomainManifest(id) {
  if (!DOMAIN_IDS.includes(id)) throw new Error("Unknown benchmark domain " + id);
  const url = new URL(`../../domains/${id}/domain.json`, import.meta.url);
  const raw = JSON.parse(readFileSync(url, "utf8"));
  return validateDomainManifest(raw, id);
}

export function inspectDomain(id, { reviewers = registry(), now = new Date().toISOString() } = {}) {
  const manifest = loadDomainManifest(id);
  const cases = benchmarkCases(id);
  let benchmark;
  let benchmarkError = null;
  try {
    benchmark = benchmarkStatus(id);
  } catch (err) {
    benchmarkError = err.message;
    benchmark = { type: "visualize-benchmark-v1", domain: id, digest: null, endorsed: false };
  }
  const coverage = reviewerCoverage(id, reviewers, now);
  return {
    ...manifest,
    caseCount: cases.length,
    benchmark: {
      digest: benchmark?.digest ?? null,
      endorsed: Boolean(benchmark?.endorsed),
      error: benchmarkError,
    },
    reviewerCoverage: coverage,
  };
}

export function listDomains(opts = {}) {
  return DOMAIN_IDS.map(id => inspectDomain(id, opts));
}
