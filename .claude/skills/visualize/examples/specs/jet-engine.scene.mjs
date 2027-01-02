// The turbofan cutaway, with a turboprop that rolls in beside it. Facts, steps and model live in the spec.
import * as THREE from "three";
import { airVolume, bladeRing, combustorRing, cutawayCylinder, gear, jetPlume, shaft } from "../../src/studio/engine-a.ts";
import { mount as mountTurbofan } from "../turbofan-studio/scene.mjs";

// One scale for both engines: the 1.3 m fan is 3.12 units wide.
const UNITS_PER_METRE = 3.12 / 1.3;
const PROPELLER_RADIUS = (3.9 / 2) * UNITS_PER_METRE;
const OPEN = 140;

const addition = {
  cameras: { versus: { position: [-2.3, 4.6, 15], target: [3.1, 0.1, 0], zoom: 0.5 } },
  build(stage, { own, floor }) {
    const group = (name) => { const g = new THREE.Group(); g.name = "part_" + name; return g; };
    const shell = (parent, opts) => parent.add(cutawayCylinder({ openDeg: OPEN, roughness: 0.6, metalness: 0.14, segments: 80, edgeThresholdDeg: 26, ...opts }));

    const propeller = group("propeller");
    const blades = bladeRing({ x: 0, rHub: 0.62, rTip: PROPELLER_RADIUS, blades: 6, chord: 0.74, thick: 0.1, twistDeg: 40, pitchDeg: 58, noseLen: 1.15, hubLength: 0.7, tone: "clayLight", hubTone: "graphite" });
    propeller.add(blades);

    const gearbox = group("gearbox");
    const wheel = gear({ teeth: 48, module: 0.026, thickness: 0.24, boreR: 0.1, axis: "x", tone: "clayMid" });
    wheel.position.x = 0.85;
    const pinion = gear({ teeth: 14, module: 0.026, thickness: 0.3, boreR: 0.05, axis: "x", tone: "clayLight" });
    pinion.position.set(0.85, 0.806 * Math.SQRT1_2, 0.806 * Math.SQRT1_2);
    gearbox.add(wheel, pinion, shaft({ x0: 0.3, length: 0.7, r: 0.12, tone: "graphite", collars: 1 }));

    const core = group("prop_core");
    shell(core, { x0: 0.42, length: 1.0, rOuter: 0.72, rInner: 0.64, rOuterEnd: 0.98, rInnerEnd: 0.9, tone: "clayLight" });
    shell(core, { x0: 1.42, length: 2.7, rOuter: 0.98, rInner: 0.9, rOuterEnd: 0.92, rInnerEnd: 0.84, tone: "clayLight" });
    shell(core, { x0: 4.12, length: 1.3, rOuter: 0.92, rInner: 0.84, rOuterEnd: 0.5, rInnerEnd: 0.42, tone: "clayMid" });
    const rotor = [
      shaft({ x0: 0.95, length: 3.9, r: 0.11, tone: "graphite", collars: 3 }),
      ...[1.65, 1.95, 2.23, 2.49].map((x, i) => bladeRing({ x, rHub: 0.24 + i * 0.03, rTip: 0.72 - i * 0.045, blades: 24 + i * 3, chord: 0.15, thick: 0.02, twistDeg: 20, pitchDeg: 30, hubLength: 0.18, tone: i % 2 ? "clayMid" : "clayLight", hubTone: "graphite" })),
      ...[3.72, 4.0, 4.28].map((x, i) => bladeRing({ x, rHub: 0.24, rTip: 0.58 + i * 0.03, blades: 24, chord: 0.16, thick: 0.024, twistDeg: -24, pitchDeg: -28, hubLength: 0.18, tone: "clayMid", hubTone: "graphite" })),
    ];
    const burner = combustorRing({ x: 3.1, rInner: 0.3, rOuter: 0.62, length: 0.62, cans: 8, tone: "clayDark", openDeg: OPEN });
    core.add(...rotor, burner);

    const stream = group("prop_stream");
    const air = airVolume({ x0: -1.3, length: 7.4, rInner: 1.15, rOuter: PROPELLER_RADIUS * 0.98, rInnerEnd: 1.0, rOuterEnd: PROPELLER_RADIUS * 0.93, color: "cobalt", secondaryColor: 0x60a5fa, opacity: 0.3, speed: 0.35, puffCount: 220, swirl: 0.5 });
    const exhaust = jetPlume({ x0: 5.3, length: 1.5, rStart: 0.4, rEnd: 0.24, speed: 0.8, intensity: 0.55, opacity: 0.55, sparkCount: 10, machDiamonds: 0 });
    stream.add(air.group, exhaust.group);

    stage.registerPart("propeller", propeller, { anchor: [0, PROPELLER_RADIUS * 0.72, 0.2], accent: "cobalt" });
    stage.registerPart("gearbox", gearbox, { anchor: [0.85, 0.5, 0.45], accent: "gold" });
    stage.registerPart("prop_core", core, { anchor: [3.3, 0.86, 0.3], accent: "ember" });
    stage.registerPart("prop_stream", stream, { anchor: [3.4, PROPELLER_RADIUS * 0.8, 0.6], accent: "cobalt" });

    const added = [propeller, gearbox, core, stream];
    let beside = 0;
    return (dt, sim) => {
      const on = sim.turboprop > 0 ? 1 : 0;
      beside += Math.abs(on - beside) < 2e-3 ? on - beside : (on - beside) * (dt > 0 ? 1 - Math.exp(-dt * 3.4) : 1);
      for (const part of added) {
        part.userData.hiddenBySim = beside < 0.01;
        part.position.x = 5.6 + 9 * (1 - beside);
      }
      for (const part of own) part.position.x = -0.9 * beside;
      floor.visible = beside < 0.5;
      if (beside < 0.01) return;
      const omega = 3.1 * dt;
      blades.rotation.x += omega / 3.4;
      wheel.rotation.x += omega / 3.4;
      pinion.rotation.x -= omega;
      for (const r of rotor) r.rotation.x -= omega;
      const speed = sim.flightKmh / 900;
      air.update(dt, { speedScale: 0.5 + 1.6 * speed, opacityScale: air.group.userData.darkMode ? 0.32 : 1.7 });
      exhaust.update(dt, { speedScale: 0.8, intensity: 0.5, lengthScale: 0.7, opacityScale: 0.6 });
    };
  },
};

export const mount = (canvas, options = {}) => mountTurbofan(canvas, { ...options, addition, oneShaft: true });
