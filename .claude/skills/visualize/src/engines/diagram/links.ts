import {
  type Point2D,
  stepSpring,
} from "./motion.ts";
import {
  sampleCubicBezier,
  buildArcBezier,
  formatFlowPipeLabel,
  computeFlowPipeGeometry,
} from "./routing.ts";
import {
  setAttrs,
} from "./svg.ts";
import {
  type ArcLinkEntity,
  type StageNodeEntity,
  type FlowPipeEntity,
  type DiagramFrame,
} from "./entities.ts";

export function paintLinks(
  frame: DiagramFrame,
  stageNodes: Map<string, StageNodeEntity>,
  arcLinks: Map<string, ArcLinkEntity>,
  flowPipes: Map<string, FlowPipeEntity>,
  arcLinksLayer: SVGGElement,
  resolveArcEndpoint: (ref: string | [number, number], side: "_bottom" | "_top") => Point2D | null,
): void {
  const { safeDt, pal, theme, isFocused, isRevealed, resolveAccent } = frame;
  const tp = pal.tactile;
  for (const ent of stageNodes.values()) {
    const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
    const focused = isFocused(ent.id, ent.spec.group);
    const isMuted = ent.spec.state === "muted";
    const targetOp = revealed ? (focused && !isMuted ? 1 : 0.36) : 0;
    const targetScale = revealed ? 1 : 0.94;

    ent.x = stepSpring(ent.x, ent.spec.x, safeDt, 210);
    ent.y = stepSpring(ent.y, ent.spec.y, safeDt, 210);
    ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 200);
    ent.scale = stepSpring(ent.scale, targetScale, safeDt, 210);

    const op = Math.max(0, Math.min(1, ent.opacity.value));
    ent.el.style.display = op < 0.01 ? "none" : "";
    if (op < 0.01) continue;

    const shape = ent.spec.shape ?? "tile";
    const w = shape === "circle" ? (ent.spec.r ?? 32) * 2 : (ent.spec.w ?? 96);
    const h = shape === "circle" ? (ent.spec.r ?? 32) * 2 : (ent.spec.h ?? 64);
    const cx = w * 0.5;
    const cy = h * 0.5;

    ent.el.setAttribute(
      "transform",
      `translate(${(ent.x.value + cx).toFixed(2)}, ${(ent.y.value + cy).toFixed(2)}) scale(${ent.scale.value.toFixed(4)}) translate(${(-cx).toFixed(2)}, ${(-cy).toFixed(2)})`,
    );
    ent.el.setAttribute("opacity", op.toFixed(3));

    const isActive = ent.spec.state === "active";
    const acc = resolveAccent(ent.id, ent.spec.group, ent.spec.accent);
    const stroke = isActive && acc ? pal.accents[acc] : tp.tileStroke;
    const strokeW = isActive ? 1.75 : 1;

    if (shape === "circle") {
      ent.tileRect.style.display = "none";
      ent.tileHighlight.style.display = "none";
      setAttrs(ent.circleShape, {
        cx,
        cy,
        r: Math.max(8, (ent.spec.r ?? 32) - 1),
        fill: tp.tileFill,
        stroke,
        "stroke-width": strokeW,
      });
      ent.circleShape.style.display = "";
    } else {
      ent.circleShape.style.display = "none";
      setAttrs(ent.tileRect, {
        x: 1,
        y: 1,
        width: w - 2,
        height: h - 2,
        fill: tp.tileFill,
        stroke,
        "stroke-width": strokeW,
      });
      ent.tileRect.style.display = "";
      setAttrs(ent.tileHighlight, {
        x1: 9,
        y1: 2.3,
        x2: w - 9,
        y2: 2.3,
        stroke: tp.tileTopHighlight,
        "stroke-width": 1,
      });
      ent.tileHighlight.style.display = "";
    }

    const hasSub = Boolean(ent.spec.sublabel);
    ent.valueText.textContent = ent.spec.value;
    setAttrs(ent.valueText, {
      x: cx,
      y: hasSub ? h * 0.41 : cy,
      fill: tp.tileInk,
    });

    if (hasSub) {
      ent.subText.textContent = ent.spec.sublabel!;
      setAttrs(ent.subText, {
        x: cx,
        y: h * 0.72,
        fill: tp.tileSubInk,
      });
      ent.subText.style.display = "";
    } else {
      ent.subText.style.display = "none";
    }
  }

  // 6e. Step & render Smooth Cubic Bézier ArcLinks (Single Active Thread!)
  const activeArcEls: SVGGElement[] = [];
  for (const ent of arcLinks.values()) {
    const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
    const focused = isFocused(ent.id, ent.spec.group);
    const targetOp = revealed ? (focused ? 1 : 0.25) : 0;

    ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 210);
    const op = Math.max(0, Math.min(1, ent.opacity.value));

    const pFrom = resolveArcEndpoint(ent.spec.from, "_bottom");
    const pTo = resolveArcEndpoint(ent.spec.to, "_top");
    if (op < 0.01 || !pFrom || !pTo) {
      ent.el.style.display = "none";
      continue;
    }

    const bez = buildArcBezier(pFrom, pTo, ent.spec.curveDip);
    ent.midpoint = bez.midpoint;
    ent.el.style.display = "";
    ent.el.setAttribute("opacity", op.toFixed(3));

    const isActive = Boolean(ent.spec.active);
    const acc = resolveAccent(ent.id, ent.spec.group, ent.spec.accent) ?? "cobalt";
    const accentColor = pal.accents[acc];

    if (isActive) {
      activeArcEls.push(ent.el);
      const speed = ent.spec.pulseSpeed ?? 0.56;
      ent.pulsePhase = (ent.pulsePhase + safeDt * speed) % 1;

      setAttrs(ent.glowPath, {
        d: bez.d,
        stroke: accentColor,
        "stroke-width": 6,
        opacity: theme === "dark" ? 0.22 : 0.14,
      });
      ent.glowPath.style.display = "";

      setAttrs(ent.strokePath, {
        d: bez.d,
        stroke: accentColor,
        "stroke-width": 2.2,
        opacity: 1,
      });

      setAttrs(ent.startRing, {
        cx: pFrom.x,
        cy: pFrom.y,
        r: 3.2,
        fill: pal.bg,
        stroke: accentColor,
        "stroke-width": 1.6,
      });
      setAttrs(ent.endRing, {
        cx: pTo.x,
        cy: pTo.y,
        r: 3.4,
        fill: pal.bg,
        stroke: accentColor,
        "stroke-width": 1.6,
      });
      ent.startRing.style.display = "";
      ent.endRing.style.display = "";

      if (ent.spec.pulse !== false) {
        const pt = sampleCubicBezier(bez.p0, bez.p1, bez.p2, bez.p3, ent.pulsePhase);
        setAttrs(ent.pulseHalo, {
          cx: pt.x,
          cy: pt.y,
          fill: accentColor,
          opacity: theme === "dark" ? 0.42 : 0.28,
        });
        setAttrs(ent.pulseCore, {
          cx: pt.x,
          cy: pt.y,
          fill: accentColor,
          stroke: "#ffffff",
          "stroke-width": 1.35,
        });
        ent.pulseHalo.style.display = "";
        ent.pulseCore.style.display = "";
      } else {
        ent.pulseHalo.style.display = "none";
        ent.pulseCore.style.display = "none";
      }
    } else {
      ent.glowPath.style.display = "none";
      ent.pulseHalo.style.display = "none";
      ent.pulseCore.style.display = "none";

      setAttrs(ent.strokePath, {
        d: bez.d,
        stroke: tp.threadInactive,
        "stroke-width": 1.05,
        opacity: 1,
      });

      setAttrs(ent.startRing, {
        cx: pFrom.x,
        cy: pFrom.y,
        r: 1.8,
        fill: tp.threadInactive,
        stroke: "none",
      });
      setAttrs(ent.endRing, {
        cx: pTo.x,
        cy: pTo.y,
        r: 1.8,
        fill: tp.threadInactive,
        stroke: "none",
      });
      ent.startRing.style.display = "";
      ent.endRing.style.display = "";
    }
  }
  for (const el of activeArcEls) {
    if (arcLinksLayer.lastChild !== el) arcLinksLayer.appendChild(el);
  }

  // 6f. Step & render Tactile Flow Pipes (clean animated packet conduits)
  for (const ent of flowPipes.values()) {
    const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
    const focused = isFocused(ent.id, ent.spec.group);
    const targetOp = revealed ? (focused ? 1 : 0.25) : 0;

    ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 200);
    const op = Math.max(0, Math.min(1, ent.opacity.value));
    const pFrom = resolveArcEndpoint(ent.spec.from, "_bottom");
    const pTo = resolveArcEndpoint(ent.spec.to, "_top");
    if (op < 0.01 || !pFrom || !pTo) {
      ent.el.style.display = "none";
      continue;
    }

    const geom = computeFlowPipeGeometry(pFrom, pTo, ent.spec.laneOffset ?? 0);
    ent.midpoint = geom.midpoint;

    const isActive = Boolean(ent.spec.active);
    const acc = resolveAccent(ent.id, ent.spec.group, ent.spec.accent) ?? "teal";
    const color = isActive ? pal.accents[acc] : tp.threadInactive;
    const rate = ent.spec.rate ?? 0.55;
    ent.phase = (ent.phase + safeDt * rate) % 1;

    ent.el.style.display = "";
    ent.el.setAttribute("opacity", op.toFixed(3));
    setAttrs(ent.trackPath, { d: geom.d, stroke: tp.pipeTrack, "stroke-width": 4.5 });
    setAttrs(ent.strokePath, { d: geom.d, stroke: color, "stroke-width": isActive ? 1.8 : 1.1 });

    if (ent.spec.arrowhead !== false) {
      setAttrs(ent.arrowPath, {
        d: geom.arrowPath,
        stroke: color,
        "stroke-width": isActive ? 1.9 : 1.25,
      });
      ent.arrowPath.style.display = "";
    } else {
      ent.arrowPath.style.display = "none";
    }

    for (let i = 0; i < ent.beads.length; i++) {
      const bead = ent.beads[i]!;
      if (isActive && rate > 0) {
        const u = (ent.phase + i / ent.beads.length) % 1;
        const pt = sampleCubicBezier(geom.start, geom.p1, geom.p2, geom.end, u);
        setAttrs(bead, { cx: pt.x, cy: pt.y, fill: pal.accents[acc], opacity: 0.92 });
        bead.style.display = "";
      } else {
        bead.style.display = "none";
      }
    }

    const labelStr = formatFlowPipeLabel(ent.spec.label);
    if (labelStr) {
      ent.labelText.textContent = labelStr;
      setAttrs(ent.labelText, {
        x: geom.labelPos.x,
        y: geom.labelPos.y,
        fill: isActive ? pal.accents[acc] : tp.eyebrowInk,
      });
      ent.labelText.style.display = "";
    } else {
      ent.labelText.style.display = "none";
    }
  }
}
