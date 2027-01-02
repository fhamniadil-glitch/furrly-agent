import test from "node:test";
import assert from "node:assert/strict";
import { createQueueTrace, waitCurve } from "./flow-model.mjs";

test("FIFO event order is deterministic and independent of frame cadence", () => {
  const fast = createQueueTrace(95, 100);
  const slow = createQueueTrace(95, 100);
  let state;
  for (let i=0; i<128; i++) {
    state=fast(1/128);
    assert.equal(state.arrived-state.completed, state.waiting+Number(state.busy));
    assert.ok(state.waiting===0 || state.busy);
    assert.ok(state.nextArrival>state.elapsed);
  }
  assert.deepEqual(state,slow(1));
});

test("the analytical curve approaches its ceiling before capacity and agrees with known M/M/1 points", () => {
  // With µ = 100 and a chart ceiling of 90 ms the last point is λ = 90.
  const curve = waitCurve(100,90);
  assert.deepEqual(curve[0],{rho:0,waitMs:0});
  assert.ok(Math.abs(curve.at(-1).rho-0.9)<1e-12);
  assert.ok(Math.abs(curve.at(-1).waitMs-90)<1e-10);
  for (const [index,point] of curve.entries()) {
    assert.ok(point.rho<1);
    if (index) assert.ok(curve[index-1].waitMs<point.waitMs);
  }
  const midpoint=waitCurve(100,20)[40];
  assert.ok(Math.abs(midpoint.waitMs-5)<1e-12);
});

test("a long-run sample of the 60/100 queue agrees with a 15 ms mean wait within sampling tolerance", () => {
  const advance = createQueueTrace(60,100);
  let timeWaiting=0, sample;
  for (let i=0; i<100000; i++) {
    sample=advance(0.01);
    timeWaiting+=sample.waiting*0.01;
  }
  const meanMilliseconds=1000*timeWaiting/sample.arrived;
  assert.ok(Math.abs(meanMilliseconds-15)<1);
});

test("a single-server trace preserves the entire backlog beyond the displayed slots", () => {
  const advance=createQueueTrace(120,20);
  let sample;
  for (let i=0; i<20; i++) sample=advance(1);
  assert.ok(sample.waiting>1500);
  assert.equal(sample.waiting+sample.completed+1,sample.arrived);
  assert.equal(createQueueTrace(100,100)(1).elapsed,1);
});

test("the event loop rejects invalid rates and unbounded advances", () => {
  for (const bad of [NaN,0,-1,Infinity,121]) {
    assert.throws(()=>createQueueTrace(bad,100),RangeError);
    assert.throws(()=>createQueueTrace(100,bad),RangeError);
  }
  assert.throws(()=>createQueueTrace(60,100)(Infinity),RangeError);
});
