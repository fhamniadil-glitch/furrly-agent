import {
  type MonochromeKey,
  type AccentKey,
  type StudioTheme,
} from "./theme.ts";
import {
  type Point2D,
  type Size2D,
  type ProjectedPoint,
} from "./motion.ts";
import {
  type PortSide,
} from "./routing.ts";

/* -------------------------------------------------------------------------- */
/*  Editorial Stage Specification Types                                       */
/* -------------------------------------------------------------------------- */

export interface CameraPreset {
  x: number;
  y: number;
  zoom?: number;
}

export interface EditorialStageOptions {
  width?: number;
  height?: number;
  grid?: number;
  theme?: StudioTheme;
  cameraPresets?: Record<string, CameraPreset>;
  initialCamera?: string;
}

export interface ZoneSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  subtitle?: string;
  accent?: AccentKey | null;
  group?: string;
  visible?: boolean;
}

export interface NodeSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  subtitle?: string;
  badge?: string;
  value?: string;
  tone?: MonochromeKey;
  accent?: AccentKey | null;
  group?: string;
  anchorOffset?: Point2D;
  visible?: boolean;
  dimmed?: boolean;
}

export interface ArrayCellSpec {
  id: string;
  key?: string;
  value: string;
  header?: string;
  badge?: string;
  accent?: AccentKey | null;
  active?: boolean;
  dimmed?: boolean;
}

export interface ArrayRowSpec {
  x: number;
  y: number;
  cellW: number;
  cellH: number;
  gap?: number;
  label?: string;
  subtitle?: string;
  cells: ArrayCellSpec[];
  group?: string;
  visible?: boolean;
}

export interface ConnectorSpec {
  from: string | [number, number];
  to: string | [number, number];
  fromSide?: PortSide;
  toSide?: PortSide;
  label?: string;
  bidirectional?: boolean;
  dashed?: boolean;
  accent?: AccentKey | null;
  active?: boolean;
  bendOffset?: number;
  stub?: number;
  padding?: number;
  avoidObstacles?: boolean;
  group?: string;
  visible?: boolean;
}

export interface PacketSpec {
  connectorId: string;
  progress: number;
  label?: string;
  accent?: AccentKey;
  group?: string;
  visible?: boolean;
}

/* --- Locked Tactile Kinetic Instrument Kit (5 Primitives) --- */

export interface StripItemSpec {
  id: string;
  key: string;
  active?: boolean;
  occupied?: boolean;
  dimmed?: boolean;
  accent?: AccentKey | null;
}

export interface StripSpec {
  x: number;
  y: number;
  eyebrow?: string;
  items: StripItemSpec[];
  itemW?: number;
  itemH?: number;
  gap?: number;
  group?: string;
  visible?: boolean;
}

export interface TrackTileSpec {
  id: string;
  key: string;
  sublabel?: string;
  state?: "idle" | "active" | "promoted" | "evicting";
  accent?: AccentKey | null;
}

export interface TrackSpec {
  x: number;
  y: number;
  eyebrow?: string;
  slots: number;
  tiles: TrackTileSpec[];
  evictedTiles?: TrackTileSpec[];
  slotW?: number;
  slotH?: number;
  gap?: number;
  evictEdge?: boolean;
  leftTick?: string;
  rightTick?: string;
  evictLabel?: string;
  showLinks?: boolean;
  group?: string;
  visible?: boolean;
}

export interface ArcLinkSpec {
  from: string | [number, number];
  to: string | [number, number];
  active?: boolean;
  pulse?: boolean;
  accent?: AccentKey | null;
  curveDip?: number;
  pulseSpeed?: number;
  group?: string;
  visible?: boolean;
}

export interface StageNodeSpec {
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
  shape?: "tile" | "circle";
  value: string;
  sublabel?: string;
  state?: "idle" | "active" | "muted";
  accent?: AccentKey | null;
  group?: string;
  visible?: boolean;
}

export interface FlowPipeSpec {
  from: string | [number, number];
  to: string | [number, number];
  rate?: number;
  active?: boolean;
  accent?: AccentKey | null;
  label?: string;
  /** Perpendicular pixel offset from the line between `from` and `to` (e.g. +14 / -14) for clean parallel bidirectional lanes. */
  laneOffset?: number;
  /** Render a crisp directional chevron/arrowhead at the `to` end of the pipe (default: `true`). */
  arrowhead?: boolean;
  group?: string;
  visible?: boolean;
}

export interface EditorialStage {
  readonly logicalSize: Size2D;
  readonly grid: number;
  readonly svg: SVGSVGElement;
  /* Locked Tactile Kinetic Primitives */
  strip(id: string, spec: StripSpec): void;
  track(id: string, spec: TrackSpec): void;
  arcLink(id: string, spec: ArcLinkSpec): void;
  stageNode(id: string, spec: StageNodeSpec): void;
  flowPipe(id: string, spec: FlowPipeSpec): void;
  /* Legacy Editorial Primitives */
  upsertZone(id: string, spec: ZoneSpec): void;
  upsertNode(id: string, spec: NodeSpec): void;
  upsertArrayRow(id: string, spec: ArrayRowSpec): void;
  upsertConnector(id: string, spec: ConnectorSpec): void;
  upsertPacket(id: string, spec: PacketSpec): void;
  removeMissing(activeIds: Set<string> | string[]): void;
  setFocus(ids: string[] | null, accentOverrides?: Record<string, AccentKey> | null): void;
  setReveal(ids: string[] | null): void;
  setCamera(preset: string | CameraPreset, zoom?: number): void;
  goToCamera(preset: string | CameraPreset, zoom?: number): void;
  resetCamera(): void;
  setTheme(theme: StudioTheme): void;
  resize(): void;
  projectAnchor(id: string): ProjectedPoint;
  getRegisteredIds(): string[];
  getCameraPresets(): string[];
  render(dt?: number): void;
  destroy(): void;
}
