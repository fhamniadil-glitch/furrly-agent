import * as THREE from "three";
import { createStudioStage, createSurfaceMaterial, shaft } from "../../studio/engine-a.ts";
import { enableInspection } from "./pick.mjs";
import { meshPose, outline, TIME_SCALE } from "./mesh-profile.mjs";

const TAU = 2 * Math.PI;
const depth = 0.39;
const material = (tintHex, metalness = 0.6, roughness = 0.35) =>
  createSurfaceMaterial("clayLight", { tintHex, metalness, roughness, lockColor: true });

function solid(group, geometry, finish, z = 0) {
  const mesh = new THREE.Mesh(geometry, finish);
  mesh.position.z = z;
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function wheelGeometry(teeth) {
  const profile = new THREE.Shape(outline(teeth).map(p => new THREE.Vector2(...p)));
  profile.closePath();
  const bore = (x, y, r) => {
    const hole = new THREE.Path();
    hole.absarc(x, y, r, 0, TAU, true);
    profile.holes.push(hole);
  };
  bore(0, 0, 0.16);
  // Lightening holes stay inside the root circle at the minimum tooth count.
  for (let j = 0; j < 6; j++) {
    const a = TAU * (j + 0.5) / 6;
    bore(0.549 * Math.cos(a), 0.549 * Math.sin(a), 0.178);
  }
  const bevel = 0.04 / teeth;
  return new THREE.ExtrudeGeometry(profile, {
    depth: depth - 0.024, bevelThickness: 0.012, bevelSize: bevel, bevelSegments: 1,
    curveSegments: 14,
  }).translate(0, 0, -depth / 2 + 0.012);
}

// Registered groups remain stable throughout live tooth edits. Only the
// extruded profile needs replacement. The hub, shaft and picking IDs persist.
function assembly(stage, spec, gearId, shaftId, driver, initialTeeth) {
  const carrier = new THREE.Group();
  stage.root.add(carrier);
  const group = new THREE.Group();
  const spin = new THREE.Group();
  group.add(spin);
  const axle = new THREE.Group();
  carrier.add(group, axle);
  const axis = shaft({ length: 1.48, r: 0.159, collars: 0, tone: "graphite", metalness: 0.7 });
  axis.rotation.y = -Math.PI / 2;
  axle.add(axis);
  const accent = driver ? 0xe86a23 : 0x2179cc;
  const wheel = solid(spin, wheelGeometry(initialTeeth), createSurfaceMaterial("clayLight", {
    tintHex: driver ? 0xe5a25a : 0xb4c4d4, finish: "brushed", metalness: 0.68,
    roughness: 0.34, bumpScale: 0.0018, lockColor: true,
  }));
  // Lathed hub shoulders, annular scoring, end keys and a single timing mark.
  for (const side of [-1, 1]) {
    const turn = (profile, finish) => {
      const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 64);
      geometry.rotateX(side * Math.PI / 2);
      solid(spin, geometry, finish);
    };
    turn([[0.337,0.19],[0.337,0.23],[0.315,0.25],[0.27,0.25],[0.27,0.305],
      [0.255,0.32],[0.249,0.32],[0.249,0.35],[0.228,0.37],[0.158,0.37],[0.158,0.19]],
      material(0x687784,0.78));
    turn([[0.254,0.32],[0.254,0.35],[0.246,0.35]],material(accent,0.3));
    for (const r of [0.754,0.774]) {
      solid(spin, new THREE.TorusGeometry(r,0.004,5,96),material(0x454951),side*depth/2);
    }
    const index = solid(spin, new THREE.BoxGeometry(0.356,0.049,0.01),
      material(accent,0.15),side*depth/2);
    index.position.x = 0.552;
    const key = solid(axle,new THREE.BoxGeometry(0.121,0.027,0.009),material(0xd5d9df,0.45),side*0.74);
    key.position.x = 0.065;
  }
  // The arrow is stationary, outside the tooth sweep, so reversal remains
  // legible in a still frame or when the viewer prefers reduced motion.
  const arrow = new THREE.Group();
  group.add(arrow);
  const sweep = 1.52;
  const radius = 1.245;
  const heading = driver ? Math.PI - sweep / 2 : sweep / 2;
  const sign = driver ? 1 : -1;
  const arc = solid(arrow,new THREE.TorusGeometry(radius,0.016,8,64,sweep),material(accent,0.18),0.02);
  arc.rotation.z = driver ? heading : heading - sweep;
  const a = heading + sign*sweep;
  const tip = solid(arrow,new THREE.ConeGeometry(0.061,0.148,16),material(accent,0.18),0.02);
  tip.position.set(radius*Math.cos(a),radius*Math.sin(a),0.02);
  tip.rotation.z = a + (driver ? 0 : Math.PI);

  const register = (id, object, anchor) => {
    object.userData.entity = id;
    stage.registerPart(id,object,{ anchor, accent: driver ? "orange" : "cobalt",
      inferred: Boolean(spec.entities.find(e => e.id === id)?.inferred) });
  };
  register(gearId,group,[0,0.759,depth/2]);
  register(shaftId,axle,[0,0,0.74]);
  let count = initialTeeth;
  return (teeth, center, pitch, angle, speed) => {
    if (teeth !== count) {
      const old = wheel.geometry;
      wheel.geometry = wheelGeometry(teeth);
      old.dispose();
      count = teeth;
    }
    carrier.position.x = center;
    carrier.scale.set(pitch, pitch, 1);
    spin.rotation.z = axle.rotation.z = angle;
    arrow.visible = speed !== 0;
    arrow.scale.y = speed < 0 ? -1 : 1;
  };
}

export function mount(canvas, opts, spec) {
  const { bindings } = spec.visual;
  const stage = createStudioStage(canvas, {
    theme: opts.theme, frustumSize: 5.85, pixelRatioCap: 2, initialCamera: "hero",
    cameraPresets: { hero: { position: [4.3,5.1,12], target: [0,-0.18,0], zoom: 1 } },
  });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const initial = meshPose(opts.params[bindings.driverTeeth], opts.params[bindings.drivenTeeth], 0);
  const drive = assembly(stage,spec,bindings.pinion,bindings.motor,true,initial.driverTeeth);
  const follow = assembly(stage,spec,bindings.driven,bindings.load,false,initial.drivenTeeth);
  let info = initial;
  function update(dt,sim,params) {
    const rpm = params[bindings.inputRpm];
    const delta = reduced.matches ? 0 : dt * rpm * TAU / 60 * TIME_SCALE;
    const pose = meshPose(params[bindings.driverTeeth],params[bindings.drivenTeeth],info.driverAngle+delta);
    // Use the unrounded tooth ratio for motion. The signed readout is rounded
    // in the user model and would slowly cause the two profiles to drift.
    drive(pose.driverTeeth,-pose.drivenPitchRadius,pose.driverPitchRadius,pose.driverAngle,rpm);
    follow(pose.drivenTeeth,pose.driverPitchRadius,pose.drivenPitchRadius,pose.drivenAngle,rpm);
    info = { ...pose, inputRpm:rpm, outputRpm:sim[bindings.outputRpm], outputTorqueNm:sim[bindings.outputTorqueNm] };
    stage.render(dt);
  }
  canvas.dataset.visual = "mesh";
  enableInspection(canvas,stage);
  return {
    engineKind:"A", update, inspectVisual:()=>({...info}),
    getRegisteredIds:stage.getRegisteredIds, getInferredIds:stage.getInferredIds,
    getCameraPresets:stage.getCameraPresets, getCalloutPos:stage.projectAnchor,
    setFocus:stage.setFocus, setReveal:ids => stage.setReveal(ids ?? null), setCamera:stage.goToCamera,
    resetCamera:stage.resetCamera, setTheme:stage.setTheme, resize:stage.resize,
  };
}
