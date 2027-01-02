export const BAD_VALUE_RE = /(?:^|[^A-Za-z0-9_])(?:-?Infinity|NaN|undefined)(?:$|[^A-Za-z0-9_])/;

export function normalizeEngineId(engine) {
  if (!engine) return "A";
  const norm = String(engine).trim().toLowerCase();
  if (norm === "c" || norm === "engine-c" || norm === "engine_c" || norm === "2d") return "C";
  return "A";
}

/**
 * Strict telemetry hygiene predicate.
 * Rejects null/undefined, blank/whitespace-only strings, any `?` placeholder (e.g. `?`, `? %`),
 * and any NaN / undefined / Infinity / -Infinity token.
 */
export function isBadTelemetryValue(value) {
  if (value === null || value === undefined) return true;
  const str = String(value).trim();
  if (str.length === 0) return true;
  if (str.includes("?")) return true;
  if (BAD_VALUE_RE.test(str)) return true;
  return false;
}

function boxesOverlap(a, b) {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}

/**
 * Checks whether any rendered callout box overlaps visible Director chrome
 * (`#sd-subtitle`, `#sd-challenge`, `.sd-dock`) beyond `tolerance` pixels on both axes.
 */
export function checkCalloutChromeOverlap(callouts, chromeRects, tolerance = 2) {
  const conflicts = [];
  if (!Array.isArray(callouts) || !Array.isArray(chromeRects)) return conflicts;

  for (const box of callouts) {
    if (!box || !(box.w > 0) || !(box.h > 0)) continue;
    for (const chrome of chromeRects) {
      if (!chrome || !(chrome.w > 0) || !(chrome.h > 0)) continue;
      const overlapX = Math.min(box.x + box.w, chrome.x + chrome.w) - Math.max(box.x, chrome.x);
      const overlapY = Math.min(box.y + box.h, chrome.y + chrome.h) - Math.max(box.y, chrome.y);
      if (overlapX > tolerance && overlapY > tolerance) {
        conflicts.push({
          calloutLabel: box.label ?? "",
          calloutTarget: box.target ?? "",
          chromeName: chrome.name ?? "chrome",
          overlapX: Math.round(overlapX * 10) / 10,
          overlapY: Math.round(overlapY * 10) / 10,
          message: `callout "${box.label ?? box.target ?? ""}" overlaps ${chrome.name ?? "chrome"} by ${Math.round(overlapX)}x${Math.round(overlapY)}px`,
        });
      }
    }
  }
  return conflicts;
}

/**
 * Finds labels that never settle. `samples` holds the callout boxes at successive
 * moments of one step. A small idle sway is fine; a label crossing the page is not.
 */
export function driftingCallouts(samples, limit = 40) {
  const paths = new Map();
  for (const boxes of samples ?? []) {
    for (const box of Array.isArray(boxes) ? boxes : []) {
      if (!Number.isFinite(box?.x) || !Number.isFinite(box?.y)) continue;
      const key = box.target ?? box.label;
      if (!paths.has(key)) paths.set(key, { label: box.label ?? box.target ?? "", xs: [], ys: [] });
      paths.get(key).xs.push(box.x);
      paths.get(key).ys.push(box.y);
    }
  }
  const spread = (values) => Math.max(...values) - Math.min(...values);
  return [...paths.values()]
    .map(({ label, xs, ys }) => ({ label, distance: Math.round(Math.hypot(spread(xs), spread(ys))) }))
    .filter(({ distance }) => distance > limit);
}

/**
 * Pre-review HUD clearance linter for 3D subjects: checks whether a projected
 * 3D subject bounding box intrudes into visible Director chrome (`subtitle`,
 * `dock`, `challenge`, `top`) beyond `tolerance` pixels on both axes.
 */
export function checkSubjectHudClearance(bounds, chromeRects, { tolerance = 14 } = {}) {
  const warnings = [];
  if (!bounds || !(bounds.w > 0) || !(bounds.h > 0) || !Array.isArray(chromeRects)) {
    return warnings;
  }
  const bx1 = bounds.x + bounds.w;
  const by1 = bounds.y + bounds.h;
  for (const chrome of chromeRects) {
    if (!chrome || !(chrome.w > 0) || !(chrome.h > 0)) continue;
    const overlapX = Math.min(bx1, chrome.x + chrome.w) - Math.max(bounds.x, chrome.x);
    const overlapY = Math.min(by1, chrome.y + chrome.h) - Math.max(bounds.y, chrome.y);
    if (overlapX > tolerance && overlapY > tolerance) {
      warnings.push({
        chromeName: chrome.name ?? "chrome",
        overlapX: Math.round(overlapX),
        overlapY: Math.round(overlapY),
        message: `3D subject intrudes into ${chrome.name ?? "chrome"} by ${Math.round(overlapX)}x${Math.round(overlapY)}px`,
      });
    }
  }
  return warnings;
}

/**
 * Identifies keys whose default values differ across variants.
 */
export function computeVariantKeys(variants) {
  if (!Array.isArray(variants) || variants.length < 2) return [];
  const allKeys = new Set();
  for (const v of variants) {
    if (v?.defaults && typeof v.defaults === "object") {
      for (const k of Object.keys(v.defaults)) allKeys.add(k);
    }
  }
  const diffKeys = [];
  const firstDefaults = variants[0]?.defaults || {};
  for (const k of allKeys) {
    const first = firstDefaults[k];
    if (variants.some((v) => v?.defaults?.[k] !== first)) {
      diffKeys.push(k);
    }
  }
  return diffKeys;
}

/**
 * Fails if ANY step's `sim` patch explicitly overrides a distinguishing variant key,
 * preventing active variant pill desync.
 */
export function checkVariantOverrideConflict(stepsMeta, variantKeys) {
  const conflicts = [];
  const keySet =
    variantKeys instanceof Set
      ? variantKeys
      : new Set(Array.isArray(variantKeys) ? variantKeys : []);
  if (keySet.size === 0 || !Array.isArray(stepsMeta)) return conflicts;

  for (let i = 0; i < stepsMeta.length; i++) {
    const step = stepsMeta[i];
    if (!step) continue;
    const stepIdx = typeof step.step === "number" ? step.step : i;
    const simKeys = Array.isArray(step.simKeys)
      ? step.simKeys
      : step.sim && typeof step.sim === "object"
        ? Object.keys(step.sim)
        : [];
    for (const key of simKeys) {
      if (keySet.has(key)) {
        conflicts.push({
          step: stepIdx,
          key,
          message: `step ${stepIdx}: step.sim explicitly overrides variant key "${key}" (causes variant pill desync)`,
        });
      }
    }
  }
  return conflicts;
}

/**
 * Pure step-level correctness & content audit.
 * Used both by headless Chrome QA (`auditViewport`) and unit tests (`check-studio.test.mjs`).
 */
export function auditStepMeta(stepMeta, context = {}) {
  const failures = [];
  if (!stepMeta || typeof stepMeta !== "object") return failures;

  const stepIdx = typeof stepMeta.step === "number" ? stepMeta.step : 0;
  const prefix = `step ${stepIdx}`;
  const engine = normalizeEngineId(context.engine);
  const maxCallouts = engine === "C" ? 1 : 2;

  // 1. Raw callout budget (BEFORE silent truncation)
  const declaredCallouts = Array.isArray(stepMeta.callouts) ? stepMeta.callouts : [];
  const rawCalloutCount =
    typeof stepMeta.rawCalloutCount === "number"
      ? stepMeta.rawCalloutCount
      : declaredCallouts.length;
  if (rawCalloutCount > maxCallouts) {
    failures.push(
      `${prefix}: raw callout budget exceeded for Engine ${engine} (${rawCalloutCount} > ${maxCallouts})`,
    );
  }

  // 2. Strict ID validation against registeredIds (focus, reveal, callout targets)
  const registeredSet =
    context.registeredIds instanceof Set
      ? context.registeredIds
      : Array.isArray(context.registeredIds) && context.registeredIds.length > 0
        ? new Set(context.registeredIds)
        : null;

  if (registeredSet && registeredSet.size > 0) {
    for (const id of Array.isArray(stepMeta.focus) ? stepMeta.focus : []) {
      if (!registeredSet.has(id)) {
        failures.push(`${prefix}: unknown focus ID "${id}" (not in registeredIds)`);
      }
    }
    for (const id of Array.isArray(stepMeta.reveal) ? stepMeta.reveal : []) {
      if (!registeredSet.has(id)) {
        failures.push(`${prefix}: unknown reveal ID "${id}" (not in registeredIds)`);
      }
    }
    for (const c of declaredCallouts) {
      const target = typeof c === "string" ? c : c?.target;
      if (target && !registeredSet.has(target)) {
        failures.push(`${prefix}: unknown callout target "${target}" (not in registeredIds)`);
      }
    }
  }

  // 3. Strict camera preset validation
  const presetSet =
    context.cameraPresets instanceof Set
      ? context.cameraPresets
      : Array.isArray(context.cameraPresets) && context.cameraPresets.length > 0
        ? new Set(context.cameraPresets)
        : null;
  const cameraPreset = stepMeta.cameraPreset ?? stepMeta.camera?.preset;
  if (presetSet && presetSet.size > 0 && typeof cameraPreset === "string" && cameraPreset.length > 0) {
    if (!presetSet.has(cameraPreset)) {
      failures.push(`${prefix}: unknown camera preset "${cameraPreset}" (not in cameraPresets)`);
    }
  }

  // 4. Rendered callout visibility, bounds, pairwise overlap & chrome overlap
  if (Array.isArray(stepMeta.visibleCallouts)) {
    const visibleCallouts = stepMeta.visibleCallouts;
    if (visibleCallouts.length > maxCallouts) {
      failures.push(
        `${prefix}: visible callout budget exceeded for Engine ${engine} (${visibleCallouts.length} > ${maxCallouts})`,
      );
    }

    const expectedCount = Math.min(declaredCallouts.length, 2);
    if (visibleCallouts.length < expectedCount) {
      const visibleTargets = new Set(visibleCallouts.map((c) => c?.target).filter(Boolean));
      const missing = declaredCallouts
        .slice(0, expectedCount)
        .map((c) => (typeof c === "string" ? c : c?.target))
        .filter((t) => t && !visibleTargets.has(t));
      const detail = missing.length ? ` (missing anchors: ${missing.join(", ")})` : "";
      failures.push(
        `${prefix}: expected ${expectedCount} visible callout(s) but only ${visibleCallouts.length} projected on screen${detail}`,
      );
    }

    const vw = context.viewport?.width;
    const vh = context.viewport?.height;
    for (const box of visibleCallouts) {
      if (
        !Number.isFinite(box.x) ||
        !Number.isFinite(box.y) ||
        !Number.isFinite(box.w) ||
        !Number.isFinite(box.h) ||
        box.w <= 0 ||
        box.h <= 0
      ) {
        failures.push(`${prefix}: callout "${box.label}" has invalid box ${JSON.stringify(box)}`);
      } else if (
        Number.isFinite(vw) &&
        Number.isFinite(vh) &&
        (box.x < -1 || box.y < -1 || box.x + box.w > vw + 1 || box.y + box.h > vh + 1)
      ) {
        failures.push(
          `${prefix}: callout "${box.label}" out of viewport (${box.x},${box.y} ${box.w}x${box.h} in ${vw}x${vh})`,
        );
      }
    }

    for (let i = 0; i < visibleCallouts.length; i++) {
      for (let j = i + 1; j < visibleCallouts.length; j++) {
        if (boxesOverlap(visibleCallouts[i], visibleCallouts[j])) {
          failures.push(
            `${prefix}: callout overlap between "${visibleCallouts[i].label}" and "${visibleCallouts[j].label}"`,
          );
        }
      }
    }

    if (Array.isArray(stepMeta.chromeRects) && stepMeta.chromeRects.length > 0) {
      const chromeConflicts = checkCalloutChromeOverlap(
        visibleCallouts,
        stepMeta.chromeRects,
        context.chromeTolerance ?? 2,
      );
      for (const c of chromeConflicts) {
        failures.push(`${prefix}: ${c.message}`);
      }
    }
  }

  // 5. Strict telemetry hygiene (zero blank, `?`, NaN/undefined/Infinity)
  for (const item of Array.isArray(stepMeta.telemetry) ? stepMeta.telemetry : []) {
    if (isBadTelemetryValue(item?.value)) {
      failures.push(
        `${prefix}: telemetry "${item?.id ?? "unknown"}" has invalid/blank/placeholder value ("${item?.value ?? ""}")`,
      );
    }
    if (item?.label != null && BAD_VALUE_RE.test(String(item.label))) {
      failures.push(`${prefix}: telemetry "${item?.id ?? "unknown"}" label contains invalid token ("${item.label}")`);
    }
  }

  // 6. Variant-key override conflict (when variantKeys passed into context)
  if (context.variantKeys) {
    const conflicts = checkVariantOverrideConflict([stepMeta], context.variantKeys);
    for (const c of conflicts) {
      failures.push(c.message);
    }
  }

  // 7. TryOut challenge compilation & non-trivial arrival state
  if (stepMeta.tryOutCompiledOk === false) {
    failures.push(`${prefix}: tryOut checkSrc failed to compile`);
  }
  if (stepMeta.hasTryOut && stepMeta.challengeVerifiedOnArrival === true) {
    failures.push(`${prefix}: tryOut challenge is already verified on initial arrival (trivially pre-solved)`);
  }

  return failures;
}
