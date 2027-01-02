// Lightweight, transparent preview of the lesson's Schwarzschild disk.
// The ray solver and gas shader use the same units as the lesson. The
// background and annotations are omitted so the disk floats on the page.
// Schwarzschild null geodesics. For areal radius r in horizon radii, let
// u = 1/r. At infinity u(0)=0 and u'(0)=1/b for image impact parameter b.
// u'' = 3u²/2 - u. Stop at the horizon or when the ray returns to infinity.
const WIDTH = 2048, HEIGHT = 640, MAX_B = 16;
function trace(b, take) {
  const h = 2*Math.PI/(HEIGHT-1);
  let u = 0, v = 1/b;
  const accel = x => x*(1.5*x-1);
  for (let j=0; j<HEIGHT; j++) {
    take(j,u);
    const a = accel(u), v2 = v + h*a/2;
    const a2 = accel(u+h*v/2), v3 = v+h*a2/2;
    const a3 = accel(u+h*v2/2), v4 = v+h*a3;
    const a4 = accel(u+h*v3);
    u += h*(v+2*v2+2*v3+v4)/6;
    v += h*(a+2*a2+2*a3+a4)/6;
    if (u>=1 || u<=0) return u>=1 ? "captured" : "escaped";
  }
  return "unresolved";
}
function rayTable(){
  const data = new Float32Array(WIDTH*HEIGHT);
  for(let i=0;i<WIDTH;i++) {
    let end=0;
    const fate=trace((i+.5)*MAX_B/WIDTH,(j,u)=>{data[j*WIDTH+i]=u;end=j;});
    // Keep captured samples inside the disk cutoff when interpolating.
    if(fate==="captured") for(let j=end+1;j<HEIGHT;j++) data[j*WIDTH+i]=1;
  }
  return data;
}

const fragment = `#version 300 es
precision highp float;
uniform highp sampler2D rays;
uniform vec2 screenSize;
uniform float phase, angle;
out vec4 pixel;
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
float inverseRadius(float b,float phi){
  vec2 tex=vec2(b/${MAX_B}.0*${WIDTH}.0-.5,phi/(2.*pi)*${HEIGHT-1}.0);
  vec2 cell=floor(tex), f=fract(tex);
  vec2 d=1./vec2(${WIDTH}.0,${HEIGHT}.0);
  vec2 p=(cell+.5)*d;
  return mix(mix(texture(rays,p).r,texture(rays,p+vec2(d.x,0)).r,f.x),
             mix(texture(rays,p+vec2(0,d.y)).r,texture(rays,p+d).r,f.x),f.y);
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
void main(){
  vec2 q=(gl_FragCoord.xy-screenSize*.5)*27./screenSize.x;
  q.y+=1.2;
  float b=max(.0001,length(q));
  vec2 dir=q/b;
  float critical=2.598076;
  float phi=atan(sin(angle),-dir.y*cos(angle));
  vec4 direct=gas(dir,b,phi), far=gas(dir,b,phi+pi);
  float glow=exp(-abs(b-critical)*1.8);
  float shadow=1.-smoothstep(critical-.023,critical+.023,b);
  float ring=exp(-abs(b-critical)*35.);
  float haze=glow*.22+.12*exp(-abs(q.y)*1.6)*(1.-smoothstep(4.,12.,b));
  // Compose premultiplied layers so clear pixels have no sky color.
  vec4 col=vec4(vec3(.006,.005,.012),1.)*shadow;
  col=mix(col,vec4(1.,.46,.11,1.),haze);
  col=mix(col,vec4(far.rgb*.94,1.),far.a);
  col=mix(col,vec4(1.,.78,.41,1.),ring);
  col=mix(col,vec4(direct.rgb+vec3(1.,.45,.14)*(.055*glow+.05),1.),direct.a);
  pixel=col;
}`;

export function renderer(canvas) {
  const gl=canvas.getContext("webgl2",{alpha:true,antialias:false});
  if (!gl) return null;
  const program=gl.createProgram();
  function attach(type,src) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, `#version 300 es
  void main(){
    vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    gl_Position=vec4(p*2.-1.,0.,1.);
  }`);
  attach(gl.FRAGMENT_SHADER,fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,WIDTH,HEIGHT,0,gl.RED,gl.FLOAT,rayTable());
  for (const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,key,gl.NEAREST);
  for (const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
  const angle=gl.getUniformLocation(program,"angle"), phase=gl.getUniformLocation(program,"phase");
  gl.viewport(0,0,canvas.width,canvas.height);
  gl.uniform2f(gl.getUniformLocation(program,"screenSize"),canvas.width,canvas.height);
  return {
    draw(degrees,time) {
      gl.uniform1f(angle,degrees*Math.PI/180);
      gl.uniform1f(phase,time*.00022);
      gl.drawArrays(gl.TRIANGLES,0,3);
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    }
  };
}

// The static frame remains available on devices without WebGL 2.
export function mount(figure) {
  const canvas=figure.querySelector("canvas");
  const input=figure.querySelector("input"), output=figure.querySelector("output");
  const controls=figure.querySelector(".disk-controls"), toggle=figure.querySelector("button");
  const scene=renderer(canvas);
  if (!scene) return;
  let visible=false, playing=!matchMedia("(prefers-reduced-motion: reduce)").matches;
  let frame=0, phase=0, last=0;
  const draw=()=>scene.draw(Number(input.value),phase);
  function tick(t) {
    if (!last || t-last>=32) {
      if (last) phase+=Math.min(t-last,100);
      last=t;
      draw();
    }
    frame=requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last=0;
    toggle.textContent=playing ? "Pause" : "Play";
    toggle.setAttribute("aria-label",toggle.textContent+" disk animation");
    if (visible && playing && !document.hidden) frame=requestAnimationFrame(tick);
  }
  toggle.onclick=()=>{playing=!playing;sync();};
  input.oninput=()=>{output.value=input.value+"°";draw();};
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
  observer.observe(canvas);
  sync();
  document.addEventListener("visibilitychange",sync);
  controls.hidden=false;
  canvas.hidden=false;
  draw();
  const img=figure.querySelector("img");
  img.hidden=true;
  function dispose() {
    observer.disconnect();
    document.removeEventListener("visibilitychange",sync);
    cancelAnimationFrame(frame);
    controls.hidden=canvas.hidden=true;
    img.hidden=false;
    scene.dispose();
  }
  canvas.addEventListener("webglcontextlost",dispose,{once:true});
  return dispose;
}
