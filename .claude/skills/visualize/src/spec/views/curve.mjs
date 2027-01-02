// Two outputs of the same model on one quantitative axis. Sampling is
// strictly inside the declared control range and uses the lesson evaluator.
import { svgEl } from "../../engines/diagram/svg.ts";
import { evaluateModelEquations } from "../expr.mjs";

export function sweep(spec,params){
  const {x,y,z}=spec.visual.bindings;
  const axis=spec.parameters.find(p=>p.id===x);
  return Array.from({length:Math.round((axis.max-axis.min)/axis.step)+1},(_,i)=>{
    const value=Number((axis.min+i*axis.step).toPrecision(12));
    const s=evaluateModelEquations(spec.model.equations,{...params,[x]:value},spec.model.constants);
    if(!Number.isFinite(s[y])||!Number.isFinite(s[z]))throw Error("Curve sample outside the model domain.");
    return {x:value,y:s[y],z:s[z]};
  });
}

export function mount(canvas,opts,spec){
  const b=spec.visual.bindings;
  const axis=spec.parameters.find(p=>p.id===b.x);
  const series=["y","z"].map(k=>spec.model.equations.find(e=>e.id===b[k]));
  const unit=(series[0].unit??"").trim();
  const fmt=n=>{
    const sign=n<0?"-":"";
    const num=Math.abs(n).toLocaleString("en-US",{maximumFractionDigits:3});
    if(unit==="$")return sign+"$"+num;
    if(!unit)return sign+num;
    if(unit==="%"||unit==="x")return sign+num+unit;
    return sign+num+" "+unit;
  };
  const svg=svgEl("svg",{class:"ec-svg","data-visual":"curve",role:"group",tabindex:"0","aria-label":spec.visual.question});
  svg.style.cssText="position:absolute;inset:0;width:100%;height:100%;font:500 13px var(--sans);";
  canvas.style.pointerEvents="none";
  canvas.parentElement.append(svg);
  const world=svgEl("g",{class:"ec-world"});
  svg.append(world);
  function mark(tag,attrs,txt){
    const el=svgEl(tag,attrs);
    if(txt!=null)el.textContent=txt;
    world.append(el);
    return el;
  }
  let anchors = new Map();
  let rows=[],params,signature="",theme=opts.theme,preview=null,selected,points,lastW=0,lastH=0;
  function draw(){
    if(!rows.length)return;
    const w=svg.clientWidth,h=svg.clientHeight;
    if(!w || !h)return;
    lastW=w;lastH=h;
    if(canvas.width!==w || canvas.height!==h) {
      canvas.width=w;
      canvas.height=h;
    }
    const small=w<900;
    const challengeOnLeft=window.innerWidth>=960 && window.innerHeight>500;
    // Guided callouts sit in a row level with the guide. Keep the headings below it.
    const guide=globalThis.__studio?.learning?.layout();
    const top=Math.max(small?Math.max(160,h*.28):Math.max(155,h*.22),guide?guide.top+100:0);
    const bottom=Math.max(top+75,h-(small?225:Math.max(208,h*.28)));
    const dark=theme==="dark";
    const ink=dark?"#eceaf6":"#212330", subtle=dark?"#bcbcc8":"#545464";
    const colors=dark?["#c1aeff","#55e3ce"]:["#593ecc","#006d60"];
    const values=rows.flatMap(r=>[r.y,r.z]);
    const extent=Math.max(...values.map(Math.abs))||1;
    const scale=10**Math.floor(Math.log10(extent/4));
    const tick=[1,1.5,2,2.5,3,4,5,6,8,10].find(n=>n*scale*4>=extent)*scale || extent/4;
    const low= Math.min(...values)<0 ? -4*tick : 0;
    const high= Math.max(...values)>0 || !low ? 4*tick : 0;
    const span=high-low||1;
    // Keep axis labels clear of the challenge card. Its width follows the
    // window (see .sd-challenge), even when a guide narrows the plot.
    const challengeRight=20+Math.min(264,Math.max(204,window.innerWidth*.18));
    const longest=Math.max(...[0,1,2,3,4].map(j=>fmt(Math.round((low+span*j/4)*1000)/1000).length));
    const labelRoom=longest*(small?6:7)+26;
    const left=challengeOnLeft?Math.min(w*.45,challengeRight+labelRoom):(small?Math.min(86,w*.21):Math.max(310,w*.25));
    const right=Math.max(left+120,w-(small?30:Math.max(64,w*.08)));
    const x=i=>left+i*(right-left)/(rows.length-1);
    const y=v=>bottom-(v-low)*(bottom-top)/span;
    const i=preview??selected;
    const labels=(xx,yy,txt,settings={})=>mark("text",{x:xx,y:yy,fill:subtle,...settings},txt);
    const line=(x1,y1,x2,y2,extra={})=>mark("line",{x1,y1,x2,y2,stroke:ink,...extra});
    world.replaceChildren();
    for(let j=0;j<=4;j++){
      const v=low+span*j/4;
      const yy=y(v);
      line(left,yy,right,yy,{opacity:j?0.14:0.42,"stroke-dasharray":j?"3 4":"none"});
      labels(left-12,yy+4,fmt(Math.round(v*1000)/1000),{"text-anchor":"end","font-size":small?10:12});
    }
    const paths=["y","z"].map(key=>rows.map((p,j)=>x(j)+","+y(p[key])));
    mark("polygon",{points:[...paths[0],...paths[1].slice().reverse()].join(" "),fill:colors[0],opacity:.09});
    if(preview!=null && preview!==selected){
      line(x(selected),top,x(selected),bottom,{opacity:.35});
      labels(right,top-48,"Preview · "+rows[i].x+(axis.unit??""),{"text-anchor":"end","font-weight":600,"font-size":small?11:12,fill:ink});
    }
    line(x(i),top-8,x(i),bottom,{opacity:.55,"stroke-dasharray":"4 3"});
    for(const [n,key] of ["y","z"].entries()){
      const color=colors[n], xx=left+n*(right-left)/2;
      mark("polyline",{points:paths[n].join(" "),stroke:color,"stroke-width":3.2,"stroke-linejoin":"round",fill:"none",
        "stroke-dasharray":n?"9 5":"none"});
      labels(xx,top-47,series[n].label||series[n].id,{fill:color,"font-weight":700,"font-size":small?11:14});
      labels(xx,top-19,fmt(rows[i][key]),{fill:ink,"font-weight":700,"font-size":small?16:23});
      const yy=y(rows[i][key]);
      mark("circle",{cx:x(i),cy:yy,r:n?5:8,fill:color,stroke:dark?"#181821":"white","stroke-width":2});
    }
    rows.forEach((p,j)=>{
      if(j!==i && (j%Math.max(1,Math.ceil(rows.length*(small?56:70)/(right-left))) || Math.abs(x(i)-x(j))<42))return;
      labels(x(j),bottom+23,p.x+ (axis.unit??""),{"text-anchor":"middle",fill:j===i?ink:subtle,"font-weight":j===i?800:500,"font-size":small?10:12});
    });
    anchors=new Map([
      [b.origin, { x:left, y:y(rows[0].y) }],
      [b.primary, { x:x(i), y:y(rows[i].y) }],
      [b.secondary, { x:x(i), y:y(rows[i].z) }],
    ]);
    points={left,right,top,bottom};
    const pad=mark("rect",{x:left-12,y:top-10,width:right-left+24,height:bottom-top+42,fill:"transparent"});
    pad.style.cursor="crosshair";
  }
  function index(e) {
    if(!points)return null;
    const rect=svg.getBoundingClientRect();
    const cx=e.clientX-rect.left, cy=e.clientY-rect.top;
    const {left,right,top,bottom}=points;
    if(cx<left-12||cx>right+12||cy<top-10||cy>bottom+33)return null;
    return Math.min(rows.length-1,Math.max(0,Math.round((cx-left)/(right-left)*(rows.length-1))));
  }
  function hover(i){if(preview!==i){preview=i;draw();}}
  svg.addEventListener("pointermove",e=>hover(index(e)));
  svg.addEventListener("pointerleave",()=>hover(null));
  svg.addEventListener("click",e=>{
    const i=index(e);if(i==null)return;
    preview=null;
    globalThis.__studio?.session?.edit({op:"set_view",params:{[b.x]:rows[i].x}});
  });
  svg.addEventListener("keydown",e=>{
    if(!rows.length)return;
    if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
      e.preventDefault();
      e.stopPropagation();
      const base=preview??selected;
      const next=Math.min(rows.length-1,Math.max(0,base+(e.key==="ArrowRight"?1:-1)));
      hover(next);
    } else if((e.key==="Enter"||e.key===" ") && preview!=null){
      e.preventDefault();
      e.stopPropagation();
      const next=preview;
      preview=null;
      globalThis.__studio?.session?.edit({op:"set_view",params:{[b.x]:rows[next].x}});
    } else if(e.key==="Escape" && preview!=null){
      e.preventDefault();
      hover(null);
    }
  });
  if (typeof ResizeObserver === "function") new ResizeObserver(draw).observe(svg);
  return {
    engineKind:"C",getRegisteredIds:()=>[b.origin,b.primary,b.secondary],
    getInferredIds:()=>[],getCalloutPos:id=>anchors.get(id)??null,
    setFocus(){},setReveal(){},setCamera(){},resetCamera(){hover(null);},resize:draw,
    setTheme(t){theme=t;draw();},
    inspectVisual:()=>({kind:"curve",samples:rows.length,selected:rows[selected],preview:preview==null?null:rows[preview],...points}),
    update(dt,sim,next){
      const key=JSON.stringify(next);
      if(signature===key){
        if(svg.clientWidth!==lastW||svg.clientHeight!==lastH)draw();
        return;
      }
      signature=key;params=next;preview=null;
      rows=sweep(spec,params);
      selected=Math.min(rows.length-1,Math.max(0,Math.round((params[b.x]-axis.min)/axis.step)));
      draw();
    },
  };
}
