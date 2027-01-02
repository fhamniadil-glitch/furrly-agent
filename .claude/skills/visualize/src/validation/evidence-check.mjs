import { validateEvidence, onGrid } from "../evidence/validate.mjs";
import { normalizeDisplayText } from "../contracts/embedded.mjs";
import { sentences } from "../contracts/speech.mjs";

export function checkLesson(config) {
  if (config.preview) throw new Error("This page is a preview. Finish the research and build it without --preview.");
  validateEvidence(config);
  const variants = config.variants?.length ? config.variants.map(v => v.name) : ["default"];
  if (config.evidence.version === 2) {
    for (const v of config.variants ?? []) for (const c of config.controls ?? []) {
      if (!onGrid(c, v.defaults?.[c.id])) throw new Error(v.name + " needs reachable defaults for " + c.id);
      for (const [i, step] of config.steps.entries()) {
        if (Object.hasOwn(step.sim ?? {}, c.id) && !onGrid(c, step.sim[c.id])) throw new Error("Invalid preset on step " + i);
      }
    }
  }
  if (new Set(variants).size !== variants.length) throw new Error("Duplicate variant name");
  for (const [i, step] of config.steps.entries()) {
    for (const key of Object.keys(step.narrationByVariant ?? {})) {
      if (!variants.includes(key)) throw new Error("Unknown narration variant " + key);
    }
    for (const name of variants) {
      const expected = normalizeDisplayText(step.narrationByVariant?.[name] ?? step.narration);
      if (!expected) throw new Error("Missing narration on step " + i);
      if (config.voice == null) continue;
      if (config.voice.lines) {
        // Recorded by the sentence. Words that read a live value are checked when the lesson is built.
        const silent = sentences(expected).find(s => !/\{\w+\}/.test(s) && !config.voice.lines[s]?.audio);
        if (silent) throw new Error("No recording for “" + silent + "” on step " + i + ". Regenerate voice.json.");
        continue;
      }
      const clips = config.voice.variants?.[name];
      if (!Array.isArray(clips) || clips.length !== config.steps.length ||
          !clips[i]?.audio || clips[i].text !== expected) {
        throw new Error("Missing or stale voice transcript for " + name + " step " + i + ". Regenerate voice.json.");
      }
    }
  }
}

// Puppeteer serializes this function. Run models and predicates in the page,
// never in Node during intake of a contributed HTML file.
export function auditStates(config, model, budget = 100000, predicateFor = null) {
  const { steps, controls = [], evidence } = config;
  const variants = config.variants?.length ? config.variants : [{ name: "default", defaults: {} }];
  const axes = controls.map(c => {
    const count = c.values?.length ?? Math.floor((c.max - c.min) / c.step + 1e-9) + 1;
    if (!Number.isSafeInteger(count) || count < 1 || !(c.step > 0)) throw new Error("Invalid control " + c.id);
    return { id: c.id, count, at: i => c.values ? c.values[i] : Number((c.min + i * c.step).toPrecision(14)) };
  });
  const combinations = axes.reduce((n, a) => n * a.count, 1);
  const sampled = combinations > budget;
  const witnesses = {};
  const matches = (value, r) => r.eq !== undefined ? value === r.eq :
    Number.isFinite(value) && value >= (r.min ?? -Infinity) && value <= (r.max ?? Infinity);
  let tested = 0, references = 0;
  for (const [index, step] of steps.entries()) {
    const claims = evidence.claims.filter(c => c.steps.includes(index) && c.checks);
    const accepts = !step.tryOut ? null : predicateFor
      ? predicateFor(step.tryOut)
      : new Function("return (" + step.tryOut.checkSrc + ")")();
    for (const { name, defaults } of variants) {
      const base = { ...defaults, ...step.sim };
      // Director.seekStep preserves non-default variant parameters even
      // when the storyboard specifies a different value for that field.
      if (name !== variants[0].name) {
        for (const [key, value] of Object.entries(defaults ?? {})) {
          if (variants.some(v => v.defaults?.[key] !== variants[0].defaults?.[key])) base[key] = value;
        }
      }
      for (const c of controls) {
        if (c.values && !c.values.includes(base[c.id])) {
          throw new Error("Step " + index + " (" + name + ") needs an allowed stop for " + c.id);
        }
      }
      function probe(params, preset, reference) {
        const sim = model(Object.freeze({ ...params }), name, reference?.time ?? 0);
        if (!sim || typeof sim !== "object" || Object.values(sim).some(v => typeof v === "number" && !Number.isFinite(v))) {
          throw new Error("Invalid model output on step " + index + " " + JSON.stringify(params));
        }
        tested++;
        const passed = accepts && accepts(sim, params, name);
        if (accepts && typeof passed !== "boolean") throw new Error("Step " + index + " must return a boolean");
        if (passed && !reference) witnesses[index] ??= { name, params };
        for (const c of claims) {
          if (c.when === "success" && !passed) continue;
          if (c.when === "preset" && (!preset || (c.variant && c.variant !== name))) continue;
          for (const r of c.checks) {
            const value = sim?.[r.field];
            const valid = matches(value, r);
            if (!valid) throw new Error("Evidence " + c.id + " failed on step " + index + " (" + name +
              ") " + JSON.stringify(params) + ": " + r.field + "=" + value + ", expected " + JSON.stringify(r));
          }
        }
        if (accepts && evidence.version === 2 && !passed && claims.filter(c => c.when === "success")
            .every(c => c.checks.every(r => matches(sim[r.field], r)))) {
          throw new Error("Challenge rejects a correct answer on step " + index + " " + JSON.stringify(params));
        }
        if (reference) {
          references++;
          if (accepts && passed !== reference.accepted) throw new Error(reference.id + " unexpected challenge outcome");
          for (const rule of reference.checks) {
            if (!matches(sim[rule.field], rule)) throw new Error(reference.id + " expected " + JSON.stringify(rule) + ", got " + sim[rule.field]);
          }
        }
      }
      probe(base, true);
      for (const test of evidence.cases ?? []) {
        if (test.variant === name && test.step === index) probe({ ...base, ...test.params }, false, test);
      }
      if (!accepts && !claims.some(c => !c.when || c.when === "always")) continue;
      // Exhaust small grids. On large grids include extremes, quartiles and
      // reproducible mixed settings, and explicitly report the sampling limit.
      if (sampled) {
        for (const a of axes) {
          const count = Math.min(a.count, 101);
          for (let i = 0; i < count; i++) {
            probe({ ...base, [a.id]: a.at(Math.round(i * (a.count - 1) / Math.max(1, count - 1))) }, false);
          }
        }
      }
      let seed = 12345;
      for (let n = 0; n < Math.min(budget, combinations); n++) {
        const params = { ...base };
        let pos = n;
        for (const a of axes) {
          let i = pos % a.count;
          pos = Math.floor(pos / a.count);
          if (sampled) {
            seed = (1664525 * seed + 1013904223) >>> 0;
            i = n < 5 ? Math.round(n * (a.count - 1) / 4) : Math.floor(seed / 4294967296 * a.count);
          }
          params[a.id] = a.at(i);
        }
        probe(params, false);
      }
    }
    if (accepts && !witnesses[index]) throw new Error("No passing state found for step " + index + (sampled ? " in sample" : ""));
  }
  if (references !== (evidence.cases?.length ?? 0)) throw new Error("Unexecuted reference case");
  return { tested, sampled, witnesses, references };
}

// Browser only. Exercise the same input event path a learner uses. Timed cases
// belong to the pure model because the animation clock cannot be scrubbed.
export function replayCases(tests, controls) {
  const studio = window.__studio;
  const sliders = [...document.querySelectorAll("input[data-control]")];
  let replayed = 0;
  for (const t of tests) {
    if (t.time) continue;
    studio.seekStep(t.step);
    studio.setVariant(t.variant);
    for (const c of controls) {
      const input = sliders.find(el => el.dataset.control === c.id);
      if (!input) throw new Error(t.id + " missing slider " + c.id);
      const value = t.params[c.id];
      input.value = String(c.values ? c.values.indexOf(value) : value);
      input.dispatchEvent(new Event("input", { bubbles:true }));
    }
    const state = studio.state();
    if (state.step !== t.step || state.variant !== t.variant || controls.some(c => state.params[c.id] !== t.params[c.id])) {
      throw new Error(t.id + " unreachable in the player");
    }
    if (t.accepted !== undefined && (!state.challenge.active || state.challenge.verified !== t.accepted)) {
      throw new Error(t.id + " wrong challenge feedback in the player");
    }
    for (const rule of t.checks) {
      const value = state.sim[rule.field];
      const ok = rule.eq !== undefined ? value === rule.eq :
        Number.isFinite(value) && value >= (rule.min ?? -Infinity) && value <= (rule.max ?? Infinity);
      if (!ok) throw new Error(t.id + " player mismatch for " + rule.field);
    }
    replayed++;
  }
  return replayed;
}
