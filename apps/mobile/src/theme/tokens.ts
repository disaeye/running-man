import type { TextStyle } from "react-native";

export interface Palette {
  readonly bg: string;
  readonly surface: string;
  readonly surfaceAlt: string;
  readonly border: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly onAccent: string;
  readonly success: string;
  readonly warning: string;
  readonly danger: string;
  readonly tabBarBg: string;
}

// Track Carbon + Warm Chalk + Signal Track Vermilion
export const DARK_PALETTE: Palette = {
  bg: "#0D0E10",
  surface: "#15171A",
  surfaceAlt: "#1E2025",
  border: "rgba(255, 255, 255, 0.08)",
  textPrimary: "#F5F5F4",
  textSecondary: "#B0B4BC",
  textMuted: "#878C96",
  accent: "#FF5A1F",
  accentSoft: "rgba(255, 90, 31, 0.14)",
  onAccent: "#FFFFFF",
  success: "#22C55E",
  warning: "#F59E0B",
  danger: "#EF4444",
  tabBarBg: "#111215",
};

// Gallery Stone + Deep Ink + Signal Vermilion
export const LIGHT_PALETTE: Palette = {
  bg: "#F6F5F2",
  surface: "#FFFFFF",
  surfaceAlt: "#ECEAE4",
  border: "rgba(17, 18, 20, 0.08)",
  textPrimary: "#111214",
  textSecondary: "#474B54",
  textMuted: "#666B75",
  accent: "#E84A12",
  accentSoft: "rgba(232, 74, 18, 0.11)",
  onAccent: "#FFFFFF",
  success: "#16A34A",
  warning: "#D97706",
  danger: "#DC2626",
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
