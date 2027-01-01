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
  bg: "#07090E",
  surface: "#10141D",
  surfaceAlt: "#171D2A",
  heroBg: "#131926",
  heroBorder: "rgba(255, 255, 255, 0.085)",
  border: "rgba(255, 255, 255, 0.048)",
  borderStrong: "rgba(255, 255, 255, 0.11)",
  textPrimary: "#F8FAFC",
  textSecondary: "#B8C4D6",
  textMuted: "#6F7C93",
  accent: "#FF6238",
  accentSoft: "rgba(255, 98, 56, 0.12)",
  onAccent: "#FFFFFF",
  success: "#22C55E",
  successSoft: "rgba(34, 197, 94, 0.12)",
  warning: "#F59E0B",
  warningSoft: "rgba(245, 158, 11, 0.12)",
  danger: "#EF4444",
  dangerSoft: "rgba(239, 68, 68, 0.12)",
  info: "#38BDF8",
  infoSoft: "rgba(56, 189, 248, 0.12)",
  metricCtl: "#38BDF8",
  metricAtl: "#A78BFA",
  zone1: "#64748B",
  zone2: "#38BDF8",
  zone3: "#22C55E",
  zone4: "#F59E0B",
  zone5: "#EF4444",
  tabBarBg: "#090C12",
  raised: "#141A27",
  track: "#141925",
  grid: "rgba(255, 255, 255, 0.05)",
};

export const LIGHT_PALETTE: Palette = {
  bg: "#F3F5F8",
  surface: "#FFFFFF",
  surfaceAlt: "#EAEFF5",
  heroBg: "#FFFFFF",
  heroBorder: "rgba(15, 23, 42, 0.10)",
  border: "rgba(15, 23, 42, 0.06)",
  borderStrong: "rgba(15, 23, 42, 0.14)",
  textPrimary: "#0F172A",
  textSecondary: "#475569",
  textMuted: "#64748B",
  accent: "#EA580C",
  accentSoft: "rgba(234, 88, 12, 0.10)",
  onAccent: "#FFFFFF",
  success: "#16A34A",
  successSoft: "rgba(22, 163, 74, 0.10)",
  warning: "#D97706",
  warningSoft: "rgba(217, 119, 6, 0.10)",
  danger: "#DC2626",
  dangerSoft: "rgba(220, 38, 38, 0.10)",
  info: "#0284C7",
  infoSoft: "rgba(2, 132, 199, 0.10)",
  metricCtl: "#0284C7",
  metricAtl: "#7C3AED",
  zone1: "#64748B",
  zone2: "#0284C7",
  zone3: "#16A34A",
  zone4: "#D97706",
  zone5: "#DC2626",
  tabBarBg: "#FFFFFF",
  raised: "#FFFFFF",
  track: "#E2E8F0",
  grid: "rgba(15, 23, 42, 0.06)",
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
  card: 20,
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
