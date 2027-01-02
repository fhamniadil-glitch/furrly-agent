// Portable, fail-closed projection of the existing verifier. No model execution.
// Only the full local review command can check raw screenshots and source files.
import { createHash } from "node:crypto";
import { checkReviewRecord } from "./review-record.mjs";

const reasons = {
  missing: ["No review", "No review record accompanies this file."],
  malformed: ["Unreadable review", "The review record could not be read."],
  unbound: ["No file digest", "The record lacks a valid SHA-256 digest for the HTML."],
  changed: ["Review outdated", "The review covers a different version of this lesson."],
  expired: ["Review expired", "A signature or reviewer registration is outside its validity period."],
  revoked: ["Reviewer revoked", "A signing key was revoked."],
  source_due: ["Sources due", "At least one cited source needs a new check."],
  invalid: ["Review invalid", "The record failed the evidence, benchmark or signature checks."],
  unsigned: ["Not expert verified", "The review record matches this file. Two registered reviewers have not signed it."],
  authenticated: ["Expert verified", "Two registered reviewers signed a matching review of this file."],
};

// A community lesson reaches main only when a maintainer reviews and merges it,
// so that merge is the approval. Signatures are optional and earn the stronger
// label. Use this for lessons already on main, never for an open submission.
// Returns null when the record does not cover these exact bytes.
export function communityReview(review) {
  if (review.integrity !== "matched") return null;
  const merged = "A maintainer reviewed this lesson before publishing it.";
  const [label, why] = {
    authenticated: ["expert verified", merged + " " + reasons.authenticated[1]],
    unsigned: ["reviewed by maintainer", merged],
    expired: ["reviewed by maintainer", merged + " Its expert signatures have expired."],
    revoked: ["reviewed by maintainer", merged + " An expert signature was withdrawn."],
    source_due: ["sources due", merged + " " + reasons.source_due[1]],
  }[review.status] ?? ["review needs a recheck", "The checks behind this review have changed since it was published."];
  return { ...review, label: "Community · " + label, why };
}

export function reviewStatus(bytes, recordBytes) {
  return inspectReview(bytes, recordBytes).summary;
}

// Keep the full verifier result available to local gallery maintainers only.
export function inspectReview(bytes, recordBytes) {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  function result(status, integrity, proof = {}) {
    const [label, why] = reasons[status];
    const authenticated = status === "authenticated";
    const summary = { status, label, why, sha256, integrity, authenticated, reviewed: authenticated,
      signers: proof.approved?.length ?? 0, benchmarkEndorsed: proof.benchmark?.endorsed ?? null };
    return { summary, proof };
  }
  if (recordBytes == null) return result("missing", "missing");
  let review;
  try { review = JSON.parse(recordBytes.toString("utf8")); }
  catch { return result("malformed", "unknown"); }
  if (!review || typeof review !== "object" || Array.isArray(review)) return result("malformed", "unknown");
  if (typeof review.htmlSha256 !== "string" || !/^[a-f0-9]{64}$/.test(review.htmlSha256 ?? "")) return result("unbound", "missing");
  if (review.htmlSha256 !== sha256) return result("changed", "changed");
  try {
    const proof = checkReviewRecord(bytes, review);
    return result(proof.authenticated ? "authenticated" : "unsigned", "matched", proof);
  } catch (err) {
    const status = ["expired", "revoked", "source_due"].includes(err?.reviewCode) ? err.reviewCode : "invalid";
    const failure = result(status, "matched");
    // Only local intake diagnostics need the underlying verifier message.
    failure.proof.diagnostic = err.message;
    return failure;
  }
}
