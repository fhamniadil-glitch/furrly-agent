import {
  stepSpring,
} from "./motion.ts";
import {
  computeLiftArcOffset,
} from "./routing.ts";
import {
  type TrackTileSpec,
} from "./types.ts";
import {
  svgEl,
  setAttrs,
} from "./svg.ts";
import {
  type TrackTileDom,
  type TrackEntity,
  type DiagramFrame,
} from "./entities.ts";

export function paintTracks(
  frame: DiagramFrame,
  tracks: Map<string, TrackEntity>,
): void {
  const { safeDt, pal, isFocused, isRevealed, resolveAccent } = frame;
  const tp = pal.tactile;
  for (const ent of tracks.values()) {
    const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
    const focused = isFocused(ent.id, ent.spec.group);
    const targetOp = revealed ? (focused ? 1 : 0.34) : 0;
    const targetScale = revealed ? 1 : 0.96;

    ent.x = stepSpring(ent.x, ent.spec.x, safeDt, 210);
    ent.y = stepSpring(ent.y, ent.spec.y, safeDt, 210);
    ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 200);
    ent.scale = stepSpring(ent.scale, targetScale, safeDt, 210);

    const slots = Math.max(1, Math.round(ent.spec.slots));
    const slotW = ent.spec.slotW ?? 118;
    const slotH = ent.spec.slotH ?? 84;
    const gap = ent.spec.gap ?? 24;
    const railW = slots * slotW + Math.max(0, slots - 1) * gap;
    const padX = 14;
    const padY = 12;
    const evictEdge = Boolean(ent.spec.evictEdge);

    // Rebuild recessed slot cavities if count changed
    while (ent.slotDoms.length < slots) {
      const g = svgEl("g", { class: "ec-track-slot" });
      const wellRect = svgEl("rect", { rx: "10", ry: "10" });
      const wellInset = svgEl("line", { "stroke-linecap": "round" });
      const numeralText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "11",
        "font-weight": "500",
        "letter-spacing": "0.10em",
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      g.appendChild(wellRect);
      g.appendChild(wellInset);
      g.appendChild(numeralText);
      ent.slotsLayer.appendChild(g);
      ent.slotDoms.push({ g, wellRect, wellInset, numeralText });
    }
    while (ent.slotDoms.length > slots) {
      ent.slotDoms.pop()?.g.remove();
    }

    // Reset dynamic anchors
    ent.anchors.clear();
    ent.tileRects.clear();
    ent.anchors.set(ent.id, { x: ent.x.value + railW * 0.5, y: ent.y.value + slotH * 0.5 });
    ent.anchors.set(`${ent.id}_top`, { x: ent.x.value + railW * 0.5, y: ent.y.value - padY });
    ent.anchors.set(`${ent.id}_bottom`, {
      x: ent.x.value + railW * 0.5,
      y: ent.y.value + slotH + padY + 2,
    });

    for (let i = 0; i < slots; i++) {
      const sx = i * (slotW + gap);
      const sDom = ent.slotDoms[i]!;
      sDom.g.setAttribute("transform", `translate(${sx.toFixed(1)}, 0)`);
      setAttrs(sDom.wellRect, {
        x: 0,
        y: 0,
        width: slotW,
        height: slotH,
        fill: tp.wellFill,
        stroke: tp.wellStroke,
        "stroke-width": 1,
      });
      setAttrs(sDom.wellInset, {
        x1: 8,
        y1: 1.5,
        x2: slotW - 8,
        y2: 1.5,
        stroke: tp.wellInsetLine,
        "stroke-width": 1,
      });
      sDom.numeralText.textContent = String(i + 1).padStart(2, "0");
      setAttrs(sDom.numeralText, {
        x: slotW * 0.5,
        y: slotH * 0.52,
        fill: tp.wellNumeral,
      });

      ent.anchors.set(`${ent.id}_slot_${i}`, {
        x: ent.x.value + sx + slotW * 0.5,
        y: ent.y.value + slotH * 0.5,
      });
    }

    // Whisper-thin double-headed hairline ticks between adjacent occupied tiles
    const showLinks = ent.spec.showLinks !== false;
    const occupiedCount = Math.min(slots, ent.spec.tiles.length);
    const linkCount = showLinks ? Math.max(0, occupiedCount - 1) : 0;
    while (ent.linkPaths.length < linkCount) {
      const p = svgEl("path", { fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" });
      ent.linksLayer.appendChild(p);
      ent.linkPaths.push(p);
    }
    while (ent.linkPaths.length > linkCount) {
      ent.linkPaths.pop()?.remove();
    }
    for (let i = 0; i < linkCount; i++) {
      const leftTile = ent.spec.tiles[i];
      const rightTile = ent.spec.tiles[i + 1];
      const midX = i * (slotW + gap) + slotW + gap * 0.5;
      const midY = slotH * 0.5;
      const half = Math.max(4, Math.min(7.5, gap * 0.34));
      const chev = 2.6;
      const d = `M ${(midX - half).toFixed(1)} ${midY.toFixed(1)} H ${(midX + half).toFixed(1)} M ${(midX - half + chev).toFixed(1)} ${(midY - chev).toFixed(1)} L ${(midX - half).toFixed(1)} ${midY.toFixed(1)} L ${(midX - half + chev).toFixed(1)} ${(midY + chev).toFixed(1)} M ${(midX + half - chev).toFixed(1)} ${(midY - chev).toFixed(1)} L ${(midX + half).toFixed(1)} ${midY.toFixed(1)} L ${(midX + half - chev).toFixed(1)} ${(midY + chev).toFixed(1)}`;
      const activeNeighbor =
        leftTile?.state === "active" ||
        leftTile?.state === "promoted" ||
        rightTile?.state === "active" ||
        rightTile?.state === "promoted";
      const activeAcc = leftTile?.accent ?? rightTile?.accent ?? null;
      setAttrs(ent.linkPaths[i]!, {
        d,
        stroke: activeNeighbor && activeAcc ? pal.accents[activeAcc] : tp.linkTickInk,
        "stroke-width": activeNeighbor ? 1.35 : 1.05,
        opacity: activeNeighbor ? 0.78 : 0.85,
      });
    }

    // Prepare target tile specs: active rail tiles + evicted drop-off tiles
    const isInitialMount = ent.tileDoms.size === 0;
    const presentIds = new Set<string>();
    const liftedDoms: TrackTileDom[] = [];
    let hasVisibleEvicted = false;

    const ensureTileDom = (
      tileSpec: TrackTileSpec,
      spawnX: number,
      spawnY: number,
      spawnOp: number,
      spawnScale: number,
      initSlot: number | null,
    ): TrackTileDom => {
      let dom = ent.tileDoms.get(tileSpec.id);
      if (!dom) {
        const g = svgEl("g", { class: "ec-track-tile", "data-tile-id": tileSpec.id });
        const cardRect = svgEl("rect", {
          rx: "9",
          ry: "9",
          filter: "url(#ec-tactile-shadow)",
        });
        const topHighlight = svgEl("line", { "stroke-linecap": "round" });
        const accentPip = svgEl("rect", { rx: "1.25", ry: "1.25" });
        const keyText = svgEl("text", {
          "font-family": "var(--sans, ui-sans-serif, system-ui, sans-serif)",
          "font-size": "22",
          "font-weight": "700",
          "letter-spacing": "-0.02em",
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });
        const subText = svgEl("text", {
          "font-family": "var(--mono, ui-monospace, monospace)",
          "font-size": "11.5",
          "font-weight": "500",
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });

        g.appendChild(cardRect);
        g.appendChild(topHighlight);
        g.appendChild(accentPip);
        g.appendChild(keyText);
        g.appendChild(subText);
        ent.tilesLayer.appendChild(g);

        dom = {
          id: tileSpec.id,
          g,
          cardRect,
          topHighlight,
          accentPip,
          keyText,
          subText,
          x: { value: spawnX, velocity: 0 },
          y: { value: spawnY, velocity: 0 },
          rot: { value: 0, velocity: 0 },
          opacity: { value: spawnOp, velocity: 0 },
          scale: { value: spawnScale, velocity: 0 },
          prevSlot: initSlot,
          arcFromX: spawnX,
          arcToX: spawnX,
          arcPeak: 0,
          arcActive: false,
          liveLiftY: 0,
          wasEvicted: false,
        };
        ent.tileDoms.set(tileSpec.id, dom);
      }
      return dom;
    };

    const styleTileDom = (
      dom: TrackTileDom,
      tileSpec: TrackTileSpec,
      liveX: number,
      liveY: number,
      isEvicted: boolean,
    ) => {
      const isHighlighted =
        !isEvicted && (tileSpec.state === "active" || tileSpec.state === "promoted");
      const tileAcc = resolveAccent(tileSpec.id, ent.spec.group, tileSpec.accent);
      const accentColor = tileAcc ? pal.accents[tileAcc] : pal.accents.cobalt;
      const isLifted = Math.abs(dom.liveLiftY) > 2;

      const cx = slotW * 0.5;
      const cy = slotH * 0.5;
      dom.g.setAttribute(
        "transform",
        `translate(${(liveX + cx).toFixed(2)}, ${(liveY + cy).toFixed(2)}) rotate(${dom.rot.value.toFixed(2)}) scale(${dom.scale.value.toFixed(4)}) translate(${(-cx).toFixed(2)}, ${(-cy).toFixed(2)})`,
      );
      dom.g.setAttribute("opacity", Math.max(0, Math.min(1, dom.opacity.value)).toFixed(3));

      setAttrs(dom.cardRect, {
        x: 1,
        y: 1,
        width: slotW - 2,
        height: slotH - 2,
        fill: tp.tileFill,
        stroke: isEvicted
          ? tileAcc
            ? pal.accents[tileAcc]
            : pal.accents.ember
          : isHighlighted
            ? accentColor
            : tp.tileStroke,
        "stroke-width": isHighlighted || isEvicted ? 1.65 : 1,
        filter: isLifted ? "url(#ec-tactile-lifted-shadow)" : "url(#ec-tactile-shadow)",
      });

      setAttrs(dom.topHighlight, {
        x1: 10,
        y1: 2.4,
        x2: slotW - 10,
        y2: 2.4,
        stroke: tp.tileTopHighlight,
        "stroke-width": 1,
      });

      if (isHighlighted) {
        setAttrs(dom.accentPip, {
          x: slotW * 0.5 - 9,
          y: 7,
          width: 18,
          height: 2.5,
          fill: accentColor,
        });
        dom.accentPip.style.display = "";
      } else {
        dom.accentPip.style.display = "none";
      }

      const hasSub = tileSpec.sublabel != null && tileSpec.sublabel !== "";
      dom.keyText.textContent = tileSpec.key;
      setAttrs(dom.keyText, {
        x: slotW * 0.5,
        y: hasSub ? slotH * 0.43 : slotH * 0.52,
        fill: tp.tileInk,
      });

      if (hasSub) {
        dom.subText.textContent = tileSpec.sublabel!;
        setAttrs(dom.subText, {
          x: slotW * 0.5,
          y: slotH * 0.72,
          fill: tp.tileSubInk,
        });
        dom.subText.style.display = "";
      } else {
        dom.subText.style.display = "none";
      }

      const worldX = ent.x.value + liveX;
      const worldY = ent.y.value + liveY;
      ent.tileRects.set(tileSpec.id, { x: worldX, y: worldY, w: slotW, h: slotH });
      ent.anchors.set(tileSpec.id, { x: worldX + slotW * 0.5, y: worldY + slotH * 0.5 });
      ent.anchors.set(`${tileSpec.id}_top`, { x: worldX + slotW * 0.5, y: worldY - 1 });
      ent.anchors.set(`${tileSpec.id}_bottom`, {
        x: worldX + slotW * 0.5,
        y: worldY + slotH + 6,
      });
    };

    // 1) Active rail tiles
    for (let i = 0; i < Math.min(slots, ent.spec.tiles.length); i++) {
      const tile = ent.spec.tiles[i]!;
      presentIds.add(tile.id);
      const targetX = i * (slotW + gap);
      const spawnX = isInitialMount ? targetX : Math.max(-24, targetX - 24);
      const spawnY = isInitialMount ? 0 : -12;
      const dom = ensureTileDom(
        tile,
        spawnX,
        spawnY,
        isInitialMount ? 1 : 0.05,
        isInitialMount ? 1 : 0.94,
        i,
      );

      // Trigger physical parabolic lift-arc when promoted leftward across neighbors!
      if (dom.prevSlot !== null && dom.prevSlot !== i) {
        if (i < dom.prevSlot && !dom.wasEvicted) {
          dom.arcFromX = dom.x.value;
          dom.arcToX = targetX;
          dom.arcPeak = Math.min(42, 26 + (dom.prevSlot - i) * 7);
          dom.arcActive = true;
        } else {
          dom.arcActive = false;
        }
        dom.prevSlot = i;
      }
      dom.wasEvicted = false;

      // Slightly softer spring during lift-arc so the user clearly enjoys the arc motion
      const xStiff = dom.arcActive ? 145 : 205;
      dom.x = stepSpring(dom.x, targetX, safeDt, xStiff);
      dom.y = stepSpring(dom.y, 0, safeDt, 210);
      dom.rot = stepSpring(dom.rot, 0, safeDt, 210);
      dom.opacity = stepSpring(dom.opacity, 1, safeDt, 220);
      dom.scale = stepSpring(dom.scale, 1, safeDt, 220);

      let liftY = 0;
      if (dom.arcActive) {
        const span = dom.arcToX - dom.arcFromX;
        const progress =
          Math.abs(span) > 1
            ? Math.max(0, Math.min(1, (dom.x.value - dom.arcFromX) / span))
            : 1;
        liftY = computeLiftArcOffset(progress, dom.arcPeak);
        if (Math.abs(dom.x.value - dom.arcToX) < 1.2 && Math.abs(dom.x.velocity) < 8) {
          dom.arcActive = false;
          liftY = 0;
        }
      }
      dom.liveLiftY = liftY;
      const liveX = dom.x.value;
      const liveY = dom.y.value + liftY;
      if (Math.abs(liftY) > 1.5) liftedDoms.push(dom);

      dom.g.style.display = "";
      styleTileDom(dom, tile, liveX, liveY, false);
    }

    // 2) Evicted drop-off tiles (slide smoothly off the chamfered right edge!)
    const evList = ent.spec.evictedTiles ?? [];
    for (let i = 0; i < evList.length; i++) {
      const tile = evList[i]!;
      if (presentIds.has(tile.id)) continue;
      presentIds.add(tile.id);
      hasVisibleEvicted = true;

      const lastSlotX = (slots - 1) * (slotW + gap);
      const dropX = railW + 40;
      const dropY = 20;
      const dom = ensureTileDom(tile, lastSlotX, 0, 0.96, 1, slots - 1);
      dom.arcActive = false;
      dom.liveLiftY = 0;
      dom.wasEvicted = true;

      dom.x = stepSpring(dom.x, dropX, safeDt, 150);
      dom.y = stepSpring(dom.y, dropY, safeDt, 150);
      dom.rot = stepSpring(dom.rot, 7.5, safeDt, 150);
      dom.opacity = stepSpring(dom.opacity, 0.56, safeDt, 170);
      dom.scale = stepSpring(dom.scale, 0.96, safeDt, 170);

      dom.g.style.display = "";
      styleTileDom(dom, tile, dom.x.value, dom.y.value, true);
    }

    // Fade out & clean up removed tiles
    for (const [tid, dom] of ent.tileDoms) {
      if (presentIds.has(tid)) continue;
      dom.opacity = stepSpring(dom.opacity, 0, safeDt, 240);
      if (dom.opacity.value < 0.02) {
        dom.g.remove();
        ent.tileDoms.delete(tid);
      } else {
        dom.g.setAttribute("opacity", dom.opacity.value.toFixed(3));
      }
    }

    // Ensure lifted arcing tiles paint ABOVE sliding neighbors!
    for (const lDom of liftedDoms) {
      if (ent.tilesLayer.lastChild !== lDom.g) {
        ent.tilesLayer.appendChild(lDom.g);
      }
    }

    // Register eviction drop-off edge anchor cleanly at bottom of drop zone
    ent.anchors.set(`${ent.id}_evict`, {
      x: ent.x.value + (hasVisibleEvicted ? railW + 40 + slotW * 0.5 : railW + 48),
      y: ent.y.value + (hasVisibleEvicted ? 20 + slotH + 6 : slotH + padY + 2),
    });

    const op = Math.max(0, Math.min(1, ent.opacity.value));
    ent.el.style.display = op < 0.01 ? "none" : "";
    if (op < 0.01) continue;

    const midX = railW * 0.5;
    const midY = slotH * 0.5;
    ent.el.setAttribute(
      "transform",
      `translate(${(ent.x.value + midX).toFixed(2)}, ${(ent.y.value + midY).toFixed(2)}) scale(${ent.scale.value.toFixed(4)}) translate(${(-midX).toFixed(2)}, ${(-midY).toFixed(2)})`,
    );
    ent.el.setAttribute("opacity", op.toFixed(3));

    // Eyebrow & end-cap ticks — silk-screened cleanly in the left margin so overhead arcLinks never cross text
    const leftTick = ent.spec.leftTick ?? "|← MRU";
    const rightTick = ent.spec.rightTick ?? "LRU →|";
    const evictLabel = ent.spec.evictLabel ?? "evict ↘";

    if (ent.spec.eyebrow) {
      ent.eyebrowText.textContent = ent.spec.eyebrow.toUpperCase();
      setAttrs(ent.eyebrowText, {
        x: -padX - 16,
        y: leftTick ? slotH * 0.5 - 9 : slotH * 0.5 + 3,
        "text-anchor": "end",
        fill: tp.eyebrowInk,
      });
      ent.eyebrowText.style.display = "";
    } else {
      ent.eyebrowText.style.display = "none";
    }

    if (leftTick) {
      ent.leftTickText.textContent = leftTick;
      setAttrs(ent.leftTickText, {
        x: -padX - 16,
        y: ent.spec.eyebrow ? slotH * 0.5 + 9 : slotH * 0.5,
        fill: tp.tickInk,
      });
      ent.leftTickText.style.display = "";
    } else {
      ent.leftTickText.style.display = "none";
    }

    if (evictEdge) {
      // Align LRU →| and evict ↘ cleanly on the top baseline flanking the dashed drop-off line
      if (rightTick) {
        ent.rightTickText.textContent = rightTick;
        setAttrs(ent.rightTickText, {
          x: railW + 4,
          y: -padY - 12,
          "text-anchor": "end",
          "dominant-baseline": "auto",
          fill: tp.tickInk,
        });
        ent.rightTickText.style.display = "";
      } else {
        ent.rightTickText.style.display = "none";
      }
      ent.evictTickText.textContent = evictLabel;
      setAttrs(ent.evictTickText, {
        x: railW + 26,
        y: -padY - 12,
        "text-anchor": "start",
        "dominant-baseline": "auto",
        fill: hasVisibleEvicted ? pal.accents.ember : tp.tickInk,
      });
      ent.evictTickText.style.display = "";
      setAttrs(ent.evictLine, {
        x1: railW + 19,
        y1: -padY - 4,
        x2: railW + 19,
        y2: slotH + padY + 4,
        stroke: hasVisibleEvicted ? pal.accents.ember : tp.evictEdgeLine,
        "stroke-opacity": hasVisibleEvicted ? 0.65 : 1,
        "stroke-width": 1.15,
      });
      ent.evictLine.style.display = "";
    } else {
      ent.evictLine.style.display = "none";
      ent.evictTickText.style.display = "none";
      if (rightTick) {
        ent.rightTickText.textContent = rightTick;
        setAttrs(ent.rightTickText, {
          x: railW + padX + 14,
          y: slotH * 0.5,
          "text-anchor": "start",
          "dominant-baseline": "central",
          fill: tp.tickInk,
        });
        ent.rightTickText.style.display = "";
      } else {
        ent.rightTickText.style.display = "none";
      }
    }

    // Milled plate path (chamfered right exit lip when evictEdge is true)
    const x0 = -padX;
    const y0 = -padY;
    const y1 = slotH + padY;
    const r = 14;
    let plateD: string;
    if (evictEdge) {
      const xr = railW + 8;
      const ch = 7;
      plateD = `M ${(x0 + r).toFixed(1)} ${y0.toFixed(1)} H ${xr.toFixed(1)} L ${(xr + ch).toFixed(1)} ${(y0 + ch).toFixed(1)} V ${(y1 - ch).toFixed(1)} L ${xr.toFixed(1)} ${y1.toFixed(1)} H ${(x0 + r).toFixed(1)} Q ${x0.toFixed(1)} ${y1.toFixed(1)} ${x0.toFixed(1)} ${(y1 - r).toFixed(1)} V ${(y0 + r).toFixed(1)} Q ${x0.toFixed(1)} ${y0.toFixed(1)} ${(x0 + r).toFixed(1)} ${y0.toFixed(1)} Z`;
    } else {
      const x1 = railW + padX;
      plateD = `M ${(x0 + r).toFixed(1)} ${y0.toFixed(1)} H ${(x1 - r).toFixed(1)} Q ${x1.toFixed(1)} ${y0.toFixed(1)} ${x1.toFixed(1)} ${(y0 + r).toFixed(1)} V ${(y1 - r).toFixed(1)} Q ${x1.toFixed(1)} ${y1.toFixed(1)} ${(x1 - r).toFixed(1)} ${y1.toFixed(1)} H ${(x0 + r).toFixed(1)} Q ${x0.toFixed(1)} ${y1.toFixed(1)} ${x0.toFixed(1)} ${(y1 - r).toFixed(1)} V ${(y0 + r).toFixed(1)} Q ${x0.toFixed(1)} ${y0.toFixed(1)} ${(x0 + r).toFixed(1)} ${y0.toFixed(1)} Z`;
    }
    setAttrs(ent.platePath, {
      d: plateD,
      fill: tp.plateFill,
      stroke: tp.plateStroke,
      "stroke-width": 1,
    });
  }
}
