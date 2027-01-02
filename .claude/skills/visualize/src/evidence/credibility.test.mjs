import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { citationIssue, classifySource, sourceLabels } from "./credibility.mjs";
import { requireResearch, researchReport } from "./research.mjs";

const ROOT = join(import.meta.dirname, "../..");
const site = (url, more) => ({ id: "ref", title: "A page", url, ...more });
const status = (url, more) => classifySource(site(url, more)).status;

test("background sites never qualify, whatever the author declares", () => {
  const claimed = { type: "paper", publisher: "A University", why: "Everybody in the field relies on this page." };
  for (const url of ["https://en.wikipedia.org/wiki/CPU_cache", "https://en.m.wikipedia.org/wiki/CPU_cache", "https://EN.WIKIPEDIA.ORG/wiki/X",
    "https://web.archive.org/web/2026/https://en.wikipedia.org/wiki/X", "https://example.org/proxy?u=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FX",
    "https://www.reddit.com/r/x", "https://someone.medium.com/post", "https://youtu.be/abc", "https://chatgpt.com/share/1", "https://www.investopedia.com/x"]) {
    assert.equal(status(url), "background", url);
    assert.equal(status(url, claimed), "background", url);
  }
  assert.equal(classifySource({ id: "saved", title: "Wikipedia · CPU cache", revision: "1" }).status, "background");
});

test("known publishers are recognised without swallowing lookalikes", () => {
  for (const [url, type] of [["https://www.rfc-editor.org/rfc/rfc9293.txt", "standard"], ["https://www.grc.nasa.gov/x", "government"],
    ["https://ntrs.nasa.gov/x", "paper"], ["https://www.ons.gov.uk/x", "government"], ["https://web.mit.edu/x", "institution"],
    ["https://www.cam.ac.uk/x", "institution"], ["https://openstax.org/books/x", "textbook"], ["https://arxiv.org/abs/1706.03762", "paper"]]) {
    assert.deepEqual([classifySource(site(url)).status, classifySource(site(url)).type], ["credible", type], url);
  }
  for (const url of ["https://notnasa.gov.example.com/x", "https://fakeopenstax.org/x", "https://mit.edu.example.net/x"]) assert.equal(status(url), "undeclared", url);
  // These end in or contain a background name without belonging to it.
  assert.notEqual(status("https://netflix.com/x"), "background");
  assert.equal(classifySource(site("https://arxiv.org/abs/1", { title: "Learning from Wikipedia" })).status, "credible");
});

test("an unfamiliar site needs a type, a publisher and a reason", () => {
  const url = "https://www.akkadia.org/drepper/cpumemory.pdf", full = { type: "paper", publisher: "Ulrich Drepper", why: "Measured by a C library maintainer." };
  assert.equal(status(url), "undeclared");
  for (const key of Object.keys(full)) assert.equal(status(url, { ...full, [key]: undefined }), "undeclared", key);
  assert.equal(status(url, { ...full, type: "vibes" }), "undeclared");
  assert.equal(status(url, full), "credible");
});

test("a background source may accompany a credible one, and a dispute needs two", () => {
  const sources = new Map([["wiki", site("https://en.wikipedia.org/wiki/X")], ["nasa", site("https://nasa.gov/x")], ["mit", site("https://mit.edu/x")]]);
  const issue = (kind, ...ids) => citationIssue({ id: "c", kind, sources: ids }, sources);
  assert.match(issue("sourced", "wiki"), /c needs a credible source/);
  assert.match(issue("derived", "wiki"), /credible source/, "relabelling a claim does not avoid the rule");
  assert.equal(issue("sourced", "wiki", "nasa"), null);
  assert.match(issue("disputed", "wiki", "nasa"), /each side/);
  assert.equal(issue("disputed", "mit", "nasa"), null);
  assert.equal(issue("derived"), null);
});

test("research is checked on a draft, before a model exists", () => {
  const doc = { version: 2, draft: true, sources: [{ ...site("https://nasa.gov/x"), id: "nasa" }],
    claims: [{ id: "thrust", kind: "sourced", text: "It pushes.", sources: ["nasa"], passages: { nasa: "the engine pushes" } }] };
  assert.equal(researchReport(doc).ready, true);
  const broken = patch => { const d = structuredClone(doc); patch(d); return researchReport(d).problems.join(" "); };
  assert.match(broken(d => { d.claims = []; }), /List the claims/);
  assert.match(broken(d => { d.sources = []; }), /not in the source list/);
  assert.match(broken(d => { delete d.claims[0].sources; }), /cites nothing/);
  assert.match(broken(d => { delete d.claims[0].passages; }), /passage/);
  assert.match(broken(d => { d.sources[0].url = "nasa"; }), /valid address/);
  assert.match(broken(d => { d.selfContained = "Everything here is simple arithmetic."; }), /Remove selfContained/);
  assert.match(broken(d => { d.claims[0] = { id: "sum", kind: "derived", text: "2 + 2 = 4" }; }), /selfContained/);
  assert.equal(researchReport({ selfContained: "Everything here is simple arithmetic.", claims: [{ id: "sum", kind: "derived" }] }).ready, true);
  assert.throws(() => requireResearch({ claims: [] }), /Finish the research before building/);
  assert.equal(requireResearch({ claims: [] }, { preview: true }).ready, false);
});

test("readers see what kind of source each one is", () => {
  assert.deepEqual(sourceLabels([{ ...site("https://nasa.gov/x"), id: "a" }, { ...site("https://en.wikipedia.org/wiki/X"), id: "b" }]),
    { a: "Government or central bank", b: "Background reading" });
});

test("every lesson in the repository has done its research", () => {
  const files = [...readdirSync(join(ROOT, "examples/specs")).filter(f => f.endsWith(".spec.json")).map(f => "examples/specs/" + f),
    ...["lru-studio", "schwarzschild", "turbofan-studio"].map(s => `examples/${s}/evidence.json`)];
  assert.ok(files.length > 15);
  for (const f of files) assert.deepEqual(researchReport(JSON.parse(readFileSync(join(ROOT, f), "utf8"))).problems, [], f);
});

test("the spec command refuses an unsourced lesson and labels a preview", t => {
  const dir = mkdtempSync(join(tmpdir(), "viz-research-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const spec = JSON.parse(readFileSync(join(ROOT, "examples/specs/gear-pair.spec.json"), "utf8"));
  delete spec.selfContained;
  const file = join(dir, "gear.spec.json"), out = join(dir, "gear.html");
  writeFileSync(file, JSON.stringify(spec));
  const build = (...flags) => execFileSync(process.execPath, [join(ROOT, "scripts/spec.mjs"), "build", file, ...flags, "--out", out], { encoding: "utf8", stdio: "pipe" });
  assert.throws(() => build("--strict-visual"), /Finish the research before building/);
  assert.throws(() => build(), /Finish the research before building/);
  assert.throws(() => build("--strict-visual", "--preview"), /Choose --preview or --strict-visual/);
  assert.match(build("--preview"), /Built/);
});
