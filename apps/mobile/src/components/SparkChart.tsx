import React, { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from "react-native-svg";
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
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

export function SparkChart({
  labels,
  series,
  height = 164,
  unit = "",
  onScrubChange,
}: SparkChartProps) {
  const { colors } = useTheme();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [width, setWidth] = useState(310);
  const gradId = useRef(`rm_grad_${Math.random().toString(36).slice(2, 8)}`).current;

  const padX = 12;
  const padY = 14;
  const plotW = Math.max(80, width - padX * 2);
  const plotH = Math.max(60, height - padY * 2);

  const widthRef = useRef(width);
  widthRef.current = width;
  const lenRef = useRef(labels.length);
  lenRef.current = labels.length;

  const updateIndexFromX = (locationX: number) => {
    const count = lenRef.current;
    if (count <= 1) return;
    const pw = Math.max(80, widthRef.current - padX * 2);
    const ratio = Math.max(0, Math.min(1, (locationX - padX) / pw));
    setActiveIndex(Math.round(ratio * (count - 1)));
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4,
        onPanResponderGrant: (e) => {
          setScrubbing(true);
          onScrubChange?.(true);
          updateIndexFromX(e.nativeEvent.locationX);
        },
        onPanResponderMove: (e) => {
          updateIndexFromX(e.nativeEvent.locationX);
        },
        onPanResponderRelease: () => {
          setScrubbing(false);
          onScrubChange?.(false);
        },
        onPanResponderTerminate: () => {
          setScrubbing(false);
          onScrubChange?.(false);
        },
      }),
    [onScrubChange],
  );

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

  const xAt = (idx: number) =>
    labels.length <= 1 ? padX + plotW / 2 : padX + (idx / (labels.length - 1)) * plotW;
  const yAt = (val: number) => padY + (1 - (val - minVal) / span) * plotH;

  const inspectIdx = activeIndex ?? labels.length - 1;
  const activeX = xAt(inspectIdx);
  const primarySeries = series[0];

  let primaryArea = "";
  if (primarySeries) {
    const pts: Array<{ x: number; y: number }> = [];
    primarySeries.values.forEach((v, idx) => {
      if (typeof v === "number" && Number.isFinite(v)) {
        pts.push({ x: xAt(idx), y: yAt(v) });
      }
    });
    if (pts.length >= 2) {
      const first = pts[0]!;
      const last = pts[pts.length - 1]!;
      const bottomY = padY + plotH;
      primaryArea =
        `M${first.x.toFixed(1)},${bottomY.toFixed(1)} ` +
        pts.map((pt) => `L${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ") +
        ` L${last.x.toFixed(1)},${bottomY.toFixed(1)} Z`;
    }
  }

  return (
    <View>
      <View style={styles.legendRow}>
        <View style={styles.dateBadge}>
          <Text style={[styles.dateText, { color: scrubbing ? colors.accent : colors.textMuted }]}>
            {labels[inspectIdx] ?? ""}
          </Text>
          {!scrubbing && labels.length > 1 ? (
            <Text style={{ color: colors.textMuted, fontSize: 10 }}>· 左右拖动查看</Text>
          ) : null}
        </View>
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

      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        {...panResponder.panHandlers}
      >
        <Svg width={width} height={height}>
          {primarySeries ? (
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={primarySeries.color} stopOpacity="0.24" />
                <Stop offset="100%" stopColor={primarySeries.color} stopOpacity="0.0" />
              </LinearGradient>
            </Defs>
          ) : null}

          <Line
            x1={padX}
            y1={padY + plotH / 2}
            x2={width - padX}
            y2={padY + plotH / 2}
            stroke={colors.border}
            strokeDasharray="4 4"
            strokeWidth={1}
          />

          {primaryArea ? <Path d={primaryArea} fill={`url(#${gradId})`} /> : null}

          <Line
            x1={activeX}
            y1={padY}
            x2={activeX}
            y2={padY + plotH}
            stroke={scrubbing ? colors.accent : colors.border}
            strokeDasharray={scrubbing ? undefined : "3 3"}
            strokeWidth={scrubbing ? 1.4 : 1}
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
                <Path d={d} stroke={s.color} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                {typeof activeVal === "number" && Number.isFinite(activeVal) ? (
                  <>
                    {scrubbing ? (
                      <Circle cx={activeX} cy={yAt(activeVal)} r={8} fill={s.color} opacity={0.22} />
                    ) : null}
                    <Circle
                      cx={activeX}
                      cy={yAt(activeVal)}
                      r={scrubbing ? 4.8 : 4}
                      fill={s.color}
                      stroke={colors.surface}
                      strokeWidth={1.6}
                    />
                  </>
                ) : null}
              </React.Fragment>
            );
          })}
        </Svg>
      </View>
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
  dateBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  dateText: {
    fontSize: 12,
    fontWeight: "600",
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
