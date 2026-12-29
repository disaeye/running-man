import React from "react";
import { Platform, StyleSheet, View, type ViewProps } from "react-native";
import { useTheme } from "../theme/ThemeProvider";

export type CardVariant = "default" | "hero" | "tinted" | "inset";
export type CardTone = "accent" | "success" | "warning" | "danger" | "info";

export interface CardProps extends ViewProps {
  readonly variant?: CardVariant;
  readonly tone?: CardTone;
}

export function Card({ style, children, variant = "default", tone = "accent", ...rest }: CardProps) {
  const { colors, isDark } = useTheme();

  const toneBg: Record<CardTone, string> = {
    accent: colors.accentSoft,
    success: colors.successSoft,
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
    info: colors.infoSoft,
  };

  let bg = colors.surface;
  let borderColor = isDark ? "transparent" : colors.border;
  let borderWidth = isDark ? 0 : StyleSheet.hairlineWidth;
  let radius = 14;
  let pad = 16;

  if (variant === "hero") {
    bg = colors.heroBg;
    borderColor = isDark ? "transparent" : colors.heroBorder;
    borderWidth = isDark ? 0 : StyleSheet.hairlineWidth;
  } else if (variant === "tinted") {
    bg = toneBg[tone];
    borderColor = "transparent";
    borderWidth = 0;
    pad = 14;
  } else if (variant === "inset") {
    bg = colors.surfaceAlt;
    borderColor = "transparent";
    borderWidth = 0;
    radius = 12;
    pad = 12;
  }

  const shadowStyle =
    !isDark && (variant === "default" || variant === "hero")
      ? Platform.select({
          ios: {
            shadowColor: "#111214",
            shadowOpacity: 0.04,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 2 },
          },
          android: { elevation: 1 },
          default: { boxShadow: "0 2px 8px rgba(17, 18, 20, 0.04)" } as unknown as object,
        })
      : undefined;

  return (
    <View
      style={[
        styles.base,
        { backgroundColor: bg, borderColor, borderWidth, borderRadius: radius, padding: pad },
        shadowStyle,
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    overflow: "hidden",
  },
});
