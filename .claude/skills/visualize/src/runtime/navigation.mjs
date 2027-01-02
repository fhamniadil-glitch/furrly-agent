// Serialize into dual-view pages only. Keep the Director's step shortcuts
// and the browser's native slider, dialog and page zoom keys independent.
export function installNavigation() {
  const canvas = document.getElementById("studio-canvas");
  const controls = canvas.__studioStage?.controls;
  const diagram = document.querySelector("svg.ec-svg")?.__studioNavigation;
  if (!diagram && !controls?.rotateLeft) return;
  const action = diagram ? "Pan" : "Orbit";
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", action + " with Shift and arrow keys. Zoom with plus and minus. Reset view with R.");
  const hint = document.createElement("span");
  hint.className = "sd-camera-help";
  hint.setAttribute("aria-hidden", "true");
  hint.textContent = "Shift + arrows · " + action + "     + / − · Zoom     R · Reset";
  canvas.after(hint);

  if (diagram) {
    canvas.addEventListener("pointerdown", diagram.clear, true);
    document.getElementById("sd-reset-btn").addEventListener("click", diagram.clear);
    new MutationObserver(diagram.clear).observe(document.getElementById("sd-steps"),
      { attributes: true, subtree: true, attributeFilter: ["aria-current"] });
    // Normalize line and page events as well as pixel trackpad gestures.
    // The camera spring still owns easing and the authored zoom limits.
    canvas.addEventListener("wheel", event => {
      if (event.defaultPrevented || event.metaKey || !event.deltaY) return;
      const box = canvas.getBoundingClientRect();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
      const dy = Math.max(-240, Math.min(240, event.deltaY * unit));
      event.preventDefault();
      event.stopImmediatePropagation();
      diagram.move(0, 0, Math.exp(-dy * 0.0014), event.clientX - box.left - box.width / 2,
        event.clientY - box.top - box.height / 2);
    }, { capture: true, passive: false });
  }

  canvas.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const key = event.key;
    const dx = event.shiftKey ? Number(key === "ArrowRight") - Number(key === "ArrowLeft") : 0;
    const dy = event.shiftKey ? Number(key === "ArrowDown") - Number(key === "ArrowUp") : 0;
    const zoom = key === "+" || key === "=" ? 1 : key === "-" ? -1 : 0;
    if (!dx && !dy && !zoom) return;
    event.preventDefault();
    event.stopPropagation();
    if (diagram) {
      diagram.move(dx * 48, dy * 48, 1.12 ** zoom);
    } else if (controls.enabled && (zoom ? controls.enableZoom : controls.enableRotate)) {
      // Same lifecycle as a drag, so a preset glide yields immediately.
      controls.dispatchEvent({ type: "start" });
      if (dx) controls.rotateLeft(-dx * Math.PI / 18);
      if (dy) controls.rotateUp(dy * Math.PI / 18);
      if (zoom > 0) controls.dollyIn(1 / 1.12);
      if (zoom < 0) controls.dollyOut(1 / 1.12);
      controls.dispatchEvent({ type: "end" });
    }
  });
}
