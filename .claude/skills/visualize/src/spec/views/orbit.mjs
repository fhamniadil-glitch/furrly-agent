import * as THREE from "three";
import { createStudioStage } from "../../studio/engine-a.ts";
import { enableInspection } from "./pick.mjs";

// Tangential launch from (0,-1) in units of body radii. The two clocks
// use the same elapsed time. For the parabolic path Barker's equation
// gives D + D³/3 = v_escape * t / (2R).
export function paths(angle) {
  const d = 2 * Math.sinh(Math.asinh(3 * angle / (2 * Math.SQRT2)) / 3);
  return {circular:[Math.sin(angle),-Math.cos(angle)], escape:[2*d,d*d-1]};
}

function planet() {
  const sphere = new THREE.SphereGeometry(0.985,128,96);
  const p = sphere.getAttribute("position");
  const color = new THREE.Color();
  const colors=[];
  // Paint a schematic body, without implying terrain or a specific planet.
  for(let i=0;i<p.count;i++){
    const y=p.getY(i),x=p.getX(i),z=p.getZ(i);
    const latitude=y+0.022*Math.sin(7*x+4*z+1.8*Math.sin(4*y))+0.009*Math.sin(12*z+7*y);
    const tint=0.5+0.27*Math.sin(17*latitude)+0.14*Math.sin(42*latitude)+0.08*Math.sin(107*latitude);
    color.setRGB(0.035+0.21*tint,0.12+0.40*tint,0.28+0.46*tint);
    colors.push(color.r,color.g,color.b);
  }
  sphere.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  const globeMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.78});
  globeMat.userData.lockColor=true;
  const globe=new THREE.Mesh(sphere,globeMat);
  globe.rotation.z=0.35;
  globe.rotation.x=0.45;
  return globe;
}

function pathGroup(key,color,albedo){
  const group=new THREE.Group();
  const curve=new THREE.Curve();
  curve.getPoint=t=>new THREE.Vector3(...paths(t*2*Math.PI)[key],0);
  const line=new THREE.Mesh(new THREE.TubeGeometry(curve,220,0.014,8,key==="circular"),
    new THREE.MeshBasicMaterial({color}));
  const marker=new THREE.Mesh(new THREE.SphereGeometry(0.07,32,24),
    new THREE.MeshStandardMaterial({color:albedo,emissive:color,emissiveIntensity:0.32,roughness:0.26}));
  const arrow=new THREE.Mesh(new THREE.ConeGeometry(0.052,0.14,20),line.material);
  arrow.position.copy(curve.getPoint(0.32));
  arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),curve.getTangent(0.32));
  // Show the occluded segment only as a dashed projection.
  const back = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(220)),
    new THREE.LineDashedMaterial({color:albedo,dashSize:0.065,gapSize:0.045,
      depthFunc:THREE.GreaterDepth,depthWrite:false,transparent:true,opacity:0.75}));
  back.computeLineDistances();
  back.raycast=()=>{};
  group.add(line,marker,arrow,back);
  return {group,marker};
}

export function mount(canvas,opts,spec){
  const b=spec.visual.bindings;
  const stage=createStudioStage(canvas,{theme:opts.theme,frustumSize:5.4,pixelRatioCap:2,
    initialCamera:"hero",cameraPresets:{hero:{position:[1,-6,11],target:[1.56,0.35,0],zoom:1}}});
  const globe=planet();
  const circle=pathGroup("circular",0x38b8ca,0xb7f7ff);
  const escape=pathGroup("escape",0xe97029,0xffce96);
  for(const [id,obj,anchor,accent] of [
    [b.body,globe,[0,0,0.8],"cobalt"],[b.orbit,circle.group,[-1,0,0],"teal"],
    [b.well,escape.group,[3,1.25,0],"orange"],
  ]){
    obj.userData.entity=id;
    stage.registerPart(id,obj,{anchor,accent,inferred:spec.entities.find(e=>e.id===id)?.inferred});
  }
  enableInspection(canvas,stage);
  canvas.dataset.visual="orbit";
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let angle=1.4, observation;
  return {
    engineKind:"A",getRegisteredIds:stage.getRegisteredIds,getInferredIds:stage.getInferredIds,
    getCameraPresets:stage.getCameraPresets,getCalloutPos:stage.projectAnchor,
    setFocus:stage.setFocus,setReveal:ids=>stage.setReveal(ids??null),setCamera:stage.goToCamera,
    resetCamera:stage.resetCamera,setTheme:stage.setTheme,resize:stage.resize,
    inspectVisual:()=>observation,
    update(dt,sim,params){
      // At 6371 km per Earth radius and a 600x time scale.
      const radiusKm=params[b.radiusEarth]*6371;
      const safeDt=Number.isFinite(dt)?Math.max(0,Math.min(dt,0.1)):0;
      if(!reduced.matches)angle=(angle+safeDt*600*sim[b.orbitKmS]/radiusKm)%(Math.PI*2);
      const points=paths(angle);
      circle.marker.position.set(...points.circular,0);
      escape.marker.position.set(...points.escape,0);
      observation={kind:"orbit",radiusKm,angle,...points,orbitKmS:sim[b.orbitKmS],escapeKmS:sim[b.escapeKmS]};
      stage.render(dt);
    },
  };
}
