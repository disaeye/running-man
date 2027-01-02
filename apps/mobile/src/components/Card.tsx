import { Platform, StyleSheet, View, type ViewProps } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { RADIUS } from "../theme/tokens";

export type CardVariant = "default" | "hero" | "tinted" | "inset" | "flat";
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
  let borderColor: string | undefined = isDark ? colors.border : "transparent";
  let borderWidth = isDark ? StyleSheet.hairlineWidth : 0;
  let radius: number = RADIUS.card;
  let pad = 16;

  if (variant === "hero") {
    bg = colors.heroBg;
    borderColor = isDark ? colors.heroBorder : "transparent";
    borderWidth = isDark ? StyleSheet.hairlineWidth : 0;
  } else if (variant === "tinted") {
    bg = toneBg[tone];
    borderColor = "transparent";
    borderWidth = 0;
    pad = 16;
  } else if (variant === "inset") {
    bg = colors.surfaceAlt;
    borderColor = "transparent";
    borderWidth = 0;
    radius = RADIUS.inner;
    pad = 14;
  } else if (variant === "flat") {
    bg = "transparent";
    borderColor = "transparent";
    borderWidth = 0;
    radius = 0;
    pad = 0;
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
          android: { elevation: 1 },
          // SAFETY: React Native Web supports CSS boxShadow; Android/iOS ignore unknown style keys.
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
