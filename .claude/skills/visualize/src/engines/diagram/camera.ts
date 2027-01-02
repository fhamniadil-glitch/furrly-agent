import {
  type SpringState,
  type CameraState,
  type Size2D,
  stepSpring,
  viewportToLogical,
} from "./motion.ts";
import {
  type CameraPreset,
  type EditorialStageOptions,
} from "./types.ts";

export function bindCamera(
  canvas: HTMLCanvasElement,
  logicalSize: Size2D,
  opts: EditorialStageOptions,
  getViewport: () => Size2D,
) {
  const presets: Record<string, CameraPreset> = {
    hero: { x: logicalSize.width * 0.5, y: logicalSize.height * 0.5, zoom: 1 },
    overview: { x: logicalSize.width * 0.5, y: logicalSize.height * 0.5, zoom: 1 },
    ...(opts.cameraPresets ?? {}),
  };

  const initialPresetName = opts.initialCamera ?? "overview";
  const initialPreset = presets[initialPresetName] ??
    presets.hero ?? { x: logicalSize.width * 0.5, y: logicalSize.height * 0.5, zoom: 1 };

  let activePresetName = initialPresetName;
  let activePresetZoom: number | undefined = initialPreset.zoom;

  let camTarget: CameraState = {
    x: initialPreset.x,
    y: initialPreset.y,
    zoom: initialPreset.zoom ?? 1,
  };
  let camX: SpringState = { value: camTarget.x, velocity: 0 };
  let camY: SpringState = { value: camTarget.y, velocity: 0 };
  let camZoom: SpringState = { value: camTarget.zoom, velocity: 0 };

  // ---- Interactive Camera Pan & Zoom on Canvas ----
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragCamStartX = 0;
  let dragCamStartY = 0;

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragCamStartX = camX.value;
    dragCamStartY = camY.value;
    // Yield Director camera transition immediately on user drag
    camTarget = { x: camX.value, y: camY.value, zoom: camZoom.value };
    camX.velocity = 0;
    camY.velocity = 0;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isDragging) return;
    const viewport = getViewport();
    const baseScale = Math.min(
      Math.max(1, viewport.width) / logicalSize.width,
      Math.max(1, viewport.height) / logicalSize.height,
    );
    const scale = Math.max(1e-4, baseScale * camZoom.value);
    const dx = (e.clientX - dragStartX) / scale;
    const dy = (e.clientY - dragStartY) / scale;
    camTarget.x = dragCamStartX - dx;
    camTarget.y = dragCamStartY - dy;
    camX.value = camTarget.x;
    camY.value = camTarget.y;
    camX.velocity = 0;
    camY.velocity = 0;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!isDragging) return;
    isDragging = false;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0014);
    const nextZoom = Math.max(0.55, Math.min(2.4, camTarget.zoom * factor));

    // Zoom smoothly toward cursor point
    const rect = canvas.getBoundingClientRect();
    const pointerPx = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const viewport = getViewport();
    const before = viewportToLogical(
      pointerPx,
      { x: camX.value, y: camY.value, zoom: camZoom.value },
      viewport,
      logicalSize,
    );
    camTarget.zoom = nextZoom;
    const after = viewportToLogical(
      pointerPx,
      { x: camTarget.x, y: camTarget.y, zoom: nextZoom },
      viewport,
      logicalSize,
    );
    camTarget.x += before.x - after.x;
    camTarget.y += before.y - after.y;
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  function setCamera(preset: string | CameraPreset, zoom?: number): void {
    if (typeof preset === "string") {
      if (!(preset in presets)) {
        console.error(`[engine-c] Unknown camera preset "${preset}"`);
      }
      const p = presets[preset] ?? presets.overview ?? presets.hero;
      if (!p) return;
      activePresetName = preset in presets ? preset : activePresetName;
      activePresetZoom = zoom ?? p.zoom ?? 1;
      camTarget = { x: p.x, y: p.y, zoom: activePresetZoom };
    } else if (preset && typeof preset === "object") {
      camTarget = {
        x: Number.isFinite(preset.x) ? preset.x : logicalSize.width * 0.5,
        y: Number.isFinite(preset.y) ? preset.y : logicalSize.height * 0.5,
        zoom: zoom ?? preset.zoom ?? 1,
      };
    }
  }

  function resetCamera(): void {
    setCamera(activePresetName, activePresetZoom);
  }

  function getCameraPresets(): string[] {
    return Object.keys(presets);
  }

  function advance(safeDt: number): CameraState {
    if (!isDragging) {
      camX = stepSpring(camX, camTarget.x, safeDt, 145);
      camY = stepSpring(camY, camTarget.y, safeDt, 145);
    }
    camZoom = stepSpring(camZoom, camTarget.zoom, safeDt, 145);

    return current();
  }

  function current(): CameraState {
    return { x: camX.value, y: camY.value, zoom: camZoom.value };
  }

  function destroy(): void {
    canvas.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("wheel", onWheel);
  }
  return { setCamera, resetCamera, getCameraPresets, advance, current, destroy };
}
