import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Rect } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

export interface ChartSeries {
  readonly name: string;
  readonly color: string;
  readonly values: readonly (number | null | undefined)[];
  readonly dashed?: boolean;
  readonly scatterOnly?: boolean;
}

export interface ChartReferenceBand {
  readonly min: number;
  readonly max: number;
  readonly color?: string;
  readonly label?: string;
}

interface SparkChartProps {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly height?: number;
  readonly unit?: string;
  /** Defaults to false: physiological data uses true linear segments, never spline-smoothed fake waves. */
  readonly smooth?: boolean;
  readonly invertY?: boolean;
  readonly minSpan?: number;
  readonly showPoints?: boolean;
  readonly formatValue?: (val: number) => string;
  readonly referenceBand?: ChartReferenceBand;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

const Y_AXIS_W = 40;

export function SparkChart({
  labels,
  series,
  height = 150,
  unit = "",
  invertY = false,
  minSpan,
  showPoints = false,
  formatValue,
  referenceBand,
  onScrubChange,
}: SparkChartProps) {
  const { colors } = useTheme();
  const [chartWidth, setChartWidth] = useState(320);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const fmt = (v: number) => (formatValue ? formatValue(v) : `${Math.round(v * 10) / 10}${unit}`);

  const model = useMemo(() => {
    const allNums: number[] = [];
    for (const s of series) {
      for (const v of s.values) {
        if (typeof v === "number" && Number.isFinite(v)) allNums.push(v);
      }
    }
    if (referenceBand) {
      allNums.push(referenceBand.min, referenceBand.max);
    }
    if (allNums.length === 0) {
      return { yMin: 0, yMax: 100, count: 0, hasData: false };
    }
    let lo = Math.min(...allNums);
    let hi = Math.max(...allNums);
    if (minSpan && hi - lo < minSpan) {
      const mid = (lo + hi) / 2;
      lo = mid - minSpan / 2;
      hi = mid + minSpan / 2;
    }
    const pad = Math.max((hi - lo) * 0.14, 1);
    const minVal = Math.floor(lo - pad);
    const maxVal = Math.ceil(hi + pad);
    const count = Math.max(labels.length, ...series.map((s) => s.values.length));
    return { yMin: minVal, yMax: maxVal, count, hasData: true };
  }, [series, labels, minSpan, referenceBand]);

  const plotW = Math.max(40, chartWidth - Y_AXIS_W - 6);
  const plotH = height - 14;
  const range = Math.max(1, model.yMax - model.yMin);

  const xFor = (idx: number) =>
    model.count <= 1 ? Y_AXIS_W + plotW / 2 : Y_AXIS_W + (idx / (model.count - 1)) * plotW;
  // Non-inverted: high value at top; inverted (e.g. pace s/km): low seconds (faster) at top.
  const yOf = (val: number) => {
    const t = Math.min(1, Math.max(0, (val - model.yMin) / range));
    return invertY ? 6 + t * plotH : 6 + (1 - t) * plotH;
  };

  if (!model.hasData || model.count === 0) {
    return (
      <View style={[styles.empty, { height }]}>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>暂无趋势数据</Text>
      </View>
    );
  }

  const yTicks = [0, 0.5, 1].map((t) => model.yMin + range * t);

  const scrubTo = (locationX: number) => {
    const ratio = (locationX - Y_AXIS_W) / plotW;
    const idx = Math.round(Math.min(1, Math.max(0, ratio)) * (model.count - 1));
    setActiveIdx(idx);
  };
  const endScrub = () => {
    setActiveIdx(null);
    onScrubChange?.(false);
  };

  const refY1 = referenceBand ? yOf(referenceBand.max) : 0;
  const refY2 = referenceBand ? yOf(referenceBand.min) : 0;

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 160 && w !== chartWidth) setChartWidth(w);
      }}
    >
      <View style={styles.legendRow}>
        {series.map((s) => {
          const validVals = s.values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
          const latest = validVals.length > 0 ? validVals[validVals.length - 1] : null;
          const activeVal = activeIdx != null ? s.values[activeIdx] : null;
          const displayVal = activeVal != null ? activeVal : latest;
          return (
            <View key={s.name} style={styles.legendItem}>
              <View style={[s.scatterOnly ? styles.dotRing : styles.dot, { backgroundColor: s.scatterOnly ? "transparent" : s.color, borderColor: s.color }]} />
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>{s.name}</Text>
              {displayVal != null ? (
                <Text style={[styles.latestVal, { color: colors.textPrimary }]}>{fmt(displayVal)}</Text>
              ) : null}
            </View>
          );
        })}
      </View>

      <View
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          onScrubChange?.(true);
          scrubTo(e.nativeEvent.locationX);
        }}
        onResponderMove={(e) => scrubTo(e.nativeEvent.locationX)}
        onResponderRelease={endScrub}
        onResponderTerminate={endScrub}
      >
        <Svg width={chartWidth} height={height}>
          {yTicks.map((tick, i) => {
            const y = yOf(tick);
            return (
              <React.Fragment key={i}>
                <Line x1={Y_AXIS_W} x2={Y_AXIS_W + plotW} y1={y} y2={y} stroke={colors.grid} strokeWidth={1} />
              </React.Fragment>
            );
          })}

          {referenceBand ? (
            <>
              <Rect
                x={Y_AXIS_W}
                y={refY1}
                width={plotW}
                height={Math.max(1, refY2 - refY1)}
                fill={referenceBand.color ?? colors.successSoft}
                opacity={0.7}
              />
              <Line x1={Y_AXIS_W} x2={Y_AXIS_W + plotW} y1={refY1} y2={refY1} stroke={colors.success} strokeOpacity={0.45} strokeWidth={1} />
              <Line x1={Y_AXIS_W} x2={Y_AXIS_W + plotW} y1={refY2} y2={refY2} stroke={colors.success} strokeOpacity={0.45} strokeWidth={1} />
            </>
          ) : null}

          <Line x1={Y_AXIS_W} x2={Y_AXIS_W + plotW} y1={6 + plotH} y2={6 + plotH} stroke={colors.borderStrong} strokeWidth={1} />

          {series.map((s, si) => {
            if (s.scatterOnly) {
              return (
                <React.Fragment key={s.name}>
                  {s.values.map((v, idx) =>
                    typeof v === "number" && Number.isFinite(v) ? (
                      <Circle key={idx} cx={xFor(idx)} cy={yOf(v)} r={2.8} fill={s.color} opacity={0.55} />
                    ) : null,
                  )}
                </React.Fragment>
              );
            }
            // Build contiguous segments without bridging gaps with fake intermediate points
            const segments: string[] = [];
            let cur: string[] = [];
            let lastIdx = -10;
            s.values.forEach((v, idx) => {
              if (typeof v !== "number" || !Number.isFinite(v)) {
                if (cur.length > 1) segments.push(cur.join(" "));
                cur = [];
                lastIdx = -10;
                return;
              }
              if (idx !== lastIdx + 1 && cur.length > 1) {
                segments.push(cur.join(" "));
                cur = [];
              }
              cur.push(`${xFor(idx).toFixed(1)},${yOf(v).toFixed(1)}`);
              lastIdx = idx;
            });
            if (cur.length > 1) segments.push(cur.join(" "));

            return (
              <React.Fragment key={s.name}>
                {segments.map((pts, pIdx) => (
                  <Polyline
                    key={pIdx}
                    points={pts}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={si === 0 ? 2.2 : 1.8}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeDasharray={s.dashed ? "4,4" : undefined}
                  />
                ))}
                {showPoints
                  ? s.values.map((v, idx) =>
                      typeof v === "number" && Number.isFinite(v) ? (
                        <Circle key={idx} cx={xFor(idx)} cy={yOf(v)} r={2.5} fill={s.color} />
                      ) : null,
                    )
                  : null}
              </React.Fragment>
            );
          })}

          {activeIdx != null ? (
            <Line
              x1={xFor(activeIdx)}
              x2={xFor(activeIdx)}
              y1={0}
              y2={6 + plotH}
              stroke={colors.accent}
              strokeWidth={1.2}
            />
          ) : null}
        </Svg>

        {/* Y axis labels overlaid to guarantee exact vertical alignment */}
        <View pointerEvents="none" style={[styles.yLabels, { height }]}>
          {yTicks
            .slice()
            .reverse()
            .map((tick, i) => (
              <Text key={i} style={[styles.yLbl, { color: colors.textMuted, top: yOf(tick) - 7 }]}>
                {formatValue ? formatValue(tick) : `${Math.round(tick)}`}
              </Text>
            ))}
        </View>

        {activeIdx != null ? (
          <View
            pointerEvents="none"
            style={[
              styles.tooltip,
              {
                backgroundColor: colors.raised,
                borderColor: colors.borderStrong,
                left: Math.min(Math.max(0, xFor(activeIdx) - 68), chartWidth - 146),
              },
            ]}
          >
            <Text style={[styles.tooltipDate, { color: colors.textMuted }]}>
              {labels[activeIdx] ?? `第 ${activeIdx + 1} 点`}
            </Text>
            {series.map((s) => {
              const v = s.values[activeIdx];
              if (v == null || typeof v !== "number") return null;
              return (
                <Text key={s.name} style={[styles.tooltipLine, { color: colors.textPrimary }]}>
                  {s.name} <Text style={{ fontWeight: "700" }}>{fmt(v)}</Text>
                </Text>
              );
            })}
          </View>
        ) : null}
      </View>

      {labels.length > 0 ? (
        <View style={styles.xAxisRow}>
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{labels[0] ?? ""}</Text>
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{labels[Math.floor((labels.length - 1) / 2)] ?? ""}</Text>
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{labels[labels.length - 1] ?? ""}</Text>
        </View>
      ) : null}
      {referenceBand?.label ? (
        <Text style={[styles.bandNote, { color: colors.textMuted }]}>色带：{referenceBand.label}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%" },
  empty: { alignItems: "center", justifyContent: "center" },
  legendRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, marginBottom: 10 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 2 },
  dotRing: { width: 7, height: 7, borderRadius: 3.5, borderWidth: 1.5 },
  latestVal: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  yLabels: { position: "absolute", left: 0, top: 0, width: Y_AXIS_W },
  yLbl: { position: "absolute", left: 0, fontSize: 10, fontVariant: ["tabular-nums"] },
  tooltip: { position: "absolute", top: 4, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1, gap: 2, minWidth: 110 },
  tooltipDate: { fontSize: 10, fontWeight: "600" },
  tooltipLine: { fontSize: 11, fontVariant: ["tabular-nums"] },
  xAxisRow: { flexDirection: "row", justifyContent: "space-between", paddingLeft: Y_AXIS_W + 4, marginTop: 2 },
  xAxisLbl: { fontSize: 10, fontVariant: ["tabular-nums"] },
  bandNote: { fontSize: 10, marginTop: 4 },
});
