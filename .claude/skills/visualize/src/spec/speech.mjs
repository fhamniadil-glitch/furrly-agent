// Every sentence a spec lesson can say, so all of it can be recorded beforehand.
import { answerWords, sentences } from "../contracts/speech.mjs";
import { onGrid } from "../evidence/validate.mjs";
import { atDepth, fillWords } from "./depth.mjs";
import { evaluateExpr } from "./expr.mjs";
import { evaluateSpecModel } from "./integrators.mjs";

// Opening a step returns to a preset, so those come first. Enough for every stop of one slider.
const MAX_READINGS = 40;
const list = value => Array.isArray(value) ? value : [];

// A sentence that reads a value is recorded for each value one control can give it.
function readings(spec, step, sentence) {
  if (!/\{\w+\}/.test(sentence)) return [sentence];
  const defaults = Object.fromEntries(spec.parameters.map(p => [p.id, p.default])), said = new Set();
  const add = params => { if (said.size < MAX_READINGS) said.add(fillWords(spec, sentence, evaluateSpecModel(spec, params))); };
  const presets = (spec.variants?.length ? spec.variants : [{}]).map(v => ({ ...defaults, ...v.defaults, ...step.sim }));
  presets.forEach(add);
  for (const base of presets) for (const p of spec.parameters) {
    for (let k = 0; p.slider !== false && k <= Math.round((p.max - p.min) / p.step); k++) add({ ...base, [p.id]: Number((p.min + k * p.step).toFixed(6)) });
  }
  return [...said];
}

export function spokenSentences(spec) {
  const said = new Set(), add = (...texts) => { for (const text of texts) if (text) for (const s of sentences(text)) said.add(s); };
  for (const id of spec.depths?.map(d => d.id) ?? [null]) {
    const own = atDepth(spec, id);
    for (const step of own.steps) for (const s of sentences(step.narration)) for (const r of readings(own, step, s)) said.add(r);
    for (const w of list(own.whatIfs)) add(w.question, ...w.chain.flatMap(link => [link.text, link.still]));
    for (const c of list(own.comparisons)) add(c.question, ...c.rows.map(r => r.text), ...c.verdicts.map(v => v.text));
    for (const part of Object.values(own.learningLoop ?? {})) {
      if (typeof part === "string") add(part);
      else { add(part.prompt); part.options.forEach((_, i) => add(answerWords(part, i))); }
    }
  }
  return [...said];
}

// The recordings this lesson needs, and any that are missing.
export function voiceFor(spec, recorded) {
  const lines = {}, missing = [];
  for (const s of spokenSentences(spec)) if (Object.hasOwn(recorded?.lines ?? {}, s)) lines[s] = recorded.lines[s]; else missing.push(s);
  return { voice: { voice: recorded?.voice ?? null, lines }, missing };
}

// A cue shows a part, moves a control or plays the note, at the moment the voice reaches a phrase.
export function cueIssues(spec) {
  const issues = [], taken = new Set([...list(spec.whatIfs), ...list(spec.comparisons)].flatMap(w => Object.keys(w.set ?? {})));
  const defaults = Object.fromEntries(spec.parameters.map(p => [p.id, p.default]));
  // Every stop the voice moves the controls through, from each preset. None may solve the reader's challenge.
  const solves = (step, cues) => (spec.variants?.length ? spec.variants : [{}]).some(v => {
    const params = { ...defaults, ...v.defaults, ...step.sim }, solved = () => { try { return Boolean(evaluateExpr(step.tryOut.expr, evaluateSpecModel(spec, params))); } catch { return false; } };
    if (solved()) return false;
    return cues.some(cue => {
      const from = { ...params };
      return Array.from({ length: 21 }, (_, k) => k / 20).some(k => {
        for (const [id, to] of Object.entries(cue.set ?? {})) {
          const p = spec.parameters.find(x => x.id === id);
          params[id] = Number((p.min + Math.round((from[id] + (to - from[id]) * k - p.min) / p.step) * p.step).toFixed(6));
        }
        return solved();
      });
    });
  });
  const check = (step, at, task) => {
    if (step?.cues === undefined) return;
    const fail = message => issues.push([at, message]);
    if (!Array.isArray(step.cues) || !step.cues.length || step.cues.length > 6) return fail("List 1 to 6 cues.");
    let from = 0;
    for (const cue of step.cues) {
      const found = typeof cue?.say === "string" && cue.say.trim() ? String(step.narration).indexOf(cue.say, from) : -1;
      if (found < 0) { fail(`“${cue?.say}” is not in the narration, or not in this order.`); continue; }
      from = found + 1;
      const extra = Object.keys(cue).find(k => !["say", "part", "set", "hear"].includes(k));
      if (extra || ["part", "set", "hear"].filter(k => cue[k] !== undefined).length !== 1) fail("A cue needs say, and one of part, set or hear.");
      if (cue.hear !== undefined && (cue.hear !== true || !spec.tone)) fail("hear may only be true, in a lesson with a tone.");
      if (cue.part !== undefined && !spec.entities.some(e => e.id === cue.part)) fail("Unknown part " + cue.part + ".");
      for (const [id, value] of Object.entries(cue.set ?? {})) {
        const p = spec.parameters.find(x => x.id === id);
        if (!p || !onGrid(p, value)) fail(`${id} cannot be ${value}.`);
        else if (taken.has(id)) fail(`${id} opens a what-if or comparison, so narration may not move it.`);
      }
    }
    if (task && !issues.some(([where]) => where === at) && solves(task, step.cues)) fail("The voice may not solve the challenge for the reader.");
  };
  spec.steps.forEach((step, i) => {
    const task = step.tryOut && step;
    check(step, `$.steps[${i}].cues`, task);
    list(spec.depths).forEach((d, k) => {
      if (!d?.steps) return;
      if (step.cues && !d.steps[i]?.cues) issues.push([`$.depths[${k}].steps[${i}].cues`, "Cue this depth's own words too."]);
      check(d.steps[i], `$.depths[${k}].steps[${i}].cues`, task);
    });
  });
  return issues;
}
