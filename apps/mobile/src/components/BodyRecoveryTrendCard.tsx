import React, { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Panel } from "./UiPrimitives";
import { pickHrvValue } from "../core/readiness-attribution";
import type { WellnessEntry } from "../core/types";

interface Props {
  readonly entries: readonly WellnessEntry[];
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

function formatSleepHours(secs?: number | null): string {
  if (!secs || secs <= 0) return "--";
  const h = Math.floor(secs / 3600);
  const m = Math.round((secs % 3600) / 60);
  return `${h}小时${m}分`;
}

function buildPath(
  values: readonly (number | null)[],
  width: number,
  top: number,
  height: number,
): { path: string; coords: Array<{ x: number; y: number } | null> } {
  const valid = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (valid.length === 0) return { path: "", coords: values.map(() => null) };
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = Math.max(1e-3, max - min);
  const stepX = values.length > 1 ? width / (values.length - 1) : 0;
  let d = "";
  const coords: Array<{ x: number; y: number } | null> = [];
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      coords.push(null);
      return;
    }
    const x = i * stepX;
    const y = top + height - ((v - min) / span) * height;
    coords.push({ x, y });
    d += `${d ? " L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return { path: d, coords };
}

export function BodyRecoveryTrendCard({ entries, onScrubChange }: Props) {
  const { colors } = useTheme();
  const [chartWidth, setChartWidth] = useState(300);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const widthRef = useRef(300);
  const countRef = useRef(0);

  const series = useMemo(() => {
    const valid = entries.filter(
      (e) => pickHrvValue(e) != null || e.resting_hr != null || (e.sleep_secs ?? 0) > 0,
    );
    return valid.slice(-30);
  }, [entries]);

  countRef.current = series.length;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => countRef.current > 1,
      onMoveShouldSetPanResponder: (_evt, g) => countRef.current > 1 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: (evt) => {
        onScrubChange?.(true);
        const x = evt.nativeEvent.locationX;
        const idx = Math.max(0, Math.min(countRef.current - 1, Math.round((x / Math.max(1, widthRef.current)) * (countRef.current - 1))));
        setActiveIdx(idx);
      },
      onPanResponderMove: (evt) => {
        const x = evt.nativeEvent.locationX;
        const idx = Math.max(0, Math.min(countRef.current - 1, Math.round((x / Math.max(1, widthRef.current)) * (countRef.current - 1))));
        setActiveIdx(idx);
      },
      onPanResponderRelease: () => {
        onScrubChange?.(false);
        setActiveIdx(null);
      },
      onPanResponderTerminate: () => {
        onScrubChange?.(false);
        setActiveIdx(null);
      },
    }),
  ).current;

  if (series.length < 2) return null;

  const idx = activeIdx != null ? Math.min(series.length - 1, activeIdx) : series.length - 1;
  const cur = series[idx]!;
  const curHrv = pickHrvValue(cur);

  const hrvCurve = buildPath(series.map((e) => pickHrvValue(e)), chartWidth, 8, 32);
  const rhrCurve = buildPath(series.map((e) => e.resting_hr ?? null), chartWidth, 50, 30);
  const sleepCurve = buildPath(series.map((e) => (e.sleep_secs ? e.sleep_secs / 3600 : null)), chartWidth, 90, 30);
  const cursorX = series.length > 1 ? (idx / (series.length - 1)) * chartWidth : chartWidth;

  return (
    <Panel
      title="身体恢复同屏趋势"
      right={
        <Text style={[TYPO.caption, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>
          {cur.day.slice(5)} {activeIdx == null ? "· 最新" : "· 查数中"}
        </Text>
      }
    >
      <View style={styles.readoutRow}>
        <View style={[styles.readoutCell, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.readoutLbl, { color: colors.zone2 }]}>心率变异性</Text>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {curHrv != null ? `${Math.round(curHrv)} 毫秒` : "--"}
          </Text>
        </View>
        <View style={[styles.readoutCell, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.readoutLbl, { color: colors.zone4 }]}>静息心率</Text>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {cur.resting_hr != null ? `${Math.round(cur.resting_hr)} 次/分` : "--"}
          </Text>
        </View>
        <View style={[styles.readoutCell, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.readoutLbl, { color: colors.metricCtl }]}>睡眠时长</Text>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {formatSleepHours(cur.sleep_secs)}
          </Text>
        </View>
      </View>

      <View
        {...panResponder.panHandlers}
        onLayout={(e) => {
          const w = Math.max(160, Math.floor(e.nativeEvent.layout.width));
          widthRef.current = w;
          setChartWidth(w);
        }}
        style={styles.chartWrap}
      >
        <Svg width={chartWidth} height={130}>
          <Line x1={0} y1={45} x2={chartWidth} y2={45} stroke={colors.border} strokeWidth={0.75} strokeDasharray="3,3" />
          <Line x1={0} y1={85} x2={chartWidth} y2={85} stroke={colors.border} strokeWidth={0.75} strokeDasharray="3,3" />
          {hrvCurve.path ? <Path d={hrvCurve.path} fill="none" stroke={colors.zone2} strokeWidth={2} /> : null}
          {rhrCurve.path ? <Path d={rhrCurve.path} fill="none" stroke={colors.zone4} strokeWidth={2} /> : null}
          {sleepCurve.path ? <Path d={sleepCurve.path} fill="none" stroke={colors.metricCtl} strokeWidth={2} /> : null}
          <Line x1={cursorX} y1={4} x2={cursorX} y2={124} stroke={colors.textMuted} strokeWidth={1} strokeDasharray="2,2" />
          {hrvCurve.coords[idx] ? <Circle cx={hrvCurve.coords[idx]!.x} cy={hrvCurve.coords[idx]!.y} r={3.5} fill={colors.zone2} /> : null}
          {rhrCurve.coords[idx] ? <Circle cx={rhrCurve.coords[idx]!.x} cy={rhrCurve.coords[idx]!.y} r={3.5} fill={colors.zone4} /> : null}
          {sleepCurve.coords[idx] ? <Circle cx={sleepCurve.coords[idx]!.x} cy={sleepCurve.coords[idx]!.y} r={3.5} fill={colors.metricCtl} /> : null}
        </Svg>
        <View style={styles.axisRow}>
          <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted }]}>{series[0]?.day.slice(5)}</Text>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>左右拖动查数</Text>
          <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted }]}>{series[series.length - 1]?.day.slice(5)}</Text>
        </View>
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  readoutRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  readoutCell: { flex: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 7, gap: 2 },
  readoutLbl: { fontSize: 10, fontWeight: "700" },
  chartWrap: { marginTop: 10 },
  axisRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  tabular: { fontVariant: ["tabular-nums"] },
});
