// Author-provided replay expectations check consistency. Only independently
// reviewed references can attest that the expectation itself is correct.
import { onGrid } from "../evidence/validate.mjs";
import { evaluateSpecModel } from "../spec/integrators.mjs";
import {
  parseExpr,
  collectExprIdentifiers,
  evaluateExpr,
  ExprError,
} from "../spec/expr.mjs";

const stages = [
  "observe",
  "predict",
  "manipulate",
  "discover",
  "explain",
  "test",
  "transfer",
];
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
const record = (obj) =>
  Boolean(obj) &&
  typeof obj === "object" &&
  !Array.isArray(obj) &&
  !Object.keys(obj).some((k) => FORBIDDEN.has(k));
function check(ok, message) {
  if (!ok) throw Error("Guided replay failed for " + message);
}

// A misspelled field would otherwise look like a check that passed.
function knownKeys(value, keys, message) {
  const unknown = record(value) ? Object.keys(value).find((k) => !keys.includes(k)) : "";
  check(unknown === undefined, message + (unknown ? " (unknown field " + unknown + ")" : ""));
}

// The state a learner sees first, before touching anything. The player opens
// on the first step's variant, or else on the first preset.
export function openingSettings(spec) {
  const defaults = Object.fromEntries(spec.parameters.map((p) => [p.id, p.default]));
  const variants = spec.variants ?? [];
  const step = spec.steps[0];
  const variant = variants.find((v) => v.name === step.variant) ?? variants[0];
  const settings = { ...defaults, ...variant?.defaults, ...step.sim };
  // Values that tell the presets apart win over the step's own settings.
  if (variant !== variants[0]) {
    for (const [k, value] of Object.entries(variant.defaults ?? {})) {
      if (variants.some((v) => v.defaults?.[k] !== value)) settings[k] = value;
    }
  }
  return settings;
}

const NUMBER = /(?<![\w.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!D\b)/g;
function unmatchedNumbers(text, values) {
  return (text.match(NUMBER) ?? []).filter((raw) => {
    const n = Number(raw.replaceAll(",", ""));
    const slack = 0.5 * 10 ** -(raw.split(".")[1]?.length ?? 0) + 1e-9;
    return !values.some((v) => Math.abs(Math.abs(v) - n) <= slack);
  });
}

// "waitMs == waitMs" is true for every model, so it proves nothing. The right
// answer's expression has to fail for some other set of readouts.
function dependsOnReadouts(ast, ids, state) {
  const changes = [() => 0, (v) => -v, (v) => 2 * v + 1, (v) => v / 2 - 1, () => 1e9, () => -1e9];
  const vary = (targets, change) => testOutcome(ast, {
    ...state,
    ...Object.fromEntries(targets.map((k) => [k, change(Number.isFinite(state[k]) ? state[k] : 1)])),
  });
  return [ids, ...ids.map((k) => [k])].some((targets) => changes.some((change) => !vary(targets, change)));
}

function testOutcome(expr, state) {
  try {
    return Boolean(evaluateExpr(expr, state));
  } catch (err) {
    if (err instanceof ExprError && /outside its domain/i.test(err.message))
      return false;
    throw err;
  }
}

function checkOutput(expected, equations, state, id) {
  knownKeys(expected, ["field", "eq", "unit", "tolerance"], id + " expected readout");
  const { field, eq, unit, tolerance = 0 } = expected;
  const equation = equations.get(field);
  check(
    equation &&
      typeof unit === "string" &&
      unit.trim() === (equation.unit ?? "").trim(),
    id + " field or unit",
  );
  check(
    Number.isFinite(tolerance) && tolerance >= 0 &&
      tolerance <= (eq ? 0.05 * Math.abs(eq) : 0.01),
    id + " tolerance (at most 5% of the expected value, or 0.01 around zero)",
  );
  const result = state[field];
  if (eq === null)
    check(result === null && tolerance === 0, id + " unavailable " + field);
  else
    check(
      Number.isFinite(eq) &&
        Number.isFinite(result) &&
        Math.abs(eq - result) <= tolerance,
      id + " expected " + field,
    );
}

function checkChoice(choice, scenario, equations, name) {
  const expressions = scenario.data.choiceChecks;
  check(
    Array.isArray(expressions) && expressions.length === choice.options.length,
    name + " choice count",
  );
  expressions.forEach((expr, i) => {
    check(typeof expr === "string", name + " expression");
    const ast = parseExpr(expr);
    const ids = [...collectExprIdentifiers(ast)];
    check(
      ids.some((k) => equations.has(k)) &&
        ids.every((k) => Object.hasOwn(scenario.state, k)),
      name + " readout",
    );
    check(
      testOutcome(ast, scenario.state) === (i === choice.correctIndex),
      name + " answer",
    );
    check(
      i !== choice.correctIndex || dependsOnReadouts(ast, ids.filter((k) => equations.has(k)), scenario.state),
      name + " answer must depend on a readout",
    );
  });
}

// What the page needs to run each choice in front of the learner: the settings
// before and after, the step to show and the readouts to compare.
export function guidedMoves(spec) {
  const checks = spec.learningChecks;
  if (checks?.version !== 1) return null;
  const defaults = Object.fromEntries(spec.parameters.map((p) => [p.id, p.default]));
  const find = (id) => checks.scenarios.find((s) => s.id === id);
  // A step can set controls of its own, such as what the scene draws. Start from those.
  const stepOf = (s) => spec.steps.findIndex((x) => x.title.trim() === s.step.trim());
  const view = (s, step = stepOf(s)) => ({
    step,
    variant: s.preset ?? spec.variants?.[0]?.name,
    params: { ...defaults, ...spec.steps[step]?.sim, ...spec.variants?.find((v) => v.name === s.preset)?.defaults, ...s.params },
  });
  const moves = { observe: view(find(checks.stages.observe)) };
  // Try starts with its control where Observe left it, and Discover shows the result it talks about.
  const tried = find(checks.stages.manipulate), found = find(checks.stages.discover), control = Object.keys(tried?.params ?? {})[0];
  if (control) moves.manipulate = { ...view(tried), params: { ...view(tried).params, [control]: moves.observe.params[control] } };
  if (found) moves.discover = view(found);
  for (const stage of ["predict", "transfer"]) {
    if (!spec.learningLoop?.[stage + "Choice"]) continue;
    const after = find(checks.stages[stage]);
    const before = find(after.before ?? checks.stages.observe);
    moves[stage] = { before: view(before, stepOf(after)), after: view(after), watch: after.checks.map((c) => c.field) };
  }
  return moves;
}

// Returns numbers in the later stages that no scenario produces, for a human
// to check. They may be correct derived values such as a difference.
export function replayScenarios(spec) {
  knownKeys(spec.learningChecks, ["version", "stages", "scenarios"], "contract");
  const { version, scenarios, stages: links } = spec.learningChecks;
  check(
    version === 1 &&
      Array.isArray(scenarios) &&
      scenarios.length &&
      scenarios.length <= 64,
    "scenario list",
  );
  check(
    record(links) && Object.keys(links).every((k) => stages.includes(k)),
    "stage map",
  );
  const defaults = Object.fromEntries(
    spec.parameters.map((p) => [p.id, p.default]),
  );
  const equations = new Map(spec.model.equations.map((e) => [e.id, e]));
  const outcomes = new Map(),
    results = new Map();
  for (const data of scenarios) {
    knownKeys(data, ["id", "step", "params", "preset", "caseId", "checks", "accepted", "choiceChecks", "before"], "scenario");
    const { id, step, params = {}, preset, caseId, checks, accepted } = data;
    check(
      typeof id === "string" &&
        /^[a-z][a-z0-9_-]{0,63}$/i.test(id) &&
        !results.has(id),
      "unique scenario ID",
    );
    check(typeof step === "string", id + " step");
    const matches = spec.steps.filter((s) => s.title.trim() === step.trim());
    check(matches.length === 1, id + " step");
    const target = matches[0];
    const variant = spec.variants?.find((v) => v.name === preset);
    check(preset === undefined || variant, id + " preset");
    const base = { ...defaults, ...target.sim, ...variant?.defaults };
    check(
      record(params) &&
        Object.keys(params).every((k) => Object.hasOwn(defaults, k)),
      id + " controls",
    );
    const settings = { ...base, ...params };
    check(
      spec.parameters.every((p) => onGrid(p, settings[p.id])),
      id + " slider grid",
    );
    const state = evaluateSpecModel(spec, settings);
    check(
      Array.isArray(checks) && checks.length && checks.length <= 32,
      id + " expected readouts",
    );
    for (const expected of checks) checkOutput(expected, equations, state, id);
    if (caseId !== undefined) {
      const c = spec.evidence?.cases?.find((c) => c.id === caseId);
      check(
        c &&
          c.step === spec.steps.indexOf(target) &&
          c.checks?.length &&
          (preset === undefined || preset === c.variant) &&
          spec.parameters.every((p) => c.params?.[p.id] === settings[p.id]),
        id + " evidence case",
      );
    }
    if (target.tryOut) {
      check(
        typeof accepted === "boolean" &&
          accepted === testOutcome(target.tryOut.expr, state),
        id + " challenge outcome",
      );
      if (!outcomes.has(target)) outcomes.set(target, new Set());
      outcomes.get(target).add(accepted);
    } else check(accepted === undefined, id + " unexpected outcome");
    results.set(id, { data, settings, state });
  }
  for (const step of spec.steps) {
    if (step.tryOut)
      check(
        outcomes.get(step)?.size === 2,
        step.title + " needs passing and failing scenarios",
      );
  }
  const asked = new Set();
  const visibleValues = ({ data, state }) =>
    [...Object.values(state), ...data.checks.map((c) => c.eq)].filter(Number.isFinite);
  for (const stage of stages) {
    const scenario = results.get(links[stage]);
    check(scenario && spec.learningLoop[stage]?.trim(), stage + " scenario");
    if (stage === "observe") {
      const opening = { ...openingSettings(spec), ...spec.steps.find((s) => s.title.trim() === scenario.data.step.trim())?.sim };
      check(
        spec.parameters.every((p) => scenario.settings[p.id] === opening[p.id]),
        "observation. Use the settings the page opens with",
      );
      const wrong = unmatchedNumbers(spec.learningLoop.observe, visibleValues(scenario));
      check(!wrong.length, "observation text. The opening state has no value " + wrong[0]);
    }
    if (stage === "test")
      check(
        scenario.data.accepted === true,
        "test stage must demonstrate success",
      );
    const choice = spec.learningLoop[stage + "Choice"];
    if (choice) {
      check(!asked.has(scenario), stage + " choice. Give each choice its own scenario");
      asked.add(scenario);
      checkChoice(choice, scenario, equations, stage);
    }
  }
  for (const scenario of results.values()) {
    check(scenario.data.choiceChecks === undefined || asked.has(scenario),
      scenario.data.id + " choiceChecks. No choice uses this scenario");
  }
  for (const { data, settings } of results.values()) {
    if (data.before === undefined) continue;
    const start = results.get(data.before);
    check(asked.has(results.get(data.id)) && start, data.id + " before. Name the scenario a choice starts from");
    check(spec.parameters.some((p) => start.settings[p.id] !== settings[p.id]), data.id + " before. The model has to change");
  }
  const values = [...results.values()].flatMap(visibleValues);
  return Object.entries(spec.learningLoop).flatMap(([stage, text]) => {
    const words = typeof text === "string" ? text : [text.prompt, text.options[text.correctIndex], text.explanation, ...(text.whyNot ?? [])].join(" ");
    return [...new Set(unmatchedNumbers(words, values))].map((n) => stage + " " + n);
  });
}
