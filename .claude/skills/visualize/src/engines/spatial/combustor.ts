import * as THREE from "three";
import {
  type MonochromeKey,
  createClayMaterial,
  configureSolidMesh,
} from "./materials.ts";
import { cutawayCylinder } from "./rotors.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 6: combustorRing                                                */
/* -------------------------------------------------------------------------- */

export interface CombustorRingOptions {
  rInner: number;
  rOuter: number;
  length: number;
  cans?: number;
  x?: number;
  tone?: MonochromeKey;
  openDeg?: number;
}

/**
 * Annular burner casing with individual fuel-injector nozzles and inner
 * emissive flame cores exposed via `group.userData.flameMeshes`.
 */
export function combustorRing(opts: CombustorRingOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "combustorRing";
  group.position.x = opts.x ?? 0;

  const rInner = Math.max(0.05, opts.rInner);
  const rOuter = Math.max(rInner + 0.08, opts.rOuter);
  const length = Math.max(0.1, opts.length);
  const cans = Math.max(1, Math.round(opts.cans ?? 8));
  const wallT = Math.max(0.02, (rOuter - rInner) * 0.14);
  const openDeg = opts.openDeg ?? 135;

  // Outer & inner annular combustor liner shells
  const outerLiner = cutawayCylinder({
    length,
    rOuter,
    rInner: Math.max(rInner + wallT, rOuter - wallT),
    openDeg,
    x0: -length / 2,
    tone: opts.tone ?? "clayDark",
    roughness: 0.62,
    metalness: 0.22,
    segments: 40,
  });
  outerLiner.name = "combustor_outerLiner";
  group.add(outerLiner);

  const innerLiner = cutawayCylinder({
    length: length * 0.94,
    rOuter: Math.min(rOuter - wallT, rInner + wallT),
    rInner,
    openDeg,
    x0: -(length * 0.94) / 2,
    tone: "graphite",
    roughness: 0.56,
    metalness: 0.28,
    segments: 36,
  });
  innerLiner.name = "combustor_innerLiner";
  group.add(innerLiner);

  // Fuel injector nozzles + inner glowing flame cores
  const rMid = (rInner + rOuter) * 0.5;
  const annulusH = rOuter - rInner - wallT * 2;
  const nozzleR = Math.max(0.025, annulusH * 0.26);
  const flameR = Math.max(0.03, annulusH * 0.34);
  const flameLen = length * 0.68;

  const nozzleGeo = new THREE.CylinderGeometry(
    nozzleR * 0.72,
    nozzleR,
    length * 0.24,
    14,
  );
  nozzleGeo.rotateZ(Math.PI / 2);
  const nozzleMat = createClayMaterial("graphite", {
    roughness: 0.42,
    metalness: 0.35,
  });

  // Sculpted volumetric flame plume geometry pointing +X (UV.y = 0 at injector -> 1 at tip)
  const flameProfile: THREE.Vector2[] = [];
  const fSteps = 18;
  for (let i = 0; i <= fSteps; i++) {
    const t = i / fSteps;
    const rad = Math.max(
      0.002,
      flameR * 1.28 * Math.sin(Math.pow(t, 0.52) * Math.PI),
    );
    flameProfile.push(new THREE.Vector2(rad, t * flameLen * 1.12));
  }
  const flameGeo = new THREE.LatheGeometry(flameProfile, 24);
  flameGeo.rotateZ(-Math.PI / 2); // +Y -> +X

  const flameVertexShader = /* glsl */ `
    varying vec2 vUv;
    varying vec3 vNormalView;
    varying vec3 vViewPos;
    uniform float uTime;
    uniform float uPhase;
    uniform float uIntensity;
    void main() {
      vUv = uv;
      vec3 displaced = position;
      float tip = smoothstep(0.12, 0.95, uv.y);
      float wobble = sin(uv.y * 14.0 - uTime * 11.0 + uPhase) * 0.018 * tip * uIntensity;
      float wobble2 = cos(uv.y * 9.5 - uTime * 8.0 + uPhase * 1.7) * 0.014 * tip * uIntensity;
      displaced.y += wobble;
      displaced.z += wobble2;
      vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
      vViewPos = -mvPos.xyz;
      vNormalView = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const flameFragmentShader = /* glsl */ `
    varying vec2 vUv;
    varying vec3 vNormalView;
    varying vec3 vViewPos;
    uniform float uTime;
    uniform float uPhase;
    uniform float uIntensity;
    uniform float uOpacity;
    void main() {
      float axial = clamp(vUv.y, 0.0, 1.0);
      vec3 n = normalize(vNormalView);
      // Orthographic Fresnel edge falloff: incandescent white-gold heart, fiery amber body, feathered ember tail
      float coreMask = pow(clamp(abs(n.z), 0.0, 1.0), 0.92);
      float wisp = 0.76 + 0.24 * sin(axial * 20.0 - uTime * 14.0 + uPhase + vUv.x * 12.566);
      float wisp2 = 0.85 + 0.15 * cos(axial * 11.0 - uTime * 9.0 + uPhase * 2.1);

      // Physical jet-fuel flame thermal gradient: incandescent gold-white -> vivid jet amber -> deep crimson-ember tail
      vec3 cWhiteGold = vec3(1.0, 0.94, 0.72);
      vec3 cAmber = vec3(1.0, 0.44, 0.06);
      vec3 cEmber = vec3(0.88, 0.16, 0.04);
      vec3 col = mix(cWhiteGold, cAmber, smoothstep(0.05, 0.36, axial));
      col = mix(col, cEmber, smoothstep(0.36, 0.88, axial));
      // Incandescent heart only right at injector core center
      col = mix(col, cWhiteGold, pow(coreMask, 2.6) * (1.0 - smoothstep(0.08, 0.48, axial)) * 0.68);

      float headFade = smoothstep(0.0, 0.10, axial);
      float tailFade = 1.0 - smoothstep(0.56, 1.0, axial);
      float alpha = coreMask * headFade * tailFade * wisp * wisp2 * uOpacity * clamp(0.56 + 0.50 * uIntensity, 0.32, 1.25);
      if (alpha < 0.01) discard;
      gl_FragColor = vec4(col * (0.96 + 0.28 * uIntensity), clamp(alpha, 0.0, 0.96));
    }
  `;

  const flameMeshes: THREE.Mesh[] = [];

  for (let i = 0; i < cans; i++) {
    const theta = (i / cans) * Math.PI * 2;
    const cy = Math.sin(theta) * rMid;
    const cz = Math.cos(theta) * rMid;

    const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
    nozzle.name = `combustor_nozzle_${i}`;
    nozzle.position.set(-length * 0.36, cy, cz);
    configureSolidMesh(nozzle, 24);
    group.add(nozzle);

    const flameMat = new THREE.ShaderMaterial({
      vertexShader: flameVertexShader,
      fragmentShader: flameFragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: i * 1.37 },
        uIntensity: { value: 1.0 },
        uOpacity: { value: 0.92 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    flameMat.userData.isFlame = true;
    flameMat.userData.isShaderFlame = true;
    flameMat.userData.baseOpacity = 0.92;
    flameMat.userData.baseTransparent = true;

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.name = `combustor_flame_${i}`;
    flame.position.set(-length * 0.25, cy, cz);
    flame.renderOrder = 5;
    flame.userData.isFlame = true;
    group.add(flame);
    flameMeshes.push(flame);
  }

  group.userData.flameMeshes = flameMeshes;
  return group;
}
