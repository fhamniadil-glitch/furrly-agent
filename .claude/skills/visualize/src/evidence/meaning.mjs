// A reviewer must specify the relationship of the original to the precise
// statement. A qualified example cannot silently become a universal assertion.
export function semanticChecks(e) {
  return Object.fromEntries(e.claims.flatMap(c => (c.sources ?? []).map(id => [c.id+"/"+id, {
    relation:"<supports|limited|disagrees|insufficient>", scope:"<subject, conditions and units in the original>",
    context:"<interpretation in surrounding paragraphs, with exceptions>",
    challenge:"<plausible counterinterpretation or boundary and why it matters>",
  }])));
}
export function verifyMeaning(e, checks) {
  const required = Object.keys(semanticChecks(e));
  if (Object.keys(checks ?? {}).length !== required.length) throw Error("Incomplete semantic review");
  const canonical = value => String(value ?? "").normalize("NFKC").trim().toLowerCase()
    .replace(/\s+/gu, " ").replace(/[.!?]+$/, "");
  const seen = new Set();
  for (const c of e.claims) {
    const outcomes = new Set();
    for (const id of c.sources ?? []) {
      const pair = c.id+"/"+id, r = checks?.[pair];
      const allowed = ["sourced","observed"].includes(c.kind) ? ["supports"] :
        c.kind === "disputed" ? ["supports","disagrees"] : ["supports","limited"];
      if (!allowed.includes(r?.relation)) throw Error("Insufficient semantic support for " + pair);
      for (const key of ["scope","context","challenge"]) {
        const note = r[key];
        const value = canonical(note);
        if (typeof note !== "string" || value.length < 15 || /^(?:<|(?:tbd|todo|pending|placeholder)\b)/.test(value) ||
            value === canonical(c.passages[id]) || value === canonical(c.text) || seen.has(value)) {
          throw Error("Missing or repeated " + key + " for " + pair);
        }
        seen.add(value);
      }
      outcomes.add(r.relation);
    }
    if (c.kind === "disputed" && outcomes.size !== 2) throw Error("Explain both sides of " + c.id);
  }
}
