// Two things side by side, under the same conditions. Every number is a model
// value, and a row can only name a winner the model agrees with everywhere.
import { collectExprIdentifiers, evaluateExpr, parseExpr } from "./expr.mjs";
import { formatReading } from "./whatif.mjs";

const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const record = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const [SIDES, FIELDS] = [["a", "b"], ["id", "question", "asks", "set", "variant", "camera", "callouts", "a", "b", "rows", "verdicts", "note"]];

export function activeComparison(spec, params) {
  return (spec?.comparisons ?? []).find(c => Object.entries(c.set).every(([id, value]) => params[id] === value)) ?? null;
}

export function readComparison(spec, comparison, params, evaluate) {
  const state = evaluate(params);
  const read = id => formatReading(state[id], spec.model.equations.find(e => e.id === id).unit);
  return {
    rows: comparison.rows.map(row => {
      // Past the point where a value applies, say so instead of showing it.
      const holds = !row.holds || evaluateExpr(row.holds, state);
      const side = s => row[s] && (holds || s !== row.wins) ? read(row[s]) : row.none;
      return { label: row.label, text: row.text, a: side("a"), b: side("b"), wins: holds ? row.wins ?? null : null };
    }),
    verdict: comparison.verdicts.find(v => !v.when || evaluateExpr(v.when, state)).text,
  };
}

// Every problem as [path, message]. `evaluate` runs the model.
export function comparisonIssues(spec, evaluate) {
  if (spec.comparisons === undefined) return [];
  const issues = [], fail = (path, message) => issues.push([path, message]);
  if (!spec.requiredCapabilities?.includes("comparisons-v1")) fail("$.comparisons", "Require comparisons-v1 to use comparisons.");
  if (!Array.isArray(spec.comparisons) || !spec.comparisons.length || spec.comparisons.length > 3) return [...issues, ["$.comparisons", "Supply 1 to 3 comparisons."]];
  const equations = new Map((spec.model.equations ?? []).map(e => [e.id, e]));
  const parts = new Set(spec.entities.map(e => e.id));
  const controls = new Map(spec.parameters.map(p => [p.id, p]));
  const ids = new Set((spec.whatIfs ?? []).map(w => w.id));

  spec.comparisons.forEach((c, i) => {
    const at = `$.comparisons[${i}]`, count = issues.length;
    if (!record(c) || !/^[a-z][a-z0-9-]{0,39}$/.test(c.id ?? "") || ids.has(c.id)) return fail(at + ".id", "A comparison needs a unique id.");
    ids.add(c.id);
    const extra = Object.keys(c).find(k => !FIELDS.includes(k));
    if (extra) fail(at + "." + extra, "Unknown comparison field.");
    if (!text(c.question, 80)) fail(at + ".question", "Ask the question in up to 80 characters.");
    if (!text(c.a, 20) || !text(c.b, 20)) fail(at + ".a", "Name both sides in up to 20 characters.");
    if (c.note !== undefined && !text(c.note, 160)) fail(at + ".note", "Keep the note to 160 characters.");
    if (!Array.isArray(c.asks) || !c.asks.length || c.asks.length > 12 || c.asks.some(a => !text(a, 80))) fail(at + ".asks", "List 1 to 12 ways a reader may ask.");
    if (!record(c.set) || !Object.keys(c.set).length || Object.entries(c.set).some(([id, value]) => !controls.has(id) || value === controls.get(id).default || value < controls.get(id).min || value > controls.get(id).max)) return fail(at + ".set", "Set a real control away from its default.");
    if (Object.entries(c.set).some(([id, value]) => spec.variants?.find(v => v.name === c.variant)?.defaults?.[id] !== value)) fail(at + ".variant", "Name a preset with the same settings.");
    if (c.camera !== undefined && !spec.visual?.scene?.cameras?.includes(c.camera)) fail(at + ".camera", "Choose a declared camera.");
    if (c.callouts !== undefined && (!Array.isArray(c.callouts) || c.callouts.length > 2 || c.callouts.some(x => !parts.has(x?.target) || !text(x.label, 40)))) fail(at + ".callouts", "Use up to 2 callouts on existing parts.");
    if (!Array.isArray(c.rows) || c.rows.length < 2 || c.rows.length > 5) return fail(at + ".rows", "Use 2 to 5 rows.");
    const known = new Set([...controls.keys(), ...equations.keys()]);
    const condition = expr => { try { return [...collectExprIdentifiers(parseExpr(expr))].every(id => known.has(id)); } catch { return false; } };
    c.rows.forEach((row, k) => {
      const here = `${at}.rows[${k}]`, given = SIDES.filter(s => row?.[s] !== undefined);
      if (!record(row) || !given.length || given.some(s => !equations.has(row[s]))) return fail(here, "A row reads one or two model values.");
      if (!text(row.label, 32) || !text(row.text, 110)) fail(here + ".text", "Label the row and say what it means in up to 110 characters.");
      if (given.length === 1 || row.holds !== undefined ? !text(row.none, 12) : row.none !== undefined) fail(here + ".none", "When a side has no value, say why in up to 12 characters.");
      if (row.holds !== undefined && (!row.wins || !condition(row.holds))) fail(here + ".holds", "Give a condition on model values for the side that wins.");
      if (given.length === 2 && equations.get(row.a).unit !== equations.get(row.b).unit) fail(here, "Both sides need the same unit.");
      if (row.wins !== undefined && (!SIDES.includes(row.wins) || given.length < 2 || !["high", "low"].includes(row.better))) fail(here + ".wins", "Name side a or b, and whether high or low is better.");
    });
    if (!Array.isArray(c.verdicts) || !c.verdicts.length || c.verdicts.length > 4 || c.verdicts.some(v => !text(v?.text, 190)) || c.verdicts.at(-1).when !== undefined ||
        c.verdicts.slice(0, -1).some(v => !condition(v.when))) {
      return fail(at + ".verdicts", "Give 1 to 4 verdicts. Each needs a condition on model values, except the last.");
    }
    if (issues.length > count) return;

    // Move every other control through its range while the comparison is open.
    const open = { ...Object.fromEntries(spec.parameters.map(p => [p.id, p.default])), ...c.set };
    const settings = [open];
    for (const p of spec.parameters) if (!Object.hasOwn(c.set, p.id)) {
      const steps = Math.min(200, Math.round((p.max - p.min) / p.step));
      for (let n = 0; n <= steps; n++) settings.push({ ...open, [p.id]: Number((p.min + n * p.step).toPrecision(12)) });
    }
    const used = new Set(), found = new Set(), past = new Set();
    for (const params of settings) {
      const state = evaluate(params);
      used.add(c.verdicts.findIndex(v => !v.when || evaluateExpr(v.when, state)));
      c.rows.forEach((row, k) => {
        if (!row.wins || found.has(k)) return;
        if (row.holds && !evaluateExpr(row.holds, state)) return past.add(k);
        const [winner, loser] = row.wins === "a" ? [state[row.a], state[row.b]] : [state[row.b], state[row.a]];
        if (row.better === "high" ? winner > loser : winner < loser) return;
        found.add(k);
        fail(`${at}.rows[${k}].wins`, `${row.label} does not favour ${c[row.wins]} at ${Object.entries(params).map(([id, v]) => id + " " + v).join(", ")}.`);
      });
    }
    c.rows.forEach((row, k) => { if (row.holds && !past.has(k)) fail(`${at}.rows[${k}].holds`, "This always holds. Leave it out."); });
    c.verdicts.forEach((v, k) => { if (!used.has(k)) fail(`${at}.verdicts[${k}]`, "No setting reaches this verdict."); });
  });
  return issues;
}
