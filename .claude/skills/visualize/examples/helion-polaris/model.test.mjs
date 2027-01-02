import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  B0_T,
  CHALLENGE_CHECK_SRC,
  COIL_ENDRING_HALF_M,
  COIL_SIGMA_M,
  COIL_STACK_HALF_M,
  STEP6_OFFSET_US,
  FRC_SPEED_KMS,
  POLARIS_TEMP_MC,
  VARIANTS,
  compressedTempMC,
  mergeOffsetM,
  reactivityCm3s,
  simModel,
} from "./model.mjs";

const near = (a, b, relTol) => Math.abs(a - b) <= Math.abs(b) * relTol;

describe("Helion Polaris pulsed FRC model", () => {
  it("declares simModel(params, variant, t) with no defaults so the Director animates per frame", () => {
    assert.equal(simModel.length, 3);
  });

  it("matches verified canonical numbers: ~1,000,000 mph per ring, 150 million °C (~13 keV) at 15 T in sync", () => {
    const s = simModel({ compressionFieldT: 15, timingOffsetUs: 0 }, "dt", 0);
    assert.equal(s.frcSpeedKms, FRC_SPEED_KMS);
    assert.equal(s.frcSpeedMph, 1000000);
    assert.equal(s.closingSpeedKms, 894);
    assert.equal(s.peakTempMC, POLARIS_TEMP_MC);
    assert.ok(s.peakTempKeV >= 12.8 && s.peakTempKeV <= 13.0, `keV ${s.peakTempKeV}`);
    assert.equal(s.mergeOffsetCm, 0);
    assert.equal(s.inSync, true);
    assert.equal(s.fusionRelPct, 100);
    assert.equal(s.chargedSharePct, 20);
    assert.equal(s.bankMJ, 50);
    assert.equal(s.circuitReturnPct, 95);
  });

  it("reproduces Bosch–Hale reactivities against NRL Plasma Formulary reference values", () => {
    // D-T: 10 keV 1.1e-16, 20 keV 4.2e-16, 50 keV 8.7e-16 cm^3/s
    assert.ok(near(reactivityCm3s("dt", 10), 1.136e-16, 0.03));
    assert.ok(near(reactivityCm3s("dt", 20), 4.2e-16, 0.05));
    assert.ok(near(reactivityCm3s("dt", 50), 8.7e-16, 0.05));
    // D-3He: 10 keV 2.3e-19, 50 keV 5.4e-17, 100 keV 1.6e-16 cm^3/s
    assert.ok(near(reactivityCm3s("dhe3", 10), 2.3e-19, 0.1));
    assert.ok(near(reactivityCm3s("dhe3", 50), 5.4e-17, 0.06));
    assert.ok(near(reactivityCm3s("dhe3", 100), 1.6e-16, 0.08));
    // At Polaris temperatures D-T reacts hundreds of times faster than D-He3
    assert.ok(reactivityCm3s("dt", 13) / reactivityCm3s("dhe3", 13) > 200);
  });

  it("adiabatic FRC compression follows T ∝ B^(4/5) from a 15 million °C merged start", () => {
    assert.ok(Math.abs(compressedTempMC(B0_T) - 15) < 1e-9);
    assert.ok(Math.abs(compressedTempMC(15) - 150) < 1e-6);
    const ratio = compressedTempMC(20) / compressedTempMC(10);
    assert.ok(Math.abs(ratio - Math.pow(2, 0.8)) < 1e-9);
    assert.ok(B0_T > 0.8 && B0_T < 0.9);
  });

  it("merge point shifts by exactly v·Δt/2 toward the late ring's side (22 cm per µs)", () => {
    assert.ok(Math.abs(mergeOffsetM(1) - 0.2235) < 1e-9);
    const late = simModel({ timingOffsetUs: 4 }, "dt", 0);
    const early = simModel({ timingOffsetUs: -4 }, "dt", 0);
    assert.equal(late.mergeOffsetCm, 89);
    assert.equal(early.mergeOffsetCm, -89);
    assert.equal(late.fusionRelPct, early.fusionRelPct);
    // rounding is symmetric: ±Δt always mirror exactly
    for (const dt of [0.1, 0.5, 1.3, 2.7, 5.5, 8, 10]) {
      const a = simModel({ timingOffsetUs: dt }, "dt", 0).mergeOffsetCm;
      const b = simModel({ timingOffsetUs: -dt }, "dt", 0).mergeOffsetCm;
      assert.equal(a, -b, `±${dt} µs: ${a} vs ${b}`);
    }
    assert.equal(simModel({ timingOffsetUs: 10 }, "dt", 0).mergeOffsetCm, 224);
    assert.equal(simModel({ timingOffsetUs: -10 }, "dt", 0).mergeOffsetCm, -224);
  });

  it("coupling width matches the drawn compression-coil stack (half field at its edge)", () => {
    const edge = Math.exp(-0.5 * Math.pow(COIL_STACK_HALF_M / COIL_SIGMA_M, 2));
    assert.ok(edge > 0.4 && edge < 0.6, `coupling at the coil-stack edge ${edge}`);
    const ring = Math.exp(-0.5 * Math.pow(COIL_ENDRING_HALF_M / COIL_SIGMA_M, 2));
    assert.ok(ring > 0.25 && ring < 0.4, `coupling at the end rings ${ring}`);
  });

  it("mistiming monotonically cuts coupling, peak temperature and fusion; step 6 (8 µs) is a clean miss", () => {
    let prev = simModel({ timingOffsetUs: 0 }, "dt", 0);
    for (const dt of [0.5, 1, 2, 3, 4, 6, 8, 10]) {
      const s = simModel({ timingOffsetUs: dt }, "dt", 0);
      assert.ok(s.couplingPct <= prev.couplingPct, `coupling at ${dt}`);
      assert.ok(s.peakTempMC <= prev.peakTempMC, `temp at ${dt}`);
      assert.ok(s.fusionRelPct <= prev.fusionRelPct, `fusion at ${dt}`);
      prev = s;
    }
    const two = simModel({ timingOffsetUs: 2 }, "dt", 0);
    assert.ok(two.fusionRelPct > 40 && two.fusionRelPct < 70, `2 µs keeps about half: ${two.fusionRelPct}`);
    const miss = simModel({ timingOffsetUs: STEP6_OFFSET_US }, "dt", 0);
    assert.equal(STEP6_OFFSET_US, 8);
    assert.equal(miss.mergeOffsetCm, 179);
    assert.ok(miss.mergeOffsetCm / 100 > COIL_ENDRING_HALF_M, "merge point lies beyond the drawn coils");
    assert.equal(miss.inSync, false);
    assert.ok(miss.couplingPct <= 5, `coupling ${miss.couplingPct}`);
    assert.ok(miss.peakTempMC < 25, `barely heats: ${miss.peakTempMC}`);
    assert.ok(miss.fusionRelPct < 0.1, `nothing fuses: ${miss.fusionRelPct}`);
    // within ±0.2 µs counts as dead-centre (merge within 5 cm)
    assert.equal(simModel({ timingOffsetUs: 0.2 }, "dt", 0).inSync, true);
    assert.equal(simModel({ timingOffsetUs: -0.2 }, "dt", 0).inSync, true);
    assert.equal(simModel({ timingOffsetUs: 0.3 }, "dt", 0).inSync, false);
  });

  it("step 6 challenge contract: verified only when the rings merge dead centre AND D-T fusion is back", () => {
    const check = (0, eval)(CHALLENGE_CHECK_SRC);
    const at = (p, v = "dt") => simModel({ compressionFieldT: 15, ...p }, v, 0);
    // arrival state is not already verified
    assert.equal(check(at({ timingOffsetUs: STEP6_OFFSET_US })), false);
    // the prompt's instruction (0 µs, D-T, 15 T) verifies, and so does anything within ±0.2 µs
    assert.equal(check(at({ timingOffsetUs: 0 })), true);
    assert.equal(check(at({ timingOffsetUs: 0.2 })), true);
    assert.equal(check(at({ timingOffsetUs: -0.2 })), true);
    // in sync but no fusion squeeze: weak pinch or D-He3 at Polaris conditions does NOT verify
    assert.equal(check(at({ timingOffsetUs: 0, compressionFieldT: 5 })), false);
    assert.equal(check(at({ timingOffsetUs: 0 }, "dhe3")), false);
    assert.equal(check(at({ timingOffsetUs: 0, compressionFieldT: 20 }, "dhe3")), false);
    // close but off-centre does not verify
    assert.equal(check(at({ timingOffsetUs: 1 })), false);
    // whenever it verifies, the promised push-back is real (return current well above the circuit baseline)
    for (const B of [12, 13, 15, 20]) {
      for (const dt of [-0.2, 0, 0.2]) {
        const s = at({ timingOffsetUs: dt, compressionFieldT: B });
        if (check(s)) {
          assert.ok(s.pushBackRelPct >= 50, `push-back ${s.pushBackRelPct}`);
          const back = simModel({ timingOffsetUs: dt, compressionFieldT: B, holdS: 0, phaseStart: 0.72 }, "dt", 0);
          assert.ok(back.returnCurrent > 0.6, `return current ${back.returnCurrent}`);
        }
      }
    }
  });

  it("stronger compression field raises temperature and fusion; D-He3 needs far hotter plasma", () => {
    const lo = simModel({ compressionFieldT: 10 }, "dt", 0);
    const hi = simModel({ compressionFieldT: 20 }, "dt", 0);
    assert.ok(hi.peakTempMC > lo.peakTempMC);
    assert.ok(hi.fusionRelPct > lo.fusionRelPct);
    const he = simModel({ compressionFieldT: 15 }, "dhe3", 0);
    assert.equal(he.peakTempMC, 150);
    assert.ok(he.fusionRelPct < 1, `D-He3 at 150 M°C burns slowly: ${he.fusionRelPct}`);
    assert.equal(he.chargedSharePct, 95);
    // per unit of fusion energy, D-He3 pushes ~4.75x harder on the field
    assert.ok(he.pushBackRelPct > he.fusionRelPct * 4);
  });

  it("variants share defaults but differ in fuel; every output is finite for hostile inputs", () => {
    assert.deepEqual(VARIANTS.dt.defaults, VARIANTS.dhe3.defaults);
    const a = simModel(VARIANTS.dt.defaults, "dt", 0);
    const b = simModel(VARIANTS.dhe3.defaults, "dhe3", 0);
    assert.notEqual(a.fusionRelPct, b.fusionRelPct);
    const cases = [
      [undefined, undefined, undefined],
      [{}, "nope", NaN],
      [{ timingOffsetUs: "abc", compressionFieldT: Infinity, phaseStart: -3, holdS: "x" }, "dt", Infinity],
      [{ timingOffsetUs: 99, compressionFieldT: -5 }, "dhe3", 1e9],
    ];
    for (const [p, v, t] of cases) {
      const s = simModel(p, v, t);
      for (const [k, val] of Object.entries(s)) {
        if (typeof val === "number") assert.ok(Number.isFinite(val), `${k} = ${val}`);
      }
    }
  });

  it("animation replay: rings start at the formation ends, meet at the merge point, then flash and return current", () => {
    const base = { timingOffsetUs: 0, holdS: 0 };
    const form = simModel({ ...base, phaseStart: 0.02 }, "dt", 0);
    assert.equal(form.stage, "formation");
    assert.ok(form.westX < -7.9 && form.eastX > 7.9);
    const fly = simModel({ ...base, phaseStart: 0.3 }, "dt", 0);
    assert.equal(fly.stage, "acceleration");
    assert.ok(fly.westX > -8 && fly.westX < 0 && Math.abs(fly.westX + fly.eastX) < 1e-6);
    const burn = simModel({ ...base, phaseStart: 0.61 }, "dt", 0);
    assert.equal(burn.stage, "fusion");
    assert.ok(burn.flash > 0.5);
    assert.ok(burn.neutronBurst > 0.5);
    const back = simModel({ ...base, phaseStart: 0.72 }, "dt", 0);
    assert.equal(back.stage, "recovery");
    assert.ok(back.returnCurrent > 0.5);
    // A mistimed shot merges off-centre, never flashes, and returns only the circuit baseline.
    const missBurn = simModel({ timingOffsetUs: 8, holdS: 0, phaseStart: 0.66 }, "dt", 0);
    assert.ok(Math.abs(missBurn.mergedX - 1.788) < 1e-3, "ring drawn at the 179 cm merge point");
    assert.ok(missBurn.flash < 0.05);
    // the step 6 hold frame shows the merged ring exactly where telemetry says
    const hold = simModel({ timingOffsetUs: 8, holdS: 7, phaseStart: 0.57 }, "dt", 0);
    assert.equal(hold.merged, true);
    assert.equal(Math.round(hold.eastX * 100), hold.mergeOffsetCm);
    const missBack = simModel({ timingOffsetUs: 8, holdS: 0, phaseStart: 0.8 }, "dt", 0);
    assert.ok(missBack.returnCurrent <= 0.31);
  });

  it("holds the step's opening beat, then replays the pulse continuously from it", () => {
    const p = { phaseStart: 0.53, holdS: 1.2 };
    assert.equal(simModel(p, "dt", 0).phase, 0.53);
    assert.equal(simModel(p, "dt", 1.0).phase, 0.53);
    assert.ok(simModel(p, "dt", 2.0).phase > 0.53);
    const later = simModel(p, "dt", 1.2 + 8 * 0.6).phase;
    assert.ok(later >= 0 && later < 0.2, `wraps to the next pulse: ${later}`);
    // a step window loops only its own beat of the pulse
    const w = { phaseStart: 0.24, holdS: 7, loopFrom: 0.1, loopTo: 0.42, loopS: 4 };
    for (const tt of [0, 6.9, 7.5, 9, 11, 13.9, 25]) {
      const ph = simModel(w, "dt", tt).phase;
      assert.ok(ph >= 0.1 && ph < 0.42, `t=${tt} phase ${ph} stays in window`);
    }
  });
});
