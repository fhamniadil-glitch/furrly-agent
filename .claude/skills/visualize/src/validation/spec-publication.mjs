// Publication is stronger than a technical export check. Use the trusted
// compiler and local registry, never code or a key supplied by the page.
import { compileSpecToStudio } from "../spec/compile.mjs";
import { registry, fingerprint } from "../review/attestation.mjs";
import { inspectReview } from "../review/status.mjs";
import { validateExportArtifact } from "./export-gate.mjs";

const login = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;
const SPEC_MARK = "globalThis.STUDIO_SPEC = ";
function identity(id) {
  return typeof id === "string" ? id.normalize("NFKC").trim().toLowerCase() : "";
}

// Who signed, compared with who submits. Applies to every published lesson.
// The registry is the only link between a key and a GitHub account, so an
// entry without a login cannot vouch for anyone's independence.
export function reviewerConflicts(approved, author) {
  const conflicts = [];
  const fail = (code,message) => conflicts.push({code,message});
  const entries = registry();
  const keys = new Set((approved ?? []).map(signer => signer.keyId));
  const signers = entries.filter(owner => keys.has(fingerprint(owner.publicKey)));
  if (!keys.size || signers.length !== keys.size) fail("REGISTRY_CHANGED","Refresh the trusted reviewer registry.");
  // Follow a person across every key they registered, by ID and by login.
  const people = signers.map(signer => {
    const rows = entries.filter(row => identity(row.id) === identity(signer.id) ||
      (identity(signer.github) && identity(row.github) === identity(signer.github)));
    return { signer, names: new Set(rows.flatMap(row => [identity(row.id), identity(row.github)]).filter(Boolean)) };
  });
  if (signers.some(owner => !login.test(identity(owner.github))) ||
      people.some((a,i) => people.some((b,j) => i < j && [...a.names].some(name => b.names.has(name))))) {
    fail("REVIEWER_IDENTITY","Register a distinct GitHub login for each reviewer.");
  }
  if (!identity(author) || people.some(({names}) => names.has(identity(author)))) {
    fail("AUTHOR_REVIEW","The submitting author cannot sign either review.");
  }
  return conflicts;
}

// Commons accepts an unsigned record because a maintainer reviews the pull
// request. It still needs the strict rebuild, and it is never releaseApproved.
export function validateSpecPublication(input, { spec, recordBytes, author, signatures = "required" } = {}) {
  const bytes = Buffer.from(input);
  const receipt = validateExportArtifact(bytes);
  const { summary: review, proof } = inspectReview(bytes, recordBytes);
  const errors = [...receipt.errors];
  const fail = (code,message) => errors.push({code,message});
  if (receipt.kind !== "spec-studio") fail("SPEC_REQUIRED","Publication requires a declarative spec page.");
  const unsigned = signatures === "optional" && review.status === "unsigned";
  if (!review.authenticated && !unsigned) fail("REVIEW_REQUIRED",proof.diagnostic ?? review.why);
  else {
    const signedAuthor = JSON.parse(recordBytes.toString("utf8")).publicationAuthor;
    if (typeof signedAuthor !== "string" || !login.test(signedAuthor) ||
        (author !== undefined && identity(author) !== identity(signedAuthor))) {
      fail("AUTHOR_MISMATCH","The signed publicationAuthor must match the submitting GitHub login.");
    } else if (proof.approved.length) {
      errors.push(...reviewerConflicts(proof.approved, signedAuthor));
    }
  }
  // Reject even a signed preview with edited badges. Only the locally rebuilt
  // artifact is an acceptable publication candidate.
  if (!errors.length) {
    try {
      const expected = Buffer.from(compileSpecToStudio(spec,{strictVisual:true}));
      if (!expected.equals(bytes)) fail("STRICT_REBUILD_MISMATCH","HTML differs from the exact strict build.");
    } catch (err) {
      // Rebuilding runs only trusted code, so a scene file from an author cannot be part of it yet.
      if (/has a custom scene/.test(err.message)) fail("CUSTOM_SCENE","A lesson written as data with its own scene file cannot be published to the gallery yet. Use a built-in view, or build it with new-studio.mjs.");
      else fail("STRICT_REBUILD_FAILED","Strict build failed. " + err.message);
    }
  }
  const ok = errors.length === 0;
  return {
    ...receipt, ok, releaseApproved:ok && review.authenticated, review, errors,
    warnings:receipt.warnings.filter(w => !ok || !review.authenticated || w.code !== "HUMAN_REVIEW_PENDING"),
  };
}

// Commons receives the standalone page. Its original spec is embedded as
// JSON, and the exact byte comparison above also verifies the surrounding HTML.
export function verifyCommonsSpec(bytes, recordBytes, author) {
  const html = bytes.toString("utf8");
  const start = html.indexOf(SPEC_MARK);
  const line = start < 0 ? "" : html.slice(start + SPEC_MARK.length, html.indexOf("\n", start)).trimEnd();
  if (!line.endsWith(";") || !author) throw Error("Missing embedded spec or Commons author.");
  let spec;
  try { spec = JSON.parse(line.slice(0, -1)); } catch { throw Error("The embedded spec is not valid JSON."); }
  const receipt = validateSpecPublication(bytes,{spec,recordBytes,author,signatures:"optional"});
  if (!receipt.ok) throw Error(receipt.errors.map(e => e.message).join(" "));
  return receipt;
}
