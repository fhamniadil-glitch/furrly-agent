import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sourceIdentity } from "./credibility.mjs";

export const normalizeSource = text => text.normalize("NFC").replace(/\s+/gu, " ").trim();
export const sourceHash = text => createHash("sha256").update(normalizeSource(text)).digest("hex");

export function requireCurrent(e, today = new Date().toISOString().slice(0, 10)) {
  if (e?.version !== 2 || e.draft) throw new Error("Complete evidence version 2 for final review and publication.");
  for (const s of e.sources) {
    if (s.url && (!s.recheckBy || s.recheckBy <= today)) throw Object.assign(new Error(s.id + " is due for source recheck. Reopen the original and review affected claims."), {reviewCode:"source_due"});
  }
}

// The same words, whatever marks a page or a PDF put around them.
const loose = text => text.toLowerCase().replace(/[‘’‛′']/g, "").replace(/[“”„″"]/g, "").replace(/[-‐-―−]\s?/g, "").replace(/\s+/g, " ");

// Only explicitly provided plain text. Never follow a URL or file path from a lesson.
export function sourceReport(evidence, dir) {
  return (evidence.sources ?? []).map(s => {
    if (!/^[a-z][a-z0-9-]{0,79}$/.test(s.id)) throw new Error("Invalid source ID");
    const claims = (evidence.claims ?? []).filter(c => c.sources?.includes(s.id));
    // A number quotes its source too. A built page lists numbers in order, a lesson file by name.
    const quoted = Object.entries(evidence.numbers ?? {}).filter(([, n]) => n?.source === s.id);
    const row = { id: s.id, claims: claims.map(c => c.id), matches: [], missing: [], near: [], status: "unchecked" };
    if (!dir) return row;
    const file = join(dir, s.id + ".txt");
    let body;
    try {
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error("Invalid snapshot");
      body = normalizeSource(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(file)));
    } catch { return { ...row, status: "unavailable" }; }
    row.sha256 = sourceHash(body);
    const miss = (id, quote) => {
      row.missing.push(id);
      if (quote && loose(body).includes(loose(quote))) row.near.push(id);
    };
    for (const c of claims) {
      const quote = normalizeSource(c.passages?.[s.id] ?? "");
      const offset = body.indexOf(quote);
      if (!quote || offset < 0) miss(c.id, quote);
      else row.matches.push({ claim: c.id, source: s.id, sha256: row.sha256, offset });
    }
    for (const [key, n] of quoted) {
      const quote = normalizeSource(n.passage ?? "");
      if (!quote || !body.includes(quote)) miss("number " + (n.label ?? key), quote);
    }
    row.status = !body || s.sha256 !== row.sha256 ? "changed" : row.missing.length ? "absent" : "matched";
    return row;
  });
}

export function verifySources(evidence, dir) {
  if (!dir && evidence.sources?.length) throw new Error("Provide --sources with a text snapshot per source ID");
  const rows = sourceReport(evidence, dir);
  const errors = [];
  for (const row of rows) {
    if (row.status === "unavailable") errors.push(row.id + " snapshot unavailable (expected UTF-8 text up to 16 MiB)");
    if (row.status === "changed") errors.push(row.id + " source changed. Inspect affected claims before repinning. Current SHA-256 " + row.sha256);
    for (const id of row.missing) errors.push(id + " passage absent from " + row.id + (row.near.includes(id) ? ": only its quotation marks, hyphens or capitals differ. Copy it exactly from the saved text" : ""));
  }
  if (errors.length) throw new Error(errors.join("\n"));
  return rows.flatMap(row => row.matches);
}

// One shape for a record on its own and for a spec that holds one.
const quoting = doc => ({ ...(doc?.evidence ?? doc ?? {}), claims: doc?.claims ?? doc?.evidence?.claims ?? [], numbers: doc?.numbers ?? {} });

// Stands for one source and every quotation taken from it, as they were when the saved text was read.
function quotationMark(record, s) {
  const quoted = [...record.claims.filter(c => c.sources?.includes(s.id)).map(c => [c.id, c.passages?.[s.id] ?? null]),
    ...Object.entries(record.numbers).filter(([, n]) => n?.source === s.id).map(([key, n]) => ["number " + key, n.passage ?? null])].sort(([a], [b]) => a < b ? -1 : 1);
  return createHash("sha256").update(JSON.stringify([sourceIdentity(s), quoted])).digest("hex").slice(0, 12);
}

/**
 * Sources whose quotations nobody has found in the saved text as they stand now. The texts
 * are not published, so a check is recorded on its source and only counts for exactly these
 * quotations. Where the saved text is at hand it is read again.
 */
export function quotationIssues(doc, dir) {
  const record = quoting(doc);
  const issues = record.sources?.filter(s => s?.verified !== quotationMark(record, s)).map(s =>
    `The quotations from ${s.id} have not been compared with its saved text as they stand now. Save the original as ${s.id}.txt and run evidence-sources.mjs --ready with --sources.`) ?? [];
  if (dir) for (const row of sourceReport(record, dir)) {
    if (row.status === "changed") issues.push(`The saved text of ${row.id} is not the one this lesson cites. Read it again before changing its sha256.`);
    for (const id of row.missing) issues.push(`${id} quotes ${row.id}, but its saved text does not say that.`);
  }
  return issues;
}

/** Find every quotation in the saved texts, then record that on each source. Throws if one is missing. */
export function markQuotations(doc, dir) {
  const record = quoting(doc);
  verifySources(record, dir);
  for (const s of record.sources ?? []) s.verified = quotationMark(record, s);
  return doc;
}
