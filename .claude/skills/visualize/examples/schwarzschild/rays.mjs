// Schwarzschild null geodesics. For areal radius r in horizon radii, let
// u = 1/r. At infinity u(0)=0 and u'(0)=1/b for image impact parameter b.
// u'' = 3u²/2 - u. Stop at the horizon or when the ray returns to infinity.
export const WIDTH = 2048, HEIGHT = 640, MAX_B = 16;
export function trace(b, take) {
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
export function rayTable(){
  const data = new Float32Array(WIDTH*HEIGHT);
  for(let i=0;i<WIDTH;i++) {
    let end=0;
    const fate=trace((i+.5)*MAX_B/WIDTH,(j,u)=>{data[j*WIDTH+i]=u;end=j;});
    // Keep captured samples inside the disk cutoff when interpolating.
    if(fate==="captured") for(let j=end+1;j<HEIGHT;j++) data[j*WIDTH+i]=1;
  }
  return data;
}

// Screen coordinates in units of the horizon radius. Positive y points down.
export const gasAnchors = { disk:[4.6,.67], arc:[1.05,-3.77] };
