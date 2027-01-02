// A label that states a figure in plain digits keeps saying it when the model moves on. This
// finds each one whose figure belongs to a value that a slider, a preset or the voice can change.
const FIGURE = /(?<![\w.{])\d[\d,]*(?:\.\d+)?/g;
// "At least 3 watts" is a goal and "70 mL at rest" names its own setting. Both stay true.
const BOUNDED = /\b(at least|at most|up to|over|under|at rest|at first|at the start|when)\b/i;
const list = v => Array.isArray(v) ? v : [];

/** Each label of a step or an answer that has a figure, the settings it was written for, and the settings a reader can reach from there. */
export function labelStates({ steps, variants, controls, spec }) {
  const preset = name => variants.find(v => v.name === name) ?? variants[0];
  const depths = list(spec?.depths).filter(d => d.steps);
  const answers = [...list(spec?.whatIfs), ...list(spec?.comparisons)].filter(a => a.callouts), named = new Set(answers.map(a => a.variant));
  const ends = (variant, params) => controls.filter(c => !c.hidden).flatMap(c => [c.values?.[0] ?? c.min, c.values?.at(-1) ?? c.max].map(value => ({ after: `moving ${c.label}`, variant, params: { ...params, [c.id]: value } })));
  const figures = labels => [...new Set(labels)].filter(l => !BOUNDED.test(l) && l.replace(/\{\w+\}/g, "").match(FIGURE));
  const inAnswers = answers.flatMap(a => {
    const variant = preset(a.variant).name, params = { ...preset(a.variant).defaults, ...a.set };
    return figures([...a.callouts.map(c => c.label), ...depths.flatMap(d => list(d.answers?.[a.id]?.callouts))])
      .map(label => ({ step: 0, label, start: { variant, params }, states: ends(variant, params) }));
  });
  return [...inAnswers, ...steps.flatMap((step, i) => {
    const variant = preset(step.variant).name, params = { ...preset(step.variant).defaults, ...step.sim };
    const labels = [...list(step.callouts).map(c => c.label), ...depths.flatMap(d => list(d.steps[i]?.callouts))];
    const states = [];
    let moved = params;
    for (const { set } of list(spec?.steps?.[i]?.cues)) if (set) { moved = { ...moved, ...set }; states.push({ after: "the voice moves the sliders", variant, params: moved }); }
    // In a spec lesson a preset shows the opening labels, or those of the answer it opens.
    for (const v of variants) if (v.name !== variant && !named.has(v.name) && (i === 0 || !spec?.steps)) states.push({ after: `choosing ${v.label}`, variant: v.name, params: { ...params, ...v.defaults } });
    states.push(...ends(variant, params));
    return figures(labels).map(label => ({ step: i, label, start: { variant, params }, states }));
  })];
}

const says = (value, figure) => {
  if (typeof value !== "number") return false;
  const digits = figure.replaceAll(",", ""), places = digits.split(".")[1]?.length ?? 0;
  // 343.2 is written 343, but 0.96 is not written 1.
  return value === Number(digits) || (digits.replace(".", "").length > 1 && Number(value.toFixed(places)) === Number(digits));
};

/** What goes stale. `run` gives the model's results for { params, variant }. */
export function staleLabels(config, run) {
  const names = new Map([...list(config.controls), ...list(config.telemetry)].map(r => [r.id, r.label]));
  return labelStates(config).flatMap(({ step, label, start, states }) => {
    const values = state => ({ ...run(state), ...state.params }), at = values(start);
    for (const figure of label.match(FIGURE)) {
      const same = Object.keys(at).filter(id => says(at[id], figure));
      const changed = same.length && states.find(s => { const now = values(s); return !same.some(id => says(now[id], figure)); });
      if (!changed) continue;
      const id = same.find(k => names.has(k));
      return [{ step, label, figure, after: changed.after, ...(id ? { id, name: names.get(id), now: values(changed)[id] } : {}) }];
    }
    return [];
  });
}
