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

export const DARK_PALETTE: Palette = {
  bg: "#0B0F17",
  surface: "#141A26",
  surfaceAlt: "#1B2333",
  border: "#253047",
  textPrimary: "#F4F7FC",
  textSecondary: "#B4C0D4",
  textMuted: "#79869E",
  accent: "#38BDF8",
  accentSoft: "rgba(56, 189, 248, 0.16)",
  onAccent: "#06121C",
  success: "#22C55E",
  warning: "#F59E0B",
  danger: "#EF4444",
  tabBarBg: "#101622",
};

export const LIGHT_PALETTE: Palette = {
  bg: "#F3F6FA",
  surface: "#FFFFFF",
  surfaceAlt: "#EAF0F7",
  border: "#DCE4EF",
  textPrimary: "#0F172A",
  textSecondary: "#334155",
  textMuted: "#64748B",
  accent: "#0284C7",
  accentSoft: "rgba(2, 132, 199, 0.12)",
  onAccent: "#FFFFFF",
  success: "#16A34A",
  warning: "#D97706",
  danger: "#DC2626",
  tabBarBg: "#FFFFFF",
};
