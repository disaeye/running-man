import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { PieChart } from "react-native-gifted-charts";
import { useTheme } from "../theme/ThemeProvider";

interface ReadinessGaugeProps {
  readonly score: number | null | undefined;
  readonly label?: string | null;
  readonly variant?: "default" | "compact";
}

export function ReadinessGauge({ score, label, variant = "default" }: ReadinessGaugeProps) {
  const { colors } = useTheme();
  const valid = typeof score === "number" && Number.isFinite(score);
  const clamped = valid ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  const compact = variant === "compact";

  const ringColor = !valid
    ? colors.textMuted
    : clamped >= 75
      ? colors.success
      : clamped >= 50
        ? colors.warning
        : colors.danger;

  const statusText =
    label ||
    (!valid
      ? "待同步"
      : clamped >= 75
        ? "状态良好"
        : clamped >= 50
          ? "适度控制"
          : "优先恢复");

  const radius = compact ? 27 : 64;
  const innerRadius = compact ? 21 : 52;
  const fillVal = valid ? Math.max(clamped, 0.5) : 0.5;
  const remainVal = Math.max(0.5, 100 - fillVal);
  const holeBg = compact ? colors.bg : colors.surface;

  return (
    <View style={[styles.wrap, { width: radius * 2 + 4, height: radius + 10 }]}>
      <PieChart
        donut
        semiCircle
        radius={radius}
        innerRadius={innerRadius}
        innerCircleColor={holeBg}
        backgroundColor="transparent"
        data={[
          { value: fillVal, color: valid ? ringColor : colors.surfaceAlt },
          { value: remainVal, color: colors.surfaceAlt },
        ]}
        centerLabelComponent={() => (
          <View style={[styles.center, { marginTop: compact ? 2 : 10 }]}>
            <Text maxFontSizeMultiplier={1.1} style={[compact ? styles.compactScore : styles.score, { color: colors.textPrimary }]}>
              {valid ? `${clamped}` : "--"}
              {!compact ? <Text style={[styles.denom, { color: colors.textMuted }]}> / 100</Text> : null}
            </Text>
            {!compact ? <Text style={[styles.label, { color: ringColor }]}>{statusText}</Text> : null}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  score: {
    fontSize: 28,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  compactScore: {
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  denom: {
    fontSize: 12,
    fontWeight: "500",
  },
  label: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: "600",
  },
});
