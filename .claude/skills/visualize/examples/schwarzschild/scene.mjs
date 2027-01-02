// A distant camera sees a thin, optically thick equatorial disk. Follow the
// geodesic in its orbital plane to the first two disk intersections. Only
// the intersection geometry is physical. Emission, motion and sky are art.
import * as THREE from "three";
import {gasAnchors,rayTable,WIDTH,HEIGHT,MAX_B} from "./rays.mjs";

const fragmentShader = `
uniform sampler2D rays;
uniform vec2 screenSize;
uniform float phase, angle, size, isLight, diagram, radius, ratio, baseline;
const float pi=3.14159265;
float hash(vec2 p) {
  vec3 p3=fract(vec3(p.xyx)*.1031);
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float stars(vec2 p,float k) {
  vec2 f=fract(p)-.5;
  float h=hash(floor(p)+k);
  return step(.91,h)*exp(-dot(f,f)*mix(600.,80.,h))*pow(hash(floor(p)-k),4.);
}
float inverseRadius(float b,float phi){
  vec2 tex=vec2(b/${MAX_B}.0*${WIDTH}.0-.5,phi/(2.*pi)*${HEIGHT-1}.0);
  vec2 cell=floor(tex), f=fract(tex);
  vec2 d=1./vec2(${WIDTH}.0,${HEIGHT}.0);
  vec2 p=(cell+.5)*d;
  return mix(mix(texture2D(rays,p).r,texture2D(rays,p+vec2(d.x,0)).r,f.x),
             mix(texture2D(rays,p+vec2(0,d.y)).r,texture2D(rays,p+d).r,f.x),f.y);
}
vec4 gas(vec2 dir,float b,float phi){
  float u=inverseRadius(b,phi);
  if(u<.081 || u>.334 || b>15.9) return vec4(0.);
  float r=1./u;
  vec2 az=vec2(dir.x*sin(phi),cos(phi)/cos(angle));
  float a=atan(az.y,az.x)+phase*pow(3./r,1.5);
  vec2 z=vec2(cos(a),sin(a));
  float ripple=noise(z*3.1+r*2.)+.5*noise(z*8.+r*7.);
  float x=r+.085*ripple;
  float structure=.18+.42*noise(vec2(x*10.,z.x*3.+z.y))+.24*noise(vec2(x*37.,z.y*8.))+.16*noise(vec2(x*99.,z.x*18.));
  float brightness=pow(3./r,2.)*(.6+1.5*structure*structure)*(1.-.58*az.x*cos(angle));
  vec3 hot=mix(vec3(1.,.225,.05),vec3(1.,.74,.4),smoothstep(.09,.95,brightness));
  vec3 color=1.-exp(-hot*brightness*vec3(3.8,3.35,3.1));
  float edge=smoothstep(3.,3.15,r)*(1.-smoothstep(7.,12.,r));
  return vec4(color,edge);
}
void main() {
  vec2 px=(gl_FragCoord.xy-screenSize*vec2(.5,.51))/ratio;
  vec2 q=px/size;
  float b=max(.0001,length(q));
  vec2 dir=q/b;
  vec3 paper=vec3(.968,.963,.944);
  vec3 sky=mix(vec3(.022,.029,.057),paper,isLight);
  float dust=stars(px/12.,3.)+.53*stars(px/7.,6.)+.16*stars(px/3.,2.);
  sky+=vec3(.66,.78,1.)*dust*(1.-isLight);
  float aa=1./ratio;
  if(diagram>.5) {
    float d=length(px), a=atan(px.y,px.x);
    float grid=length(fract(px/24.+.5)-.5);
    vec3 ink=mix(vec3(.82,.89,.98),vec3(.15,.18,.25),isLight);
    vec3 gold=mix(vec3(1.,.71,.38),vec3(.84,.32,.04),isLight);
    vec3 col=mix(sky,ink,.32*(1.-smoothstep(.015,.05,grid)));
    col=mix(col,vec3(.008,.01,.023),1.-smoothstep(radius-aa,radius+aa,d));
    col=mix(col,gold,1.-smoothstep(.55,1.8,abs(d-radius)));
    for(int i=1;i<=5;i++) {
      float r=size*float(i);
      float tick=step(.94,cos(a*60.))*step(abs(d-r),2.);
      col=mix(col,ink,.14*(1.-smoothstep(.2,1.,abs(d-r)))+.42*tick);
    }
    if(baseline>.5)
      col=mix(col,ink,step(0.,sin(a*32.))*(1.-smoothstep(.4,1.4,abs(d-size))));
    float bar=length(px-vec2(clamp(px.x,0.,radius),0.));
    col=mix(col,vec3(1.,.77,.42),1.-smoothstep(.25,1.35,bar));
    col=mix(col,vec3(1.),1.-smoothstep(2.,3.,d));
    gl_FragColor=vec4(col,1.);return;
  }
  float critical=2.598076;
  float phi=atan(sin(angle),-dir.y*cos(angle));
  vec4 direct=gas(dir,b,phi), far=gas(dir,b,phi+pi);
  float glow=exp(-abs(b-critical)*1.8);
  vec3 color=mix(vec3(.002,.003,.008),sky,smoothstep(critical-.02,critical+.02,b));
  color+=vec3(.095,.035,.018)*glow+vec3(.11,.045,.02)*exp(-abs(q.y)*1.6)*smoothstep(2.3,3.4,b);
  color=mix(color,far.rgb*.94,far.a);
  color+=vec3(.94,.66,.38)*exp(-abs(b-critical)*52.);
  color=mix(color,direct.rgb,direct.a);
  color+=vec3(1.,.45,.14)*(.055*glow+.05*direct.a);
  gl_FragColor=vec4(color,1.);
}`;

export function mount(canvas) {
  const renderer=new THREE.WebGLRenderer({canvas,antialias:false,alpha:false});
  const scene=new THREE.Scene(), camera=new THREE.Camera();
  const texture=new THREE.DataTexture(rayTable(),WIDTH,HEIGHT,THREE.RedFormat,THREE.FloatType);
  texture.needsUpdate=true;
  const U=Object.fromEntries(Object.entries({rays:texture,screenSize:new THREE.Vector2(),phase:0,angle:.25,
    size:1,isLight:0,diagram:0,radius:0,ratio:1,baseline:0}).map(([name,value])=>[name,{value}]));
  const material=new THREE.ShaderMaterial({uniforms:U,fragmentShader,
    vertexShader:"void main(){gl_Position=vec4(position.xy,0.,1.);}"});
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  quad.frustumCulled=false; scene.add(quad);
  const style=document.createElement("style");
  style.textContent=`
    .sd-title,.sd-about,.sd-hint{text-shadow:0 0 12px var(--canvas)}
    .sd-hint{color:var(--ink-2)}
    .sd-about{max-width:240px}
    .sd-challenge{width:min(295px,calc(100vw - 38px))}
    .astro-key{position:fixed;left:50%;top:calc(49% + min(26vh,28vw));transform:translateX(-50%);font:500 13px var(--mono);color:var(--ink);text-align:center;white-space:nowrap;pointer-events:none}
    .astro-key small{display:block;color:var(--ink-2);margin-top:7px;font-size:11px}
    @media(max-width:680px){
    .sd-dock{flex-wrap:wrap;width:320px;height:auto;justify-content:center;border-radius:24px;bottom:8px;gap:2px}
    .sd-divider{display:none}.sd-subtitle-wrap{bottom:96px}.sd-tune{bottom:98px}
    body[data-controls-open=true] .sd-subtitle-wrap{display:none}
    .sd-subtitle-text{font-size:12px}.astro-key{font-size:12px}.sd-challenge{top:143px}.sd-challenge-prompt{font-size:12px}.sd-about{display:none}}
  `;
  document.head.append(style);
  const key=document.createElement("div"); key.className="astro-key";
  // Keep the equation between the outer scale and an expanded caption.
  if (typeof DUAL_VIEW !== "undefined" && DUAL_VIEW) {
    key.dataset.studioReadout = "";
    style.textContent += "@media(min-width:960px) and (min-height:501px){.astro-key{top:calc(49% + min(24vh,26vw))}}";
  }
  canvas.parentElement.append(key);
  let drag, W,H,dirty=true;
  function resize(){
    W=canvas.clientWidth;H=canvas.clientHeight;
    U.ratio.value=Math.min(devicePixelRatio,1.5);
    renderer.setPixelRatio(U.ratio.value);renderer.setSize(W,H,false);
    renderer.getDrawingBufferSize(U.screenSize.value);dirty=true;
  }
  resize();
  canvas.addEventListener("pointerdown",e=>{
    drag={y:e.clientY,x:e.clientX,...window.__studio.state().params};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove",e=>{
    if(!drag)return;
    const mass=Math.max(5,Math.min(50,Math.round((drag.mass+(e.clientX-drag.x)/8)/5)*5));
    const elevation=Math.max(5,Math.min(85,Math.round(drag.elevation+(drag.y-e.clientY)*.23)));
    window.__studio.setSim(U.diagram.value ? {mass} : {elevation});
  });
  canvas.addEventListener("lostpointercapture",()=>{drag=null;});
  queueMicrotask(()=>document.querySelector('#sd-subtitle[data-collapsed="true"]')?.click());
  const reduceMotion=matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    engineKind:"A",resize,getCameraPresets:()=>["sky","scale"],
    getRegisteredIds:()=>["disk","shadow","arc","radius"],
    setTheme(theme){ U.isLight.value=Number(theme==="light");dirty=true; },
    resetCamera(){window.__studio.seekStep(window.__studio.currentStep);},
    getCalloutPos(id){
      const s=U.size.value;
      const points={disk:gasAnchors.disk.map(v=>v*s),shadow:[-1.7*s,-1.13*s],arc:gasAnchors.arc.map(v=>v*s),radius:[U.radius.value,0]};
      const [x,y]=points[id];return [W*.5+x,H*.49+y];
    },
    update(dt,sim,_,step){
      const diagram=step.step>=3;
      if(dt===0 || dirty){
        U.diagram.value=Number(diagram);U.baseline.value=Number(step.step===4);
        U.size.value=diagram ? Math.min(H*.044,W*.054) : Math.min(H*.061,W*.081);
        U.angle.value=sim.elevation*Math.PI/180;U.radius.value=U.size.value*sim.radiusKm/29.5;
        key.hidden=!diagram;
        for(const button of document.querySelectorAll(".sd-variant-btn")){
          button.setAttribute("aria-pressed",String(sim.mass===(button.dataset.variant==="stellar"?10:30)));
        }
        if(diagram){
          key.textContent=sim.mass+" M☉  ×  2.95 km/M☉  ≈  "+sim.radiusKm+" km";
          const label=document.createElement("small");label.textContent="HORIZON SCALE  ·  R = 2GM/c²";
          key.append(label);
        }
        dirty=false;
      } else if(diagram || reduceMotion) return;
      U.phase.value+=dt*.22;
      renderer.render(scene,camera);
    },
  };
}
globalThis.STUDIO_SCENE={mount};
