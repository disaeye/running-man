import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

export interface ChartSeries {
  readonly name: string;
  readonly color: string;
  readonly values: readonly (number | null | undefined)[];
}

interface SparkChartProps {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly height?: number;
  readonly unit?: string;
}

export function SparkChart({ labels, series, height = 156, unit = "" }: SparkChartProps) {
  const { colors } = useTheme();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [width, setWidth] = useState(300);

  const allValues = series
    .flatMap((s) => s.values)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  if (labels.length === 0 || allValues.length === 0) {
    return (
      <View style={[styles.empty, { height, backgroundColor: colors.surfaceAlt }]}>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>暂无足够数据绘制曲线</Text>
      </View>
    );
  }

  const minVal = Math.min(...allValues);
  const maxVal = Math.max(...allValues);
  const span = maxVal - minVal || 1;
  const padX = 12;
  const padY = 14;
  const plotW = Math.max(80, width - padX * 2);
  const plotH = Math.max(60, height - padY * 2);

  const xAt = (idx: number) =>
    labels.length <= 1 ? padX + plotW / 2 : padX + (idx / (labels.length - 1)) * plotW;
  const yAt = (val: number) => padY + (1 - (val - minVal) / span) * plotH;

  const inspectIdx = activeIndex ?? labels.length - 1;

  return (
    <View>
      <View style={styles.legendRow}>
        <Text style={[styles.dateText, { color: colors.textMuted }]}>
          {labels[inspectIdx] ?? ""}
        </Text>
        <View style={styles.legendItems}>
          {series.map((s) => {
            const val = s.values[inspectIdx];
            return (
              <View key={s.name} style={styles.legendChip}>
                <View style={[styles.dot, { backgroundColor: s.color }]} />
                <Text style={[styles.legendText, { color: colors.textSecondary }]}>
                  {s.name}: {typeof val === "number" ? `${Math.round(val * 10) / 10}${unit}` : "--"}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      <Pressable
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onPress={(e) => {
          const x = e.nativeEvent.locationX;
          const ratio = Math.max(0, Math.min(1, (x - padX) / plotW));
          setActiveIndex(Math.round(ratio * (labels.length - 1)));
        }}
      >
        <Svg width={width} height={height}>
          <Line
            x1={padX}
            y1={padY + plotH / 2}
            x2={width - padX}
            y2={padY + plotH / 2}
            stroke={colors.border}
            strokeDasharray="4 4"
            strokeWidth={1}
          />
          {series.map((s) => {
            let d = "";
            s.values.forEach((v, idx) => {
              if (typeof v !== "number" || !Number.isFinite(v)) return;
              const cmd = d === "" ? "M" : "L";
              d += `${cmd}${xAt(idx).toFixed(1)},${yAt(v).toFixed(1)} `;
            });
            if (!d) return null;
            const activeVal = s.values[inspectIdx];
            return (
              <React.Fragment key={s.name}>
                <Path d={d} stroke={s.color} strokeWidth={2.2} fill="none" />
                {typeof activeVal === "number" && Number.isFinite(activeVal) ? (
                  <Circle
                    cx={xAt(inspectIdx)}
                    cy={yAt(activeVal)}
                    r={4}
                    fill={s.color}
                    stroke={colors.surface}
                    strokeWidth={1.5}
                  />
                ) : null}
              </React.Fragment>
            );
          })}
        </Svg>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: {
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  legendRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    flexWrap: "wrap",
    gap: 6,
  },
  dateText: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  legendItems: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
  },
  legendChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
});
