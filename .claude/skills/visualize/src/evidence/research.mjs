// The gate before a build: credible sources, an origin for every number, a note on what the
// picture simplifies, quotations found in their saved source, and no line that is due for a
// check against its evidence. Anything that only needs another look is a warning.
import { citationIssue, classifySource } from "./credibility.mjs";
import { numberIssues } from "./numbers.mjs";
import { drawingMark, pictureIssues, pictureWarnings } from "./picture.mjs";
import { quotationIssues } from "./source-proof.mjs";
import { traceReport, usesIssues } from "./trace.mjs";

export { readDrawing } from "./picture.mjs";

const filled = (v, n) => typeof v === "string" && v.trim().length >= n;
const some = lines => lines.slice(0, 12).map(l => l.id).join(", ") + (lines.length > 12 ? ` and ${lines.length - 12} more` : "");
const NEEDS_SOURCE = new Set(["sourced", "observed", "disputed"]);

/**
 * Check the research before any model or scene exists. Takes an evidence.json
 * record, finished or draft, or a visualize.spec/1 document. Once there is a model,
 * every number in it needs an origin. Once there are lines, each must have been read
 * against its evidence as it stands now. A Studio build passes its model text and steps.
 * `page` holds its variants, controls and telemetry. `scene` is the source of the drawing, or
 * any text that changes when the drawing does. `snapshots` is the folder of saved sources.
 */
export function researchReport(doc, { model, steps, page, scene, snapshots, building = false } = {}) {
  const record = doc?.evidence ?? doc ?? {};
  const claims = doc?.claims ?? record.claims ?? [];
  const list = record.sources ?? [];
  const problems = [];
  const sources = new Map();
  for (const s of list) {
    if (typeof s?.id !== "string" || (s.url !== undefined && !URL.canParse(s.url))) problems.push("A source needs an id and a valid address.");
    else sources.set(s.id, s);
  }
  for (const c of claims) {
    const refs = c.sources ?? [];
    for (const id of refs) if (!sources.has(id)) problems.push(`${c.id} cites ${id}, which is not in the source list.`);
    if (NEEDS_SOURCE.has(c.kind) && !refs.length) problems.push(`${c.id} is ${c.kind} but cites nothing.`);
    for (const id of refs) if (sources.has(id) && !filled(c.passages?.[id], 8)) problems.push(`${c.id} needs the passage from ${id} that supports it.`);
    const issue = citationIssue(c, sources);
    if (issue) problems.push(issue);
  }
  const rows = [...sources.values()].map(s => ({ id: s.id, title: s.title ?? s.id, ...classifySource(s),
    claims: claims.filter(c => c.sources?.includes(s.id)).map(c => c.id) }));
  const supported = claims.filter(c => NEEDS_SOURCE.has(c.kind) && c.sources?.length).length;
  // Pure arithmetic or an invented example can stand alone, but only when the author says so.
  const alone = doc?.selfContained;
  if (alone !== undefined && !filled(alone, 20)) problems.push("selfContained must say why this lesson needs no outside source.");
  else if (alone && supported) problems.push("Remove selfContained. This lesson makes claims from sources.");
  else if (!claims.length) problems.push("List the claims this lesson will make, each with its source.");
  else if (!alone && !rows.some(r => r.status === "credible" && r.claims.length)) {
    problems.push("Cite at least one credible source, or explain in selfContained why the lesson needs none.");
  }
  const spec = doc?.schema === "visualize.spec/1";
  // A finished record from before picture notes only gets a reminder. New ones start with an empty note.
  const older = !spec && !building && doc?.picture === undefined;
  const picture = pictureIssues(doc);
  if (!older) problems.push(...picture);
  const warnings = older ? picture : [];
  if (!older) (building ? problems : warnings).push(...pictureWarnings(doc, scene));
  if (spec || model !== undefined) problems.push(...numberIssues(doc, { model }));
  problems.push(...usesIssues(doc));
  // A draft may be looked over before its sources are saved. A finished page may not.
  (building ? problems : warnings).push(...quotationIssues(doc, snapshots));
  // A spec without an evidence record cites nothing. Its lines rest on its own model.
  const trace = (spec ? doc.evidence : steps) ? traceReport(doc, { model, steps, page }) : null;
  if (trace?.due.length) {
    // A lesson that cites nothing rests on its own model, which its tests and cases check.
    (list.length ? problems : warnings).push(`${trace.due.length} ${trace.due.length === 1 ? "line is" : "lines are"} due for a check against the evidence: ${some(trace.due)}. Use evidence-sources.mjs --recheck.`);
  }
  if (trace?.reworded.length) warnings.push(`Reworded since ${trace.reworded.length === 1 ? "it was" : "they were"} last read against the evidence: ${some(trace.reworded)}. Use evidence-sources.mjs --recheck.`);
  return { ready: problems.length === 0, problems: [...new Set(problems)], warnings, sources: rows, trace, ...(scene ? { drawing: drawingMark(scene) } : {}) };
}

/** Stop a build until the research is done. A preview may go ahead and must be labelled as one. */
export function requireResearch(doc, { preview = false, ...work } = {}) {
  const report = researchReport(doc, { ...work, building: true });
  if (!report.ready && !preview) {
    throw new Error("Finish the research before building.\n" + report.problems.map(p => "  - " + p).join("\n")
      + "\nSee references/evidence.md. Use --preview to look at an unsourced draft.");
  }
  return report;
}
