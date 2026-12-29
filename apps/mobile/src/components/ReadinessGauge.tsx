import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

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
  const boxSize = compact ? 74 : 144;
  const radius = compact ? 29 : 58;
  const strokeWidth = compact ? 6.5 : 10;
  const center = boxSize / 2;
  const circumference = 2 * Math.PI * radius;
  const arcRatio = 0.75;
  const arcLength = circumference * arcRatio;

  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(progress, {
      toValue: valid ? clamped / 100 : 0,
      duration: 620,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clamped, valid, progress]);

  const animatedOffset = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [arcLength, 0],
  });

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

  return (
    <View style={[styles.wrap, { width: boxSize, height: compact ? 68 : 124 }]}>
      <Svg width={boxSize} height={boxSize} viewBox={`0 0 ${boxSize} ${boxSize}`}>
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={colors.surfaceAlt}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeLinecap="round"
          transform={`rotate(135 ${center} ${center})`}
        />
        <AnimatedCircle
          cx={center}
          cy={center}
          r={radius}
          stroke={ringColor}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={`${arcLength} ${circumference}`}
          strokeDashoffset={animatedOffset}
          strokeLinecap="round"
          transform={`rotate(135 ${center} ${center})`}
        />
      </Svg>
      <View style={[styles.center, { top: compact ? 21 : 38 }]}>
        <Text style={[compact ? styles.compactScore : styles.score, { color: colors.textPrimary }]}>
          {valid ? `${clamped}` : "--"}
          {!compact ? <Text style={[styles.denom, { color: colors.textMuted }]}> / 100</Text> : null}
        </Text>
        {!compact ? <Text style={[styles.label, { color: ringColor }]}>{statusText}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  center: {
    position: "absolute",
    alignItems: "center",
  },
  score: {
    fontSize: 30,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  compactScore: {
    fontSize: 20,
    fontWeight: "800",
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
