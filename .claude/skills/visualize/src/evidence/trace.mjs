// Remembers what each line of a lesson rested on when somebody last read it against its
// evidence. When a source, a passage, a claim or a number changes, the lines that rest on
// it are due again, one by one. New wording over the same evidence is only a reminder. Code
// sees that something changed. It cannot see whether a line is still right, so a person or
// an agent has to read it.
import { createHash } from "node:crypto";
import { transformSync } from "esbuild";
import { normalizeLesson } from "../contracts/studio.mjs";
import { evaluateSpecModel } from "../spec/integrators.mjs";
import { collectExprIdentifiers, parseExpr } from "../spec/expr.mjs";
import { sourceIdentity } from "./credibility.mjs";
import { statedNumbers } from "./figures.mjs";
import { stepCopy } from "./validate.mjs";

const digest = (value, size = 12) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, size);
// A mark holds the evidence, then the wording: 0123456789ab.012345
const evidenceIn = mark => mark?.split(".")[0];
const figures = text => text.match(/\d+(?:[.,]\d+)*/g) ?? [];
const list = v => Array.isArray(v) ? v : [];
const own = (object, key) => object && Object.hasOwn(object, key) ? object[key] : undefined;

// All wording inside a block, without the IDs and settings around it.
const WORDS = new Set(["question", "text", "still", "note", "label", "prompt", "explanation", "observe", "predict", "manipulate",
  "discover", "explain", "test", "transfer", "options", "whyNot", "verdicts", "callouts", "none", "description", "title", "a", "b"]);
function wording(value, key = "") {
  if (typeof value === "string") return WORDS.has(key) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(v => typeof v === "string" ? wording(v, key) : wording(v));
  if (!value || typeof value !== "object") return [];
  // A table row names its two columns by model field, and a chain link names what it observes. Those are settings.
  return Object.entries(value).flatMap(([k, v]) => ((k === "a" || k === "b") && value.better) || (k === "observe" && value.moves) ? [] : wording(v, k));
}

// Everything else in a block, such as the settings a what-if applies. How it looks does not matter here.
const LOOKS = new Set(["camera", "place", "accents", "cues"]);
function settings(value) {
  if (Array.isArray(value)) return value.map(settings);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !LOOKS.has(k)).filter(([k, v]) => !WORDS.has(k) || typeof v !== "string"
    || ((k === "a" || k === "b") && value.better) || (k === "observe" && value.moves)).map(([k, v]) => [k, settings(v)]));
}

// What the reader's screen is set to on a step, and what the model makes of it.
function stepSettings(doc, step, page, cues) {
  const spec = doc?.schema === "visualize.spec/1";
  const variants = list(spec ? doc.variants : page?.variants);
  const preset = step?.variant ? variants.find(v => v.name === step.variant) : spec ? null : variants[0];
  const start = spec ? Object.fromEntries(list(doc.parameters).map(p => [p.id, p.default])) : {};
  const inputs = { ...start, ...preset?.defaults, ...step?.sim };
  // The voice may move a slider as it speaks, and the words after it describe that setting.
  const moves = list(cues).filter(c => c?.set).map(c => [c.say, c.set]);
  const results = [];
  let now = inputs;
  if (spec) for (const [, set] of [[null, {}], ...moves]) try {
    now = { ...now, ...set };
    results.push(...Object.entries(evaluateSpecModel(doc, now)).filter(([, v]) => typeof v === "number"));
  } catch { /* The spec validator reports it. */ }
  return { inputs: Object.entries(inputs).sort(([a], [b]) => a < b ? -1 : 1), ...(moves.length ? { moves } : {}), results };
}

/** Every line a reader can see or hear, with the claims it rests on and the settings it describes. */
export function lessonLines(doc, { steps, page } = {}) {
  const spec = doc?.schema === "visualize.spec/1";
  // A build passes what the author typed, --recheck what the page holds. Both have to read the same.
  if (!spec) ({ steps, ...page } = normalizeLesson({ ...page, steps }));
  const record = spec ? doc.evidence ?? {} : doc ?? {};
  const claims = list(doc?.claims ?? record.claims);
  const every = claims.map(c => c.id);
  const lines = [];
  const add = (id, text, ids, under = null) => { if (text) lines.push({ id, text, claims: [...new Set(ids)], under }); };
  const all = list(spec ? doc.steps : steps);
  const covered = (i, field) => own(record.coverage?.[i], field) ?? claims.filter(c => list(c.steps).includes(i)).map(c => c.id);
  // A step's title and its short labels are read together. A long list of tiny lines only invites a rubber stamp.
  const addStep = (prefix, i, copy, tab, cues) => {
    const at = stepSettings(doc, all[i], page, cues), goal = all[i]?.tryOut?.expr ?? all[i]?.tryOut?.checkSrc;
    const labels = Object.keys(copy).filter(f => copy[f] && (f === "title" || f.startsWith("callout.")));
    add(`${prefix}.${i}.labels`, [tab, ...labels.map(f => copy[f])].filter(Boolean).join("\n"), labels.flatMap(f => covered(i, f)), at);
    for (const [field, text] of Object.entries(copy)) {
      if (!labels.includes(field)) add(`${prefix}.${i}.${field}`, text, covered(i, field), ["prompt", "success"].includes(field) ? { ...at, goal: String(goal) } : at);
    }
  };
  all.forEach((step, i) => addStep("step", i, stepCopy(step), step.tab, step.cues));
  for (const t of list(record.cases)) add(`case.${t.id}`, t.basis, [t.claim], { params: t.params ?? null, variant: t.variant ?? null });
  // The names beside every slider, reading and preset, with what each one stands for.
  const named = (rows, value) => list(rows).map(r => [r.label ?? r.id ?? r.name, r.unit?.trim(), ...list(r.states)].filter(Boolean).join(" · ") + value(r));
  const shown = spec ? { controls: doc.parameters, readings: list(doc.model?.equations).filter(e => e.readout !== false), presets: doc.variants }
    : { controls: page?.controls, readings: page?.telemetry, presets: page?.variants };
  add("controls", [...named(shown.controls, () => ""), ...named(shown.readings, r => r.expr ? " = " + r.expr : ""), ...named(shown.presets, v => " " + JSON.stringify(v.defaults ?? {})),
    ...named(spec && doc.model?.constants, c => " = " + c.value)].join("\n"), [],
    settings(Object.values(shown).map(rows => list(rows).map(({ label, unit, states, ...rest }) => rest))));
  if (!spec) {
    add("about", [page.title, page.about].filter(Boolean).join("\n"), every);
    return lines;
  }
  // A block may name the claims it uses. Otherwise it rests on all of them, which is the safe reading.
  const block = (id, value, name = id) => add(id, wording(value).join("\n"), own(record.uses, name) ?? every, settings(value));
  const about = [doc.title, doc.about, ...list(doc.model?.assumptions), ...list(doc.model?.limits), doc.model?.provenance?.disclosure].filter(Boolean);
  add("about", about.join("\n"), own(record.uses, "about") ?? every);
  block("parts", [...list(doc.entities), ...list(doc.relationships)].map(({ label, description }) => ({ label, description })));
  for (const w of list(doc.whatIfs)) block("answer." + w.id, w);
  for (const c of list(doc.comparisons)) block("answer." + c.id, c);
  if (doc.learningLoop) block("guide", doc.learningLoop);
  for (const d of list(doc.depths)) {
    list(d.steps).forEach((s, i) => {
      const copy = { title: s.title, narration: s.narration, prompt: s.prompt, success: s.success };
      list(s.callouts).forEach((label, k) => { copy["callout." + k] = label; });
      addStep(d.id + ".step", i, copy, null, s.cues);
    });
    if (d.parts) block(d.id + ".parts", Object.values(d.parts), "parts");
    for (const [id, a] of Object.entries(d.answers ?? {})) block(`${d.id}.answer.${id}`, a, "answer." + id);
    if (d.guide) block(d.id + ".guide", d.guide, "guide");
  }
  return lines;
}

// The program without its comments and layout. A model that cannot be read is compared as it stands.
const programs = new Map();
function program(code) {
  if (!programs.has(code)) {
    let bare = code.replace(/\r\n/g, "\n");
    try { bare = transformSync(bare, { minifyWhitespace: true, legalComments: "none", logLevel: "silent" }).code; } catch { /* The build reports it. */ }
    programs.set(code, digest(bare));
  }
  return programs.get(code);
}

// The formulas and settings behind a claim's results.
function behind(doc, fields, model) {
  if (doc?.schema !== "visualize.spec/1") return model ? program(model) : null;
  const equations = new Map(list(doc.model?.equations).map(e => [e.id, e]));
  const values = new Map([...list(doc.model?.constants).map(c => [c.id, c.value]), ...list(doc.parameters).map(p => [p.id, p.default])]);
  const seen = new Map(), queue = [...fields];
  while (queue.length) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    const eq = equations.get(id);
    seen.set(id, eq ? [eq.expr, eq.definedWhen ?? ""] : values.get(id) ?? null);
    if (eq) for (const expr of [eq.expr, eq.definedWhen]) {
      if (expr) try { queue.push(...collectExprIdentifiers(parseExpr(expr))); } catch { /* The spec validator reports it. */ }
    }
  }
  return [...seen].sort(([a], [b]) => a.localeCompare(b));
}

/** What each line, and each number taken from a source, rests on right now. */
export function traceLines(doc, options = {}) {
  const record = doc?.evidence ?? doc ?? {};
  const sources = new Map(list(record.sources).map(s => [s.id, sourceIdentity(s)]));
  const claims = new Map(list(doc?.claims ?? record.claims).map(c => [c.id, c]));
  const constants = [...list(doc?.model?.constants).map(c => [c.id, c.value]), ...list(doc?.parameters).map(p => [p.id, p.default])];
  const support = new Map([...claims].map(([id, c]) => [id, [c.kind, c.text, c.basis, c.checks ?? null, c.variant ?? null,
    list(c.sources).map(s => [s, sources.get(s) ?? null, c.passages?.[s] ?? null]),
    c.checks ? behind(doc, c.checks.map(r => r.field), options.model) : null]]));
  const lines = lessonLines(doc, options).map(line => {
    const said = statedNumbers(line.text), { results = [], ...under } = line.under ?? {};
    // A figure the line shares with a model value or a result has to follow it.
    const follows = [...constants, ...results].filter(([, v]) => said.includes(v));
    // A Studio model is a program, so any change to it can move a figure.
    const code = options.model && figures(line.text).length ? program(options.model) : null;
    // How a source is named can be tidied. What it says is in the evidence itself.
    const titles = [...new Set(line.claims.flatMap(id => list(claims.get(id)?.sources)))].map(id => list(record.sources).find(s => s.id === id)?.title ?? null);
    return { id: line.id, text: line.text, claims: line.claims,
      rests: digest([figures(line.text), line.claims.map(id => [id, support.get(id) ?? null]), follows, Array.isArray(line.under) ? line.under : under, code]) + "." + digest([line.text, titles], 6) };
  });
  const numbers = Object.entries(doc?.numbers ?? {}).filter(([, n]) => n?.source).map(([key, n]) => ({
    id: "number." + key, text: n.passage ?? "", claims: [], source: n.source,
    rests: digest([constants.find(([id]) => id === key)?.[1] ?? null, n, sources.get(n.source) ?? null]),
  }));
  return [...lines, ...numbers];
}

/**
 * Lines that are due, because they are new or something under them changed. `reworded`
 * lines say it differently over the same evidence.
 */
export function traceReport(doc, options = {}) {
  const record = doc?.evidence ?? doc ?? {};
  const { checked = {} } = record.trace ?? {};
  const lines = traceLines(doc, options);
  const mark = l => own(checked, l.id);
  const due = lines.filter(l => evidenceIn(mark(l)) !== evidenceIn(l.rests)).map(l => ({ ...l, state: mark(l) ? "changed" : "new" }));
  const reworded = lines.filter(l => mark(l) !== l.rests && evidenceIn(mark(l)) === evidenceIn(l.rests)).map(l => ({ ...l, state: "reworded" }));
  return { lines: lines.length, due, reworded };
}

/** Record that these lines, and no others, were read against their evidence. */
export function markChecked(doc, ids, options = {}) {
  const lines = new Map(traceLines(doc, options).map(l => [l.id, l.rests]));
  for (const id of ids) if (!lines.has(id)) throw new Error("There is no line " + id + ".");
  const record = doc.evidence ?? doc;
  const next = { ...record.trace?.checked, ...Object.fromEntries(ids.map(id => [id, lines.get(id)])) };
  record.trace = { checked: Object.fromEntries([...lines.keys()].filter(id => own(next, id)).map(id => [id, next[id]])) };
  return doc;
}

/** Every block that names the claims it uses has to name real ones. */
export function usesIssues(doc) {
  const record = doc?.evidence ?? doc ?? {}, claims = new Set(list(doc?.claims ?? record.claims).map(c => c.id));
  const blocks = new Set(["about", "parts", "guide", ...[...list(doc?.whatIfs), ...list(doc?.comparisons)].map(b => "answer." + b.id)]);
  const issues = record.trace?.carried ? ["Remove evidence.trace.carried. Read each line against its evidence and record it with --recheck."] : [];
  for (const [name, ids] of Object.entries(record.uses ?? {})) {
    if (!blocks.has(name)) issues.push(`evidence.uses.${name} names no part of this lesson.`);
    if (!Array.isArray(ids) || !ids.length) issues.push(`evidence.uses.${name} needs at least one claim. Leave it out if the text rests on all of them.`);
    else for (const id of ids) if (!claims.has(id)) issues.push(`evidence.uses.${name} names ${id}, which is not a claim.`);
  }
  return issues;
}
