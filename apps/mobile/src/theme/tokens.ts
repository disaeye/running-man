import type { TextStyle } from "react-native";

export interface Palette {
  readonly bg: string;
  readonly surface: string;
  readonly surfaceAlt: string;
  readonly heroBg: string;
  readonly heroBorder: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly onAccent: string;
  readonly success: string;
  readonly successSoft: string;
  readonly warning: string;
  readonly warningSoft: string;
  readonly danger: string;
  readonly dangerSoft: string;
  readonly info: string;
  readonly infoSoft: string;
  /** Unified chart metric colors: long-term fitness (CTL) and short-term fatigue (ATL) */
  readonly metricCtl: string;
  readonly metricAtl: string;
  /** Unified 5-zone intensity scale (Z1 recovery -> Z5 max) */
  readonly zone1: string;
  readonly zone2: string;
  readonly zone3: string;
  readonly zone4: string;
  readonly zone5: string;
  readonly tabBarBg: string;
  /** Elevated sheet/modal surface */
  readonly raised: string;
  /** Neutral track for segmented controls and rails */
  readonly track: string;
  /** Chart grid / reference line */
  readonly grid: string;
}

// 深邃运动 (Obsidian Sports) — unified dark-first palette with restrained elevation:
// Surface ladder: #07090E -> #10141D -> #171D2A (depth via luminance, ultra-subtle hairlines)
// Layer 1: Brand accent (#FF6238) reserved for primary CTA & active focal points
// Layer 2: Status semantics (success / warning / danger)
// Layer 3: Metric series (CTL sky-blue / ATL violet) & 5-zone scale
export const DARK_PALETTE: Palette = {
  bg: "#000000",
  surface: "#141416",
  surfaceAlt: "#1E1E22",
  heroBg: "#141416",
  heroBorder: "rgba(255, 255, 255, 0.08)",
  border: "rgba(255, 255, 255, 0.07)",
  borderStrong: "rgba(255, 255, 255, 0.14)",
  textPrimary: "#F5F5F7",
  textSecondary: "#A1A1A6",
  textMuted: "#6E6E73",
  accent: "#FF5A1F",
  accentSoft: "rgba(255, 90, 31, 0.14)",
  onAccent: "#FFFFFF",
  success: "#30D158",
  successSoft: "rgba(48, 209, 88, 0.14)",
  warning: "#FF9F0A",
  warningSoft: "rgba(255, 159, 10, 0.14)",
  danger: "#FF453A",
  dangerSoft: "rgba(255, 69, 58, 0.14)",
  info: "#0A84FF",
  infoSoft: "rgba(10, 132, 255, 0.14)",
  metricCtl: "#0A84FF",
  metricAtl: "#BF5AF2",
  zone1: "#636366",
  zone2: "#0A84FF",
  zone3: "#30D158",
  zone4: "#FF9F0A",
  zone5: "#FF453A",
  tabBarBg: "#0A0A0C",
  raised: "#1C1C1E",
  track: "#1E1E22",
  grid: "rgba(255, 255, 255, 0.06)",
};

export const LIGHT_PALETTE: Palette = {
  bg: "#F2F4F7",
  surface: "#FFFFFF",
  surfaceAlt: "#F4F6F9",
  heroBg: "#FFFFFF",
  heroBorder: "transparent",
  border: "rgba(17, 24, 39, 0.07)",
  borderStrong: "rgba(17, 24, 39, 0.13)",
  textPrimary: "#111827",
  textSecondary: "#4B5563",
  textMuted: "#8B95A5",
  accent: "#FC4C02",
  accentSoft: "rgba(252, 76, 2, 0.10)",
  onAccent: "#FFFFFF",
  success: "#16A34A",
  successSoft: "rgba(22, 163, 74, 0.10)",
  warning: "#D97706",
  warningSoft: "rgba(217, 119, 6, 0.10)",
  danger: "#DC2626",
  dangerSoft: "rgba(220, 38, 38, 0.10)",
  info: "#2563EB",
  infoSoft: "rgba(37, 99, 235, 0.10)",
  metricCtl: "#2563EB",
  metricAtl: "#7C3AED",
  zone1: "#94A3B8",
  zone2: "#2563EB",
  zone3: "#16A34A",
  zone4: "#D97706",
  zone5: "#DC2626",
  tabBarBg: "#FFFFFF",
  raised: "#FFFFFF",
  track: "#E8ECF1",
  grid: "rgba(17, 24, 39, 0.06)",
};

// Fixed, coherent type scale — hero numbers reserved for a single focal anchor per screen.
export const TYPO: Record<
  "display" | "heroMetric" | "metric" | "heading" | "title" | "body" | "sm" | "caption" | "label",
  TextStyle
> = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  heroMetric: {
    fontSize: 44,
    lineHeight: 48,
    fontWeight: "700",
    letterSpacing: -1.4,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  metric: {
    fontSize: 24,
    lineHeight: 29,
    fontWeight: "700",
    letterSpacing: -0.5,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  title: {
    fontSize: 20,
    lineHeight: 27,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  heading: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 15,
    lineHeight: 21,
  },
  sm: {
    fontSize: 13,
    lineHeight: 18,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
  },
  label: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "600",
  },
};

export const RADIUS = {
  card: 16,
  inner: 14,
  control: 12,
  pill: 999,
} as const;

export const SPACING = {
  pageX: 18,
  sectionGap: 18,
  cardPad: 18,
  rowMinH: 52,
  touchMin: 44,
} as const;
