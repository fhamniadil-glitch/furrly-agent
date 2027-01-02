// One lesson at several depths, from age twelve to engineer. A depth changes
// words only: the model, the parts and the steps stay the same, every number is
// one the lesson already states or reads from the model, and a plain depth
// cannot show a word it promised to avoid.
import { collectExprIdentifiers, parseExpr } from "./expr.mjs";
import { formatReading } from "./whatif.mjs";

const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const record = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const list = value => Array.isArray(value) ? value : [];
const FIELDS = ["id", "label", "asks", "avoid", "sentenceWords", "units", "labels", "parts", "steps", "answers", "symbols", "guide"];
const NUMBERS = /\d+(?:[.,]\d+)*|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|half|hundred|thousand|million)\b/gi;
const TOKEN = /\{([A-Za-z_]\w*)\}/g;

// The lesson as this depth words it. The base depth is the lesson as written.
export function atDepth(spec, id) {
  const depth = spec?.depths?.find(d => d.id === id);
  if (!depth?.steps) return spec;
  const named = item => depth.labels?.[item.id ?? item.name] ? { ...item, label: depth.labels[item.id ?? item.name] } : item;
  const answer = (base, own) => own ? {
    ...base, ...own,
    ...(base.callouts ? { callouts: base.callouts.map((c, i) => ({ ...c, label: own.callouts?.[i] ?? c.label })) } : {}),
    ...(base.chain ? { chain: base.chain.map((link, i) => ({ ...link, ...own.chain?.[i] })) } : {}),
    ...(base.rows ? {
      rows: base.rows.map((row, i) => ({ ...row, ...own.rows?.[i] })),
      verdicts: base.verdicts.map((v, i) => ({ ...v, text: own.verdicts?.[i] ?? v.text })),
    } : {}),
  } : base;
  return {
    ...spec,
    entities: spec.entities.map(e => ({ ...e, ...depth.parts?.[e.id] })),
    parameters: spec.parameters.map(p => ({ ...named(p), ...(depth.units && p.unit && !depth.units.includes(p.unit) ? { plain: true } : {}) })),
    variants: spec.variants?.map(named),
    model: { ...spec.model, equations: spec.model.equations.map(e => ({ ...named(e), ...(depth.units && !depth.units.includes(e.unit) ? { plain: true } : {}) })) },
    steps: spec.steps.map((step, i) => {
      const own = depth.steps[i] ?? {};
      return {
        ...step, tab: own.tab ?? step.tab, title: own.title ?? step.title, narration: own.narration ?? step.narration, show: own.show,
        ...(own.cues ? { cues: own.cues } : {}),
        callouts: list(step.callouts).map((c, k) => ({ ...c, label: own.callouts?.[k] ?? c.label })),
        ...(step.tryOut ? { tryOut: { ...step.tryOut, prompt: own.prompt ?? step.tryOut.prompt, successText: own.success ?? step.tryOut.successText } } : {}),
      };
    }),
    ...(spec.learningLoop ? { learningLoop: Object.fromEntries(Object.entries(spec.learningLoop).map(([k, v]) => [k, typeof v === "string" ? depth.guide?.[k] ?? v : { ...v, ...depth.guide?.[k] }])) } : {}),
    ...(spec.whatIfs ? { whatIfs: spec.whatIfs.map(w => answer(w, depth.answers?.[w.id])) } : {}),
    ...(spec.comparisons ? { comparisons: spec.comparisons.map(c => answer(c, depth.answers?.[c.id])) } : {}),
  };
}

// "{fanPushPct}" in a sentence shows the model's current value.
export function fillWords(spec, words, state) {
  return words.replace(TOKEN, (_, id) => {
    const item = spec.model.equations.find(e => e.id === id) ?? spec.parameters.find(p => p.id === id);
    return state[id] == null ? "none" : formatReading(state[id], item?.unit);
  });
}

// Everything a reader can see outside the evidence list.
function visible(spec) {
  const shown = new Set(spec.model.equations.filter(e => e.readout !== false).map(e => e.id));
  for (const w of list(spec.whatIfs)) for (const link of w.chain) shown.add(link.observe);
  const words = [];
  const add = (path, ...values) => { for (const value of values) if (typeof value === "string") words.push([path, value.replace(TOKEN, "")]); };
  spec.steps.forEach((s, i) => add(`steps[${i}]`, s.tab, s.title, s.narration, ...list(s.callouts).map(c => c.label), s.tryOut?.prompt, s.tryOut?.successText));
  for (const e of spec.entities) add("parts." + e.id, e.label, e.description);
  for (const p of spec.parameters) if (p.slider !== false) add("labels." + p.id, p.label);
  for (const v of list(spec.variants)) add("labels." + v.name, v.label);
  for (const e of spec.model.equations) if (shown.has(e.id)) add("labels." + e.id, e.label);
  for (const w of list(spec.whatIfs)) add("answers." + w.id, w.question, w.note, ...w.chain.flatMap(l => [l.text, l.still]), ...list(w.callouts).map(x => x.label));
  for (const c of list(spec.comparisons)) add("answers." + c.id, c.question, c.note, c.a, c.b, ...c.rows.flatMap(r => [r.label, r.text, r.none]), ...c.verdicts.map(v => v.text), ...list(c.callouts).map(x => x.label));
  for (const [k, v] of Object.entries(spec.learningLoop ?? {})) add("guide." + k, ...(typeof v === "string" ? [v] : [v.prompt, ...v.options, v.explanation, ...list(v.whyNot)]));
  return words;
}

// An equation the page can typeset: arithmetic and simple functions only.
export function canTypeset(node) {
  if (node.kind === "lit") return typeof node.value === "number";
  if (node.kind === "id") return true;
  if (node.kind === "unary") return node.op === "-" && canTypeset(node.arg);
  if (node.kind === "bin") return ["+", "-", "*", "/", "^"].includes(node.op) && canTypeset(node.left) && canTypeset(node.right);
  return node.kind === "call" && ["round", "sqrt", "exp", "sin", "cos", "min", "max"].includes(node.name) && node.args.every(canTypeset);
}

// Every problem as [path, message]. `checkAnswers` reruns the what-if and
// comparison rules on the reworded lesson, so lengths and meaning still hold.
export function depthIssues(spec, checkAnswers = () => []) {
  if (spec.depths === undefined) return [];
  const issues = [], fail = (path, message) => issues.push([path, message]);
  if (!spec.requiredCapabilities?.includes("depths-v1")) fail("$.depths", "Require depths-v1 to use depths.");
  if (!Array.isArray(spec.depths) || spec.depths.length < 2 || spec.depths.length > 4 || spec.depths.filter(d => record(d) && !d.steps).length !== 1) {
    return [...issues, ["$.depths", "Supply 2 to 4 depths. Exactly one, the lesson as written, has no steps."]];
  }
  const equations = new Map(spec.model.equations.map(e => [e.id, e]));
  const values = new Set([...equations.keys(), ...spec.parameters.map(p => p.id)]);
  const constants = new Set(list(spec.model.constants).map(c => c.id));
  const nameable = new Set([...values, ...list(spec.variants).map(v => v.name)]);
  const ids = new Set();
  spec.depths.forEach((d, i) => {
    const at = `$.depths[${i}]`, count = issues.length;
    if (!record(d) || !/^[a-z][a-z0-9-]{0,23}$/.test(d.id ?? "") || ids.has(d.id)) return fail(at + ".id", "A depth needs a unique id.");
    ids.add(d.id);
    const extra = Object.keys(d).find(k => !FIELDS.includes(k));
    if (extra) fail(at + "." + extra, "Unknown depth field.");
    if (!text(d.label, 14)) fail(at + ".label", "Name the depth in up to 14 characters.");
    if (!list(d.asks).length || d.asks.length > 16 || d.asks.some(a => !text(a, 80))) fail(at + ".asks", "List 1 to 16 ways a reader may ask for it.");
    if (!d.steps) return;
    if (!Array.isArray(d.steps) || d.steps.length !== spec.steps.length) return fail(at + ".steps", `Word all ${spec.steps.length} steps.`);
    d.steps.forEach((s, k) => {
      const base = spec.steps[k], here = `${at}.steps[${k}]`;
      if (!record(s) || Object.keys(s).some(f => !["tab", "title", "narration", "callouts", "prompt", "success", "show", "cues"].includes(f))) return fail(here, "Unknown step field.");
      if (!text(s.tab, 20) || !text(s.title, 60) || !text(s.narration, 280)) fail(here, "Give a tab, a title up to 60 characters and narration up to 280.");
      if (list(s.callouts).length !== list(base.callouts).length || list(s.callouts).some(c => !text(c, 40))) fail(here + ".callouts", "Word each callout of this step.");
      if (base.tryOut && (!text(s.prompt, 160) || !text(s.success, 160))) fail(here + ".prompt", "Word the challenge and its success message.");
      for (const id of list(s.show)) {
        const e = equations.get(id);
        if (!e || !canTypeset(parseExpr(e.expr))) { fail(here + ".show", `${id} is not an equation the page can typeset.`); continue; }
        const bare = [id, ...collectExprIdentifiers(parseExpr(e.expr))].find(v => !text(d.symbols?.[v], 12) && !constants.has(v));
        if (bare) fail(at + ".symbols", `Give ${bare} a symbol, since step ${k + 1} shows an equation with it.`);
      }
      if (list(s.show).length > 2) fail(here + ".show", "Show up to 2 equations.");
    });
    for (const id of Object.keys(d.labels ?? {})) if (!nameable.has(id) || !text(d.labels[id], 30)) fail(at + ".labels." + id, "Label an existing control, preset or value in up to 30 characters.");
    for (const id of Object.keys(d.parts ?? {})) if (!spec.entities.some(e => e.id === id) || !text(d.parts[id]?.label, 40) || !text(d.parts[id]?.description, 160) || Object.keys(d.parts[id]).length !== 2) fail(at + ".parts." + id, "Give an existing part a label and a description.");
    for (const kind of ["whatIfs", "comparisons"]) for (const base of list(spec[kind])) {
      const own = d.answers?.[base.id], here = `${at}.answers.${base.id}`;
      const [key, fields] = kind === "whatIfs" ? ["chain", ["text", "still"]] : ["rows", ["label", "text", "none"]];
      if (!record(own) || !text(own.question, 80) || list(own[key]).length !== base[key].length) { fail(here, "Word this answer, with one entry for each " + (key === "chain" ? "link." : "row.")); continue; }
      if (Object.keys(own).some(f => !["question", "note", "a", "b", "callouts", "verdicts", key].includes(f))) fail(here, "A depth can change words only.");
      own[key].forEach((entry, k) => {
        if (!record(entry) || Object.keys(entry).some(f => !fields.includes(f))) fail(`${here}.${key}[${k}]`, "A depth can change words only.");
        for (const f of fields) if ((base[key][k][f] !== undefined) !== (entry?.[f] !== undefined)) fail(`${here}.${key}[${k}].${f}`, "Word the same fields as the lesson.");
      });
      if (list(own.callouts).length !== list(base.callouts).length || list(own.callouts).some(c => !text(c, 40))) fail(here + ".callouts", "Word each callout of this answer.");
      if (base.verdicts && list(own.verdicts).length !== base.verdicts.length) fail(here + ".verdicts", "Word each verdict.");
    }
    for (const [k, base] of Object.entries(spec.learningLoop ?? {})) {
      const own = d.guide?.[k], here = `${at}.guide.${k}`;
      if (typeof base === "string") { if (!text(own, 320)) fail(here, "Word this part of the guide."); continue; }
      const same = (a, b, max) => list(a).length === list(b).length && list(a).every((w, i) => list(b)[i] === null ? w === null : text(w, max));
      if (!record(own) || Object.keys(own).some(f => !["prompt", "options", "explanation", "whyNot"].includes(f)) || !text(own.prompt, 260) || !text(own.explanation, 360) ||
          !same(own.options, base.options, 200) || !same(own.whyNot, base.whyNot, 220)) fail(here, "Word the prompt, every option, every reason and the explanation, in the same order.");
    }
    if (d.guide && Object.keys(d.guide).some(k => !Object.hasOwn(spec.learningLoop ?? {}, k))) fail(at + ".guide", "The lesson's guide has no such part.");
    if (issues.length > count) return;

    const worded = atDepth(spec, d.id);
    for (const [path, message] of checkAnswers(worded)) fail(at + ".answers" + path.slice(1), message);
    // Same numbers: anything written out must already be in the lesson's own words.
    const said = new Map();
    for (const [path, words] of visible(spec)) said.set(path, (said.get(path) ?? "") + " " + words);
    const stated = path => new Set(((said.get(path) ?? "").match(NUMBERS) ?? []).map(n => n.toLowerCase()));
    for (const [path, words] of visible(worded)) {
      const known = stated(path);
      for (const n of words.match(NUMBERS) ?? []) if (!known.has(n.toLowerCase())) fail(at + "." + path, `The lesson does not say "${n}" here. Read it from the model with {value}.`);
      for (const word of list(d.avoid)) if (new RegExp("\\b" + word.replace(/[^\w ]/g, "") + "s?\\b", "i").test(words)) fail(at + "." + path, `"${word}" is a word this depth avoids.`);
      if (d.sentenceWords) for (const s of words.split(/[.?!]\s+/)) {
        const length = s.split(/\s+/).filter(Boolean).length;
        if (length > d.sentenceWords) fail(at + "." + path, `Keep sentences to ${d.sentenceWords} words. This one has ${length}.`);
      }
    }
    for (const s of worded.steps) for (const [, id] of (s.title + s.narration).matchAll(TOKEN)) if (!values.has(id)) fail(at + ".steps", `{${id}} is not a model value.`);
    if (d.units) for (const e of worded.model.equations) {
      const compared = list(worded.comparisons).some(c => c.rows.some(r => r.a === e.id || r.b === e.id));
      if (e.plain && (e.readout !== false || compared)) fail(at + ".units", `${e.label} is shown in ${e.unit}, which this depth leaves out.`);
    }
  });
  return issues;
}
