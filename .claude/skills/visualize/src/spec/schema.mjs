// Versioned visualize.spec/1 contract, validator, migration helper, and incremental spec mutator.
// Pure JS (zero Node dependencies) so browser, CLI, SDK, and compiler share one source of truth.
import { comparisonIssues } from "./comparison.mjs";
import { depthIssues } from "./depth.mjs";
import { whatIfIssues } from "./whatif.mjs";
import { replayScenarios } from "../validation/guided-scenarios.mjs";
import { assessVisualFeasibility } from "./planning.mjs";
import { normalizeLegacyPid } from "./compatibility.mjs";
import { MODES } from "../contracts/presentation.mjs";
import { evaluateSpecModel, pidContractIssues, TRUSTED_INTEGRATORS } from "./integrators.mjs";
import { collectExprIdentifiers, parseExpr } from "./expr.mjs";
import { cueIssues } from "./speech.mjs";

export const SPEC_SCHEMA = "visualize.spec/1";
export const SPEC_VERSION = "1.0";
export const INTENTS = Object.freeze(["explain", "analyze", "simulate", "hypothesize", "design", "imagine"]);
export const RELATION_KINDS = Object.freeze(["flows-to", "drives", "depends-on", "surrounds", "contains", "validates", "transforms"]);
export const SUPPORTED_CAPABILITIES = Object.freeze([
  "expressions-v1", "layered-diagram-v1", "session-v1", "evidence-v2",
  "visual-plan-v1", "conditional-readouts-v1", "numerical-integrator-v1", "custom-scene-v1", "what-ifs-v1", "comparisons-v1", "depths-v1", "tone-v1",
]);

const ID_RE = /^[a-z][a-z0-9_-]{0,63}$/i;
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
const validId = s => typeof s === "string" && ID_RE.test(s) && !FORBIDDEN.has(s);

export class SpecValidationError extends Error {
  constructor(issues) {
    super(issues.map(i => `${i.code} at ${i.path}: ${i.message}`).join("; "));
    this.name = "SpecValidationError";
    this.code = issues[0]?.code ?? "INVALID_SPEC";
    this.issues = issues;
  }
}

export class SpecError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SpecError";
    this.code = code;
  }
}

const isObj = v => Boolean(v) && typeof v === "object" && !Array.isArray(v) &&
  !Object.keys(v).some(k => FORBIDDEN.has(k));

export function validateSpec(spec, { knownKinds = null } = {}) {
  const issues = [];
  const fail = (code, path, message, suggestion) => issues.push({ code, path, message, ...(suggestion ? { suggestion } : {}) });

  if (!isObj(spec)) {
    throw new SpecValidationError([{ code: "INVALID_TYPE", path: "$", message: "Spec must be a plain JSON object." }]);
  }
  spec = normalizeLegacyPid(spec);
  if (spec.schema !== SPEC_SCHEMA) fail("UNSUPPORTED_SCHEMA", "$.schema", `Expected ${SPEC_SCHEMA}.`, `Set schema to "${SPEC_SCHEMA}".`);
  if (spec.schemaVersion !== SPEC_VERSION) fail("UNSUPPORTED_VERSION", "$.schemaVersion", `Expected schemaVersion "${SPEC_VERSION}".`);
  if (typeof spec.id !== "string" || !ID_RE.test(spec.id)) fail("INVALID_ID", "$.id", "Spec id must match /^[a-z][a-z0-9_-]{0,63}$/i.");
  if (typeof spec.title !== "string" || !spec.title.trim() || spec.title.length > 140) fail("INVALID_TITLE", "$.title", "Title must be 1..140 chars.");
  if (!INTENTS.includes(spec.intent)) fail("INVALID_INTENT", "$.intent", "Intent must be one of " + INTENTS.join(", ") + ".");
  if (typeof spec.domain !== "string" || !ID_RE.test(spec.domain)) fail("INVALID_DOMAIN", "$.domain", "Domain must be a valid identifier.");
  if (spec.engine !== undefined && !["A", "C"].includes(spec.engine)) fail("INVALID_ENGINE", "$.engine", "Engine must be A or C.");
  if (spec.mode !== undefined && !MODES.includes(spec.mode)) fail("INVALID_MODE", "$.mode", "Mode must be interactive or studio.");

  if (spec.requiredCapabilities !== undefined) {
    if (!Array.isArray(spec.requiredCapabilities)) {
      fail("INVALID_CAPABILITIES", "$.requiredCapabilities", "requiredCapabilities must be an array.");
    } else {
      for (const cap of spec.requiredCapabilities) {
        if (!SUPPORTED_CAPABILITIES.includes(cap)) {
          fail("UNSUPPORTED_CAPABILITY", "$.requiredCapabilities", "Unsupported required capability: " + String(cap),
            "Remove the capability or upgrade Visualize.");
        }
      }
    }
  }

  // Entities
  const entityIds = new Set();
  if (!Array.isArray(spec.entities) || !spec.entities.length || spec.entities.length > 64) {
    fail("INVALID_ENTITIES", "$.entities", "Supply 1 to 64 entities.");
  } else {
    spec.entities.forEach((e, i) => {
      const p = `$.entities[${i}]`;
      if (!isObj(e)) { fail("INVALID_ENTITY", p, "Entity must be an object."); return; }
      if (!validId(e.id)) fail("INVALID_ID", p + ".id", "Invalid or forbidden entity ID.");
      else if (entityIds.has(e.id)) fail("DUPLICATE_ID", p + ".id", "Duplicate entity ID: " + e.id);
      else entityIds.add(e.id);
      if (typeof e.kind !== "string" || !ID_RE.test(e.kind)) fail("INVALID_KIND", p + ".kind", "Invalid entity kind.");
      else if (knownKinds && !knownKinds.has(e.kind)) {
        fail("UNKNOWN_COMPONENT", p + ".kind", "Unknown component kind: " + e.kind, "Register the component or use a built-in kind.");
      }
      if (typeof e.label !== "string" || !e.label.trim() || e.label.length > 80) fail("INVALID_LABEL", p + ".label", "Entity label must be 1..80 chars.");
    });
  }

  // Relationships
  if (!Array.isArray(spec.relationships) || spec.relationships.length > 128) {
    fail("INVALID_RELATIONSHIPS", "$.relationships", "relationships must be an array of at most 128 items.");
  } else {
    spec.relationships.forEach((r, i) => {
      const p = `$.relationships[${i}]`;
      if (!isObj(r)) { fail("INVALID_RELATIONSHIP", p, "Relationship must be an object."); return; }
      if (!entityIds.has(r.from)) fail("BROKEN_REF", p + ".from", "Unknown source entity: " + String(r.from));
      if (!entityIds.has(r.to)) fail("BROKEN_REF", p + ".to", "Unknown target entity: " + String(r.to));
      if (!RELATION_KINDS.includes(r.kind)) fail("INVALID_RELATION_KIND", p + ".kind", "Kind must be one of " + RELATION_KINDS.join(", "));
    });
  }

  // Parameters
  const paramIds = new Set();
  const defaultParams = {};
  if (!Array.isArray(spec.parameters) || spec.parameters.length > 16) {
    fail("INVALID_PARAMETERS", "$.parameters", "parameters must be an array of at most 16 items.");
  } else {
    spec.parameters.forEach((c, i) => {
      const p = `$.parameters[${i}]`;
      if (!isObj(c)) { fail("INVALID_PARAMETER", p, "Parameter must be an object."); return; }
      if (!validId(c.id)) fail("INVALID_ID", p + ".id", "Invalid or forbidden parameter ID.");
      else if (paramIds.has(c.id)) fail("DUPLICATE_ID", p + ".id", "Duplicate parameter ID: " + c.id);
      else paramIds.add(c.id);
      if (typeof c.label !== "string" || !c.label.trim()) fail("INVALID_LABEL", p + ".label", "Parameter label required.");
      if (![c.min, c.max, c.step, c.default].every(Number.isFinite) || c.step <= 0 || c.min >= c.max || c.default < c.min || c.default > c.max) {
        fail("INVALID_RANGE", p, "Parameter requires finite min < max, step > 0, and default within [min, max].");
      } else {
        defaultParams[c.id] = c.default;
        if (c.states !== undefined && (!Array.isArray(c.states) || c.states.length !== Math.round((c.max - c.min) / c.step) + 1 ||
            c.states.length > 6 || c.states.some(s => typeof s !== "string" || !s.trim() || s.length > 12))) {
          fail("INVALID_STATES", p + ".states", "Name every stop of the slider in up to 12 characters, for 6 stops or fewer.");
        }
      }
    });
  }

  // Model & constrained equations
  const declaredVars = new Set(paramIds);
  if (!isObj(spec.model)) {
    fail("INVALID_MODEL", "$.model", "Spec requires a model object with assumptions, equations and limits.");
  } else {
    if (!Array.isArray(spec.model.assumptions) || !spec.model.assumptions.length) {
      fail("MISSING_ASSUMPTIONS", "$.model.assumptions", "Declare at least one model assumption.");
    }
    if (!Array.isArray(spec.model.limits) || !spec.model.limits.length) {
      fail("MISSING_LIMITS", "$.model.limits", "Declare at least one model limit.");
    }
    if (spec.model.constants !== undefined) {
      if (!Array.isArray(spec.model.constants) || spec.model.constants.length > 32) {
        fail("INVALID_CONSTANTS", "$.model.constants", "constants must be an array of at most 32 items.");
      } else {
        spec.model.constants.forEach((c, i) => {
          const p = `$.model.constants[${i}]`;
          if (!isObj(c) || !validId(c.id) || declaredVars.has(c.id)) {
            fail("INVALID_CONSTANT", p + ".id", "Constant requires a unique valid identifier.");
            return;
          }
          if (!Number.isFinite(c.value)) fail("INVALID_CONSTANT", p + ".value", "Constant value must be finite.");
          declaredVars.add(c.id);
        });
      }
    }
    if (spec.model.integrator !== undefined) {
      if (!Array.isArray(spec.requiredCapabilities) || !spec.requiredCapabilities.includes("numerical-integrator-v1") ||
          !TRUSTED_INTEGRATORS.includes(spec.model.integrator)) {
        fail("INVALID_INTEGRATOR", "$.model.integrator", "model.integrator requires numerical-integrator-v1 and a trusted integrator ID.");
      }
    }
    if (spec.model.integrator === "pid-second-order-v1") {
      for (const issue of pidContractIssues(spec)) fail(issue.code, issue.path, issue.message);
    }
    if (Array.isArray(spec.model.equations)) {
      spec.model.equations.forEach((eq, i) => {
        const p = `$.model.equations[${i}]`;
        if (!isObj(eq) || !validId(eq.id) || declaredVars.has(eq.id)) {
          fail("INVALID_EQUATION", p + ".id", "Equation requires a unique valid identifier.");
          return;
        }
        if (spec.model.integrator) {
          declaredVars.add(eq.id);
          return;
        }
        if (eq.readout !== undefined && typeof eq.readout !== "boolean") fail("INVALID_EQUATION", p + ".readout", "readout must be true or false.");
        if (eq.output !== undefined) fail("INVALID_INTEGRATOR_OUTPUT", p, "An output requires an integrator.");
        try {
          const ast = parseExpr(eq.expr);
          for (const v of collectExprIdentifiers(ast)) {
            if (!declaredVars.has(v)) fail("UNKNOWN_VARIABLE", p + ".expr", `Variable "${v}" is not declared before equation "${eq.id}".`);
          }
        } catch (err) {
          fail("INVALID_EXPR", p + ".expr", err.message);
        }
        if (eq.definedWhen !== undefined) {
          if (!Array.isArray(spec.requiredCapabilities) || !spec.requiredCapabilities.includes("conditional-readouts-v1") || typeof eq.definedWhen !== "string" ||
              typeof eq.unavailable !== "string" || !eq.unavailable.trim() || eq.unavailable.length > 48) {
            fail("INVALID_DOMAIN", p, "A guarded equation needs conditional-readouts-v1, definedWhen and a short unavailable label.");
          } else {
            try {
              for (const v of collectExprIdentifiers(parseExpr(eq.definedWhen))) {
                if (!declaredVars.has(v)) fail("UNKNOWN_VARIABLE", p + ".definedWhen", "Unknown variable " + v);
              }
            } catch (err) {
              fail("INVALID_EXPR", p + ".definedWhen", err.message);
            }
          }
        }
        declaredVars.add(eq.id);
      });
      if (!issues.length) {
        try { evaluateSpecModel(spec, defaultParams); }
        catch (err) { fail("MODEL_EVAL_ERROR", "$.model.equations", "Default parameters failed model evaluation: " + err.message); }
      }
    }
  }

  // Variants
  const variantNames = new Set();
  if (spec.variants !== undefined) {
    if (!Array.isArray(spec.variants) || !spec.variants.length) {
      fail("INVALID_VARIANTS", "$.variants", "variants must be a nonempty array when provided.");
    } else {
      spec.variants.forEach((v, i) => {
        const p = `$.variants[${i}]`;
        if (!isObj(v) || typeof v.name !== "string" || !ID_RE.test(v.name) || variantNames.has(v.name)) {
          fail("INVALID_VARIANT", p + ".name", "Variant requires a unique valid name.");
        } else variantNames.add(v.name);
        if (v?.defaults !== undefined) {
          if (!isObj(v.defaults)) {
            fail("INVALID_VARIANT_DEFAULT", p + ".defaults", "Variant defaults must be a plain object without forbidden keys.");
          } else {
            for (const [k, val] of Object.entries(v.defaults)) {
              if (!paramIds.has(k) || !Number.isFinite(val)) fail("INVALID_VARIANT_DEFAULT", p + ".defaults." + k, "Unknown or non-finite variant default.");
            }
          }
        }
      });
    }
  }

  // Steps
  if (!Array.isArray(spec.steps) || !spec.steps.length || spec.steps.length > 16) {
    fail("INVALID_STEPS", "$.steps", "Supply 1 to 16 steps.");
  } else {
    spec.steps.forEach((s, i) => {
      const p = `$.steps[${i}]`;
      if (!isObj(s) || typeof s.title !== "string" || !s.title.trim() || typeof s.narration !== "string" || !s.narration.trim()) {
        fail("INVALID_STEP", p, "Each step requires title and narration.");
        return;
      }
      if (Array.isArray(s.focus)) {
        for (const id of s.focus) if (!entityIds.has(id)) fail("BROKEN_REF", p + ".focus", "Unknown focus entity: " + id);
      }
      if (Array.isArray(s.callouts)) {
        if (s.callouts.length > 2) fail("CALLOUT_BUDGET", p + ".callouts", "At most 2 callouts per step.");
        for (const c of s.callouts) {
          if (!entityIds.has(c?.target)) fail("BROKEN_REF", p + ".callouts", "Unknown callout entity: " + String(c?.target));
        }
      }
      if (s.tryOut) {
        if (!isObj(s.tryOut) || typeof s.tryOut.prompt !== "string" || typeof s.tryOut.expr !== "string") {
          fail("INVALID_TRYOUT", p + ".tryOut", "tryOut requires prompt and constrained expr.");
        } else {
          try {
            const ast = parseExpr(s.tryOut.expr);
            for (const v of collectExprIdentifiers(ast)) {
              if (!declaredVars.has(v)) fail("UNKNOWN_VARIABLE", p + ".tryOut.expr", `Unknown tryOut variable "${v}".`);
            }
          } catch (err) {
            fail("INVALID_EXPR", p + ".tryOut.expr", err.message);
          }
        }
      }
    });
  }

  // Claims
  const claimIds = new Set();
  if (Array.isArray(spec.claims)) {
    spec.claims.forEach((c, i) => {
      const p = `$.claims[${i}]`;
      if (!isObj(c) || typeof c.id !== "string" || !ID_RE.test(c.id) || claimIds.has(c.id)) {
        fail("INVALID_CLAIM", p + ".id", "Claim requires a unique valid id.");
      } else claimIds.add(c.id);
      if (Array.isArray(c?.entityIds)) {
        for (const id of c.entityIds) if (!entityIds.has(id)) fail("BROKEN_REF", p + ".entityIds", "Unknown claim entity: " + id);
      }
    });
  }
  for (const e of spec.entities ?? []) {
    for (const cid of e?.claimIds ?? []) {
      if (!claimIds.has(cid)) fail("BROKEN_REF", `$.entities[${e.id}].claimIds`, "Unknown claim ID: " + cid);
    }
  }
  for (const r of spec.relationships ?? []) {
    for (const cid of r?.claimIds ?? []) {
      if (!claimIds.has(cid)) fail("BROKEN_REF", `$.relationships.claimIds`, "Unknown claim ID: " + cid);
    }
  }

  // Optional Brilliant-style learning loop (observe -> predict -> manipulate -> discover -> explain -> test -> transfer)
  if (spec.learningLoop !== undefined) {
    if (!isObj(spec.learningLoop)) {
      fail("INVALID_LEARNING_LOOP", "$.learningLoop", "learningLoop must be a plain object.");
    } else {
      const allowedStages = new Set(["observe", "predict", "manipulate", "discover", "explain", "test", "transfer"]);
      const choiceStages = new Set(["predictChoice", "transferChoice"]);
      for (const [k, val] of Object.entries(spec.learningLoop)) {
        if (choiceStages.has(k)) {
          const p = "$.learningLoop." + k;
          if (!isObj(val)) {
            fail("INVALID_LEARNING_LOOP", p, `${k} must be a plain object.`);
          } else {
            if (typeof val.prompt !== "string" || !val.prompt.trim() || val.prompt.length > 260) {
              fail("INVALID_LEARNING_LOOP", p + ".prompt", `${k}.prompt must be 1..260 chars.`);
            }
            if (!Array.isArray(val.options) || val.options.length < 2 || val.options.length > 5 || val.options.some(opt => typeof opt !== "string" || !opt.trim() || opt.length > 200)) {
              fail("INVALID_LEARNING_LOOP", p + ".options", `${k}.options must be 2..5 non-empty strings (<=200 chars).`);
            }
            if (!Number.isInteger(val.correctIndex) || !Array.isArray(val.options) || val.correctIndex < 0 || val.correctIndex >= val.options.length) {
              fail("INVALID_LEARNING_LOOP", p + ".correctIndex", `${k}.correctIndex must be an integer indexing options.`);
            }
            if (typeof val.explanation !== "string" || !val.explanation.trim() || val.explanation.length > 360) {
              fail("INVALID_LEARNING_LOOP", p + ".explanation", `${k}.explanation must be 1..360 chars.`);
            }
            if (val.whyNot !== undefined && !(Array.isArray(val.whyNot) && val.whyNot.length === val.options?.length &&
                val.whyNot.every((w, i) => i === val.correctIndex ? w === null : typeof w === "string" && w.trim() && w.length <= 220) &&
                new Set(val.whyNot).size === val.whyNot.length)) {
              fail("INVALID_LEARNING_LOOP", p + ".whyNot", `${k}.whyNot needs one different reason per wrong option (<=220 chars) and null for the right one.`);
            }
          }
        } else if (!allowedStages.has(k)) {
          fail("INVALID_LEARNING_LOOP", "$.learningLoop." + k, "Unknown learningLoop stage: " + k);
        } else if (typeof val !== "string" || !val.trim() || val.length > 320) {
          fail("INVALID_LEARNING_LOOP", "$.learningLoop." + k, "Learning loop stage must be 1..320 chars.");
        }
      }
    }
  }

  if (!issues.length && spec.whatIfs !== undefined) {
    for (const [path, message] of whatIfIssues(spec, params => evaluateSpecModel(spec, params))) fail("INVALID_WHAT_IF", path, message);
  }

  if (!issues.length && spec.comparisons !== undefined) {
    for (const [path, message] of comparisonIssues(spec, params => evaluateSpecModel(spec, params))) fail("INVALID_COMPARISON", path, message);
  }
  if (!issues.length && spec.depths !== undefined) {
    const run = params => evaluateSpecModel(spec, params);
    for (const [path, message] of depthIssues(spec, worded => [...whatIfIssues(worded, run), ...comparisonIssues(worded, run)])) fail("INVALID_DEPTH", path, message);
  }
  if (!issues.length && spec.tone !== undefined) {
    const units = Object.fromEntries([...spec.parameters, ...spec.model.equations].map(x => [x.id, x.unit])), t = spec.tone;
    if (!spec.requiredCapabilities?.includes("tone-v1")) fail("INVALID_TONE", "$.tone", "Require tone-v1 to use tone.");
    if (!isObj(t) || Object.keys(t).some(k => k !== "hz" && k !== "db")) fail("INVALID_TONE", "$.tone", "tone takes hz and db, each the id of a model value.");
    else for (const [key, unit] of [["hz", "Hz"], ["db", "dB"]]) if (units[t[key]] !== unit) fail("INVALID_TONE", "$.tone." + key, `Name a value measured in ${unit}.`);
  }
  if (!issues.length) for (const [path, message] of cueIssues(spec)) fail("INVALID_CUE", path, message);
  for (const [i, p] of (Array.isArray(spec.parameters) ? spec.parameters : []).entries()) {
    if (p?.slider !== undefined && p.slider !== false) fail("INVALID_PARAMETER", `$.parameters[${i}].slider`, "slider may only be false.");
    if (p?.showWhen === undefined) continue;
    try {
      for (const v of collectExprIdentifiers(parseExpr(p.showWhen))) if (!declaredVars.has(v)) throw Error("Unknown variable " + v);
    } catch (err) { fail("INVALID_EXPR", `$.parameters[${i}].showWhen`, err.message); }
  }

  if (!issues.length && spec.learningChecks?.version !== undefined) {
    try {
      if (!spec.learningLoop) throw Error("Supply a learning loop with the scenario contract.");
      replayScenarios(spec);
    } catch (error) {
      fail("INVALID_GUIDED_SCENARIOS", "$.learningChecks", error.message);
    }
  }

  if (!issues.length && (spec.visual !== undefined || spec.requiredCapabilities?.includes("visual-plan-v1"))) {
    const plan = assessVisualFeasibility(spec);
    if (plan.status !== "ready" && plan.status !== "legacy") fail("INVALID_VISUAL", "$.visual", plan.reason, plan.next);
  }
  if (issues.length) throw new SpecValidationError(issues);
  return spec;
}

export function applySpecEdit(spec, edit, { dryRun = false, knownKinds = null } = {}) {
  validateSpec(spec, { knownKinds });
  const currentRev = Number.isSafeInteger(spec.revision) ? spec.revision : 0;
  if (!isObj(edit) || !Number.isSafeInteger(edit.baseRevision) || edit.baseRevision !== currentRev) {
    throw new SpecError("CONFLICT", `Spec revision mismatch (expected ${currentRev}).`);
  }
  const next = structuredClone(spec);
  let diff;

  if (edit.op === "add_entity") {
    if (!isObj(edit.entity)) throw new SpecError("INVALID_INPUT", "add_entity requires entity.");
    next.entities.push(structuredClone(edit.entity));
    diff = { op: edit.op, addedEntity: edit.entity.id };
  } else if (edit.op === "remove_entity") {
    const id = edit.id;
    if (!next.entities.some(e => e.id === id)) throw new SpecError("NOT_FOUND", "Entity not found: " + String(id));
    next.entities = next.entities.filter(e => e.id !== id);
    if (edit.cascade) {
      next.relationships = next.relationships.filter(r => r.from !== id && r.to !== id);
      for (const s of next.steps) {
        if (Array.isArray(s.focus)) s.focus = s.focus.filter(f => f !== id);
        if (Array.isArray(s.callouts)) s.callouts = s.callouts.filter(c => c.target !== id);
      }
      for (const c of next.claims ?? []) {
        if (Array.isArray(c.entityIds)) c.entityIds = c.entityIds.filter(x => x !== id);
      }
    }
    diff = { op: edit.op, removedEntity: id, cascade: Boolean(edit.cascade) };
  } else if (edit.op === "connect_entities") {
    if (!isObj(edit.relationship)) throw new SpecError("INVALID_INPUT", "connect_entities requires relationship.");
    next.relationships.push(structuredClone(edit.relationship));
    diff = { op: edit.op, addedRelationship: `${edit.relationship.from}->${edit.relationship.to}` };
  } else if (edit.op === "disconnect_entities") {
    const before = next.relationships.length;
    next.relationships = next.relationships.filter(r => !(r.from === edit.from && r.to === edit.to && (!edit.kind || r.kind === edit.kind)));
    if (next.relationships.length === before) throw new SpecError("NOT_FOUND", "Relationship not found.");
    diff = { op: edit.op, removedRelationship: `${edit.from}->${edit.to}` };
  } else if (edit.op === "update_entity") {
    const target = next.entities.find(e => e.id === edit.id);
    if (!target) throw new SpecError("NOT_FOUND", "Entity not found: " + String(edit.id));
    const prev = structuredClone(target);
    if (edit.label !== undefined) target.label = edit.label;
    if (edit.description !== undefined) target.description = edit.description;
    if (edit.props !== undefined) target.props = { ...(target.props ?? {}), ...edit.props };
    if (edit.inferred !== undefined) target.inferred = Boolean(edit.inferred);
    diff = { op: edit.op, id: edit.id, before: prev, after: structuredClone(target) };
  } else if (edit.op === "set_assumption") {
    if (typeof edit.text !== "string" || !edit.text.trim()) throw new SpecError("INVALID_INPUT", "set_assumption requires text.");
    if (Number.isSafeInteger(edit.index) && edit.index >= 0 && edit.index < next.model.assumptions.length) {
      const before = next.model.assumptions[edit.index];
      next.model.assumptions[edit.index] = edit.text.trim();
      diff = { op: edit.op, index: edit.index, before, after: next.model.assumptions[edit.index] };
    } else {
      next.model.assumptions.push(edit.text.trim());
      diff = { op: edit.op, added: edit.text.trim() };
    }
  } else if (edit.op === "add_equation") {
    if (!isObj(edit.equation)) throw new SpecError("INVALID_INPUT", "add_equation requires equation.");
    next.model.equations = [...(next.model.equations ?? []), structuredClone(edit.equation)];
    diff = { op: edit.op, addedEquation: edit.equation.id };
  } else {
    throw new SpecError("INVALID_INPUT", "Unsupported spec edit op: " + String(edit.op));
  }

  next.revision = currentRev + 1;
  validateSpec(next, { knownKinds });
  return { spec: next, diff, dryRun: Boolean(dryRun) };
}
