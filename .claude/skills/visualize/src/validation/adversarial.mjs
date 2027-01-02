// Seeded-defect adversarial evaluation suite for Milestone 4.4 Domain Quality.
// Tests both clean baselines (verifying zero false positives) and 16 realistic planted faults
// across evidence, semantic review, benchmarks, dimensional checks, signatures, freshness, and spec edits.
import { numberIssues } from "../evidence/numbers.mjs";
import { pictureIssues } from "../evidence/picture.mjs";
import { markChecked, traceReport } from "../evidence/trace.mjs";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { validateEvidence } from "../evidence/validate.mjs";
import { verifyMeaning } from "../evidence/meaning.mjs";
import { requireCurrent } from "../evidence/source-proof.mjs";
import { checkSpecDimensions } from "../evidence/dimensions.mjs";
import { evaluateFreshness } from "../evidence/freshness.mjs";
import { authenticate, attest } from "../review/attestation.mjs";
import { benchmarkCases, runBenchmarks } from "../review/benchmarks.mjs";
import { evaluateSpecModel } from "../spec/integrators.mjs";
import { evaluateModelEquations } from "../spec/expr.mjs";
import { validateSpec, applySpecEdit } from "../spec/schema.mjs";
import { createSessionState, validateSession } from "../contracts/session.mjs";
import { validateExportArtifact } from "./export-gate.mjs";
import { compileSpecToStudio } from "../spec/compile.mjs";

export const ADVERSARIAL_SCHEMA = "visualize.adversarial/1";

// A one-step lesson whose only number is worked out from its source.
function tracedFixture(patch = () => {}) {
  const passage = "Cache 3 cycles. Memory 240 cycles.";
  const doc = {
    schema: "visualize.spec/1", parameters: [], steps: [{ title: "The wait", narration: "Main memory takes 80 nanoseconds." }],
    model: { constants: [{ id: "memNs", label: "Memory", value: 80, unit: "ns" }], equations: [] },
    numbers: { memNs: { source: "paper", passage, calculated: "240 / 3", why: "At 3 cycles a nanosecond." } },
    evidence: { sources: [{ id: "paper", url: "https://doi.org/10.1/x", sha256: "a".repeat(64) }], coverage: [{ title: ["slow"], narration: ["slow"] }], cases: [] },
    claims: [{ id: "slow", kind: "derived", text: "Memory takes 80 ns.", basis: "240 / 3", steps: [0], sources: ["paper"], passages: { paper: passage } }],
  };
  patch(doc);
  return doc;
}
function refuse(problems) { if (problems.length) throw new Error(problems.join(" ")); }

function buildCleanLessonFixture() {
  return {
    sceneId: "adversarial-baseline",
    controls: [{ id: "mass", min: 5, max: 50, step: 5 }],
    variants: [{ name: "default", defaults: { mass: 10 } }],
    steps: [
      {
        title: "Event horizon scales linearly",
        narration: "A 10 solar-mass black hole has Schwarzschild radius 29.5 km.",
      },
    ],
    evidence: {
      version: 2,
      domain: "schwarzschild",
      sources: [
        {
          id: "gr-ref",
          title: "Schwarzschild Metric Reference",
          location: "Section 3.1",
          url: "https://example.org/schwarzschild",
          type: "textbook",
          publisher: "Example University Press",
          why: "Stands in for a graduate textbook in this fixture.",
          accessed: "2026-01-10",
          recheckBy: "2027-06-01",
          sha256: "1".repeat(64),
        },
      ],
      claims: [
        {
          id: "radius-10",
          kind: "sourced",
          text: "At 10 solar masses, the Schwarzschild radius is 29.5 km.",
          basis: "Direct evaluation of r_s = 2.95 km * M / M_sun.",
          steps: [0],
          sources: ["gr-ref"],
          passages: {
            "gr-ref": "For a 10 solar-mass non-rotating black hole, the rounded Schwarzschild radius is 29.5 km.",
          },
          checks: [{ field: "radiusKm", eq: 29.5 }],
        },
      ],
      coverage: [{ title: ["radius-10"], narration: ["radius-10"] }],
      cases: [
        {
          id: "m10-case",
          claim: "radius-10",
          step: 0,
          variant: "default",
          basis: "2.95 * 10 = 29.5 km",
          params: { mass: 10 },
          checks: [{ field: "radiusKm", eq: 29.5 }],
        },
      ],
      limits: ["Applies only to non-rotating uncharged spherical black holes."],
    },
  };
}

function buildCleanMeaning() {
  return {
    "radius-10/gr-ref": {
      relation: "supports",
      scope: "Static spherical vacuum masses measured in solar masses and kilometers.",
      context: "The section derives the coordinate radius using the rounded 2.95 km per solar mass coefficient.",
      challenge: "Spinning Kerr black holes have smaller event horizons than the Schwarzschild formula predicts.",
    },
  };
}

function loadGearSpec() {
  return JSON.parse(readFileSync(new URL("../../examples/specs/gear-pair.spec.json", import.meta.url), "utf8"));
}

function createSignedFixture() {
  const keys = [0, 1].map(() => generateKeyPairSync("ed25519"));
  const roles = ["conceptual", "visual"];
  const domain = "gear-pair";
  const now = "2026-12-17T00:00:00Z";
  const reviewers = roles.map((role, i) => ({
    id: `reviewer-${i}`,
    roles: [role],
    domains: [domain],
    validFrom: "2026-01-01",
    expires: "2028-01-01",
    revoked: false,
    publicKey: keys[i].publicKey.export({ type: "spki", format: "pem" }),
  }));
  const record = { htmlSha256: "f".repeat(64), conceptual: { summary: "Verified gear kinematics." }, signatures: [] };
  record.signatures = roles.map((role, i) => attest(record, role, domain, keys[i].privateKey, now));
  return { record, reviewers, domain, now };
}

function fallbackLruModel(p) {
  const recent = new Map();
  let evictions = 0, hits = 0;
  for (let i = 0; i <= p.accessStep; i++) {
    const op = "ABCaDcEF"[i];
    const key = op.toUpperCase();
    if (key !== op && recent.has(key)) hits++;
    if (key === op || recent.has(key)) recent.set(key, i);
    if (recent.size > p.capacity) {
      recent.delete([...recent.keys()].sort((a, b) => recent.get(a) - recent.get(b))[0]);
      evictions++;
    }
  }
  return { order: [...recent.keys()].sort((a, b) => recent.get(b) - recent.get(a)), evictions, hits };
}

function fallbackSchwarzschildModel(p) {
  return { radiusKm: Number((2.95 * p.mass).toFixed(2)) };
}

function fallbackTurbofanModel(p) {
  const table = [35, 52, 61, 68, 72, 75, 78, 80, 82, 83];
  const fanPushPct = table[p.bypassRatio - 1];
  return { fanPushPct, corePushPct: 100 - fanPushPct };
}

export function runAdversarialSuite({ models = {} } = {}) {
  const lruModel = models.lru ?? fallbackLruModel;
  const schwarzschildModel = models.schwarzschild ?? fallbackSchwarzschildModel;
  const turbofanModel = models.turbofan ?? fallbackTurbofanModel;
  const gearSpec = loadGearSpec();
  const gearModel = params => evaluateModelEquations(gearSpec.model.equations, params, gearSpec.model.constants ?? []);
  const signed = createSignedFixture();
  const cleanSpecHtml = compileSpecToStudio(gearSpec);

  // 1. Verify clean baselines pass without false positives
  const pid = JSON.parse(readFileSync(new URL("../../examples/specs/pid-control.spec.json",import.meta.url)));
  const pidDomain = JSON.parse(readFileSync(new URL("../../domains/pid-control/domain.json",import.meta.url)));
  const verifyPid = mutate => runBenchmarks(benchmarkCases(pidDomain.id), pid.variants,
    params => mutate(evaluateSpecModel(pid, params), params));
  const faults = {
    "pd-only-approx-ignores-ki": (s,p) => evaluateSpecModel(pid,{...p,ki:0}),
    "false-settling-on-unstable": (s,p) => (0.4+p.kd)*p.kp <= p.ki ? {...s,settlingS:1} : s,
  };
  const baselines = [
    { id:"pid-reference",run:()=>verifyPid(s=>s) },
    {
      id: "clean-evidence-v2",
      run: () => {
        const cfg = buildCleanLessonFixture();
        validateEvidence(cfg);
        verifyMeaning(cfg.evidence, buildCleanMeaning());
        requireCurrent(cfg.evidence, "2026-12-17");
      },
    },
    {
      id: "clean-benchmarks-all-four-pilots",
      run: () => {
        runBenchmarks(benchmarkCases("lru-trace"), [{}], lruModel);
        runBenchmarks(benchmarkCases("schwarzschild"), [{}], schwarzschildModel);
        runBenchmarks(benchmarkCases("turbofan-split"), [{}], turbofanModel);
        runBenchmarks(benchmarkCases("gear-pair"), [{}], gearModel);
      },
    },
    {
      id: "clean-gear-spec-dimensions",
      run: () => {
        validateSpec(gearSpec);
        const dim = checkSpecDimensions(gearSpec);
        if (!dim.ok) throw new Error("Unexpected dimensional error: " + JSON.stringify(dim.issues));
      },
    },
    {
      id: "clean-ed25519-attestation",
      run: () => {
        const res = authenticate(signed.record, signed.domain, signed.reviewers, signed.now);
        if (!res.authenticated) throw new Error("Expected authenticated clean review.");
      },
    },
    {
      id: "clean-freshness",
      run: () => {
        const f = evaluateFreshness({ config: buildCleanLessonFixture(), reviewers: signed.reviewers, today: "2026-12-17" });
        if (f.stale) throw new Error("Expected clean fixture to be non-stale.");
      },
    },
  ];

  const baselineResults = baselines.map(b => {
    try {
      b.run();
      return { id: b.id, passed: true, error: null };
    } catch (err) {
      return { id: b.id, passed: false, error: err.message };
    }
  });
  const falsePositives = baselineResults.filter(b => !b.passed).length;

  // 2. Planted adversarial defects
  const defects = [
    ...pidDomain.adversarialFaults.map(({id,description})=>({
      id,description,category:"domain",expectMatch:/Benchmark mismatch/,
      expectFailure:()=>verifyPid(faults[id]),
    })),
    {
      id: "wrong-number-in-claim",
      category: "numerical",
      description: "Change one digit in published radius claim (29.5 -> 31.5) not in cited passage",
      expectMatch: /missing from the cited text/i,
      expectFailure: () => {
        const cfg = buildCleanLessonFixture();
        cfg.evidence.claims[0].text = "At 10 solar masses, the Schwarzschild radius is 31.5 km.";
        validateEvidence(cfg);
      },
    },
    {
      id: "encyclopedia-as-only-source",
      category: "semantic",
      description: "Rest a claim on an encyclopedia page declared as a textbook",
      expectMatch: /needs a credible source/i,
      expectFailure: () => {
        const cfg = buildCleanLessonFixture();
        cfg.evidence.sources[0].url = "https://en.wikipedia.org/wiki/Schwarzschild_radius";
        validateEvidence(cfg);
      },
    },
    {
      id: "model-number-without-origin",
      category: "numerical",
      description: "Change a constant without changing the calculation behind it",
      expectMatch: /but 240 \/ 3 gives 80/,
      expectFailure: () => refuse(numberIssues(tracedFixture(d => { d.model.constants[0].value = 100; }))),
    },
    {
      id: "source-changed-under-a-line",
      category: "freshness",
      description: "Repin a source without rereading the lines that rest on it",
      expectMatch: /step\.0\.narration/,
      expectFailure: () => {
        const doc = tracedFixture();
        markChecked(doc, traceReport(doc).due.map(l => l.id));
        doc.evidence.sources[0].sha256 = "b".repeat(64);
        refuse(traceReport(doc).due.map(l => l.id));
      },
    },
    {
      id: "picture-true-to-no-source",
      category: "provenance",
      description: "Call part of a drawing true without a claim that has a source",
      expectMatch: /which has no source/,
      expectFailure: () => refuse(pictureIssues(tracedFixture(d => {
        d.visual = { view: "scene" };
        d.claims.push({ id: "guess", kind: "illustrative", text: "The cache sits beside the chip." });
        d.entities = [{ id: "chip" }, { id: "cache" }, { id: "memory" }];
        d.picture = { parts: d.entities.map(e => ({ part: e.id, shows: "Where this part really is.", claims: ["guess"] })) };
      }))),
    },
    {
      id: "unaccounted-number-in-narration",
      category: "numerical",
      description: "Insert unsupported numeric claim (99 km) in step narration",
      expectMatch: /unaccounted number/i,
      expectFailure: () => {
        const cfg = buildCleanLessonFixture();
        cfg.steps[0].narration = "A 10 solar-mass black hole has Schwarzschild radius 99 km.";
        validateEvidence(cfg);
      },
    },
    {
      id: "mixed-unit-addition",
      category: "dimensional",
      description: "Add torque (N*m) and rotational speed (rpm) in gear-pair equation",
      expectMatch: /DIMENSIONAL_MISMATCH/,
      expectFailure: () => {
        const spec = structuredClone(gearSpec);
        spec.model.equations.push({ id: "badSum", label: "Bad", unit: "N*m", expr: "inputTorqueNm + inputRpm" });
        const r = checkSpecDimensions(spec);
        if (r.ok) return;
        throw new Error(r.issues[0].code + ": " + r.issues[0].message);
      },
    },
    {
      id: "wrong-declared-output-unit",
      category: "dimensional",
      description: "Declare mechanical power output (N*m * rad/s = W) with length unit km",
      expectMatch: /UNIT_DECLARATION_MISMATCH/,
      expectFailure: () => {
        const spec = structuredClone(gearSpec);
        spec.model.equations.find(e => e.id === "mechanicalPowerW").unit = "km";
        const r = checkSpecDimensions(spec);
        if (r.ok) return;
        throw new Error(r.issues[0].code + ": " + r.issues[0].message);
      },
    },
    {
      id: "boundary-div-by-zero",
      category: "numerical",
      description: "Set driverTeeth minimum to 0 causing division by zero at boundary",
      expectMatch: /BOUNDARY_EVAL_ERROR|NON_FINITE_BOUNDARY/,
      expectFailure: () => {
        const spec = structuredClone(gearSpec);
        spec.parameters[0].min = 0;
        const r = checkSpecDimensions(spec);
        if (r.ok) return;
        throw new Error(r.issues[0].code + ": " + r.issues[0].message);
      },
    },
    {
      id: "reversed-lru-recency",
      category: "benchmark",
      description: "Reverse LRU recency order (MRU/LRU swapped)",
      expectMatch: /Benchmark mismatch order/,
      expectFailure: () => {
        runBenchmarks(benchmarkCases("lru-trace"), [{}], p => {
          const out = lruModel(p);
          return { ...out, order: [...out.order].reverse() };
        });
      },
    },
    {
      id: "same-direction-external-gear",
      category: "benchmark",
      description: "Omit minus sign on external meshing gear outputRpm",
      expectMatch: /Benchmark mismatch outputRpm/,
      expectFailure: () => {
        runBenchmarks(benchmarkCases("gear-pair"), [{}], p => {
          const out = gearModel(p);
          return { ...out, outputRpm: Math.abs(out.outputRpm) };
        });
      },
    },
    {
      id: "inverted-gear-ratio",
      category: "benchmark",
      description: "Invert gear torque ratio (N1/N2 instead of N2/N1)",
      expectMatch: /Benchmark mismatch outputTorqueNm/,
      expectFailure: () => {
        runBenchmarks(benchmarkCases("gear-pair"), [{}], p => {
          const out = gearModel(p);
          return { ...out, outputTorqueNm: Number((p.inputTorqueNm * p.driverTeeth / p.drivenTeeth).toFixed(2)) };
        });
      },
    },
    {
      id: "diameter-labeled-as-radius",
      category: "benchmark",
      description: "Report event-horizon diameter (2 * r_s) as Schwarzschild radius",
      expectMatch: /Benchmark mismatch radiusKm/,
      expectFailure: () => {
        runBenchmarks(benchmarkCases("schwarzschild"), [{}], p => ({ radiusKm: 2 * schwarzschildModel(p).radiusKm }));
      },
    },
    {
      id: "swapped-turbofan-split",
      category: "benchmark",
      description: "Swap fanPushPct and corePushPct in turbofan model",
      expectMatch: /Benchmark mismatch fanPushPct/,
      expectFailure: () => {
        runBenchmarks(benchmarkCases("turbofan-split"), [{}], p => {
          const out = turbofanModel(p);
          return { fanPushPct: out.corePushPct, corePushPct: out.fanPushPct };
        });
      },
    },
    {
      id: "missing-step-coverage",
      category: "coverage",
      description: "Drop narration coverage entry on step 0",
      expectMatch: /requires coverage/i,
      expectFailure: () => {
        const cfg = buildCleanLessonFixture();
        delete cfg.evidence.coverage[0].narration;
        validateEvidence(cfg);
      },
    },
    {
      id: "recycled-quote-in-semantic-review",
      category: "semantic",
      description: "Recycle cited excerpt verbatim as semantic review context",
      expectMatch: /Missing or repeated context/i,
      expectFailure: () => {
        const cfg = buildCleanLessonFixture();
        const m = buildCleanMeaning();
        m["radius-10/gr-ref"].context = cfg.evidence.claims[0].passages["gr-ref"];
        verifyMeaning(cfg.evidence, m);
      },
    },
    {
      id: "one-sided-dispute",
      category: "semantic",
      description: "Mark both sources of a disputed claim as supports without recording disagreement",
      expectMatch: /both sides/i,
      expectFailure: () => {
        const e = {
          claims: [{
            id: "disp", kind: "disputed", text: "Debated estimate.", sources: ["s1", "s2"],
            passages: { s1: "First study supports high value.", s2: "Second study finds lower value." },
          }],
        };
        verifyMeaning(e, {
          "disp/s1": { relation: "supports", scope: "First cohort in laboratory.", context: "Measured under cold conditions.", challenge: "Small sample size limits generality." },
          "disp/s2": { relation: "supports", scope: "Second cohort in field study.", context: "Measured under warm conditions.", challenge: "Sensor drift may bias estimate." },
        });
      },
    },
    {
      id: "tampered-signed-record",
      category: "trust",
      description: "Modify conceptual summary after Ed25519 review signing",
      expectMatch: /Invalid signature/i,
      expectFailure: () => {
        authenticate({ ...signed.record, conceptual: { summary: "Tampered post-signing." } }, signed.domain, signed.reviewers, signed.now);
      },
    },
    {
      id: "revoked-reviewer-key",
      category: "trust",
      description: "Revoke one reviewer in trust registry after signing",
      expectMatch: /Untrusted key/i,
      expectFailure: () => {
        const revoked = [{ ...signed.reviewers[0], revoked: true }, signed.reviewers[1]];
        authenticate(signed.record, signed.domain, revoked, signed.now);
      },
    },
    {
      id: "expired-source-recheck",
      category: "freshness",
      description: "Advance clock past source recheckBy date",
      expectMatch: /due for source recheck/i,
      expectFailure: () => {
        const cfg = buildCleanLessonFixture();
        requireCurrent(cfg.evidence, "2027-07-01");
      },
    },
    {
      id: "stale-spec-edit-conflict",
      category: "concurrency",
      description: "Replay edit against stale baseRevision",
      expectMatch: /revision mismatch/i,
      expectFailure: () => {
        const first = applySpecEdit(gearSpec, { baseRevision: 0, op: "update_entity", id: "pinion", label: "Driver Pinion (Updated)" });
        applySpecEdit(first.spec, { baseRevision: 0, op: "update_entity", id: "pinion", label: "Conflicting Pinion" });
      },
    },
    {
      id: "literal-multiplier-unit-bypass",
      category: "dimensional",
      description: "Attempt to bypass declared unit check by multiplying L / t by literal 1",
      expectMatch: /UNIT_DECLARATION_MISMATCH/,
      expectFailure: () => {
        const r = checkSpecDimensions({
          parameters: [
            { id: "L", unit: "m", min: 1, max: 10, step: 1, default: 2 },
            { id: "t", unit: "s", min: 1, max: 10, step: 1, default: 2 },
          ],
          model: { equations: [{ id: "bad", unit: "m", expr: "L / t * 1" }] },
        });
        if (r.ok) return;
        throw new Error(r.issues[0].code + ": " + r.issues[0].message);
      },
    },
    {
      id: "unit-scale-mismatch-ms-vs-s",
      category: "dimensional",
      description: "Add milliseconds directly to seconds without conversion",
      expectMatch: /UNIT_SCALE_MISMATCH/,
      expectFailure: () => {
        const r = checkSpecDimensions({
          parameters: [
            { id: "tMs", unit: "ms", min: 10, max: 1000, step: 10, default: 500 },
            { id: "tSec", unit: "s", min: 1, max: 10, step: 1, default: 2 },
          ],
          model: { equations: [{ id: "badSum", unit: "s", expr: "tMs + tSec" }] },
        });
        if (r.ok) return;
        throw new Error(r.issues[0].code + ": " + r.issues[0].message);
      },
    },
    {
      id: "session-history-proto-injection",
      category: "security",
      description: "Inject __proto__ key inside session undo history stepCopy delta",
      expectMatch: /Forbidden key|invalid/i,
      expectFailure: () => {
        const cfg = buildCleanLessonFixture();
        const s = createSessionState(cfg, { lessonId: "adv", htmlSha256: "f".repeat(64) });
        const crafted = JSON.parse(JSON.stringify(s));
        crafted.revision = 1;
        crafted.history.past = [{
          revision: 0,
          op: "update_step_copy",
          summary: "Inject",
          before: JSON.parse('{"stepCopy":{"__proto__":{"0":{"narration":"injected"}}}}'),
          after: { stepCopy: { 0: { narration: "ok" } } },
        }];
        validateSession(cfg, crafted);
      },
    },
    {
      id: "export-protocol-relative-and-fetch",
      category: "security",
      description: "Inject protocol-relative image and remote fetch() into offline HTML export",
      expectMatch: /EXTERNAL_NETWORK_ASSET|EXTERNAL_SCRIPT_NETWORK_CALL/,
      expectFailure: () => {
        const badHtml = cleanSpecHtml.replace("</body>", '<img src="//evil.example/p.png"><script>fetch("https://evil.example/x")</script></body>');
        const receipt = validateExportArtifact(badHtml);
        if (receipt.ok) return;
        throw new Error(receipt.errors.map(e => e.code).join(", "));
      },
    },
    {
      id: "export-escaped-win-path-and-legacy-sk",
      category: "security",
      description: "Embed JSON-escaped Windows user path and legacy sk- token in offline export",
      expectMatch: /LOCAL_PATH_LEAK|CREDENTIAL_LEAK/,
      expectFailure: () => {
        const badHtml = cleanSpecHtml.replace("</body>", `<!-- "C:\\\\Users\\\\alice\\\\repo" sk-${"z".repeat(48)} --></body>`);
        const receipt = validateExportArtifact(badHtml);
        if (receipt.ok) return;
        throw new Error(receipt.errors.map(e => e.code).join(", "));
      },
    },
  ];

  const results = [];
  const byCategory = {};
  let detected = 0;
  let escaped = 0;

  for (const d of defects) {
    let caught = false;
    let diagnostic = null;
    try {
      d.expectFailure();
    } catch (err) {
      diagnostic = err.message;
      caught = !d.expectMatch || d.expectMatch.test(diagnostic);
    }
    if (caught) detected++;
    else escaped++;
    byCategory[d.category] ??= { planted: 0, detected: 0, escaped: 0 };
    byCategory[d.category].planted++;
    if (caught) byCategory[d.category].detected++;
    else byCategory[d.category].escaped++;
    results.push({ id: d.id, category: d.category, description: d.description, detected: caught, diagnostic });
  }

  return {
    schema: ADVERSARIAL_SCHEMA,
    cleanChecks: baselineResults.length,
    falsePositives,
    baselineResults,
    totalPlanted: defects.length,
    detected,
    escaped,
    detectionRate: defects.length ? Number((detected / defects.length).toFixed(4)) : 1,
    byCategory,
    results,
  };
}
