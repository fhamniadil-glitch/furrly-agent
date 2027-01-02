import * as THREE from "three";
import {
  type AccentKey,
  resolveAccentHex,
} from "./materials.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 15: airVolume (Diffused Volumetric fBM Airflow Mist)            */
/* -------------------------------------------------------------------------- */

export interface AirVolumeOptions {
  x0: number;
  length: number;
  rInner: number;
  rOuter: number;
  rInnerEnd?: number;
  rOuterEnd?: number;
  intakeFlare?: number;
  color?: AccentKey | number;
  secondaryColor?: AccentKey | number;
  opacity?: number;
  speed?: number;
  puffCount?: number;
  swirl?: number;
}

export interface AirVolumeUpdateOptions {
  speedScale?: number;
  opacityScale?: number;
  colorHex?: number;
  darkMode?: boolean;
}

export interface AirVolumeHandle {
  group: THREE.Group;
  update(dt: number, opts?: AirVolumeUpdateOptions): void;
}

function buildAnnularMistShellGeometry(
  x0: number,
  length: number,
  rStart: number,
  rEnd: number,
  intakeFlare: number,
  axialSegs = 64,
  radialSegs = 56,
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
    const x = x0 + t * length;
    // Aerodynamic intake lip contraction + smooth duct taper + gentle wake expansion
    const intakeCurve = intakeFlare * Math.exp(-Math.pow(t / 0.14, 2.0));
    const midSwell = Math.sin(t * Math.PI) * 0.05 * rStart;
    const wakeSpread = Math.pow(Math.max(0, (t - 0.78) / 0.22), 1.6) * 0.14 * rEnd;
    const r = Math.max(0.02, rStart + (rEnd - rStart) * t + intakeCurve + midSwell + wakeSpread);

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
 * Diffused volumetric aerodynamic air mist: nested seamless 360-degree GLSL fBM
 * wind-tunnel curtains with optical rim-depth weighting + soft billowing Gaussian
 * air-wisp sprites. Zero rigid tube/wire silhouettes; adapts cleanly to Light & Dark.
 */
export function airVolume(opts: AirVolumeOptions): AirVolumeHandle {
  const group = new THREE.Group();
  group.name = "airVolume";
  group.userData.isAirVolume = true;
  group.userData.isFlowRibbon = true; // Inherits Dim & Illuminate + Progressive Reveal

  const length = Math.max(0.2, opts.length);
  const rInner = Math.max(0.02, opts.rInner);
  const rOuter = Math.max(rInner + 0.04, opts.rOuter);
  const rInnerEnd = Math.max(0.02, opts.rInnerEnd ?? rInner);
  const rOuterEnd = Math.max(rInnerEnd + 0.04, opts.rOuterEnd ?? rOuter);
  const intakeFlare = opts.intakeFlare ?? (rOuter - rInner) * 0.28;
  const baseHex = resolveAccentHex(opts.color ?? "cobalt");
  const secHex = resolveAccentHex(opts.secondaryColor ?? 0x7dd3fc);
  const baseOpacity = opts.opacity ?? 0.34;
  const baseSpeed = opts.speed ?? 0.72;
  const swirlStrength = opts.swirl ?? 0.85;

  const shellVert = /* glsl */ `
    attribute float aTheta;
    varying vec2 vUv;
    varying float vTheta;
    varying vec3 vNormalView;
    void main() {
      vUv = uv;
      vTheta = aTheta;
      vNormalView = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const shellFrag = /* glsl */ `
    varying vec2 vUv;
    varying float vTheta;
    varying vec3 vNormalView;
    uniform float uTime;
    uniform float uOpacity;
    uniform float uLayerPhase;
    uniform float uDarkMode;
    uniform float uSwirl;
    uniform vec3 uColor;
    uniform vec3 uSecondary;

    float hash3(vec3 p) {
      p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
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
      float a = 0.54;
      for (int i = 0; i < 4; i++) {
        v += a * noise3(p);
        p = p * 2.05 + vec3(1.7, 3.1, 2.3);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      float t = clamp(vUv.x, 0.0, 1.0);
      float theta = vTheta + t * uSwirl;

      // Seamless 3D periodic cylindrical coordinates -> zero UV seam!
      vec3 coord = vec3(
        t * 3.4 - uTime * 1.15 + uLayerPhase * 2.1,
        sin(theta) * 1.65 + uLayerPhase,
        cos(theta) * 1.65 - uLayerPhase
      );
      // Domain warp for organic wind-tunnel smoke wisps
      float w1 = fbm(coord * 0.9);
      vec3 warped = coord + vec3(w1 * 0.65, (w1 - 0.5) * 0.75, (0.5 - w1) * 0.75);
      float mist = fbm(warped);
      // Elongated silk airflow streaks along flow axis
      float silk = fbm(vec3(t * 2.0 - uTime * 1.65, sin(theta) * 3.4, cos(theta) * 3.4));
      float density = smoothstep(0.24, 0.84, mist * 0.64 + silk * 0.44);

      // Optical volume thickness: thicker when grazing curved duct walls (top/bottom),
      // gossamer-clear looking straight through the front cutaway window!
      float nz = abs(normalize(vNormalView).z);
      float opticalDepth = mix(1.22, 0.28, pow(nz, 1.15));

      // Smooth axial feather at intake & trailing wake
      float endFade = smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.74, 1.0, t));

      vec3 lightCol = mix(uColor, uSecondary, clamp(silk * 0.52, 0.0, 1.0));
      vec3 darkCol = mix(uColor, uSecondary, clamp(0.28 + silk * 0.68, 0.0, 1.0)) * 1.18;
      vec3 col = mix(lightCol, darkCol, uDarkMode);

      float alpha = density * opticalDepth * endFade * uOpacity * mix(1.0, 1.12, uDarkMode);
      if (alpha < 0.006) discard;
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.52));
    }
  `;

  const shellMaterials: THREE.ShaderMaterial[] = [];
  const shellFracs = [0.22, 0.56, 0.88];
  const shellWeights = [0.42, 0.58, 0.48];
  for (let i = 0; i < shellFracs.length; i++) {
    const f = shellFracs[i]!;
    const rS = rInner + (rOuter - rInner) * f;
    const rE = rInnerEnd + (rOuterEnd - rInnerEnd) * f;
    const geo = buildAnnularMistShellGeometry(
      opts.x0,
      length,
      rS,
      rE,
      intakeFlare * (0.45 + 0.55 * f),
    );
    const mat = new THREE.ShaderMaterial({
      vertexShader: shellVert,
      fragmentShader: shellFrag,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: baseOpacity * shellWeights[i]! },
        uLayerPhase: { value: i * 1.43 },
        uDarkMode: { value: 0 },
        uSwirl: { value: swirlStrength },
        uColor: { value: new THREE.Color(baseHex) },
        uSecondary: { value: new THREE.Color(secHex) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.userData.isAirVolume = true;
    mat.userData.layerWeight = shellWeights[i]!;
    shellMaterials.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `airVolume_shell_${i}`;
    mesh.renderOrder = 3;
    mesh.userData.isAirVolume = true;
    group.add(mesh);
  }

  // Soft billowing Gaussian vapor puffs drifting helically through the duct
  const puffCount = Math.max(16, Math.round(opts.puffCount ?? 150));
  const puffPositions = new Float32Array(puffCount * 3);
  const puffSizes = new Float32Array(puffCount);
  const puffAlphas = new Float32Array(puffCount);

  interface AirPuffState {
    phase: number;
    angle: number;
    radialFrac: number;
    speedJitter: number;
    size: number;
    wobble: number;
  }

  const puffs: AirPuffState[] = [];
  for (let i = 0; i < puffCount; i++) {
    puffs.push({
      phase: (i * 0.6180339887) % 1,
      angle: (i * 2.399963229728653) % (Math.PI * 2),
      radialFrac: 0.14 + 0.78 * (((i * 7 + 3) * 0.381966) % 1),
      speedJitter: 0.78 + 0.44 * (((i * 11 + 5) * 0.271828) % 1),
      size: 46 + 44 * (((i * 13 + 2) * 0.414213) % 1),
      wobble: (i * 1.73) % (Math.PI * 2),
    });
  }

  const puffGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(puffPositions, 3);
  const sizeAttr = new THREE.BufferAttribute(puffSizes, 1);
  const alphaAttr = new THREE.BufferAttribute(puffAlphas, 1);
  puffGeo.setAttribute("position", posAttr);
  puffGeo.setAttribute("aSize", sizeAttr);
  puffGeo.setAttribute("aAlpha", alphaAttr);

  const puffVert = /* glsl */ `
    attribute float aSize;
    attribute float aAlpha;
    varying float vAlpha;
    uniform float uPixelRatio;
    void main() {
      vAlpha = aAlpha;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = clamp(aSize * uPixelRatio, 12.0, 150.0);
    }
  `;

  const puffFrag = /* glsl */ `
    varying float vAlpha;
    uniform float uOpacity;
    uniform float uDarkMode;
    uniform vec3 uColor;
    uniform vec3 uSecondary;
    void main() {
      // Wide, ultra-soft velocity-stretched Gaussian vapor wisp (zero blotchy dots)
      vec2 p = (gl_PointCoord - 0.5) * 2.0;
      p.x *= 0.62;
      p.y *= 1.18;
      float r2 = dot(p, p);
      if (r2 > 1.0) discard;
      float soft = exp(-r2 * 2.8) * pow(1.0 - r2, 1.5);
      vec3 col = mix(mix(uColor, uSecondary, 0.36), mix(uColor, uSecondary, 0.72) * 1.15, uDarkMode);
      float a = soft * vAlpha * uOpacity;
      if (a < 0.004) discard;
      gl_FragColor = vec4(col, clamp(a, 0.0, 0.16));
    }
  `;

  const puffMat = new THREE.ShaderMaterial({
    vertexShader: puffVert,
    fragmentShader: puffFrag,
    uniforms: {
      uPixelRatio: {
        value: typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1,
      },
      uOpacity: { value: baseOpacity * 0.52 },
      uDarkMode: { value: 0 },
      uColor: { value: new THREE.Color(baseHex) },
      uSecondary: { value: new THREE.Color(secHex) },
    },
    transparent: true,
    depthWrite: false,
  });
  puffMat.userData.isAirVolume = true;

  const points = new THREE.Points(puffGeo, puffMat);
  points.name = "airVolume_puffs";
  points.renderOrder = 4;
  points.frustumCulled = false;
  points.userData.isAirVolume = true;
  group.add(points);

  let simTime = 0;

  const update = (dt: number, updateOpts: AirVolumeUpdateOptions = {}): void => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.25)) : 0;
    const speedScale = updateOpts.speedScale ?? 1;
    const opacityScale = Math.max(0, Math.min(2, updateOpts.opacityScale ?? 1));

    simTime += safeDt * baseSpeed * speedScale;

    if (updateOpts.colorHex !== undefined) {
      for (const sm of shellMaterials) {
        (sm.uniforms.uColor as { value: THREE.Color }).value.setHex(updateOpts.colorHex);
      }
      (puffMat.uniforms.uColor as { value: THREE.Color }).value.setHex(updateOpts.colorHex);
    }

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

    for (const sm of shellMaterials) {
      (sm.uniforms.uTime as { value: number }).value = simTime;
      (sm.uniforms.uDarkMode as { value: number }).value = darkFlag;
      const w = (sm.userData.layerWeight as number) ?? 0.5;
      (sm.uniforms.uOpacity as { value: number }).value = effOpacity * w;
    }

    (puffMat.uniforms.uDarkMode as { value: number }).value = darkFlag;
    (puffMat.uniforms.uOpacity as { value: number }).value = effOpacity * 0.28;

    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i]!;
      p.phase = (((p.phase + safeDt * baseSpeed * 0.58 * speedScale * p.speedJitter) % 1) + 1) % 1;
      const t = p.phase;
      const x = opts.x0 + t * length;

      const rIn = rInner + (rInnerEnd - rInner) * t;
      const rOut = rOuter + (rOuterEnd - rOuter) * t;
      const intakeC = intakeFlare * Math.exp(-Math.pow(t / 0.14, 2.0));
      const wakeS = Math.pow(Math.max(0, (t - 0.78) / 0.22), 1.6) * 0.18 * rOut;
      const r = rIn + (rOut - rIn) * p.radialFrac + intakeC * p.radialFrac + wakeS;

      const ang = p.angle + t * swirlStrength * 0.9 + Math.sin(simTime * 1.4 + p.wobble) * 0.08;
      puffPositions[i * 3] = x;
      puffPositions[i * 3 + 1] = Math.sin(ang) * r;
      puffPositions[i * 3 + 2] = Math.cos(ang) * r;

      const edgeFade = Math.sin(t * Math.PI);
      puffSizes[i] = p.size * (0.72 + 0.55 * t);
      puffAlphas[i] = Math.pow(Math.max(0, edgeFade), 0.75);
    }

    posAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    puffGeo.computeBoundingSphere();
  };

  update(0);

  group.userData.shellMaterials = shellMaterials;
  group.userData.puffMaterial = puffMat;
  group.userData.points = points;
  return { group, update };
}
