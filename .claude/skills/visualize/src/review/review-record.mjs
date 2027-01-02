import { verifyMeaning } from "../evidence/meaning.mjs";
import { authenticate } from "./attestation.mjs";
import { benchmarkStatus } from "./benchmarks.mjs";
import { requireCurrent } from "../evidence/source-proof.mjs";
import { createHash } from "node:crypto";
import { extractStudioConfigFromHtml } from "../contracts/embedded.mjs";
import { checkLesson } from "../validation/evidence-check.mjs";

export const EXPECTED_SHOTS = Object.freeze([
  "step0-light.png", "step0-dark.png", "mid-focus.png", "final-step.png",
]);

const hash = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const complete = value => typeof value === "string" && value.trim() && !value.trim().startsWith("<");

// Portable checks for both the full verifier and the static catalogue.
// These records are self-reported. Only the local verifier has the raw model,
// browser stamp and screenshots to independently recompute their digests.
export function checkReviewRecord(bytes, review) {
  if (!review || review.htmlSha256 !== createHash("sha256").update(bytes).digest("hex")) {
    throw new Error("review outdated or missing final HTML digest");
  }
  const config = extractStudioConfigFromHtml(bytes.toString("utf8"));
  checkLesson(config);
  requireCurrent(config.evidence);
  if (!config.sceneId || review.sceneId !== config.sceneId || review.reviewer !== "independent" ||
      !Number.isInteger(review.round) || review.round < 1) throw new Error("missing review identity, scene or round");
  if (!hash(review.modelSha256) || EXPECTED_SHOTS.some(name => !hash(review.shotSha256s?.[name]))) {
    throw new Error("missing model or screenshot digests");
  }
  for (const name of ["conceptual", "visual"]) {
    const r = review[name];
    if (r?.status !== "pass" || !complete(r.summary) || !Array.isArray(r.blockers) || r.blockers.length ||
        (r.findings !== undefined && (!Array.isArray(r.findings) || r.findings.length)) ||
        (r.nits !== undefined && !Array.isArray(r.nits))) throw new Error(name + " review incomplete or blocked");
  }
  checkConceptualNotes(config, review.conceptual);
  const domain = config.evidence.domain ?? "general";
  const benchmark = benchmarkStatus(domain);
  if (benchmark && review.benchmarkDigest !== benchmark.digest) throw Error("Benchmark revision mismatch");
  return {...authenticate(review, domain), benchmark};
}

// Validate the same fields in an unsigned work-in-progress and a formal review.
// A complete set of notes confers no approval.
export function checkConceptualNotes(config, conceptual) {
  const notes = conceptual.claimChecks;
  const reviewNote = note => complete(note) && note.trim().length >= 12 && !/^(todo|tbd|placeholder|pending)\b/i.test(note.trim());
  const seenNotes = new Set();
  for (const { id, kind, sources = [] } of config.evidence.claims) {
    const note = notes?.[id];
    const expected = ["unknown","disputed","estimated","analogy","illustrative"].includes(kind) ? "qualified" : "supported";
    if (!Object.hasOwn(notes ?? {}, id) || note?.verdict !== expected || !reviewNote(note.reason) ||
        seenNotes.has(note.reason.trim())) throw new Error("missing or incomplete claim review for " + id);
    seenNotes.add(note.reason.trim());
    for (const source of sources) {
      if (!reviewNote(note.citations?.[source])) throw new Error("missing citation review for " + id + " / " + source);
    }
  }
  const steps = conceptual.stepChecks;
  if (!Array.isArray(steps) || steps.length !== config.steps.length || !steps.every(reviewNote) ||
      new Set(steps.map(s => s.trim())).size !== steps.length) {
    throw new Error("Review the narration, labels, units and omissions on every step");
  }
  for (const t of config.evidence.cases) {
    if (!reviewNote(conceptual.caseChecks?.[t.id])) throw new Error("missing independent reference calculation for " + t.id);
  }
  verifyMeaning(config.evidence, conceptual.meaning);
}
