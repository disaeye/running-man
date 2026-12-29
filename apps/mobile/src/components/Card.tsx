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
  const toneBorder: Record<CardTone, string> = {
    accent: colors.heroBorder,
    success: `${colors.success}44`,
    warning: `${colors.warning}44`,
    danger: `${colors.danger}44`,
    info: `${colors.info}44`,
  };

  let bg = colors.surface;
  let borderColor = colors.border;
  let borderWidth = StyleSheet.hairlineWidth;
  let radius = 18;
  let pad = 18;

  if (variant === "hero") {
    bg = colors.heroBg;
    borderColor = colors.heroBorder;
    borderWidth = StyleSheet.hairlineWidth;
  } else if (variant === "tinted") {
    bg = toneBg[tone];
    borderColor = "transparent";
    borderWidth = 0;
    pad = 16;
  } else if (variant === "inset") {
    bg = colors.surfaceAlt;
    borderColor = "transparent";
    borderWidth = 0;
    radius = 14;
    pad = 14;
  }

  const shadowStyle =
    !isDark && (variant === "default" || variant === "hero")
      ? Platform.select({
          ios: {
            shadowColor: "#111214",
            shadowOpacity: 0.05,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 3 },
          },
          android: { elevation: 1.5 },
          default: { boxShadow: "0 2px 10px rgba(17, 18, 20, 0.05)" } as unknown as object,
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
