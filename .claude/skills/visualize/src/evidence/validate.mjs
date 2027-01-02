import { canonicalHost, citationIssue } from "./credibility.mjs";
import { shortened } from "./figures.mjs";

// Plain data only. A claim can cite a publication or a local artifact without
// embedding that artifact or contacting any service when opening the lesson.
export const kinds = ["sourced", "observed", "derived", "simulated", "estimated",
  "illustrative", "analogy", "disputed", "unknown"];

const text = v => typeof v === "string" && v.trim().length > 0;
const list = v => Array.isArray(v) && v.length > 0;
const validId = id => text(id) && /^[a-z][a-z0-9-]{0,79}$/.test(id);
function check(ok, problem) {
  if (!ok) throw new Error("Evidence: " + problem);
}

function checkRule(rule, id) {
  check(text(rule?.field) && /^[A-Za-z_]\w*$/.test(rule.field), id + " needs a model field");
  const { eq, min, max } = rule;
  const equal = typeof eq === "boolean" || text(eq) || Number.isFinite(eq);
  const bounds = (min !== undefined || max !== undefined)
    && (min === undefined || Number.isFinite(min))
    && (max === undefined || Number.isFinite(max))
    && !(min > max);
  check(equal ? min === undefined && max === undefined : eq === undefined && bounds,
    id + " needs eq or finite min/max bounds");
  check(Object.keys(rule).every(k => ["field","eq","min","max"].includes(k)), id + " has an unknown comparison");
}

export function validateEvidence(config) {
  const { evidence: e, steps, variants = [] } = config;
  check([1, 2].includes(e?.version), "expected evidence version 1 or 2. Complete evidence.json before review.");
  check(e.draft === undefined || e.draft === false, "remove draft only after completing evidence.json");
  check(list(steps) && list(e.claims) && list(e.limits) && e.limits.every(text),
    "provide claims and plain-language model limits");
  check(Array.isArray(e.sources), "sources must be an array");
  const sources = new Map(), ids = new Set(), covered = new Set(), success = new Set();
  for (const s of e.sources) {
    check(validId(s?.id) && !sources.has(s.id), "invalid or duplicate source ID");
    check(text(s.title) && text(s.location), s.id + " needs a title and exact location");
    if (s.url !== undefined) {
      check(text(s.url) && /^https?:\/\//.test(s.url) && URL.canParse(s.url)
        && !new URL(s.url).username && !new URL(s.url).password, s.id + " needs an HTTP(S) URL without credentials");
      check(text(s.accessed) && /^\d{4}-\d\d-\d\d$/.test(s.accessed) && Number.isFinite(Date.parse(s.accessed))
        && new Date(s.accessed).toISOString().startsWith(s.accessed), s.id + " needs an access date YYYY-MM-DD");
    } else check(text(s.revision), s.id + " needs a local revision or URL");
    sources.set(s.id, s);
  }
  const names = new Set(variants.map(v => v.name));
  for (const c of e.claims) {
    check(validId(c?.id) && !ids.has(c.id), "invalid or duplicate claim ID");
    ids.add(c.id);
    check(kinds.includes(c.kind) && text(c.text) && text(c.basis), c.id + " needs a kind, statement and basis");
    check(list(c.steps) && c.steps.every(i => Number.isInteger(i) && i >= 0 && i < steps.length),
      c.id + " has missing or invalid zero-based steps");
    const refs = c.sources ?? [];
    check(Array.isArray(refs) && refs.every(id => sources.has(id)), c.id + " references an unknown source");
    if (["sourced","observed"].includes(c.kind)) check(refs.length, c.id + " needs a reference");
    if (c.kind === "disputed") {
      check(new Set(refs.map(id => sources.get(id).url || sources.get(id).revision)).size >= 2,
        c.id + " needs two distinct references for a dispute");
    }
    const when = c.when ?? "always";
    check(["always","success","preset"].includes(when), c.id + " has invalid scope");
    if (c.variant !== undefined) check(names.has(c.variant) && when === "preset", c.id + " needs a known preset");
    if (when !== "always" || c.checks !== undefined) {
      check(list(c.checks), c.id + " needs checks");
      for (const r of c.checks) checkRule(r, c.id);
    }
    for (const i of c.steps) {
      covered.add(i);
      if (when === "success") {
        check(steps[i].tryOut, c.id + " needs a challenge on step " + i);
        success.add(i);
      }
    }
  }
  steps.forEach((s, i) => {
    check(covered.has(i), "step " + i + " has no claims");
    check(!s.tryOut || success.has(i), "step " + i + " needs an independent success claim with checks");
    check(!s.variant || names.has(s.variant), "unknown entry variant at step " + i);
  });
  if (e.version === 2) validateRecord(config, sources, names);
  return e;
}

// The same inventory drives validation and the independent review brief.
export function stepCopy(step) {
  const fields = { title: step.title, narration: step.narration };
  for (const [name, line] of Object.entries(step.narrationByVariant ?? {})) fields["variant." + name] = line;
  for (const [i, label] of (step.callouts ?? []).entries()) fields["callout." + i] = label.label;
  if (step.tryOut) Object.assign(fields, { prompt: step.tryOut.prompt, success: step.tryOut.successText });
  return fields;
}

const date = s => text(s) && /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString().startsWith(s);
const exactKeys = (obj, keys) => obj && typeof obj === "object" && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
const canonical = s => {
  if (!s.url) return "local:" + s.sha256;
  const u = new URL(s.url);
  return canonicalHost(u.hostname) + u.pathname.replace(/\/+$/, "");
};

export function onGrid(c, value) {
  if (!Number.isFinite(value)) return false;
  if (c.values) return c.values.includes(value);
  const tick = (value - c.min) / c.step;
  return value >= c.min && value <= c.max && Math.abs(tick - Math.round(tick)) < 1e-7;
}

function validateRecord({ evidence: e, steps, controls = [] }, sources, names) {
  const claims = new Map(e.claims.map(c => [c.id, c]));
  const today = new Date().toISOString().slice(0, 10);
  for (const s of sources.values()) {
    check(text(s.sha256) && /^[0-9a-f]{64}$/.test(s.sha256), s.id + " needs a source snapshot SHA-256");
    if (s.url) {
      check(s.url.startsWith("https://"), s.id + " requires HTTPS");
      check(s.accessed <= today && date(s.recheckBy) && s.recheckBy > s.accessed,
        s.id + " needs a valid access date and later recheckBy date");
    }
    check(e.claims.some(c => c.sources?.includes(s.id)) || Object.values(e.numbers ?? {}).some(n => n?.source === s.id), s.id + " is unused");
  }
  for (const c of claims.values()) {
    const refs = c.sources ?? [];
    check(new Set(refs).size === refs.length && exactKeys(c.passages ?? {}, refs),
      c.id + " needs exactly one passage per citation");
    for (const ref of refs) {
      const passage = c.passages[ref];
      check(text(passage) && passage.trim().length >= 8 && passage.length <= 350, c.id + " needs a short exact excerpt for " + ref);
      if (c.kind === "observed") check(text(sources.get(ref).revision), c.id + " needs an observed revision");
    }
    const issue = citationIssue(c, sources);
    check(!issue, issue);
    if (c.kind === "sourced" || c.kind === "observed") {
      const n = unsupported(c.text, Object.values(c.passages));
      check(n === undefined, c.id + " claims a number missing from the cited text: " + n);
    }
    if (c.kind === "disputed") {
      check(new Set(refs.map(id => canonical(sources.get(id)))).size >= 2 &&
        new Set(refs.map(id => sources.get(id).sha256)).size >= 2, c.id + " requires distinct documents");
    }
    if (c.kind === "unknown") check(!c.checks, c.id + " cannot certify an unknown");
    if (c.when === "success") check(["derived","observed","simulated"].includes(c.kind),
      c.id + " needs a testable outcome");
  }

  check(Array.isArray(e.coverage) && e.coverage.length === steps.length, "supply one coverage map per step");
  for (const [i, step] of steps.entries()) {
    const map = e.coverage[i], copy = stepCopy(step);
    check(exactKeys(map, Object.keys(copy)), "step " + i + " requires coverage for " + Object.keys(copy).join(", "));
    for (const [field, line] of Object.entries(copy)) {
      const ids = map[field], where = "step " + i + " " + field;
      check(text(line) && list(ids) && ids.every(id => claims.get(id)?.steps.includes(i)), where + " has missing or unrelated claims");
      const matched = ids.map(id => claims.get(id));
      if (field === "success") check(matched.some(c => c.when === "success"), where + " needs a success claim");
      // A number must be traceable to evidence on that particular line.
      const support = matched.flatMap(c => [c.text, c.basis, JSON.stringify(c.checks ?? []), ...Object.values(c.passages ?? {})]);
      const number = unsupported(line, support);
      check(number === undefined, where + " has an unaccounted number " + number);
    }
  }

  const keys = controls.map(c => c.id);
  check(new Set(keys).size === keys.length, "duplicate control");
  check(Array.isArray(e.cases), "provide reference cases");
  const ids = new Set();
  for (const t of e.cases) {
    check(validId(t?.id) && !ids.has(t.id), "missing or duplicate reference case");
    ids.add(t.id);
    check(claims.get(t.claim)?.steps.includes(t.step) && names.has(t.variant) && text(t.basis), t.id + " needs a claim, step, variant and derivation");
    check(exactKeys(t.params, keys) && controls.every(c => onGrid(c, t.params[c.id])), t.id + " needs reachable inputs for all controls");
    check(t.time === undefined || (Number.isFinite(t.time) && t.time >= 0), t.id + " needs a valid time");
    check(steps[t.step].tryOut ? typeof t.accepted === "boolean" : t.accepted === undefined, t.id + " needs an appropriate challenge expectation");
    check(list(t.checks), t.id + " needs expected results");
    for (const rule of t.checks) checkRule(rule, t.id);
  }
  for (const c of claims.values()) {
    if (c.checks || c.kind === "simulated") check(e.cases.some(t => t.claim === c.id &&
      (!c.variant || t.variant === c.variant) && (!c.checks || t.checks.some(r => c.checks.some(rule => rule.field === r.field)))),
      c.id + " needs a reference case for the relevant variant and result");
    // A guard on a control already has an input in each case. Every other
    // claimed result needs its own comparison on the relevant preset.
    for (const { field } of c.checks ?? []) {
      if (keys.includes(field)) continue;
      check(e.cases.some(t => t.claim === c.id && (!c.variant || t.variant === c.variant) &&
        t.checks.some(r => r.field === field)), c.id + " needs a reference check for " + field);
    }
    if (c.when === "success") for (const step of c.steps) {
      for (const accepted of [true, false]) check(e.cases.some(t => t.claim === c.id && t.step === step && t.accepted === accepted),
        c.id + " requires both passing and failing cases for step " + step);
    }
  }
}

// The first figure in a line that nothing under it states. A page may write 10 ms where the line says ten milliseconds.
function unsupported(line, support) {
  const stated = new Set(support.flatMap(t => [...numbers(t), ...numbers(shortened(t))]));
  const missing = numbers(line).find(n => !stated.has(n));
  return missing === undefined || numbers(shortened(line)).every(n => stated.has(n)) ? undefined : missing;
}

function numbers(text) {
  // Preserve sign, exponent and common units. A textual match is only
  // a trace to a number, not a check of causality, precision or meaning.
  const aliases = { second:"s", minute:"min", hour:"h", meter:"m", metre:"m", kilogram:"kg", gram:"g", percent:"%" };
  const unit = /(?:%|°[CF]?|[kmMGTP]?W|[kmMGTP]?B(?:\/s)?|[kMG]?Hz|[kMG]?Pa|(?:mm|cm|km|m)(?:\/s(?:²|\^2)?|\/h|²|³)?|[µμunm]?s|min|h|[µμumk]?g|(?:second|minute|hour|meter|metre|kilogram|gram)s?|percent)(?![\p{L}\p{N}])/u;
  const amount = /(?<![\p{L}\d])[-−+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+−-]?\d+)?/u;
  const pattern = new RegExp("(" + amount.source + ")(?:\\s*(" + unit.source + "))?", "gu");
  // A voice says "343 metres each second" where a table prints 343 m/s.
  const spoken = String(text).replace(/\b(kilomet|met)(?:re|er)s? (?:per|each|every|an?) (second|hour)\b/g, (_, length, time) => (length === "met" ? "m" : "km") + "/" + time[0])
    // A table may give the unit in its heading, as in "Escape velocity (km/s) 11.186".
    .replace(new RegExp("\\((" + unit.source + ")\\)\\s*(" + amount.source + ")(?!\\s*" + unit.source + ")", "gu"), (_, suffix, value) => value + " " + suffix);
  return [...spoken.matchAll(pattern)].map(([, value, suffix = ""]) =>
    value.replaceAll("−", "-").replaceAll(",", "") + (aliases[suffix.replace(/s$/, "")] ?? suffix));
}
