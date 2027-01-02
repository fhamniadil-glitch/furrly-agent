import {
  type AccentKey,
  type StudioTheme,
  type ThemePalette,
} from "./theme.ts";
import {
  type Point2D,
  type Rect2D,
  type SpringState,
} from "./motion.ts";
import {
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
} from "./types.ts";

export interface ZoneEntity {
  id: string;
  spec: ZoneSpec;
  x: SpringState;
  y: SpringState;
  opacity: SpringState;
  scale: SpringState;
  el: SVGGElement;
  bgRect: SVGRectElement;
  titleText: SVGTextElement;
  subtitleText: SVGTextElement;
}

export interface NodeEntity {
  id: string;
  spec: NodeSpec;
  x: SpringState;
  y: SpringState;
  opacity: SpringState;
  scale: SpringState;
  el: SVGGElement;
  haloRect: SVGRectElement;
  cardRect: SVGRectElement;
  accentBar: SVGRectElement;
  titleText: SVGTextElement;
  subtitleText: SVGTextElement;
  valuePillBg: SVGRectElement;
  valueText: SVGTextElement;
  badgeBg: SVGRectElement;
  badgeText: SVGTextElement;
}

interface ArrayCellDom {
  g: SVGGElement;
  rect: SVGRectElement;
  headerBg: SVGRectElement;
  headerText: SVGTextElement;
  valueText: SVGTextElement;
  badgeText: SVGTextElement;
  accentRing: SVGRectElement;
}

export interface ArrayRowEntity {
  id: string;
  spec: ArrayRowSpec;
  x: SpringState;
  y: SpringState;
  opacity: SpringState;
  scale: SpringState;
  el: SVGGElement;
  labelText: SVGTextElement;
  subtitleText: SVGTextElement;
  frameRect: SVGRectElement;
  cellsLayer: SVGGElement;
  cellDoms: Map<string, ArrayCellDom>;
  cellRects: Map<string, Rect2D>;
}

export interface ConnectorEntity {
  id: string;
  spec: ConnectorSpec;
  opacity: SpringState;
  points: Point2D[];
  midpoint: Point2D;
  el: SVGGElement;
  haloPath: SVGPathElement;
  strokePath: SVGPathElement;
  pillGroup: SVGGElement;
  pillRect: SVGRectElement;
  pillText: SVGTextElement;
}

interface PacketTrailPoint {
  x: number;
  y: number;
  age: number;
  accent: AccentKey;
}

export interface PacketEntity {
  id: string;
  spec: PacketSpec;
  progress: SpringState;
  opacity: SpringState;
  pos: Point2D;
  trails: PacketTrailPoint[];
  el: SVGGElement;
  glowCircle: SVGCircleElement;
  coreCircle: SVGCircleElement;
  labelBg: SVGRectElement;
  labelText: SVGTextElement;
}

/* --- Tactile Kinetic Internal Entity Records --- */

interface StripItemDom {
  g: SVGGElement;
  wellRect: SVGRectElement;
  wellInset: SVGLineElement;
  capGroup: SVGGElement;
  capRect: SVGRectElement;
  capHighlight: SVGLineElement;
  keyText: SVGTextElement;
  dotHalo: SVGCircleElement;
  dotCore: SVGCircleElement;
  press: SpringState;
}

export interface StripEntity {
  id: string;
  spec: StripSpec;
  x: SpringState;
  y: SpringState;
  opacity: SpringState;
  scale: SpringState;
  el: SVGGElement;
  eyebrowText: SVGTextElement;
  plateRect: SVGRectElement;
  itemsLayer: SVGGElement;
  itemDoms: Map<string, StripItemDom>;
  anchors: Map<string, Point2D>;
  itemRects: Map<string, Rect2D>;
}

interface TrackSlotDom {
  g: SVGGElement;
  wellRect: SVGRectElement;
  wellInset: SVGLineElement;
  numeralText: SVGTextElement;
}

export interface TrackTileDom {
  id: string;
  g: SVGGElement;
  cardRect: SVGRectElement;
  topHighlight: SVGLineElement;
  accentPip: SVGRectElement;
  keyText: SVGTextElement;
  subText: SVGTextElement;
  x: SpringState;
  y: SpringState;
  rot: SpringState;
  opacity: SpringState;
  scale: SpringState;
  prevSlot: number | null;
  arcFromX: number;
  arcToX: number;
  arcPeak: number;
  arcActive: boolean;
  liveLiftY: number;
  wasEvicted: boolean;
}

export interface TrackEntity {
  id: string;
  spec: TrackSpec;
  x: SpringState;
  y: SpringState;
  opacity: SpringState;
  scale: SpringState;
  el: SVGGElement;
  eyebrowText: SVGTextElement;
  platePath: SVGPathElement;
  evictLine: SVGLineElement;
  leftTickText: SVGTextElement;
  rightTickText: SVGTextElement;
  evictTickText: SVGTextElement;
  slotsLayer: SVGGElement;
  linksLayer: SVGGElement;
  tilesLayer: SVGGElement;
  slotDoms: TrackSlotDom[];
  linkPaths: SVGPathElement[];
  tileDoms: Map<string, TrackTileDom>;
  anchors: Map<string, Point2D>;
  tileRects: Map<string, Rect2D>;
}

export interface ArcLinkEntity {
  id: string;
  spec: ArcLinkSpec;
  opacity: SpringState;
  pulsePhase: number;
  midpoint: Point2D;
  el: SVGGElement;
  glowPath: SVGPathElement;
  strokePath: SVGPathElement;
  startRing: SVGCircleElement;
  endRing: SVGCircleElement;
  pulseHalo: SVGCircleElement;
  pulseCore: SVGCircleElement;
}

export interface StageNodeEntity {
  id: string;
  spec: StageNodeSpec;
  x: SpringState;
  y: SpringState;
  opacity: SpringState;
  scale: SpringState;
  el: SVGGElement;
  tileRect: SVGRectElement;
  tileHighlight: SVGLineElement;
  circleShape: SVGCircleElement;
  valueText: SVGTextElement;
  subText: SVGTextElement;
}

export interface FlowPipeEntity {
  id: string;
  spec: FlowPipeSpec;
  opacity: SpringState;
  phase: number;
  midpoint: Point2D;
  el: SVGGElement;
  trackPath: SVGPathElement;
  strokePath: SVGPathElement;
  arrowPath: SVGPathElement;
  beads: SVGCircleElement[];
  labelText: SVGTextElement;
}

export interface DiagramFrame {
  safeDt: number;
  pal: ThemePalette;
  theme: StudioTheme;
  isFocused: (id: string, group?: string) => boolean;
  isRevealed: (id: string, group?: string) => boolean;
  resolveAccent: (id: string, group: string | undefined, fallback: AccentKey | null | undefined) => AccentKey | null;
}
