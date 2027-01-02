import {
  type MonochromeKey,
  type AccentKey,
  type StudioTheme,
  THEME_PALETTES,
} from "./theme.ts";
import {
  type Point2D,
  type Rect2D,
  type CameraState,
  type Size2D,
  type ProjectedPoint,
  snapToGrid,
  stepSpring,
  logicalToViewport,
  viewportToLogical,
} from "./motion.ts";
import {
  samplePolyline,
  routeOrthogonal,
} from "./routing.ts";
import {
  type EditorialStageOptions,
  type ZoneSpec,
  type NodeSpec,
  type ArrayRowSpec,
  type ConnectorSpec,
  type PacketSpec,
  type StripSpec,
  type TrackSpec,
  type ArcLinkSpec,
  type StageNodeSpec,
  type FlowPipeSpec,
  type EditorialStage,
} from "./types.ts";
import {
  svgEl,
  setAttrs,
} from "./svg.ts";
import {
  type ZoneEntity,
  type NodeEntity,
  type ArrayRowEntity,
  type ConnectorEntity,
  type PacketEntity,
  type StripEntity,
  type TrackEntity,
  type ArcLinkEntity,
  type StageNodeEntity,
  type FlowPipeEntity,
} from "./entities.ts";
import {
  bindCamera,
} from "./camera.ts";
import {
  paintStrips,
} from "./strips.ts";
import {
  paintTracks,
} from "./tracks.ts";
import {
  paintLinks,
} from "./links.ts";

/* -------------------------------------------------------------------------- */
/*  createEditorialStage                                                      */
/* -------------------------------------------------------------------------- */

export function createEditorialStage(
  canvas: HTMLCanvasElement,
  opts: EditorialStageOptions = {},
): EditorialStage {
  const logicalSize: Size2D = {
    width: opts.width ?? 1120,
    height: opts.height ?? 640,
  };
  const grid = opts.grid ?? 16;
  let theme: StudioTheme = opts.theme === "dark" ? "dark" : "light";

  let viewport: Size2D = {
    width: canvas.clientWidth || window.innerWidth || logicalSize.width,
    height: canvas.clientHeight || window.innerHeight || logicalSize.height,
  };
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Focus & Reveal state
  let focusSet: Set<string> | null = null;
  let accentOverrides: Record<string, AccentKey> = {};
  let revealSet: Set<string> | null = null;

  // Entity stores
  const zones = new Map<string, ZoneEntity>();
  const nodes = new Map<string, NodeEntity>();
  const arrayRows = new Map<string, ArrayRowEntity>();
  const connectors = new Map<string, ConnectorEntity>();
  const packets = new Map<string, PacketEntity>();

  // Tactile Kinetic Instrument stores
  const strips = new Map<string, StripEntity>();
  const tracks = new Map<string, TrackEntity>();
  const arcLinks = new Map<string, ArcLinkEntity>();
  const stageNodes = new Map<string, StageNodeEntity>();
  const flowPipes = new Map<string, FlowPipeEntity>();

  // Inject aligned crisp SVG layer over canvas inside canvas.parentElement
  const parent = canvas.parentElement ?? document.body;
  const existingSvg = parent.querySelector("svg.ec-svg");
  if (existingSvg) existingSvg.remove();

  const svg = svgEl("svg", {
    class: "ec-svg",
    "aria-hidden": "true",
  });
  svg.style.position = "absolute";
  svg.style.inset = "0";
  svg.style.width = "100%";
  svg.style.height = "100%";
  svg.style.pointerEvents = "none";
  svg.style.overflow = "hidden";
  svg.style.zIndex = "2";
  parent.appendChild(svg);

  // Build SVG defs (shadows, tactile contact/elevation shadows, glows, crisp arrowheads)
  const defs = svgEl("defs");
  svg.appendChild(defs);

  const shadowFilter = svgEl("filter", {
    id: "ec-card-shadow",
    x: "-16%",
    y: "-16%",
    width: "132%",
    height: "145%",
  });
  const feDropShadow = svgEl("feDropShadow", {
    dx: "0",
    dy: "4",
    stdDeviation: "6",
    "flood-color": "#121418",
    "flood-opacity": "0.08",
  });
  shadowFilter.appendChild(feDropShadow);
  defs.appendChild(shadowFilter);

  const tactileShadowFilter = svgEl("filter", {
    id: "ec-tactile-shadow",
    x: "-18%",
    y: "-18%",
    width: "136%",
    height: "152%",
  });
  const feTactileShadow = svgEl("feDropShadow", {
    dx: "0",
    dy: "2.4",
    stdDeviation: "2.8",
    "flood-color": "#141412",
    "flood-opacity": "0.10",
  });
  tactileShadowFilter.appendChild(feTactileShadow);
  defs.appendChild(tactileShadowFilter);

  const tactileLiftedFilter = svgEl("filter", {
    id: "ec-tactile-lifted-shadow",
    x: "-30%",
    y: "-25%",
    width: "160%",
    height: "185%",
  });
  const feTactileLifted = svgEl("feDropShadow", {
    dx: "0",
    dy: "13",
    stdDeviation: "9.5",
    "flood-color": "#101216",
    "flood-opacity": "0.22",
  });
  tactileLiftedFilter.appendChild(feTactileLifted);
  defs.appendChild(tactileLiftedFilter);

  const dotGlowFilter = svgEl("filter", {
    id: "ec-dot-glow",
    x: "-120%",
    y: "-120%",
    width: "340%",
    height: "340%",
  });
  const feDotBlur = svgEl("feGaussianBlur", { stdDeviation: "2.8", result: "blur" });
  const feDotMerge = svgEl("feMerge");
  feDotMerge.appendChild(svgEl("feMergeNode", { in: "blur" }));
  feDotMerge.appendChild(svgEl("feMergeNode", { in: "SourceGraphic" }));
  dotGlowFilter.appendChild(feDotBlur);
  dotGlowFilter.appendChild(feDotMerge);
  defs.appendChild(dotGlowFilter);

  const glowFilter = svgEl("filter", {
    id: "ec-packet-glow",
    x: "-80%",
    y: "-80%",
    width: "260%",
    height: "260%",
  });
  const feBlur = svgEl("feGaussianBlur", { stdDeviation: "4", result: "blur" });
  const feMerge = svgEl("feMerge");
  feMerge.appendChild(svgEl("feMergeNode", { in: "blur" }));
  feMerge.appendChild(svgEl("feMergeNode", { in: "SourceGraphic" }));
  glowFilter.appendChild(feBlur);
  glowFilter.appendChild(feMerge);
  defs.appendChild(glowFilter);

  const markerPaths = new Map<string, SVGPathElement>();
  const markerKeys: Array<"default" | AccentKey> = [
    "default",
    "orange",
    "cobalt",
    "ember",
    "teal",
    "gold",
  ];

  for (const key of markerKeys) {
    // End arrow
    const mEnd = svgEl("marker", {
      id: `ec-arrow-${key}`,
      viewBox: "0 0 10 10",
      refX: "8.2",
      refY: "5",
      markerWidth: "6.5",
      markerHeight: "6.5",
      orient: "auto",
      markerUnits: "strokeWidth",
    });
    const pEnd = svgEl("path", { d: "M 1 1.5 L 8.5 5 L 1 8.5 z" });
    mEnd.appendChild(pEnd);
    defs.appendChild(mEnd);
    markerPaths.set(`end-${key}`, pEnd);

    // Start arrow (for bidirectional links)
    const mStart = svgEl("marker", {
      id: `ec-arrow-start-${key}`,
      viewBox: "0 0 10 10",
      refX: "1.8",
      refY: "5",
      markerWidth: "6.5",
      markerHeight: "6.5",
      orient: "auto",
      markerUnits: "strokeWidth",
    });
    const pStart = svgEl("path", { d: "M 9 1.5 L 1.5 5 L 9 8.5 z" });
    mStart.appendChild(pStart);
    defs.appendChild(mStart);
    markerPaths.set(`start-${key}`, pStart);
  }

  // Ordered world layers
  const worldGroup = svgEl("g", { class: "ec-world" });
  const zonesLayer = svgEl("g", { class: "ec-zones" });
  const connectorsLayer = svgEl("g", { class: "ec-connectors" });
  const flowPipesLayer = svgEl("g", { class: "ec-flow-pipes" });
  const arraysLayer = svgEl("g", { class: "ec-arrays" });
  const stripsLayer = svgEl("g", { class: "ec-strips" });
  const tracksLayer = svgEl("g", { class: "ec-tracks" });
  const arcLinksLayer = svgEl("g", { class: "ec-arc-links" });
  const stageNodesLayer = svgEl("g", { class: "ec-stage-nodes" });
  const nodesLayer = svgEl("g", { class: "ec-nodes" });
  const packetsLayer = svgEl("g", { class: "ec-packets" });

  worldGroup.appendChild(zonesLayer);
  worldGroup.appendChild(connectorsLayer);
  worldGroup.appendChild(flowPipesLayer);
  worldGroup.appendChild(arraysLayer);
  worldGroup.appendChild(stripsLayer);
  worldGroup.appendChild(tracksLayer);
  worldGroup.appendChild(arcLinksLayer);
  worldGroup.appendChild(stageNodesLayer);
  worldGroup.appendChild(nodesLayer);
  worldGroup.appendChild(packetsLayer);
  svg.appendChild(worldGroup);

  function syncThemeDefs(): void {
    const pal = THEME_PALETTES[theme];
    setAttrs(feDropShadow, {
      "flood-color": pal.shadowColor,
      "flood-opacity": pal.shadowOpacity,
    });
    setAttrs(feTactileShadow, {
      "flood-color": theme === "dark" ? "#000000" : "#141412",
      "flood-opacity": theme === "dark" ? "0.42" : "0.10",
    });
    setAttrs(feTactileLifted, {
      "flood-color": theme === "dark" ? "#000000" : "#101216",
      "flood-opacity": theme === "dark" ? "0.56" : "0.20",
    });
    for (const key of markerKeys) {
      const color = key === "default" ? pal.connectorStroke : pal.accents[key];
      markerPaths.get(`end-${key}`)?.setAttribute("fill", color);
      markerPaths.get(`start-${key}`)?.setAttribute("fill", color);
    }
  }
  syncThemeDefs();


  const camera = bindCamera(canvas, logicalSize, opts, () => viewport);
  const { setCamera, resetCamera, getCameraPresets } = camera;

  // ---- Helper Predicates for Reveal / Focus / Accent ----
  function isRevealed(id: string, group?: string): boolean {
    if (!revealSet) return true;
    return revealSet.has(id) || (group != null && revealSet.has(group));
  }

  function isFocused(id: string, group?: string): boolean {
    if (!focusSet || focusSet.size === 0) return true;
    return focusSet.has(id) || (group != null && focusSet.has(group));
  }

  function resolveAccent(
    id: string,
    group: string | undefined,
    fallback: AccentKey | null | undefined,
  ): AccentKey | null {
    if (accentOverrides[id]) return accentOverrides[id]!;
    if (group && accentOverrides[group]) return accentOverrides[group]!;
    return fallback ?? null;
  }

  // ---- Upsert Primitives ----
  function upsertZone(id: string, spec: ZoneSpec): void {
    const snappedX = snapToGrid(spec.x, grid);
    const snappedY = snapToGrid(spec.y, grid);
    const norm: ZoneSpec = { ...spec, x: snappedX, y: snappedY };

    let ent = zones.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-zone", "data-id": id });
      const bgRect = svgEl("rect", { rx: "14", ry: "14", "stroke-dasharray": "5 5" });
      const titleText = svgEl("text", {
        x: "16",
        y: "22",
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10.5",
        "font-weight": "600",
        "letter-spacing": "0.08em",
      });
      const subtitleText = svgEl("text", {
        x: "16",
        y: "22",
        "text-anchor": "end",
        "font-family": "var(--sans, ui-sans-serif, system-ui, sans-serif)",
        "font-size": "11",
        "font-weight": "500",
      });

      el.appendChild(bgRect);
      el.appendChild(titleText);
      el.appendChild(subtitleText);
      zonesLayer.appendChild(el);

      const initVis = norm.visible !== false && isRevealed(id, norm.group);
      ent = {
        id,
        spec: norm,
        x: { value: snappedX, velocity: 0 },
        y: { value: snappedY, velocity: 0 },
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        scale: { value: initVis ? 1 : 0.94, velocity: 0 },
        el,
        bgRect,
        titleText,
        subtitleText,
      };
      zones.set(id, ent);
    } else {
      ent.spec = norm;
    }
  }

  function upsertNode(id: string, spec: NodeSpec): void {
    const snappedX = snapToGrid(spec.x, grid);
    const snappedY = snapToGrid(spec.y, grid);
    const norm: NodeSpec = { ...spec, x: snappedX, y: snappedY };

    let ent = nodes.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-node", "data-id": id });
      const haloRect = svgEl("rect", { rx: "14", ry: "14", fill: "none" });
      const cardRect = svgEl("rect", {
        rx: "11",
        ry: "11",
        filter: "url(#ec-card-shadow)",
      });
      const accentBar = svgEl("rect", { rx: "2", ry: "2" });
      const titleText = svgEl("text", {
        "font-family": "var(--sans, ui-sans-serif, system-ui, sans-serif)",
        "font-size": "14",
        "font-weight": "650",
        "letter-spacing": "-0.015em",
      });
      const subtitleText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "11",
        "font-weight": "500",
      });
      const valuePillBg = svgEl("rect", { rx: "6", ry: "6" });
      const valueText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "12",
        "font-weight": "600",
        "text-anchor": "middle",
      });
      const badgeBg = svgEl("rect", { rx: "999", ry: "999" });
      const badgeText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "9.5",
        "font-weight": "600",
        "letter-spacing": "0.06em",
        "text-anchor": "middle",
      });

      el.appendChild(haloRect);
      el.appendChild(cardRect);
      el.appendChild(accentBar);
      el.appendChild(titleText);
      el.appendChild(subtitleText);
      el.appendChild(valuePillBg);
      el.appendChild(valueText);
      el.appendChild(badgeBg);
      el.appendChild(badgeText);
      nodesLayer.appendChild(el);

      const initVis = norm.visible !== false && isRevealed(id, norm.group);
      ent = {
        id,
        spec: norm,
        x: { value: snappedX, velocity: 0 },
        y: { value: snappedY, velocity: 0 },
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        scale: { value: initVis ? 1 : 0.92, velocity: 0 },
        el,
        haloRect,
        cardRect,
        accentBar,
        titleText,
        subtitleText,
        valuePillBg,
        valueText,
        badgeBg,
        badgeText,
      };
      nodes.set(id, ent);
    } else {
      ent.spec = norm;
    }
  }

  function upsertArrayRow(id: string, spec: ArrayRowSpec): void {
    const snappedX = snapToGrid(spec.x, grid);
    const snappedY = snapToGrid(spec.y, grid);
    const norm: ArrayRowSpec = { ...spec, x: snappedX, y: snappedY };

    let ent = arrayRows.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-array", "data-id": id });
      const labelText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10.5",
        "font-weight": "600",
        "letter-spacing": "0.06em",
      });
      const subtitleText = svgEl("text", {
        "font-family": "var(--sans, ui-sans-serif, system-ui, sans-serif)",
        "font-size": "11",
        "font-weight": "500",
        "text-anchor": "end",
      });
      const frameRect = svgEl("rect", {
        rx: "10",
        ry: "10",
        filter: "url(#ec-card-shadow)",
      });
      const cellsLayer = svgEl("g", { class: "ec-array-cells" });

      el.appendChild(labelText);
      el.appendChild(subtitleText);
      el.appendChild(frameRect);
      el.appendChild(cellsLayer);
      arraysLayer.appendChild(el);

      const initVis = norm.visible !== false && isRevealed(id, norm.group);
      ent = {
        id,
        spec: norm,
        x: { value: snappedX, velocity: 0 },
        y: { value: snappedY, velocity: 0 },
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        scale: { value: initVis ? 1 : 0.92, velocity: 0 },
        el,
        labelText,
        subtitleText,
        frameRect,
        cellsLayer,
        cellDoms: new Map(),
        cellRects: new Map(),
      };
      arrayRows.set(id, ent);
    } else {
      ent.spec = norm;
    }
  }

  function upsertConnector(id: string, spec: ConnectorSpec): void {
    let ent = connectors.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-connector", "data-id": id });
      const haloPath = svgEl("path", {
        fill: "none",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      const strokePath = svgEl("path", {
        fill: "none",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      const pillGroup = svgEl("g", { class: "ec-connector-pill" });
      const pillRect = svgEl("rect", { rx: "999", ry: "999" });
      const pillText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10",
        "font-weight": "600",
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      pillGroup.appendChild(pillRect);
      pillGroup.appendChild(pillText);

      el.appendChild(haloPath);
      el.appendChild(strokePath);
      el.appendChild(pillGroup);
      connectorsLayer.appendChild(el);

      const initVis = spec.visible !== false && isRevealed(id, spec.group);
      ent = {
        id,
        spec,
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        points: [],
        midpoint: { x: 0, y: 0 },
        el,
        haloPath,
        strokePath,
        pillGroup,
        pillRect,
        pillText,
      };
      connectors.set(id, ent);
    } else {
      ent.spec = spec;
    }
  }

  function upsertPacket(id: string, spec: PacketSpec): void {
    let ent = packets.get(id);
    const pClamped = Math.max(0, Math.min(1, spec.progress));
    if (!ent) {
      const el = svgEl("g", { class: "ec-packet", "data-id": id });
      const glowCircle = svgEl("circle", { r: "11", filter: "url(#ec-packet-glow)" });
      const coreCircle = svgEl("circle", { r: "5.2" });
      const labelBg = svgEl("rect", { rx: "999", ry: "999" });
      const labelText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "9.5",
        "font-weight": "600",
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });

      el.appendChild(glowCircle);
      el.appendChild(coreCircle);
      el.appendChild(labelBg);
      el.appendChild(labelText);
      packetsLayer.appendChild(el);

      const initVis = spec.visible !== false && isRevealed(id, spec.group);
      ent = {
        id,
        spec: { ...spec, progress: pClamped },
        progress: { value: pClamped, velocity: 0 },
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        pos: { x: 0, y: 0 },
        trails: [],
        el,
        glowCircle,
        coreCircle,
        labelBg,
        labelText,
      };
      packets.set(id, ent);
    } else {
      // Detect wrap-around (e.g. looping packet resetting from 0.98 -> 0.02)
      if (pClamped + 0.4 < ent.progress.value) {
        ent.progress = { value: pClamped, velocity: 0 };
        ent.trails.length = 0;
      }
      ent.spec = { ...spec, progress: pClamped };
    }
  }

  // ---- Tactile Kinetic Instrument Primitives (5 Locked Primitives) ----

  function strip(id: string, spec: StripSpec): void {
    const safeX = Number.isFinite(spec.x) ? spec.x : 0;
    const safeY = Number.isFinite(spec.y) ? spec.y : 0;
    const norm: StripSpec = { ...spec, x: safeX, y: safeY };

    let ent = strips.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-strip", "data-id": id });
      const eyebrowText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10.5",
        "font-weight": "600",
        "letter-spacing": "0.14em",
      });
      const plateRect = svgEl("rect", { rx: "12", ry: "12" });
      const itemsLayer = svgEl("g", { class: "ec-strip-items" });

      el.appendChild(eyebrowText);
      el.appendChild(plateRect);
      el.appendChild(itemsLayer);
      stripsLayer.appendChild(el);

      const initVis = norm.visible !== false && isRevealed(id, norm.group);
      ent = {
        id,
        spec: norm,
        x: { value: safeX, velocity: 0 },
        y: { value: safeY, velocity: 0 },
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        scale: { value: initVis ? 1 : 0.96, velocity: 0 },
        el,
        eyebrowText,
        plateRect,
        itemsLayer,
        itemDoms: new Map(),
        anchors: new Map(),
        itemRects: new Map(),
      };
      strips.set(id, ent);
    } else {
      ent.spec = norm;
    }
  }

  function track(id: string, spec: TrackSpec): void {
    const safeX = Number.isFinite(spec.x) ? spec.x : 0;
    const safeY = Number.isFinite(spec.y) ? spec.y : 0;
    const norm: TrackSpec = { ...spec, x: safeX, y: safeY };

    let ent = tracks.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-track", "data-id": id });
      const eyebrowText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10.5",
        "font-weight": "600",
        "letter-spacing": "0.14em",
      });
      const platePath = svgEl("path");
      const evictLine = svgEl("line", { "stroke-dasharray": "3 4" });
      const leftTickText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10",
        "font-weight": "500",
        "letter-spacing": "0.08em",
        "text-anchor": "end",
        "dominant-baseline": "central",
      });
      const rightTickText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10",
        "font-weight": "500",
        "letter-spacing": "0.08em",
      });
      const evictTickText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10",
        "font-weight": "500",
        "letter-spacing": "0.06em",
      });
      const slotsLayer = svgEl("g", { class: "ec-track-slots" });
      const linksLayer = svgEl("g", { class: "ec-track-links" });
      const tilesLayer = svgEl("g", { class: "ec-track-tiles" });

      el.appendChild(eyebrowText);
      el.appendChild(platePath);
      el.appendChild(evictLine);
      el.appendChild(leftTickText);
      el.appendChild(rightTickText);
      el.appendChild(evictTickText);
      el.appendChild(slotsLayer);
      el.appendChild(linksLayer);
      el.appendChild(tilesLayer);
      tracksLayer.appendChild(el);

      const initVis = norm.visible !== false && isRevealed(id, norm.group);
      ent = {
        id,
        spec: norm,
        x: { value: safeX, velocity: 0 },
        y: { value: safeY, velocity: 0 },
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        scale: { value: initVis ? 1 : 0.96, velocity: 0 },
        el,
        eyebrowText,
        platePath,
        evictLine,
        leftTickText,
        rightTickText,
        evictTickText,
        slotsLayer,
        linksLayer,
        tilesLayer,
        slotDoms: [],
        linkPaths: [],
        tileDoms: new Map(),
        anchors: new Map(),
        tileRects: new Map(),
      };
      tracks.set(id, ent);
    } else {
      ent.spec = norm;
    }
  }

  function arcLink(id: string, spec: ArcLinkSpec): void {
    let ent = arcLinks.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-arc-link", "data-id": id });
      const glowPath = svgEl("path", { fill: "none", "stroke-linecap": "round" });
      const strokePath = svgEl("path", { fill: "none", "stroke-linecap": "round" });
      const startRing = svgEl("circle", { r: "3.2" });
      const endRing = svgEl("circle", { r: "3.2" });
      const pulseHalo = svgEl("circle", { r: "7.5", filter: "url(#ec-dot-glow)" });
      const pulseCore = svgEl("circle", { r: "3.6" });

      el.appendChild(glowPath);
      el.appendChild(strokePath);
      el.appendChild(startRing);
      el.appendChild(endRing);
      el.appendChild(pulseHalo);
      el.appendChild(pulseCore);
      arcLinksLayer.appendChild(el);

      const initVis = spec.visible !== false && isRevealed(id, spec.group);
      ent = {
        id,
        spec,
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        pulsePhase: 0,
        midpoint: { x: 0, y: 0 },
        el,
        glowPath,
        strokePath,
        startRing,
        endRing,
        pulseHalo,
        pulseCore,
      };
      arcLinks.set(id, ent);
    } else {
      if (spec.active && !ent.spec.active) {
        ent.pulsePhase = 0;
      }
      ent.spec = spec;
    }
  }

  function stageNode(id: string, spec: StageNodeSpec): void {
    const safeX = Number.isFinite(spec.x) ? spec.x : 0;
    const safeY = Number.isFinite(spec.y) ? spec.y : 0;
    const norm: StageNodeSpec = { ...spec, x: safeX, y: safeY };

    let ent = stageNodes.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-stage-node", "data-id": id });
      const tileRect = svgEl("rect", { rx: "9", ry: "9", filter: "url(#ec-tactile-shadow)" });
      const tileHighlight = svgEl("line", { "stroke-linecap": "round" });
      const circleShape = svgEl("circle", { filter: "url(#ec-tactile-shadow)" });
      const valueText = svgEl("text", {
        "font-family": "var(--sans, ui-sans-serif, system-ui, sans-serif)",
        "font-size": "18",
        "font-weight": "700",
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      const subText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "11",
        "font-weight": "500",
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });

      el.appendChild(tileRect);
      el.appendChild(tileHighlight);
      el.appendChild(circleShape);
      el.appendChild(valueText);
      el.appendChild(subText);
      stageNodesLayer.appendChild(el);

      const initVis = norm.visible !== false && isRevealed(id, norm.group);
      ent = {
        id,
        spec: norm,
        x: { value: safeX, velocity: 0 },
        y: { value: safeY, velocity: 0 },
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        scale: { value: initVis ? 1 : 0.94, velocity: 0 },
        el,
        tileRect,
        tileHighlight,
        circleShape,
        valueText,
        subText,
      };
      stageNodes.set(id, ent);
    } else {
      ent.spec = norm;
    }
  }

  function flowPipe(id: string, spec: FlowPipeSpec): void {
    let ent = flowPipes.get(id);
    if (!ent) {
      const el = svgEl("g", { class: "ec-flow-pipe", "data-id": id });
      const trackPath = svgEl("path", { fill: "none", "stroke-linecap": "round" });
      const strokePath = svgEl("path", { fill: "none", "stroke-linecap": "round" });
      const arrowPath = svgEl("path", {
        fill: "none",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      const beads: SVGCircleElement[] = [
        svgEl("circle", { r: "3.2", filter: "url(#ec-dot-glow)" }),
        svgEl("circle", { r: "3.2", filter: "url(#ec-dot-glow)" }),
        svgEl("circle", { r: "3.2", filter: "url(#ec-dot-glow)" }),
      ];
      const labelText = svgEl("text", {
        "font-family": "var(--mono, ui-monospace, monospace)",
        "font-size": "10",
        "font-weight": "500",
        "letter-spacing": "0.06em",
        "text-anchor": "middle",
      });

      el.appendChild(trackPath);
      el.appendChild(strokePath);
      el.appendChild(arrowPath);
      for (const b of beads) el.appendChild(b);
      el.appendChild(labelText);
      flowPipesLayer.appendChild(el);

      const initVis = spec.visible !== false && isRevealed(id, spec.group);
      ent = {
        id,
        spec,
        opacity: { value: initVis ? 1 : 0, velocity: 0 },
        phase: 0,
        midpoint: { x: 0, y: 0 },
        el,
        trackPath,
        strokePath,
        arrowPath,
        beads,
        labelText,
      };
      flowPipes.set(id, ent);
    } else {
      ent.spec = spec;
    }
  }

  function removeMissing(activeIds: Set<string> | string[]): void {
    const keep = activeIds instanceof Set ? activeIds : new Set(activeIds);
    for (const [id, ent] of zones) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of nodes) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of arrayRows) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of connectors) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of packets) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of strips) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of tracks) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of arcLinks) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of stageNodes) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
    for (const [id, ent] of flowPipes) {
      if (!keep.has(id)) ent.spec = { ...ent.spec, visible: false };
    }
  }

  // ---- Endpoint Resolution for Connectors, ArcLinks & Callout Anchors ----
  function resolveTactileAnchor(ref: string): { pt: Point2D; visible: boolean } | null {
    for (const st of strips.values()) {
      const hit = st.anchors.get(ref);
      if (hit) return { pt: hit, visible: st.opacity.value >= 0.08 };
    }
    for (const tr of tracks.values()) {
      const hit = tr.anchors.get(ref);
      if (hit) return { pt: hit, visible: tr.opacity.value >= 0.08 };
    }
    for (const sn of stageNodes.values()) {
      const shape = sn.spec.shape ?? "tile";
      const w = shape === "circle" ? (sn.spec.r ?? 32) * 2 : (sn.spec.w ?? 96);
      const h = shape === "circle" ? (sn.spec.r ?? 32) * 2 : (sn.spec.h ?? 64);
      const cx = sn.x.value + w * 0.5;
      const cy = sn.y.value + h * 0.5;
      if (ref === sn.id) return { pt: { x: cx, y: cy }, visible: sn.opacity.value >= 0.08 };
      if (ref === `${sn.id}_top`) return { pt: { x: cx, y: sn.y.value - 2 }, visible: sn.opacity.value >= 0.08 };
      if (ref === `${sn.id}_bottom`) return { pt: { x: cx, y: sn.y.value + h + 4 }, visible: sn.opacity.value >= 0.08 };
    }
    const fp = flowPipes.get(ref);
    if (fp) return { pt: fp.midpoint, visible: fp.opacity.value >= 0.08 };
    const al = arcLinks.get(ref);
    if (al) return { pt: al.midpoint, visible: al.opacity.value >= 0.08 };
    return null;
  }

  function resolveArcEndpoint(ref: string | [number, number], preferSuffix: "_bottom" | "_top"): Point2D | null {
    if (Array.isArray(ref)) {
      return { x: Number(ref[0]) || 0, y: Number(ref[1]) || 0 };
    }
    // Prefer explicit rim anchor when linking strip item -> track tile
    const preferred = resolveTactileAnchor(`${ref}${preferSuffix}`);
    if (preferred) return preferred.pt;
    const exact = resolveTactileAnchor(ref);
    if (exact) return exact.pt;

    const rectOrPt = resolveEntityRect(ref);
    if (!rectOrPt) return null;
    if ("w" in rectOrPt) {
      return preferSuffix === "_bottom"
        ? { x: rectOrPt.x + rectOrPt.w * 0.5, y: rectOrPt.y + rectOrPt.h }
        : { x: rectOrPt.x + rectOrPt.w * 0.5, y: rectOrPt.y };
    }
    return rectOrPt;
  }

  function resolveEntityRect(ref: string | [number, number]): Rect2D | Point2D | null {
    if (Array.isArray(ref)) {
      return { x: Number(ref[0]) || 0, y: Number(ref[1]) || 0 };
    }

    const node = nodes.get(ref);
    if (node) {
      return { x: node.x.value, y: node.y.value, w: node.spec.w, h: node.spec.h };
    }

    for (const st of strips.values()) {
      const r = st.itemRects.get(ref);
      if (r) return r;
    }

    for (const tr of tracks.values()) {
      const r = tr.tileRects.get(ref);
      if (r) return r;
    }

    const sn = stageNodes.get(ref);
    if (sn) {
      const shape = sn.spec.shape ?? "tile";
      const w = shape === "circle" ? (sn.spec.r ?? 32) * 2 : (sn.spec.w ?? 96);
      const h = shape === "circle" ? (sn.spec.r ?? 32) * 2 : (sn.spec.h ?? 64);
      return { x: sn.x.value, y: sn.y.value, w, h };
    }

    // Check array cell IDs (both bare cell.id and "arrayId:cellId")
    for (const arr of arrayRows.values()) {
      const direct = arr.cellRects.get(ref);
      if (direct) return direct;
      if (ref.startsWith(`${arr.id}:`)) {
        const sub = arr.cellRects.get(ref.slice(arr.id.length + 1));
        if (sub) return sub;
      }
    }

    const arr = arrayRows.get(ref);
    if (arr) {
      const gap = arr.spec.gap ?? 0;
      const count = Math.max(1, arr.spec.cells.length);
      const totalW = count * arr.spec.cellW + Math.max(0, count - 1) * gap;
      return { x: arr.x.value, y: arr.y.value, w: totalW, h: arr.spec.cellH };
    }

    const zone = zones.get(ref);
    if (zone) {
      return { x: zone.x.value, y: zone.y.value, w: zone.spec.w, h: zone.spec.h };
    }

    const conn = connectors.get(ref);
    if (conn) {
      return { x: conn.midpoint.x, y: conn.midpoint.y };
    }

    const tactile = resolveTactileAnchor(ref);
    if (tactile) return tactile.pt;

    return null;
  }

  // ---- Focus, Reveal, Camera, Theme, Resize ----
  function setFocus(
    ids: string[] | null,
    overrides?: Record<string, AccentKey> | null,
  ): void {
    focusSet = ids && ids.length > 0 ? new Set(ids) : null;
    accentOverrides = overrides ? { ...overrides } : {};
  }

  function setReveal(ids: string[] | null): void {
    revealSet = ids ? new Set(ids) : null;
  }

  function setTheme(nextTheme: StudioTheme): void {
    theme = nextTheme === "dark" ? "dark" : "light";
    syncThemeDefs();
  }

  function resize(): void {
    const w = canvas.clientWidth || window.innerWidth || logicalSize.width;
    const h = canvas.clientHeight || window.innerHeight || logicalSize.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewport = { width: Math.max(1, w), height: Math.max(1, h) };
    const targetW = Math.round(viewport.width * dpr);
    const targetH = Math.round(viewport.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }

  function projectAnchor(id: string): ProjectedPoint {
    const cam: CameraState = camera.current();

    // 1. Check Tactile Kinetic anchors first (strips, tracks, tiles, rim anchors, evict drop-off)
    const tactile = resolveTactileAnchor(id);
    if (tactile) {
      if (!tactile.visible) {
        return { x: -9999, y: -9999, scale: 1, visible: false };
      }
      return logicalToViewport(tactile.pt, cam, viewport, logicalSize);
    }

    const node = nodes.get(id);
    if (node) {
      if (node.opacity.value < 0.08) {
        return { x: -9999, y: -9999, scale: 1, visible: false };
      }
      const ox = node.spec.anchorOffset?.x ?? node.spec.w * 0.5;
      const oy = node.spec.anchorOffset?.y ?? node.spec.h * 0.5;
      return logicalToViewport(
        { x: node.x.value + ox, y: node.y.value + oy },
        cam,
        viewport,
        logicalSize,
      );
    }

    const rectOrPt = resolveEntityRect(id);
    if (!rectOrPt) return { x: -9999, y: -9999, scale: 1, visible: false };

    // Check visibility for array rows or zones
    const arr = arrayRows.get(id);
    if (arr && arr.opacity.value < 0.08) {
      return { x: -9999, y: -9999, scale: 1, visible: false };
    }
    const zone = zones.get(id);
    if (zone && zone.opacity.value < 0.08) {
      return { x: -9999, y: -9999, scale: 1, visible: false };
    }

    const pt: Point2D =
      "w" in rectOrPt
        ? { x: rectOrPt.x + rectOrPt.w * 0.5, y: rectOrPt.y + rectOrPt.h * 0.5 }
        : rectOrPt;
    return logicalToViewport(pt, cam, viewport, logicalSize);
  }

  function getRegisteredIds(): string[] {
    const ids = new Set<string>();
    const addGroup = (group?: string) => {
      if (group) ids.add(group);
    };

    for (const st of strips.values()) {
      ids.add(st.id);
      ids.add(`${st.id}_top`);
      ids.add(`${st.id}_bottom`);
      addGroup(st.spec.group);
      for (const item of st.spec.items) {
        ids.add(item.id);
        ids.add(`${item.id}_top`);
        ids.add(`${item.id}_bottom`);
      }
      for (const key of st.anchors.keys()) ids.add(key);
    }

    for (const tr of tracks.values()) {
      ids.add(tr.id);
      ids.add(`${tr.id}_top`);
      ids.add(`${tr.id}_bottom`);
      ids.add(`${tr.id}_evict`);
      addGroup(tr.spec.group);
      for (let i = 0; i < tr.spec.slots; i++) {
        ids.add(`${tr.id}_slot_${i}`);
      }
      for (const tile of tr.spec.tiles) {
        ids.add(tile.id);
        ids.add(`${tile.id}_top`);
        ids.add(`${tile.id}_bottom`);
      }
      for (const tile of tr.spec.evictedTiles ?? []) {
        ids.add(tile.id);
        ids.add(`${tile.id}_top`);
        ids.add(`${tile.id}_bottom`);
      }
      for (const key of tr.anchors.keys()) ids.add(key);
    }

    for (const al of arcLinks.values()) {
      ids.add(al.id);
      addGroup(al.spec.group);
    }

    for (const sn of stageNodes.values()) {
      ids.add(sn.id);
      ids.add(`${sn.id}_top`);
      ids.add(`${sn.id}_bottom`);
      addGroup(sn.spec.group);
    }

    for (const fp of flowPipes.values()) {
      ids.add(fp.id);
      addGroup(fp.spec.group);
    }

    for (const z of zones.values()) {
      ids.add(z.id);
      addGroup(z.spec.group);
    }

    for (const n of nodes.values()) {
      ids.add(n.id);
      addGroup(n.spec.group);
    }

    for (const arr of arrayRows.values()) {
      ids.add(arr.id);
      addGroup(arr.spec.group);
      for (const cell of arr.spec.cells) {
        ids.add(cell.id);
        ids.add(`${arr.id}:${cell.id}`);
      }
    }

    for (const c of connectors.values()) {
      ids.add(c.id);
      addGroup(c.spec.group);
    }

    for (const p of packets.values()) {
      ids.add(p.id);
      addGroup(p.spec.group);
    }

    return Array.from(ids);
  }

  // ---- 2D Canvas Backdrop: Studio Paper / Obsidian Mat + 24px Dot Grid + Packet Trails ----
  const ctx2d = canvas.getContext("2d");

  function drawCanvasBackdrop(cam: CameraState, scale: number): void {
    if (!ctx2d) return;
    const pal = THEME_PALETTES[theme];
    const vw = viewport.width;
    const vh = viewport.height;

    ctx2d.save();
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Warm studio paper or obsidian mat radial gradient
    const grad = ctx2d.createRadialGradient(
      vw * 0.5,
      vh * 0.45,
      Math.min(vw, vh) * 0.05,
      vw * 0.5,
      vh * 0.45,
      Math.max(vw, vh) * 0.72,
    );
    grad.addColorStop(0, pal.bgInner);
    grad.addColorStop(0.6, pal.bg);
    grad.addColorStop(1, pal.bgOuter);
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, vw, vh);

    // Crisp camera-locked 24px architectural dot-grid in logical world coordinates
    const dotStep = 24;
    const topLeft = viewportToLogical({ x: 0, y: 0 }, cam, viewport, logicalSize);
    const botRight = viewportToLogical({ x: vw, y: vh }, cam, viewport, logicalSize);

    const startX = Math.floor(topLeft.x / dotStep) * dotStep;
    const endX = Math.ceil(botRight.x / dotStep) * dotStep;
    const startY = Math.floor(topLeft.y / dotStep) * dotStep;
    const endY = Math.ceil(botRight.y / dotStep) * dotStep;

    const dotR = Math.max(0.75, Math.min(1.5, 1.05 * scale));
    const majorR = Math.max(1.1, Math.min(2.1, 1.45 * scale));
    const majorEvery = dotStep * 4;

    ctx2d.fillStyle = pal.dot;
    ctx2d.beginPath();
    for (let lx = startX; lx <= endX; lx += dotStep) {
      const isMajorX = Math.abs(lx % majorEvery) < 1e-3;
      const sx = vw * 0.5 + (lx - cam.x) * scale;
      for (let ly = startY; ly <= endY; ly += dotStep) {
        if (isMajorX && Math.abs(ly % majorEvery) < 1e-3) continue;
        const sy = vh * 0.5 + (ly - cam.y) * scale;
        ctx2d.moveTo(sx + dotR, sy);
        ctx2d.arc(sx, sy, dotR, 0, Math.PI * 2);
      }
    }
    ctx2d.fill();

    // Major architectural intersection dots every 96px
    ctx2d.fillStyle = pal.dotMajor;
    ctx2d.beginPath();
    for (let lx = startX; lx <= endX; lx += dotStep) {
      if (Math.abs(lx % majorEvery) >= 1e-3) continue;
      const sx = vw * 0.5 + (lx - cam.x) * scale;
      for (let ly = startY; ly <= endY; ly += dotStep) {
        if (Math.abs(ly % majorEvery) >= 1e-3) continue;
        const sy = vh * 0.5 + (ly - cam.y) * scale;
        ctx2d.moveTo(sx + majorR, sy);
        ctx2d.arc(sx, sy, majorR, 0, Math.PI * 2);
      }
    }
    ctx2d.fill();

    // Soft motion trails behind active packets
    for (const pkt of packets.values()) {
      if (pkt.opacity.value < 0.05 || pkt.trails.length === 0) continue;
      for (const tr of pkt.trails) {
        const life = Math.max(0, 1 - tr.age / 0.42);
        if (life <= 0) continue;
        const px = vw * 0.5 + (tr.x - cam.x) * scale;
        const py = vh * 0.5 + (tr.y - cam.y) * scale;
        ctx2d.globalAlpha = life * life * 0.28 * pkt.opacity.value;
        ctx2d.fillStyle = pal.accents[tr.accent];
        ctx2d.beginPath();
        ctx2d.arc(px, py, Math.max(2, (3.2 + life * 3.8) * scale), 0, Math.PI * 2);
        ctx2d.fill();
      }
    }

    ctx2d.restore();
  }

  // ---- Main Render & Spring Step Loop ----
  function render(dt = 0.016): void {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0.016;
    const pal = THEME_PALETTES[theme];

    // 1. Step camera springs
    const cam = camera.advance(safeDt);
    const baseScale = Math.min(
      Math.max(1, viewport.width) / logicalSize.width,
      Math.max(1, viewport.height) / logicalSize.height,
    );
    const scale = baseScale * cam.zoom;
    const tx = viewport.width * 0.5 - cam.x * scale;
    const ty = viewport.height * 0.5 - cam.y * scale;

    worldGroup.setAttribute(
      "transform",
      `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) scale(${scale.toFixed(5)})`,
    );

    // 2. Step & sync architectural zones
    for (const ent of zones.values()) {
      const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
      const focused = isFocused(ent.id, ent.spec.group);
      const targetOp = revealed ? (focused ? 1 : 0.34) : 0;
      const targetScale = revealed ? 1 : 0.94;

      ent.x = stepSpring(ent.x, ent.spec.x, safeDt, 200);
      ent.y = stepSpring(ent.y, ent.spec.y, safeDt, 200);
      ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 190);
      ent.scale = stepSpring(ent.scale, targetScale, safeDt, 190);

      const op = Math.max(0, Math.min(1, ent.opacity.value));
      ent.el.style.display = op < 0.01 ? "none" : "";
      if (op < 0.01) continue;

      const cx = ent.spec.w * 0.5;
      const cy = ent.spec.h * 0.5;
      const sc = ent.scale.value;
      ent.el.setAttribute(
        "transform",
        `translate(${(ent.x.value + cx).toFixed(2)}, ${(ent.y.value + cy).toFixed(2)}) scale(${sc.toFixed(4)}) translate(${(-cx).toFixed(2)}, ${(-cy).toFixed(2)})`,
      );
      ent.el.setAttribute("opacity", op.toFixed(3));

      const accent = resolveAccent(ent.id, ent.spec.group, ent.spec.accent);
      const stroke = accent && focusSet && focused ? pal.accents[accent] : pal.zoneStroke;
      setAttrs(ent.bgRect, {
        x: 0,
        y: 0,
        width: ent.spec.w,
        height: ent.spec.h,
        fill: pal.zoneFill,
        stroke,
        "stroke-width": accent && focusSet && focused ? 1.5 : 1,
      });

      ent.titleText.textContent = ent.spec.title.toUpperCase();
      ent.titleText.setAttribute("fill", pal.inkSecondary);

      if (ent.spec.subtitle) {
        ent.subtitleText.textContent = ent.spec.subtitle;
        ent.subtitleText.setAttribute("x", String(ent.spec.w - 16));
        ent.subtitleText.setAttribute("fill", pal.inkMuted);
        ent.subtitleText.style.display = "";
      } else {
        ent.subtitleText.style.display = "none";
      }
    }

    // 3. Step & sync array rows (also compute live cell bounding boxes for connectors!)
    for (const ent of arrayRows.values()) {
      const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
      const focused = isFocused(ent.id, ent.spec.group);
      const targetOp = revealed ? (focused ? 1 : 0.28) : 0;
      const targetScale = revealed ? 1 : 0.92;

      ent.x = stepSpring(ent.x, ent.spec.x, safeDt, 220);
      ent.y = stepSpring(ent.y, ent.spec.y, safeDt, 220);
      ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 200);
      ent.scale = stepSpring(ent.scale, targetScale, safeDt, 200);

      const op = Math.max(0, Math.min(1, ent.opacity.value));
      ent.el.style.display = op < 0.01 ? "none" : "";

      const gap = ent.spec.gap ?? 0;
      const count = ent.spec.cells.length;
      const totalW = Math.max(
        ent.spec.cellW,
        count * ent.spec.cellW + Math.max(0, count - 1) * gap,
      );
      const totalH = ent.spec.cellH;

      // Update live cell rects in logical space even while fading in
      ent.cellRects.clear();
      for (let i = 0; i < count; i++) {
        const cell = ent.spec.cells[i]!;
        const cx = ent.x.value + i * (ent.spec.cellW + gap);
        const cy = ent.y.value;
        ent.cellRects.set(cell.id, { x: cx, y: cy, w: ent.spec.cellW, h: ent.spec.cellH });
      }

      if (op < 0.01) continue;

      const midX = totalW * 0.5;
      const midY = totalH * 0.5;
      ent.el.setAttribute(
        "transform",
        `translate(${(ent.x.value + midX).toFixed(2)}, ${(ent.y.value + midY).toFixed(2)}) scale(${ent.scale.value.toFixed(4)}) translate(${(-midX).toFixed(2)}, ${(-midY).toFixed(2)})`,
      );
      ent.el.setAttribute("opacity", op.toFixed(3));

      if (ent.spec.label) {
        ent.labelText.textContent = ent.spec.label.toUpperCase();
        setAttrs(ent.labelText, { x: 2, y: -10, fill: pal.inkSecondary });
        ent.labelText.style.display = "";
      } else {
        ent.labelText.style.display = "none";
      }

      if (ent.spec.subtitle) {
        ent.subtitleText.textContent = ent.spec.subtitle;
        setAttrs(ent.subtitleText, { x: totalW - 2, y: -10, fill: pal.inkMuted });
        ent.subtitleText.style.display = "";
      } else {
        ent.subtitleText.style.display = "none";
      }

      const rowAccent = resolveAccent(ent.id, ent.spec.group, null);
      const frameStroke =
        rowAccent && focusSet && focused ? pal.accents[rowAccent] : pal.cardStroke;
      setAttrs(ent.frameRect, {
        x: 0,
        y: 0,
        width: totalW,
        height: totalH,
        fill: pal.arrayCellBg,
        stroke: frameStroke,
        "stroke-width": rowAccent && focusSet && focused ? 1.5 : 1,
      });

      const activeCellIds = new Set<string>();
      const headerH = Math.min(24, Math.round(totalH * 0.34));

      for (let i = 0; i < count; i++) {
        const cell = ent.spec.cells[i]!;
        activeCellIds.add(cell.id);

        let cDom = ent.cellDoms.get(cell.id);
        if (!cDom) {
          const g = svgEl("g", { class: "ec-array-cell", "data-cell": cell.id });
          const rect = svgEl("rect", { rx: gap > 0 ? "8" : "0", ry: gap > 0 ? "8" : "0" });
          const headerBg = svgEl("rect");
          const headerText = svgEl("text", {
            "font-family": "var(--mono, ui-monospace, monospace)",
            "font-size": "11",
            "font-weight": "600",
            "text-anchor": "middle",
            "dominant-baseline": "central",
          });
          const valueText = svgEl("text", {
            "font-family": "var(--mono, ui-monospace, monospace)",
            "font-size": "12",
            "font-weight": "600",
            "text-anchor": "middle",
            "dominant-baseline": "central",
          });
          const badgeText = svgEl("text", {
            "font-family": "var(--mono, ui-monospace, monospace)",
            "font-size": "9",
            "font-weight": "600",
            "text-anchor": "middle",
            "dominant-baseline": "central",
            "letter-spacing": "0.05em",
          });
          const accentRing = svgEl("rect", {
            rx: "7",
            ry: "7",
            fill: "none",
          });

          g.appendChild(rect);
          g.appendChild(headerBg);
          g.appendChild(headerText);
          g.appendChild(valueText);
          g.appendChild(badgeText);
          g.appendChild(accentRing);
          ent.cellsLayer.appendChild(g);

          cDom = { g, rect, headerBg, headerText, valueText, badgeText, accentRing };
          ent.cellDoms.set(cell.id, cDom);
        }

        const localX = i * (ent.spec.cellW + gap);
        cDom.g.setAttribute("transform", `translate(${localX.toFixed(1)}, 0)`);
        cDom.g.setAttribute("opacity", cell.dimmed ? "0.42" : "1");

        const cAccent = resolveAccent(cell.id, undefined, cell.accent);
        const isCellActive = Boolean(cell.active);
        const cellFill = isCellActive && cAccent ? pal.accentTints[cAccent] : pal.arrayCellBg;

        setAttrs(cDom.rect, {
          x: 0.5,
          y: 0.5,
          width: ent.spec.cellW - 1,
          height: totalH - 1,
          fill: cellFill,
          stroke: pal.arrayDivider,
          "stroke-width": 1,
          rx: gap > 0 ? 8 : i === 0 || i === count - 1 ? 8 : 0,
        });

        setAttrs(cDom.headerBg, {
          x: 1,
          y: 1,
          width: ent.spec.cellW - 2,
          height: headerH,
          fill: isCellActive && cAccent ? pal.accentTints[cAccent] : pal.arrayHeaderBg,
          rx: gap > 0 ? 7 : 0,
        });

        cDom.headerText.textContent = cell.header ?? cell.key ?? String(i);
        setAttrs(cDom.headerText, {
          x: ent.spec.cellW * 0.5,
          y: headerH * 0.5 + 1,
          fill: isCellActive && cAccent ? pal.accents[cAccent] : pal.inkSecondary,
        });

        cDom.valueText.textContent = cell.value;
        const valY = headerH + (totalH - headerH) * (cell.badge ? 0.38 : 0.52);
        setAttrs(cDom.valueText, {
          x: ent.spec.cellW * 0.5,
          y: valY,
          fill: cell.value === "∅" || cell.value === "—" ? pal.inkMuted : pal.ink,
        });

        if (cell.badge) {
          cDom.badgeText.textContent = cell.badge.toUpperCase();
          setAttrs(cDom.badgeText, {
            x: ent.spec.cellW * 0.5,
            y: totalH - 11,
            fill: cAccent ? pal.accents[cAccent] : pal.inkMuted,
          });
          cDom.badgeText.style.display = "";
        } else {
          cDom.badgeText.style.display = "none";
        }

        if (isCellActive && cAccent) {
          setAttrs(cDom.accentRing, {
            x: 1.5,
            y: 1.5,
            width: ent.spec.cellW - 3,
            height: totalH - 3,
            stroke: pal.accents[cAccent],
            "stroke-width": 2,
          });
          cDom.accentRing.style.display = "";
        } else {
          cDom.accentRing.style.display = "none";
        }
      }

      // Prune removed cells
      for (const [cid, cDom] of ent.cellDoms) {
        if (!activeCellIds.has(cid)) {
          cDom.g.remove();
          ent.cellDoms.delete(cid);
        }
      }
    }

    // 4. Step & sync editorial nodes (and collect visible obstacle boxes for orthogonal routing!)
    const obstacleRects: Rect2D[] = [];

    for (const ent of nodes.values()) {
      const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
      const focused = isFocused(ent.id, ent.spec.group);
      const dimmedBySpec = Boolean(ent.spec.dimmed);
      const targetOp = revealed ? (focused && !dimmedBySpec ? 1 : 0.28) : 0;
      const targetScale = revealed ? 1 : 0.92;

      ent.x = stepSpring(ent.x, ent.spec.x, safeDt, 210);
      ent.y = stepSpring(ent.y, ent.spec.y, safeDt, 210);
      ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 200);
      ent.scale = stepSpring(ent.scale, targetScale, safeDt, 210);

      const op = Math.max(0, Math.min(1, ent.opacity.value));
      ent.el.style.display = op < 0.01 ? "none" : "";
      if (op < 0.01) continue;

      obstacleRects.push({
        x: ent.x.value,
        y: ent.y.value,
        w: ent.spec.w,
        h: ent.spec.h,
      });

      const w = ent.spec.w;
      const h = ent.spec.h;
      const cx = w * 0.5;
      const cy = h * 0.5;
      ent.el.setAttribute(
        "transform",
        `translate(${(ent.x.value + cx).toFixed(2)}, ${(ent.y.value + cy).toFixed(2)}) scale(${ent.scale.value.toFixed(4)}) translate(${(-cx).toFixed(2)}, ${(-cy).toFixed(2)})`,
      );
      ent.el.setAttribute("opacity", op.toFixed(3));

      const tone: MonochromeKey = ent.spec.tone ?? "clayLight";
      const isGraphite = tone === "graphite";
      const accent = resolveAccent(ent.id, ent.spec.group, ent.spec.accent);
      const highlight = Boolean(accent && (!focusSet || focused));

      const cardFill = pal.cardFill[tone];
      const strokeColor = highlight && accent ? pal.accents[accent] : pal.cardStroke;
      const strokeW = highlight && accent ? 1.8 : 1;

      if (highlight && accent) {
        setAttrs(ent.haloRect, {
          x: -4,
          y: -4,
          width: w + 8,
          height: h + 8,
          stroke: pal.accents[accent],
          "stroke-opacity": theme === "dark" ? 0.34 : 0.22,
          "stroke-width": 4,
        });
        ent.haloRect.style.display = "";
      } else {
        ent.haloRect.style.display = "none";
      }

      setAttrs(ent.cardRect, {
        x: 0,
        y: 0,
        width: w,
        height: h,
        fill: cardFill,
        stroke: strokeColor,
        "stroke-width": strokeW,
      });

      // Subtle vertical accent bar on left interior edge
      if (accent) {
        setAttrs(ent.accentBar, {
          x: 6,
          y: 10,
          width: 3.5,
          height: Math.max(12, h - 20),
          fill: pal.accents[accent],
          opacity: highlight ? 1 : 0.45,
        });
        ent.accentBar.style.display = "";
      } else {
        ent.accentBar.style.display = "none";
      }

      const textLeft = accent ? 18 : 14;
      const titleColor = isGraphite ? pal.inkOnGraphite : pal.ink;
      const subColor = isGraphite ? "rgba(247, 246, 242, 0.72)" : pal.inkSecondary;

      const hasSub = Boolean(ent.spec.subtitle);
      const hasVal = Boolean(ent.spec.value);
      const titleY = hasSub ? Math.round(h * 0.41) : Math.round(h * 0.55);

      ent.titleText.textContent = ent.spec.title;
      setAttrs(ent.titleText, {
        x: textLeft,
        y: titleY,
        fill: titleColor,
      });

      if (hasSub) {
        ent.subtitleText.textContent = ent.spec.subtitle!;
        setAttrs(ent.subtitleText, {
          x: textLeft,
          y: Math.round(h * 0.72),
          fill: subColor,
        });
        ent.subtitleText.style.display = "";
      } else {
        ent.subtitleText.style.display = "none";
      }

      if (hasVal) {
        const valStr = ent.spec.value!;
        const pillW = Math.max(34, valStr.length * 8 + 14);
        const pillH = 22;
        const pillX = w - pillW - 10;
        const pillY = hasSub
          ? Math.max(11, titleY - 16)
          : Math.round((h - pillH) * 0.5);
        setAttrs(ent.valuePillBg, {
          x: pillX,
          y: pillY,
          width: pillW,
          height: pillH,
          fill: accent ? pal.accentTints[accent] : pal.arrayHeaderBg,
          stroke: accent ? pal.accents[accent] : pal.cardStroke,
          "stroke-opacity": accent ? 0.45 : 1,
          "stroke-width": 1,
        });
        ent.valueText.textContent = valStr;
        setAttrs(ent.valueText, {
          x: pillX + pillW * 0.5,
          y: pillY + pillH * 0.5 + 4,
          fill: accent ? pal.accents[accent] : titleColor,
        });
        ent.valuePillBg.style.display = "";
        ent.valueText.style.display = "";
      } else {
        ent.valuePillBg.style.display = "none";
        ent.valueText.style.display = "none";
      }

      if (ent.spec.badge) {
        const badgeStr = ent.spec.badge.toUpperCase();
        const bw = Math.max(38, badgeStr.length * 6.4 + 14);
        const bh = 16;
        const bx = w - bw - 8;
        const by = -8;
        setAttrs(ent.badgeBg, {
          x: bx,
          y: by,
          width: bw,
          height: bh,
          fill: accent ? pal.accents[accent] : pal.cardFill.graphite,
        });
        ent.badgeText.textContent = badgeStr;
        setAttrs(ent.badgeText, {
          x: bx + bw * 0.5,
          y: by + bh * 0.5 + 3.2,
          fill: "#ffffff",
        });
        ent.badgeBg.style.display = "";
        ent.badgeText.style.display = "";
      } else {
        ent.badgeBg.style.display = "none";
        ent.badgeText.style.display = "none";
      }
    }

    // 5. Step & route orthogonal connectors
    for (const ent of connectors.values()) {
      const revealed = ent.spec.visible !== false && isRevealed(ent.id, ent.spec.group);
      const focused = isFocused(ent.id, ent.spec.group);
      const targetOp = revealed ? (focused ? 1 : 0.22) : 0;

      ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 200);
      const op = Math.max(0, Math.min(1, ent.opacity.value));
      ent.el.style.display = op < 0.01 ? "none" : "";

      const fromRef = resolveEntityRect(ent.spec.from);
      const toRef = resolveEntityRect(ent.spec.to);
      if (!fromRef || !toRef) {
        ent.el.style.display = "none";
        continue;
      }

      const obstacles = ent.spec.avoidObstacles === false ? [] : obstacleRects;
      const routed = routeOrthogonal(fromRef, toRef, obstacles, {
        fromSide: ent.spec.fromSide,
        toSide: ent.spec.toSide,
        radius: 10,
        padding: ent.spec.padding ?? 12,
        stub: ent.spec.stub ?? 16,
        bendOffset: ent.spec.bendOffset ?? 0,
      });

      ent.points = routed.points;
      ent.midpoint = routed.midpoint;

      if (op < 0.01) continue;

      const accent = resolveAccent(ent.id, ent.spec.group, ent.spec.accent);
      const isActive = Boolean(ent.spec.active) || Boolean(accent && focusSet && focused);
      const strokeColor = accent && (isActive || !focusSet) ? pal.accents[accent] : pal.connectorStroke;
      const markerKey: "default" | AccentKey =
        accent && (isActive || !focusSet) ? accent : "default";
      const strokeW = isActive ? 2.2 : 1.5;

      ent.el.setAttribute("opacity", op.toFixed(3));
      setAttrs(ent.haloPath, {
        d: routed.path,
        stroke: pal.connectorHalo,
        "stroke-width": strokeW + 3.5,
      });
      setAttrs(ent.strokePath, {
        d: routed.path,
        stroke: strokeColor,
        "stroke-width": strokeW,
        "stroke-dasharray": ent.spec.dashed ? "5 4" : "",
        "marker-end": `url(#ec-arrow-${markerKey})`,
        "marker-start": ent.spec.bidirectional ? `url(#ec-arrow-start-${markerKey})` : "",
      });

      if (ent.spec.label) {
        const lbl = ent.spec.label;
        const pw = Math.max(36, lbl.length * 6.4 + 14);
        const ph = 18;
        ent.pillGroup.setAttribute(
          "transform",
          `translate(${routed.midpoint.x.toFixed(1)}, ${routed.midpoint.y.toFixed(1)})`,
        );
        setAttrs(ent.pillRect, {
          x: -pw * 0.5,
          y: -ph * 0.5,
          width: pw,
          height: ph,
          fill: pal.pillBg,
          stroke: accent && isActive ? pal.accents[accent] : pal.pillStroke,
          "stroke-width": 1,
        });
        ent.pillText.textContent = lbl;
        ent.pillText.setAttribute(
          "fill",
          accent && isActive ? pal.accents[accent] : pal.inkSecondary,
        );
        ent.pillGroup.style.display = "";
      } else {
        ent.pillGroup.style.display = "none";
      }
    }

    // 6. Step & render glowing animated packets along connectors
    for (const ent of packets.values()) {
      const conn = connectors.get(ent.spec.connectorId);
      const revealed =
        ent.spec.visible !== false &&
        Boolean(conn && conn.points.length >= 2) &&
        isRevealed(ent.id, ent.spec.group);
      const focused = isFocused(ent.id, ent.spec.group);
      const targetOp = revealed ? (focused ? 1 : 0.25) : 0;

      ent.progress = stepSpring(ent.progress, ent.spec.progress, safeDt, 260);
      ent.opacity = stepSpring(ent.opacity, targetOp, safeDt, 220);

      // Age existing motion trail dots
      for (let i = ent.trails.length - 1; i >= 0; i--) {
        ent.trails[i]!.age += safeDt;
        if (ent.trails[i]!.age > 0.42) {
          ent.trails.splice(i, 1);
        }
      }

      const op = Math.max(0, Math.min(1, ent.opacity.value));
      if (op < 0.01 || !conn || conn.points.length < 2) {
        ent.el.style.display = "none";
        continue;
      }

      const pt = samplePolyline(conn.points, ent.progress.value);
      ent.pos = { x: pt.x, y: pt.y };

      const accent: AccentKey =
        resolveAccent(ent.id, ent.spec.group, ent.spec.accent) ?? "orange";
      const color = pal.accents[accent];

      // Append trail sample when moving
      const lastTrail = ent.trails[ent.trails.length - 1];
      if (!lastTrail || Math.hypot(pt.x - lastTrail.x, pt.y - lastTrail.y) > 7) {
        ent.trails.push({ x: pt.x, y: pt.y, age: 0, accent });
        if (ent.trails.length > 18) ent.trails.shift();
      }

      ent.el.style.display = "";
      ent.el.setAttribute("opacity", op.toFixed(3));
      ent.el.setAttribute("transform", `translate(${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`);

      setAttrs(ent.glowCircle, { fill: color, opacity: theme === "dark" ? 0.52 : 0.36 });
      setAttrs(ent.coreCircle, { fill: color, stroke: "#ffffff", "stroke-width": 1.6 });

      if (ent.spec.label) {
        const lbl = ent.spec.label;
        const lw = Math.max(32, lbl.length * 6.2 + 12);
        const lh = 17;
        setAttrs(ent.labelBg, {
          x: -lw * 0.5,
          y: -24,
          width: lw,
          height: lh,
          fill: color,
        });
        ent.labelText.textContent = lbl;
        setAttrs(ent.labelText, {
          x: 0,
          y: -24 + lh * 0.5,
          fill: "#ffffff",
        });
        ent.labelBg.style.display = "";
        ent.labelText.style.display = "";
      } else {
        ent.labelBg.style.display = "none";
        ent.labelText.style.display = "none";
      }
    }

    const frame = { safeDt, pal, theme, isFocused, isRevealed, resolveAccent };
    paintStrips(frame, strips);
    paintTracks(frame, tracks);
    paintLinks(frame, stageNodes, arcLinks, flowPipes, arcLinksLayer, resolveArcEndpoint);
    // 7. Draw 2D canvas backdrop, dot-grid, and packet trails
    drawCanvasBackdrop(cam, scale);
  }

  function destroy(): void {
    camera.destroy();
    svg.remove();
  }

  resize();

  return {
    logicalSize,
    grid,
    svg,
    strip,
    track,
    arcLink,
    stageNode,
    flowPipe,
    upsertZone,
    upsertNode,
    upsertArrayRow,
    upsertConnector,
    upsertPacket,
    removeMissing,
    setFocus,
    setReveal,
    setCamera,
    goToCamera: setCamera,
    resetCamera,
    setTheme,
    resize,
    projectAnchor,
    getRegisteredIds,
    getCameraPresets,
    render,
    destroy,
  };
}
