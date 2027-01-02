// The agent critiques its own lesson before anyone sees it. It judges the
// pictures. This file decides what a machine can: what is measurably wrong, and
// whether a round really improved the weakest picture without breaking another.
export const MAX_ROUNDS = 3;
const PASS = 4;

const said = (value, words) => typeof value === "string" && value.trim().split(/\s+/).length >= words && !/^(todo|tbd|n\/?a|none|ok|fine|good)\b/i.test(value.trim());

// What went measurably wrong in each picture. "fix" must be resolved or
// explained. "look" is a hint about where to look.
export function findings({ pictures, controls = [], errors = [], stale = [] }) {
  const found = [];
  const add = (level, picture, kind, text) => found.push({ id: picture + "." + kind, level, picture, text });
  if (errors.length) add("fix", "page", "errors", "The page logs errors: " + errors[0]);
  for (const p of pictures) {
    for (const [a, b] of p.covered ?? []) add("fix", p.id, "covered-" + a.replace(/\W+/g, "-").slice(0, 24), `“${a}” is covered by “${b}”.`);
    for (const text of p.behind ?? []) add("fix", p.id, "behind-" + text.replace(/\W+/g, "-").slice(0, 24), `The model runs behind “${text}”.`);
    for (const text of p.clipped ?? []) add("fix", p.id, "clipped-" + text.replace(/\W+/g, "-").slice(0, 24), `“${text}” is cut off.`);
    for (const text of p.pointless ?? []) add("fix", p.id, "pointless-" + text.replace(/\W+/g, "-").slice(0, 24), `“${text}” points at a spot where nothing is drawn.`);
    if (p.sameAs) add("fix", p.id, "same", `Shows the same picture as ${p.sameAs}. A step needs something new to look at.`);
    if (p.still) add("fix", p.id, "still", "Answering the question leaves the model as it was. Let the learner watch it happen.");
    if (p.share < 0.12) add("look", p.id, "small", `The subject fills ${Math.round(100 * p.share)}% of the page.`);
    if (p.words > 45) add("look", p.id, "long", `${p.words} words to read or hear.`);
    if (p.labels === 0) add("look", p.id, "unlabelled", "Nothing in the picture is named.");
  }
  for (const s of stale) add("fix", "step-" + (s.step + 1), "stale-" + s.label.replace(/\W+/g, "-").slice(0, 24),
    `“${s.label}” still says ${s.figure} after ${s.after}. ${s.id ? `Write {${s.id}} there, so it follows ${s.name}.` : "Leave the figure out, or say which setting it belongs to."}`);
  for (const c of controls) if (!c.visible) add("fix", "page", "dead-" + c.id, `Moving “${c.label}” changes nothing in the picture.`);
  return found;
}

// Blank notes for one round. The agent fills them in after looking.
export function blankNotes(pictures, strips = []) {
  return {
    pictures: Object.fromEntries(pictures.map(p => [p.id, { says: p.says ?? "", sees: "", matches: "", weak: "", score: null }])),
    ...Object.fromEntries(strips.map(s => [s.id, ""])),
    weakest: "", change: "", accepted: {},
  };
}

// Why these notes are not a critique yet.
export function noteProblems(notes, facts) {
  const problems = [], sentences = new Set();
  for (const { id } of facts.pictures) {
    const n = notes?.pictures?.[id];
    if (!said(n?.sees, 6)) problems.push(`${id}: say in a sentence what a newcomer would see.`);
    else if (sentences.has(n.sees.trim())) problems.push(`${id}: describe this picture, not the one before it.`);
    else sentences.add(n.sees.trim());
    if (!said(n?.matches, 6)) problems.push(`${id}: compare the picture with its words. Say what shows them, or what contradicts them.`);
    if (!said(n?.weak, 4)) problems.push(`${id}: name its weakest part.`);
    if (!Number.isInteger(n?.score) || n.score < 1 || n.score > 5) problems.push(`${id}: score it from 1 to 5.`);
  }
  for (const { id } of facts.strips ?? []) if (!said(notes?.[id], 12)) problems.push(`${id}: follow one part along each row, and say what vanishes, jumps or passes through something, or that nothing does.`);
  if (problems.length) return problems;
  const lowest = Math.min(...facts.pictures.map(p => notes.pictures[p.id].score));
  if (notes.pictures[notes.weakest]?.score !== lowest) problems.push("weakest: name a picture with the lowest score.");
  if (!said(notes.change, 5)) problems.push("change: say what you will change in that picture.");
  for (const [id, reason] of Object.entries(notes.accepted ?? {})) {
    if (!facts.findings.some(f => f.id === id)) problems.push(`accepted: there is no finding ${id}.`);
    else if (!said(reason, 6)) problems.push(`accepted: say why ${id} is right as it is.`);
  }
  return problems;
}

// Rounds oldest first: { facts, notes }. From the second round, facts.changed
// says how much of the picture named weakest in the round before is different.
export function verdict(rounds) {
  const now = rounds.at(-1), before = rounds.at(-2);
  const problems = noteProblems(now.notes, now.facts);
  if (problems.length) return { status: "incomplete", problems };
  const open = now.facts.findings.filter(f => f.level === "fix" && !now.notes.accepted?.[f.id]);
  const reasons = open.map(f => `${f.picture}: ${f.text}`);
  if (before) {
    const had = new Set(before.facts.findings.map(f => f.id));
    const broke = open.filter(f => !had.has(f.id));
    if (broke.length) return { status: "worse", problems: broke.map(f => `New in this round. ${f.picture}: ${f.text}`), next: "Undo the last change, or fix what it broke, and look again." };
    const target = before.notes.weakest, was = before.notes.pictures[target].score, is = now.notes.pictures[target]?.score;
    if (now.facts.changed !== undefined && now.facts.changed < 0.002) reasons.push(`${target}: it was the weakest, and it still looks the same.`);
    else if (is !== undefined && is <= was) reasons.push(`${target}: the change did not raise its score.`);
  } else reasons.push(`${now.notes.weakest}: ${now.notes.change}`);
  for (const [id, n] of Object.entries(now.notes.pictures)) if (n.score < PASS) reasons.push(`${id} scores ${n.score}. ${n.weak}`);
  if (!reasons.length) return { status: "ready", problems: [] };
  const unique = [...new Set(reasons)];
  return rounds.length >= MAX_ROUNDS
    ? { status: "stop", problems: unique, next: `${MAX_ROUNDS} rounds are done. Show the lesson as a draft and tell the user what is still open.` }
    : { status: "again", problems: unique, next: "Fix the first of these, rebuild and look again." };
}
