// Runs an author's own 3D scene behind the shared spec model. The spec declares
// the parts, cameras and model values. The page stops if the scene disagrees.
import { installModel } from "./model.mjs";
import { assertSceneState } from "./planning.mjs";

export function installSceneModel(spec) {
  installModel(spec);
  const evaluate = globalThis.__specEvalModel;
  globalThis.__specEvalModel = params => {
    const state = evaluate(params);
    assertSceneState(spec.visual, state);
    return state;
  };
}

function guarded(values, reads, source) {
  return new Proxy(values, {
    get(target, key) {
      if (typeof key === "string" && !reads.has(key)) {
        throw Error(`The scene read ${source}.${key}. Add it to visual.scene.reads or remove it from the scene.`);
      }
      return target[key];
    },
  });
}

export function adaptScene(mount, spec) {
  const reads = new Set(spec.visual.scene.reads);
  return {
    engineKind: spec.engine,
    mount(canvas, opts) {
      const scene = mount(canvas, opts);
      const compare = (what, actual, expected, allowExtra = false) => {
        const missing = expected.filter(id => !actual.includes(id));
        const extra = allowExtra ? [] : actual.filter(id => !expected.includes(id));
        if (missing.length || extra.length) {
          throw Error(`Scene ${what} differ from the spec. Missing: ${missing.join(", ") || "none"}. Undeclared: ${extra.join(", ") || "none"}.`);
        }
      };
      compare("parts", scene.getRegisteredIds(), spec.entities.map(e => e.id));
      // The engine adds its own standard cameras, so only a missing one is an error.
      compare("cameras", scene.getCameraPresets(), spec.visual.scene.cameras, true);
      let latest = null;
      // Inherit every other method, so the scene keeps its own `this`.
      const controller = Object.create(scene, {
        update: {
          value(dt, sim, params, step) {
            latest = Object.fromEntries(spec.visual.scene.reads.map(id => [id, sim?.[id]]));
            // One model result drives the picture. Inputs reach it the same way.
            return scene.update(dt, guarded(latest, reads, "sim"), guarded({}, reads, "params"), step);
          },
        },
      });
      canvas.dataset.visual = "scene";
      canvas.__studioVisual = () => ({ view: "scene", parts: scene.getRegisteredIds(), state: { ...latest } });
      return controller;
    },
  };
}
