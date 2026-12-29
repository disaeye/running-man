import React, { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

export interface ChartSeries {
  readonly name: string;
  readonly color: string;
  readonly values: readonly (number | null | undefined)[];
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
  readonly smooth?: boolean;
  readonly invertY?: boolean;
  readonly formatValue?: (val: number) => string;
  readonly referenceBand?: ChartReferenceBand;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

interface Pt {
  readonly x: number;
  readonly y: number;
}

function buildSmoothSegments(pts: readonly Pt[], smooth: boolean): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0]!.x.toFixed(1)},${pts[0]!.y.toFixed(1)}`;
  if (!smooth || pts.length === 2) {
    return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  }
  let d = `M${pts[0]!.x.toFixed(1)},${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildSegmentedPath(
  values: readonly (number | null | undefined)[],
  xAt: (idx: number) => number,
  yAt: (val: number) => number,
  smooth: boolean,
): { strokePath: string; firstPts: Pt[] } {
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  values.forEach((v, idx) => {
    if (typeof v === "number" && Number.isFinite(v)) {
      cur.push({ x: xAt(idx), y: yAt(v) });
    } else if (cur.length > 0) {
      runs.push(cur);
      cur = [];
    }
  });
  if (cur.length > 0) runs.push(cur);
  const strokePath = runs.map((r) => buildSmoothSegments(r, smooth)).join(" ");
  return { strokePath, firstPts: runs.flat() };
}

export function SparkChart({
  labels,
  series,
  height = 180,
  unit = "",
  smooth = true,
  invertY = false,
  formatValue,
  referenceBand,
  onScrubChange,
}: SparkChartProps) {
  const { colors } = useTheme();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [width, setWidth] = useState(310);
  const gradId = useRef(`rm_grad_${Math.random().toString(36).slice(2, 8)}`).current;

  const padLeft = 44;
  const padRight = 12;
  const padTop = 14;
  const padBottom = 22;
  const plotW = Math.max(80, width - padLeft - padRight);
  const plotH = Math.max(60, height - padTop - padBottom);

  const widthRef = useRef(width);
  widthRef.current = width;
  const lenRef = useRef(labels.length);
  lenRef.current = labels.length;

  const updateIndexFromX = (locationX: number) => {
    const count = lenRef.current;
    if (count <= 1) return;
    const pw = Math.max(80, widthRef.current - padLeft - padRight);
    const ratio = Math.max(0, Math.min(1, (locationX - padLeft) / pw));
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
        onPanResponderMove: (e) => updateIndexFromX(e.nativeEvent.locationX),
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

  const rawMin = Math.min(...allValues, ...(referenceBand ? [referenceBand.min] : []));
  const rawMax = Math.max(...allValues, ...(referenceBand ? [referenceBand.max] : []));
  const padSpan = (rawMax - rawMin || 1) * 0.08;
  const minVal = rawMin - padSpan;
  const maxVal = rawMax + padSpan;
  const span = maxVal - minVal || 1;
  const midVal = (minVal + maxVal) / 2;

  const fmt = (val: number) =>
    formatValue ? formatValue(val) : `${Math.round(val * 10) / 10}${unit}`;
  const fmtTick = (val: number) =>
    formatValue ? formatValue(val) : `${Math.abs(val) >= 100 ? Math.round(val) : Math.round(val * 10) / 10}`;

  const xAt = (idx: number) =>
    labels.length <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (labels.length - 1)) * plotW;
  const yAt = (val: number) => {
    const norm = (val - minVal) / span;
    return invertY ? padTop + norm * plotH : padTop + (1 - norm) * plotH;
  };

  const inspectIdx = activeIndex ?? labels.length - 1;
  const activeX = xAt(inspectIdx);
  const primarySeries = series[0];
  const bottomY = padTop + plotH;

  let primaryArea = "";
  if (primarySeries) {
    const { strokePath, firstPts } = buildSegmentedPath(primarySeries.values, xAt, yAt, smooth);
    if (firstPts.length >= 2 && strokePath) {
      const first = firstPts[0]!;
      const last = firstPts[firstPts.length - 1]!;
      primaryArea = `${strokePath} L${last.x.toFixed(1)},${bottomY.toFixed(1)} L${first.x.toFixed(1)},${bottomY.toFixed(1)} Z`;
    }
  }

  const yTicks = invertY
    ? [
        { val: minVal, y: padTop },
        { val: midVal, y: padTop + plotH / 2 },
        { val: maxVal, y: bottomY },
      ]
    : [
        { val: maxVal, y: padTop },
        { val: midVal, y: padTop + plotH / 2 },
        { val: minVal, y: bottomY },
      ];

  const midIdx = Math.floor((labels.length - 1) / 2);
  const xTickLabels =
    labels.length >= 3
      ? [
          { idx: 0, text: labels[0] ?? "", anchor: "start" as const },
          { idx: midIdx, text: labels[midIdx] ?? "", anchor: "middle" as const },
          { idx: labels.length - 1, text: labels[labels.length - 1] ?? "", anchor: "end" as const },
        ]
      : [{ idx: 0, text: labels[0] ?? "", anchor: "start" as const }];

  const bandY1 = referenceBand ? Math.min(yAt(referenceBand.min), yAt(referenceBand.max)) : 0;
  const bandY2 = referenceBand ? Math.max(yAt(referenceBand.min), yAt(referenceBand.max)) : 0;

  return (
    <View>
      <View style={[styles.legendBox, { backgroundColor: scrubbing ? colors.surfaceAlt : "transparent" }]}>
        <View style={styles.legendMetaRow}>
          <Text style={[styles.dateText, { color: scrubbing ? colors.accent : colors.textMuted }]}>
            {labels[inspectIdx] ?? ""}
          </Text>
          {labels.length > 1 ? (
            <Text style={[styles.hintText, { color: colors.textMuted, opacity: scrubbing ? 0 : 1 }]}>
              左右拖动查看
            </Text>
          ) : null}
        </View>
        <View style={styles.legendGrid}>
          {series.map((s) => {
            const val = s.values[inspectIdx];
            return (
              <View key={s.name} style={[styles.legendCell, series.length > 1 ? { flex: 1 } : null]}>
                <View style={[styles.dot, { backgroundColor: s.color }]} />
                <Text style={[styles.legendName, { color: colors.textSecondary }]} numberOfLines={1}>
                  {s.name}
                </Text>
                <Text style={[styles.legendVal, { color: colors.textPrimary }]} numberOfLines={1}>
                  {typeof val === "number" && Number.isFinite(val) ? fmt(val) : "--"}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...panResponder.panHandlers}>
        <Svg width={width} height={height}>
          {primarySeries ? (
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={primarySeries.color} stopOpacity="0.22" />
                <Stop offset="100%" stopColor={primarySeries.color} stopOpacity="0.0" />
              </LinearGradient>
            </Defs>
          ) : null}

          {referenceBand ? (
            <Rect
              x={padLeft}
              y={bandY1}
              width={plotW}
              height={Math.max(2, bandY2 - bandY1)}
              fill={referenceBand.color ?? colors.successSoft}
              rx={3}
            />
          ) : null}

          {yTicks.map((t, idx) => (
            <React.Fragment key={`yt-${idx}`}>
              <Line
                x1={padLeft}
                y1={t.y}
                x2={width - padRight}
                y2={t.y}
                stroke={colors.border}
                strokeDasharray={idx === 2 ? undefined : "3 4"}
                strokeWidth={idx === 2 ? 1 : 0.8}
              />
              <SvgText
                x={padLeft - 6}
                y={t.y + 3.5}
                fontSize={10}
                fill={colors.textMuted}
                textAnchor="end"
              >
                {fmtTick(t.val)}
              </SvgText>
            </React.Fragment>
          ))}

          {referenceBand?.label ? (
            <SvgText x={width - padRight - 4} y={Math.max(padTop + 10, bandY1 - 4)} fontSize={9} fill={colors.textMuted} textAnchor="end">
              {referenceBand.label}
            </SvgText>
          ) : null}

          {series.length === 1 && primaryArea ? <Path d={primaryArea} fill={`url(#${gradId})`} /> : null}

          <Line
            x1={activeX}
            y1={padTop}
            x2={activeX}
            y2={bottomY}
            stroke={scrubbing ? colors.accent : colors.borderStrong}
            strokeDasharray={scrubbing ? undefined : "3 3"}
            strokeWidth={scrubbing ? 1.5 : 1}
          />

          {series.map((s) => {
            const { strokePath } = buildSegmentedPath(s.values, xAt, yAt, smooth);
            if (!strokePath) return null;
            const activeVal = s.values[inspectIdx];
            return (
              <React.Fragment key={s.name}>
                <Path
                  d={strokePath}
                  stroke={s.color}
                  strokeWidth={2.4}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {typeof activeVal === "number" && Number.isFinite(activeVal) ? (
                  <>
                    {scrubbing ? (
                      <Circle cx={activeX} cy={yAt(activeVal)} r={9} fill={s.color} opacity={0.2} />
                    ) : null}
                    <Circle
                      cx={activeX}
                      cy={yAt(activeVal)}
                      r={scrubbing ? 4.8 : 3.8}
                      fill={s.color}
                      stroke={colors.surface}
                      strokeWidth={1.6}
                    />
                  </>
                ) : null}
              </React.Fragment>
            );
          })}

          {xTickLabels.map((xt) => (
            <SvgText
              key={`xt-${xt.idx}`}
              x={xAt(xt.idx)}
              y={height - 4}
              fontSize={10}
              fill={colors.textMuted}
              textAnchor={xt.anchor}
            >
              {xt.text}
            </SvgText>
          ))}
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { borderRadius: 12, alignItems: "center", justifyContent: "center" },
  legendBox: {
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 6,
    marginBottom: 6,
    gap: 5,
  },
  legendMetaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    height: 16,
  },
  dateText: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  hintText: { fontSize: 11 },
  legendGrid: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  legendCell: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minWidth: 0,
  },
  dot: { width: 7, height: 7, borderRadius: 3.5, flexShrink: 0 },
  legendName: { fontSize: 12, flexShrink: 1 },
  legendVal: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"], flexShrink: 0 },
});
