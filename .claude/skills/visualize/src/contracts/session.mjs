// Pure, zero-Node-dependency contract for portable visualize.session/1 records.
// Shared identically across the offline browser player, SDK, CLI, and MCP.
import { controlPatch, MODES } from "./presentation.mjs";

export const SESSION_SCHEMA = "visualize.session/1";
export const MAX_SESSION_BYTES = 48 * 1024;
export const MAX_HISTORY = 32;
export const MAX_OVERLAY_VARIANTS = 6;
export const MAX_NOTES = 32;
export const MAX_REVISION = 1_000_000_000;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SHA256_RE = /^[a-f0-9]{64}$/;
const VARIANT_NAME_RE = /^[a-z][a-z0-9_-]{0,39}$/;
const NOTE_ID_RE = /^note-[1-9]\d{0,5}$/;
const NOTE_KINDS = ["step", "callout", "claim", "variant"];
const THEMES = ["light", "dark"];
const AUTHORS = ["user", "agent"];
const OPS = ["set_view", "set_baseline", "clear_baseline", "add_variant", "update_step_copy", "add_note", "remove_note"];
const encoder = new TextEncoder();

export class SessionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SessionError";
    this.code = code;
  }
}

const isPlainObject = v => Boolean(v) && typeof v === "object" && !Array.isArray(v) &&
  !Object.getOwnPropertyNames(v).some(k => FORBIDDEN_KEYS.has(k));

function assertNoForbiddenKeys(value, depth = 0) {
  if (depth > 20) throw new SessionError("INVALID_INPUT", "Session nesting depth exceeded.");
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) assertNoForbiddenKeys(item, depth + 1);
    return;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new SessionError("INVALID_INPUT", "Forbidden prototype detected in session object.");
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new SessionError("INVALID_INPUT", "Forbidden key " + key + " in session.");
    }
    assertNoForbiddenKeys(value[key], depth + 1);
  }
}

function exactKeys(obj, required, optional = []) {
  if (!isPlainObject(obj)) return false;
  const allowed = new Set([...required, ...optional]);
  for (const k of required) if (!Object.hasOwn(obj, k)) return false;
  for (const k of Object.keys(obj)) if (!allowed.has(k)) return false;
  return true;
}

function cleanText(value, max, field) {
  if (typeof value !== "string") throw new SessionError("INVALID_INPUT", field + " must be text.");
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(trimmed)) {
    throw new SessionError("INVALID_INPUT", field + " must be nonempty text up to " + max + " characters.");
  }
  return trimmed;
}

const plainParams = raw => {
  const out = {};
  for (const k of Object.keys(raw).sort()) out[k] = raw[k];
  return out;
};

function validateControlValues(config, raw, { allowEmpty = false } = {}) {
  if (!isPlainObject(raw)) throw new SessionError("INVALID_CONTROL", "Control values must be an object.");
  const entries = Object.entries(raw);
  if (!entries.length) {
    if (allowEmpty) return {};
    throw new SessionError("INVALID_CONTROL", "Supply at least one declared control value.");
  }
  const controls = Array.isArray(config.controls) ? config.controls : [];
  const patch = controlPatch(controls, entries);
  if (!patch) {
    throw new SessionError("INVALID_CONTROL", "Control values must match declared control IDs, ranges and steps.");
  }
  return plainParams(patch);
}

export function knownCalloutTargets(config) {
  const targets = new Set();
  for (const step of config.steps ?? []) {
    for (const part of step.focus ?? []) if (typeof part === "string" && part) targets.add(part);
    for (const c of step.callouts ?? []) if (typeof c?.target === "string" && c.target) targets.add(c.target);
  }
  return targets;
}

// Parts a session may hide or frame. The browser also checks them against the scene.
export function knownSceneParts(config) {
  const parts = knownCalloutTargets(config);
  for (const step of config.steps ?? []) for (const id of step.reveal ?? []) if (typeof id === "string" && id) parts.add(id);
  return parts;
}

// What the viewer sees beyond the authored step: hidden parts, and either parts
// to frame or an authored camera, and an optional finish. It replaces the step's own reveal and camera.
function validateScene(config, scene) {
  if (scene === null) return null;
  if (!exactKeys(scene, [], ["hidden", "frame", "camera", "finish"]) || !Object.keys(scene).length) {
    throw new SessionError("INVALID_INPUT", "scene accepts hidden, frame, camera and finish.");
  }
  const parts = knownSceneParts(config);
  const clean = {};
  for (const key of ["hidden", "frame"]) {
    if (scene[key] === undefined) continue;
    const ids = scene[key];
    if (!Array.isArray(ids) || ids.length > parts.size || new Set(ids).size !== ids.length || ids.some(id => !parts.has(id))) {
      throw new SessionError("INVALID_INPUT", "scene." + key + " must list parts from: " + [...parts].join(", ") + ".");
    }
    clean[key] = [...ids];
  }
  if (clean.hidden && clean.hidden.length >= parts.size) throw new SessionError("INVALID_INPUT", "Leave at least one part visible.");
  if (clean.frame) {
    if (!clean.frame.length || scene.camera !== undefined) throw new SessionError("INVALID_INPUT", "Frame at least one part, or name a camera, not both.");
    const gone = clean.frame.find(id => clean.hidden?.includes(id));
    if (gone) throw new SessionError("INVALID_INPUT", "Cannot frame " + gone + " while it is hidden.");
  }
  if (scene.camera !== undefined) {
    const cameras = [...new Set((config.steps ?? []).map(s => s.camera?.preset).filter(Boolean))];
    if (!cameras.includes(scene.camera)) throw new SessionError("INVALID_INPUT", "scene.camera must be one of: " + cameras.join(", ") + ".");
    clean.camera = scene.camera;
  }
  if (scene.finish !== undefined) {
    if (scene.finish !== "steel") throw new SessionError("INVALID_INPUT", "scene.finish must be steel.");
    clean.finish = scene.finish;
  }
  return clean;
}

export function knownFocusEntities(config) {
  const entities = knownCalloutTargets(config);
  for (const c of config.controls ?? []) if (c?.id) entities.add(c.id);
  for (const t of config.telemetry ?? []) if (t?.id) entities.add(t.id);
  for (const claim of config.evidence?.claims ?? []) if (claim?.id) entities.add(claim.id);
  return entities;
}

function builtInVariants(config) {
  const list = Array.isArray(config.variants) && config.variants.length
    ? config.variants : [{ name: "default", label: "Default", defaults: {} }];
  return list;
}

export function resolveVariantRecord(config, overlays, name) {
  const builtIns = builtInVariants(config);
  const direct = builtIns.find(v => v.name === name);
  if (direct) return { builtIn: true, name: direct.name, baseVariant: direct.name, defaults: direct.defaults ?? {} };
  const custom = (overlays?.variants ?? []).find(v => v.name === name);
  if (custom) {
    const base = builtIns.find(v => v.name === custom.baseVariant);
    if (!base) throw new SessionError("INVALID_VARIANT", "Overlay variant references an unknown baseVariant.");
    return { builtIn: false, name: custom.name, baseVariant: base.name, defaults: { ...(base.defaults ?? {}), ...custom.defaults } };
  }
  throw new SessionError("INVALID_VARIANT", "Unknown variant " + String(name) + ".");
}

function checkStepVariantCompatibility(config, overlays, stepIndex, variantName) {
  const step = config.steps?.[stepIndex];
  if (!step) throw new SessionError("INVALID_STEP", "Step index out of range.");
  const rec = resolveVariantRecord(config, overlays, variantName);
  if (step.variant && rec.baseVariant !== step.variant) {
    throw new SessionError("INVALID_INPUT", "Variant " + variantName + " is incompatible with step " + stepIndex + " (requires " + step.variant + ").");
  }
  return rec;
}

export function resolveVariantParams(config, overlays, variantName, overrides) {
  const controls = Array.isArray(config.controls) ? config.controls : [];
  const rec = resolveVariantRecord(config, overlays, variantName);
  const base = {};
  for (const c of controls) {
    if (Object.hasOwn(rec.defaults, c.id) && Number.isFinite(rec.defaults[c.id])) base[c.id] = rec.defaults[c.id];
    else if (Array.isArray(c.values) && c.values.length) base[c.id] = c.values[0];
    else if (Number.isFinite(c.min)) base[c.id] = c.min;
  }
  if (overrides !== undefined) {
    const patch = validateControlValues(config, overrides, { allowEmpty: true });
    Object.assign(base, patch);
  }
  return controls.length ? validateControlValues(config, base, { allowEmpty: true }) : {};
}

export function resolveEffectiveParams(config, overlays, stepIndex, variantName, overrides, { answering = false } = {}) {
  const controls = Array.isArray(config.controls) ? config.controls : [];
  const step = config.steps?.[stepIndex];
  if (!step) throw new SessionError("INVALID_STEP", "Step index out of range.");
  const builtIns = builtInVariants(config);
  const rec = checkStepVariantCompatibility(config, overlays, stepIndex, variantName);
  const combined = { ...(rec.defaults ?? {}), ...(step.sim ?? {}) };
  // Mirror Director: keep distinguishing defaults of non-default variants across steps.
  if (builtIns.length > 1 && rec.baseVariant !== builtIns[0].name) {
    const first = builtIns[0].defaults ?? {};
    const base = builtIns.find(v => v.name === rec.baseVariant)?.defaults ?? {};
    for (const [k, v] of Object.entries(base)) {
      // A preset chosen on this step also brings its own picture.
      if (first[k] !== v || (answering && config.spec && controls.find(c => c.id === k)?.hidden)) combined[k] = v;
    }
  }
  if (!rec.builtIn) Object.assign(combined, rec.defaults);
  const base = {};
  for (const c of controls) {
    if (Object.hasOwn(combined, c.id) && Number.isFinite(combined[c.id])) base[c.id] = combined[c.id];
    else if (Array.isArray(c.values) && c.values.length) base[c.id] = c.values[0];
    else if (Number.isFinite(c.min)) base[c.id] = c.min;
  }
  if (overrides !== undefined) {
    const patch = validateControlValues(config, overrides, { allowEmpty: true });
    Object.assign(base, patch);
  }
  return controls.length ? validateControlValues(config, base, { allowEmpty: true }) : {};
}

function validateStepCopyEntry(config, stepKey, entry, allVariantNames) {
  if (!/^(?:0|[1-9]\d*)$/.test(stepKey) || Number(stepKey) >= (config.steps?.length ?? 0)) {
    throw new SessionError("INVALID_STEP", "Invalid stepCopy key " + stepKey + ".");
  }
  if (!exactKeys(entry, [], ["title", "narration", "narrationByVariant", "callouts"]) || !Object.keys(entry).length) {
    throw new SessionError("INVALID_INPUT", "stepCopy entry must modify title, narration, narrationByVariant or callouts.");
  }
  const clean = {};
  if (entry.title !== undefined) clean.title = cleanText(entry.title, 140, "title");
  if (entry.narration !== undefined) clean.narration = cleanText(entry.narration, 1200, "narration");
  if (entry.narrationByVariant !== undefined) {
    if (!isPlainObject(entry.narrationByVariant) || !Object.keys(entry.narrationByVariant).length) {
      throw new SessionError("INVALID_INPUT", "narrationByVariant must be a nonempty object.");
    }
    const map = {};
    for (const [k, v] of Object.entries(entry.narrationByVariant)) {
      if (!allVariantNames.has(k)) throw new SessionError("INVALID_VARIANT", "Unknown variant in narrationByVariant: " + k);
      map[k] = cleanText(v, 1200, "narrationByVariant." + k);
    }
    clean.narrationByVariant = map;
  }
  if (entry.callouts !== undefined) {
    if (!Array.isArray(entry.callouts) || entry.callouts.length > 2) {
      throw new SessionError("INVALID_INPUT", "stepCopy callouts accepts at most 2 callouts per step.");
    }
    const validTargets = knownCalloutTargets(config);
    clean.callouts = entry.callouts.map(c => {
      if (!exactKeys(c, ["target", "label"], ["place"])) {
        throw new SessionError("INVALID_INPUT", "Each callout needs target and label.");
      }
      if (typeof c.target !== "string" || !validTargets.has(c.target)) {
        throw new SessionError("INVALID_INPUT", "Unknown callout target " + String(c.target) + ".");
      }
      const item = { target: c.target, label: cleanText(c.label, 80, "callout.label") };
      if (c.place !== undefined) {
        if (!["top", "bottom", "left", "right"].includes(c.place)) {
          throw new SessionError("INVALID_INPUT", "Invalid callout placement.");
        }
        item.place = c.place;
      }
      return item;
    });
  }
  return clean;
}

function validateNoteTarget(config, overlays, target) {
  if (!exactKeys(target, ["kind", "id"]) || !NOTE_KINDS.includes(target.kind) || typeof target.id !== "string") {
    throw new SessionError("INVALID_INPUT", "Note target requires a valid kind and id.");
  }
  if (target.kind === "step") {
    if (!/^(?:0|[1-9]\d*)$/.test(target.id) || Number(target.id) >= (config.steps?.length ?? 0)) {
      throw new SessionError("INVALID_INPUT", "Note target step out of range.");
    }
  } else if (target.kind === "callout") {
    if (!knownCalloutTargets(config).has(target.id)) {
      throw new SessionError("INVALID_INPUT", "Unknown callout note target " + target.id + ".");
    }
  } else if (target.kind === "claim") {
    if (!(config.evidence?.claims ?? []).some(c => c.id === target.id)) {
      throw new SessionError("INVALID_INPUT", "Unknown claim note target " + target.id + ".");
    }
  } else if (target.kind === "variant") {
    resolveVariantRecord(config, overlays, target.id);
  }
  return { kind: target.kind, id: target.id };
}

function validateBaseline(config, overlays, baseline) {
  if (baseline === null) return null;
  if (!exactKeys(baseline, ["label", "variant", "params"])) {
    throw new SessionError("INVALID_INPUT", "Baseline must include label, variant and params.");
  }
  const label = cleanText(baseline.label, 60, "baseline.label");
  resolveVariantRecord(config, overlays, baseline.variant);
  const params = validateControlValues(config, baseline.params, { allowEmpty: !(config.controls?.length) });
  return { label, variant: baseline.variant, params };
}

// A depth rewords the lesson. The lesson as written is stored as no depth at all.
function validateDepth(config, depth) {
  if (depth === null) return null;
  const found = (config.spec?.depths ?? []).find(d => d.id === depth);
  if (!found) throw new SessionError("INVALID_INPUT", "This lesson has no depth " + String(depth) + ".");
  return found.steps ? depth : null;
}

function validateViewObject(config, overlays, v) {
  if (!exactKeys(v, ["step", "variant", "mode", "muted", "theme", "params", "focusEntity"], ["scene", "depth"])) {
    throw new SessionError("INVALID_INPUT", "Invalid session view.");
  }
  if (!Number.isSafeInteger(v.step) || v.step < 0 || v.step >= (config.steps?.length ?? 0)) {
    throw new SessionError("INVALID_STEP", "Session step out of range.");
  }
  checkStepVariantCompatibility(config, overlays, v.step, v.variant);
  if (config.mode) {
    if (!MODES.includes(v.mode)) throw new SessionError("INVALID_INPUT", "Mode must be interactive or studio.");
  } else if (v.mode !== null) {
    throw new SessionError("INVALID_INPUT", "Legacy no-mode lessons require view.mode to be null.");
  }
  if (typeof v.muted !== "boolean") throw new SessionError("INVALID_INPUT", "view.muted must be boolean.");
  if (!THEMES.includes(v.theme)) throw new SessionError("INVALID_INPUT", "view.theme must be light or dark.");
  validateControlValues(config, v.params, { allowEmpty: !(config.controls?.length) });
  if (v.focusEntity !== null && (typeof v.focusEntity !== "string" || !knownFocusEntities(config).has(v.focusEntity))) {
    throw new SessionError("INVALID_INPUT", "Unknown focusEntity " + String(v.focusEntity) + ".");
  }
  if (v.scene !== undefined) validateScene(config, v.scene);
  if (v.depth !== undefined && validateDepth(config, v.depth) !== v.depth) throw new SessionError("INVALID_INPUT", "view.depth must name a reworded depth.");
  return v;
}

function validateOverlayVariantRecord(config, builtInNames, v) {
  if (!exactKeys(v, ["name", "label", "baseVariant", "defaults"]) ||
      typeof v.name !== "string" || !VARIANT_NAME_RE.test(v.name) || builtInNames.has(v.name) ||
      typeof v.baseVariant !== "string" || !builtInNames.has(v.baseVariant)) {
    throw new SessionError("INVALID_VARIANT", "Invalid overlay variant.");
  }
  cleanText(v.label, 48, "variant.label");
  validateControlValues(config, v.defaults, { allowEmpty: !(config.controls?.length) });
  return v;
}

function validateNoteRecord(config, overlays, note) {
  if (!exactKeys(note, ["id", "target", "text", "author"]) ||
      typeof note.id !== "string" || !NOTE_ID_RE.test(note.id) ||
      !AUTHORS.includes(note.author)) {
    throw new SessionError("INVALID_INPUT", "Invalid session note.");
  }
  validateNoteTarget(config, overlays, note.target);
  cleanText(note.text, 600, "note.text");
  return note;
}

function validateHistoryDelta(config, historyOverlays, builtInNames, allVariantNames, op, side, delta) {
  if (!isPlainObject(delta)) throw new SessionError("INVALID_INPUT", "Invalid history delta.");
  if (op === "set_view") {
    if (!exactKeys(delta, ["view"])) throw new SessionError("INVALID_INPUT", "Invalid set_view history delta.");
    validateViewObject(config, historyOverlays, delta.view);
  } else if (op === "set_baseline" || op === "clear_baseline") {
    if (!exactKeys(delta, ["baseline"])) throw new SessionError("INVALID_INPUT", "Invalid baseline history delta.");
    validateBaseline(config, historyOverlays, delta.baseline);
  } else if (op === "add_variant") {
    if (side === "before") {
      if (!exactKeys(delta, ["removeVariant"]) || typeof delta.removeVariant !== "string" || !VARIANT_NAME_RE.test(delta.removeVariant)) {
        throw new SessionError("INVALID_INPUT", "Invalid add_variant before delta.");
      }
    } else {
      if (!exactKeys(delta, ["addVariant"])) throw new SessionError("INVALID_INPUT", "Invalid add_variant after delta.");
      validateOverlayVariantRecord(config, builtInNames, delta.addVariant);
    }
  } else if (op === "update_step_copy") {
    if (!exactKeys(delta, ["stepCopy"]) || !isPlainObject(delta.stepCopy)) {
      throw new SessionError("INVALID_INPUT", "Invalid update_step_copy history delta.");
    }
    const keys = Object.keys(delta.stepCopy);
    if (!keys.length || keys.length > (config.steps?.length ?? 0)) {
      throw new SessionError("INVALID_INPUT", "Invalid stepCopy keys in history delta.");
    }
    for (const [k, val] of Object.entries(delta.stepCopy)) {
      if (!/^(?:0|[1-9]\d*)$/.test(k) || Number(k) >= (config.steps?.length ?? 0)) {
        throw new SessionError("INVALID_STEP", "Invalid step index in history delta: " + k);
      }
      if (val !== null) validateStepCopyEntry(config, k, val, allVariantNames);
    }
  } else if (op === "add_note") {
    if (side === "before") {
      if (!exactKeys(delta, ["removeNote"]) || typeof delta.removeNote !== "string" || !NOTE_ID_RE.test(delta.removeNote)) {
        throw new SessionError("INVALID_INPUT", "Invalid add_note before delta.");
      }
    } else {
      if (!exactKeys(delta, ["addNote"])) throw new SessionError("INVALID_INPUT", "Invalid add_note after delta.");
      validateNoteRecord(config, historyOverlays, delta.addNote);
    }
  } else if (op === "remove_note") {
    if (side === "before") {
      if (!exactKeys(delta, ["addNote", "index"]) ||
          !Number.isSafeInteger(delta.index) || delta.index < 0 || delta.index > MAX_NOTES) {
        throw new SessionError("INVALID_INPUT", "Invalid remove_note before delta.");
      }
      validateNoteRecord(config, historyOverlays, delta.addNote);
    } else {
      if (!exactKeys(delta, ["removeNote"]) || typeof delta.removeNote !== "string" || !NOTE_ID_RE.test(delta.removeNote)) {
        throw new SessionError("INVALID_INPUT", "Invalid remove_note after delta.");
      }
    }
  }
}

function validateHistoryList(config, historyOverlays, builtInNames, allVariantNames, list) {
  if (!Array.isArray(list) || list.length > MAX_HISTORY) {
    throw new SessionError("INVALID_INPUT", "History exceeds " + MAX_HISTORY + " entries.");
  }
  for (const item of list) {
    if (!exactKeys(item, ["revision", "op", "summary", "before", "after"]) ||
        !Number.isSafeInteger(item.revision) || item.revision < 0 || item.revision > MAX_REVISION ||
        !OPS.includes(item.op) || typeof item.summary !== "string" || item.summary.length > 160 ||
        !isPlainObject(item.before) || !isPlainObject(item.after)) {
      throw new SessionError("INVALID_INPUT", "Invalid history entry.");
    }
    validateHistoryDelta(config, historyOverlays, builtInNames, allVariantNames, item.op, "before", item.before);
    validateHistoryDelta(config, historyOverlays, builtInNames, allVariantNames, item.op, "after", item.after);
  }
}

function assertByteBudget(session) {
  const bytes = encoder.encode(JSON.stringify(session)).length;
  if (bytes > MAX_SESSION_BYTES) {
    throw new SessionError("LIMIT", "Session exceeds " + MAX_SESSION_BYTES + " bytes.");
  }
  return bytes;
}

export function validateSession(config, session) {
  assertNoForbiddenKeys(session);
  if (!exactKeys(session, ["schema", "lessonId", "sceneId", "htmlSha256", "revision", "view", "baseline", "overlays", "history"])) {
    throw new SessionError("INVALID_INPUT", "Session does not match visualize.session/1 fields.");
  }
  if (session.schema !== SESSION_SCHEMA) throw new SessionError("INVALID_INPUT", "Unsupported session schema.");
  if (typeof session.lessonId !== "string" || !session.lessonId.trim() || session.lessonId.length > 256) {
    throw new SessionError("INVALID_INPUT", "Invalid session lessonId.");
  }
  if (session.sceneId !== config.sceneId) {
    throw new SessionError("SCENE_MISMATCH", "Session sceneId does not match this lesson.");
  }
  if (session.htmlSha256 !== null && (typeof session.htmlSha256 !== "string" || !SHA256_RE.test(session.htmlSha256))) {
    throw new SessionError("INVALID_INPUT", "Invalid session htmlSha256.");
  }
  if (!Number.isSafeInteger(session.revision) || session.revision < 0 || session.revision > MAX_REVISION) {
    throw new SessionError("INVALID_INPUT", "Invalid session revision.");
  }
  // Overlays first so overlay variants are known when checking view and baseline.
  if (!exactKeys(session.overlays, ["variants", "stepCopy", "notes"])) {
    throw new SessionError("INVALID_INPUT", "Invalid session overlays.");
  }
  if (!Array.isArray(session.overlays.variants) || session.overlays.variants.length > MAX_OVERLAY_VARIANTS) {
    throw new SessionError("INVALID_INPUT", "At most " + MAX_OVERLAY_VARIANTS + " overlay variants are allowed.");
  }
  const builtInNames = new Set(builtInVariants(config).map(v => v.name));
  const seenVariantNames = new Set(builtInNames);
  for (const v of session.overlays.variants) {
    if (!exactKeys(v, ["name", "label", "baseVariant", "defaults"]) ||
        typeof v.name !== "string" || !VARIANT_NAME_RE.test(v.name) || seenVariantNames.has(v.name) ||
        typeof v.baseVariant !== "string" || !builtInNames.has(v.baseVariant)) {
      throw new SessionError("INVALID_VARIANT", "Invalid or duplicate overlay variant.");
    }
    cleanText(v.label, 48, "variant.label");
    validateControlValues(config, v.defaults, { allowEmpty: !(config.controls?.length) });
    seenVariantNames.add(v.name);
  }
  if (!isPlainObject(session.overlays.stepCopy)) throw new SessionError("INVALID_INPUT", "Invalid stepCopy map.");
  for (const [stepKey, entry] of Object.entries(session.overlays.stepCopy)) {
    validateStepCopyEntry(config, stepKey, entry, seenVariantNames);
  }
  if (!Array.isArray(session.overlays.notes) || session.overlays.notes.length > MAX_NOTES) {
    throw new SessionError("INVALID_INPUT", "At most " + MAX_NOTES + " notes are allowed.");
  }
  const seenNotes = new Set();
  for (const note of session.overlays.notes) {
    if (!exactKeys(note, ["id", "target", "text", "author"]) ||
        typeof note.id !== "string" || !NOTE_ID_RE.test(note.id) || seenNotes.has(note.id) ||
        !AUTHORS.includes(note.author)) {
      throw new SessionError("INVALID_INPUT", "Invalid or duplicate session note.");
    }
    validateNoteTarget(config, session.overlays, note.target);
    cleanText(note.text, 600, "note.text");
    seenNotes.add(note.id);
  }

  // View
  validateViewObject(config, session.overlays, session.view);

  validateBaseline(config, session.overlays, session.baseline);
  if (!exactKeys(session.history, ["past", "future"])) throw new SessionError("INVALID_INPUT", "Invalid session history.");

  // Collect overlay variants referenced anywhere in overlays or valid add_variant history entries
  // so undo/redo chains that added and later removed an overlay variant validate cleanly.
  const historyVariantMap = new Map(session.overlays.variants.map(v => [v.name, v]));
  for (const list of [session.history.past, session.history.future]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item?.op === "add_variant" && isPlainObject(item.after?.addVariant)) {
        const av = item.after.addVariant;
        if (typeof av.name === "string" && !historyVariantMap.has(av.name) && !builtInNames.has(av.name)) {
          validateOverlayVariantRecord(config, builtInNames, av);
          historyVariantMap.set(av.name, av);
        }
      }
    }
  }
  const historyOverlays = { ...session.overlays, variants: [...historyVariantMap.values()] };
  const allHistoryVariantNames = new Set([...builtInNames, ...historyVariantMap.keys()]);
  validateHistoryList(config, historyOverlays, builtInNames, allHistoryVariantNames, session.history.past);
  validateHistoryList(config, historyOverlays, builtInNames, allHistoryVariantNames, session.history.future);
  assertByteBudget(session);
  return session;
}

export function createSessionState(config, {
  lessonId, htmlSha256 = null, step = 0, variant, mode, muted, theme, params, baseline = null, focusEntity = null,
} = {}) {
  if (!Number.isSafeInteger(step) || step < 0 || step >= (config.steps?.length ?? 0)) {
    throw new SessionError("INVALID_STEP", "Use a zero-based step within this lesson.");
  }
  const builtIns = builtInVariants(config);
  const chosenVariant = variant ?? config.steps[step]?.variant ?? builtIns[0].name;
  const overlays = { variants: [], stepCopy: {}, notes: [] };
  checkStepVariantCompatibility(config, overlays, step, chosenVariant);
  const resolvedMode = config.mode ? (mode ?? config.mode) : (mode == null ? null : (() => {
    throw new SessionError("INVALID_INPUT", "This lesson does not support presentation modes.");
  })());
  const resolvedMuted = muted ?? (config.mode ? Boolean(config.muted) : false);
  const resolvedTheme = theme ?? (config.themeDefault === "dark" ? "dark" : "light");
  const resolvedParams = resolveEffectiveParams(config, overlays, step, chosenVariant, params);
  let resolvedBaseline = null;
  if (baseline !== null) {
    if (!isPlainObject(baseline)) throw new SessionError("INVALID_INPUT", "Baseline must be an object.");
    const bVariant = baseline.variant ?? chosenVariant;
    const bParams = resolveVariantParams(config, overlays, bVariant, baseline.params);
    resolvedBaseline = validateBaseline(config, overlays, {
      label: baseline.label ?? "Baseline", variant: bVariant, params: bParams,
    });
  }
  const session = {
    schema: SESSION_SCHEMA,
    lessonId: lessonId ?? config.sceneId,
    sceneId: config.sceneId,
    htmlSha256,
    revision: 0,
    view: {
      step,
      variant: chosenVariant,
      mode: resolvedMode,
      muted: resolvedMuted,
      theme: resolvedTheme,
      params: resolvedParams,
      focusEntity,
    },
    baseline: resolvedBaseline,
    overlays,
    history: { past: [], future: [] },
  };
  return validateSession(config, session);
}

export function diffSessions(before, after) {
  const viewDiff = {};
  for (const key of ["step", "variant", "mode", "muted", "theme", "focusEntity"]) {
    if (before.view[key] !== after.view[key]) {
      viewDiff[key] = { before: before.view[key], after: after.view[key] };
    }
  }
  if (JSON.stringify(before.view.scene ?? null) !== JSON.stringify(after.view.scene ?? null)) {
    viewDiff.scene = { before: before.view.scene ?? null, after: after.view.scene ?? null };
  }
  if (before.view.depth !== after.view.depth) viewDiff.depth = { before: before.view.depth ?? null, after: after.view.depth ?? null };
  const paramDiff = {};
  const paramKeys = new Set([...Object.keys(before.view.params), ...Object.keys(after.view.params)]);
  for (const k of [...paramKeys].sort()) {
    if (before.view.params[k] !== after.view.params[k]) {
      paramDiff[k] = { before: before.view.params[k], after: after.view.params[k] };
    }
  }
  if (Object.keys(paramDiff).length) viewDiff.params = paramDiff;

  const baselineChanged = JSON.stringify(before.baseline) !== JSON.stringify(after.baseline);
  const overlaysDiff = {};
  const addedVariants = after.overlays.variants.filter(v => !before.overlays.variants.some(b => b.name === v.name)).map(v => v.name);
  const removedVariants = before.overlays.variants.filter(v => !after.overlays.variants.some(a => a.name === v.name)).map(v => v.name);
  if (addedVariants.length || removedVariants.length) overlaysDiff.variants = { added: addedVariants, removed: removedVariants };

  const copySteps = [...new Set([...Object.keys(before.overlays.stepCopy), ...Object.keys(after.overlays.stepCopy)])]
    .filter(k => JSON.stringify(before.overlays.stepCopy[k]) !== JSON.stringify(after.overlays.stepCopy[k]))
    .map(Number).sort((a, b) => a - b);
  if (copySteps.length) overlaysDiff.stepCopySteps = copySteps;

  const addedNotes = after.overlays.notes.filter(n => !before.overlays.notes.some(b => b.id === n.id)).map(n => n.id);
  const removedNotes = before.overlays.notes.filter(n => !after.overlays.notes.some(a => a.id === n.id)).map(n => n.id);
  if (addedNotes.length || removedNotes.length) overlaysDiff.notes = { added: addedNotes, removed: removedNotes };

  return {
    ...(Object.keys(viewDiff).length ? { view: viewDiff } : {}),
    ...(baselineChanged ? { baseline: { before: before.baseline, after: after.baseline } } : {}),
    ...(Object.keys(overlaysDiff).length ? { overlays: overlaysDiff } : {}),
  };
}

export function computeSessionImpact(config, session) {
  const baselineParamDeltas = [];
  if (session.baseline) {
    for (const c of config.controls ?? []) {
      const baseVal = session.baseline.params[c.id];
      const curVal = session.view.params[c.id];
      if (Number.isFinite(baseVal) && Number.isFinite(curVal) && baseVal !== curVal) {
        baselineParamDeltas.push({
          id: c.id, label: c.label, unit: c.unit ?? "",
          baseline: baseVal, current: curVal, delta: Number((curVal - baseVal).toPrecision(12)),
        });
      }
    }
  }

  const affectedSteps = new Set();
  const audioInvalidatedSteps = new Set();
  const affectedClaims = new Set();
  const claims = config.evidence?.claims ?? [];
  const coverage = config.evidence?.coverage ?? null;

  for (const [stepKey, patch] of Object.entries(session.overlays.stepCopy)) {
    const stepIdx = Number(stepKey);
    affectedSteps.add(stepIdx);
    if (patch.narration !== undefined || patch.narrationByVariant !== undefined) {
      audioInvalidatedSteps.add(stepIdx);
    }
    const touchedFields = [];
    if (patch.title !== undefined) touchedFields.push("title");
    if (patch.narration !== undefined) touchedFields.push("narration");
    if (patch.narrationByVariant) {
      for (const vName of Object.keys(patch.narrationByVariant)) touchedFields.push("variant." + vName);
    }
    if (patch.callouts !== undefined) touchedFields.push("callout.0", "callout.1");

    const stepCoverage = coverage?.[stepIdx];
    let matchedViaCoverage = false;
    if (stepCoverage) {
      for (const field of touchedFields) {
        for (const claimId of stepCoverage[field] ?? []) {
          affectedClaims.add(claimId);
          matchedViaCoverage = true;
        }
      }
    }
    if (!matchedViaCoverage) {
      for (const c of claims) if (c.steps?.includes(stepIdx)) affectedClaims.add(c.id);
    }
  }

  for (const note of session.overlays.notes) {
    if (note.target.kind === "step") affectedSteps.add(Number(note.target.id));
  }

  for (const customVariant of session.overlays.variants) {
    for (const c of claims) {
      if ((c.checks?.length || c.kind === "simulated") && (!c.variant || c.variant === customVariant.baseVariant)) {
        affectedClaims.add(c.id);
      }
    }
  }

  const reviewInvalidated = session.overlays.variants.length > 0 || Object.keys(session.overlays.stepCopy).length > 0;
  return {
    reviewInvalidated,
    status: reviewInvalidated ? "modified-in-session" : "clean",
    scopeNote: reviewInvalidated
      ? "In-session edits are unreviewed drafts and do not carry prior review approval."
      : "Session state only; authored lesson copy and presets are unchanged.",
    affectedSteps: [...affectedSteps].sort((a, b) => a - b),
    affectedClaims: [...affectedClaims].sort(),
    audioInvalidatedSteps: [...audioInvalidatedSteps].sort((a, b) => a - b),
    baselineParamDeltas,
  };
}

function applyDelta(session, delta) {
  const next = structuredClone(session);
  if (delta.view) next.view = structuredClone(delta.view);
  if (Object.hasOwn(delta, "baseline")) next.baseline = structuredClone(delta.baseline);
  if (delta.addVariant) next.overlays.variants.push(structuredClone(delta.addVariant));
  if (delta.removeVariant) {
    next.overlays.variants = next.overlays.variants.filter(v => v.name !== delta.removeVariant);
  }
  if (delta.stepCopy) {
    const safeCopy = Object.create(null);
    for (const [k, v] of Object.entries(next.overlays.stepCopy)) {
      if (!FORBIDDEN_KEYS.has(k)) safeCopy[k] = v;
    }
    for (const [k, v] of Object.entries(delta.stepCopy)) {
      if (FORBIDDEN_KEYS.has(k)) throw new SessionError("INVALID_INPUT", "Forbidden key in stepCopy delta.");
      if (v === null) delete safeCopy[k];
      else safeCopy[k] = structuredClone(v);
    }
    next.overlays.stepCopy = Object.assign({}, safeCopy);
  }
  if (delta.addNote) {
    const idx = Number.isSafeInteger(delta.index) ? delta.index : next.overlays.notes.length;
    next.overlays.notes.splice(Math.min(idx, next.overlays.notes.length), 0, structuredClone(delta.addNote));
  }
  if (delta.removeNote) {
    next.overlays.notes = next.overlays.notes.filter(n => n.id !== delta.removeNote);
  }
  return next;
}

export function applySessionEdit(config, session, edit, { dryRun = false } = {}) {
  validateSession(config, session);
  if (!isPlainObject(edit) || !OPS.includes(edit.op)) {
    throw new SessionError("INVALID_INPUT", "Edit must specify a supported op: " + OPS.join(", ") + ".");
  }
  if (!Number.isSafeInteger(edit.baseRevision) || edit.baseRevision !== session.revision) {
    throw new SessionError("CONFLICT", "Session revision mismatch (expected " + session.revision + ").");
  }

  let beforeDelta, afterDelta, summary;
  const next = structuredClone(session);

  if (edit.op === "set_view") {
    if (!exactKeys(edit, ["baseRevision", "op"], ["step", "variant", "mode", "muted", "theme", "params", "focusEntity", "scene", "depth"])) {
      throw new SessionError("INVALID_INPUT", "Unexpected field in set_view edit.");
    }
    const prevView = structuredClone(session.view);
    const step = edit.step ?? session.view.step;
    if (!Number.isSafeInteger(step) || step < 0 || step >= (config.steps?.length ?? 0)) {
      throw new SessionError("INVALID_STEP", "Step out of range.");
    }
    const stepObj = config.steps[step];
    // Mirror Director: a preset that answers a question ends when the reader moves on. A saved scenario stays.
    const answered = step !== session.view.step && (config.spec?.whatIfs || config.spec?.comparisons) && builtInVariants(config).some(v => v.name === session.view.variant);
    const variant = edit.variant ?? (edit.step !== undefined && stepObj?.variant ? stepObj.variant : answered ? builtInVariants(config)[0].name : session.view.variant);
    checkStepVariantCompatibility(config, session.overlays, step, variant);
    const stepOrVariantChanged = step !== session.view.step || variant !== session.view.variant;
    const params = stepOrVariantChanged
      ? resolveEffectiveParams(config, session.overlays, step, variant, edit.params, { answering: edit.step === undefined })
      : edit.params !== undefined
        ? { ...session.view.params, ...validateControlValues(config, edit.params, { allowEmpty: true }) }
        : { ...session.view.params };
    next.view = {
      step,
      variant,
      mode: edit.mode !== undefined ? edit.mode : session.view.mode,
      muted: edit.muted !== undefined ? edit.muted : session.view.muted,
      theme: edit.theme !== undefined ? edit.theme : session.view.theme,
      params,
      focusEntity: edit.focusEntity !== undefined ? edit.focusEntity : session.view.focusEntity,
    };
    // Moving to another step returns to its authored picture. Sessions without a
    // scene keep their original shape, so earlier readers still accept them.
    const scene = edit.scene !== undefined ? validateScene(config, edit.scene)
      : step === session.view.step ? session.view.scene ?? null : null;
    if (scene) next.view.scene = scene;
    const depth = edit.depth !== undefined ? validateDepth(config, edit.depth) : session.view.depth;
    if (depth) next.view.depth = depth;
    beforeDelta = { view: prevView };
    afterDelta = { view: structuredClone(next.view) };
    summary = "Update view";
  } else if (edit.op === "set_baseline") {
    if (!exactKeys(edit, ["baseRevision", "op"], ["label", "variant", "params"])) {
      throw new SessionError("INVALID_INPUT", "Unexpected field in set_baseline edit.");
    }
    const variant = edit.variant ?? session.view.variant;
    const params = edit.params !== undefined
      ? resolveVariantParams(config, session.overlays, variant, edit.params)
      : edit.variant !== undefined && edit.variant !== session.view.variant
        ? resolveVariantParams(config, session.overlays, variant)
        : { ...session.view.params };
    const baseline = validateBaseline(config, session.overlays, {
      label: edit.label ?? "Baseline", variant, params,
    });
    beforeDelta = { baseline: structuredClone(session.baseline) };
    afterDelta = { baseline: structuredClone(baseline) };
    next.baseline = baseline;
    summary = "Pin baseline " + baseline.label;
  } else if (edit.op === "clear_baseline") {
    if (!exactKeys(edit, ["baseRevision", "op"])) {
      throw new SessionError("INVALID_INPUT", "Unexpected field in clear_baseline edit.");
    }
    beforeDelta = { baseline: structuredClone(session.baseline) };
    afterDelta = { baseline: null };
    next.baseline = null;
    summary = "Clear baseline";
  } else if (edit.op === "add_variant") {
    if (!exactKeys(edit, ["baseRevision", "op", "name", "label", "defaults"], ["baseVariant"])) {
      throw new SessionError("INVALID_INPUT", "add_variant requires name, label and defaults.");
    }
    if (session.overlays.variants.length >= MAX_OVERLAY_VARIANTS) {
      throw new SessionError("LIMIT", "At most " + MAX_OVERLAY_VARIANTS + " overlay variants are allowed.");
    }
    const builtIns = builtInVariants(config);
    const baseVariant = edit.baseVariant ?? builtIns[0].name;
    const defaults = validateControlValues(config, edit.defaults, { allowEmpty: !(config.controls?.length) });
    const variant = { name: edit.name, label: cleanText(edit.label, 48, "label"), baseVariant, defaults };
    next.overlays.variants.push(variant);
    beforeDelta = { removeVariant: variant.name };
    afterDelta = { addVariant: structuredClone(variant) };
    summary = "Add variant " + variant.name;
  } else if (edit.op === "update_step_copy") {
    if (!exactKeys(edit, ["baseRevision", "op", "step"], ["title", "narration", "narrationByVariant", "callouts"])) {
      throw new SessionError("INVALID_INPUT", "Unexpected field in update_step_copy edit.");
    }
    if (!Number.isSafeInteger(edit.step) || edit.step < 0 || edit.step >= (config.steps?.length ?? 0)) {
      throw new SessionError("INVALID_STEP", "Step out of range.");
    }
    const key = String(edit.step);
    const prevCopy = session.overlays.stepCopy[key] ? structuredClone(session.overlays.stepCopy[key]) : null;
    const merged = { ...(prevCopy ?? {}) };
    if (edit.title !== undefined) merged.title = edit.title;
    if (edit.narration !== undefined) merged.narration = edit.narration;
    if (edit.narrationByVariant !== undefined) merged.narrationByVariant = { ...(merged.narrationByVariant ?? {}), ...edit.narrationByVariant };
    if (edit.callouts !== undefined) merged.callouts = edit.callouts;
    const allNames = new Set([...builtInVariants(config).map(v => v.name), ...session.overlays.variants.map(v => v.name)]);
    const validated = validateStepCopyEntry(config, key, merged, allNames);
    next.overlays.stepCopy[key] = validated;
    beforeDelta = { stepCopy: { [key]: prevCopy } };
    afterDelta = { stepCopy: { [key]: structuredClone(validated) } };
    summary = "Edit step " + (edit.step + 1) + " copy";
  } else if (edit.op === "add_note") {
    if (!exactKeys(edit, ["baseRevision", "op", "target", "text"], ["author"])) {
      throw new SessionError("INVALID_INPUT", "add_note requires target and text.");
    }
    if (session.overlays.notes.length >= MAX_NOTES) {
      throw new SessionError("LIMIT", "At most " + MAX_NOTES + " notes are allowed.");
    }
    const maxNum = session.overlays.notes.reduce((m, n) => Math.max(m, Number(n.id.slice(5)) || 0), 0);
    const note = {
      id: "note-" + (maxNum + 1),
      target: validateNoteTarget(config, session.overlays, edit.target),
      text: cleanText(edit.text, 600, "text"),
      author: edit.author ?? "user",
    };
    next.overlays.notes.push(note);
    beforeDelta = { removeNote: note.id };
    afterDelta = { addNote: structuredClone(note) };
    summary = "Add note " + note.id;
  } else if (edit.op === "remove_note") {
    if (!exactKeys(edit, ["baseRevision", "op", "id"])) {
      throw new SessionError("INVALID_INPUT", "remove_note requires id.");
    }
    const index = session.overlays.notes.findIndex(n => n.id === edit.id);
    if (index < 0) throw new SessionError("NOT_FOUND", "Note " + String(edit.id) + " not found.");
    const [removed] = next.overlays.notes.splice(index, 1);
    beforeDelta = { addNote: structuredClone(removed), index };
    afterDelta = { removeNote: removed.id };
    summary = "Remove note " + removed.id;
  }

  next.revision = session.revision + 1;
  next.history.past = [...session.history.past, { revision: session.revision, op: edit.op, summary, before: beforeDelta, after: afterDelta }]
    .slice(-MAX_HISTORY);
  next.history.future = [];

  validateSession(config, next);
  return {
    session: next,
    diff: diffSessions(session, next),
    impact: computeSessionImpact(config, next),
    dryRun: Boolean(dryRun),
  };
}

export function undoSessionEdit(config, session, { baseRevision } = {}) {
  validateSession(config, session);
  if (!Number.isSafeInteger(baseRevision) || baseRevision !== session.revision) {
    throw new SessionError("CONFLICT", "Session revision mismatch (expected " + session.revision + ").");
  }
  if (!session.history.past.length) {
    throw new SessionError("EMPTY_HISTORY", "Nothing to undo.");
  }
  const entry = session.history.past.at(-1);
  const next = applyDelta(session, entry.before);
  next.revision = session.revision + 1;
  next.history.past = session.history.past.slice(0, -1);
  next.history.future = [...session.history.future, entry].slice(-MAX_HISTORY);
  validateSession(config, next);
  return {
    session: next,
    diff: diffSessions(session, next),
    impact: computeSessionImpact(config, next),
  };
}

export function redoSessionEdit(config, session, { baseRevision } = {}) {
  validateSession(config, session);
  if (!Number.isSafeInteger(baseRevision) || baseRevision !== session.revision) {
    throw new SessionError("CONFLICT", "Session revision mismatch (expected " + session.revision + ").");
  }
  if (!session.history.future.length) {
    throw new SessionError("EMPTY_HISTORY", "Nothing to redo.");
  }
  const entry = session.history.future.at(-1);
  const next = applyDelta(session, entry.after);
  next.revision = session.revision + 1;
  next.history.future = session.history.future.slice(0, -1);
  next.history.past = [...session.history.past, entry].slice(-MAX_HISTORY);
  validateSession(config, next);
  return {
    session: next,
    diff: diffSessions(session, next),
    impact: computeSessionImpact(config, next),
  };
}

export function encodeSessionHash(config, session, { sessionVersion = null, controlLinkVersion = null, mode = null } = {}) {
  validateSession(config, session);
  const params = new URLSearchParams();
  const viewRec = resolveVariantRecord(config, session.overlays, session.view.variant);
  const hasOverlays = session.overlays.variants.length > 0 ||
    Object.keys(session.overlays.stepCopy).length > 0 ||
    session.overlays.notes.length > 0;

  if (mode) {
    if (session.view.mode) params.set("mode", session.view.mode);
    if (session.view.muted) params.set("mute", "1");
  }
  params.set("step", String(session.view.step));
  params.set("variant", viewRec.baseVariant);
  if (session.view.theme !== (config.themeDefault === "dark" ? "dark" : "light")) {
    params.set("theme", session.view.theme);
  }

  const defaultParams = resolveEffectiveParams(config, { variants: [], stepCopy: {}, notes: [] }, session.view.step, viewRec.baseVariant);
  const customParams = Object.keys(session.view.params).some(k => session.view.params[k] !== defaultParams[k]);

  let linkSupport = "step-only";
  let requiresSessionFile = hasOverlays || !viewRec.builtIn || customParams || Boolean(session.baseline) || Boolean(session.view.focusEntity);

  if (controlLinkVersion === 1) {
    linkSupport = sessionVersion === 1 ? "full" : "controls-only";
    for (const k of Object.keys(session.view.params).sort()) {
      params.set("p." + k, String(session.view.params[k]));
    }
    requiresSessionFile = hasOverlays || !viewRec.builtIn || Boolean(session.baseline) || Boolean(session.view.focusEntity);
  }

  if (sessionVersion === 1) {
    if (session.baseline) {
      const baseRec = resolveVariantRecord(config, session.overlays, session.baseline.variant);
      params.set("b.variant", baseRec.baseVariant);
      if (session.baseline.label !== "Baseline") params.set("b.label", session.baseline.label);
      for (const k of Object.keys(session.baseline.params).sort()) {
        params.set("b.p." + k, String(session.baseline.params[k]));
      }
      requiresSessionFile = hasOverlays || !viewRec.builtIn || !baseRec.builtIn;
    } else {
      requiresSessionFile = hasOverlays || !viewRec.builtIn;
    }
    if (session.view.focusEntity) params.set("focus", session.view.focusEntity);
  }

  // A link cannot carry hidden parts, a framed view or a depth.
  if (session.view.scene || session.view.depth) requiresSessionFile = true;
  return { hash: params.toString(), linkSupport, requiresSessionFile };
}

export function decodeSessionHash(config, hashString) {
  const raw = String(hashString ?? "").replace(/^#/, "");
  if (!raw) return { baseline: null, focusEntity: null };
  const params = new URLSearchParams(raw);
  let focusEntity = null;
  const rawFocus = params.get("focus");
  if (rawFocus && knownFocusEntities(config).has(rawFocus)) focusEntity = rawFocus;

  let baseline = null;
  const bVariant = params.get("b.variant");
  if (bVariant && builtInVariants(config).some(v => v.name === bVariant)) {
    const entries = [];
    let valid = true;
    for (const [k, v] of params) {
      if (!k.startsWith("b.p.")) continue;
      const num = Number(v);
      if (String(num) !== v || entries.length >= 32) { valid = false; break; }
      entries.push([k.slice(4), num]);
    }
    if (valid) {
      const patch = entries.length ? controlPatch(config.controls ?? [], entries) : {};
      if (patch !== null) {
        const label = (params.get("b.label") || "Baseline").trim().slice(0, 60) || "Baseline";
        const merged = resolveVariantParams(config, { variants: [], stepCopy: {}, notes: [] }, bVariant, patch);
        baseline = { label, variant: bVariant, params: merged };
      }
    }
  }
  return { baseline, focusEntity };
}
