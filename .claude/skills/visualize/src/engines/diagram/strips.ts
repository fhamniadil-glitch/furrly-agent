import {
  stepSpring,
} from "./motion.ts";
import {
  svgEl,
  setAttrs,
} from "./svg.ts";
import {
  type StripEntity,
  type DiagramFrame,
} from "./entities.ts";

export function paintStrips(
  frame: DiagramFrame,
  strips: Map<string, StripEntity>,
): void {
  const { safeDt, pal, theme, isFocused, isRevealed, resolveAccent } = frame;
  const tp = pal.tactile;
  for (const ent of strips.values()) {
    const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
    const focused = isFocused(ent.id, ent.spec.group);
    const targetOp = revealed ? (focused ? 1 : 0.34) : 0;
    const targetScale = revealed ? 1 : 0.96;

    ent.x = stepSpring(ent.x, ent.spec.x, safeDt, 220);
    ent.y = stepSpring(ent.y, ent.spec.y, safeDt, 220);
    ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 200);
    ent.scale = stepSpring(ent.scale, targetScale, safeDt, 210);

    const itemW = ent.spec.itemW ?? 72;
    const itemH = ent.spec.itemH ?? 46;
    const gap = ent.spec.gap ?? 10;
    const count = ent.spec.items.length;
    const totalW = Math.max(itemW, count * itemW + Math.max(0, count - 1) * gap);
    const padX = 8;
    const padY = 7;

    // Keep live anchors updated even while fading
    ent.anchors.clear();
    ent.itemRects.clear();
    ent.anchors.set(ent.id, { x: ent.x.value + totalW * 0.5, y: ent.y.value + itemH * 0.5 });
    ent.anchors.set(`${ent.id}_top`, { x: ent.x.value + totalW * 0.5, y: ent.y.value - 2 });
    ent.anchors.set(`${ent.id}_bottom`, { x: ent.x.value + totalW * 0.5, y: ent.y.value + itemH + 8 });

    const activeItemIds = new Set<string>();
    for (let i = 0; i < count; i++) {
      const item = ent.spec.items[i]!;
      activeItemIds.add(item.id);
      let dom = ent.itemDoms.get(item.id);
      if (!dom) {
        const g = svgEl("g", { class: "ec-strip-key", "data-key-id": item.id });
        const wellRect = svgEl("rect", { rx: "8", ry: "8" });
        const wellInset = svgEl("line", { "stroke-linecap": "round" });
        const capGroup = svgEl("g", { class: "ec-strip-cap" });
        const capRect = svgEl("rect", {
          rx: "7.5",
          ry: "7.5",
          filter: "url(#ec-tactile-shadow)",
        });
        const capHighlight = svgEl("line", { "stroke-linecap": "round" });
        const keyText = svgEl("text", {
          "font-family": "var(--sans, ui-sans-serif, system-ui, sans-serif)",
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });
        const dotHalo = svgEl("circle", { r: "7", filter: "url(#ec-dot-glow)" });
        const dotCore = svgEl("circle", { r: "3.5" });

        capGroup.appendChild(capRect);
        capGroup.appendChild(capHighlight);
        capGroup.appendChild(keyText);
        g.appendChild(wellRect);
        g.appendChild(wellInset);
        g.appendChild(capGroup);
        g.appendChild(dotHalo);
        g.appendChild(dotCore);
        ent.itemsLayer.appendChild(g);

        dom = {
          g,
          wellRect,
          wellInset,
          capGroup,
          capRect,
          capHighlight,
          keyText,
          dotHalo,
          dotCore,
          press: { value: item.active ? 2.5 : 0, velocity: 0 },
        };
        ent.itemDoms.set(item.id, dom);
      }

      const isActive = Boolean(item.active);
      const isOccupied = item.occupied !== undefined ? Boolean(item.occupied) : isActive;
      dom.press = stepSpring(dom.press, isActive ? 2.5 : 0, safeDt, 320);

      const localX = i * (itemW + gap);
      const worldX = ent.x.value + localX;
      const worldY = ent.y.value;
      ent.itemRects.set(item.id, { x: worldX, y: worldY, w: itemW, h: itemH });
      ent.anchors.set(item.id, { x: worldX + itemW * 0.5, y: worldY + itemH * 0.5 });
      ent.anchors.set(`${item.id}_top`, { x: worldX + itemW * 0.5, y: worldY - 2 });
      ent.anchors.set(`${item.id}_bottom`, {
        x: worldX + itemW * 0.5,
        y: worldY + itemH + 8 + dom.press.value * 0.5,
      });

      dom.g.setAttribute("transform", `translate(${localX.toFixed(1)}, 0)`);
      dom.g.setAttribute("opacity", item.dimmed ? "0.42" : "1");

      const itemAccent = resolveAccent(item.id, ent.spec.group, item.accent);
      const accentColor = itemAccent ? pal.accents[itemAccent] : pal.accents.cobalt;

      // Milled well
      setAttrs(dom.wellRect, {
        x: 0,
        y: 0,
        width: itemW,
        height: itemH,
        fill: tp.wellFill,
        stroke: !isOccupied && isActive ? accentColor : tp.wellStroke,
        "stroke-width": !isOccupied && isActive ? 1.4 : 1,
      });
      setAttrs(dom.wellInset, {
        x1: 5,
        y1: 1.5,
        x2: itemW - 5,
        y2: 1.5,
        stroke: tp.wellInsetLine,
        "stroke-width": 1,
      });

      // Mechanical keycap depression spring
      dom.capGroup.setAttribute("transform", `translate(0, ${dom.press.value.toFixed(2)})`);

      if (isOccupied) {
        setAttrs(dom.capRect, {
          x: 1,
          y: 1,
          width: itemW - 2,
          height: itemH - 2,
          fill: tp.tileFill,
          stroke: isActive ? accentColor : tp.tileStroke,
          "stroke-width": isActive ? 1.65 : 1,
        });
        dom.capRect.style.display = "";
        setAttrs(dom.capHighlight, {
          x1: 8,
          y1: 2.3,
          x2: itemW - 8,
          y2: 2.3,
          stroke: tp.tileTopHighlight,
          "stroke-width": 1,
        });
        dom.capHighlight.style.display = "";
        dom.keyText.textContent = item.key;
        setAttrs(dom.keyText, {
          x: itemW * 0.5,
          y: itemH * 0.5 + 0.5,
          "font-size": 16,
          "font-weight": 680,
          fill: tp.tileInk,
        });
      } else {
        dom.capRect.style.display = "none";
        dom.capHighlight.style.display = "none";
        dom.keyText.textContent = item.key;
        setAttrs(dom.keyText, {
          x: itemW * 0.5,
          y: itemH * 0.5 + 0.5,
          "font-size": 14.5,
          "font-weight": 550,
          fill: isActive ? accentColor : tp.emptyKeyInk,
        });
      }

      // Single glowing anchor dot beneath the active keycap rim
      if (isActive) {
        const dotY = itemH + 8 + dom.press.value * 0.5;
        setAttrs(dom.dotHalo, {
          cx: itemW * 0.5,
          cy: dotY,
          fill: accentColor,
          opacity: theme === "dark" ? 0.34 : 0.22,
        });
        setAttrs(dom.dotCore, {
          cx: itemW * 0.5,
          cy: dotY,
          fill: accentColor,
        });
        dom.dotHalo.style.display = "";
        dom.dotCore.style.display = "";
      } else {
        dom.dotHalo.style.display = "none";
        dom.dotCore.style.display = "none";
      }
    }

    for (const [kid, dom] of ent.itemDoms) {
      if (!activeItemIds.has(kid)) {
        dom.g.remove();
        ent.itemDoms.delete(kid);
      }
    }

    const op = Math.max(0, Math.min(1, ent.opacity.value));
    ent.el.style.display = op < 0.01 ? "none" : "";
    if (op < 0.01) continue;

    const midX = totalW * 0.5;
    const midY = itemH * 0.5;
    ent.el.setAttribute(
      "transform",
      `translate(${(ent.x.value + midX).toFixed(2)}, ${(ent.y.value + midY).toFixed(2)}) scale(${ent.scale.value.toFixed(4)}) translate(${(-midX).toFixed(2)}, ${(-midY).toFixed(2)})`,
    );
    ent.el.setAttribute("opacity", op.toFixed(3));

    if (ent.spec.eyebrow) {
      ent.eyebrowText.textContent = ent.spec.eyebrow.toUpperCase();
      setAttrs(ent.eyebrowText, {
        x: -padX + 2,
        y: -padY - 11,
        fill: tp.eyebrowInk,
      });
      ent.eyebrowText.style.display = "";
    } else {
      ent.eyebrowText.style.display = "none";
    }

    setAttrs(ent.plateRect, {
      x: -padX,
      y: -padY,
      width: totalW + padX * 2,
      height: itemH + padY * 2,
      fill: tp.plateFill,
      stroke: tp.plateStroke,
      "stroke-width": 1,
    });
  }
}
