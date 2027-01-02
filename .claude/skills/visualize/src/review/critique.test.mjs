import { test } from "node:test";
import assert from "node:assert/strict";
import { blankNotes, findings, MAX_ROUNDS, noteProblems, verdict } from "./critique.mjs";

const pictures = [{ id: "open", share: 0.4, labels: 2, words: 20 }, { id: "step-2", share: 0.4, labels: 2, words: 20 }];
const facts = (over = {}) => { const f = { pictures, controls: [], ...over }; return { ...f, findings: findings(f) }; };
const notes = (scores = {}, over = {}) => ({
  pictures: Object.fromEntries(pictures.map(p => [p.id, { sees: `A newcomer sees the engine clearly in ${p.id}`, matches: "the fan is turning, as the words say", weak: "the label sits too far away", score: scores[p.id] ?? 4 }])),
  weakest: Object.entries({ open: 4, "step-2": 4, ...scores }).sort((a, b) => a[1] - b[1])[0][0], change: "Move the camera closer to the fan", accepted: {}, ...over,
});

test("a first look always leads to a change", () => {
  assert.equal(noteProblems(blankNotes(pictures), facts()).length, 8);
  const first = verdict([{ facts: facts(), notes: notes({ open: 5 }) }]);
  assert.equal(first.status, "again");
  assert.match(first.problems[0], /step-2: Move the camera closer/);
});

test("lazy or flattering notes are refused", () => {
  const refuse = (change, pattern) => { const n = notes(); change(n); assert.match(noteProblems(n, facts()).join("\n"), pattern); };
  refuse(n => { n.pictures.open.sees = "Good"; }, /open: say in a sentence/);
  refuse(n => { n.pictures["step-2"].sees = n.pictures.open.sees; }, /not the one before/);
  refuse(n => { n.pictures.open.matches = "ok"; }, /open: compare the picture with its words/);
  refuse(n => { n.pictures.open.score = 9; }, /from 1 to 5/);
  refuse(n => { n.pictures["step-2"].score = 2; n.weakest = "open"; }, /lowest score/);
  refuse(n => { n.accepted = { "open.imaginary": "it does not matter to anyone here" }; }, /no finding/);
});

test("the second look must show a real improvement", () => {
  const one = { facts: facts(), notes: notes({ "step-2": 2 }) };
  const two = (over, scores = {}) => verdict([one, { facts: facts(over), notes: notes(scores) }]);
  assert.equal(two({ changed: 0.2 }).status, "ready");
  assert.match(two({ changed: 0 }).problems[0], /still looks the same/);
  assert.match(two({ changed: 0.2 }, { "step-2": 2 }).problems[0], /did not raise its score/);
  assert.match(two({ changed: 0.2 }, { open: 3 }).problems[0], /open scores 3/);
  const broke = two({ changed: 0.2, pictures: [{ ...pictures[0], covered: [["Front fan", "Tune"]] }, pictures[1]] });
  assert.equal(broke.status, "worse");
  assert.match(broke.problems[0], /“Front fan” is covered by “Tune”/);
});

test("an answer has to move the model, and the model stays out from behind controls", () => {
  const found = findings({ pictures: [{ ...pictures[0], still: true, behind: ["Age 12"] }] });
  assert.deepEqual(found.map(f => [f.id, f.level]), [["open.behind-Age-12", "fix"], ["open.still", "fix"]]);
});

test("a stale label and a label that points at nothing have to be put right", () => {
  const found = findings({ pictures: [{ ...pictures[0], pointless: ["Gas behind"] }],
    stale: [{ step: 2, label: "Shakes 440 times", figure: "440", after: "the voice moves the sliders", id: "pitchHz", name: "Pitch", now: 880 }] });
  assert.deepEqual(found.map(f => f.level), ["fix", "fix"]);
  assert.match(found[0].text, /points at a spot where nothing is drawn/);
  assert.match(found[1].text, /still says 440 after the voice moves the sliders\. Write \{pitchHz\}/);
});

test("a strip of frames has to be read too", () => {
  const f = { ...facts(), strips: [{ id: "changes" }] };
  assert.match(noteProblems(notes(), f).join(), /changes: follow one part along each row/);
  assert.deepEqual(noteProblems(notes({}, { changes: "I followed the coins along each row and none of them vanish or jump" }), f), []);
});

test("measured problems stay open until fixed or explained, and rounds are limited", () => {
  const dead = { changed: 0.2, controls: [{ id: "mu", label: "Friction", visible: false }] };
  const one = { facts: facts(dead), notes: notes({ open: 3 }) };
  const again = verdict([one, { facts: facts(dead), notes: notes() }]);
  assert.match(again.problems[0], /Moving “Friction” changes nothing/);
  const why = { "page.dead-mu": "Friction only matters while braking, and step two shows that" };
  assert.equal(verdict([one, { facts: facts(dead), notes: notes({}, { accepted: why }) }]).status, "ready");
  const stuck = Array(MAX_ROUNDS).fill({ facts: facts(dead), notes: notes() });
  assert.equal(verdict(stuck).status, "stop");
});
