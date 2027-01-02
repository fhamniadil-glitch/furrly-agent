import * as THREE from "three";

/* -------------------------------------------------------------------------- */
/*  Primitive 16: jetPlume (High-Energy Volumetric Thermal Exhaust + Mach)    */
/* -------------------------------------------------------------------------- */

export interface JetPlumeOptions {
  x0: number;
  length: number;
  rStart: number;
  rEnd?: number;
  speed?: number;
  intensity?: number;
  opacity?: number;
  sparkCount?: number;
  machDiamonds?: number;
}

export interface JetPlumeUpdateOptions {
  speedScale?: number;
  intensity?: number;
  lengthScale?: number;
  opacityScale?: number;
  darkMode?: boolean;
}

export interface JetPlumeHandle {
  group: THREE.Group;
  update(dt: number, opts?: JetPlumeUpdateOptions): void;
}

function buildJetConeGeometry(
  length: number,
  rStart: number,
  rEnd: number,
  axialSegs = 56,
  radialSegs = 48,
): THREE.BufferGeometry {
  const cols = radialSegs + 1;
  const rows = axialSegs + 1;
  const positions = new Float32Array(rows * cols * 3);
  const normals = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const angles = new Float32Array(rows * cols);
  const indices: number[] = [];

  for (let i = 0; i <= axialSegs; i++) {
    const t = i / axialSegs;
    const x = t * length;
    // Slight barrel expansion just past nozzle then smooth lance taper
    const bulge = Math.sin(Math.pow(t, 0.7) * Math.PI) * rStart * 0.14;
    const r = Math.max(0.008, rStart + (rEnd - rStart) * Math.pow(t, 0.85) + bulge);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const idx = i * cols + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = sinT * r;
      positions[idx * 3 + 2] = cosT * r;
      normals[idx * 3] = 0;
      normals[idx * 3 + 1] = sinT;
      normals[idx * 3 + 2] = cosT;
      uvs[idx * 2] = t;
      uvs[idx * 2 + 1] = u;
      angles[idx] = theta;
    }
  }

  for (let i = 0; i < axialSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute("aTheta", new THREE.BufferAttribute(angles, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * High-energy volumetric thermal exhaust jet plume: nested inner supersonic
 * incandescent core (with live Mach shock diamonds) + turbulent fiery crimson
 * shear sheath + fast racing ember streaks. Adapts cleanly to Light & Dark.
 */
export function jetPlume(opts: JetPlumeOptions): JetPlumeHandle {
  const group = new THREE.Group();
  group.name = "jetPlume";
  group.position.x = opts.x0;
  group.userData.isJetPlume = true;
  group.userData.isFlowRibbon = true; // Inherits Dim & Illuminate + Progressive Reveal

  const length = Math.max(0.4, opts.length);
  const rStart = Math.max(0.05, opts.rStart);
  const rEnd = Math.max(0.02, opts.rEnd ?? rStart * 0.45);
  const baseSpeed = opts.speed ?? 1.5;
  const baseIntensity = opts.intensity ?? 1.0;
  const baseOpacity = opts.opacity ?? 0.92;
  const machFreq = opts.machDiamonds ?? 4.5;

  const plumeContainer = new THREE.Group();
  plumeContainer.name = "jetPlume_shells";
  group.add(plumeContainer);

  const jetVert = /* glsl */ `
    attribute float aTheta;
    varying vec2 vUv;
    varying float vTheta;
    varying vec3 vNormalView;
    uniform float uTime;
    uniform float uIntensity;
    uniform float uFlutter;
    void main() {
      vUv = uv;
      vTheta = aTheta;
      vec3 pos = position;
      float t = uv.x;
      float turb = smoothstep(0.12, 0.95, t) * uFlutter * (0.65 + 0.55 * uIntensity);
      float w1 = sin(t * 16.0 - uTime * 15.0 + aTheta * 2.0);
      float w2 = cos(t * 24.0 - uTime * 21.0 - aTheta * 3.0);
      float radDisp = (w1 * 0.6 + w2 * 0.4) * turb;
      pos.y += sin(aTheta) * radDisp;
      pos.z += cos(aTheta) * radDisp;
      vNormalView = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
  `;

  const jetFrag = /* glsl */ `
    varying vec2 vUv;
    varying float vTheta;
    varying vec3 vNormalView;
    uniform float uTime;
    uniform float uIntensity;
    uniform float uOpacity;
    uniform float uIsCore;
    uniform float uMachFreq;
    uniform float uDarkMode;

    float hash3(vec3 p) {
      p = fract(p * 0.3183099 + vec3(0.13, 0.19, 0.29));
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }

    float noise3(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(
          mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
          mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x),
          f.y
        ),
        mix(
          mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
          mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x),
          f.y
        ),
        f.z
      );
    }

    float fbm(vec3 p) {
      float v = 0.0;
      float a = 0.55;
      for (int i = 0; i < 3; i++) {
        v += a * noise3(p);
        p = p * 2.15 + vec3(2.3, 1.1, 3.7);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      float t = clamp(vUv.x, 0.0, 1.0);
      float nz = abs(normalize(vNormalView).z);
      // Center-dense volumetric cylinder falloff: razor-hot core, feathered wispy fire edges
      float coreVol = pow(nz, mix(1.15, 1.65, uIsCore));

      vec3 nCoord = vec3(
        t * 5.5 - uTime * 5.2,
        sin(vTheta) * 2.2,
        cos(vTheta) * 2.2
      );
      float fire = fbm(nCoord);
      float fine = fbm(nCoord * 1.9 + vec3(-uTime * 3.4, 1.2, 2.4));
      float turbMask = mix(0.68, 1.28, fire * 0.65 + fine * 0.35);

      // Supersonic Mach shock-diamond compression cells
      float diamondWave = pow(max(0.0, sin(t * uMachFreq * 3.14159 - uTime * 2.6)), 2.6);
      float diamondEnv = smoothstep(0.04, 0.16, t) * (1.0 - smoothstep(0.45, 0.88, t));
      float shock = diamondWave * diamondEnv * clamp(uIntensity * 0.72, 0.15, 1.35);

      // Vivid fiery thermal palette: incandescent white-gold -> scorching orange -> deep crimson red
      vec3 cWhite = vec3(1.0, 0.96, 0.80);
      vec3 cOrange = vec3(1.0, 0.42, 0.06);
      vec3 cCrimson = vec3(0.86, 0.12, 0.05);
      vec3 cDarkRed = vec3(0.58, 0.07, 0.04);

      vec3 outerCol = mix(cOrange, cCrimson, smoothstep(0.06, 0.52, t));
      outerCol = mix(outerCol, cDarkRed, smoothstep(0.55, 0.96, t));
      outerCol = mix(outerCol, cWhite, shock * 0.38 * coreVol);

      vec3 innerCol = mix(cWhite, cOrange, smoothstep(0.05, 0.58, t));
      innerCol = mix(innerCol, cCrimson, smoothstep(0.54, 0.95, t));
      innerCol = mix(innerCol, cWhite, shock * 0.78);

      vec3 col = mix(outerCol, innerCol, uIsCore);
      // Slight luminous boost on Dark Mode while preserving rich saturated crimson on Light Mode
      col *= mix(1.0, 1.24, uDarkMode);

      float headFade = smoothstep(0.0, 0.08, t);
      float tailFade = pow(max(0.0, 1.0 - smoothstep(0.28, 1.0, t)), mix(1.05, 1.35, uIsCore));
      float baseA = coreVol * headFade * tailFade * turbMask * uOpacity * clamp(0.45 + 0.55 * uIntensity, 0.25, 1.45);
      float alpha = baseA + shock * coreVol * 0.28 * uOpacity;
      if (alpha < 0.008) discard;
      gl_FragColor = vec4(col, clamp(alpha, 0.0, mix(0.88, 0.96, uIsCore)));
    }
  `;

  // Outer fiery crimson shear plume
  const outerGeo = buildJetConeGeometry(length, rStart, rEnd * 1.18, 56, 48);
  const outerMat = new THREE.ShaderMaterial({
    vertexShader: jetVert,
    fragmentShader: jetFrag,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: baseIntensity },
      uOpacity: { value: baseOpacity * 0.62 },
      uIsCore: { value: 0.0 },
      uMachFreq: { value: machFreq },
      uDarkMode: { value: 0 },
      uFlutter: { value: rStart * 0.14 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  outerMat.userData.isJetPlume = true;
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.name = "jetPlume_outer";
  outerMesh.renderOrder = 5;
  outerMesh.userData.isJetPlume = true;
  plumeContainer.add(outerMesh);

  // Inner incandescent supersonic lance + Mach diamonds
  const innerGeo = buildJetConeGeometry(length * 0.86, rStart * 0.54, rEnd * 0.26, 48, 40);
  const innerMat = new THREE.ShaderMaterial({
    vertexShader: jetVert,
    fragmentShader: jetFrag,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: baseIntensity },
      uOpacity: { value: baseOpacity * 0.88 },
      uIsCore: { value: 1.0 },
      uMachFreq: { value: machFreq },
      uDarkMode: { value: 0 },
      uFlutter: { value: rStart * 0.06 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  innerMat.userData.isJetPlume = true;
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.name = "jetPlume_inner";
  innerMesh.renderOrder = 6;
  innerMesh.userData.isJetPlume = true;
  plumeContainer.add(innerMesh);

  // Fast kinetic ember / plasma sparks racing strictly inside the exhaust plume
  const sparkCount = Math.max(12, Math.round(opts.sparkCount ?? 46));
  const sparkGeo = new THREE.SphereGeometry(Math.max(0.007, rStart * 0.032), 6, 6);
  sparkGeo.scale(3.8, 0.38, 0.38); // subtle kinetic velocity ember along +X

  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  sparkMat.userData.isJetPlume = true;

  const sparks = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCount);
  sparks.name = "jetPlume_sparks";
  sparks.renderOrder = 7;
  sparks.frustumCulled = false;
  sparks.userData.isJetPlume = true;
  plumeContainer.add(sparks);

  interface SparkState {
    phase: number;
    angle: number;
    radialFrac: number;
    speedJitter: number;
    sizeScale: number;
  }

  const sparkStates: SparkState[] = [];
  for (let i = 0; i < sparkCount; i++) {
    sparkStates.push({
      phase: (i * 0.6180339887) % 1,
      angle: (i * 2.399963229728653) % (Math.PI * 2),
      radialFrac: 0.1 + 0.72 * (((i * 7 + 1) * 0.381966) % 1),
      speedJitter: 0.8 + 0.55 * (((i * 11 + 3) * 0.271828) % 1),
      sizeScale: 0.65 + 0.7 * (((i * 5 + 2) * 0.414213) % 1),
    });
  }

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scaleVec = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const sparkColor = new THREE.Color();
  const cHot = new THREE.Color(0xfff1c2);
  const cMid = new THREE.Color(0xff5e14);
  const cTail = new THREE.Color(0xdc2626);
  let simTime = 0;

  const update = (dt: number, updateOpts: JetPlumeUpdateOptions = {}): void => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.25)) : 0;
    const speedScale = updateOpts.speedScale ?? 1;
    const intensity = Math.max(0.15, updateOpts.intensity ?? baseIntensity);
    const lengthScale = Math.max(0.35, Math.min(2.2, updateOpts.lengthScale ?? 1));
    const opacityScale = Math.max(0, Math.min(2, updateOpts.opacityScale ?? 1));

    simTime += safeDt * baseSpeed * speedScale;
    plumeContainer.scale.set(lengthScale, 0.88 + 0.18 * Math.min(1.6, intensity), 0.88 + 0.18 * Math.min(1.6, intensity));

    const darkFlag =
      typeof updateOpts.darkMode === "boolean"
        ? updateOpts.darkMode
          ? 1
          : 0
        : typeof group.userData.darkMode === "number"
          ? (group.userData.darkMode as number)
          : 0;

    const focusOpacity =
      typeof group.userData.focusOpacityScale === "number"
        ? group.userData.focusOpacityScale
        : 1;
    const revealAlpha =
      typeof group.userData.revealAlpha === "number"
        ? group.userData.revealAlpha
        : 1;
    const effOpacity = baseOpacity * opacityScale * focusOpacity * revealAlpha;

    for (const [sm, mult] of [
      [outerMat, 0.64],
      [innerMat, 0.88],
    ] as const) {
      (sm.uniforms.uTime as { value: number }).value = simTime;
      (sm.uniforms.uIntensity as { value: number }).value = intensity;
      (sm.uniforms.uOpacity as { value: number }).value = effOpacity * mult;
      (sm.uniforms.uDarkMode as { value: number }).value = darkFlag;
    }

    sparkMat.opacity = Math.min(0.76, effOpacity * 0.68);
    const streakStretch = 0.72 + 0.42 * Math.min(2.0, speedScale);

    for (let i = 0; i < sparkStates.length; i++) {
      const s = sparkStates[i]!;
      s.phase = (((s.phase + safeDt * baseSpeed * 0.92 * speedScale * s.speedJitter) % 1) + 1) % 1;
      const t = s.phase;
      // Keep kinetic embers strictly inside the sculpted plume envelope (0..0.82)
      const x = t * length * 0.82;
      const coneR = (rStart + (rEnd - rStart) * t) * 0.78;
      const rad = coneR * s.radialFrac;
      const ang = s.angle + t * 1.4;
      pos.set(x, Math.sin(ang) * rad, Math.cos(ang) * rad);

      const env = Math.sin(t * Math.PI) * Math.pow(Math.max(0, 1 - t), 0.7);
      const sz = Math.max(0.12, s.sizeScale * (0.2 + 0.8 * env));
      scaleVec.set(sz * streakStretch, sz, sz);
      mat4.compose(pos, quat, scaleVec);
      sparks.setMatrixAt(i, mat4);

      if (t < 0.35) {
        sparkColor.copy(cHot).lerp(cMid, t / 0.35);
      } else {
        sparkColor.copy(cMid).lerp(cTail, (t - 0.35) / 0.65);
      }
      sparks.setColorAt(i, sparkColor);
    }

    sparks.instanceMatrix.needsUpdate = true;
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
  };

  update(0);

  group.userData.outerMesh = outerMesh;
  group.userData.innerMesh = innerMesh;
  group.userData.sparksMesh = sparks;
  return { group, update };
}
