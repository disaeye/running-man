import React, { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from "react-native-svg";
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
  readonly smooth?: boolean;
  readonly invertY?: boolean;
  readonly minSpan?: number;
  readonly showPoints?: boolean;
  readonly formatValue?: (val: number) => string;
  readonly referenceBand?: ChartReferenceBand;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

interface Pt {
  readonly x: number;
  readonly y: number;
}

function computeNiceBounds(rawMin: number, rawMax: number, minSpan?: number): { min: number; mid: number; max: number } {
  let lo = rawMin;
  let hi = rawMax;
  if (minSpan && hi - lo < minSpan) {
    const center = (lo + hi) / 2;
    lo = center - minSpan / 2;
    hi = center + minSpan / 2;
  }
  const rawRange = hi - lo || 1;
  const roughStep = rawRange / 2;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const finalMax = niceMax <= niceMin ? niceMin + step * 2 : niceMax;
  return { min: niceMin, mid: (niceMin + finalMax) / 2, max: finalMax };
}

function buildLinePath(pts: readonly Pt[], smooth: boolean): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0]!.x.toFixed(1)},${pts[0]!.y.toFixed(1)}`;
  if (!smooth || pts.length <= 2) {
    return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  }
  // Gentle tension (1/10 instead of 1/6) avoids rubbery sine-wave overshoot
  let d = `M${pts[0]!.x.toFixed(1)},${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 10;
    const cp1y = p1.y + (p2.y - p0.y) / 10;
    const cp2x = p2.x - (p3.x - p1.x) / 10;
    const cp2y = p2.y - (p3.y - p1.y) / 10;
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildSegmentedPath(
  values: readonly (number | null | undefined)[],
  xAt: (idx: number) => number,
  yAt: (val: number) => number,
  smooth: boolean,
): { strokePath: string; pts: Pt[] } {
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
  return { strokePath: runs.map((r) => buildLinePath(r, smooth)).join(" "), pts: runs.flat() };
}

export function SparkChart({
  labels,
  series,
  height = 160,
  unit = "",
  smooth = false,
  invertY = false,
  minSpan,
  showPoints = false,
  formatValue,
  referenceBand,
  onScrubChange,
}: SparkChartProps) {
  const { colors } = useTheme();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [width, setWidth] = useState(310);

  const padLeft = 40;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 20;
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
  const { min: minVal, mid: midVal, max: maxVal } = computeNiceBounds(rawMin, rawMax, minSpan);
  const span = maxVal - minVal || 1;

  const fmt = (val: number) => (formatValue ? formatValue(val) : `${Math.round(val * 10) / 10}${unit}`);
  const fmtTick = (val: number) => {
    if (formatValue) return formatValue(val);
    if (Math.abs(val - Math.round(val)) < 0.05) return `${Math.round(val)}`;
    return `${Math.round(val * 10) / 10}`;
  };

  const xAt = (idx: number) =>
    labels.length <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (labels.length - 1)) * plotW;
  const yAt = (val: number) => {
    const norm = (val - minVal) / span;
    return invertY ? padTop + norm * plotH : padTop + (1 - norm) * plotH;
  };

  const inspectIdx = activeIndex ?? labels.length - 1;
  const activeX = xAt(inspectIdx);
  const bottomY = padTop + plotH;

  const yTicks = invertY
    ? [{ val: minVal, y: padTop }, { val: midVal, y: padTop + plotH / 2 }, { val: maxVal, y: bottomY }]
    : [{ val: maxVal, y: padTop }, { val: midVal, y: padTop + plotH / 2 }, { val: minVal, y: bottomY }];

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
      <View style={styles.legendBox}>
        <View style={styles.legendGrid}>
          {series.filter((s) => !s.scatterOnly).map((s) => {
            const val = s.values[inspectIdx];
            return (
              <View key={s.name} style={[styles.legendCell, series.length > 1 ? { flex: 1 } : null]}>
                <View style={[styles.dot, { backgroundColor: s.color }]} />
                <Text style={[styles.legendName, { color: colors.textMuted }]} numberOfLines={1}>
                  {s.name}
                </Text>
                <Text style={[styles.legendVal, { color: colors.textPrimary }]} numberOfLines={1}>
                  {typeof val === "number" && Number.isFinite(val) ? fmt(val) : "--"}
                </Text>
              </View>
            );
          })}
          <Text style={[styles.dateText, { color: scrubbing ? colors.accent : colors.textMuted }]}>
            {labels[inspectIdx] ?? ""}
          </Text>
        </View>
      </View>

      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...panResponder.panHandlers}>
        <Svg width={width} height={height}>
          {referenceBand ? (
            <Rect
              x={padLeft}
              y={bandY1}
              width={plotW}
              height={Math.max(2, bandY2 - bandY1)}
              fill={referenceBand.color ?? colors.successSoft}
              rx={2}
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
                strokeWidth={0.8}
              />
              <SvgText x={padLeft - 6} y={t.y + 3.5} fontSize={10} fill={colors.textMuted} textAnchor="end">
                {fmtTick(t.val)}
              </SvgText>
            </React.Fragment>
          ))}

          {referenceBand?.label ? (
            <SvgText x={width - padRight - 2} y={Math.max(padTop + 9, bandY1 - 4)} fontSize={9} fill={colors.textMuted} textAnchor="end">
              {referenceBand.label}
            </SvgText>
          ) : null}

          <Line
            x1={activeX}
            y1={padTop}
            x2={activeX}
            y2={bottomY}
            stroke={scrubbing ? colors.accent : colors.borderStrong}
            strokeDasharray={scrubbing ? undefined : "2 3"}
            strokeWidth={scrubbing ? 1.2 : 0.9}
          />

          {series.map((s) => {
            if (s.scatterOnly) {
              return (
                <React.Fragment key={s.name}>
                  {s.values.map((v, idx) =>
                    typeof v === "number" && Number.isFinite(v) ? (
                      <Circle key={`${s.name}-${idx}`} cx={xAt(idx)} cy={yAt(v)} r={2.6} fill={s.color} opacity={0.82} />
                    ) : null,
                  )}
                </React.Fragment>
              );
            }
            const { strokePath, pts } = buildSegmentedPath(s.values, xAt, yAt, smooth);
            if (!strokePath) return null;
            const activeVal = s.values[inspectIdx];
            return (
              <React.Fragment key={s.name}>
                <Path
                  d={strokePath}
                  stroke={s.color}
                  strokeWidth={1.8}
                  strokeDasharray={s.dashed ? "4 3" : undefined}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {showPoints
                  ? pts.map((pt, i) => (
                      <Circle key={`${s.name}-p-${i}`} cx={pt.x} cy={pt.y} r={2.4} fill={colors.surface} stroke={s.color} strokeWidth={1.5} />
                    ))
                  : null}
                {typeof activeVal === "number" && Number.isFinite(activeVal) ? (
                  <Circle
                    cx={activeX}
                    cy={yAt(activeVal)}
                    r={scrubbing ? 4.5 : 3.5}
                    fill={s.color}
                    stroke={colors.bg}
                    strokeWidth={1.5}
                  />
                ) : null}
              </React.Fragment>
            );
          })}

          {xTickLabels.map((t) => (
            <SvgText
              key={`xt-${t.idx}`}
              x={xAt(t.idx)}
              y={height - 4}
              fontSize={10}
              fill={colors.textMuted}
              textAnchor={t.anchor}
            >
              {t.text}
            </SvgText>
          ))}
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { borderRadius: 12, alignItems: "center", justifyContent: "center" },
  legendBox: { marginBottom: 6 },
  legendGrid: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  legendCell: { flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },
  dot: { width: 6, height: 6, borderRadius: 3, flexShrink: 0 },
  legendName: { fontSize: 12, fontWeight: "500" },
  legendVal: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  dateText: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
