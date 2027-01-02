// Mounts a 3D lesson scene without a browser, so a test can read where its parts are. Nothing is painted.
globalThis.OffscreenCanvas ??= class { getContext() { return { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }; } };

const answers = {
  getParameter: (name) => ({ VERSION: "WebGL 2.0", RENDERER: "software", SCISSOR_BOX: [0, 0, 1, 1], VIEWPORT: [0, 0, 1, 1] })[name] ?? 16,
  getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
  getExtension: () => null,
  getProgramParameter: (_, name) => name.startsWith("ACTIVE") ? 0 : true,
  getProgramInfoLog: () => "", getShaderInfoLog: () => "",
};
const gl = new Proxy({}, { get: (_, key) => answers[key] ?? (/^[A-Z]/.test(key) ? key : () => ({})) });

/** `update(sim, seconds)` runs the scene. `shown(object)` is false for a part that the lesson hides. */
export function mountScene(mount) {
  const nothing = { addEventListener() {}, removeEventListener() {} }, size = { width: 1280, height: 800 };
  const canvas = { ...nothing, ...size, clientWidth: 1280, clientHeight: 800, style: {}, ownerDocument: nothing, getContext: () => gl, getRootNode: () => nothing, getBoundingClientRect: () => ({ left: 0, top: 0, ...size }) };
  const { warn } = console;
  console.warn = () => {};
  try {
    const scene = mount(canvas, {}), { root, camera } = canvas.__studioStage;
    return {
      root, camera,
      update(sim, seconds = 1 / 60) { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) scene.update(1 / 60, sim); root.updateMatrixWorld(true); camera.updateMatrixWorld(true); },
      shown(object) { for (let o = object; o; o = o.parent) if (!o.visible || o.userData.hiddenBySim) return false; return true; },
    };
  } finally { console.warn = warn; }
}
