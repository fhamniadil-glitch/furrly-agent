import * as THREE from "three";
import { boxPlate, createStudioStage } from "../../studio/engine-a.ts";
import { enableInspection } from "./pick.mjs";
import { mountPlot } from "./flow-display.mjs";
import { createQueueTrace } from "./flow-model.mjs";

const slots=9, spacing=0.56, slowdown=24;
const front=1.72, station=2.59, gate=-3.4;
const turn=2*Math.PI;

function add(parent, object, x, y=0, z=0) {
  object.position.set(x,y,z);
  parent.add(object);
  return object;
}
function solid(parent, geometry, material, ...position) {
  const mesh=add(parent,new THREE.Mesh(geometry,material),...position);
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}
function satin(color, metalness=0.45) {
  const mat=new THREE.MeshStandardMaterial({color,roughness:0.32,metalness});
  mat.userData.lockColor=true;
  return mat;
}

// Open faces let the learner see the one request in service from either side.
function lane(stage,spec) {
  const ids=spec.visual.bindings;
  const clients=new THREE.Group(), inlet=new THREE.Group(), track=new THREE.Group(), worker=new THREE.Group();
  const titanium=satin(0xc3c7d1,0.78), graphite=satin(0x283042), shell=satin(0xf2f2ea,0.23);
  const indigo=satin(0x6752e0,0.22), orange=satin(0xf26322,0.2), green=satin(0x00a688,0.2);
  const lamp=new THREE.MeshBasicMaterial({color:0x70d3bc});
  const lit=new THREE.MeshBasicMaterial({color:0xfaf8ec});
  const ring=(parent,x,r,t,mat,span=turn)=>{
    const hoop=solid(parent,new THREE.TorusGeometry(r,t,10,72,span),mat,x);
    hoop.rotation.y=Math.PI/2;
    return hoop;
  };
  const rail=(parent,a,b,r,y,z,mat)=>{
    const bar=solid(parent,new THREE.CylinderGeometry(r,r,b-a,24),mat,(a+b)/2,y,z);
    bar.rotation.z=Math.PI/2;
    return bar;
  };
  // Graduated waiting positions. This is a window into an unbounded queue.
  add(track,boxPlate({w:6.33,h:0.18,d:1.03,tone:"graphite",bevel:0.055}),-0.61,-0.51);
  add(track,boxPlate({w:6.1,h:0.1,d:0.96,tone:"clayMid",bevel:0.04}),-0.61,-0.64);
  for(const side of [-1,1]){
    rail(track,-3.76,2.32,0.046,-0.26,side*0.415,titanium);
    rail(track,-3.74,2.30,0.023,-0.32,side*0.415,graphite);
    rail(worker,2.6,4.47,0.049,-0.26,side*0.415,titanium);
    rail(clients,-4.45,gate,0.045,-0.26,side*0.415,titanium);
  }
  for(let i=0;i<slots;i++){
    const x=front-spacing*i;
    add(track,boxPlate({w:0.514,h:0.13,d:0.9,tone:"clayLight",bevel:0.036}),x,-0.38);
    rail(track,x-0.1,x+0.1,0.016,-0.318,0,titanium);
    add(track,boxPlate({w:0.031,h:0.082,d:0.018,tone:"clayLight"}),x,-0.51,0.515);
  }
  for (const x of [-3.5,-1.36,0.75,2.32]) {
    add(track,boxPlate({w:0.13,h:0.19,d:0.98,tone:"clayDark",bevel:0.02}),x,-0.34);
  }
  // Incoming rate indicator and overload signal. Arrivals never get dropped.
  ring(clients,-4.38,0.38,0.047,titanium);
  ring(inlet,gate-0.08,0.51,0.075,graphite);
  ring(inlet,gate,0.53,0.041,lamp);
  ring(inlet,gate+0.06,0.5,0.05,titanium);
  // Cutaway service station. The illuminated arc sweeps around one token.
  const rotor=add(worker,new THREE.Group(),station);
  for(const side of [-1,1]){
    const x=station+side*0.39;
    ring(worker,x,0.665,0.117,graphite);
    ring(worker,x+side*0.075,0.69,0.067,shell);
    ring(worker,x+side*0.13,0.65,0.026,titanium);
    ring(worker,x,0.529,0.038,orange);
  }
  for(let i=0;i<28;i++){
    const angle=turn*i/28;
    if(Math.sin(angle)>0.05 && Math.cos(angle)>-0.85)continue;
    const rib=add(worker,boxPlate({w:0.71,h:0.09,d:0.128,tone:"clayMid",bevel:0.022}),
      station,0.72*Math.cos(angle),0.72*Math.sin(angle));
    rib.rotation.x=angle;
  }
  for(let i=0;i<3;i++) {
    const arc=ring(rotor,0,0.522,0.048,orange,turn/4);
    arc.rotateZ(i*turn/3);
  }
  ring(worker,4.29,0.40,0.059,graphite);
  ring(worker,4.36,0.38,0.028,green);

  const beadGeometry=new THREE.SphereGeometry(0.248,32,20);
  const stripeGeometry=new THREE.TorusGeometry(0.243,0.009,6,48);
  function token(parent,color) {
    const bead=solid(parent,beadGeometry,color,0);
    solid(bead,stripeGeometry,lit,0).rotation.y=Math.PI/2;
    return bead;
  }
  const inFlight=token(clients,indigo);
  const buffer=Array.from({length:slots},()=>token(track,indigo));
  const active=token(worker,orange);
  const out=token(worker,green);
  for(const [id,group,anchor,accent] of [
    [ids.clients,clients,[-4.38,0.36,0],"cobalt"],
    [ids.gate,inlet,[gate,0.53,0],"teal"],
    [ids.queue,track,[0.04,-0.3,0.41],"cobalt"],
    [ids.workers,worker,[station,0.65,0],"orange"],
  ]) {
    group.userData.entity=id;
    stage.registerPart(id,group,{anchor,accent,inferred:spec.entities.find(e=>e.id===id)?.inferred});
  }
  const positions=new Map();
  return (trace,frameTime) => {
    const {busy,waiting,elapsed,nextArrival,lastDeparture,overloaded}=trace;
    lamp.color.setHex(overloaded?0xff4c19:0x0ead91);
    // Animate just the next arrival and most recent completion outside the FIFO.
    const incoming=(nextArrival-elapsed)*slowdown/0.42;
    inFlight.visible=incoming<=1;
    inFlight.position.x=gate-Math.min(1,incoming)*1.08;
    // Track request identity across shifts. Only the first few are visible.
    // In overload the count can grow indefinitely without growing the scene.
    for (const id of positions.keys()) {
      if (id<=trace.completed || !frameTime) positions.delete(id);
    }
    function position(bead,id,target) {
      const origin=positions.get(id) ?? gate;
      bead.position.x=frameTime===0 ? target : THREE.MathUtils.damp(origin,target,24,frameTime);
      positions.set(id,bead.position.x);
    }
    for (let i=0;i<slots;i++) {
      const bead=buffer[i];
      bead.visible=waiting>i;
      if (bead.visible) position(bead,trace.completed+2+i,front-i*spacing);
    }
    active.visible=busy;
    if (busy) {
      position(active,trace.completed+1,station);
      rotor.rotation.x+=frameTime*2.55;
    }
    const outgoing=(elapsed-lastDeparture)*slowdown/0.43;
    out.visible=outgoing<1;
    out.position.x=station+Math.min(1,outgoing)*1.89;
  };
}

export function mount(canvas,opts,spec) {
  const fields=spec.visual.bindings;
  const stage=createStudioStage(canvas,{
    theme:opts.theme,frustumSize:7.25,pixelRatioCap:2,initialCamera:"hero",
    cameraPresets:{hero:{position:[-5.4,7.5,15],target:[0,-0.91,0]}},
  });
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  const draw=lane(stage,spec);
  const plot=mountPlot(canvas,slots,slowdown);
  enableInspection(canvas,stage);
  canvas.dataset.visual="flow";
  let sample, snapshot, dark=opts.theme==="dark";
  return {
    engineKind:"A",
    getRegisteredIds:stage.getRegisteredIds,getInferredIds:stage.getInferredIds,
    getCameraPresets:stage.getCameraPresets,getCalloutPos:stage.projectAnchor,
    setFocus:stage.setFocus,setReveal:ids=>stage.setReveal(ids??null),setCamera:stage.goToCamera,
    resetCamera:stage.resetCamera,resize:stage.resize,
    setTheme(theme){dark=theme==="dark";stage.setTheme(theme);if(snapshot)plot(snapshot,dark);},
    inspectVisual(){
      const {nextArrival,lastArrival,lastDeparture,...status}=snapshot??{};
      return status;
    },
    update(dt,sim,params) {
      const arrival=params[fields.arrival], capacity=params[fields.capacity];
      const changed=!sample||snapshot.arrival!==arrival||snapshot.capacity!==capacity;
      if(changed) {
        sample=createQueueTrace(arrival,capacity);
        sample(0.05);
      }
      const frame=Number.isFinite(dt)?Math.min(0.1,Math.max(0,dt)):0;
      const seconds=reduced.matches?0:frame;
      const overloaded=arrival>=capacity;
      snapshot={kind:"flow",arrival,capacity,rho:arrival/capacity,overloaded,
        waitMs:overloaded?null:sim[fields.waitMs],sampleScale:reduced.matches?0:1/slowdown,...sample(seconds/slowdown)};
      draw(snapshot,changed?0:seconds);
      plot(snapshot,dark);
      stage.render(frame);
    },
  };
}
