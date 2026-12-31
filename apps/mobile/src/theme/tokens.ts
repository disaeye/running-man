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
  readonly tabBarBg: string;
  /** Elevated sheet/modal surface */
  readonly raised: string;
  /** Neutral track for segmented controls and rails */
  readonly track: string;
  /** Chart grid / reference line */
  readonly grid: string;
}

// Palette values intentionally preserved (dark-first朱橙 + 现有语义色).
// Only neutral surface layers are given slightly richer separation for real hierarchy.
export const DARK_PALETTE: Palette = {
  bg: "#000000",
  surface: "#111215",
  surfaceAlt: "#181A1F",
  heroBg: "#151619",
  heroBorder: "rgba(255, 255, 255, 0.10)",
  border: "rgba(255, 255, 255, 0.08)",
  borderStrong: "rgba(255, 255, 255, 0.16)",
  textPrimary: "#F5F6F8",
  textSecondary: "#B8BFC9",
  textMuted: "#8C93A0",
  accent: "#FF5A1F",
  accentSoft: "rgba(255, 90, 31, 0.14)",
  onAccent: "#FFFFFF",
  success: "#30D158",
  successSoft: "rgba(48, 209, 88, 0.13)",
  warning: "#F5A623",
  warningSoft: "rgba(245, 166, 35, 0.14)",
  danger: "#FF453A",
  dangerSoft: "rgba(255, 69, 58, 0.14)",
  info: "#38BDF8",
  infoSoft: "rgba(56, 189, 248, 0.14)",
  tabBarBg: "#08080A",
  raised: "#1D1F24",
  track: "#141519",
  grid: "rgba(255, 255, 255, 0.07)",
};

export const LIGHT_PALETTE: Palette = {
  bg: "#F2F2F0",
  surface: "#FFFFFF",
  surfaceAlt: "#ECEBE6",
  heroBg: "#FFFFFF",
  heroBorder: "rgba(17, 18, 20, 0.12)",
  border: "rgba(17, 18, 20, 0.09)",
  borderStrong: "rgba(17, 18, 20, 0.20)",
  textPrimary: "#111214",
  textSecondary: "#454952",
  textMuted: "#6B7280",
  accent: "#E84A12",
  accentSoft: "rgba(232, 74, 18, 0.11)",
  onAccent: "#FFFFFF",
  success: "#16A34A",
  successSoft: "rgba(22, 163, 74, 0.11)",
  warning: "#D97706",
  warningSoft: "rgba(217, 119, 6, 0.12)",
  danger: "#DC2626",
  dangerSoft: "rgba(220, 38, 38, 0.11)",
  info: "#0284C7",
  infoSoft: "rgba(2, 132, 199, 0.11)",
  tabBarBg: "#FFFFFF",
  raised: "#FFFFFF",
  track: "#E7E6E1",
  grid: "rgba(17, 18, 20, 0.07)",
};

// Fixed, coherent type scale — replaces the previous ~20 ad-hoc sizes.
// Hero numbers are reserved for a single focal anchor per screen.
export const TYPO: Record<
  "display" | "heroMetric" | "metric" | "heading" | "title" | "body" | "sm" | "caption" | "label",
  TextStyle
> = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "700",
    letterSpacing: -0.5,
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
    fontSize: 17,
    lineHeight: 23,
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
  inner: 12,
  control: 10,
  pill: 999,
} as const;

export const SPACING = {
  pageX: 18,
  sectionGap: 20,
  cardPad: 16,
  rowMinH: 52,
  touchMin: 44,
} as const;
