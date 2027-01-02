import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { pathToFileURL } from "node:url";
import { reviewPacket, emptyNotes, checkNoteShape, checkPacketNotes, renderPacket } from "../src/review/packet.mjs";
import { attest } from "../src/review/attestation.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { studioPage } from "../src/studio/director.mjs";
import { verifySources, sourceHash, requireCurrent } from "./lib/source-proof.mjs";
import { validateEvidence } from "../src/studio/evidence.mjs";
import { auditStates, checkLesson } from "./lib/evidence-check.mjs";
import { checkReviewRecord, EXPECTED_SHOTS } from "./lib/review-record.mjs";
import { reviewFor, sha256 } from "./lib/plates.mjs";
import { extractStudioConfigFromHtml } from "./studio-voice.mjs";
import { verifyReviewFile, buildReviewBrief } from "./studio-review.mjs";
import { simulateEngine, VARIANTS } from "../examples/turbofan/model.mjs";
import { simModel as cache } from "../examples/lru-studio/model.mjs";

const fixture = () => ({
  sceneId: "toy",
  steps: [{ title: "Double", narration: "Double the input.", tryOut: {
    prompt: "Find four", successText: "The result is four", checkSrc: "s => s.value === 4" } }],
  controls: [{id:"input", min:1, max:4, step:1}],
  variants: [{name:"default", defaults:{input:1}}],
  modelSrc: "function simModel(p){return {value:p.input*2}}",
  evidence: { version:1, limits:["Toy values only"], sources:[], claims:[
    {id:"four", kind:"derived", steps:[0], text:"The result is four", basis:"Two times two", when:"success", checks:[{field:"value",eq:4}]}
  ]}
});

function currentFixture() {
  const c = fixture();
  const expected = input => [{field:"value",eq:input * 2}];
  const four = ["four"];
  Object.assign(c.evidence, {
    version:2,
    coverage:[{title:four,narration:four,prompt:four,success:four}],
    cases:[2,3].map(input => ({
      id:input === 2 ? "match" : "miss", step:0, variant:"default", claim:"four",
      params:{input}, basis:"Double by addition", accepted:input === 2, checks:expected(input),
    })),
  });
  return c;
}

const original = "The test trace contains one line for each pair.";
function sourcedFixture() {
  const c = currentFixture();
  c.evidence.sources.push({id:"trace", type:"artifact", why:"The log this lesson was recorded from.", revision:"abc123", title:"Fixture", location:"Line one", sha256:sourceHash(original)});
  Object.assign(c.evidence.claims[0], {kind:"observed",sources:["trace"],passages:{trace:"one line for each pair"}});
  return c;
}

test("evidence rejects broken references, ambiguous comparisons, false coverage and missing success conditions", () => {
  const c = fixture(), claim = c.evidence.claims[0];
  validateEvidence(c);
  assert.throws(() => validateEvidence({...c, evidence:{...c.evidence, draft:true}}), /draft/);
  for (const patch of [{kind:"sourced"}, {kind:"disputed"}, {kind:"invented"}, {steps:[1]}, {checks:[]},
    {checks:[{field:"value",min:4,max:2}]}, {checks:[{field:"value",eq:1,maximum:3}]}, {when:"always"}]) {
    const bad = structuredClone(c);
    Object.assign(bad.evidence.claims[0],patch);
    assert.throws(() => validateEvidence(bad), /Evidence/);
  }
  c.evidence.claims.push(claim);
  assert.throws(() => validateEvidence(c), /duplicate/);
  c.evidence.claims.pop();
  c.steps.push({narration:"Uncovered"});
  assert.throws(() => validateEvidence(c), /no claims/);
});

test("sources use safe links, valid dates and distinct references for disagreement", () => {
  const c = fixture(), claim = c.evidence.claims[0];
  const ref = {id:"doc", title:"Reference",location:"Table 1", url:"javascript:alert(1)", accessed:"2026-01-01"};
  c.evidence.sources.push(ref);
  Object.assign(claim, {kind:"sourced", sources:["doc"]});
  assert.throws(() => studioPage(c), /HTTP/);
  ref.url = "https://example.org";
  ref.accessed = "2026-02-30";
  assert.throws(() => studioPage(c), /date/);
  ref.accessed = "2026-02-28";
  claim.kind = "disputed";
  claim.sources.push("doc");
  assert.throws(() => studioPage(c), /two distinct/);
  c.evidence.sources.push({id:"other", title:"Trace", location:"entry 2", revision:"abc"});
  claim.sources.push("other");
  claim.text = "</script><script>alert(1)</script>";
  const html = studioPage(c);
  assert.ok(!html.includes(claim.text));
  assert.equal(extractStudioConfigFromHtml(html).evidence.claims[0].text,claim.text);
});

test("every voice track must match its own variant and final script", () => {
  const c = fixture();
  c.steps[0].narrationByVariant = {default:"Updated"};
  c.voice = {variants:{default:[{audio:"abc",text:"Old"}]}};
  assert.throws(() => checkLesson(c), /stale voice/);
  c.voice.variants.default[0].text = "Updated";
  checkLesson(c);
  delete c.voice.variants.default;
  assert.throws(() => checkLesson(c), /stale voice/);
});

test("a predicate accepting an extra value produces a concrete counterexample", () => {
  const c = fixture();
  const model = p => ({value:p.input * 2});
  assert.equal(auditStates(c,model).witnesses[0].params.input,2);
  c.steps[0].tryOut.checkSrc = "s => s.value >= 4";
  assert.throws(() => auditStates(c,model), /value=6/);
  c.controls[0].values = [1,2];
  assert.equal(auditStates(c,model).tested,3);
  assert.equal(auditStates(c,model,1).sampled,true);
});

test("preset checks preserve the selected variant and reject unreachable discrete defaults", () => {
  const c = fixture();
  c.steps[0].sim = {input:1};
  c.variants.push({name:"high",defaults:{input:4}});
  c.evidence.claims.push({id:"high", kind:"simulated", steps:[0], text:"High doubles four",
    basis:"Preset input", variant:"high", when:"preset", checks:[{field:"value",eq:8}]});
  const model = p => ({value:p.input * 2});
  checkLesson(c);
  assert.equal(auditStates(c,model).tested,10);
  c.controls[0].values = [1,2];
  assert.throws(() => auditStates(c,model), /allowed stop/);
});

test("turbofan gallery rejects the original 2:1 false positive", () => {
  const c = extractStudioConfigFromHtml(readFileSync(new URL("../gallery/lessons/turbofan-studio.html",import.meta.url),"utf8"));
  checkLesson(c);
  const model = (p,v) => simulateEngine(VARIANTS[v],p.throttlePct,p.bypassRatio);
  assert.equal(auditStates(c,model).tested,1638);
  c.steps.at(-1).tryOut.checkSrc = "sim => sim.bypassRatio <= 2 && sim.throttlePct >= 90";
  assert.throws(() => auditStates(c,model), /bypassRatio=2/);
});

test("independent last-use timestamps reproduce the array-based LRU trace at every slider stop", () => {
  const trace = ["A","B","C","a","D","c","E","F"];
  for (let capacity=2; capacity<=5; capacity++) {
    const used = new Map();
    let evictions = 0;
    for (const [accessStep,op] of trace.entries()) {
      const key = op.toUpperCase();
      if (key === op || used.has(key)) used.set(key, accessStep);
      if (used.size > capacity) {
        used.delete([...used].sort((a,b) => a[1]-b[1])[0][0]);
        evictions++;
      }
      const result = cache({capacity,accessStep});
      assert.deepEqual(result.order,[...used].sort((a,b) => b[1]-a[1]).map(([k])=>k));
      assert.equal(result.evictions,evictions);
    }
  }
});

test("local verification and the catalogue reject incomplete, stale or blocked final reviews", t => {
  const site = mkdtempSync(join(tmpdir(),"evidence-"));
  t.after(() => rmSync(site,{recursive:true,force:true}));
  const dir = join(site,"commons","learner","toy");
  mkdirSync(dir,{recursive:true});
  const htmlPath = join(dir,"lesson.html"), modelPath = join(dir,"model.mjs"), reviewPath = join(dir,"review.json");
  const paths = {htmlPath,modelPath,reviewPath,shotsDir:dir};
  const p = {source:"community",_login:"learner",_folderSlug:"toy",lesson:"commons/learner/toy/lesson.html"};
  const c = sourcedFixture(), html = studioPage(c);
  writeFileSync(htmlPath,html);
  writeFileSync(modelPath,c.modelSrc);
  for (const name of EXPECTED_SHOTS) writeFileSync(join(dir,name),name);
  const stamp = {status:"passed",htmlSha256:sha256(html),evidenceVersion:2,full:true,shotSha256s:Object.fromEntries(EXPECTED_SHOTS.map(n=>[n,sha256(n)]))};
  stamp.evidenceAudits = ["1440x900","1280x800"].map(viewport => ({
    viewport, tested:7, sampled:false, references:2, replayed:2,
  }));
  writeFileSync(join(dir,".studio-check.json"), JSON.stringify(stamp));
  const {schema:r} = buildReviewBrief(paths);
  Object.assign(r.visual,{status:"pass",summary:"No overlaps"});
  Object.assign(r.conceptual,{status:"pass",summary:"Calculated independently"});
  assert.throws(() => checkReviewRecord(html,r), /claim review/);
  r.conceptual.claimChecks.four = {verdict:"supported",reason:"Two plus two is four"};
  assert.throws(() => checkReviewRecord(html,r), /citation review/);
  r.conceptual.claimChecks.four.citations = {trace:"Read the first line of the fixture."};
  assert.throws(() => checkReviewRecord(html,r), /every step/);
  r.conceptual.stepChecks = ["The explanation agrees with both integers."];
  assert.throws(() => checkReviewRecord(html,r), /independent reference/);
  r.conceptual.caseChecks = {match:"Two plus two equals four",miss:"Three plus three equals six"};
  r.conceptual.meaning = {"four/trace":{relation:"supports",scope:"One test pair in the fixture",context:"The row supplies a test example",challenge:"The example has no broader application"}};
  const save = () => writeFileSync(reviewPath,JSON.stringify(r));
  save();
  assert.match(verifyReviewFile(paths).errors.join(" "),/snapshot unavailable/);
  paths.sourcesDir = dir;
  writeFileSync(join(dir,"trace.txt"),original);
  assert.deepEqual(verifyReviewFile(paths).errors,[]);
  const saveStamp = data => writeFileSync(join(dir,".studio-check.json"), JSON.stringify(data));
  saveStamp({...stamp,evidenceAudits:[stamp.evidenceAudits[0]]});
  assert.match(verifyReviewFile(paths).errors.join(" "), /slider replay/);
  saveStamp({...stamp,full:false});
  assert.match(verifyReviewFile(paths).errors.join(" "), /full check-studio/);
  saveStamp({...stamp,shotSha256s:{...stamp.shotSha256s, [EXPECTED_SHOTS[0]]:sha256("unrelated")}});
  assert.match(verifyReviewFile(paths).errors.join(" "), /Screenshot hashes differ/);
  saveStamp(stamp);
  assert.equal(verifyReviewFile({htmlPath,reviewPath}).ok,false);
  assert.equal(reviewFor(p,site).byAuthor,true);
  assert.equal(reviewFor(p,site).reviewed,false);
  r.visual.blockers.push("bad label");
  save();
  assert.equal(reviewFor(p,site).reviewed,false);
  assert.match(reviewFor(p,site).why, /visual review incomplete or blocked/);
  r.visual.blockers = [];
  save();
  writeFileSync(htmlPath,html+" ");
  assert.equal(reviewFor(p,site).reviewed,false);
  writeFileSync(htmlPath,html);
  writeFileSync(modelPath,"function unrelated() {}");
  r.modelSha256=sha256("function unrelated() {}");
  save();
  assert.match(verifyReviewFile(paths).errors.join(" "),/absent from the lesson/);
});

test("source matching rejects missing passages and drift even when an excerpt survives", t => {
  const dir = mkdtempSync(join(tmpdir(),"sources-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const {evidence:e} = sourcedFixture();
  writeFileSync(join(dir,"trace.txt"),original.replace("one line","one\nline"));
  assert.equal(verifySources(e,dir).length,1);
  writeFileSync(join(dir,"trace.txt"),"Correction. " + original);
  assert.throws(() => verifySources(e,dir), /source changed/);
  writeFileSync(join(dir,"trace.txt"),original);
  e.claims[0].passages.trace = "invented passage";
  assert.throws(() => verifySources(e,dir), /passage absent/);
});

test("citation identity, expiry and evidence versions fail closed", () => {
  const c = sourcedFixture();
  const s = c.evidence.sources[0];
  Object.assign(s,{url:"https://example.org/a",type:"documentation",publisher:"Example publisher",why:"Stands in for a real publication in this test.",accessed:"2025-01-02",recheckBy:"2026-01-01"});
  validateEvidence(c);
  requireCurrent(c.evidence,"2025-12-31");
  assert.throws(() => requireCurrent(c.evidence,"2026-01-01"),/due for source/);
  assert.throws(() => requireCurrent(fixture().evidence), /version 2/);
  c.evidence.sources.push({...s,id:"copy",url:s.url+"?utm_source=other",sha256:"f".repeat(64)});
  const claim = c.evidence.claims[0];
  claim.kind = "disputed";
  claim.sources.push("copy");
  claim.passages.copy = "Different words";
  assert.throws(() => validateEvidence(c), /distinct documents/);
});

test("coverage includes labels, variant scripts and numbers on the specific line", () => {
  const c = currentFixture();
  c.steps[0].callouts = [{label:"Four"}];
  assert.throws(() => validateEvidence(c), /callout.0/);
  c.evidence.coverage[0]["callout.0"] = ["four"];
  c.steps[0].narrationByVariant = {default:"Double the input to get 55."};
  assert.throws(() => validateEvidence(c), /variant.default/);
  c.evidence.coverage[0]["variant.default"] = ["four"];
  assert.throws(() => validateEvidence(c), /unaccounted number 55/);
  c.steps[0].narrationByVariant.default = "Double two to get 4.";
  checkLesson(c);
  // A spoken speed is a speed, and not a length.
  c.steps[0].narrationByVariant.default = "Double two to get 4. Sound moves 343 metres each second.";
  assert.throws(() => validateEvidence(c), /unaccounted number 343m\/s/);
  c.evidence.claims.find(x => x.id === "four").basis += " 343 m/s.";
  validateEvidence(c);
});

test("reference cases must be reachable and cover both sides of a challenge", () => {
  const c = currentFixture();
  c.evidence.cases[0].params.input = 1.1;
  assert.throws(() => checkLesson(c), /reachable inputs/);
  c.evidence.cases[0].params.input = 2;
  c.evidence.cases.pop();
  assert.throws(() => checkLesson(c), /both passing and failing/);
});

test("reject false negatives, numerical drift outside successful states and non-finite telemetry", () => {
  const c = currentFixture();
  const model = p => ({value:p.input * 2});
  assert.equal(auditStates(c,model).references,2);
  c.steps[0].tryOut.checkSrc = "s => false";
  assert.throws(() => auditStates(c,model), /rejects a correct answer/);
  c.steps[0].tryOut.checkSrc = "s => s.value === 4";
  c.evidence.cases[1].time = 10;
  assert.throws(() => auditStates(c,(p,v,t) => ({value:p.input*2+t})), /miss expected/);
  assert.throws(() => auditStates(c,p => ({...model(p),other:Infinity})), /Invalid model output/);
});

test("a real source cannot supply an arbitrary number or a substituted unit", () => {
  const c = sourcedFixture();
  const claim = c.evidence.claims[0];
  claim.passages.trace = "The device has 288 GB of memory";
  claim.text = "The device has 288 TB.";
  assert.throws(() => validateEvidence(c), /missing from the cited text/);
  claim.text = "The device has 256 GB.";
  assert.throws(() => validateEvidence(c), /missing from the cited text/);
  claim.text = "The device has 288 GB.";
  validateEvidence(c);
});

test("CLI, gallery, catalog and MCP agree on signed, incomplete and stale reviews", async t => {
  // Use an isolated verifier checkout. No test keys enter the real registry.
  const root = mkdtempSync(join(tmpdir(), "review-parity-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const path of ["src/contracts", "src/validation", "src/evidence", "src/review", "src/sdk", "src/mcp",
    "src/spec/compatibility.mjs", "src/spec/consistency.mjs", "src/spec/whatif.mjs", "src/spec/comparison.mjs", "src/spec/depth.mjs", "src/spec/speech.mjs", "src/spec/expr.mjs", "src/spec/schema.mjs", "src/spec/planning.mjs", "src/spec/capabilities.mjs", "src/spec/concept.mjs", "src/spec/integrators.mjs", "src/spec/components.mjs", "src/spec/followup.mjs",
    "src/studio/router.mjs", "domains", "scripts/lib/plates.mjs", "scripts/inspect-lesson.mjs"]) {
    cpSync(join(import.meta.dirname, "..", path), join(root, path), { recursive: true });
  }
  const load = path => import(pathToFileURL(join(root, path)));
  const { reviewFor } = await load("scripts/lib/plates.mjs");
  const { createCatalog } = await load("src/sdk/catalog.mjs");
  const { callTool } = await load("src/mcp/tools.mjs");
  const catalog = createCatalog();
  for (const path of ["trust", "gallery/catalog/plates", "gallery/catalog/reviews", "gallery/lessons"]) {
    mkdirSync(join(root, path), { recursive: true });
  }
  const write = (path, data) => writeFileSync(join(root, path), JSON.stringify(data));
  const roles = ["visual", "conceptual"];
  const keys = roles.map(() => generateKeyPairSync("ed25519"));
  const owners = roles.map((role, i) => ({
    id: role, roles: [role], domains: ["general"], validFrom: "2000-01-01", expires: "2099-01-01",
    publicKey: keys[i].publicKey.export({ type: "spki", format: "pem" }),
  }));
  const plate = { slug: "toy", stage: "2d", lesson: "lessons/toy.html" };
  write("gallery/catalog/plates/toy.json", plate);
  const c = sourcedFixture();
  c.engine = "C";
  const html = studioPage(c);
  const record = {
    sceneId: "toy", reviewer: "independent", round: 1, htmlSha256: sha256(html), modelSha256: sha256(c.modelSrc),
    shotSha256s: Object.fromEntries(EXPECTED_SHOTS.map(name => [name, sha256(name)])),
    visual: { status: "pass", summary: "No overlaps", blockers: [] },
    conceptual: {
      status: "pass", summary: "Checked inputs", blockers: [],
      claimChecks: { four: { verdict: "supported", reason: "Two plus two is four", citations: { trace: "Read the first line of the fixture." } } },
      stepChecks: ["Both integers agree with the explanation."],
      caseChecks: { match: "Two plus two equals four", miss: "Three plus three equals six" },
      meaning: { "four/trace": { relation: "supports", scope: "A single test pair", context: "The row is an example", challenge: "The example has no broader application" } },
    },
  };
  const signatures = roles.map((role, i) => attest(record, role, "general", keys[i].privateKey, "2020-01-01T00:00:00Z"));
  const signed = { ...record, signatures };
  const check = (status, review, registration = {}, page = html) => {
    writeFileSync(join(root, "gallery", plate.lesson), page);
    write("trust/reviewers.json", { reviewers: [{ ...owners[0], ...registration }, owners[1]] });
    write("gallery/catalog/reviews/toy.json", review);
    const cli = JSON.parse(execFileSync(process.execPath, [join(root, "scripts/inspect-lesson.mjs"), "toy"]));
    const mcp = callTool("inspect_evidence", { lessonId: "toy" }, { catalog }).structuredContent;
    const { byAuthor, approved, benchmark, ...gallery } = reviewFor(plate);
    if (status === "authenticated") assert.equal(approved.length, 2);
    assert.equal(cli.review.status, status);
    assert.equal(cli.review.reviewed, status === "authenticated");
    assert.deepEqual(cli.review, gallery);
    assert.deepEqual(cli.review, catalog.list().lessons[0].review);
    assert.deepEqual(cli.review, mcp.review);
  };
  check("authenticated", signed);
  const commons = join(root, "gallery/commons/tester/toy");
  mkdirSync(commons, { recursive:true });
  writeFileSync(join(commons, "lesson.html"), html);
  writeFileSync(join(commons, "review.json"), JSON.stringify(signed));
  const submission = { ...plate, source:"community", _login:"tester", _folderSlug:"toy", lesson:"commons/tester/toy/lesson.html" };
  assert.equal(reviewFor(submission).authenticated, true);
  const conflict = reviewFor({ ...submission, stage:"3d" });
  assert.equal(conflict.authenticated, false);
  assert.match(conflict.why, /engine C.*stage.*2d/i);
  writeFileSync(join(commons, "lesson.html"), studioPage({...c, sceneId:"different"}));
  assert.match(reviewFor(submission).why, /sceneId.*slug/i);
  check("unsigned", record);
  check("unsigned", { ...record, signatures: signatures.slice(0, 1) });
  check("invalid", { ...signed, round: 2 });
  check("revoked", signed, { revoked: true });
  check("expired", signed, { expires: "2021-01-01" });
  check("changed", signed, {}, html + " ");
  Object.assign(c.evidence.sources[0], { url: "https://example.org", type:"documentation",publisher:"Example publisher",why:"Stands in for a real publication in this test.", accessed: "2020-01-01", recheckBy: "2021-01-01" });
  const overdue = studioPage(c);
  check("source_due", { ...record, htmlSha256: sha256(overdue) }, {}, overdue);
});

test("a repeated number with a changed unit, exponent or thousands group needs its own support", () => {
  const pairs = [["4 seconds", "4 minutes"], ["4 kg", "4 g"], ["4 m/s", "4 m/s²"],
    ["4,000", "4"], ["4e3", "4e6"], ["4 h", "4 s"], ["4 kPa", "4 MPa"], ["4 °C", "4 °F"]];
  for (const [cited, changed] of pairs) {
    const c = sourcedFixture();
    c.evidence.claims[0].passages.trace = "Observed " + cited + " during the trial.";
    c.evidence.claims[0].text = "The reading is " + changed + ".";
    assert.throws(() => validateEvidence(c), /number missing/, changed);
    c.evidence.claims[0].text = "The reading is " + cited + ".";
    validateEvidence(c);
  }
});

test("a reference for one result cannot cover an unrelated second result", () => {
  const c = currentFixture();
  c.evidence.claims[0].checks.push({ field: "unitsCorrect", eq: true });
  assert.throws(() => validateEvidence(c), /unitsCorrect/);
  c.evidence.cases[0].checks.push({ field: "unitsCorrect", eq: true });
  validateEvidence(c);
});

test("expert packets bind unsigned notes and never include the private document, model or review body", t => {
  const dir = mkdtempSync(join(tmpdir(), "packet-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const c = sourcedFixture();
  const document = "PRIVATE ORIGIN. " + original + " PRIVATE EXCEPTION.";
  c.evidence.sources[0].sha256 = sourceHash(document);
  c.evidence.claims[0].basis = "</script><script>window.unwanted = true</script>";
  const html = Buffer.from(studioPage(c));
  const reviewBytes = Buffer.from(JSON.stringify({ htmlSha256: "e".repeat(64), note: "PRIVATE COMMENTS" }));
  const create = () => reviewPacket(html, { reviewBytes, sourcesDir: dir });
  const input = join(dir, "trace.txt");
  assert.equal(reviewPacket(html).sources[0].report.status, "unchecked");
  assert.equal(create().sources[0].report.status, "unavailable");
  writeFileSync(input, original);
  assert.equal(create().sources[0].report.status, "changed");
  writeFileSync(input, document);
  const packet = create();
  assert.equal(packet.review.status, "changed");
  assert.equal(packet.sources[0].report.status, "matched");
  assert.deepEqual(packet.sources[0].report.claims, ["four"]);
  assert.ok(packet.sources[0].report.matches[0].offset > 0);
  const page = renderPacket(packet);
  assert.doesNotMatch(page, /<script>window.unwanted|PRIVATE|function simModel|<script src=/);
  assert.match(page, /connect-src 'none'/);
  assert.ok(!page.includes(dir));
  const notes = emptyNotes(packet);
  checkNoteShape(notes, structuredClone(notes));
  for (const patch of [{ signatures: [] }, { htmlSha256: "a" }, { sceneId: "other" }, { benchmarkDigest: "b" }]) {
    assert.throws(() => checkNoteShape(notes, { ...notes, ...patch }));
  }
  assert.throws(() => checkPacketNotes(html, notes, dir), /claim review/);
  const concept = notes.conceptual;
  concept.claimChecks.four = { verdict: "supported", reason: "Checked this exact input in the test fixture",
    citations: { trace: "The pair is on the first line in the local test." } };
  concept.stepChecks[0] = "Both integers match the trace from this fixture.";
  concept.caseChecks = { match: "Two plus two makes four.", miss: "Three plus three makes six." };
  concept.meaning["four/trace"] = {
    relation: "supports", scope: "One two-integer test fixture", context: "There is a row for each pair",
    challenge: "A missing pair would make the test inconclusive",
  };
  const result = checkPacketNotes(html, notes, dir);
  assert.equal(result.matchedPassages, 1);
  assert.match(result.scope, /Unsigned/);
  assert.equal(result.authenticated, undefined);
  assert.throws(() => checkPacketNotes(Buffer.concat([html, Buffer.from(" ")]), notes, dir), /same lesson/);
  concept.meaning["four/trace"].relation = "insufficient";
  assert.throws(() => checkPacketNotes(html, notes, dir), /Insufficient/);
  writeFileSync(input, "Changed document");
  assert.throws(() => checkPacketNotes(html, notes, dir), /source changed/);
  c.evidence.claims[0].passages.trace = "Not on this page";
  writeFileSync(input, document);
  const missing = reviewPacket(Buffer.from(studioPage(c)), { sourcesDir: dir }).sources[0].report;
  assert.equal(missing.status, "absent");
  assert.deepEqual(missing.missing, ["four"]);
});

test("packet CLI checks inputs as data and never overwrites an existing review", t => {
  const dir = mkdtempSync(join(tmpdir(), "review-packet-"));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  const command = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, "review-packet.mjs"), ...args],
    { cwd:dir, encoding:"utf8", stdio:"pipe" });
  const input = join(dir, "lesson.html");
  writeFileSync(input, studioPage(fixture()));
  assert.throws(() => command(input), /Evidence V2/);
  writeFileSync(input, studioPage(sourcedFixture()));
  assert.equal(JSON.parse(command(input)).review.status, "missing");
  command(input, "--out", "packet.html");
  assert.throws(() => command(input, "--out", "packet.html"), /EEXIST/);
  assert.throws(() => command(input, "--out", "notes.json"));
  assert.throws(() => command(input, "--review", "missing.json"));
});
