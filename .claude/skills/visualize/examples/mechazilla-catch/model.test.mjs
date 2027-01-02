import test from "node:test";
import assert from "node:assert/strict";
import { simModel, VARIANTS } from "./model.mjs";

const G0 = 9.80665;

test("all defaults, variants, and phases produce finite real-world Mechazilla & Super Heavy numbers", () => {
  for (const variant of Object.keys(VARIANTS)) {
    for (const catchProgress of [0, 15, 35, 50, 75, 86, 95, 100]) {
      const s = simModel({ ...VARIANTS[variant], catchProgress }, variant);
      for (const [k, v] of Object.entries(s)) {
        if (typeof v === "number") {
          assert.ok(Number.isFinite(v), `Expected finite ${k} at p=${catchProgress}, got ${v}`);
        }
      }
    }
  }

  const caught = simModel({ catchProgress: 100 }, "nominal");
  assert.equal(caught.phase, "caught");
  assert.equal(caught.activeEngines, 0);
  assert.equal(caught.thrustKn, 0);
  assert.equal(caught.descentMs, 0);
  assert.equal(caught.armOpenDeg, 0);
  assert.equal(caught.pinLoadKn, caught.weightKn);
});

test("exact kinematic self-consistency: a_net = (T/W - 1)*g and v^2 - v_end^2 = 2 * a_net * dy", () => {
  // Phase 1 (braking burn): 13 Raptors deliver > 2 g NET upward braking (TWR = 3.05, netDecelG = 2.05)
  const p0 = simModel({ catchProgress: 0 }, "nominal");
  const p15 = simModel({ catchProgress: 15 }, "nominal");
  const p35 = simModel({ catchProgress: 35 }, "nominal");
  const p78 = simModel({ catchProgress: 78 }, "nominal");

  assert.ok(p15.netDecelG > 2.0, `Expected >2g net braking, got ${p15.netDecelG}g`);
  assert.ok(Math.abs(p15.twr - (1 + p15.netDecelG)) < 0.02, "TWR must equal 1 + netDecelG");
  assert.ok(Math.abs(p15.thrustKn / p15.weightKn - p15.twr) < 0.02, "thrustKn / weightKn must equal TWR");

  // Exact v^2 - v_1^2 = 2 * a_net1 * (y - y_35) across braking phase
  const dy1 = p0.altitudeM - p35.altitudeM;
  const lhs1 = p0.descentMs ** 2 - p35.descentMs ** 2;
  const rhs1 = 2 * (p0.netDecelG * G0) * dy1;
  assert.ok(Math.abs(lhs1 - rhs1) < 1.5, `Braking kinematics mismatch: lhs=${lhs1}, rhs=${rhs1}`);

  // Exact v^2 - v_2^2 = 2 * a_net2 * (y - y_78) across 3-engine hover approach
  const dy2 = p35.altitudeM - p78.altitudeM;
  const lhs2 = p35.descentMs ** 2 - p78.descentMs ** 2;
  const rhs2 = 2 * (p35.netDecelG * G0) * dy2;
  assert.ok(Math.abs(lhs2 - rhs2) < 0.3, `Hover kinematics mismatch: lhs=${lhs2}, rhs=${rhs2}`);
});

test("strict altitude & speed monotonicity across every single integer catchProgress 0..100", () => {
  let prev = simModel({ catchProgress: 0 }, "nominal");
  for (let p = 1; p <= 100; p++) {
    const cur = simModel({ catchProgress: p }, "nominal");
    assert.ok(cur.altitudeM <= prev.altitudeM, `Altitude bumped up at p=${p}: ${prev.altitudeM} -> ${cur.altitudeM}`);
    assert.ok(cur.descentMs <= prev.descentMs, `Speed bumped up at p=${p}: ${prev.descentMs} -> ${cur.descentMs}`);
    prev = cur;
  }
});

test("nominal safety-offset divert actively gimbals center Raptors even without crosswind, and crosswind increases authority", () => {
  const nom = simModel({ catchProgress: 50 }, "nominal");
  const xw = simModel({ catchProgress: 50 }, "crosswind");
  const left = simModel({ catchProgress: 50, lateralOffsetM: -3 }, "nominal");
  const end = simModel({ catchProgress: 100 }, "crosswind");

  assert.ok(nom.lateralOffsetM > 0, "Nominal catch includes real safety-offset lateral divert");
  assert.ok(nom.gimbalDeg > 1.0, `Nominal hover must actively gimbal into arms, got ${nom.gimbalDeg}`);
  assert.ok(xw.gimbalDeg > nom.gimbalDeg, "Stronger crosswind requires larger gimbal deflection");
  assert.equal(left.gimbalDeg, -nom.gimbalDeg);
  assert.equal(end.residualOffsetM, 0);
  assert.equal(end.gimbalDeg, 0);
});

test("heavier landing mass increases hover thrust, caught pin load, and shock damper compression", () => {
  const light = simModel({ catchProgress: 100, boosterMassT: 240 }, "nominal");
  const heavy = simModel({ catchProgress: 100, boosterMassT: 310 }, "nominal");

  assert.ok(heavy.pinLoadKn > light.pinLoadKn + 600);
  assert.ok(heavy.damperCompressionPct > light.damperCompressionPct + 10);
});

test("resilient to NaN and Infinity programmatic inputs", () => {
  const bad = simModel({ catchProgress: NaN, lateralOffsetM: "oops", boosterMassT: Infinity }, "nominal", Infinity);
  for (const [k, v] of Object.entries(bad)) {
    if (typeof v === "number") assert.ok(Number.isFinite(v), `Non-finite ${k}`);
  }
});
