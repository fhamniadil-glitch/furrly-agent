// A read-only inventory for a human checking a specific artifact. Never
// import a submitted model or embed its scripts, audio or source files.
import { readFileSync } from "node:fs";
import { extractStudioConfigFromHtml } from "../contracts/embedded.mjs";
import { checkLesson } from "../validation/evidence-check.mjs";
import { normalizeSource, requireCurrent, sourceReport, verifySources } from "../evidence/source-proof.mjs";
import { stepCopy } from "../evidence/validate.mjs";
import { reviewerCoverage } from "./attestation.mjs";
import { benchmarkCases, benchmarkStatus } from "./benchmarks.mjs";
import { checkConceptualNotes } from "./review-record.mjs";
import { reviewStatus } from "./status.mjs";

export function reviewPacket(bytes, { reviewBytes, sourcesDir, checkedAt = new Date().toISOString() } = {}) {
  const config = extractStudioConfigFromHtml(bytes.toString("utf8"));
  checkLesson(config);
  const { evidence, sceneId, title, steps } = config;
  if (evidence.version !== 2 || !sceneId) throw Error("Use a complete Evidence V2 lesson with a scene ID.");
  const domain = evidence.domain ?? "general";
  const review = reviewStatus(bytes, reviewBytes);
  const bench = benchmarkStatus(domain);
  const available = reviewerCoverage(domain, undefined, checkedAt);
  const today = checkedAt.slice(0, 10);
  const reports = sourceReport(evidence, sourcesDir);
  const sources = evidence.sources.map((s, i) => ({
    id: s.id, title: s.title, location: s.location, url: s.url, revision: s.revision,
    accessed: s.accessed, recheckBy: s.recheckBy, due: Boolean(s.url && s.recheckBy <= today),
    sha256: s.sha256, report: reports[i],
  }));
  const claims = evidence.claims.map(({id, text, basis, kind, steps, sources, passages, when, variant, checks}) =>
    ({ id, text, basis, kind, steps, sources: sources ?? [], passages: passages ?? {}, when: when ?? "always", variant, checks }));
  const lines = steps.map((step, i) => Object.entries(stepCopy(step)).map(([field, text]) =>
    ({ field, text, claims: evidence.coverage[i][field] })));
  const cases = evidence.cases.map(({id, step, claim, variant, time, basis, accepted, checks, params}) =>
    ({ id, step, claim, variant, time, basis, accepted, checks, params }));
  const benchmark = bench && { ...bench, cases: benchmarkCases(domain) };
  return {
    version: 1, sceneId, title, domain, checkedAt, review, available, benchmark,
    sources, claims, lines, cases, limits: evidence.limits,
  };
}

export function emptyNotes(packet) {
  const { sceneId, review, benchmark, claims, lines, cases } = packet;
  return {
    type: "visualize-conceptual-notes-v1", sceneId, htmlSha256: review.sha256,
    benchmarkDigest: benchmark?.digest ?? null,
    conceptual: {
      claimChecks: Object.fromEntries(claims.map(c => [c.id, { verdict: "", reason: "",
        citations: Object.fromEntries(c.sources.map(id => [id, ""])) }])),
      meaning: Object.fromEntries(claims.flatMap(c => c.sources.map(id =>
        [c.id + "/" + id, { relation: "", scope: "", context: "", challenge: "" }]))),
      stepChecks: lines.map(() => ""),
      caseChecks: Object.fromEntries(cases.map(t => [t.id, ""])),
    },
  };
}

// Shared with the offline page. Accept partial notes only for exactly this
// HTML and benchmark revision. Never import an approval, key or signature.
export function checkNoteShape(template, notes) {
  const visit = (spec, value) => {
    if (spec === "") {
      if (typeof value !== "string" || value.length > 4000) throw Error("Invalid or oversized review note.");
    } else if (!spec || typeof spec !== "object") {
      if (spec !== value) throw Error("Use notes from the same lesson and benchmark revision.");
    } else {
      if (!value || typeof value !== "object" || Array.isArray(spec) !== Array.isArray(value) ||
          Object.keys(spec).length !== Object.keys(value).length) throw Error("Review note fields do not match.");
      for (const name of Object.keys(spec)) {
        if (!Object.hasOwn(value, name)) throw Error("Missing review note field.");
        visit(spec[name], value[name]);
      }
    }
  };
  visit(template, notes);
  for (const { verdict } of Object.values(notes.conceptual.claimChecks)) {
    if (!["", "qualified", "supported", "blocked"].includes(verdict)) throw Error("Invalid verdict.");
  }
  for (const { relation } of Object.values(notes.conceptual.meaning)) {
    if (!["", "supports", "limited", "disagrees", "insufficient"].includes(relation)) {
      throw Error("Invalid evidence relationship.");
    }
  }
}

export function checkPacketNotes(bytes, notes, sourcesDir) {
  const packet = reviewPacket(bytes);
  checkNoteShape(emptyNotes(packet), notes);
  const config = extractStudioConfigFromHtml(bytes.toString("utf8"));
  requireCurrent(config.evidence);
  const matches = verifySources(config.evidence, sourcesDir);
  checkConceptualNotes(config, notes.conceptual);
  return {
    htmlSha256: packet.review.sha256, benchmarkDigest: packet.benchmark?.digest ?? null,
    matchedPassages: matches.length, claims: packet.claims.length, steps: packet.lines.length, cases: packet.cases.length,
    scope: "Unsigned conceptual notes and source pins checked. Independent review and signatures still required.",
  };
}

export function renderPacket(packet) {
  const read = (name, encoding = "utf8") => readFileSync(new URL(name, import.meta.url), encoding);
  const data = JSON.stringify({ packet, template: emptyNotes(packet) }).replaceAll("<", "\\u003c");
  const fonts = ["Manrope", "IBMPlexMono"].map(name =>
    "/* " + read("../render/fonts/" + name + "-OFL.txt") + " */").join("\n");
  return read("packet.html")
    .replace("/* FONTS */", () => fonts)
    .replace("SANS_WOFF2", () => read("../render/fonts/manrope-latin.woff2", "base64"))
    .replace("MONO_WOFF2", () => read("../render/fonts/ibm-plex-mono-latin-500.woff2", "base64"))
    .replace("/* LOGIC */", () => checkNoteShape.toString() + "\nconst normalizeSource = " + normalizeSource.toString() + ";")
    .replace("/* PACKET */", () => data);
}
