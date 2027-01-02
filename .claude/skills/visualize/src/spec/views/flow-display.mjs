import { waitCurve } from "./flow-model.mjs";

// The sample and the long-run expectation use deliberately distinct labels.
// The point consumes Studio's exact readout. The curve varies λ at fixed μ.
export function mountPlot(canvas, slots, slowdown) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 680 108");
  svg.setAttribute("role", "img");
  svg.setAttribute("data-flow-plot", "");
  svg.setAttribute("data-plot", "");
  svg.style.cssText = "position:absolute;left:50%;top:59.5%;transform:translateX(-50%);width:min(82%,90vh,720px);pointer-events:none;font:13px var(--sans);color:var(--ink);overflow:visible";
  function mark(tag, attrs, label) {
    const node = document.createElementNS(svg.namespaceURI,tag);
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
    if (label) node.textContent=label;
    svg.append(node);
    return node;
  }
  const text = (x, y, caption, attrs={}) => mark("text",{x,y,fill:"currentColor",...attrs},caption);
  const rule = (x1,y1,x2,y2,opacity) => mark("line",{x1,y1,x2,y2,opacity,stroke:"currentColor"});
  const mono = {"font-size":12,"font-family":"var(--mono)"};
  const head = {"font-size":14,"font-weight":700};
  text(2,16,"FIFO sample",head);
  const speed=text(118,16,"",{opacity:0.76,...mono});
  mark("circle",{cx:7,cy:42,r:5,fill:"#7358ea"});
  const waiting=text(21,50,"",{"font-size":23,"font-weight":700});
  const lamp=mark("circle",{cx:7,cy:68,r:4});
  const server=text(21,72,"");
  mark("circle",{cx:140,cy:68,r:4,fill:"#00a688"});
  const served=text(153,72,"");
  const windowed=text(2,94,"",{opacity:0.78});
  rule(273,4,273,94,0.2);
  text(302,16,"M/M/1 mean queue wait (ms)",head);
  const readout=text(679,16,"",{"text-anchor":"end",...head});
  const left=353, top=30, width=319, height=53, bottom=top+height;
  const axis=text(left-8,top+4,"",{...mono,"text-anchor":"end"});
  text(left-8,bottom+3,"0",{...mono,"text-anchor":"end"});
  for (const y of [top,bottom]) rule(left,y,left+width,y,0.17);
  rule(left+width,top,left+width,bottom,0.3).setAttribute("stroke-dasharray","3 3");
  text(left,103,"0%",mono);
  text(left+width/2,103,"Offered load",{...mono,"text-anchor":"middle"});
  text(left+width,103,"100%",{...mono,"text-anchor":"end"});
  const curve=mark("path",{fill:"none","stroke-width":2.5});
  const marker=mark("line",{y2:bottom,"stroke-width":1.5});
  const dot=mark("circle",{r:4.6,stroke:"var(--ink)","stroke-width":1.2});
  canvas.parentElement.append(svg);
  let rateKey, sampleKey;
  return function update({capacity,rho,overloaded,sampleScale,waitMs,waiting:count,busy,completed},dark) {
    const key=[capacity,rho,waitMs,sampleScale,dark].join("/");
    if (key!==rateKey) {
      rateKey=key;
      speed.textContent=sampleScale?slowdown+"× slower":"Still frame";
      const color=dark?"#a99bff":"#5744bc";
      const alert=dark?"#ffa174":"#a73a10";
      const max=waitMs>200?Math.ceil(waitMs/100)*100:200;
      axis.textContent=String(max);
      const x=left+width*Math.min(1,rho);
      const y=overloaded?top:bottom-height*waitMs/max;
      readout.textContent=overloaded?"No steady mean":waitMs+" ms";
      readout.setAttribute("fill",overloaded?alert:color);
      curve.setAttribute("stroke",color);
      curve.setAttribute("d",waitCurve(capacity,max).map(({rho,waitMs},i)=>
        (i?"L":"M")+(left+width*rho)+","+(bottom-height*waitMs/max)).join(""));
      marker.setAttribute("x1",x);
      marker.setAttribute("x2",x);
      marker.setAttribute("y1",y);
      marker.setAttribute("stroke",overloaded?alert:color);
      dot.setAttribute("cx",x);
      dot.setAttribute("cy",y);
      dot.setAttribute("fill",color);
      dot.setAttribute("visibility",overloaded?"hidden":"visible");
      svg.setAttribute("aria-label","Illustrative single-server FIFO sample, "+speed.textContent+
        ". M/M/1 mean queue wait by offered load: "+readout.textContent+
        " at "+Math.round(rho*1000)/10+"%.");
    }
    const newSample=[count,busy,completed].join("/");
    if(newSample===sampleKey) return;
    sampleKey=newSample;
    waiting.textContent=count+" waiting";
    lamp.setAttribute("fill",busy?"#f26322":"#868694");
    server.textContent=busy?"Worker busy":"Worker idle";
    served.textContent=completed+" served";
    windowed.textContent=count>slots?"Showing first "+slots+" · "+(count-slots)+" more":"Illustrative trace · one worker";
  };
}
