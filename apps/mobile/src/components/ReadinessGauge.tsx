import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

interface ReadinessGaugeProps {
  readonly score: number | null | undefined;
  readonly label?: string | null;
}

export function ReadinessGauge({ score, label }: ReadinessGaugeProps) {
  const { colors } = useTheme();
  const valid = typeof score === "number" && Number.isFinite(score);
  const clamped = valid ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  const radius = 58;
  const strokeWidth = 10;
  const circumference = 2 * Math.PI * radius;
  const arcRatio = 0.75;
  const arcLength = circumference * arcRatio;
  const dashOffset = arcLength * (1 - clamped / 100);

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
      ? "等待同步"
      : clamped >= 75
        ? "状态良好"
        : clamped >= 50
          ? "适度控制"
          : "优先恢复");

  return (
    <View style={styles.wrap}>
      <Svg width={144} height={124} viewBox="0 0 144 144">
        <Circle
          cx={72}
          cy={72}
          r={radius}
          stroke={colors.surfaceAlt}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeLinecap="round"
          transform="rotate(135 72 72)"
        />
        <Circle
          cx={72}
          cy={72}
          r={radius}
          stroke={ringColor}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform="rotate(135 72 72)"
        />
      </Svg>
      <View style={styles.center}>
        <Text style={[styles.score, { color: colors.textPrimary }]}>
          {valid ? `${clamped}` : "--"}
          <Text style={[styles.denom, { color: colors.textMuted }]}> / 100</Text>
        </Text>
        <Text style={[styles.label, { color: ringColor }]}>{statusText}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    height: 124,
  },
  center: {
    position: "absolute",
    alignItems: "center",
    top: 38,
  },
  score: {
    fontSize: 30,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  denom: {
    fontSize: 13,
    fontWeight: "500",
  },
  label: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: "600",
  },
});
