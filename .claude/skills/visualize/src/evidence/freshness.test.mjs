import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateSourceFreshness,
  evaluateRegistryFreshness,
  evaluateFreshness,
  FRESHNESS_SCHEMA,
} from "./freshness.mjs";

const fixtureConfig = {
  sceneId: "freshness-demo",
  steps: [{ title: "Step 0", narration: "Claimed from ref-due and ref-soon." }],
  evidence: {
    version: 2,
    sources: [
      { id: "ref-due", title: "Old Paper", location: "p. 1", url: "https://example.org/old", accessed: "2025-01-01", recheckBy: "2026-06-01", sha256: "a".repeat(64) },
      { id: "ref-soon", title: "Expiring Doc", location: "p. 2", url: "https://example.org/soon", accessed: "2026-01-01", recheckBy: "2027-01-05", sha256: "b".repeat(64) },
      { id: "ref-ok", title: "Fresh Doc", location: "p. 3", url: "https://example.org/fresh", accessed: "2026-06-01", recheckBy: "2027-06-01", sha256: "c".repeat(64) },
      { id: "ref-local", title: "Local Trace", location: "line 4", revision: "abc1234", sha256: "d".repeat(64) },
    ],
    claims: [
      { id: "c1", kind: "sourced", text: "Statement from old paper.", basis: "Cited", steps: [0], sources: ["ref-due"], passages: { "ref-due": "Statement from old paper." } },
      { id: "c2", kind: "sourced", text: "Statement from expiring doc.", basis: "Cited", steps: [0], sources: ["ref-soon"], passages: { "ref-soon": "Statement from expiring doc." } },
    ],
    coverage: [{ title: ["c1"], narration: ["c1", "c2"] }],
    cases: [],
    limits: ["Test fixture only."],
  },
};

test("evaluateSourceFreshness classifies due, expiring_soon, current, and local_pinned with reverse claim impact", () => {
  const report = evaluateSourceFreshness(fixtureConfig, { today: "2026-12-17", windowDays: 30 });
  assert.deepEqual(report.summary, { total: 4, current: 1, expiring_soon: 1, due: 1, missing_recheck: 0, local_pinned: 1 });
  const due = report.sources.find(s => s.id === "ref-due");
  assert.equal(due.status, "due");
  assert.deepEqual(due.affectedClaims, ["c1"]);
  assert.deepEqual(due.affectedSteps, [0]);
  const soon = report.sources.find(s => s.id === "ref-soon");
  assert.equal(soon.status, "expiring_soon");
  assert.equal(soon.daysRemaining, 19);
});

test("evaluateRegistryFreshness and evaluateFreshness surface expired/revoked reviewers and stale reviews", () => {
  const reviewers = [
    { id: "alice", roles: ["conceptual"], domains: ["gear-pair"], validFrom: "2025-01-01", expires: "2026-06-01", revoked: false },
    { id: "bob", roles: ["visual"], domains: ["gear-pair"], validFrom: "2025-01-01", expires: "2027-01-01", revoked: false },
    { id: "carol", roles: ["maintainer"], domains: ["gear-pair"], validFrom: "2025-01-01", expires: "2028-01-01", revoked: true },
  ];
  const reg = evaluateRegistryFreshness(reviewers, { today: "2026-12-17", windowDays: 30 });
  assert.equal(reg.summary.expired, 1);
  assert.equal(reg.summary.expiring_soon, 1);
  assert.equal(reg.summary.revoked, 1);

  const full = evaluateFreshness({
    config: fixtureConfig,
    reviewers,
    reviewSummary: { status: "changed", sha256: "e".repeat(64), why: "HTML bytes changed." },
    today: "2026-12-17",
    windowDays: 30,
  });
  assert.equal(full.schema, FRESHNESS_SCHEMA);
  assert.equal(full.stale, true);
  assert.equal(full.summary.highUrgencyItems, 4); // ref-due, alice expired, carol revoked, review changed
  assert.equal(full.summary.mediumUrgencyItems, 2); // ref-soon, bob expiring_soon
});

test("L3 regression: freshness rejects impossible calendar dates and trailing junk", () => {
  assert.throws(() => evaluateSourceFreshness(fixtureConfig, { today: "2026-02-30" }), /Invalid today/);
  assert.throws(() => evaluateSourceFreshness(fixtureConfig, { today: "2026-12-17junk" }), /Invalid today/);
  const badRecheck = structuredClone(fixtureConfig);
  badRecheck.evidence.sources[0].recheckBy = "2026-02-30";
  const r = evaluateSourceFreshness(badRecheck, { today: "2026-12-17" });
  assert.equal(r.sources[0].status, "missing_recheck");
});
