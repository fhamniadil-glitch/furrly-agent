import {test} from "node:test";
import assert from "node:assert/strict";
import {simModel} from "./model.mjs";
import {trace,HEIGHT,gasAnchors} from "./rays.mjs";
import {benchmarkCases,runBenchmarks} from "../../scripts/lib/benchmarks.mjs";

test("horizon size matches the reference table and 2GM/c² within coefficient precision",()=>{
  assert.equal(runBenchmarks(benchmarkCases("schwarzschild"),[{}],simModel),30);
  for(let mass=5;mass<=50;mass+=5){
    const expected=2*6.67430e-11*mass*1.98847e30/299792458**2/1000;
    assert.ok(Math.abs(simModel({mass}).radiusKm/expected-1)<0.002);
  }
});
test("ray solver separates capture and escape around the analytic critical impact parameter",()=>{
  const bc=3*Math.sqrt(3)/2;
  assert.equal(trace(bc-.05,()=>{}),"captured");
  assert.equal(trace(bc+.15,()=>{}),"escaped");
  let maximum=0;
  trace(4,(i,u)=>maximum=Math.max(u,maximum));
  assert.ok(Math.abs(maximum**2*(1-maximum)-1/16)<1e-5);
});

test("gas and lensed arc labels stay on the disk for every supported angle",()=>{
  for(const [x,y] of Object.values(gasAnchors)) for(let degrees=5; degrees<=85; degrees++){
    const b=Math.hypot(x,y), tilt=degrees*Math.PI/180;
    const crossing=Math.atan2(Math.sin(tilt),y*Math.cos(tilt)/b);
    const index=Math.round(crossing*(HEIGHT-1)/(2*Math.PI));
    let radius;
    trace(b,(j,u)=>{if (j===index) radius=1/u;});
    assert.ok(radius>3.15 && radius<10, "miss at "+degrees+" degrees");
  }
});
