import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateSpec} from "./schema.mjs";
import {evaluateModelEquations} from "./expr.mjs";
import {answerFollowUp} from "./followup.mjs";
import {compileSpecToStudio} from "./compile.mjs";
import {assessVisualFeasibility} from "./planning.mjs";

const load = id => JSON.parse(readFileSync(new URL("../../examples/specs/" + id + ".spec.json",import.meta.url)));
test("each shipped mechanism has a plan with a question, state and experiment", () => {
  for(const [name,view,engine] of [["gear-pair","mesh","A"],["queue-latency","flow","A"],["orbital-escape","orbit","A"],["compound-growth","curve","C"]]){
    const spec=load(name);
    const result=assessVisualFeasibility(validateSpec(spec));
    assert.equal(result.status,"ready");
    assert.equal(result.engine,engine);
    assert.equal(result.view,view);
    assert.ok(result.encodings.length && result.alternatives.length);
    assert.ok(result.experiment.control && result.experiment.observe);
    assert.equal(result.verified,false);
  }
});

test("a spatial plan cannot degrade to a map by typo, engine conflict, missing data or decorative interaction",()=>{
  for(const corrupt of [
    s=>s.engine="C",s=>s.visual.view="../other",s=>s.visual.bindings.driverTeeth="pinion",
    s=>s.visual.bindings.driven="pinion",s=>s.visual.bindings.constructor="pinion",
    s=>s.parameters[0].step=0.5,s=>s.variants[0].defaults.driverTeeth=0,
    s=>s.visual.experiment.observe="inputTorqueNm",s=>s.visual.experiment.control="inputTorqueNm",
    s=>s.model.equations[1].expr="inputRpm",s=>delete s.visual,s=>s.visual.why="",
  ]){
    const spec=load("gear-pair");corrupt(spec);
    assert.throws(()=>compileSpecToStudio(spec),/visual|engine|plan|mesh|control|field/i,String(corrupt));
  }
});

test("an unplanned simulation requests design work, explicit legacy maps still build",()=>{
  const s=load("gear-pair");delete s.visual;delete s.engine;delete s.requiredCapabilities;
  assert.equal(assessVisualFeasibility(s).status,"needs-design");
  assert.throws(()=>compileSpecToStudio(s),/design/i);
  s.engine="C";s.requiredCapabilities=["layered-diagram-v1"];
  assert.equal(assessVisualFeasibility(s).status,"legacy");
  assert.throws(()=>compileSpecToStudio(s,{strictVisual:true}),/legacy/i);
  assert.match(compileSpecToStudio(s),/spec-entity/);
});

test("a renamed queue model with different entities, domain, units of identity and fields uses the same view",()=>{
  const raw=JSON.stringify(load("queue-latency")).replaceAll("queue-latency","parcel-sorter").replaceAll("systems","logistics")
    .replaceAll("arrival","incoming").replaceAll("workers","dispatch").replaceAll("capacity","throughput");
  const s=JSON.parse(raw);
  Object.assign(s.visual.bindings,{arrival:"incoming",workers:"dispatch",capacity:"throughput"});
  for(const k of ["incoming","dispatch","throughput"])delete s.visual.bindings[k];
  assert.equal(assessVisualFeasibility(validateSpec(s)).view,"flow");
});

test("mean wait uses precise input, saturation never reports a finite duration",()=>{
  const spec=load("queue-latency");
  for(const [arrival,capacity,expected] of [[60,100,15],[90,100,90],[110,115,191.3],[100,100,null],[120,20,null]]){
    const sim=evaluateModelEquations(spec.model.equations,{arrival,capacity});
    assert.equal(sim.waitMs,expected);
    if(expected===null){
      const reply=answerFollowUp(spec,"What does queue do?",{sim});
      assert.match(reply.answer,/no steady|unstable|unbounded/i);
      assert.doesNotMatch(reply.answer,/9999|null ms/i);
    }
  }
});

test("the visual contract rejects wrong units, hidden actors and misleading interior values",()=>{
  for(const [id, edit] of [
    ["gear-pair", s=>s.parameters[2].unit=" km/s"],
    ["gear-pair", s=>s.entities.push({...s.entities[0],id:"another"})],
    ["queue-latency", s=>s.model.equations[2].expr="arrival == 85 ? 0 : round(1000 * arrival / (capacity * (capacity - arrival)), 1)"],
    ["compound-growth", s=>s.model.equations[0].unit=12],
    ["orbital-escape", s=>s.model.constants[1].value=1.1186]
  ]){
    const s=load(id);edit(s);
    assert.throws(()=>validateSpec(s),/visual|equation|unit|velocity|flow/i,String(edit));
  }
});

test("audit regression: forbidden prototype keys in visual bindings and domain-boundary tryOut expressions", async () => {
  const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
  const s = load("queue-latency");
  s.visual.bindings = Object.assign(polluted, s.visual.bindings);
  assert.equal(assessVisualFeasibility(s).status, "needs-design");

  const { installModel } = await import("./model.mjs");
  const q = load("queue-latency");
  installModel(q);
  const overloaded = globalThis.__specEvalModel({ arrival: 110, capacity: 100 });
  assert.equal(overloaded.waitMs, null);
  assert.equal(globalThis.__specEvalExpr("waitMs > 50", overloaded), false);

  // NaN / Infinity must never silently collapse to booleans or pass assertVisualState
  const { evaluateExpr } = await import("./expr.mjs");
  const { assertVisualState } = await import("./planning.mjs");
  assert.throws(() => evaluateExpr("(1 / 0) > 5"), /Division by zero|non-finite/i);
  assert.throws(() => evaluateExpr("sqrt(-1) < 10"), /non-finite/i);
  assert.throws(() => evaluateModelEquations(q.model.equations, { arrival: Number.NaN, capacity: 100 }), /finite/i);
  const orb = load("orbital-escape");
  assert.throws(() => assertVisualState(orb.visual, { massEarth: -1, radiusEarth: 1, escapeKmS: 10, orbitKmS: 7.07 }));
  assert.throws(() => assertVisualState(q.visual, { arrival: Number.NaN, capacity: 100, rho: 0.5, waitMs: 10 }));

  // Forbidden IDs and graph reverseIndex lookups
  const bad = load("gear-pair");
  bad.parameters[0].id = "constructor";
  assert.throws(() => validateSpec(bad), /INVALID_ID/);
  const { buildClaimGraph, impactOfField } = await import("../evidence/graph.mjs");
  const g = buildClaimGraph(load("gear-pair"));
  assert.deepEqual(impactOfField(g, "constructor").claims, []);
});

test("challenge callbacks reference step data rather than embedding authored expressions", async () => {
  const { extractStudioConfigFromHtml } = await import("../contracts/embedded.mjs");
  const spec = load("gear-pair");
  const config = extractStudioConfigFromHtml(compileSpecToStudio(spec));
  const callback = config.steps.at(-1).tryOut.checkSrc;
  assert.ok(!callback.includes(spec.steps.at(-1).tryOut.expr));
  assert.match(callback, /STUDIO_SPEC\.steps\[1\]/);
});
