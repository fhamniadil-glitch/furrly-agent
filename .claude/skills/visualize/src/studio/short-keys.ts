import { enableDiagramNavigation } from "../engines/diagram/navigation.ts";
import { shortKeyLayout } from "../engines/diagram/short-keys.ts";
import type { EditorialStage, CameraPreset } from "./engine-c.ts";

interface KeyStep {
  camera?: { preset?: string; zoom?: number };
  callouts?: { place?: string; target?: string }[];
}

type KeyStage = EditorialStage & { setStep(step?: KeyStep): void };
type KeyLabels = { heading: string; direction: string };

// Opt in for a paired strip/rail with single-symbol keys. Keep subject-specific
// language at the call site and the original desktop stage untouched.
export function withShortKeys(stage: EditorialStage, presets: Record<string, CameraPreset>,
  labels: KeyLabels = { heading: "", direction: "" }): KeyStage {
  const { logicalSize, svg } = stage;
  svg.classList.add("ec-short-keys");
  enableDiagramNavigation(stage);
  const captions = document.getElementById("sd-subtitle");
  let previousStep: KeyStep | undefined;
  let layout: ReturnType<typeof shortKeyLayout> = null;
  let railId = "";
  let target: string | undefined;
  return {
    ...stage,
    setStep(step) {
      // A narrow caption can scroll. Only restart it when the lesson moves
      // on, so an animation or a slider change never fights the reader.
      if (captions && step !== previousStep && captions.scrollTop) {
        // Reset the scroll box before paint. Changing scrollTop alone lets
        // a previous touch fling keep moving the new caption.
        const display = captions.style.display;
        captions.style.display = "none";
        void captions.offsetHeight;
        captions.style.display = display;
        captions.scrollTop = 0;
      }
      previousStep = step;
      const cam = presets[step?.camera?.preset ?? "hero"] ?? presets.overview;
      const callout = step?.callouts?.[0];
      target = callout?.target;
      const camera = { x: cam?.x ?? logicalSize.width / 2, y: cam?.y ?? logicalSize.height / 2,
        zoom: step?.camera?.zoom ?? cam?.zoom ?? 1 };
      const next = shortKeyLayout({ width: innerWidth, height: innerHeight }, logicalSize, camera,
        callout?.place === "top", document.body.dataset.controlsOpen === "true",
        captions?.dataset.collapsed === "false");
      if (next && next.unit !== layout?.unit) svg.style.setProperty("--ec-key-unit", String(next.unit));
      if (next && next.rail.slotH !== layout?.rail.slotH) {
        svg.style.setProperty("--ec-rail-height", next.rail.slotH + "px");
      }
      layout = next;
    },
    strip(id, spec) {
      if (!layout) return stage.strip(id, spec);
      const n = spec.items.length;
      const itemW = layout.inline ? spec.itemW ?? 72 : 140;
      const gap = layout.inline ? spec.gap ?? 10 : 20;
      const x = (logicalSize.width - n * itemW - (n - 1) * gap) / 2;
      stage.strip(id, { ...spec, x, itemW, gap, ...layout.strip });
    },
    track(id, spec) {
      if (!layout) return stage.track(id, spec);
      railId = id;
      const w = spec.slots * (spec.slotW ?? 118) + (spec.slots - 1) * (spec.gap ?? 24);
      const x = (logicalSize.width - w) / 2 + 14;
      const ticks = layout.compactTicks ? { leftTick: labels.direction, rightTick: "", evictLabel: "" } : {};
      stage.track(id, { ...spec, x, eyebrow: labels.heading, ...ticks, ...layout.rail });
    },
    projectAnchor(id) {
      const point = stage.projectAnchor(id);
      if (!layout?.pointFromAbove || id !== target || !point.visible) return point;
      const edge = stage.projectAnchor(railId + "_top");
      return edge.visible ? { ...point, y: edge.y } : point;
    },
  };
}
