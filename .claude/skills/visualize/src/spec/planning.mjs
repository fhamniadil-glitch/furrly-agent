// Trusted renderer contracts. A spec supplies data, never a module or code.
// Selection depends on the proposed representation and bindings, not a topic name.
import { evaluateSpecModel, simulatePidResponse } from "./integrators.mjs";

import { visualCapabilities } from "./capabilities.mjs";
import { lacksMechanism } from "./compatibility.mjs";
import { exploreRepresentations } from "./concept.mjs";
import { semanticReview } from "./consistency.mjs";
export { visualCapabilities };
const catalog = visualCapabilities();

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const text = value => typeof value === "string" && value.trim().length > 0 && value.length <= 400;
const record = value => Boolean(value) && typeof value === "object" && !Array.isArray(value) &&
  !Object.keys(value).some(k => FORBIDDEN_KEYS.has(k));
const strategies = new Set(["literal","structural","behavioral","mathematical","analogical"]);

// A deterministic preflight can reject bad bindings and counterexamples.
// It cannot verify teaching quality. The rendered lesson still needs review.
export function assessVisualFeasibility(spec) {
  const plan = assessBindings(spec);
  if (plan.status !== "ready") return plan;
  if (lacksMechanism(spec)) {
    return { ...plan, status: "legacy", reason: "Missing mechanism facts. Preview only.",
      next: "Document the verified facts in concept.mechanism or top-level mechanism before a strict build." };
  }
  // Built-in renderers have a contract to match. A custom scene has none, so the
  // reviewer compares it with the declared facts.
  if (plan.view === "scene") return { ...plan, semanticReview: semanticReview(spec, "scene") };
  let proposed;
  try {
    proposed = exploreRepresentations(spec);
  } catch (error) {
    return { status:"needs-design", verified:false, reason:error.message };
  }
  if (proposed.status !== "ready" || proposed.recommended.view !== plan.view) {
    const candidate = proposed.candidates.find(c => c.view === plan.view && c.compatibility);
    const detail = candidate?.compatibility;
    const issues = [...(detail?.conflicts ?? []), ...(detail?.missing ?? []).map(key => "missing " + key)];
    return { status:"needs-design", verified:false, view:plan.view,
      reason:"Mechanism contract failed (" + proposed.status + "). " + issues.join(", "),
      next:"Check required properties, declared behaviors and selected view.",
      compatibility:candidate?.compatibility };
  }
  return { ...plan, semanticReview: proposed.semanticReview };
}

function assessBindings(spec) {
  const v = spec?.visual;
  const blocked = reason => ({status:"needs-design", verified:false, reason,
    next:"Propose a faithful spatial composition or justify a direct diagram. Add a renderer if a primitive is missing."});
  if (!record(spec) || !record(spec.model) || !Array.isArray(spec.parameters) ||
      !Array.isArray(spec.steps) || !Array.isArray(spec.entities) || !Array.isArray(spec.relationships) ||
      !Array.isArray(spec.requiredCapabilities ?? [])) return blocked("Validate the spec before planning.");
  if (v === undefined) {
    if (spec.engine !== "A" && spec.requiredCapabilities?.includes("layered-diagram-v1") &&
        !spec.requiredCapabilities.includes("visual-plan-v1")){
      return {status:"legacy",verified:false,engine:"C",view:"topology",hint:catalog.topology.hint,
        reason:"Explicit legacy diagram contract. Supply a visual plan for release."};
    }
    return blocked("No visual plan. A question alone is insufficient to choose geometry.");
  }
  if (record(v) && v.view === "scene") return assessScene(spec, blocked);
  if (!record(v) || typeof v.view!=="string" || !Object.hasOwn(catalog,v.view)) return blocked("Unknown visual renderer.");
  if (v.shortTitle !== undefined && !text(v.shortTitle)) return blocked("Supply a display title.");
  const c = catalog[v.view];
  if (spec.engine && spec.engine !== c.engine) return blocked("The requested engine contradicts the visual plan.");
  if (!spec.requiredCapabilities?.includes("visual-plan-v1") || spec.requiredCapabilities.includes("layered-diagram-v1"))
    return blocked("Require visual-plan-v1 without the legacy layered diagram.");
  if (v.strategy !== c.strategy || !text(v.question) || !text(v.why)) return blocked("Explain the question and why the selected representation works.");
  if (!Array.isArray(v.alternatives) || !v.alternatives.length || v.alternatives.length>5 ||
      v.alternatives.some(a=> !strategies.has(a?.strategy) || a.strategy===v.strategy || !text(a.reason)))
    return blocked("Record a distinct alternative and why it was not selected.");
  if(c.engine==="C" && !v.alternatives.some(a=>a.engine==="A" && text(a.reason)))
    return blocked("Explain why a spatial view would obscure the mechanism.");
  const plan={status:"ready", verified:false, engine:c.engine, view:v.view, strategy:v.strategy, question:v.question,
    reason:v.why, alternatives:v.alternatives, hint:c.hint, primitives:[...c.primitives], experiment:v.experiment};
  const equations=spec.model.equations??[];
  if (v.view==="topology") {
    if(spec.intent!=="explain" || !spec.relationships.length || equations.length || spec.parameters.length ||
      spec.steps.some(s=>s.tryOut) || spec.relationships.some(r=>!["depends-on","contains"].includes(r.kind)))
      return blocked("Topology is reserved for static containment and dependencies. Give changing state a visible mechanism.");
    return {...plan,encodings:[{channel:"directed edges",fields:spec.relationships.map(r=>[r.from,r.to]),basis:"declared"}]};
  }
  if (v.view==="curve" && spec.entities.some(e=>e.inferred))
    return blocked("This curve renderer has no encoding for inferred marks.");
  if (spec.entities.length !== c.entities.length) return blocked("Every actor needs a visible role.");
  const b=v.bindings;
  const roles=[...c.entities,...c.controls,...c.readings];
  if (!record(b) || Object.keys(b).length!==roles.length || new Set(Object.values(b)).size!==roles.length)
    return blocked("Supply a distinct binding for every visual role.");
  for(const [keys,items] of [[c.entities,spec.entities],[c.controls,spec.parameters],[c.readings,equations]]){
    for(const role of keys) if(!Object.hasOwn(b,role) || !items.some(i=>i.id===b[role]))
      return blocked("Missing or incompatible field for "+role+".");
  }
  const param=role=>spec.parameters.find(p=>p.id===b[role]);
  const eq=role=>equations.find(q=>q.id===b[role]);
  const fields=[...c.controls.map(param),...c.readings.map(eq)];
  const units={
    mesh:["","","rpm","N*m","rpm","N*m"],
    flow:["req/s","req/s","","ms"],
    orbit:["x","x","km/s","km/s"]
  }[v.view];
  if(fields.some((f,i)=>typeof (f.unit??"")!=="string" || (units && (f.unit??"").trim()!==units[i])))
    return blocked("Visual field units must match the renderer contract.");
  const exp=v.experiment;
  if (!record(exp) || !spec.parameters.some(p=>p.id===exp.control) || !c.readings.some(r=>b[r]===exp.observe))
    return blocked("Bind the experiment to an actual control and visible model readout.");
  if(v.view==="mesh" && ["driverTeeth","drivenTeeth"].some(k=>{
    const p=param(k);
    return p.min<12||p.max>96||![p.min,p.max,p.step,p.default].every(Number.isInteger);
  })) return blocked("Mesh requires integer tooth counts from 12 to 96.");
  if(v.view==="weights"){
    if(param("temperature").min<=0)return blocked("Temperature scaling must stay strictly positive.");
    if(param("focus").min<0||param("focus").max>3)return blocked("Query focus must stay within token indices 0..3.");
  } else if(v.view==="feedback"){
    if(param("kp").min<=0||param("target").min<=0)return blocked("Proportional gain and setpoint must be positive.");
    if(param("ki").min<0||param("kd").min<0)return blocked("Integral and derivative gains must be non-negative.");
  } else if(c.engine==="A" && c.controls.some(k=>param(k).min<=0)){
    return blocked("Spatial inputs must be positive.");
  }
  if(v.view==="flow" && c.controls.some(k=>param(k).min<1||param(k).max>120))return blocked("Flow rates must be within 1–120 requests per second.");
  if(v.view==="curve" && ((eq("y").unit??"").trim()!==(eq("z").unit??"").trim() ||
      !(param("x").step > 0) || Math.round((param("x").max-param("x").min)/param("x").step)<1 ||
      (param("x").max-param("x").min)/param("x").step>200))return blocked("Use equal units and 2 to 201 curve samples.");
  const probed = probeModel(spec, new Set(c.controls.map(k=>b[k])), blocked);
  if (probed.status) return probed;
  return {...plan,probes:probed.probes,encodings:c.channels.map(([channel,fields,basis])=>
    ({channel,fields:fields.split(" ").map(k=>b[k]),basis}))};
}

// Sweep the controls, presets and steps. Returns a blocked plan or the probe count.
function probeModel(spec, plotted, blocked) {
  const v=spec.visual, exp=v.experiment;
  const defaults=Object.fromEntries(spec.parameters.map(p=>[p.id,p.default]));
  const presets=spec.variants ?? [];
  const varying=new Set(spec.parameters.filter(p=>new Set([p.default, ...presets.map(
    v=>v.defaults?.[p.id]??p.default)]).size>1).map(p=>p.id));
  for (const step of spec.steps) {
    if (step.variant!==undefined && !presets.some(v=>v.name===step.variant))
      return blocked("The step requests an unknown preset.");
    if (step.sim!==undefined && (!record(step.sim) || Object.keys(step.sim).some(
      key=>!Object.hasOwn(defaults,key)||varying.has(key))))
      return blocked("Use step.variant for preset values and step.sim only for independent controls.");
  }
  const presetMap=new Map(presets.map(v=>[v.name, v.defaults ?? {}]));
  const probes=[
    defaults,
    ...presets.map(v=>({...defaults,...v.defaults})),
    ...spec.steps.map(s=>({...defaults,...(s.variant?presetMap.get(s.variant):{}),...s.sim})),
  ];
  for (const p of spec.parameters) {
    if (!Number.isFinite(p.step) || p.step <= 0 || !Number.isFinite(p.min) || !Number.isFinite(p.max) || p.min >= p.max)
      return blocked("Invalid parameter range for "+p.id+".");
    for (const value of [p.min,p.max])probes.push({...defaults,[p.id]:value});
    // Sweep each input independently on modest grids. Include the complete
    // plotted axis, so even one invalid interior point prevents rendering.
    const count=Math.round((p.max-p.min)/p.step);
    if(count<=200 && (plotted.has(p.id) || count<=50)) {
      for(let i=1;i<count;i++)probes.push({...defaults,[p.id]:Number((p.min+i*p.step).toPrecision(12))});
    }
    for (const values of probes){
      const x=values[p.id], n=(x-p.min)/p.step;
      if (!Number.isFinite(x)||x<p.min||x>p.max||Math.abs(n-Math.round(n))>1e-6)
        return blocked("Off-grid or out-of-range control "+p.id+".");
    }
  }
  try {
    const results=probes.map(p => evaluateSpecModel(spec, p));
    const check = v.view === "scene" ? assertSceneState : assertVisualState;
    for(const s of results) check(v, s);
    const changes=results.some((s,i)=>probes[i][exp.control]!==defaults[exp.control] &&
      Object.keys(defaults).every(k=>k===exp.control || probes[i][k]===defaults[k]) && s[exp.observe]!==results[0][exp.observe]);
    if(!changes)return blocked("The declared experiment produced no observable change.");
  }catch(err){return blocked("Visual probe failed: "+err.message);}
  return { probes: probes.length };
}

const names = (list, max) => Array.isArray(list) && list.length > 0 && list.length <= max &&
  new Set(list).size === list.length && list.every(id => typeof id === "string" && /^[a-z][a-z0-9_-]{0,63}$/i.test(id));

// An author's own scene. The spec names what it shows and reads. The code comes
// from the person running the build, never from the spec.
function assessScene(spec, blocked) {
  const v = spec.visual, scene = v.scene;
  if (spec.engine !== "A") return blocked("A custom scene uses engine A.");
  if (!spec.requiredCapabilities?.includes("custom-scene-v1") || !spec.requiredCapabilities.includes("visual-plan-v1"))
    return blocked("Require visual-plan-v1 and custom-scene-v1 for a custom scene.");
  if (v.shortTitle !== undefined && !text(v.shortTitle)) return blocked("Supply a display title.");
  if (!strategies.has(v.strategy) || !text(v.question) || !text(v.why)) return blocked("Explain the question and why the selected representation works.");
  if (!Array.isArray(v.alternatives) || !v.alternatives.length || v.alternatives.length>5 ||
      v.alternatives.some(a=> !strategies.has(a?.strategy) || a.strategy===v.strategy || !text(a.reason)))
    return blocked("Record a distinct alternative and why it was not selected.");
  if (!record(scene) || Object.keys(scene).some(k => !["cameras","reads"].includes(k)) || !names(scene.cameras, 16) || !names(scene.reads, 32))
    return blocked("List the scene's cameras and the model values it reads.");
  const fields = new Set([...spec.parameters, ...(spec.model.equations ?? [])].map(f => f.id));
  const unknown = scene.reads.find(id => !fields.has(id));
  if (unknown) return blocked("The scene reads an unknown model value, " + unknown + ".");
  const exp = v.experiment;
  if (!record(exp) || !spec.parameters.some(p=>p.id===exp.control) || !scene.reads.includes(exp.observe))
    return blocked("Bind the experiment to an actual control and a model value the scene reads.");
  const parts = new Set(spec.entities.map(e => e.id));
  for (const [i, step] of spec.steps.entries()) {
    const at = " in step " + (i + 1) + ".";
    if (step.camera !== undefined && (!record(step.camera) || !scene.cameras.includes(step.camera.preset) ||
        (step.camera.zoom !== undefined && !(step.camera.zoom >= 0.4 && step.camera.zoom <= 4))))
      return blocked("Choose a declared camera and a zoom from 0.4 to 4" + at);
    if (step.reveal !== undefined) {
      if (!names(step.reveal, 64) || step.reveal.some(id => !parts.has(id))) return blocked("Reveal existing parts" + at);
      const hidden = [...(step.focus ?? []), ...(step.callouts ?? []).map(c => c.target)].find(id => !step.reveal.includes(id));
      if (hidden) return blocked("The step points at " + hidden + ", which it hides" + at);
    }
    if (step.accents !== undefined && (!record(step.accents) || Object.keys(step.accents).some(id => !parts.has(id))))
      return blocked("Accent existing parts" + at);
  }
  const probed = probeModel(spec, new Set(), blocked);
  if (probed.status) return probed;
  return { status:"ready", verified:false, engine:"A", view:"scene", strategy:v.strategy, question:v.question,
    reason:v.why, alternatives:v.alternatives, hint:"Drag to orbit · Scroll to zoom", primitives:["custom scene"],
    experiment:exp, probes:probed.probes, encodings:[
      { channel:"scene state", fields:[...scene.reads], basis:"computed" },
      { channel:"part shapes and proportions", fields:[...parts], basis:"illustrative" },
    ] };
}

// Separate from assertVisualState so lessons without a custom scene do not carry it.
export function assertSceneState(v, s) {
  const bad = v.scene.reads.find(id => !Number.isFinite(s[id]));
  if (bad) throw Error("The scene needs a finite value for " + bad + ".");
}

// Test every live state too. Sampling does not prove agreement on the full grid.
export function assertVisualState(v, s) {
  if (!v || v.view === "topology") return;
  const c = catalog[v.view];
  if (!c) return;
  const read = (state, key) => state[v.bindings[key]];
  if (c.controls.some(k => !Number.isFinite(read(s, k)))) {
    throw Error("A visual control input is missing or non-finite.");
  }
  const saturated=v.view==="flow" && read(s,"arrival")>=read(s,"capacity");
  const pidRef = v.view==="feedback" ? simulatePidResponse(read(s,"kp"), read(s,"ki"), read(s,"kd"), read(s,"target")) : null;
  const unsettled = v.view==="feedback" && pidRef.settlingS === null;
  if (c.readings.some(k=>{
    if (k==="waitMs" && saturated) return read(s,k)!==null;
    if (k==="settlingS" && unsettled) return read(s,k)!==null;
    return !Number.isFinite(read(s,k));
  }))
    throw Error("A visual readout is missing, non-finite or defined beyond saturation or stability bounds.");
  if(v.view==="weights"){
    const ws=[read(s,"w0"),read(s,"w1"),read(s,"w2"),read(s,"w3")];
    const sum=ws.reduce((a,b)=>a+b,0);
    if(ws.some(w=>!(w>=0 && w<=1)) || !(Math.abs(sum-1)<=0.03) ||
       !(Math.abs(read(s,"peakWeight")-Math.max(...ws))<=0.015) || !(read(s,"entropy")>=-0.001))
      throw Error("Attention weights must form a valid normalized probability distribution.");
  }
  if(v.view==="feedback"){
    if(!(read(s,"kp")>0) || !(read(s,"ki")>=0) || !(read(s,"kd")>=0) ||
       !(read(s,"damping")>0) || !(read(s,"overshootPct")>=0) || !(read(s,"steadyError")>=0))
      throw Error("Feedback control state violates stability or non-negativity bounds.");
    // Enforce exact agreement between authoritative RK4 simulation and reported telemetry/challenge readouts!
    if(!(Math.abs(read(s,"overshootPct") - pidRef.overshootPct) <= 0.15) ||
       !(Math.abs(read(s,"steadyError") - pidRef.steadyError) <= 0.01) ||
       (pidRef.settlingS !== null && !(Math.abs(read(s,"settlingS") - pidRef.settlingS) <= 0.05)))
      throw Error("Feedback telemetry disagrees with the simulated closed-loop PID trajectory.");
  }
  if(v.view==="mesh"){
    const ratio=read(s,"driverTeeth")/read(s,"drivenTeeth");
    if(!(Math.abs(read(s,"outputRpm")+read(s,"inputRpm")*ratio)<=0.00501) ||
       !(Math.abs(read(s,"outputTorqueNm")-read(s,"inputTorqueNm")/ratio)<=0.00501))
      throw Error("Mesh motion disagrees with signed speed or lossless torque.");
  }
  if(v.view==="flow"){
    const a=read(s,"arrival"),m=read(s,"capacity");
    if(!(Math.abs(read(s,"rho")-a/m)<=.00501) || (!saturated && !(Math.abs(read(s,"waitMs")-1000*a/(m*(m-a)))<=.05001)))
      throw Error("The flow readout disagrees with the single-server curve.");
  }
  if(v.view==="orbit" && (!(read(s,"massEarth")>0) || !(read(s,"radiusEarth")>0) || !(read(s,"orbitKmS")>0) ||
    !(Math.abs(read(s,"escapeKmS")-11.186*Math.sqrt(read(s,"massEarth")/read(s,"radiusEarth")))<=.006) ||
    !(Math.abs(read(s,"escapeKmS")-Math.SQRT2*read(s,"orbitKmS"))<=.013)))
    throw Error("The velocity ratio does not support a circular and parabolic path.");
}
