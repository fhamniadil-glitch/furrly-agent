import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {compileSpecToStudio} from "./compile.mjs";
import {decomposeConcept,exploreRepresentations} from "./concept.mjs";
import {answerFollowUp} from "./followup.mjs";
import {evaluateVisualQuality} from "../validation/visual-quality.mjs";
const load=id=>JSON.parse(readFileSync(new URL("../../examples/specs/"+id+".spec.json",import.meta.url)));
test("declared mechanisms cannot mark conflicting learner-facing text as reviewed",()=>{
  for(const [id,field,claim] of [
    ["gear-pair","title","Bicycle Belt Drive"],
    ["gear-pair","narration","Both wheels rotate in the same direction."],
    ["gear-pair","entity","Planetary carrier"],
    ["queue-latency","narration","Serve the highest priority first."],
    ["pid-control","about","An on/off thermostat without gains."],
    ["orbital-escape","title","Orbital decay with atmospheric drag"]
  ]){
    const s=load(id);
    if(field==="entity")s.entities[0].label=claim;
    else if(field==="narration")s.steps[0].narration=claim;
    else s[field]=claim;
    assert.equal(exploreRepresentations(s).semanticReview.releaseApproved,false);
    const quality=evaluateVisualQuality(s);
    assert.equal(quality.humanReviewComplete,false);
    assert.ok(quality.semanticReview.fields.some(f=>f.text===claim));
    assert.ok(quality.advisories.some(a=>a.code==="SEMANTIC_REVIEW_REQUIRED"));
  }
});
test("a declared static objective still needs independent review of the question",()=>{
 const c={question:"How does a pump circulate coolant?",learningObjective:"Describe pumping",entities:["Pump","Reservoir"],behaviors:["dependency-causality"],relationships:["pump depends on reservoir"],mechanism:{time:"static",links:"dependency-or-containment"}};
 assert.equal(exploreRepresentations(c).semanticReview.releaseApproved,false);
});
test("normalize equivalent quantities, allow incidental metadata and reject placeholder roles",()=>{
 const c=decomposeConcept(load("gear-pair"));
 Object.assign(c.mechanism,{members:"2",torqueUnit:"N·m",material:"steel"});
 assert.equal(exploreRepresentations(c).status,"ready");
 c.controls=["a","b","c","d"];
 assert.notEqual(exploreRepresentations(c).status,"ready");
});
test("follow-ups expose the actual challenge, provenance and output",()=>{
 const s=load("transformer-attention");
 assert.match(answerFollowUp(s,"Are these real model weights?").answer,/synthetic/i);
 assert.match(answerFollowUp(s,"Did I pass the challenge?").answer,/not yet/i);
 assert.match(answerFollowUp(s,"Did I pass the challenge?",{sim:{peakWeight:.95,entropy:.3}}).answer,/passed/i);
 assert.match(answerFollowUp(s,"What changed?").answer,/output/i);
});
test("legitimate contrasts proceed to human review without heuristics deciding meaning",()=>{
  for (const [name, phrase] of [
    ["gear-pair","Unlike a belt drive, these gears turn opposite ways."],
    ["orbital-escape","Escape speed, neglecting atmospheric drag"],
    ["pid-control","PID tracks more smoothly than on/off control."],
    ["queue-latency","Compare this with having multiple servers."],
  ]) {
    const s=load(name);
    s.about=phrase;
    const result=exploreRepresentations(s);
    assert.equal(result.status,"ready");
    assert.equal(result.semanticReview.status,"pending");
    assert.equal(result.semanticReview.releaseApproved,false);
  }
});
test("semantic review includes all text even with unfamiliar words and unsupported historical claims",()=>{
 const s=load("gear-pair");
 s.steps[0].callouts[0].label="Toothed rubber loop";
 s.variants[0].label="First";
 s.relationships[0].label="Identical sense";
 const report=evaluateVisualQuality(s).semanticReview;
 assert.equal(report.status,"pending");
 for (const text of ["Toothed rubber loop","First","Identical sense",s.model.equations[0].label,s.claims[0].text])
   assert.ok(report.fields.some(f=>f.text===text),text);
 const curve=load("compound-growth");
 curve.about="Drawn from 1928–2024 S&P 500 annual returns";
 assert.equal(evaluateVisualQuality(curve).semanticReview.provenance,"undeclared");
 curve.model.provenance={kind:"measured",sourceId:"missing"};
 assert.throws(()=>compileSpecToStudio(curve,{strictVisual:true}),/provenance/i);
});
test("unrelated follow-ups do not trigger disclosure or challenge status",()=>{
 const s=load("transformer-attention");
 for(const q of ["What is the real output?","How is entropy generated?","What does a forward pass mean?","Why is this a challenge for transformers?"]){
   assert.ok(!["assumptions","challenge"].includes(answerFollowUp(s,q).kind),q);
 }
});

test("the review worksheet covers only the exact strict artifact", async t=>{
  const {execFileSync} = await import("node:child_process");
  const {mkdtempSync,writeFileSync,rmSync} = await import("node:fs");
  const {tmpdir} = await import("node:os");
  const {join,resolve} = await import("node:path");
  const dir=mkdtempSync(join(tmpdir(),"spec-worksheet-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=resolve(import.meta.dirname,"../..");
  const html=join(dir,"gear.html");
  const review=()=>execFileSync(process.execPath,["scripts/spec.mjs","review","examples/specs/gear-pair.spec.json",html],
    {cwd:root,encoding:"utf8",stdio:"pipe"});
  const bytes=compileSpecToStudio(load("gear-pair"),{strictVisual:true});
  writeFileSync(html,bytes);
  const sheet=JSON.parse(review());
  assert.equal(sheet.releaseApproved,false);
  assert.match(sheet.htmlSha256,/^[a-f0-9]{64}$/);
  writeFileSync(html,bytes.replace("Review pending","Review pending!"));
  assert.throws(review,/differs/);
});
