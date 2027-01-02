import * as THREE from "three";

// Orbit and click share a canvas. Ignore drags, cancellations and hidden parts.
// Set userData.entity on a pickable mesh or any of its ancestors.
export function enableInspection(canvas, stage) {
  let down;
  canvas.addEventListener("pointerdown", e => { down = e.isPrimary && e.button === 0 ? [e.clientX,e.clientY] : null; });
  canvas.addEventListener("pointermove", e => {
    if (down && Math.hypot(e.clientX-down[0],e.clientY-down[1]) > 4) down = null;
  });
  canvas.addEventListener("pointercancel", () => { down = null; });
  canvas.addEventListener("click", e => {
    const start = down;
    down = null;
    const session = globalThis.__studio?.session;
    if (!session || !start || Math.hypot(e.clientX-start[0],e.clientY-start[1]) > 4) return;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const ray = new THREE.Raycaster();
    ray.params.Line.threshold = 0.08;
    ray.setFromCamera(new THREE.Vector2(
      2*(e.clientX-bounds.left)/bounds.width-1, 1-2*(e.clientY-bounds.top)/bounds.height
    ), stage.camera);
    for (const hit of ray.intersectObject(stage.root)) {
      let entity;
      let part = hit.object;
      while (part && part.visible) {
        entity ||= part.userData.entity;
        part = part.parent;
      }
      if (part || !entity) continue;
      session.edit({ op: "set_view", focusEntity: entity });
      session.open();
      break;
    }
  });
}
