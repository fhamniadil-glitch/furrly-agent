// Pure zero-Node-dependency freshness & aging reporter for evidence sources,
// reviewer registrations, benchmarks, and review records. Never mutates pinned data.
import { buildClaimGraph, impactOfSource } from "./graph.mjs";

export const FRESHNESS_SCHEMA = "visualize.freshness/1";
const DAY_MS = 86_400_000;

const EXACT_DATE_RE = /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/;

function parseDay(dateStr) {
  if (typeof dateStr !== "string" || !EXACT_DATE_RE.test(dateStr)) return null;
  const iso = dateStr.slice(0, 10);
  const fullMs = Date.parse(dateStr);
  const dayMs = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(fullMs) || !Number.isFinite(dayMs)) return null;
  // Reject rolled-over impossible calendar dates such as 2026-02-30.
  if (!new Date(dayMs).toISOString().startsWith(iso)) return null;
  return { iso, ms: dayMs };
}

export function evaluateSourceFreshness(config, { today = new Date().toISOString().slice(0, 10), windowDays = 30 } = {}) {
  const refDay = parseDay(today);
  if (!refDay) throw new Error("Invalid today date: " + today);
  const graph = buildClaimGraph(config);
  const sources = config?.schema === "visualize.spec/1"
    ? (Array.isArray(config.sources) ? config.sources : [])
    : (Array.isArray(config?.evidence?.sources) ? config.evidence.sources : []);

  const rows = [];
  const summary = { total: sources.length, current: 0, expiring_soon: 0, due: 0, missing_recheck: 0, local_pinned: 0 };

  for (const s of sources) {
    const impact = impactOfSource(graph, s.id);
    if (!s.url) {
      summary.local_pinned++;
      rows.push({
        id: s.id,
        title: s.title ?? s.id,
        status: "local_pinned",
        revision: s.revision ?? null,
        recheckBy: null,
        daysRemaining: null,
        affectedClaims: impact.claims,
        affectedSteps: impact.steps,
        affectedCopyFields: impact.copyFields,
      });
      continue;
    }
    const recheck = parseDay(s.recheckBy);
    if (!recheck) {
      summary.missing_recheck++;
      rows.push({
        id: s.id,
        title: s.title ?? s.id,
        url: s.url,
        status: "missing_recheck",
        recheckBy: s.recheckBy ?? null,
        daysRemaining: null,
        affectedClaims: impact.claims,
        affectedSteps: impact.steps,
        affectedCopyFields: impact.copyFields,
      });
      continue;
    }
    const daysRemaining = Math.floor((recheck.ms - refDay.ms) / DAY_MS);
    let status = "current";
    if (daysRemaining <= 0) status = "due";
    else if (daysRemaining <= windowDays) status = "expiring_soon";
    summary[status]++;
    rows.push({
      id: s.id,
      title: s.title ?? s.id,
      url: s.url,
      status,
      accessed: s.accessed ?? null,
      recheckBy: recheck.iso,
      daysRemaining,
      affectedClaims: impact.claims,
      affectedSteps: impact.steps,
      affectedCopyFields: impact.copyFields,
    });
  }

  return {
    today: refDay.iso,
    windowDays,
    summary,
    sources: rows,
  };
}

export function evaluateRegistryFreshness(reviewers = [], { today = new Date().toISOString().slice(0, 10), windowDays = 30 } = {}) {
  const refDay = parseDay(today);
  if (!refDay) throw new Error("Invalid today date: " + today);
  const rows = [];
  const summary = { total: reviewers.length, active: 0, expiring_soon: 0, expired: 0, not_yet_valid: 0, revoked: 0 };

  for (const r of reviewers) {
    const validFrom = parseDay(r.validFrom);
    const expires = parseDay(r.expires);
    let status = "active";
    let daysRemaining = null;
    if (r.revoked) {
      status = "revoked";
    } else if (validFrom && refDay.ms < validFrom.ms) {
      status = "not_yet_valid";
      daysRemaining = expires ? Math.floor((expires.ms - refDay.ms) / DAY_MS) : null;
    } else if (expires) {
      daysRemaining = Math.floor((expires.ms - refDay.ms) / DAY_MS);
      if (daysRemaining <= 0) status = "expired";
      else if (daysRemaining <= windowDays) status = "expiring_soon";
    }
    summary[status]++;
    rows.push({
      id: r.id,
      roles: r.roles ?? [],
      domains: r.domains ?? [],
      status,
      validFrom: r.validFrom ?? null,
      expires: r.expires ?? null,
      daysRemaining,
    });
  }
  return { today: refDay.iso, windowDays, summary, reviewers: rows };
}

export function evaluateFreshness({
  config = null,
  reviewSummary = null,
  reviewers = [],
  benchmark = null,
  today = new Date().toISOString().slice(0, 10),
  windowDays = 30,
} = {}) {
  const sourceAudit = config ? evaluateSourceFreshness(config, { today, windowDays }) : null;
  const registryAudit = evaluateRegistryFreshness(reviewers, { today, windowDays });
  const queue = [];

  if (sourceAudit) {
    for (const s of sourceAudit.sources) {
      if (s.status === "due" || s.status === "missing_recheck") {
        queue.push({
          urgency: "high",
          kind: "source",
          id: s.id,
          reason: s.status === "due"
            ? `Source "${s.id}" passed recheckBy (${s.recheckBy}); re-verify ${s.affectedClaims.length} claim(s).`
            : `Source "${s.id}" lacks a valid recheckBy date.`,
          affectedClaims: s.affectedClaims,
          affectedSteps: s.affectedSteps,
        });
      } else if (s.status === "expiring_soon") {
        queue.push({
          urgency: "medium",
          kind: "source",
          id: s.id,
          reason: `Source "${s.id}" is due for recheck in ${s.daysRemaining} day(s) (${s.recheckBy}).`,
          affectedClaims: s.affectedClaims,
          affectedSteps: s.affectedSteps,
        });
      }
    }
  }

  for (const r of registryAudit.reviewers) {
    if (r.status === "expired" || r.status === "revoked") {
      queue.push({
        urgency: "high",
        kind: "reviewer",
        id: r.id,
        reason: `Reviewer "${r.id}" is ${r.status} (domains: ${r.domains.join(", ")}).`,
      });
    } else if (r.status === "expiring_soon") {
      queue.push({
        urgency: "medium",
        kind: "reviewer",
        id: r.id,
        reason: `Reviewer "${r.id}" expires in ${r.daysRemaining} day(s) (${r.expires}).`,
      });
    }
  }

  if (reviewSummary && ["changed", "expired", "revoked", "source_due", "invalid"].includes(reviewSummary.status)) {
    queue.push({
      urgency: "high",
      kind: "review",
      id: reviewSummary.sha256?.slice(0, 12) ?? "artifact",
      reason: `Review status is "${reviewSummary.status}": ${reviewSummary.why ?? reviewSummary.label}`,
    });
  }

  if (benchmark?.error) {
    queue.push({
      urgency: "high",
      kind: "benchmark",
      id: benchmark.domain ?? "pack",
      reason: `Benchmark status error: ${benchmark.error}`,
    });
  }

  const stale = queue.some(item => item.urgency === "high");
  return {
    schema: FRESHNESS_SCHEMA,
    today,
    windowDays,
    stale,
    summary: {
      ...(sourceAudit?.summary ?? { total: 0, current: 0, expiring_soon: 0, due: 0, missing_recheck: 0, local_pinned: 0 }),
      reviewersActive: registryAudit.summary.active,
      reviewersExpired: registryAudit.summary.expired,
      reviewersRevoked: registryAudit.summary.revoked,
      highUrgencyItems: queue.filter(q => q.urgency === "high").length,
      mediumUrgencyItems: queue.filter(q => q.urgency === "medium").length,
    },
    sources: sourceAudit?.sources ?? [],
    reviewers: registryAudit.reviewers,
    queue,
  };
}
