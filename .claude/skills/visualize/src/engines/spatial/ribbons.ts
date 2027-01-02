import * as THREE from "three";
import {
  resolveAccentHex,
  type AccentKey,
} from "./materials.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 8: flowRibbon                                                   */
/* -------------------------------------------------------------------------- */

export interface FlowRibbonColorStops {
  start: AccentKey | number;
  mid?: AccentKey | number;
  end?: AccentKey | number;
  midAt?: number;
}

export interface FlowRibbonOptions {
  curves: [number, number, number][][];
  radius?: number;
  color: AccentKey | number;
  colorStops?: FlowRibbonColorStops;
  speed?: number;
  particleCount?: number;
  opacity?: number;
  swirlAmp?: number;
  swirlFreq?: number;
}

export interface FlowRibbonUpdateOptions {
  speedScale?: number;
  opacityScale?: number;
  radiusScale?: number;
  colorHex?: number;
}

export interface FlowRibbonHandle {
  group: THREE.Group;
  update(dt: number, opts?: FlowRibbonUpdateOptions): void;
}

interface FlowParticleState {
  curveIndex: number;
  phase: number;
  swirlPhase: number;
  radialScale: number;
  sizeScale: number;
}

/**
 * Build crossed orthogonal feathered aerodynamic ribbon strips along a 3D spline
 * using parallel-transport frames (zero Frenet twists, soft tapered ends).
 */
function buildAirRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  halfWidth: number,
  curvePhase: number,
): THREE.BufferGeometry {
  const segs = Math.max(12, Math.round(segments));
  const vertsPerStrip = (segs + 1) * 2;
  const totalVerts = vertsPerStrip * 2; // 2 orthogonal crossed strips
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const phases = new Float32Array(totalVerts);
  const indices: number[] = [];

  const points: THREE.Vector3[] = [];
  const tangents: THREE.Vector3[] = [];
  const normA: THREE.Vector3[] = [];
  const normB: THREE.Vector3[] = [];

  const upRef = new THREE.Vector3(0, 1, 0);
  const altRef = new THREE.Vector3(1, 0, 0);
  const prevN = new THREE.Vector3();
  const curN = new THREE.Vector3();
  const curB = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t).normalize();
    points.push(p);
    tangents.push(tan);

    if (i === 0) {
      const ref = Math.abs(tan.dot(upRef)) > 0.9 ? altRef : upRef;
      prevN.crossVectors(tan, ref).normalize();
    } else {
      // Parallel transport previous normal onto plane perpendicular to new tangent
      curN.copy(prevN).addScaledVector(tan, -prevN.dot(tan));
      if (curN.lengthSq() < 1e-8) {
        const ref = Math.abs(tan.dot(upRef)) > 0.9 ? altRef : upRef;
        curN.crossVectors(tan, ref);
      }
      curN.normalize();
      prevN.copy(curN);
    }
    curB.crossVectors(tan, prevN).normalize();
    normA.push(prevN.clone());
    normB.push(curB.clone());
  }

  for (let strip = 0; strip < 2; strip++) {
    const vOffset = strip * vertsPerStrip;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = points[i]!;
      const side = strip === 0 ? normA[i]! : normB[i]!;
      const nrm = strip === 0 ? normB[i]! : normA[i]!;
      // Subtle aerodynamic width taper at intake & exhaust tips
      const endTaper = 0.68 + 0.32 * Math.sin(t * Math.PI);
      const w = halfWidth * endTaper;

      const idx0 = vOffset + i * 2;
      const idx1 = idx0 + 1;

      positions[idx0 * 3] = p.x - side.x * w;
      positions[idx0 * 3 + 1] = p.y - side.y * w;
      positions[idx0 * 3 + 2] = p.z - side.z * w;
      positions[idx1 * 3] = p.x + side.x * w;
      positions[idx1 * 3 + 1] = p.y + side.y * w;
      positions[idx1 * 3 + 2] = p.z + side.z * w;

      normals[idx0 * 3] = nrm.x;
      normals[idx0 * 3 + 1] = nrm.y;
      normals[idx0 * 3 + 2] = nrm.z;
      normals[idx1 * 3] = nrm.x;
      normals[idx1 * 3 + 1] = nrm.y;
      normals[idx1 * 3 + 2] = nrm.z;

      uvs[idx0 * 2] = t;
      uvs[idx0 * 2 + 1] = 0;
      uvs[idx1 * 2] = t;
      uvs[idx1 * 2 + 1] = 1;

      phases[idx0] = curvePhase;
      phases[idx1] = curvePhase;

      if (i < segs) {
        const a = idx0;
        const b = idx1;
        const c = idx0 + 2;
        const d = idx1 + 2;
        indices.push(a, b, d, a, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Feathered 3D aerodynamic airflow ribbons (pure wispy wind-tunnel currents with
 * smooth axial thermal color gradients) + fine luminous wind-mote speed streaks.
 */
export function flowRibbon(opts: FlowRibbonOptions): FlowRibbonHandle {
  const group = new THREE.Group();
  group.name = "flowRibbon";
  group.userData.isFlowRibbon = true;

  if (opts.curves.length === 0) {
    throw new Error("flowRibbon() requires at least one 3D curve.");
  }

  const baseHex = resolveAccentHex(opts.color);
  const hasColorStops = Boolean(opts.colorStops);
  const stopStartHex = opts.colorStops
    ? resolveAccentHex(opts.colorStops.start)
    : baseHex;
  const stopMidHex = opts.colorStops?.mid !== undefined
    ? resolveAccentHex(opts.colorStops.mid)
    : opts.colorStops
      ? stopStartHex
      : baseHex;
  const stopEndHex = opts.colorStops?.end !== undefined
    ? resolveAccentHex(opts.colorStops.end)
    : baseHex;
  const midStop = Math.max(
    0.08,
    Math.min(0.92, opts.colorStops?.midAt ?? 0.5),
  );

  const baseRadius = Math.max(0.005, opts.radius ?? 0.035);
  const baseSpeed = opts.speed ?? 0.55;
  const baseOpacity = opts.opacity ?? 0.28;
  const swirlAmp = opts.swirlAmp ?? baseRadius * 0.75;
  const swirlFreq = opts.swirlFreq ?? 3.0;

  const splineCurves: THREE.CatmullRomCurve3[] = opts.curves.map((pts, i) => {
    if (pts.length < 2) {
      throw new Error(`flowRibbon() curve ${i} requires at least 2 points.`);
    }
    return new THREE.CatmullRomCurve3(
      pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      false,
      "catmullrom",
      0.4,
    );
  });

  const cStart = new THREE.Color(stopStartHex);
  const cMid = new THREE.Color(stopMidHex);
  const cEnd = new THREE.Color(stopEndHex);

  const ribbonVertexShader = /* glsl */ `
    attribute float aPhase;
    varying vec2 vUv;
    varying float vPhase;
    void main() {
      vUv = uv;
      vPhase = aPhase;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const ribbonFragmentShader = /* glsl */ `
    varying vec2 vUv;
    varying float vPhase;
    uniform float uTime;
    uniform float uOpacity;
    uniform vec3 uColorStart;
    uniform vec3 uColorMid;
    uniform vec3 uColorEnd;
    uniform float uMidStop;
    void main() {
      float t = clamp(vUv.x, 0.0, 1.0);
      // Soft Gaussian cross-section: crisp airy core fading smoothly to invisible edges
      float across = abs(vUv.y - 0.5) * 2.0;
      float radial = exp(-across * across * 4.4);
      // Graceful axial intake & exhaust feathering
      float endFade = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.84, 1.0, t));

      // Multi-harmonic animated aerodynamic wind wisps
      float wisp1 = 0.52 + 0.48 * sin(t * 15.0 - uTime * 6.8 + vPhase * 6.28318);
      float wisp2 = 0.62 + 0.38 * sin(t * 27.0 - uTime * 10.6 - vPhase * 4.1);
      float streak = pow(max(0.0, wisp1 * wisp2), 0.72);
      float flowPattern = 0.30 + 0.70 * streak;

      // Smooth 3-stop axial thermal gradient: holds pure start color through intake,
      // warms cleanly through midStop, then shifts decisively into hot end color.
      float s1 = smoothstep(uMidStop * 0.52, uMidStop, t);
      float s2 = smoothstep(uMidStop, min(0.96, uMidStop + 0.22), t);
      vec3 col = mix(uColorStart, uColorMid, s1);
      col = mix(col, uColorEnd, s2);
      // Subtle luminous filament highlight right down the center of the air wisp
      col = mix(col, vec3(1.0), pow(radial, 2.8) * 0.24 * streak);

      float alpha = radial * endFade * flowPattern * uOpacity;
      if (alpha < 0.008) discard;
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
    }
  `;

  const ribbonBaseOpacity = Math.min(0.88, baseOpacity * 1.95 + 0.12);
  const ribbonMat = new THREE.ShaderMaterial({
    vertexShader: ribbonVertexShader,
    fragmentShader: ribbonFragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: ribbonBaseOpacity },
      uColorStart: { value: cStart.clone() },
      uColorMid: { value: cMid.clone() },
      uColorEnd: { value: cEnd.clone() },
      uMidStop: { value: midStop },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  ribbonMat.userData.isFlowRibbon = true;
  ribbonMat.userData.baseOpacity = ribbonBaseOpacity;
  ribbonMat.userData.baseTransparent = true;

  const ribbonHalfWidth = baseRadius * 2.55;
  const tubeMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < splineCurves.length; i++) {
    const curve = splineCurves[i]!;
    const ribbonGeo = buildAirRibbonGeometry(
      curve,
      84,
      ribbonHalfWidth,
      (i * 0.6180339887) % 1,
    );
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.name = `flowRibbon_tube_${i}`;
    ribbonMesh.renderOrder = 3;
    ribbonMesh.userData.isFlowRibbon = true;
    group.add(ribbonMesh);
    tubeMeshes.push(ribbonMesh);
  }

  // Delicate animated wind-mote speed needles riding inside the feathered air ribbons
  const totalParticles = Math.max(
    splineCurves.length,
    Math.round(opts.particleCount ?? splineCurves.length * 8),
  );

  // Ultra-sleek aerodynamic speed filament aligned with +Y local axis
  const streakGeo = new THREE.SphereGeometry(baseRadius * 0.44, 8, 6);
  streakGeo.scale(0.45, 5.2, 0.45);

  const particleBaseOpacity = Math.min(0.76, baseOpacity * 1.65 + 0.16);
  const particleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: particleBaseOpacity,
    depthWrite: false,
  });
  particleMat.userData.isFlowRibbon = true;
  particleMat.userData.baseOpacity = particleBaseOpacity;
  particleMat.userData.baseTransparent = true;

  const instanced = new THREE.InstancedMesh(
    streakGeo,
    particleMat,
    totalParticles,
  );
  instanced.name = "flowRibbon_particles";
  instanced.renderOrder = 4;
  instanced.frustumCulled = false;
  instanced.userData.isFlowRibbon = true;
  group.add(instanced);

  // Deterministic particle distribution across all curves
  const particles: FlowParticleState[] = [];
  for (let i = 0; i < totalParticles; i++) {
    const curveIndex = i % splineCurves.length;
    const indexInCurve = Math.floor(i / splineCurves.length);
    const countInCurve = Math.ceil(
      (totalParticles - curveIndex) / splineCurves.length,
    );
    particles.push({
      curveIndex,
      phase: (indexInCurve + ((curveIndex * 0.37) % 1)) / Math.max(1, countInCurve) % 1,
      swirlPhase: (i * 2.399963229728653) % (Math.PI * 2), // golden angle
      radialScale: 0.45 + 0.55 * ((i * 0.6180339887) % 1),
      sizeScale: 0.78 + 0.42 * (((i + 3) * 0.381966) % 1),
    });
  }

  // Reusable scratch math objects (zero GC churn at 60 fps)
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scaleVec = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const instColor = new THREE.Color();
  let flowTime = 0;

  const smoothstep = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const update = (dt: number, updateOpts: FlowRibbonUpdateOptions = {}): void => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.25)) : 0;
    const speedScale = updateOpts.speedScale ?? 1;
    const opacityScale = Math.max(0, Math.min(2, updateOpts.opacityScale ?? 1));
    const radiusScale = Math.max(0.15, updateOpts.radiusScale ?? 1);

    flowTime += safeDt * baseSpeed * speedScale;
    (ribbonMat.uniforms.uTime as { value: number }).value = flowTime;

    if (updateOpts.colorHex !== undefined) {
      if (hasColorStops) {
        cEnd.setHex(updateOpts.colorHex);
        (ribbonMat.uniforms.uColorEnd as { value: THREE.Color }).value.copy(cEnd);
      } else {
        cStart.setHex(updateOpts.colorHex);
        cMid.setHex(updateOpts.colorHex);
        cEnd.setHex(updateOpts.colorHex);
        (ribbonMat.uniforms.uColorStart as { value: THREE.Color }).value.copy(cStart);
        (ribbonMat.uniforms.uColorMid as { value: THREE.Color }).value.copy(cMid);
        (ribbonMat.uniforms.uColorEnd as { value: THREE.Color }).value.copy(cEnd);
      }
    }

    const focusOpacity =
      typeof group.userData.focusOpacityScale === "number"
        ? group.userData.focusOpacityScale
        : 1;
    const revealAlpha =
      typeof group.userData.revealAlpha === "number"
        ? group.userData.revealAlpha
        : 1;
    const effOpacity = opacityScale * focusOpacity * revealAlpha;

    (ribbonMat.uniforms.uOpacity as { value: number }).value = Math.min(
      0.92,
      ribbonBaseOpacity * effOpacity,
    );
    particleMat.opacity = Math.min(
      0.85,
      (particleMat.userData.baseOpacity as number) * effOpacity,
    );

    const stretchZ = 0.85 + 0.5 * Math.min(2.5, Math.abs(speedScale));

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]!;
      p.phase = (((p.phase + safeDt * baseSpeed * speedScale) % 1) + 1) % 1;

      const curve = splineCurves[p.curveIndex]!;
      curve.getPoint(p.phase, pos);
      curve.getTangent(p.phase, tan).normalize();

      // Orthonormal frame around curve tangent for helical swirl
      const refUp = Math.abs(tan.dot(upVec)) > 0.92 ? altUp : upVec;
      sideA.crossVectors(tan, refUp).normalize();
      sideB.crossVectors(tan, sideA).normalize();

      const swirlAngle = p.swirlPhase + p.phase * Math.PI * 2 * swirlFreq;
      const offsetR = swirlAmp * p.radialScale * radiusScale;
      pos.addScaledVector(sideA, Math.cos(swirlAngle) * offsetR);
      pos.addScaledVector(sideB, Math.sin(swirlAngle) * offsetR);

      // Smooth fade-in and fade-out at ends of streamline
      const edgeTaper = Math.sin(p.phase * Math.PI);
      const s = p.sizeScale * radiusScale * (0.25 + 0.75 * edgeTaper);

      quat.setFromUnitVectors(upVec, tan);
      scaleVec.set(s, s * stretchZ, s);
      mat4.compose(pos, quat, scaleVec);
      instanced.setMatrixAt(i, mat4);

      // Match each wind mote's color to the exact axial thermal stop
      const s1 = smoothstep(midStop * 0.52, midStop, p.phase);
      const s2 = smoothstep(midStop, Math.min(0.96, midStop + 0.22), p.phase);
      instColor.copy(cStart).lerp(cMid, s1).lerp(cEnd, s2);
      instanced.setColorAt(i, instColor);
    }

    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) {
      instanced.instanceColor.needsUpdate = true;
    }
  };

  // Seed initial matrices cleanly before first frame
  update(0);

  group.userData.tubeMeshes = tubeMeshes;
  group.userData.instancedMesh = instanced;

  return { group, update };
}
