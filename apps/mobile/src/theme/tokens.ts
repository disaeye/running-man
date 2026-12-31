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

// Pure OLED Precision Instrument Palette — black canvas, charcoal surface, vermilion accent
export const DARK_PALETTE: Palette = {
  bg: "#000000",
  surface: "#111215",
  surfaceAlt: "#181A1F",
  heroBg: "#111215",
  heroBorder: "rgba(255, 255, 255, 0.08)",
  border: "rgba(255, 255, 255, 0.075)",
  borderStrong: "rgba(255, 255, 255, 0.14)",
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
};

// Gallery Stone + Deep Ink + Signal Vermilion (high outdoor visibility)
export const LIGHT_PALETTE: Palette = {
  bg: "#F2F2F0",
  surface: "#FFFFFF",
  surfaceAlt: "#ECEBE6",
  heroBg: "#FFFFFF",
  heroBorder: "rgba(17, 18, 20, 0.08)",
  border: "rgba(17, 18, 20, 0.07)",
  borderStrong: "rgba(17, 18, 20, 0.18)",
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
};

export const TYPO: Record<"display" | "heroMetric" | "heading" | "body" | "sm", TextStyle> = {
  display: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  heroMetric: {
    fontSize: 28,
    lineHeight: 32,
    fontWeight: "700",
    letterSpacing: -0.6,
    fontVariant: ["tabular-nums"],
  },
  heading: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  sm: {
    fontSize: 12,
    lineHeight: 17,
  },
};
