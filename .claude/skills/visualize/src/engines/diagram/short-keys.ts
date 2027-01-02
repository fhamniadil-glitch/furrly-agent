import { logicalToViewport, viewportToLogical, type CameraState, type Size2D } from "./motion.ts";

// A single horizontal strip and a single rail. Compute in CSS pixels, then
// return stage coordinates so gestures, arcs and moving anchors stay aligned.
export function shortKeyLayout(view: Size2D, logical: Size2D, camera: CameraState,
  top: boolean, controlsOpen: boolean, captionsOpen: boolean) {
  const { width, height } = view;
  const inline = width >= 560 || (width >= 480 && height < 480);
  const landscape = inline && height <= 500 && width > height;
  if (width >= 960 && !landscape) return null;

  const { scale } = logicalToViewport(camera, camera, view, logical);
  const screenY = (fraction: number) => logicalToViewport({ x: 0, y: logical.height * fraction }, camera, view, logical).y;
  const logicalY = (y: number) => viewportToLogical({ x: 0, y }, camera, view, logical).y;
  const compact = !inline && height < 568;
  let stripTop, railTop, stripHeight, railHeight;

  if (landscape) {
    // The Director positions bottom labels above Tune. On short displays
    // the two rows must both move below that label while Tune is open.
    if (height < 320) {
      // The callout clamp reserves its first 128px even at minimum height.
      stripHeight = 17;
      railHeight = 22;
      stripTop = top ? 115 : controlsOpen ? 132 : 82;
      railTop = top ? 141 : controlsOpen ? 155 : 105;
    } else if (height < 355) {
      stripHeight = 18;
      railHeight = 29;
      const extra = (height - 320) / 2;
      stripTop = top ? 119 : controlsOpen ? height - 190 : 88;
      railTop = top ? 149 + extra : controlsOpen ? height - 161 : 115 + extra;
    } else {
      stripHeight = 24;
      railHeight = Math.max(39, 66 * scale);
      railTop = top || controlsOpen ? height - 170 : height - 178 - railHeight - scale * 22;
      stripTop = top ? 119 : Math.min(98, railTop - stripHeight - 16);
    }
  } else if (compact) {
    // With little vertical space, captions and controls share the same band.
    // Keep the two rows in order even with mobile browser controls visible.
    stripHeight = 22;
    railHeight = 36;
    const railLimit = height - 174 - railHeight - 26 * scale - (top ? 4 : 72);
    const minTop = (top ? 236 : 178) - (height < 516 ? 22 : 0);
    stripTop = Math.max(minTop, Math.min(screenY(.185), railLimit - 44));
    railTop = Math.max(stripTop + 36, Math.min(railLimit, Math.max(screenY(.503), stripTop + 44)));
  } else {
    // On tall phones the step bar and dock each wrap to another line.
    // The caption can expand when the learner closes Tune. Keep space for
    // the annotation (52px above or 46px below) plus a 26px chip and air.
    const panels = inline ? 137 : controlsOpen && captionsOpen
      ? 180 + Math.min(105, Math.max(42, height - 550)) : 216;
    railHeight = inline ? 42 : Math.min(58, Math.max(38, (height - 568) / 9 + 38), 132 * scale);
    stripHeight = inline ? 25 : railHeight * .63;
    const drop = 26 * scale + 4;
    const bottom = height - panels - (top ? 0 : 76) - drop;
    const railLimit = bottom - railHeight;
    const rowDistance = stripHeight + 28;
    // A close camera can leave the rail above the minimum strip position.
    // Clamp both rows together, preserving a visible span for the threads.
    stripTop = Math.max(top ? 244 : 180, Math.min(screenY(.185), railLimit - rowDistance));
    railTop = Math.min(railLimit, Math.max(screenY(.503), stripTop + rowDistance));
  }

  return {
    inline, compactTicks: inline || compact, pointFromAbove: landscape && controlsOpen && !top,
    unit: inline ? Math.max(.5, Math.min(.74, scale)) / scale : railHeight / (132 * scale),
    strip: { y: logicalY(stripTop), itemH: stripHeight / scale },
    rail: { y: logicalY(railTop), slotH: railHeight / scale },
  };
}
