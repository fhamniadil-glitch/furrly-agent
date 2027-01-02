import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS, VARIANTS, simModel } from "./model.mjs";

test("defaults and both real N1 thread layouts always carry 1,024 total sensors", () => {
  const g1 = simModel(DEFAULTS, "gen1");
  const g2 = simModel(DEFAULTS, "gen2");

  assert.equal(VARIANTS.gen1.threadCount * VARIANTS.gen1.sensorsPerThread, 1024);
  assert.equal(VARIANTS.gen2.threadCount * VARIANTS.gen2.sensorsPerThread, 1024);
  assert.equal(g1.totalSensors, 1024);
  assert.equal(g2.totalSensors, 1024);
  assert.equal(g1.threadCount, 64);
  assert.equal(g2.threadCount, 128);
  assert.equal(g1.coinDiameterMm, 23.5);
  assert.equal(g1.coinThicknessMm, 8.0);
});

test("increasing thought intent monotonically raises firing rate, clarity, and cursor speed while shortening response time", () => {
  const idle = simModel({ thoughtPct: 0, chargingPct: 0 }, "gen1");
  const mid = simModel({ thoughtPct: 50, chargingPct: 0 }, "gen1");
  const peak = simModel({ thoughtPct: 100, chargingPct: 0 }, "gen1");

  assert.equal(idle.cursorSpeedCmS, 0);
  assert.ok(idle.signalRateHz < mid.signalRateHz && mid.signalRateHz < peak.signalRateHz);
  assert.ok(idle.signalClarityPct < mid.signalClarityPct && mid.signalClarityPct < peak.signalClarityPct);
  assert.ok(idle.responseMs > mid.responseMs && mid.responseMs > peak.responseMs);
  assert.ok(mid.cursorSpeedCmS > 0 && peak.cursorSpeedCmS > mid.cursorSpeedCmS);
});

test("128-thread Gen 2 layout improves signal clarity and response time over 64-thread Gen 1", () => {
  const g1 = simModel({ thoughtPct: 85, chargingPct: 0 }, "gen1");
  const g2 = simModel({ thoughtPct: 85, chargingPct: 0 }, "gen2");

  assert.ok(g2.signalClarityPct > g1.signalClarityPct);
  assert.ok(g2.signalClarityPct >= 90);
  assert.ok(g2.responseMs < g1.responseMs);
  assert.ok(g2.threadWidthUm < g1.threadWidthUm);
});

test("wireless charging stays within medical thermal safety limit (< 2.0 C) and updates HUD cleanly", () => {
  const off = simModel({ thoughtPct: 70, chargingPct: 0 }, "gen1");
  const on = simModel({ thoughtPct: 100, chargingPct: 100 }, "gen1");

  assert.equal(off.isCharging, false);
  assert.equal(off.chargePowerMw, 0);
  assert.equal(off.hud[3].label, "BATTERY");

  assert.equal(on.isCharging, true);
  assert.ok(on.chargePowerMw > 300);
  assert.ok(on.chipTempRiseC < 1.5, "Must stay safely below +2.0 C thermal limit");
  assert.equal(on.hud[3].label, "CHARGING");
});

test("invalid and out-of-range inputs clamp cleanly without NaN", () => {
  const s = simModel({ thoughtPct: "oops", chargingPct: 999, cutawayPct: -40 }, "unknown", NaN);
  assert.equal(s.variant, "gen1");
  assert.equal(s.thoughtPct, DEFAULTS.thoughtPct);
  assert.equal(s.chargingPct, 100);
  assert.equal(s.cutawayPct, 0);
  assert.ok(Number.isFinite(s.signalRateHz));
  assert.ok(Number.isFinite(s.responseMs));
  assert.ok(Number.isFinite(s.chipTempRiseC));
});
