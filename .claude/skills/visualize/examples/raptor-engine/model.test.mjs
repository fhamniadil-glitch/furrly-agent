import test from "node:test";
import assert from "node:assert/strict";
import { simModel, solveSupersonicMach, VARIANTS } from "./model.mjs";

test("all defaults and variants produce finite, real-world Raptor 2 & RVac numbers", () => {
  const sl = simModel(VARIANTS.sealevel, "sealevel");
  const vac = simModel(VARIANTS.vacuum, "vacuum");

  for (const state of [sl, vac]) {
    for (const [k, v] of Object.entries(state)) {
      if (typeof v === "number") {
        assert.ok(Number.isFinite(v), `Expected finite number for ${k}, got ${v}`);
      }
    }
  }

  // Real Raptor 2 (34:1 SL) & RVac (90:1 Vac) nominal 300 bar specs
  assert.equal(sl.chamberBar, 300);
  assert.ok(sl.ispS >= 325 && sl.ispS <= 345, `SL Isp out of bounds: ${sl.ispS}`);
  assert.ok(sl.thrustKn >= 2200 && sl.thrustKn <= 2400, `SL Thrust out of bounds: ${sl.thrustKn}`);
  assert.ok(sl.exitMach >= 3.8 && sl.exitMach <= 4.4, `SL Exit Mach out of bounds: ${sl.exitMach}`);

  assert.equal(vac.chamberBar, 300);
  assert.ok(vac.ispS >= 370 && vac.ispS <= 390, `Vac Isp out of bounds: ${vac.ispS}`);
  assert.ok(vac.thrustKn >= 2450 && vac.thrustKn <= 2700, `Vac Thrust out of bounds: ${vac.thrustKn}`);
  assert.ok(vac.exitMach > sl.exitMach, "90:1 vacuum bell must accelerate exhaust to higher Mach");
});

test("throttle monotonicity: higher throttle raises chamber pressure, mass flow, thrust, and RPM", () => {
  const low = simModel({ throttlePct: 50, altitudeKm: 0, nozzleAreaRatio: 34 }, "sealevel");
  const high = simModel({ throttlePct: 100, altitudeKm: 0, nozzleAreaRatio: 34 }, "sealevel");

  assert.equal(low.chamberBar, 150);
  assert.equal(high.chamberBar, 300);
  assert.ok(high.thrustKn > low.thrustKn * 1.9);
  assert.ok(high.massFlowKgS > low.massFlowKgS * 1.9);
  assert.ok(high.turbopumpRpm > low.turbopumpRpm);
  assert.ok(high.coreTempK === 3600);
  assert.ok(high.wallTempK === 820);
});

test("altitude physics: climbing to vacuum raises Isp, thrust, and plume spread while softening Mach diamonds", () => {
  const sl = simModel({ throttlePct: 100, altitudeKm: 0, nozzleAreaRatio: 34 }, "sealevel");
  const high = simModel({ throttlePct: 100, altitudeKm: 80, nozzleAreaRatio: 34 }, "sealevel");

  assert.ok(high.ispS > sl.ispS + 15);
  assert.ok(high.thrustKn > sl.thrustKn + 100);
  assert.ok(high.plumeSpread > sl.plumeSpread + 0.5);
  assert.ok(high.machDiamondStrength < sl.machDiamondStrength);
});

test("nozzle expansion trade-off: 90:1 beats 34:1 in vacuum, but 34:1 beats 90:1 at sea level", () => {
  const sl34 = simModel({ throttlePct: 100, altitudeKm: 0, nozzleAreaRatio: 34 }, "sealevel");
  const sl90 = simModel({ throttlePct: 100, altitudeKm: 0, nozzleAreaRatio: 90 }, "vacuum");
  const vac34 = simModel({ throttlePct: 100, altitudeKm: 80, nozzleAreaRatio: 34 }, "sealevel");
  const vac90 = simModel({ throttlePct: 100, altitudeKm: 80, nozzleAreaRatio: 90 }, "vacuum");

  assert.ok(sl34.ispS > sl90.ispS, "Compact 34:1 bell outperforms over-expanded 90:1 bell at sea level");
  assert.ok(vac90.ispS > vac34.ispS, "Large 90:1 bell outperforms 34:1 bell in vacuum");
});

test("conservation of propellant mass flow & NaN/Infinity input resilience", () => {
  const s = simModel({ throttlePct: 100, altitudeKm: 0, nozzleAreaRatio: 34 }, "sealevel");
  assert.ok(Math.abs(s.loxFlowKgS + s.ch4FlowKgS - s.massFlowKgS) <= 0.25);
  assert.ok(Math.abs(s.loxFlowKgS / s.ch4FlowKgS - 3.6) < 0.05);

  const bad = simModel({ throttlePct: "abc", altitudeKm: NaN, nozzleAreaRatio: Infinity }, "sealevel", Infinity);
  for (const [k, v] of Object.entries(bad)) {
    if (typeof v === "number") assert.ok(Number.isFinite(v), `Non-finite ${k}`);
  }
});

test("supersonic Mach solver is monotonic with expansion ratio", () => {
  const m34 = solveSupersonicMach(34);
  const m60 = solveSupersonicMach(60);
  const m90 = solveSupersonicMach(90);
  assert.ok(m34 > 3.5 && m60 > m34 && m90 > m60);
});
