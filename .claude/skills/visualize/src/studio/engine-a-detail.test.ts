import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  airfoilWing,
  boxPlate,
  buildLoftedShellGeometry,
  createStudioSoftboxScene,
  createSurfaceMaterial,
  curvedRim,
  fastenerRing,
  finArray,
  forgedWheel,
  getSurfaceTextures,
  loftedShell,
  projectObjectAnchor,
  spring,
  strut,
  strutBatch,
  tunedStrings,
} from "./engine-a.ts";

describe("Engine A Tier 1 & KeyShot Peak Detail Primitives & Studio Softbox", () => {
  it("synthesizes deterministic cached DataTextures sharing zero-copy raw buffers across all 9 finishes", () => {
    const finishes = [
      "carbon",
      "brushed",
      "hexMesh",
      "panelSeams",
      "tread",
      "woodGrain",
      "lacquer",
      "felt",
      "castBronze",
    ] as const;
    for (const finish of finishes) {
      const a = getSurfaceTextures(finish, 4, 4);
      const b = getSurfaceTextures(finish, 4, 4);
      const c = getSurfaceTextures(finish, 8, 2);
      assert.strictEqual(a, b, `Expected cached DataTexture pair for ${finish}`);
      assert.notStrictEqual(a, c);
      assert.strictEqual(
        a.bumpMap.image.data,
        c.bumpMap.image.data,
        `Expected zero-copy shared pixel buffer for ${finish}`,
      );
      assert.ok(a.bumpMap instanceof THREE.DataTexture);
      assert.ok(a.roughnessMap instanceof THREE.DataTexture);
      assert.equal(a.bumpMap.image.width, 128);
      assert.equal(a.bumpMap.image.height, 128);
    }
  });

  it("creates MeshPhysicalMaterial for clearcoat and glass with optional lockColor while staying MeshStandardMaterial-compatible", () => {
    const paint = createSurfaceMaterial("clayLight", {
      finish: "carbon",
      clearcoat: 0.8,
      clearcoatRoughness: 0.12,
      lockColor: true,
    });
    assert.ok(paint instanceof THREE.MeshPhysicalMaterial);
    assert.ok(paint instanceof THREE.MeshStandardMaterial);
    assert.ok(paint.bumpMap instanceof THREE.DataTexture);
    assert.ok(paint.roughnessMap instanceof THREE.DataTexture);
    assert.equal(paint.userData.tone, "clayLight");
    assert.equal(paint.userData.lockColor, true);

    const glass = createSurfaceMaterial("clayLight", { glass: true, opacity: 0.32 });
    assert.ok(glass instanceof THREE.MeshPhysicalMaterial);
    assert.equal(glass.userData.isGlass, true);
    assert.equal(glass.transparent, true);
    assert.equal(glass.depthWrite, false);
  });

  it("builds watertight thick-walled loftedShell geometry with smooth Catmull-Rom subdivisions", () => {
    const stations = [
      { x: -1.5, points: [[0, -0.5], [0.25, -0.45], [0.25, 0.45], [0, 0.5]] as [number, number][] },
      { x: 0.0, points: [[0, -0.7], [0.55, -0.58], [0.55, 0.58], [0, 0.7]] as [number, number][] },
      { x: 1.5, points: [[0, -0.6], [0.38, -0.5], [0.38, 0.5], [0, 0.6]] as [number, number][] },
    ];
    const geo = buildLoftedShellGeometry({
      stations,
      subdivisions: 4,
      closed: false,
      wallThickness: 0.05,
      capEnds: true,
    });
    const pos = geo.getAttribute("position");
    const norm = geo.getAttribute("normal");
    assert.ok(pos.count > 100);
    assert.equal(norm.count, pos.count);
    for (let i = 0; i < pos.count; i++) {
      assert.ok(Number.isFinite(pos.getX(i)));
      assert.ok(Number.isFinite(pos.getY(i)));
      assert.ok(Number.isFinite(pos.getZ(i)));
      assert.ok(Number.isFinite(norm.getX(i)));
    }

    const shell = loftedShell({ stations, wallThickness: 0.05, clearcoat: 0.6 });
    assert.ok(shell instanceof THREE.Group);
    assert.ok(shell.children.some((c) => c instanceof THREE.Mesh));

    assert.throws(() => buildLoftedShellGeometry({ stations: [stations[0]!] }), RangeError);
  });

  it("generates analytical NACA 4-digit swept and tapered airfoilWing geometry", () => {
    const wing = airfoilWing({
      span: 1.6,
      rootChord: 0.36,
      tipChord: 0.22,
      naca: "2412",
      sweep: 0.14,
      dihedral: 0.05,
      twistDeg: -2,
    });
    const mesh = wing.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    assert.ok(mesh);
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox!;
    assert.ok(bb.max.z - bb.min.z > 1.55 && bb.max.z - bb.min.z < 1.65);
    assert.ok(bb.max.y - bb.min.y > 0.02);
  });

  it("renders fastenerRing, finArray, and forgedWheel using single-draw-call InstancedMeshes", () => {
    const bolts = fastenerRing({ radius: 0.2, count: 12, axis: "z" });
    const boltInst = bolts.children.find((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    assert.ok(boltInst);
    assert.equal(boltInst.count, 12);

    const fins = finArray({ count: 9, spacing: 0.08, w: 0.02, h: 0.1, d: 0.3 });
    const finInst = fins.children.find((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    assert.ok(finInst);
    assert.equal(finInst.count, 9);

    const wheel = forgedWheel({ radius: 0.39, width: 0.28, spokes: 5 });
    assert.ok(wheel.group instanceof THREE.Group);
    assert.ok(wheel.spinGroup instanceof THREE.Group);
    // Caliper stays stationary on group, while tire/rim/spokes/rotor live on spinGroup
    assert.ok(wheel.group.children.length >= 2);
    assert.ok(wheel.spinGroup.children.length >= 5);
  });

  it("builds strut, single-draw-call strutBatch, and NaN-safe spring geometry", () => {
    const rod = strut({ from: [0, 0, 0], to: [1, 1, 0], r: 0.025 });
    assert.ok(rod instanceof THREE.Mesh);
    assert.ok(Number.isFinite(rod.position.x));

    const truss = strutBatch({
      segments: [
        { from: [0, 0, 0], to: [1, 0, 0] },
        { from: [1, 0, 0], to: [1, 1, 0], r: 0.04 },
        { from: [0, 0, 0], to: [1, 1, 0] },
      ],
      r: 0.02,
      tone: "graphite",
    });
    const inst = truss.children.find((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
    assert.ok(inst);
    assert.equal(inst.count, 3);

    // Defensive NaN guard on spring() if caller omits r
    const s = spring({ r: Number.NaN, length: 0.3, turns: 5 });
    const coil = s.children[0]?.children[0] as THREE.Mesh;
    const pos = coil.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      assert.ok(Number.isFinite(pos.getX(i)));
    }
  });

  it("builds a multi-softbox studio PMREM environment scene", () => {
    const env = createStudioSoftboxScene();
    assert.ok(env instanceof THREE.Scene);
    assert.ok(env.children.length >= 6);
  });

  it("auto-bevels boxPlate via RoundedBoxGeometry with optional sharp bevel:0 and procedural finishes", () => {
    const beveled = boxPlate({
      w: 1.6,
      h: 0.24,
      d: 0.9,
      tone: "clayLight",
      finish: "woodGrain",
      clearcoat: 0.5,
    });
    const bMesh = beveled.userData.plateMesh as THREE.Mesh;
    assert.equal(bMesh.geometry.type, "RoundedBoxGeometry");
    assert.ok((beveled.userData.bevelRadius as number) > 0);
    assert.ok(bMesh.material instanceof THREE.MeshPhysicalMaterial);

    const sharp = boxPlate({ w: 1.0, h: 0.2, d: 0.5, bevel: 0 });
    const sMesh = sharp.userData.plateMesh as THREE.Mesh;
    assert.equal(sMesh.geometry.type, "BoxGeometry");
    assert.equal(sharp.userData.bevelRadius, 0);
  });

  it("builds watertight curvedRim contours (closed and open) with beveled edges", () => {
    const grandContour: Array<[number, number]> = [
      [-1.4, -0.75],
      [1.4, -0.75],
      [1.45, 0.35],
      [0.65, 0.42],
      [-0.25, 0.85],
      [-1.35, 0.72],
    ];
    const rim = curvedRim({
      contour: grandContour,
      height: 0.42,
      wallThickness: 0.08,
      y0: 0.2,
      closed: true,
      finish: "lacquer",
      clearcoat: 1.0,
    });
    const mesh = rim.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    assert.ok(mesh);
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox!;
    assert.ok(bb.min.y >= 0.17 && bb.max.y <= 0.65);
    const pos = mesh.geometry.getAttribute("position");
    assert.ok(pos.count > 100);
    for (let i = 0; i < pos.count; i++) {
      assert.ok(Number.isFinite(pos.getX(i)));
      assert.ok(Number.isFinite(pos.getY(i)));
      assert.ok(Number.isFinite(pos.getZ(i)));
    }

    const openRim = curvedRim({
      contour: [
        [-1, -0.5],
        [0, -0.8],
        [1, -0.5],
        [1.1, 0.5],
      ],
      height: 0.3,
      closed: false,
    });
    assert.ok(openRim.children.some((c) => c instanceof THREE.Mesh));
    assert.throws(() => curvedRim({ contour: [[0, 0], [1, 1]], height: 0.2 }), RangeError);
  });

  it("builds tunedStrings with instanced brass pins and animates pinned standing waves on active indices", () => {
    const strings = tunedStrings({
      strings: [
        { from: [-1.2, 0.5, -0.2], to: [1.1, 0.5, -0.2] },
        { from: [-1.2, 0.5, 0.0], to: [1.1, 0.5, 0.0] },
        { from: [-1.2, 0.5, 0.25], to: [0.9, 0.5, 0.25], copper: true },
      ],
      showPins: true,
    });
    const pinInst = strings.group.children.find(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh,
    );
    assert.ok(pinInst);
    assert.equal(pinInst.count, 6);

    const lines = strings.group.children.filter(
      (c): c is THREE.Line => c instanceof THREE.Line,
    );
    assert.equal(lines.length, 3);

    strings.update(0.032, { activeIndices: [1], amplitude: 0.06, freqHz: 440 });
    const activeMat = lines[1]!.material as THREE.LineBasicMaterial;
    const idleMat = lines[0]!.material as THREE.LineBasicMaterial;
    assert.ok(activeMat.opacity > 0.3);
    assert.equal(idleMat.opacity, 0);

    // Endpoints stay strictly pinned at nodes (f=0 and f=1) while midpoint vibrates
    const pos = lines[1]!.geometry.getAttribute("position") as THREE.BufferAttribute;
    assert.ok(Math.abs(pos.getY(0) - 0.5) < 1e-5);
    assert.ok(Math.abs(pos.getY(pos.count - 1) - 0.5) < 1e-5);
    assert.ok(Number.isFinite(pos.getY(Math.floor(pos.count / 2))));
  });

  it("projects object anchors accurately through a telephoto PerspectiveCamera", () => {
    const cam = new THREE.PerspectiveCamera(26, 16 / 9, 0.2, 120);
    cam.position.set(0, 0, 10);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const obj = new THREE.Group();
    obj.position.set(0, 0, 0);
    const projected = projectObjectAnchor(obj, new THREE.Vector3(0, 0, 0), cam, 1280, 720, true);
    assert.equal(projected.visible, true);
    assert.ok(Math.abs(projected.x - 640) < 1);
    assert.ok(Math.abs(projected.y - 360) < 1);
  });

  it("styles inferred: true materials as translucent conceptual reconstructions", () => {
    const mat = createSurfaceMaterial("clayMid", { inferred: true });
    assert.equal(mat.transparent, true);
    assert.equal(mat.depthWrite, false);
    assert.ok(mat.opacity <= 0.55);
    assert.equal(mat.userData.isInferred, true);
    assert.ok(mat.roughness >= 0.58);
  });
});
