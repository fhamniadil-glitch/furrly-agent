// A what-if changes one thing and follows its consequences through the model.
// Each link names a model value that depends on the link before it, so the page
// can only show a chain the equations really contain.
import { collectExprIdentifiers, parseExpr } from "./expr.mjs";

const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const record = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function formatReading(value, unit = "") {
  if (!Number.isFinite(value)) return "—";
  // A model keeps every digit it works with. The page shows two, unless a small number needs more.
  const long = Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-6, short = long ? Number(Math.abs(value) < 0.1 ? value.toPrecision(2) : value.toFixed(2)) : Number(value.toFixed(3));
  const number = Math.abs(value) >= 1000 ? Math.round(value).toLocaleString("en-US") : String(short);
  return number + (!unit || unit === "%" || unit === "x" ? unit : " " + unit);
}

const startOf = (spec, whatIf) => Object.fromEntries(Object.keys(whatIf.set).map(id => [id, spec.parameters.find(p => p.id === id).default]));

// The what-ifs these settings are in.
export function activeWhatIfs(spec, params) {
  return (spec?.whatIfs ?? []).filter(w => Object.entries(startOf(spec, w)).some(([id, value]) => params[id] !== value));
}

// Compare the same settings with and without the change.
export function readChain(spec, whatIf, params, evaluate) {
  const before = evaluate({ ...params, ...startOf(spec, whatIf) }), after = evaluate(params);
  return whatIf.chain.map(link => {
    const { label, unit, plain } = spec.model.equations.find(e => e.id === link.observe);
    const was = formatReading(before[link.observe], unit), now = formatReading(after[link.observe], unit);
    const changed = was !== now, words = { id: link.observe, label, part: link.part, changed, text: changed ? link.text : link.still ?? link.text };
    // A depth that leaves this unit out says which way the value moved.
    return plain ? { ...words, before: "", after: !changed ? "same" : link.moves === "up" ? "goes up" : "goes down" } : { ...words, before: was, after: now };
  });
}

// Every problem as [path, message]. `evaluate` runs the model.
export function whatIfIssues(spec, evaluate) {
  if (spec.whatIfs === undefined) return [];
  const issues = [], fail = (path, message) => issues.push([path, message]);
  if (!spec.requiredCapabilities?.includes("what-ifs-v1")) fail("$.whatIfs", "Require what-ifs-v1 to use whatIfs.");
  if (!Array.isArray(spec.whatIfs) || !spec.whatIfs.length || spec.whatIfs.length > 4) return [...issues, ["$.whatIfs", "Supply 1 to 4 what-ifs."]];
  const equations = new Map((spec.model.equations ?? []).map(e => [e.id, e]));
  const parts = new Set(spec.entities.map(e => e.id));
  const controls = new Map(spec.parameters.map(p => [p.id, p]));
  const uses = (id, target, seen = new Set()) => id === target || (!seen.has(id) && Boolean(seen.add(id)) && equations.has(id) &&
    [...collectExprIdentifiers(parseExpr(equations.get(id).expr))].some(next => uses(next, target, seen)));
  const ids = new Set(), claimed = new Set();

  spec.whatIfs.forEach((w, i) => {
    const at = `$.whatIfs[${i}]`, count = issues.length;
    if (!record(w) || !/^[a-z][a-z0-9-]{0,39}$/.test(w.id ?? "") || ids.has(w.id)) return fail(at + ".id", "A what-if needs a unique id.");
    ids.add(w.id);
    const extra = Object.keys(w).find(k => !["id", "question", "asks", "set", "variant", "chain", "note", "callouts"].includes(k));
    if (extra) fail(at + "." + extra, "Unknown what-if field.");
    if (!text(w.question, 80)) fail(at + ".question", "Ask the question in up to 80 characters.");
    if (w.note !== undefined && !text(w.note, 140)) fail(at + ".note", "Keep the note to 140 characters.");
    if (w.callouts !== undefined && (!Array.isArray(w.callouts) || w.callouts.length > 2 || w.callouts.some(c => !parts.has(c?.target) || !text(c.label, 40)))) fail(at + ".callouts", "Use up to 2 callouts on existing parts.");
    if (!Array.isArray(w.asks) || !w.asks.length || w.asks.length > 12 || w.asks.some(a => !text(a, 80))) fail(at + ".asks", "List 1 to 12 ways a reader may ask.");
    if (!record(w.set) || !Object.keys(w.set).length || Object.keys(w.set).length > 3) return fail(at + ".set", "Set 1 to 3 controls.");
    for (const [id, value] of Object.entries(w.set)) {
      const p = controls.get(id);
      if (!p || !Number.isFinite(value) || value < p.min || value > p.max || value === p.default) fail(at + ".set." + id, "Set a real control to a value in its range, away from its default.");
      if (claimed.has(id)) fail(at + ".set." + id, "Two what-ifs cannot share a control.");
      claimed.add(id);
    }
    const preset = w.variant === undefined ? null : spec.variants?.find(v => v.name === w.variant);
    if (w.variant !== undefined && Object.entries(w.set).some(([id, value]) => preset?.defaults?.[id] !== value)) fail(at + ".variant", "Name a preset with the same settings.");
    if (!Array.isArray(w.chain) || w.chain.length < 2 || w.chain.length > 6) return fail(at + ".chain", "Use 2 to 6 links.");
    w.chain.forEach((link, k) => {
      const here = `${at}.chain[${k}]`;
      if (!record(link) || !equations.has(link.observe) || !parts.has(link.part)) return fail(here, "A link needs a model value to observe and a part to show.");
      if (!text(link.text, 110) || (link.still !== undefined && !text(link.still, 110))) fail(here + ".text", "Say why in up to 110 characters.");
      if (!["up", "down"].includes(link.moves)) fail(here + ".moves", "Say whether the value moves up or down.");
      const causes = k ? [w.chain[k - 1]?.observe] : Object.keys(w.set);
      if (!causes.some(cause => link.observe !== cause && uses(link.observe, cause))) {
        fail(here + ".observe", `${link.observe} does not depend on ${causes.join(" or ")}, so it is not a consequence of it.`);
      }
    });
    if (issues.length > count) return;

    // Try the change at both ends of every other control, then every position of its own.
    const defaults = Object.fromEntries(spec.parameters.map(p => [p.id, p.default]));
    const settings = [defaults, ...(spec.variants ?? []).map(v => ({ ...defaults, ...v.defaults }))];
    for (const p of spec.parameters) if (!Object.hasOwn(w.set, p.id)) settings.push({ ...defaults, [p.id]: p.min }, { ...defaults, [p.id]: p.max });
    const changes = [w.set];
    for (const id of Object.keys(w.set)) {
      const p = controls.get(id), count = Math.min(200, Math.round((p.max - p.min) / p.step));
      for (let n = 0; n <= count; n++) changes.push({ ...w.set, [id]: Number((p.min + n * p.step).toPrecision(12)) });
    }
    const found = new Set();
    for (const setting of settings) for (const change of changes) {
      const params = { ...setting, ...change };
      if (!activeWhatIfs({ ...spec, whatIfs: [w] }, params).length) continue;
      const before = evaluate({ ...params, ...startOf(spec, w) }), after = evaluate(params);
      readChain(spec, w, params, evaluate).forEach((link, k) => {
        const { moves, still } = w.chain[k], here = `${at}.chain[${k}]`;
        const problem = !link.changed ? (setting === defaults && change === w.set ? "does not change when the reader asks" : still ? null : "stays the same here, so it needs a `still` text")
          : (after[link.id] > before[link.id]) !== (moves === "up") ? "moves the other way" : null;
        if (problem && !found.has(here + problem)) {
          found.add(here + problem);
          fail(here, `${link.id} ${problem} (${Object.entries(params).map(([id, v]) => id + " " + v).join(", ")}).`);
        }
      });
    }
  });
  return issues;
}
