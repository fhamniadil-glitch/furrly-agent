import * as THREE from "three";

/* -------------------------------------------------------------------------- */
/*  2. Custom Automotive / CAD Studio Softbox HDRI Environment                */
/* -------------------------------------------------------------------------- */

/**
 * Build a lightweight procedural studio softbox scene for PMREMGenerator.
 * Produces clean linear overhead highlight ribbons across curved car bodywork,
 * glass canopies, and machined metal with rich grounded under-contrast.
 */
export function createStudioSoftboxScene(): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x282b32);

  // Overhead dark studio ceiling frame for strong softbox contrast
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(24, 16, 24),
    new THREE.MeshBasicMaterial({
      color: 0x353942,
      side: THREE.BackSide,
    }),
  );
  envScene.add(box);

  // Neutral studio floor bounce (keeps undersides grounded without crushing black)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: 0x4b4f58 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -7.8;
  envScene.add(floor);

  const addSoftbox = (
    w: number,
    h: number,
    pos: [number, number, number],
    lookAt: [number, number, number],
    colorHex: number,
    intensity: number,
  ): void => {
    const c = new THREE.Color(colorHex).multiplyScalar(intensity);
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }),
    );
    panel.position.set(...pos);
    panel.lookAt(...lookAt);
    envScene.add(panel);
  };

  // Primary overhead automotive linear light-strip (runs longitudinally along X)
  addSoftbox(14, 2.2, [0, 7.6, 1.8], [0, 0, 0], 0xfffaf2, 3.6);
  // Secondary offset overhead strip for double-curve hood & roofline definition
  addSoftbox(12, 1.4, [0, 7.4, -4.6], [0, 0, 0], 0xe8f0ff, 2.2);
  // Warm key softbox (front-right 3/4)
  addSoftbox(7.5, 5.0, [8.5, 4.2, 7.2], [0, 0, 0], 0xfff4e4, 2.4);
  // Cool architectural fill panel (left)
  addSoftbox(8.0, 4.8, [-9.2, 3.0, 5.2], [0, 0, 0], 0xdce8ff, 1.45);
  // Rear rim kicker strip (sculpts fastback tail & metallic edges)
  addSoftbox(11, 1.8, [-1.5, 4.8, -9.2], [0, 0, 0], 0xfff3e0, 2.1);

  return envScene;
}


export function createLighting(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  isSoftwareRenderer: boolean,
) {
  // PMREM Custom Automotive/CAD Studio Softbox Environment
  const pmrem = new THREE.PMREMGenerator(renderer);
  const softboxEnv = createStudioSoftboxScene();
  const envTarget = pmrem.fromScene(softboxEnv, 0.03);
  scene.environment = envTarget.texture;
  softboxEnv.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m.dispose();
    }
  });

  // Four-Point Architectural Museum Lighting Rig
  const keyLight = new THREE.DirectionalLight(0xfff6ea, 1.85);
  keyLight.position.set(7.5, 11.5, 8.5);
  keyLight.castShadow = true;
  const shadowSize = isSoftwareRenderer ? 512 : 2048;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 36;
  keyLight.shadow.camera.left = -8.5;
  keyLight.shadow.camera.right = 8.5;
  keyLight.shadow.camera.top = 8.5;
  keyLight.shadow.camera.bottom = -8.5;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdce8ff, 0.75);
  fillLight.position.set(-9, 5.5, 6);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xfff2e2, 0.55);
  rimLight.position.set(-4, 7.5, -10.5);
  scene.add(rimLight);

  const hemiLight = new THREE.HemisphereLight(0xf8f7f2, 0xc8c5bc, 0.68);
  scene.add(hemiLight);

  return { pmrem, envTarget, keyLight, fillLight, rimLight, hemiLight };
}
