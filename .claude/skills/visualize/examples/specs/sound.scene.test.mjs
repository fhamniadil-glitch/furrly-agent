import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateModelEquations } from "../../src/spec/expr.mjs";
import { buildLane } from "./sound.scene.mjs";

const { model, parameters } = JSON.parse(readFileSync(new URL("./sound.spec.json", import.meta.url), "utf8"));
const defaults = Object.fromEntries(parameters.map(p => [p.id, p.default])), SLOW = 200, FRAME = 1 / 60;
const lanes = { air: buildLane(0x9db4cc, 0x1f4fc4, 0xeef2f6, 0.4), water: buildLane(0x7cc4cf, 0x0b6f8c, 0xeaf6f7, 1.8) };
const grains = Object.fromEntries(Object.entries(lanes).map(([id, { air }]) => [id, { at: air.mesh.instanceMatrix.array, home: air.mesh.instanceMatrix.array.slice() }]));

/** Plays one full wave as drawn, once the wave fills the lane. Gives the reach of the cone and of the medium, and the worst gap and overlap where they touch. */
function play(id, { pitchHz, loudnessDb, tempC }) {
  const said = evaluateModelEquations(model.equations, { ...defaults, pitchHz, loudnessDb, tempC }, model.constants), lane = lanes[id], { at, home } = grains[id];
  const drive = { frequency: pitchHz / SLOW, speed: (id === "air" ? said.airSpeed : said.waterSpeedNow) / SLOW, airSpeed: said.airSpeed / SLOW, push: 0.3 + (0.6 * (loudnessDb - 40)) / 50, distance: 2, present: 1 };
  const seen = { cone: 0, moved: 0, gap: 0, through: 0 }, wave = SLOW / pitchHz;
  // The first layer of balls, in front of the cone.
  const touching = []; for (let k = 0; k < home.length; k += 16) if (home[k + 12] < 0.12 && Math.hypot(home[k + 13], home[k + 14]) < 0.84) touching.push(k);
  lane.update(4, drive);
  for (let t = 0; t < wave; t += FRAME) {
    lane.update(FRAME, drive);
    const cone = lane.speaker.cone.position.x, ahead = touching.map(k => at[k + 12] - cone);
    seen.cone = Math.max(seen.cone, Math.abs(cone));
    seen.gap = Math.max(seen.gap, Math.min(...ahead)); seen.through = Math.max(seen.through, -Math.min(...ahead));
    for (let k = 0; k < home.length; k += 16) if (at[k]) seen.moved = Math.max(seen.moved, Math.abs(at[k + 12] - home[k + 12]));
  }
  return seen;
}
const pitches = [110, 220, 440, 880], levels = [40, 60, 90];

test("the air and the water stay against the cone, with no gap and no balls through it", () => {
  for (const id of ["air", "water"]) for (const pitchHz of pitches) for (const loudnessDb of levels) for (const tempC of [20, 40]) {
    const { cone, gap, through } = play(id, { pitchHz, loudnessDb, tempC }), at = JSON.stringify({ id, pitchHz, loudnessDb, tempC, cone, gap, through });
    assert.ok(cone > 0.03 && cone <= 0.1301, `the cone moves, and stays inside the speaker ${at}`);
    assert.ok(gap < 0.04, `a gap opens ${at}`);
    assert.ok(through < 0.023, `balls pass the front of the cone ${at}`);
  }
});

test("water never moves further than the air beside it", () => {
  for (const pitchHz of pitches) for (const loudnessDb of levels) {
    const air = play("air", { pitchHz, loudnessDb, tempC: 20 }).moved, water = play("water", { pitchHz, loudnessDb, tempC: 20 }).moved;
    assert.ok(water <= air * 1.05, JSON.stringify({ pitchHz, loudnessDb, air, water }));
  }
});

test("a louder sound moves the air further at every pitch", () => {
  for (const pitchHz of pitches) {
    const moved = levels.map(loudnessDb => play("air", { pitchHz, loudnessDb, tempC: 20 }).moved);
    assert.ok(moved[1] > moved[0] * 1.2 && moved[2] > moved[1] * 1.2, `${pitchHz} Hz: ${moved}`);
  }
});
