import * as THREE from "three";
import {
  type AccentKey,
  resolveAccentHex,
} from "./materials.ts";

/* -------------------------------------------------------------------------- */
/*  Primitive 12: mistCone                                                    */
/* -------------------------------------------------------------------------- */

export interface MistConeOptions {
  origin: [number, number, number];
  length: number;
  startRadius?: number;
  endRadius?: number;
  count?: number;
  color?: AccentKey | number;
  speed?: number;
  dropletRadius?: number;
  opacity?: number;
  direction?: [number, number, number];
}

export interface MistConeUpdateOptions {
  speedScale?: number;
  dropletScale?: number;
  spreadScale?: number;
  opacityScale?: number;
  gravitySag?: number;
  colorHex?: number;
}

export interface MistConeHandle {
  group: THREE.Group;
  update(dt: number, opts?: MistConeUpdateOptions): void;
}

interface MistDropletState {
  phase: number;
  angle: number;
  radialFrac: number;
  speedJitter: number;
  sizeJitter: number;
  wobblePhase: number;
}

/**
 * Animated 3D instanced aerosol/spray dispersion cone bursting from an origin
 * along a direction (default +X) with zero per-frame allocations.
 */
export function mistCone(opts: MistConeOptions): MistConeHandle {
  const group = new THREE.Group();
  group.name = "mistCone";
  group.userData.isMistCone = true;

  const originVec = new THREE.Vector3(...opts.origin);
  const dirVec = new THREE.Vector3(...(opts.direction ?? [1, 0, 0]));
  if (dirVec.lengthSq() < 1e-8) {
    dirVec.set(1, 0, 0);
  } else {
    dirVec.normalize();
  }

  const length = Math.max(0.1, opts.length);
  const startRadius = Math.max(0.005, opts.startRadius ?? 0.04);
  const endRadius = Math.max(startRadius + 0.02, opts.endRadius ?? 0.95);
  const count = Math.max(4, Math.round(opts.count ?? 90));
  const baseHex = resolveAccentHex(opts.color ?? "gold");
  const baseSpeed = opts.speed ?? 0.9;
  const dropletRadius = Math.max(0.006, opts.dropletRadius ?? 0.042);
  const baseOpacity = opts.opacity ?? 0.72;

  // Orthonormal basis perpendicular to spray direction
  const refUp = Math.abs(dirVec.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const sideU = new THREE.Vector3().crossVectors(dirVec, refUp).normalize();
  const sideV = new THREE.Vector3().crossVectors(dirVec, sideU).normalize();

  // Subtle translucent atmospheric mist veil cone
  const veilGeo = new THREE.CylinderGeometry(endRadius, startRadius, length, 28, 1, true);
  veilGeo.translate(0, length * 0.5, 0);
  const veilQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirVec);
  const veilMat = new THREE.MeshStandardMaterial({
    color: baseHex,
    emissive: baseHex,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.0,
    transparent: true,
    opacity: 0.065,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  veilMat.userData.isMistCone = true;
  veilMat.userData.baseOpacity = 0.065;
  veilMat.userData.baseTransparent = true;

  const veilMesh = new THREE.Mesh(veilGeo, veilMat);
  veilMesh.name = "mistCone_veil";
  veilMesh.position.copy(originVec);
  veilMesh.quaternion.copy(veilQuat);
  veilMesh.renderOrder = 5;
  veilMesh.userData.isMistCone = true;
  group.add(veilMesh);

  // Instanced 3D droplets
  const dropletGeo = new THREE.SphereGeometry(dropletRadius, 10, 8);
  const dropletMat = new THREE.MeshStandardMaterial({
    color: baseHex,
    emissive: baseHex,
    emissiveIntensity: 0.55,
    roughness: 0.22,
    metalness: 0.05,
    transparent: true,
    opacity: baseOpacity,
    depthWrite: false,
  });
  dropletMat.userData.isMistCone = true;
  dropletMat.userData.baseOpacity = baseOpacity;
  dropletMat.userData.baseTransparent = true;

  const instanced = new THREE.InstancedMesh(dropletGeo, dropletMat, count);
  instanced.name = "mistCone_droplets";
  instanced.renderOrder = 6;
  instanced.frustumCulled = false;
  instanced.userData.isMistCone = true;
  group.add(instanced);

  // Deterministic quasi-random particle traits (golden-angle spiral distribution)
  const droplets: MistDropletState[] = [];
  for (let i = 0; i < count; i++) {
    const h1 = ((i + 0.5) * 0.61803398875) % 1;
    const h2 = ((i + 1) * 0.38196601125) % 1;
    const h3 = ((i + 7) * 0.75487766625) % 1;
    droplets.push({
      phase: (i / count + h1 * 0.15) % 1,
      angle: (i * 2.399963229728653) % (Math.PI * 2),
      radialFrac: 0.14 + 0.86 * Math.sqrt(h2),
      speedJitter: 0.8 + 0.42 * h3,
      sizeJitter: 0.64 + 0.72 * ((i * 0.56984029099) % 1),
      wobblePhase: (i * 1.913) % (Math.PI * 2),
    });
  }

  // Reusable scratch objects (zero per-frame allocations)
  const pos = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(1, 0, 0),
    dirVec,
  );
  let simTime = 0;

  const update = (dt: number, updateOpts: MistConeUpdateOptions = {}): void => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.25)) : 0;
    simTime += safeDt;

    const speedScale = updateOpts.speedScale ?? 1;
    const dropletScale = Math.max(0.15, updateOpts.dropletScale ?? 1);
    const spreadScale = Math.max(0.15, updateOpts.spreadScale ?? 1);
    const opacityScale = Math.max(0, Math.min(2, updateOpts.opacityScale ?? 1));
    const gravitySag = updateOpts.gravitySag ?? 0;

    if (updateOpts.colorHex !== undefined) {
      dropletMat.color.setHex(updateOpts.colorHex);
      dropletMat.emissive.setHex(updateOpts.colorHex);
      veilMat.color.setHex(updateOpts.colorHex);
      veilMat.emissive.setHex(updateOpts.colorHex);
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

    dropletMat.opacity = Math.min(0.98, baseOpacity * effOpacity);
    veilMat.opacity = Math.min(0.22, 0.065 * effOpacity * Math.min(1.4, spreadScale));
    veilMesh.scale.set(spreadScale, 1, spreadScale);

    for (let i = 0; i < droplets.length; i++) {
      const p = droplets[i]!;
      p.phase =
        (((p.phase + safeDt * baseSpeed * speedScale * p.speedJitter) % 1) + 1) %
        1;
      const t = p.phase;

      // Fast burst near nozzle, slight aerodynamic drag expansion farther out
      const dist = length * Math.pow(t, 0.88);
      const coneR =
        startRadius +
        (endRadius * spreadScale - startRadius) * Math.pow(t, 0.86);
      const radial = coneR * p.radialFrac;

      const swirl = p.angle + t * 0.65 + Math.sin(simTime * 2.2 + p.wobblePhase) * 0.08;
      pos.copy(originVec).addScaledVector(dirVec, dist);
      pos.addScaledVector(sideU, Math.cos(swirl) * radial);
      pos.addScaledVector(sideV, Math.sin(swirl) * radial);
      if (gravitySag !== 0) {
        pos.y -= gravitySag * t * t;
      }

      // Smooth fade envelope at birth & far edge, strictly positive for clean matrices
      const birth = Math.min(1, t / 0.09);
      const fade = Math.pow(Math.max(0.001, 1 - t), 0.42);
      const s = Math.max(0.08, p.sizeJitter * dropletScale * (0.18 + 0.82 * birth * fade));
      const stretch = t < 0.25 ? 1 + (1 - t / 0.25) * 0.65 : 1;

      scaleVec.set(s * stretch, s, s);
      mat4.compose(pos, quat, scaleVec);
      instanced.setMatrixAt(i, mat4);
    }

    instanced.instanceMatrix.needsUpdate = true;
  };

  // Seed initial droplet matrices cleanly
  update(0);

  group.userData.instancedMesh = instanced;
  group.userData.veilMesh = veilMesh;
  return { group, update };
}
