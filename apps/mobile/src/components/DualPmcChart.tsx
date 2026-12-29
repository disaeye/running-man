import React, { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

export interface PmcPoint {
  readonly date: string;
  readonly ctl: number;
  readonly atl: number;
  readonly tsb: number;
  readonly projected?: boolean;
}

interface DualPmcChartProps {
  readonly points: readonly PmcPoint[];
  readonly acwr?: number | null;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

function niceIntBounds(lo: number, hi: number): { min: number; mid: number; max: number } {
  const span = Math.max(10, hi - lo);
  const step = span <= 20 ? 5 : span <= 40 ? 10 : 15;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  return { min, mid: Math.round((min + max) / 2), max: max <= min ? min + step * 2 : max };
}

export function DualPmcChart({ points, acwr, onScrubChange }: DualPmcChartProps) {
  const { colors } = useTheme();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [width, setWidth] = useState(310);

  const lastActualIdx = useMemo(() => {
    let idx = points.length - 1;
    for (let i = points.length - 1; i >= 0; i--) {
      if (!points[i]?.projected) {
        idx = i;
        break;
      }
    }
    return Math.max(0, idx);
  }, [points]);

  const padL = 34;
  const padR = 10;
  const topH = 114;
  const gapH = 10;
  const botH = 66;
  const totalH = topH + gapH + botH;
  const plotW = Math.max(80, width - padL - padR);

  const widthRef = useRef(width);
  widthRef.current = width;
  const lenRef = useRef(points.length);
  lenRef.current = points.length;

  const updateIdx = (locationX: number) => {
    const count = lenRef.current;
    if (count <= 1) return;
    const pw = Math.max(80, widthRef.current - padL - padR);
    const ratio = Math.max(0, Math.min(1, (locationX - padL) / pw));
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
          updateIdx(e.nativeEvent.locationX);
        },
        onPanResponderMove: (e) => updateIdx(e.nativeEvent.locationX),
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

  if (points.length === 0) {
    return (
      <View style={[styles.empty, { backgroundColor: colors.surfaceAlt }]}>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>暂无负荷历史数据</Text>
      </View>
    );
  }

  const inspectIdx = activeIndex ?? lastActualIdx;
  const cur = points[inspectIdx] ?? points[points.length - 1]!;
  const curRatio = cur.ctl > 0 ? cur.atl / cur.ctl : acwr ?? null;
  const ratioColor =
    curRatio == null ? colors.textMuted : curRatio > 1.3 ? colors.danger : curRatio > 1.15 ? colors.warning : colors.success;
  const tsbColor = cur.tsb >= 0 ? colors.success : cur.tsb >= -15 ? colors.warning : colors.danger;

  const ctlAtlVals = points.flatMap((p) => [p.ctl, p.atl]);
  const topBounds = niceIntBounds(Math.min(...ctlAtlVals), Math.max(...ctlAtlVals));
  const topSpan = topBounds.max - topBounds.min || 1;

  const tsbVals = points.map((p) => p.tsb);
  const tsbAbsMax = Math.max(15, Math.ceil(Math.max(...tsbVals.map((v) => Math.abs(v))) / 5) * 5);

  const xAt = (i: number) => (points.length <= 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW);
  const yTop = (v: number) => 10 + ((topBounds.max - v) / topSpan) * (topH - 18);
  const yBot = (v: number) => topH + gapH + 6 + ((tsbAbsMax - v) / (tsbAbsMax * 2)) * (botH - 24);
  const yZero = yBot(0);

  const actualPts = points.slice(0, lastActualIdx + 1);
  const projPts = points.slice(lastActualIdx);

  const toPath = (arr: readonly PmcPoint[], offset: number, key: "ctl" | "atl") =>
    arr.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(offset + i).toFixed(1)},${yTop(p[key]).toFixed(1)}`).join(" ");

  const barW = Math.max(3, Math.min(10, plotW / Math.max(1, points.length) - 2.5));
  const activeX = xAt(inspectIdx);
  const midIdx = Math.floor((points.length - 1) / 2);

  return (
    <View>
      <View style={styles.metaRow}>
        <Text style={[styles.dateText, { color: scrubbing ? colors.accent : colors.textMuted }]}>
          {cur.date.slice(5)}
          {cur.projected ? " · 计划推演" : ""}
        </Text>
        <Text style={[styles.ratioText, { color: ratioColor }]}>
          负荷比 {curRatio != null ? curRatio.toFixed(2) : "--"}
        </Text>
      </View>

      <View style={styles.scrubGrid}>
        <View style={styles.scrubCol}>
          <View style={styles.kRow}>
            <View style={[styles.dot, { backgroundColor: colors.accent }]} />
            <Text style={[styles.kLabel, { color: colors.textMuted }]}>体能</Text>
          </View>
          <Text style={[styles.vNum, { color: colors.textPrimary }]} numberOfLines={1}>
            {cur.ctl.toFixed(1)}
          </Text>
        </View>
        <View style={styles.scrubCol}>
          <View style={styles.kRow}>
            <View style={[styles.dot, { backgroundColor: colors.info }]} />
            <Text style={[styles.kLabel, { color: colors.textMuted }]}>疲劳</Text>
          </View>
          <Text style={[styles.vNum, { color: colors.textPrimary }]} numberOfLines={1}>
            {cur.atl.toFixed(1)}
          </Text>
        </View>
        <View style={styles.scrubCol}>
          <View style={styles.kRow}>
            <View style={[styles.dot, { backgroundColor: tsbColor }]} />
            <Text style={[styles.kLabel, { color: colors.textMuted }]}>状态</Text>
          </View>
          <Text style={[styles.vNum, { color: tsbColor }]} numberOfLines={1}>
            {cur.tsb > 0 ? `+${cur.tsb.toFixed(1)}` : cur.tsb.toFixed(1)}
          </Text>
        </View>
      </View>

      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...panResponder.panHandlers}>
        <Svg width={width} height={totalH}>
          {[topBounds.max, topBounds.mid, topBounds.min].map((t, i) => (
            <React.Fragment key={`t-${i}`}>
              <Line x1={padL} y1={yTop(t)} x2={width - padR} y2={yTop(t)} stroke={colors.border} strokeWidth={0.8} />
              <SvgText x={padL - 6} y={yTop(t) + 3.5} fontSize={10} fill={colors.textMuted} textAnchor="end">
                {t}
              </SvgText>
            </React.Fragment>
          ))}

          <Path d={toPath(actualPts, 0, "atl")} fill="none" stroke={colors.info} strokeWidth={1.6} strokeLinejoin="round" />
          <Path d={toPath(actualPts, 0, "ctl")} fill="none" stroke={colors.accent} strokeWidth={2} strokeLinejoin="round" />

          {projPts.length > 1 ? (
            <>
              <Path d={toPath(projPts, lastActualIdx, "atl")} fill="none" stroke={colors.info} strokeWidth={1.4} strokeDasharray="3 3" opacity={0.75} />
              <Path d={toPath(projPts, lastActualIdx, "ctl")} fill="none" stroke={colors.accent} strokeWidth={1.6} strokeDasharray="3 3" opacity={0.8} />
            </>
          ) : null}

          <Rect
            x={padL}
            y={yBot(Math.min(tsbAbsMax, 5))}
            width={plotW}
            height={Math.max(2, yBot(Math.max(-tsbAbsMax, -10)) - yBot(Math.min(tsbAbsMax, 5)))}
            fill={colors.successSoft}
            opacity={0.45}
          />
          <Line x1={padL} y1={yZero} x2={width - padR} y2={yZero} stroke={colors.borderStrong} strokeWidth={0.9} />
          <SvgText x={padL - 6} y={yZero + 3.5} fontSize={10} fill={colors.textMuted} textAnchor="end">
            0
          </SvgText>
          <SvgText x={padL - 6} y={yBot(-tsbAbsMax) + 3.5} fontSize={10} fill={colors.textMuted} textAnchor="end">
            {-tsbAbsMax}
          </SvgText>

          {points.map((p, i) => {
            const yv = yBot(p.tsb);
            const top = Math.min(yZero, yv);
            const h = Math.max(1.8, Math.abs(yv - yZero));
            const col = p.tsb >= 0 ? colors.success : p.tsb >= -15 ? colors.warning : colors.danger;
            const op = i === inspectIdx ? 1 : p.projected ? 0.35 : 0.65;
            return <Rect key={`b-${i}`} x={xAt(i) - barW / 2} y={top} width={barW} height={h} rx={1.5} fill={col} opacity={op} />;
          })}

          <Line
            x1={activeX}
            y1={8}
            x2={activeX}
            y2={totalH - 18}
            stroke={scrubbing ? colors.accent : colors.borderStrong}
            strokeDasharray={scrubbing ? undefined : "2 3"}
            strokeWidth={scrubbing ? 1.2 : 0.9}
          />
          <Circle cx={activeX} cy={yTop(cur.atl)} r={3.5} fill={colors.info} stroke={colors.bg} strokeWidth={1.4} />
          <Circle cx={activeX} cy={yTop(cur.ctl)} r={4} fill={colors.accent} stroke={colors.bg} strokeWidth={1.4} />

          <SvgText x={padL} y={totalH - 4} fontSize={10} fill={colors.textMuted} textAnchor="start">
            {points[0]?.date.slice(5)}
          </SvgText>
          <SvgText x={xAt(midIdx)} y={totalH - 4} fontSize={10} fill={colors.textMuted} textAnchor="middle">
            {points[midIdx]?.date.slice(5)}
          </SvgText>
          <SvgText x={width - padR} y={totalH - 4} fontSize={10} fill={colors.textMuted} textAnchor="end">
            {points[points.length - 1]?.date.slice(5)}
          </SvgText>
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { height: 180, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  metaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  dateText: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  ratioText: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  scrubGrid: { flexDirection: "row", gap: 8, marginBottom: 10 },
  scrubCol: { flex: 1, minWidth: 0 },
  kRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  kLabel: { fontSize: 11, fontWeight: "500" },
  vNum: { fontSize: 20, fontWeight: "700", marginTop: 2, letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
});
