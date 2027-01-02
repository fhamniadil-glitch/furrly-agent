import { evaluateExpr, ExprError, parseExpr } from "../spec/expr.mjs";
import { evaluateSpecModel } from "../spec/integrators.mjs";

const LIMIT = 8192;

// Parameters are the only model inputs. Any slider combination is reachable
// on every step regardless of which preset supplied the initial values.
export function auditChallenges(spec) {
  const pending = new Map();
  for (const [index, step] of spec.steps.entries()) {
    if (step.tryOut) pending.set(index, { ast: parseExpr(step.tryOut.expr), outcomes: new Set() });
  }
  if (!pending.size) return;

  const axes = spec.parameters.map(p => {
    const last = Math.floor((p.max - p.min) / p.step + 1e-9);
    if (!Number.isSafeInteger(last + 1) || last < 0) throw Error("Invalid challenge grid for " + p.id);
    return { ...p, last };
  });
  const size = axes.reduce((n, a) => n * (a.last + 1), 1);
  function probe(position) {
    const params = Object.fromEntries(axes.map(a => {
      const i = Math.max(0, Math.min(a.last, position(a)));
      return [a.id, Number((a.min + i * a.step).toPrecision(14))];
    }));
    const sim = evaluateSpecModel(spec, params);
    for (const [index, { ast, outcomes }] of pending) {
      try {
        outcomes.add(Boolean(evaluateExpr(ast, sim)));
      } catch (error) {
        // Match the player's treatment of unavailable conditional readouts.
        if (!(error instanceof ExprError && /outside its domain/i.test(error.message))) throw error;
        outcomes.add(false);
      }
      if (outcomes.size === 2) pending.delete(index);
    }
  }

  // Try explicit settings first, snapped to the same slider stops.
  const scenarios = spec.learningChecks?.scenarios;
  const witnesses = Array.isArray(scenarios)
    ? scenarios.slice(0, 256).map(c => {
      const preset = spec.variants?.find(v => v.name === c?.preset)?.defaults;
      return preset || c?.params ? { ...preset, ...c?.params } : null;
    })
    : [];
  for (const settings of [null, ...witnesses, ...(spec.variants ?? []).map(v => v.defaults),
    ...spec.steps.map(s => s.sim), ...(spec.evidence?.cases ?? []).slice(0, 256).map(c => c.params)]) {
    if (!pending.size) return;
    probe(a => Math.round(((settings?.[a.id] ?? a.default) - a.min) / a.step));
  }
  if (pending.size) probe(() => 0);
  if (pending.size) probe(a => a.last);

  // Include mixed extremes (e.g. smallest mass at largest radius).
  // Bound the corner count independently of the size of the slider grid.
  if (size > LIMIT && axes.length <= 8) {
    for (let mask = 1; pending.size && mask < 2 ** axes.length - 1; mask++) {
      probe(a => (mask & (1 << axes.indexOf(a))) ? a.last : 0);
    }
  }

  // Exhaust small grids. Sample all axes on large grids so even the slowest
  // varying dimension is exercised. Missing witnesses always block release.
  let seed = 1;
  for (let n = 0; pending.size && n < Math.min(size, LIMIT); n++) {
    let cursor = n;
    probe(a => {
      if (size > LIMIT) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return Math.floor((seed / 2 ** 32) * (a.last + 1));
      }
      const index = cursor % (a.last + 1);
      cursor = Math.floor(cursor / (a.last + 1));
      return index;
    });
  }
  for (const [index, { outcomes }] of pending) {
    const missing = outcomes.has(true) ? "failing" : "passing";
    throw Error("Challenge at step " + (index + 1) + " has no " + missing + " state " +
      (size > LIMIT ? "in the sample. The search is inconclusive. Supply a reachable preset or scenario." : "on its slider grid."));
  }
}
