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
}

// Track Carbon + Warm Chalk + Signal Track Vermilion (with crisp surface ladder)
export const DARK_PALETTE: Palette = {
  bg: "#090A0C",
  surface: "#14161A",
  surfaceAlt: "#1C1F25",
  heroBg: "#191C22",
  heroBorder: "rgba(255, 255, 255, 0.09)",
  border: "rgba(255, 255, 255, 0.06)",
  borderStrong: "rgba(255, 255, 255, 0.14)",
  textPrimary: "#F7F7F6",
  textSecondary: "#B4B9C2",
  textMuted: "#868C98",
  accent: "#FF5A1F",
  accentSoft: "rgba(255, 90, 31, 0.15)",
  onAccent: "#FFFFFF",
  success: "#22C55E",
  successSoft: "rgba(34, 197, 94, 0.14)",
  warning: "#F59E0B",
  warningSoft: "rgba(245, 158, 11, 0.15)",
  danger: "#EF4444",
  dangerSoft: "rgba(239, 68, 68, 0.15)",
  info: "#38BDF8",
  infoSoft: "rgba(56, 189, 248, 0.14)",
  tabBarBg: "#101216",
};

// Gallery Stone + Deep Ink + Signal Vermilion (high outdoor visibility)
export const LIGHT_PALETTE: Palette = {
  bg: "#F0EFEA",
  surface: "#FFFFFF",
  surfaceAlt: "#EAE8E1",
  heroBg: "#FFFFFF",
  heroBorder: "rgba(17, 18, 20, 0.08)",
  border: "rgba(17, 18, 20, 0.06)",
  borderStrong: "rgba(17, 18, 20, 0.20)",
  textPrimary: "#111214",
  textSecondary: "#454952",
  textMuted: "#686E78",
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
};

// Strict 3-size body typography scale (18 / 15 / 13, floor >= 13px) + exempt display scale.
export const TYPO: Record<"display" | "heroMetric" | "heading" | "body" | "sm", TextStyle> = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "800",
    letterSpacing: -0.7,
  },
  heroMetric: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: "800",
    letterSpacing: -0.6,
    fontVariant: ["tabular-nums"],
  },
  heading: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
  },
  sm: {
    fontSize: 13,
    lineHeight: 18,
  },
};
