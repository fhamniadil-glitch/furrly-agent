// Browser runtime for declarative visualize.spec/1 scenes (bundled into offline HTML).
// Uses zero-eval constrained expressions and Engine C orthogonal edge routing.
import { routeOrthogonal } from "../engines/diagram/routing.ts";
import { createComponentRegistry } from "./components.mjs";
import { installModel } from "./model.mjs";

const NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  if (text != null) node.textContent = text;
  return node;
}

function layoutEntities(entities, relationships, width, height) {
  const layer = new Map(entities.map(e => [e.id, 0]));
  for (let pass = 0; pass < entities.length; pass++) {
    let moved = false;
    for (const r of relationships) {
      const next = Math.min(3, (layer.get(r.from) ?? 0) + 1);
      if (next > (layer.get(r.to) ?? 0)) { layer.set(r.to, next); moved = true; }
    }
    if (!moved) break;
  }
  const cols = [...new Set(entities.map(e => layer.get(e.id) ?? 0))].sort((a, b) => a - b);
  const colIdx = new Map(cols.map((c, i) => [c, i]));
  const groups = new Map();
  for (const e of entities) {
    const col = colIdx.get(layer.get(e.id) ?? 0);
    if (!groups.has(col)) groups.set(col, []);
    groups.get(col).push(e);
  }
  const numCols = Math.max(1, cols.length);
  const padX = Math.max(48, width * 0.08);
  const padY = Math.max(110, height * 0.17);
  const usableW = Math.max(320, width - padX * 2);
  const usableH = Math.max(240, height - padY - 190);
  const gapX = numCols > 1 ? Math.max(88, Math.min(120, usableW * 0.11)) : 0;
  const cardW = Math.min(220, Math.max(140, Math.floor((usableW - gapX * (numCols - 1)) / numCols)));
  const totalW = cardW * numCols + gapX * (numCols - 1);
  const startX = (width - totalW) / 2;

  const boxes = new Map();
  for (const [col, list] of groups) {
    const rows = list.length;
    const cardH = Math.min(96, Math.max(72, Math.floor((usableH - (rows - 1) * 24) / Math.max(1, rows))));
    const totalH = cardH * rows + Math.max(0, rows - 1) * 24;
    const startY = padY + (usableH - totalH) / 2;
    list.forEach((entity, r) => {
      boxes.set(entity.id, {
        x: Math.round(startX + col * (cardW + gapX)),
        y: Math.round(startY + r * (cardH + 24)),
        w: cardW,
        h: cardH,
        col,
      });
    });
  }
  return boxes;
}

function installDeclarativeSpecRuntime(spec) {
  const registry = createComponentRegistry(spec.customComponents ?? []);
  installModel(spec);

  globalThis.STUDIO_SCENE = {
    engineKind: "C",
    mount(canvas, opts) {
      const stage = canvas.parentElement;
      canvas.style.display = "none";
      const svg = svgEl("svg", { class: "ec-svg sd-spec-svg", role: "img", "aria-label": spec.title });
      svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
      const world = svgEl("g", { class: "ec-world" });
      const edgeLayer = svgEl("g", { class: "spec-edges" });
      const nodeLayer = svgEl("g", { class: "spec-nodes" });
      const defs = svgEl("defs");
      const marker = svgEl("marker", { id: "spec-arrow", markerWidth: 7, markerHeight: 7, refX: 6, refY: 3.5, orient: "auto" });
      marker.append(svgEl("path", { d: "M0 0L6.5 3.5L0 7Z", fill: "var(--ink-2)" }));
      defs.append(marker);
      world.append(edgeLayer, nodeLayer);
      svg.append(defs, world);
      stage.append(svg);

      let theme = opts.theme || "light";
      let focusIds = null;
      let latestSim = opts.simModel ? opts.simModel(opts.params, opts.variant, 0) : {};
      let boxes = new Map();

      function render() {
        const w = stage.clientWidth || window.innerWidth || 1280;
        const h = stage.clientHeight || window.innerHeight || 720;
        svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
        boxes = layoutEntities(spec.entities, spec.relationships, w, h);
        const allBoxes = [...boxes.values()];
        const dark = theme === "dark";
        const paperFill = dark ? "#111317" : "#f6f5f0";
        const cardFill = dark ? "#181b21" : "#fbfaf6";
        const cardStroke = dark ? "rgba(242,242,239,0.16)" : "#d8d5cb";
        const focusStroke = dark ? "#f2f2ef" : "#181816";
        const textInk = dark ? "#f2f2ef" : "#181816";
        const subInk = dark ? "#9fa3ac" : "#8c8a84";
        const edgeInk = dark ? "#8e939e" : "#78756e";
        const edgeDim = dark ? "#2a2e38" : "#dfddd4";
        const accentInk = dark ? "#e56b50" : "#b83b28";

        edgeLayer.replaceChildren();
        for (const rel of spec.relationships) {
          const from = boxes.get(rel.from);
          const to = boxes.get(rel.to);
          if (!from || !to) continue;
          const forward = from.col <= to.col;
          const route = routeOrthogonal(from, to, allBoxes, {
            fromSide: forward ? "right" : "left",
            toSide: forward ? "left" : "right",
            radius: 10, padding: 6, stub: 12,
          });
          const highlighted = !focusIds || focusIds.includes(rel.from) || focusIds.includes(rel.to);
          edgeLayer.append(svgEl("path", {
            d: route.path,
            fill: "none",
            stroke: highlighted ? edgeInk : edgeDim,
            "stroke-width": highlighted ? 1.5 : 1.1,
            "stroke-dasharray": rel.optional ? "5 4" : "none",
            "marker-end": "url(#spec-arrow)",
            opacity: highlighted ? 1 : 0.5,
          }));
          if (rel.label && route.points?.length >= 2) {
            const p0 = route.points[0];
            const p1 = route.points[route.points.length - 1];
            const mid = route.points.length === 2
              ? { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }
              : route.points[Math.floor(route.points.length / 2)];
            const availSpan = Math.max(54, Math.abs(p1.x - p0.x) - 14);
            const maxChars = Math.max(7, Math.min(18, Math.floor((availSpan - 14) / 6.2)));
            const shortEdge = rel.label.length > maxChars ? rel.label.slice(0, maxChars - 1) + "…" : rel.label;
            const pillW = Math.min(availSpan, Math.max(44, shortEdge.length * 6.2 + 14));
            edgeLayer.append(svgEl("rect", {
              x: mid.x - pillW / 2, y: mid.y - 23, width: pillW, height: 17, rx: 4,
              fill: paperFill, stroke: cardStroke, "stroke-width": 0.8,
            }));
            edgeLayer.append(svgEl("text", {
              x: mid.x, y: mid.y - 11, "text-anchor": "middle",
              fill: subInk, "font-size": 10, "font-weight": 500, "font-family": "var(--mono)",
            }, shortEdge));
          }
        }

        const trimText = (str, maxChars) => {
          const s = String(str ?? "");
          return s.length > maxChars ? s.slice(0, Math.max(1, maxChars - 1)) + "…" : s;
        };
        nodeLayer.replaceChildren();
        for (const entity of spec.entities) {
          const box = boxes.get(entity.id);
          if (!box) continue;
          const comp = registry.get(entity.kind) ?? { shape: "card" };
          const isExplicitFocus = Boolean(focusIds?.includes(entity.id));
          const focused = !focusIds || isExplicitFocus;
          const g = svgEl("g", {
            class: "spec-entity", "data-id": entity.id,
            opacity: focused ? 1 : 0.38,
            style: "cursor:pointer",
          });
          const rx = comp.shape === "pill" ? Math.min(24, box.h / 2) : comp.shape === "ring" ? 14 : 9;
          g.append(svgEl("rect", {
            x: box.x, y: box.y, width: box.w, height: box.h, rx,
            fill: cardFill,
            stroke: isExplicitFocus ? focusStroke : cardStroke,
            "stroke-width": isExplicitFocus ? 1.7 : 1,
            "stroke-dasharray": entity.inferred ? "5 3" : "none",
          }));
          // Quiet archival registration dot + mono kind eyebrow
          g.append(svgEl("circle", {
            cx: box.x + 17, cy: box.y + 18, r: 2.6,
            fill: isExplicitFocus ? accentInk : subInk,
          }));
          const maxMonoChars = Math.max(12, Math.floor((box.w - 36) / 6.8));
          const maxLabelChars = Math.max(12, Math.floor((box.w - 30) / 7.8));
          g.append(svgEl("text", {
            x: box.x + 25, y: box.y + 21, fill: subInk,
            "font-size": 9.5, "font-weight": 500, "font-family": "var(--mono)",
            "letter-spacing": "0.06em",
          }, trimText(String(entity.kind || "node").toUpperCase(), maxMonoChars)));
          g.append(svgEl("text", {
            x: box.x + 15, y: box.y + 42, fill: textInk,
            "font-size": 13.5, "font-weight": 600, "font-family": "var(--sans)",
            "letter-spacing": "-0.015em",
          }, trimText(entity.label, maxLabelChars)));

          const metricKey = entity.props?.metric;
          const eq = metricKey ? (spec.model?.equations ?? []).find(e => e.id === metricKey) : null;
          const hasLive = Boolean(metricKey && latestSim && Object.hasOwn(latestSim, metricKey));
          if (hasLive) {
            const rawUnit = eq?.unit ?? "";
            const unitTxt = rawUnit && !/^\s/.test(rawUnit) && rawUnit !== "%" && rawUnit !== "x" ? " " + rawUnit : rawUnit;
            const rawVal = latestSim[metricKey];
            const valLine = rawVal == null ? (eq?.unavailable || "unavailable") : `${rawVal}${unitTxt}`;
            g.append(svgEl("text", {
              x: box.x + 15, y: box.y + 66, fill: isExplicitFocus ? accentInk : textInk,
              "font-size": 13, "font-weight": 500, "font-family": "var(--mono)",
            }, trimText(valLine, maxMonoChars)));
            if (box.h >= 84) {
              g.append(svgEl("text", {
                x: box.x + 15, y: box.y + 82, fill: subInk,
                "font-size": 10.5, "font-weight": 450, "font-family": "var(--sans)",
              }, trimText(eq?.label || metricKey, maxLabelChars + 4)));
            }
          } else {
            g.append(svgEl("text", {
              x: box.x + 15, y: box.y + 65, fill: subInk,
              "font-size": 11, "font-weight": 450, "font-family": "var(--sans)",
            }, trimText(entity.props?.role || entity.id, maxLabelChars + 2)));
          }

          g.addEventListener("click", () => {
            const sess = globalThis.__studio?.session;
            if (!sess) return;
            try { sess.edit({ op: "set_view", focusEntity: entity.id }); } catch {}
            sess.open();
          });
          nodeLayer.append(g);
        }
      }

      render();
      return {
        engineKind: "C",
        setTheme(t) { theme = t; render(); },
        setFocus(ids) { focusIds = Array.isArray(ids) && ids.length ? ids : null; render(); },
        setReveal() {},
        setCamera() {},
        resetCamera() { render(); },
        resize() { render(); },
        update(_dt, sim) { latestSim = sim || {}; render(); },
        getRegisteredIds: () => spec.entities.map(e => e.id),
        getInferredIds: () => spec.entities.filter(e => e.inferred).map(e => e.id),
        getCalloutPos(target) {
          const b = boxes.get(target);
          return b ? { x: b.x + b.w / 2, y: b.y - 2, visible: true } : null;
        },
      };
    },
  };
}

if (typeof globalThis.STUDIO_SPEC === "object" && globalThis.STUDIO_SPEC) {
  installDeclarativeSpecRuntime(globalThis.STUDIO_SPEC);
}
