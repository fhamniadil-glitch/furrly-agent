import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createCatalog } from "./catalog.mjs";
import { routeTopicWithCatalog } from "../mcp/catalog.mjs";

const examples = JSON.parse(readFileSync(new URL("../../evals/routing.json", import.meta.url)));
// Freeze the comparison set. Publishing a new lesson should not break a negative example.
const ids = new Set(examples.catalog.map(([, id]) => id));
const lessons = createCatalog().list().lessons.filter(m => ids.has(m.id));
const catalog = { list: () => ({ lessons, skipped: 0, nextScanOffset: null }) };
const route = (prompt, options) => routeTopicWithCatalog(catalog, { prompt, ...options });

test("routing examples cover 114 distinct requests against the original nine subjects", () => {
  const prompts = Object.values(examples).flat().map(item => Array.isArray(item) ? item[0] : item);
  assert.equal(prompts.length, 114);
  assert.equal(new Set(prompts).size, 114);
  assert.equal(lessons.length, 9);
});

for (const [group, engine, mode] of [
  ["physical", "A", "interactive"], ["conceptual", "C", "interactive"],
  ["guidedPhysical", "A", "studio"], ["guidedConceptual", "C", "studio"],
]) {
  test(group + " prompts choose both the right renderer and the right entry view", () => {
    for (const prompt of examples[group]) {
      const { routing: r } = route(prompt);
      assert.deepEqual([r.ambiguous, r.engine, r.mode], [false, engine, mode], prompt);
    }
  });
}

test("unknown subjects and tied signals need clarification", () => {
  for (const prompt of examples.clarify) {
    const result = route(prompt);
    assert.equal(result.routing.ambiguous, true, prompt);
    assert.equal(result.action, "clarify", prompt);
  }
});

test("a subject the word list does not know gets no renderer, only the rule for choosing one", () => {
  for (const prompt of [...examples.unlisted, ...examples.clarify]) {
    const { routing } = route(prompt);
    assert.deepEqual([routing.engine, routing.name, routing.kitPath, routing.recommendedPrimitives], [null, null, null, []], prompt);
    assert.match(routing.reason, /show that thing/, prompt);
  }
  // Naming the engine settles it.
  assert.equal(route(examples.unlisted[0], { engine: "A" }).routing.engine, "A");
});

test("explicit output constraints take priority without reading the catalog", () => {
  for (const prompt of examples.skip) {
    const result = routeTopicWithCatalog({ list: () => assert.fail(prompt) }, { prompt });
    assert.equal(result.action, "skip", prompt);
    assert.deepEqual(result.existingMatches, []);
  }
});

test("a real incident with explicitly missing observations needs evidence before a model", () => {
  for (const prompt of [
    "Why did the queue grow yesterday? We have no metrics yet.",
    "Show why our jet engine failed last week. We don't have any readings.",
    "What caused the production outage? Logs are unavailable.",
    "Diagnose my cache slowdown without telemetry.",
    "Explain the root cause of yesterday’s delays. We didn't collect any data.",
    "Why is our LRU cache slow? No traces.",
  ]) {
    const answer = routeTopicWithCatalog({ list: () => assert.fail("Unexpected catalog lookup for " + prompt) },
      { prompt, engine: "A", mode: "studio" });
    assert.equal(answer.action, "clarify", prompt);
    assert.match(answer.reason, /evidence/i);
    assert.deepEqual(answer.existingMatches, []);
    assert.equal(answer.nextScanOffset, null);
    assert.equal(answer.routing.mode, "studio");
  }
  assert.equal(route("Text only. Why did our queue grow? No logs.").action, "skip");
});

test("a generic explanation or an explicitly hypothetical experiment needs no incident records", () => {
  for (const prompt of [
    "Show me a queue with no metrics panel.",
    "Why can a queue grow? We have no real measurements.",
    "Show what could happen to our queue with double the traffic. We have no metrics yet.",
    "Illustrate two possible causes for yesterday's backlog with a toy queue and no data.",
    "Why did our queue grow yesterday? Here is the trace.",
    "Why did our queue grow yesterday with no data loss?",
    "Show how my jet engine works without an audio track.",
  ]) assert.ok(["build", "inspect"].includes(route(prompt).action), prompt);
});

test("rank real subjects including short IDs and distinctive phrases", () => {
  for (const [prompt, id] of examples.catalog) {
    const { action, existingMatches } = route(prompt);
    assert.equal(existingMatches[0]?.id, id, prompt);
    assert.equal(action, "inspect", prompt);
    assert.ok(existingMatches[0].matchBasis.length);
  }
});

test("incidental words and engine families alone never recommend an unrelated lesson", () => {
  for (const prompt of examples.noMatch) assert.deepEqual(route(prompt).existingMatches, [], prompt);
});

test("a shared verb, brand, or partial identifier is insufficient", () => {
  for (const prompt of [
    "Why is jet lag worse going east?", "What is a Tesla coil?", "Show how spacecraft fly.",
    "An atmospheric jet stream", "Show a multi-dimensional array", "Can I catch a falling object?",
    "I want to watch a V60 brew coffee", "How can I sort an array of agents?",
  ]) assert.deepEqual(route(prompt).existingMatches, [], prompt);
  assert.equal(route("Show a jet-engine cutaway").existingMatches[0].id, "turbofan-studio");
  assert.equal(route("Explain EUV").existingMatches[0].id, "asml-euv");
  assert.equal(route("Explain Ｖ６").existingMatches[0].id, "v6-engine");
  assert.equal(route("Show how a wristwatch works").action, "build");
});

test("requested output differs from an explanation of a format", () => {
  for (const prompt of [
    "Only Mermaid please", "Give me a plain text answer.", "Just the SQL query, please.",
    "Can you generate a photo of a jet engine?", "Do not generate a diagram. What is a jet engine?",
  ]) assert.equal(route(prompt).action, "skip", prompt);
  for (const prompt of [
    "Use SVG paths to explain Bézier curves", "Show how an ASCII encoding works",
    "Make a cutaway of a camera, without voice", "Show me a lesson on SQL query planning.",
    "Show the queue without a tutorial.", "Compare CSS layouts with an interactive model",
  ]) assert.notEqual(route(prompt).action, "skip", prompt);
});

test("preserve scan boundaries and report incomplete catalog searches", () => {
  const partial = { list: opts => {
    assert.equal(opts.scanOffset, 13);
    return { lessons: [], skipped: 34, nextScanOffset: 20 };
  } };
  const answer = routeTopicWithCatalog(partial, { prompt: "A bicycle derailleur", scanOffset: 13 });
  assert.deepEqual([answer.action, answer.skipped, answer.nextScanOffset], ["scan", 34, 20]);
  for (const prompt of [null, [], "   ", "x".repeat(2049)]) assert.throws(() => route(prompt), /topic/);
});

test("rank ties deterministically, keep review and evidence, and emit no original prompt or file paths", () => {
  const manifests = ["b", "d", "a", "c"].map(suffix => ({
    id: "local:sample-" + suffix, title: "Café geometry", about: "private-marker",
    filePath: "/private-marker", engine: "A", mode: null, review: { status: "missing", reviewed: false },
    evidenceStatus: "draft", originalPrompt: "private-marker",
  }));
  const result = routeTopicWithCatalog({ list: () => ({ lessons: manifests, skipped: 0, nextScanOffset: null }) },
    { prompt: "Cafe\u0301 geometry secret-prompt", engine: "C", mode: "studio" });
  assert.deepEqual(result.existingMatches.map(m => m.id), ["local:sample-a", "local:sample-b", "local:sample-c"]);
  assert.equal(result.routing.engine, "C");
  assert.equal(result.routing.mode, "studio");
  assert.deepEqual(result.existingMatches[0].review, manifests[0].review);
  assert.equal(result.existingMatches[0].evidenceStatus, "draft");
  assert.doesNotMatch(JSON.stringify(result), /private-marker|secret-prompt/);
});

test("a control phrase can locate an experiment without making a single slider name a topic", () => {
  const entries = [
    { id: "turbofan", title: "Jet engine", about: "Explore the bypass ratio.", review: { reviewed: false } },
    { id: "local:jet-demo", title: "Jet engine", mode: "interactive", controlLinkVersion: 1,
      controlLabels: ["Throttle", "Bypass ratio"], review: { reviewed: false } },
  ];
  const find = prompt => routeTopicWithCatalog({ list: () => ({ lessons: entries, skipped: 0, nextScanOffset: null }) },
    { prompt }).existingMatches;
  assert.deepEqual(find("Change the bypass ratio.").map(m => m.id), ["local:jet-demo", "turbofan"]);
  assert.deepEqual(find("Change the throttle"), []);
  assert.deepEqual(find("Show me a street bypass."), []);
});

test("equally relevant matches prioritize verified reviews, then link support, then stable IDs", () => {
  const entries = [
    { id: "local:black-hole" }, { id: "local:black-hole-demo", mode: "interactive", controlLinkVersion: 1 },
    { id: "other", mode: "studio" }, { id: "signed", review: { reviewed: true } },
  ].map(m => ({ title: "The edge of a black hole", ...m }));
  const { existingMatches } = routeTopicWithCatalog({
    list: () => ({ lessons: entries, skipped: 0, nextScanOffset: null }),
  }, { prompt: "Let me change the mass of a black hole" });
  assert.deepEqual(existingMatches.map(m => m.id), ["signed", "local:black-hole-demo", "other"]);
});

test("format and styling words in the subject leave the visual explanation available", () => {
  const ordinary = [
    "How does a query only return matching rows?",
    "How do submarines navigate with no visuals?",
    "How do bats hunt without visuals?",
    "Explain how JSON only allows double quotes",
    "Why does my SQL query only return one row?",
    "Fix the alignment of these boxes in my CSS please, and show me how flexbox works",
    "Explain why my code only works in production",
    "How can a screen reader work without a diagram?",
    "What happens if only JSON responses are allowed?",
    "How does a poster printer layer ink?",
  ];
  assert.deepEqual(ordinary.filter(q => route(q).action === "skip"), []);
  const formats = [
    "Render an image of a beautiful canyon", "Make a poster about caching",
    "Create a wallpaper showing the Milky Way", "Output JSON only",
    "Explain the result in plain text only", "No visuals please, just answer.",
    "Can you give me only the code?", "Write the answer without visuals.",
    "Explain it, no diagrams", "Explain with text only, please.",
    "Render only SVG for this chart", "Please give me a photo of the Moon.",
  ];
  assert.deepEqual(formats.filter(q => route(q).action !== "skip"), []);
});

test("natural phrases find related lessons without treating a loose noun as a match", () => {
  const cases = [
    ["How does the SpaceX tower catch the booster?", "mechazilla-catch"],
    ["How do multiple AI agents coordinate?", "multiagent-orchestration"],
    ["How does a flying car hover?", "morphing-evtol"],
    ["How does liquid cooling work in a datacenter?", "nvidia-rubin-nvl72"],
    ["How does an aircraft engine produce thrust?", "turbofan-studio"],
    ["Explain a high-bypass engine", "turbofan-studio"],
    ["How does a car engine work?", "v6-engine"],
    ["How does an internal combustion engine work?", "v6-engine"],
    ["How do airplane engines work?", "turbofan-studio"],
    ["How does a tower retrieve a rocket booster?", "mechazilla-catch"],
  ];
  assert.deepEqual(cases.filter(([q, id]) => {
    const r = route(q);
    return r.action !== "inspect" || r.existingMatches[0]?.id !== id || !r.existingMatches[0].matchBasis.length;
  }), []);
  for (const prompt of ["Explain liquid cooling in a kitchen fridge", "How does a cooling fan spin?",
    "How do aircraft wheels work?", "How does a car radio work?", "Explain a crane tower."]) {
    assert.deepEqual(route(prompt).existingMatches, [], prompt);
  }
});

test("plural and singular forms of switches, boxes and catches agree", () => {
  for (const [subject, query] of [["Network Switch", "network switches"], ["Gear Boxes", "gear box"],
    ["Latch Catch", "latch catches"], ["Network Cache", "network caches"]]) {
    const example = { list: () => ({ lessons: [{ id: "sample", title: "How a " + subject + " works" }] }) };
    assert.equal(routeTopicWithCatalog(example, { prompt: "Show " + query }).action, "inspect", query);
  }
});

test("explicit illustrative scenarios do not diagnose the real incident", () => {
  for (const prompt of [
    "Show me why our queue would grow if arrivals doubled. We have no metrics yet, so use a made-up example.",
    "Why did our queue grow? No logs. Show a hypothetical simulation instead.",
  ]) {
    const answer = route(prompt);
    assert.ok(["build", "inspect"].includes(answer.action), prompt);
    assert.match(answer.reason, /hypothetical/i);
  }
  assert.equal(route("Why did our queue grow? No data. Don't use a hypothetical example.").action, "clarify");
});

test("a PR request gets local comparison guidance without a catalog scan or implicit access", () => {
  for (const prompt of ["/visualize this PR", "Show me what changed in this pull request",
    "Visualize PR #58", "Walk me through the diff for my PR.", "Visualise this PR's impact",
    "Compare these commits", "Visualize the changes in this Git diff"]) {
    const result = routeTopicWithCatalog({ list: () => assert.fail("comparison needs no lesson scan") }, { prompt });
    assert.equal(result.action, "clarify", prompt);
    assert.equal(result.workflow, "code-review");
    assert.match(result.reason, /base and head/);
  }
  for (const prompt of ["How do pull requests work?", "Explain the pull request process", "Show how the git diff algorithm works", "Explain what a Git diff is",
    "Show how this PR campaign grew", "Visualize my PR interval over time",
    "How can I improve my PR in a 5k?", "Visualize a merge sort", "Visualize this PR in plain text only",
    "Explain why this PR broke production. We have no logs."]) {
    assert.notEqual(route(prompt).workflow, "code-review", prompt);
  }
});
