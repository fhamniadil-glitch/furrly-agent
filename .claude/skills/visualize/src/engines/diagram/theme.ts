/* -------------------------------------------------------------------------- */
/*  Color Lock & Theme Palettes                                               */
/* -------------------------------------------------------------------------- */

export const MONOCHROME_TOKENS = {
  clayLight: "#f7f6f2",
  clayMid: "#ebe9e2",
  clayDark: "#d4d1c7",
  graphite: "#2d3036",
} as const;

export const ACCENT_TOKENS = {
  orange: "#e05a1e",
  cobalt: "#2563eb",
  ember: "#ef4444",
  teal: "#0d9488",
  gold: "#d69624",
} as const;

export type MonochromeKey = keyof typeof MONOCHROME_TOKENS;
export type AccentKey = keyof typeof ACCENT_TOKENS;
export type StudioTheme = "light" | "dark";

export interface TactilePalette {
  plateFill: string;
  plateStroke: string;
  wellFill: string;
  wellStroke: string;
  wellInsetLine: string;
  wellNumeral: string;
  tileFill: string;
  tileStroke: string;
  tileTopHighlight: string;
  tileInk: string;
  tileSubInk: string;
  emptyKeyInk: string;
  eyebrowInk: string;
  tickInk: string;
  linkTickInk: string;
  threadInactive: string;
  evictEdgeLine: string;
  pipeTrack: string;
}

export interface ThemePalette {
  bg: string;
  bgInner: string;
  bgOuter: string;
  dot: string;
  dotMajor: string;
  cardFill: Record<MonochromeKey, string>;
  cardStroke: string;
  cardStrokeStrong: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  inkOnGraphite: string;
  zoneFill: string;
  zoneStroke: string;
  connectorStroke: string;
  connectorHalo: string;
  pillBg: string;
  pillStroke: string;
  arrayHeaderBg: string;
  arrayCellBg: string;
  arrayDivider: string;
  shadowColor: string;
  shadowOpacity: number;
  accents: Record<AccentKey, string>;
  accentTints: Record<AccentKey, string>;
  tactile: TactilePalette;
}

export const THEME_PALETTES: Record<StudioTheme, ThemePalette> = {
  light: {
    bg: "#f6f5f0",
    bgInner: "#faf9f5",
    bgOuter: "#ecebe4",
    dot: "rgba(27, 27, 25, 0.095)",
    dotMajor: "rgba(27, 27, 25, 0.175)",
    cardFill: {
      clayLight: MONOCHROME_TOKENS.clayLight,
      clayMid: MONOCHROME_TOKENS.clayMid,
      clayDark: MONOCHROME_TOKENS.clayDark,
      graphite: MONOCHROME_TOKENS.graphite,
    },
    cardStroke: "rgba(45, 48, 54, 0.16)",
    cardStrokeStrong: "rgba(45, 48, 54, 0.30)",
    ink: "#16171a",
    inkSecondary: "#5b5e66",
    inkMuted: "#81858f",
    inkOnGraphite: "#f7f6f2",
    zoneFill: "rgba(235, 233, 226, 0.38)",
    zoneStroke: "rgba(45, 48, 54, 0.22)",
    connectorStroke: "rgba(45, 48, 54, 0.44)",
    connectorHalo: "rgba(246, 245, 240, 0.88)",
    pillBg: "#f7f6f2",
    pillStroke: "rgba(45, 48, 54, 0.18)",
    arrayHeaderBg: "#ebe9e2",
    arrayCellBg: "#f7f6f2",
    arrayDivider: "rgba(45, 48, 54, 0.14)",
    shadowColor: "#121418",
    shadowOpacity: 0.08,
    accents: {
      orange: ACCENT_TOKENS.orange,
      cobalt: ACCENT_TOKENS.cobalt,
      ember: ACCENT_TOKENS.ember,
      teal: ACCENT_TOKENS.teal,
      gold: ACCENT_TOKENS.gold,
    },
    accentTints: {
      orange: "rgba(224, 90, 30, 0.11)",
      cobalt: "rgba(37, 99, 235, 0.10)",
      ember: "rgba(239, 68, 68, 0.11)",
      teal: "rgba(13, 148, 136, 0.11)",
      gold: "rgba(214, 150, 36, 0.12)",
    },
    tactile: {
      plateFill: "#f0eee6",
      plateStroke: "rgba(27, 27, 25, 0.11)",
      wellFill: "#eae7de",
      wellStroke: "rgba(27, 27, 25, 0.11)",
      wellInsetLine: "rgba(27, 27, 25, 0.12)",
      wellNumeral: "rgba(27, 27, 25, 0.28)",
      tileFill: "#fbfaf6",
      tileStroke: "#d1cec3",
      tileTopHighlight: "rgba(255, 255, 255, 0.88)",
      tileInk: "#1b1b19",
      tileSubInk: "rgba(27, 27, 25, 0.50)",
      emptyKeyInk: "rgba(27, 27, 25, 0.34)",
      eyebrowInk: "rgba(27, 27, 25, 0.45)",
      tickInk: "rgba(27, 27, 25, 0.40)",
      linkTickInk: "rgba(27, 27, 25, 0.32)",
      threadInactive: "rgba(27, 27, 25, 0.14)",
      evictEdgeLine: "rgba(27, 27, 25, 0.24)",
      pipeTrack: "rgba(27, 27, 25, 0.10)",
    },
  },
  dark: {
    bg: "#111317",
    bgInner: "#181c23",
    bgOuter: "#0b0d10",
    dot: "rgba(255, 255, 255, 0.06)",
    dotMajor: "rgba(255, 255, 255, 0.125)",
    cardFill: {
      clayLight: "#1a1d24",
      clayMid: "#21252f",
      clayDark: "#2a2f3b",
      graphite: "#333947",
    },
    cardStroke: "rgba(255, 255, 255, 0.12)",
    cardStrokeStrong: "rgba(255, 255, 255, 0.24)",
    ink: "#f2f2ef",
    inkSecondary: "#a3a7b2",
    inkMuted: "#747986",
    inkOnGraphite: "#f7f6f2",
    zoneFill: "rgba(26, 29, 36, 0.44)",
    zoneStroke: "rgba(255, 255, 255, 0.15)",
    connectorStroke: "rgba(226, 230, 240, 0.44)",
    connectorHalo: "rgba(17, 19, 23, 0.88)",
    pillBg: "#1a1d24",
    pillStroke: "rgba(255, 255, 255, 0.16)",
    arrayHeaderBg: "#222631",
    arrayCellBg: "#1a1d24",
    arrayDivider: "rgba(255, 255, 255, 0.11)",
    shadowColor: "#000000",
    shadowOpacity: 0.42,
    accents: {
      orange: "#f2733b",
      cobalt: "#60a5fa",
      ember: "#f87171",
      teal: "#2dd4bf",
      gold: "#eab308",
    },
    accentTints: {
      orange: "rgba(242, 115, 59, 0.16)",
      cobalt: "rgba(96, 165, 250, 0.15)",
      ember: "rgba(248, 113, 113, 0.16)",
      teal: "rgba(45, 212, 191, 0.15)",
      gold: "rgba(234, 179, 8, 0.16)",
    },
    tactile: {
      plateFill: "#161a21",
      plateStroke: "rgba(255, 255, 255, 0.08)",
      wellFill: "#191d24",
      wellStroke: "rgba(255, 255, 255, 0.09)",
      wellInsetLine: "rgba(0, 0, 0, 0.45)",
      wellNumeral: "rgba(236, 234, 226, 0.24)",
      tileFill: "#eceae2",
      tileStroke: "rgba(255, 255, 255, 0.24)",
      tileTopHighlight: "rgba(255, 255, 255, 0.70)",
      tileInk: "#1b1b19",
      tileSubInk: "rgba(27, 27, 25, 0.56)",
      emptyKeyInk: "rgba(236, 234, 226, 0.34)",
      eyebrowInk: "rgba(236, 234, 226, 0.48)",
      tickInk: "rgba(236, 234, 226, 0.44)",
      linkTickInk: "rgba(236, 234, 226, 0.34)",
      threadInactive: "rgba(236, 234, 226, 0.15)",
      evictEdgeLine: "rgba(236, 234, 226, 0.28)",
      pipeTrack: "rgba(255, 255, 255, 0.09)",
    },
  },
};
