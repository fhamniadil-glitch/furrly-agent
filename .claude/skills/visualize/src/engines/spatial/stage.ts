import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
  ACCENT_TOKENS,
  type AccentKey,
  type StudioTheme,
  ARCHITECTURAL_EDGE_COLOR,
  ARCHITECTURAL_EDGE_OPACITY,
  ARCHITECTURAL_EDGE_DIM_OPACITY,
  ARCHITECTURAL_EDGE_FOCUS_OPACITY,
} from "./materials.ts";
import { createLighting } from "./lighting.ts";
import {
  type CameraPresetConfig,
  type StudioStageOptions,
  type RegisterPartOptions,
  type ScreenBounds,
  type ProjectedAnchor,
  type StudioStage,
} from "./types.ts";
import {
  projectObjectAnchor,
  measureSubjectBounds,
} from "./projection.ts";
import {
  DEFAULT_CAMERA_PRESETS,
  type CameraTransition,
  createCamera,
  createOrbitControls,
} from "./camera.ts";

interface MaterialEntry {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseOpacity: number;
  baseTransparent: boolean;
  baseMetalness: number;
  baseRoughness: number;
  isFlame: boolean;
  isFlowRibbon: boolean;
  isGlass: boolean;
  isLiquid: boolean;
  isGas: boolean;
  isMistCone: boolean;
  lockColor: boolean;
}

interface EdgeEntry {
  material: THREE.LineBasicMaterial;
  baseColor: THREE.Color;
  baseOpacity: number;
}

interface RegisteredPart {
  id: string;
  object: THREE.Object3D;
  anchor?: THREE.Vector3;
  accent: AccentKey;
  inferred: boolean;
  baseScale: THREE.Vector3;
  materials: MaterialEntry[];
  shaderFlames: THREE.ShaderMaterial[];
  edges: EdgeEntry[];
  dynamicSubgroups: THREE.Object3D[];
  revealTarget: number;
  revealAlpha: number;
  wasRevealing: boolean;
  focusWeight: number;
  dimWeight: number;
  /** 1 when solid, near 0 while drawn as an outline. */
  solid: number;
  /** Seconds before this part builds back, and its place from left to right. */
  buildDelay: number;
  buildOrder: number;
  targetAccentHex: number;
}

export function createStudioStage(
  canvas: HTMLCanvasElement,
  opts: StudioStageOptions = {},
): StudioStage {
  const frustumSize = opts.frustumSize ?? 7.5;
  const pixelRatioCap = opts.pixelRatioCap ?? 2;
  let currentTheme: StudioTheme = opts.theme ?? "light";

  const presets: Record<string, CameraPresetConfig> = {
    ...DEFAULT_CAMERA_PRESETS,
    ...(opts.cameraPresets ?? {}),
  };
  const initialCameraName = opts.initialCamera ?? "hero";

  // Scene & Root Group
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = "studio_root";
  scene.add(root);

  // Renderer
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // Detect software CPU rasterizers (SwiftShader / llvmpipe in headless CI) so 2048 shadow maps
  // and multi-pass GTAO + 4x MSAA HalfFloat don't choke 2-core CI runners while real GPUs keep full KeyShot Peak.
  const glCtx = renderer.getContext();
  const dbgExt = glCtx?.getExtension("WEBGL_debug_renderer_info");
  const glRendererName = String(
    dbgExt
      ? glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL)
      : glCtx?.getParameter(glCtx.RENDERER) ?? "",
  );
  const isSoftwareRenderer = /swiftshader|llvmpipe|softpipe|mesa offscreen|software/i.test(
    glRendererName,
  );

  const { pmrem, envTarget, keyLight, fillLight, rimLight, hemiLight } =
    createLighting(renderer, scene, isSoftwareRenderer);
  const { camera, getViewportSize, initW, initH } = createCamera(canvas, opts, frustumSize);

  // Real-time GTAO Crevice Occlusion + 4x MSAA EffectComposer + OutputPass (WebGL2)
  const lightGtaoIntensity = opts.gtaoIntensity ?? 0.54;
  const darkGtaoIntensity = Math.min(0.68, lightGtaoIntensity * 0.78);
  let composer: EffectComposer | null = null;
  let composerTarget: THREE.WebGLRenderTarget | null = null;
  let gtaoPass: GTAOPass | null = null;
  let outputPass: OutputPass | null = null;

  if (opts.gtao !== false && renderer.capabilities.isWebGL2 && !isSoftwareRenderer) {
    composerTarget = new THREE.WebGLRenderTarget(initW, initH, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    composer = new EffectComposer(renderer, composerTarget);
    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    gtaoPass = new GTAOPass(scene, camera, initW, initH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity =
      currentTheme === "dark" ? darkGtaoIntensity : lightGtaoIntensity;
    gtaoPass.updateGtaoMaterial({
      radius: opts.gtaoRadius ?? 0.3,
      distanceExponent: 1.4,
      thickness: 0.9,
      scale: 1.0,
      samples: 16,
      distanceFallOff: 0.85,
      screenSpaceRadius: false,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 4,
      radiusExponent: 1.5,
      rings: 2,
      samples: 12,
    });

    // Exclude shadow planes, glass, volumetric ribbons/plumes, lines, and
    // depthWrite:false transparent helpers from GTAO's depth/normal prepass.
    const gtaoInternal = gtaoPass as unknown as {
      _visibilityCache: THREE.Object3D[];
      _overrideVisibility: () => void;
    };
    gtaoInternal._overrideVisibility = () => {
      const cache = gtaoInternal._visibilityCache;
      scene.traverse((obj) => {
        if (!obj.visible) return;
        const ud = obj.userData;
        if (
          ud.isBaseMount ||
          ud.isFlowRibbon ||
          ud.isAirVolume ||
          ud.isJetPlume ||
          ud.isMistCone ||
          ud.isGlass ||
          ud.isLiquid ||
          ud.isGas ||
          ud.isFlame
        ) {
          obj.visible = false;
          cache.push(obj);
          return;
        }
        const anyObj = obj as THREE.Object3D & {
          isPoints?: boolean;
          isSprite?: boolean;
          isLine?: boolean;
          isLine2?: boolean;
        };
        if (anyObj.isPoints || anyObj.isSprite || anyObj.isLine || anyObj.isLine2) {
          obj.visible = false;
          cache.push(obj);
          return;
        }
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material)
            ? obj.material
            : [obj.material];
          const isTransparentOnly =
            mats.length > 0 &&
            mats.every(
              (m) => m && (m.transparent === true || m.depthWrite === false),
            );
          if (isTransparentOnly) {
            obj.visible = false;
            cache.push(obj);
          }
        }
      });
    };

    composer.addPass(gtaoPass);
    outputPass = new OutputPass();
    composer.addPass(outputPass);
  }

  const controls = createOrbitControls(camera, canvas);
  let cameraTransition: CameraTransition | null = null;
  const onControlStart = (): void => {
    // Immediately yield Director camera transition when the user drags/zooms.
    cameraTransition = null;
  };
  controls.addEventListener("start", onControlStart);

  // Position initial camera immediately (no initial swoop)
  const initPreset = presets[initialCameraName] ?? DEFAULT_CAMERA_PRESETS.hero!;
  camera.position.set(...initPreset.position);
  controls.target.set(...initPreset.target);
  camera.zoom = initPreset.zoom ?? 1.0;
  camera.updateProjectionMatrix();
  controls.update();

  // Registered parts & state
  const parts = new Map<string, RegisteredPart>();
  const claimedMaterials = new Set<THREE.Material>();
  let focusedIds: Set<string> | null = null;
  // Outline mode shown while an answer is being prepared.
  const OUTLINE_SOLID = 0.1;
  let working = false;
  let workClock = 0;
  const outlineColor = new THREE.Color();
  let steelTarget = 0;
  let steel = 0;
  const steelColor = new THREE.Color();
  let focusAccentOverrides: Record<string, AccentKey> = {};

  // Scratch colors & vectors (avoid allocations per frame)
  const tmpColor = new THREE.Color();
  const accentColor = new THREE.Color();
  const dimTargetLight = new THREE.Color(0xe6e4dc);
  const dimTargetDark = new THREE.Color(0x6b6f78);
  const blackColor = new THREE.Color(0x000000);

  const applyThemeToScene = (theme: StudioTheme): void => {
    currentTheme = theme;
    if (theme === "dark") {
      scene.background = new THREE.Color(0x111317);
      scene.environmentIntensity = 0.55;
      keyLight.intensity = 2.15;
      fillLight.intensity = 0.62;
      rimLight.intensity = 1.05;
      hemiLight.color.setHex(0xd8dde8);
      hemiLight.groundColor.setHex(0x1e222b);
      hemiLight.intensity = 0.42;
    } else {
      scene.background = new THREE.Color(0xf6f5f0);
      scene.environmentIntensity = 0.72;
      keyLight.intensity = 1.85;
      fillLight.intensity = 0.75;
      rimLight.intensity = 0.52;
      hemiLight.color.setHex(0xf8f7f2);
      hemiLight.groundColor.setHex(0xc8c5bc);
      hemiLight.intensity = 0.68;
    }

    if (gtaoPass) {
      gtaoPass.blendIntensity =
        theme === "dark" ? darkGtaoIntensity : lightGtaoIntensity;
    }

    // Update baseMount & theme-adaptive volumetric airflow / jet plume materials
    scene.traverse((obj) => {
      if (obj.userData.isAirVolume || obj.userData.isJetPlume) {
        obj.userData.darkMode = theme === "dark" ? 1 : 0;
      }
      if (obj.userData.isBaseMount) {
        const shadowMat = obj.userData.shadowMaterial as
          | THREE.ShadowMaterial
          | undefined;
        const contactMat = obj.userData.contactMaterial as
          | THREE.ShaderMaterial
          | undefined;
        const ringMat = obj.userData.ringMaterial as
          | THREE.LineBasicMaterial
          | undefined;
        if (shadowMat) {
          shadowMat.opacity = theme === "dark" ? 0.12 : 0.04;
          shadowMat.color.setHex(theme === "dark" ? 0x050608 : 0x181a1f);
        }
        if (contactMat && contactMat.uniforms) {
          const uColor = contactMat.uniforms.uColor as { value: THREE.Color } | undefined;
          const uOpacity = contactMat.uniforms.uOpacity as { value: number } | undefined;
          if (uColor) uColor.value.setHex(theme === "dark" ? 0x040507 : 0x181a1f);
          if (uOpacity) uOpacity.value = theme === "dark" ? 0.44 : 0.2;
        }
        if (ringMat) {
          ringMat.color.setHex(
            theme === "dark" ? 0xffffff : ARCHITECTURAL_EDGE_COLOR,
          );
          ringMat.opacity = theme === "dark" ? 0.12 : 0.09;
        }
      }
    });
  };

  applyThemeToScene(currentTheme);

  const resize = (): void => {
    const { width, height } = getViewportSize();
    const aspect = width / height;
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = aspect;
    } else {
      camera.left = (-frustumSize * aspect) / 2;
      camera.right = (frustumSize * aspect) / 2;
      camera.top = frustumSize / 2;
      camera.bottom = -frustumSize / 2;
    }
    camera.updateProjectionMatrix();

    const dpr =
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const clampedDpr = isSoftwareRenderer ? 1 : Math.min(dpr, pixelRatioCap);
    renderer.setPixelRatio(clampedDpr);
    renderer.setSize(width, height, false);
    if (composer) {
      composer.setPixelRatio(clampedDpr);
      composer.setSize(width, height);
    }
  };

  resize();

  const registerPart = (
    id: string,
    obj: THREE.Object3D,
    partOpts: RegisterPartOptions = {},
  ): void => {
    if (!obj.parent) {
      root.add(obj);
    }

    const materialEntries: MaterialEntry[] = [];
    const shaderFlames: THREE.ShaderMaterial[] = [];
    const edgeEntries: EdgeEntry[] = [];
    const dynamicSubgroups: THREE.Object3D[] = [];
    const seenMat = new Set<THREE.Material>();

    obj.traverse((child) => {
      if (
        child.userData.isFlowRibbon ||
        child.userData.isMistCone ||
        child.userData.isAirVolume ||
        child.userData.isJetPlume
      ) {
        if (child.userData.isAirVolume || child.userData.isJetPlume) {
          child.userData.darkMode = currentTheme === "dark" ? 1 : 0;
        }
        dynamicSubgroups.push(child);
      }
      if (child instanceof THREE.Mesh) {
        const mats = Array.isArray(child.material)
          ? child.material
          : [child.material];
        const nextMats = mats.map((m) => {
          if (m instanceof THREE.ShaderMaterial && m.userData.isShaderFlame) {
            let targetShader = m;
            if (claimedMaterials.has(m)) {
              targetShader = m.clone();
              targetShader.userData = { ...m.userData };
            }
            claimedMaterials.add(targetShader);
            if (!seenMat.has(targetShader)) {
              seenMat.add(targetShader);
              shaderFlames.push(targetShader);
            }
            return targetShader;
          }
          if (!(m instanceof THREE.MeshStandardMaterial)) return m;
          let targetMat = m;
          if (claimedMaterials.has(m)) {
            targetMat = m.clone();
            targetMat.userData = { ...m.userData };
          }
          claimedMaterials.add(targetMat);
          const isInferredMat = Boolean(partOpts.inferred || targetMat.userData.isInferred);
          if (isInferredMat) {
            const infOp = Math.min(
              typeof targetMat.userData.baseOpacity === "number"
                ? (targetMat.userData.baseOpacity as number)
                : targetMat.opacity,
              0.52,
            );
            targetMat.transparent = true;
            targetMat.opacity = infOp;
            targetMat.depthWrite = false;
            targetMat.roughness = Math.max(targetMat.roughness, 0.56);
            targetMat.userData.baseOpacity = infOp;
            targetMat.userData.baseTransparent = true;
            targetMat.userData.isInferred = true;
          }
          if (!seenMat.has(targetMat)) {
            seenMat.add(targetMat);
            materialEntries.push({
              material: targetMat,
              baseColor: targetMat.color.clone(),
              baseOpacity:
                typeof targetMat.userData.baseOpacity === "number"
                  ? targetMat.userData.baseOpacity
                  : targetMat.opacity,
              baseTransparent:
                typeof targetMat.userData.baseTransparent === "boolean"
                  ? targetMat.userData.baseTransparent
                  : targetMat.transparent,
              baseMetalness: targetMat.metalness ?? 0,
              baseRoughness: targetMat.roughness ?? 1,
              isFlame: Boolean(
                child.userData.isFlame || targetMat.userData.isFlame,
              ),
              isFlowRibbon: Boolean(
                obj.userData.isFlowRibbon ||
                  child.userData.isFlowRibbon ||
                  targetMat.userData.isFlowRibbon,
              ),
              isGlass: Boolean(
                obj.userData.isGlass ||
                  child.userData.isGlass ||
                  targetMat.userData.isGlass,
              ),
              isLiquid: Boolean(
                obj.userData.isLiquid ||
                  child.userData.isLiquid ||
                  targetMat.userData.isLiquid,
              ),
              isGas: Boolean(
                obj.userData.isGas ||
                  child.userData.isGas ||
                  targetMat.userData.isGas,
              ),
              isMistCone: Boolean(
                obj.userData.isMistCone ||
                  child.userData.isMistCone ||
                  targetMat.userData.isMistCone,
              ),
              lockColor: Boolean(
                child.userData.lockColor || targetMat.userData.lockColor,
              ),
            });
          }
          return targetMat;
        });

        child.material = Array.isArray(child.material)
          ? nextMats
          : (nextMats[0] ?? child.material);
      } else if (
        child instanceof THREE.LineSegments &&
        child.userData.isArchitecturalEdge &&
        child.material instanceof THREE.LineBasicMaterial
      ) {
        let edgeMat = child.material;
        if (claimedMaterials.has(edgeMat)) {
          edgeMat = edgeMat.clone();
          edgeMat.userData = { ...child.material.userData };
          child.material = edgeMat;
        }
        claimedMaterials.add(edgeMat);
        if (partOpts.inferred) {
          edgeMat.color.setHex(0x52647c);
          edgeMat.userData.baseOpacity = Math.max(
            typeof edgeMat.userData.baseOpacity === "number"
              ? (edgeMat.userData.baseOpacity as number)
              : ARCHITECTURAL_EDGE_OPACITY,
            0.34,
          );
        }
        edgeEntries.push({
          material: edgeMat,
          baseColor: edgeMat.color.clone(),
          baseOpacity:
            typeof edgeMat.userData.baseOpacity === "number"
              ? edgeMat.userData.baseOpacity
              : ARCHITECTURAL_EDGE_OPACITY,
        });
      }
    });

    const accent: AccentKey = partOpts.accent ?? "orange";
    const inferred = Boolean(
      partOpts.inferred || materialEntries.some((m) => Boolean(m.material.userData.isInferred)),
    );
    const entry: RegisteredPart = {
      id,
      object: obj,
      anchor: partOpts.anchor
        ? new THREE.Vector3(...partOpts.anchor)
        : undefined,
      accent,
      inferred,
      baseScale: obj.scale.clone(),
      materials: materialEntries,
      shaderFlames,
      edges: edgeEntries,
      dynamicSubgroups,
      revealTarget: 1,
      revealAlpha: 1,
      wasRevealing: false,
      focusWeight: 0,
      dimWeight: 0,
      solid: working ? OUTLINE_SOLID : 1,
      buildDelay: 0,
      buildOrder: 0,
      targetAccentHex: ACCENT_TOKENS[accent],
    };

    parts.set(id, entry);
  };

  const getRegisteredIds = (): string[] => Array.from(parts.keys());
  const getInferredIds = (): string[] =>
    Array.from(parts.values())
      .filter((p) => p.inferred)
      .map((p) => p.id);
  /** Parts the scene is keeping out of sight, such as a second machine. */
  const getAbsentIds = (): string[] =>
    Array.from(parts.values())
      .filter((p) => p.object.userData.hiddenBySim)
      .map((p) => p.id);
  const getCameraPresets = (): string[] => Object.keys(presets);

  const _cornerVec = new THREE.Vector3();
  const getSubjectBounds = (): ScreenBounds | null =>
    measureSubjectBounds(root, camera, parts.values(), getViewportSize(), _cornerVec);

  const setFocus = (
    ids: string[] | null,
    accentOverrides: Record<string, AccentKey> = {},
  ): void => {
    focusAccentOverrides = { ...accentOverrides };
    if (!ids || ids.length === 0) {
      focusedIds = null;
      return;
    }
    for (const id of ids) {
      if (!parts.has(id)) {
        console.error(`[engine-a] Unknown focus part id "${id}"`);
      }
    }
    focusedIds = new Set(ids);
    for (const part of parts.values()) {
      const override = focusAccentOverrides[part.id];
      const accentKey = override ?? part.accent;
      part.targetAccentHex = ACCENT_TOKENS[accentKey];
    }
  };

  const setReveal = (ids: string[] | null): void => {
    if (ids === null) {
      for (const part of parts.values()) {
        part.revealTarget = 1;
      }
      return;
    }
    for (const id of ids) {
      if (!parts.has(id)) {
        console.error(`[engine-a] Unknown reveal part id "${id}"`);
      }
    }
    const revealed = new Set(ids);
    for (const part of parts.values()) {
      part.revealTarget = revealed.has(part.id) ? 1 : 0;
    }
  };

  const setCameraPreset = (name: string, config: CameraPresetConfig): void => {
    presets[name] = config;
  };

  const goToCamera = (preset: string, zoom?: number): void => {
    if (!(preset in presets)) {
      console.error(`[engine-a] Unknown camera preset "${preset}"`);
    }
    const cfg = presets[preset] ?? presets.hero ?? DEFAULT_CAMERA_PRESETS.hero!;
    cameraTransition = {
      targetPos: new THREE.Vector3(...cfg.position),
      targetLookAt: new THREE.Vector3(...cfg.target),
      targetZoom: zoom ?? cfg.zoom ?? 1.0,
    };
  };

  const resetCamera = (): void => {
    goToCamera(initialCameraName);
  };

  const setFinish = (finish: "steel" | null): void => {
    steelTarget = finish === "steel" ? 1 : 0;
  };

  const setWorking = (on: boolean): void => {
    if (on === working) return;
    working = on;
    // Build back from left to right as the reader sees it.
    root.updateMatrixWorld(true);
    const at = new THREE.Vector3();
    const ordered = Array.from(parts.values())
      .map((part) => {
        if (part.anchor) at.copy(part.anchor).applyMatrix4(part.object.matrixWorld);
        else part.object.getWorldPosition(at);
        return { part, x: at.project(camera).x };
      })
      .sort((a, b) => a.x - b.x);
    ordered.forEach(({ part }, i) => {
      part.buildOrder = i / Math.max(1, ordered.length - 1);
      part.buildDelay = on ? 0 : i * Math.min(0.16, 1.5 / ordered.length);
    });
    if (on) workClock = 0;
  };

  const frameParts = (ids: string[]): void => {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const id of ids) {
      const part = parts.get(id);
      if (part) box.expandByObject(part.object);
    }
    if (box.isEmpty()) {
      console.error(`[engine-a] Nothing to frame in "${ids.join(", ")}"`);
      return;
    }
    const target = box.getCenter(new THREE.Vector3());
    const toCamera = camera.position.clone().sub(controls.target).normalize();
    const right = new THREE.Vector3().crossVectors(camera.up, toCamera).normalize();
    const up = new THREE.Vector3().crossVectors(toCamera, right);
    // Leave the page controls clear: about 72% of the width and 70% of the height.
    const fillX = 0.72;
    const fillY = 0.7;
    let distance = camera.position.distanceTo(controls.target);
    let zoom = 1;
    const corner = new THREE.Vector3();
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      return [Math.abs(corner.dot(right)), Math.abs(corner.dot(up)), corner.dot(toCamera)] as const;
    });
    if (camera instanceof THREE.PerspectiveCamera) {
      const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const { width, height } = getViewportSize();
      const tanX = tanY * (width / Math.max(1, height));
      distance = Math.max(...corners.map(([x, y, z]) => z + Math.max(x / (tanX * fillX), y / (tanY * fillY))));
      distance = Math.min(controls.maxDistance, Math.max(controls.minDistance, distance));
    } else {
      const spanX = Math.max(...corners.map(([x]) => x));
      const spanY = Math.max(...corners.map(([, y]) => y));
      zoom = Math.min((camera.right * fillX) / spanX, (camera.top * fillY) / spanY, 6);
    }
    cameraTransition = {
      targetPos: target.clone().addScaledVector(toCamera, distance),
      targetLookAt: target,
      targetZoom: zoom,
    };
  };

  const projectAnchor = (id: string): ProjectedAnchor | null => {
    const part = parts.get(id);
    if (!part) return null;

    root.updateMatrixWorld(true);
    const { width, height } = getViewportSize();
    return projectObjectAnchor(
      part.object,
      part.anchor,
      camera,
      width,
      height,
      part.revealAlpha > 0.05,
    );
  };

  const render = (dt: number): void => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0.016;
    const ease = 1 - Math.exp(-safeDt * 8.5);
    const camEase = 1 - Math.exp(-safeDt * 6.5);

    // Smooth Director camera lerp (automatically cancelled on user drag)
    if (cameraTransition) {
      camera.position.lerp(cameraTransition.targetPos, camEase);
      controls.target.lerp(cameraTransition.targetLookAt, camEase);
      camera.zoom += (cameraTransition.targetZoom - camera.zoom) * camEase;
      camera.updateProjectionMatrix();

      const posDone =
        camera.position.distanceToSquared(cameraTransition.targetPos) < 1e-4;
      const tgtDone =
        controls.target.distanceToSquared(cameraTransition.targetLookAt) < 1e-4;
      const zoomDone =
        Math.abs(camera.zoom - cameraTransition.targetZoom) < 2e-3;
      if (posDone && tgtDone && zoomDone) {
        camera.position.copy(cameraTransition.targetPos);
        controls.target.copy(cameraTransition.targetLookAt);
        camera.zoom = cameraTransition.targetZoom;
        camera.updateProjectionMatrix();
        cameraTransition = null;
      }
    }

    controls.update();

    // Update progressive reveal + dim & illuminate per registered part
    const dimTint = currentTheme === "dark" ? dimTargetDark : dimTargetLight;

    if (working) workClock += safeDt;
    outlineColor.setHex(currentTheme === "dark" ? 0x9fc2ff : 0x2b4a7a);
    const steelMoving = steel !== steelTarget;
    steel += (steelTarget - steel) * ease;
    if (Math.abs(steelTarget - steel) < 0.004) steel = steelTarget;

    for (const part of parts.values()) {
      // A soft light passes along the outlines while an answer is being prepared.
      const along = working ? ((workClock * 0.45) % 1.4) - 0.2 - part.buildOrder : 9;
      const pulse = Math.exp(-along * along * 26);
      if (part.buildDelay > 0) part.buildDelay -= safeDt;
      else {
        const solidTarget = working ? OUTLINE_SOLID + 0.24 * pulse : 1;
        part.solid += (solidTarget - part.solid) * ease * (working ? 0.7 : 0.6);
        if (!working && part.solid > 0.996) part.solid = 1;
      }

      // Reveal glide
      part.revealAlpha += (part.revealTarget - part.revealAlpha) * ease;
      if (Math.abs(part.revealTarget - part.revealAlpha) < 0.004) {
        part.revealAlpha = part.revealTarget;
      }

      const isVisible =
        part.revealAlpha > 0.01 && !part.object.userData.hiddenBySim;
      part.object.visible = isVisible;
      const shown = part.revealAlpha * part.solid;
      part.object.userData.revealAlpha = shown;

      if (part.revealAlpha < 0.999) {
        part.wasRevealing = true;
        const scaleMult = 0.88 + 0.12 * part.revealAlpha;
        part.object.scale.copy(part.baseScale).multiplyScalar(scaleMult);
      } else if (part.wasRevealing) {
        part.object.scale.copy(part.baseScale);
        part.wasRevealing = false;
      }

      // Focus / Dim targets
      const isFocusMode = focusedIds !== null && focusedIds.size > 0;
      const isFocused = isFocusMode && focusedIds!.has(part.id);
      const targetFocus = isFocused ? 1 : 0;
      const targetDim = isFocusMode && !isFocused ? 1 : 0;

      part.focusWeight += (targetFocus - part.focusWeight) * ease;
      part.dimWeight += (targetDim - part.dimWeight) * ease;

      // Propagate focus opacity scale & revealAlpha for animated flowRibbons / mistCones
      const focusOpacityScale = 1 - 0.72 * part.dimWeight;
      part.object.userData.focusOpacityScale = focusOpacityScale;
      for (const sub of part.dynamicSubgroups) {
        // Thinner air keeps bare metal crisp behind it.
        sub.userData.revealAlpha = shown * (1 - 0.45 * steel);
        sub.userData.focusOpacityScale = focusOpacityScale;
      }

      // Update volumetric shader flames (time + reveal + dim modulation)
      for (const sm of part.shaderFlames) {
        const uTime = sm.uniforms.uTime as { value: number } | undefined;
        const uOpacity = sm.uniforms.uOpacity as { value: number } | undefined;
        if (uTime) uTime.value += safeDt;
        if (uOpacity) {
          const baseOp =
            typeof sm.userData.baseOpacity === "number"
              ? (sm.userData.baseOpacity as number)
              : 0.92;
          uOpacity.value = baseOp * shown * (1 - 0.65 * part.dimWeight);
        }
      }

      // Update structural clay & accent materials
      accentColor.setHex(part.targetAccentHex);
      for (const m of part.materials) {
        if (m.isFlame) {
          m.material.opacity =
            m.baseOpacity * shown * (1 - 0.65 * part.dimWeight);
          continue;
        }
        if (m.isFlowRibbon || m.isMistCone) {
          // FlowRibbon & MistCone's own update() multiplies by userData.focusOpacityScale & revealAlpha
          continue;
        }
        if (m.isGlass) {
          if (
          currentTheme === "dark" &&
          typeof m.material.userData.darkTintHex === "number"
        ) {
          tmpColor.setHex(m.material.userData.darkTintHex as number);
        } else {
          tmpColor.copy(m.baseColor);
        }
          if (part.focusWeight > 0.001) {
            tmpColor.lerp(accentColor, part.focusWeight * 0.24);
          }
          m.material.color.copy(tmpColor);
          m.material.emissive.copy(part.focusWeight > 0.001 ? accentColor : blackColor);
          m.material.emissiveIntensity = part.focusWeight * 0.08;
          m.material.transparent = true;
          m.material.opacity = Math.min(
            0.85,
            m.baseOpacity *
              shown *
              (1 + 0.22 * part.focusWeight) *
              (1 - 0.45 * part.dimWeight),
          );
          continue;
        }
        if (m.isLiquid || m.isGas) {
          // Preserve dynamic liquid/gas colors (e.g. cool blue -> fiery red) set by scene updates;
          // only modulate opacity by revealAlpha * focusOpacityScale.
          const effBaseOpacity =
            typeof m.material.userData.baseOpacity === "number"
              ? (m.material.userData.baseOpacity as number)
              : m.baseOpacity;
          m.material.transparent = true;
          m.material.opacity = Math.min(
            0.96,
            effBaseOpacity * shown * focusOpacityScale,
          );
          continue;
        }

        if (
          currentTheme === "dark" &&
          typeof m.material.userData.darkTintHex === "number"
        ) {
          tmpColor.setHex(m.material.userData.darkTintHex as number);
        } else {
          // A scene may own a colour that changes with the model, such as how full something is.
          tmpColor.copy((m.material.userData.liveColor as THREE.Color | undefined) ?? m.baseColor);
        }
        if (part.dimWeight > 0.001) {
          tmpColor.lerp(dimTint, part.dimWeight * (m.lockColor ? 0.34 : 0.56));
        }
        if (part.focusWeight > 0.001 && !m.lockColor) {
          tmpColor.lerp(accentColor, part.focusWeight * 0.66 * (1 - steel));
        }
        if (steel > 0) {
          // Keep some of each part's own lightness, so neighbours still read apart.
          const { r, g, b } = (m.material.userData.liveColor as THREE.Color | undefined) ?? m.baseColor;
          const light = 0.6 + 0.3 * Math.min(1, 0.2126 * r + 0.7152 * g + 0.0722 * b);
          steelColor.setRGB(light * 0.97, light, light * 1.04);
          if (part.dimWeight > 0.001) steelColor.multiplyScalar(1 - 0.45 * part.dimWeight);
          tmpColor.lerp(steelColor, steel);
        }
        if (steel > 0 || steelMoving) {
          m.material.metalness = m.baseMetalness + (0.88 - m.baseMetalness) * steel;
          m.material.roughness = m.baseRoughness + (0.24 - m.baseRoughness) * steel;
        }
        m.material.color.copy(tmpColor);

        if (part.focusWeight > 0.001 && !m.lockColor) {
          m.material.emissive.copy(accentColor);
          m.material.emissiveIntensity = part.focusWeight * 0.16 * (1 - steel);
        } else if (!m.material.userData.glows) {
          m.material.emissive.copy(blackColor);
          m.material.emissiveIntensity = 0;
        }
        if (steel > 0) {
          // Lift metal that faces the dark floor, so it still reads as silver.
          m.material.emissive.lerp(steelColor, steel);
          m.material.emissiveIntensity += (0.13 - m.material.emissiveIntensity) * steel;
        }

        // Keep dimmed solid hardware strictly opaque (zero WebGL alpha-sorting shimmer);
        // only enable transparency during progressive reveal fade-in/out.
        const finalOpacity = m.baseOpacity * shown;
        const needsTransparent = m.baseTransparent || finalOpacity < 0.995;
        if (m.material.transparent !== needsTransparent) {
          m.material.transparent = needsTransparent;
          m.material.needsUpdate = true;
        }
        m.material.opacity = finalOpacity;
      }

      // Update architectural contour edges
      for (const e of part.edges) {
        let targetEdgeOpacity = e.baseOpacity;
        if (part.focusWeight > 0.001) {
          targetEdgeOpacity =
            e.baseOpacity +
            (ARCHITECTURAL_EDGE_FOCUS_OPACITY - e.baseOpacity) *
              part.focusWeight;
        }
        if (part.dimWeight > 0.001) {
          targetEdgeOpacity =
            targetEdgeOpacity +
            (ARCHITECTURAL_EDGE_DIM_OPACITY - targetEdgeOpacity) *
              part.dimWeight;
        }
        const outline = 1 - part.solid;
        if (outline > 0) {
          targetEdgeOpacity += (0.5 + 0.5 * pulse - targetEdgeOpacity) * outline;
          e.material.color.copy(e.baseColor).lerp(outlineColor, outline);
        } else if (!e.material.color.equals(e.baseColor)) e.material.color.copy(e.baseColor);
        e.material.opacity = targetEdgeOpacity * part.revealAlpha;
      }
    }

    if ((canvas as unknown as Record<string, unknown>).__studioSkipDraw === true) {
      return;
    }

    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const dispose = (): void => {
    delete (canvas as unknown as Record<string, unknown>).__studioStage;
    controls.removeEventListener("start", onControlStart);
    controls.dispose();
    if (gtaoPass) gtaoPass.dispose();
    if (outputPass) outputPass.dispose();
    if (composerTarget) composerTarget.dispose();
    if (composer) composer.dispose();
    envTarget.dispose();
    pmrem.dispose();
    renderer.dispose();
  };

  const api: StudioStage = {
    scene,
    camera,
    renderer,
    controls,
    root,
    registerPart,
    setFocus,
    setReveal,
    goToCamera,
    resetCamera,
    frameParts,
    setFinish,
    setWorking,
    setCameraPreset,
    getRegisteredIds,
    getInferredIds,
    getAbsentIds,
    getCameraPresets,
    getSubjectBounds,
    projectAnchor,
    setTheme: applyThemeToScene,
    render,
    resize,
    dispose,
  };
  (canvas as unknown as Record<string, unknown>).__studioStage = api;
  return api;
}
