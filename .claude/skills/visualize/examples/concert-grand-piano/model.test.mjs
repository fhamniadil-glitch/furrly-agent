import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, VARIANTS, simModel } from "./model.mjs";

describe("Concert Grand Piano Double-Escapement & Harp Physics Model", () => {
  it("obeys exact 5:1 key-to-hammer leverage, realistic kinetic energy (mJ), and Mersenne A4=440 Hz law", () => {
    const s = simModel({ keyTravelPct: 85, velocityMs: 1.0, sustainPedal: 0 }, "double");
    assert.equal(s.leverageRatio, 5.0);
    assert.equal(s.hammerSpeedMs, 5.0);
    assert.ok(Math.abs(s.strikeEnergyJ - 0.5 * 0.011 * 25) < 1e-4);
    assert.equal(s.strikeEnergyMj, 137.5);
    assert.equal(s.fundamentalHz, 440.0);
    assert.equal(s.harpTensionKn, 184);
    assert.equal(s.harpTensionTons, 18.8);
    assert.equal(s.hammerHeightMm, 47.0);
    assert.equal(s.phase, "strike");
  });

  it("maintains strict monotonic hammer lift (0..85%) and jack escape (0..100%) across BOTH variants with zero reversals or jumps", () => {
    for (const v of Object.keys(VARIANTS)) {
      let prevH = -1;
      let prevEsc = -1;
      for (let kt = 0; kt <= 85; kt++) {
        const s = simModel({ keyTravelPct: kt, velocityMs: 0.75 }, v);
        assert.ok(s.hammerHeightMm >= prevH, `${v} hammerHeightMm reversed at kt=${kt}: ${prevH} -> ${s.hammerHeightMm}`);
        assert.ok(prevH < 0 || s.hammerHeightMm - prevH <= 2.5, `${v} hammerHeightMm jumped at kt=${kt}`);
        assert.ok(s.jackEscapeDeg >= prevEsc, `${v} jackEscapeDeg reversed at kt=${kt}`);
        prevH = s.hammerHeightMm;
        prevEsc = s.jackEscapeDeg;
      }
      for (let kt = 86; kt <= 100; kt++) {
        const s = simModel({ keyTravelPct: kt, velocityMs: 0.75 }, v);
        assert.ok(s.jackEscapeDeg >= prevEsc, `${v} jackEscapeDeg reversed at kt=${kt}`);
        prevEsc = s.jackEscapeDeg;
      }
    }
  });

  it("distinguishes Double-Escapement partial-release retrigger (<=72%, 14/s) from Single-Escapement lockout (<=15%, 6/s)", () => {
    const doubleHalf = simModel({ keyTravelPct: 65, velocityMs: 0.75, partialRelease: true }, "double");
    const singleHalf = simModel({ keyTravelPct: 65, velocityMs: 0.75, partialRelease: true }, "single");

    assert.equal(doubleHalf.hasRepetitionLever, true);
    assert.equal(doubleHalf.retriggerReady, true);
    assert.equal(doubleHalf.jackEscapeDeg, 0);
    assert.equal(doubleHalf.releaseNeededPct, 0);
    assert.equal(doubleHalf.effectiveNotesPerSec, 14);

    assert.equal(singleHalf.hasRepetitionLever, false);
    assert.equal(singleHalf.retriggerReady, false);
    assert.equal(singleHalf.singleLockedOut, true);
    assert.equal(singleHalf.jackEscapeDeg, 26);
    assert.ok(singleHalf.hammerHeightMm < doubleHalf.hammerHeightMm - 15);
    assert.equal(singleHalf.releaseNeededPct, 50);
    assert.equal(singleHalf.effectiveNotesPerSec, 6);

    const singleReset = simModel({ keyTravelPct: 12, velocityMs: 0.75, partialRelease: true }, "single");
    assert.equal(singleReset.retriggerReady, true);
    assert.equal(singleReset.jackEscapeDeg, 0);
    assert.equal(singleReset.releaseNeededPct, 0);
  });

  it("only excites strings upon strike (>=82%) and lifts dampers to extend T60 decay from 0.6s to 8.5s", () => {
    const preStrikeSustain = simModel({ keyTravelPct: 50, velocityMs: 0.8, sustainPedal: 100 }, "double");
    assert.equal(preStrikeSustain.stringVibration, 0);
    assert.equal(preStrikeSustain.damperOpen, true);
    assert.equal(preStrikeSustain.decaySec, 8.5);

    const damped = simModel({ keyTravelPct: 10, velocityMs: 0.75, sustainPedal: 0 }, "double");
    assert.equal(damped.damperOpen, false);
    assert.equal(damped.decaySec, 0.6);

    const caught = simModel({ keyTravelPct: 96, velocityMs: 0.75, sustainPedal: 80 }, "double");
    assert.equal(caught.backcheckEngaged, true);
    assert.equal(caught.hammerHeightMm, 32.0);
    assert.ok(caught.stringVibration > 0.3);
  });

  it("increases strike energy, loudness SPL, and string vibration monotonically with strike velocity", () => {
    const soft = simModel({ keyTravelPct: 86, velocityMs: 0.25 }, "double");
    const loud = simModel({ keyTravelPct: 86, velocityMs: 1.15 }, "double");
    assert.ok(loud.strikeEnergyMj > soft.strikeEnergyMj * 15);
    assert.ok(loud.splDb > soft.splDb + 20);
    assert.ok(loud.stringVibration > soft.stringVibration);
  });

  it("stays finite and well-behaved across extreme slider bounds and NaN inputs", () => {
    for (const v of Object.keys(VARIANTS)) {
      for (const kt of [0, 15, 50, 65, 72, 82, 85, 95, 100]) {
        for (const vel of [0.2, 0.75, 1.2]) {
          const out = simModel({ keyTravelPct: kt, velocityMs: vel, sustainPedal: 50 }, v, 1.25);
          for (const [k, val] of Object.entries(out)) {
            if (typeof val === "number") {
              assert.ok(Number.isFinite(val), `${v} kt=${kt} ${k} must be finite`);
            }
          }
        }
      }
    }
    const nanOut = simModel(
      { keyTravelPct: Number.NaN, velocityMs: Number.POSITIVE_INFINITY, sustainPedal: -50 },
      "unknown",
      Number.NaN,
    );
    assert.equal(nanOut.keyTravelPct, DEFAULTS.keyTravelPct);
    assert.equal(nanOut.variant, "double");
  });
});
