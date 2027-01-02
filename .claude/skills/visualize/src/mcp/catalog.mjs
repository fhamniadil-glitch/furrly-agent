// Read-only projections for MCP. Avoid returning executable callbacks, original
// prompts, embedded audio, review notes, source excerpts or absolute paths.
export { routeTopicWithCatalog } from "../sdk/routing.mjs";
import { CatalogError } from "../sdk/catalog.mjs";

const list = value => Array.isArray(value) ? value : [];
const fields = (record, keys) => Object.fromEntries(keys.filter(k =>
  ["string", "number", "boolean"].includes(typeof record?.[k])).map(k => [k, record[k]]));
const search = (values, query) => values.some(v => typeof v === "string" && v.toLowerCase().includes(query));

function page(items, { limit = 20, offset = 0 }) {
  const selected = items.slice(offset, offset + limit);
  return { items: selected, pagination: { total: items.length, offset, limit, hasMore: offset + selected.length < items.length } };
}

export function listLessonsFiltered(catalog, args) {
  const { lessons, skipped, nextScanOffset } = catalog.list({scanOffset: args.scanOffset});
  const results = lessons.filter(m =>
    (!args.query || search([m.id, m.title, m.about], args.query.toLowerCase())) &&
    (!args.engine || args.engine === m.engine) &&
    (!args.wing || args.wing === m.wing) &&
    (args.hasEvidence === undefined || args.hasEvidence === m.hasEvidence) &&
    (args.reviewed === undefined || args.reviewed === m.review.reviewed));
  return { ...page(results, args), skipped, nextScanOffset };
}

export function getLessonAnatomy(catalog, { lessonId, expectedSha256 }) {
  const { manifest, config } = catalog.load(lessonId, { expectedSha256 });
  return {
    ...manifest,
    steps: config.steps.map((s, step) => ({
      step, ...fields(s, ["title", "tab", "narration", "variant"]),
      callouts: list(s.callouts).map(c => fields(c, ["target", "label"])),
      hasChallenge: Boolean(s.tryOut),
    })),
    variants: list(config.variants).map(v => fields(v, ["name", "label"])),
    controls: list(config.controls).map(c => ({
      ...fields(c, ["id", "label", "min", "max", "step", "unit"]),
      ...(Array.isArray(c?.values) && c.values.every(Number.isFinite) ? { values: c.values } : {}),
    })),
    telemetry: list(config.telemetry).map(t => fields(t, ["id", "label"])),
    evidenceSummary: { version: manifest.evidenceVersion, claims: manifest.claimCount, sources: manifest.sourceCount },
  };
}

export function inspectLessonEvidence(catalog, filters) {
  const { manifest, config } = catalog.load(filters.lessonId, { expectedSha256: filters.expectedSha256 });
  if (filters.step >= manifest.stepCount) throw new CatalogError("INVALID_STEP", "Step outside the lesson.");
  const evidence = config.evidence;
  const sources = new Map(list(evidence?.sources).map(source => {
    const item = fields(source, ["id", "title", "accessed", "recheckBy"]);
    if (typeof source?.url === "string" && URL.canParse(source.url)) {
      const url = new URL(source.url);
      if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) item.url = source.url;
    }
    return [item.id, item];
  }));
  const claims = list(evidence?.claims).filter(c =>
    (!filters.claimId || c.id === filters.claimId) &&
    (filters.step === undefined || list(c.steps).includes(filters.step)) &&
    (!filters.kind || c.kind === filters.kind) &&
    (!filters.query || search([c.id, c.text, c.basis, ...list(c.sources).map(id => sources.get(id)?.title)],
      filters.query.toLowerCase())));
  const { items, pagination } = page(claims, filters);
  // Bound repeated references before expanding them into response objects.
  let remaining = 96 * 1024;
  function resolveSources(ids) {
    return list(ids).map(id => {
      const source = sources.get(id);
      if (source && (remaining -= Buffer.byteLength(JSON.stringify(source))) < 0) {
        throw new CatalogError("LIMIT", "Too many source references. Filter by claim ID.");
      }
      return source;
    }).filter(Boolean);
  }
  return {
    lessonId: manifest.id, title: manifest.title, review: manifest.review,
    hasEvidence: manifest.hasEvidence, evidenceStatus: manifest.evidenceStatus, version: manifest.evidenceVersion,
    limits: list(evidence?.limits).filter(v => typeof v === "string"),
    claims: items.map(c => ({
      ...fields(c, ["id", "kind", "text", "basis"]),
      steps: list(c.steps).filter(Number.isInteger),
      resolvedSources: resolveSources(c.sources),
    })),
    matchedCount: claims.length, totalClaims: manifest.claimCount, pagination,
  };
}
