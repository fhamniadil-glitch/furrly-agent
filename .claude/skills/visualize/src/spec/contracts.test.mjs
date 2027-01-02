import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileSpecToStudio } from "./compile.mjs";
import { exploreRepresentations, decomposeConcept } from "./concept.mjs";
import { evaluateVisualQuality } from "../validation/visual-quality.mjs";
import { planVisualWork } from "./orchestration.mjs";
const load = id => JSON.parse(readFileSync(new URL("../../examples/specs/"+id+".spec.json", import.meta.url)));
const strict = spec => compileSpecToStudio(spec,{ strictVisual:true });

test("changing a required fact or omitting one blocks every dynamic contract, regardless of keywords",()=>{
  for (const name of ["compound-growth","gear-pair","orbital-escape","pid-control","queue-latency","transformer-attention"]) {
    const spec=load(name);
    const concept=decomposeConcept(spec);
    concept.question="What changes with this adjustment?";
    assert.equal(exploreRepresentations(concept).status,"ready");
    for (const key of Object.keys(concept.mechanism)) {
      const other=structuredClone(concept);
      delete other.mechanism[key];
      assert.notEqual(exploreRepresentations(other).status,"ready",name+" "+key);
      other.mechanism[key]="different";
      assert.equal(exploreRepresentations(other).status,"incompatible");
    }
    const missing=exploreRepresentations({...concept,missingEvidence:true});
    assert.equal(missing.status,"needs-evidence");
    assert.ok(!missing.candidates.some(c=>c.status==="ready"));
  }
});

test("behavior and bindings agree before compilation, delegation or approval",()=>{
  const spec=load("queue-latency");
  spec.mechanism.discipline="priority";
  assert.equal(planVisualWork(spec).jobs.length,0);
  assert.equal(evaluateVisualQuality(spec).ok,false);
  assert.throws(()=>strict(spec),/contract/);
  const parts=decomposeConcept(load("queue-latency"));
  parts.behaviors.push("propagation");
  const plan=exploreRepresentations(parts);
  assert.equal(plan.status,"composable");
  assert.ok(plan.missingCapabilities.includes("wavefronts"));
});

test("static dependency edges cannot launder a dynamic concept into strict topology",()=>{
  const s=load("gear-pair");
  Object.assign(s,{engine:"C",intent:"explain",parameters:[],variants:undefined,
    relationships:[{from:"motor",to:"pinion",kind:"depends-on"}],
    steps:[{title:"Connection",narration:"Inspect the connection."}],claims:[{id:"joined",text:"The motor is joined to the pinion.",basis:"Drawn that way for this lesson."}]});
  s.model.equations=[]; delete s.numbers;
  for(const e of s.entities) { delete e.claimIds; delete e.props; }
  s.mechanism={time:"static",links:"dependency-or-containment"};
  s.visual={view:"topology",strategy:"structural",question:"What connects?",why:"Dependency map",
    alternatives:[{engine:"A",strategy:"literal",reason:"Only connectivity is being shown."}]};
  // The inherited rotating-gear description is a dynamic claim, even with no equations.
  assert.throws(()=>strict(s), /contract/);
  s.title="Gear assembly connections";
  s.about="Inspect structural dependencies.";
  for (const entity of s.entities) entity.description=entity.label;
  assert.throws(()=>strict(s),/contract/);
  s.concept=decomposeConcept(s);
  delete s.mechanism;
  assert.ok(strict(s).length>0);
  const hidden={...s,title:"How Blood Circulates Through the Heart"};
  const review=evaluateVisualQuality(hidden).semanticReview;
  assert.equal(review.status,"pending");
  assert.ok(review.fields.some(f=>f.text===hidden.title));
  s.concept.behaviors=["conservation-transfer"];
  assert.ok(evaluateVisualQuality(s).blockers.some(b=>b.code==="GENERIC_BOXES_FOR_MECHANISM"));
  assert.throws(()=>strict(s),/contract/);
});

test("disclosure requires structured provenance and matching visible copy",()=>{
  for(const text of ["Measured from production logs, for example layer 12","This is not a toy: real measured logits"]){
    const spec=load("transformer-attention");
    spec.model.assumptions=[text];
    spec.model.limits=[text];
    assert.throws(()=>strict(spec),/UNGROUNDED_SYNTHETIC_DATA/);
  }
  const spec=load("transformer-attention");
  spec.model.provenance.kind="measured";
  assert.throws(()=>strict(spec),/UNGROUNDED_SYNTHETIC_DATA/);
  const pid=load("pid-control");
  delete pid.evidence;
  assert.throws(()=>strict(pid),/MISSING_DOMAIN_EVIDENCE/);
});
