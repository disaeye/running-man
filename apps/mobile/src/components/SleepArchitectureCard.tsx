import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { PressableScale } from "./motion/PressableScale";
import type { SleepStageSegment } from "../core/types";

export interface SleepNightItem {
  readonly date: string;
  readonly total_sleep_s?: number | null;
  readonly deep_sleep_s?: number | null;
  readonly rem_sleep_s?: number | null;
  readonly light_sleep_s?: number | null;
  readonly awake_sleep_s?: number | null;
  readonly sleep_score?: number | null;
  readonly avg_sleeping_hr?: number | null;
  readonly sleep_start?: string | null;
  readonly sleep_end?: string | null;
  readonly sleep_stages?: readonly SleepStageSegment[] | null;
  readonly sleep_source?: string | null;
}

type StageKey = "awake" | "rem" | "light" | "deep";

const STAGE_META: Record<StageKey, { label: string; shortLabel: string; color: string; row: number }> = {
  awake: { label: "清醒", shortLabel: "清醒", color: "#FB923C", row: 0 },
  rem: { label: "快速眼动", shortLabel: "眼动", color: "#2DD4BF", row: 1 },
  light: { label: "浅睡", shortLabel: "浅睡", color: "#60A5FA", row: 2 },
  deep: { label: "深睡", shortLabel: "深睡", color: "#818CF8", row: 3 },
};

const STAGE_ORDER: readonly StageKey[] = ["awake", "rem", "light", "deep"];
const LANE_H = 26;
const BAR_H = 14;
const CHART_H = LANE_H * 4;

function fmtDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return "--";
  const mins = Math.round(sec / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}分`;
  return `${h}小时${String(m).padStart(2, "0")}分`;
}

function fmtHoursCompact(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return "--";
  return `${(sec / 3600).toFixed(1)}时`;
}

function fmtClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function parseMs(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
}

export function SleepArchitectureCard({
  nights,
  todayIso,
  avgSleep7d,
  sleepDebt7d,
}: {
  readonly nights: readonly SleepNightItem[];
  readonly todayIso: string;
  readonly avgSleep7d: number | null;
  readonly sleepDebt7d: number | null;
}) {
  const { colors } = useTheme();
  const recent = useMemo(() => nights.slice(-6), [nights]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [plotWidth, setPlotWidth] = useState(260);

  useEffect(() => {
    if (recent.length === 0) return;
    if (!selectedDate || !recent.some((n) => n.date === selectedDate)) {
      setSelectedDate(recent[recent.length - 1].date);
    }
  }, [recent, selectedDate]);

  const selected = useMemo(
    () => recent.find((n) => n.date === selectedDate) ?? recent[recent.length - 1] ?? null,
    [recent, selectedDate],
  );

  const hasToday = nights.some((n) => n.date === todayIso);

  const hypnogram = useMemo(() => {
    if (!selected?.sleep_stages?.length) return null;
    const parsed = selected.sleep_stages
      .map((seg) => {
        const s = parseMs(seg.start);
        const e = parseMs(seg.end);
        const key = (seg.stage in STAGE_META ? seg.stage : "light") as StageKey;
        if (s == null || e == null || e <= s) return null;
        return { stage: key, startMs: s, endMs: e };
      })
      .filter((x): x is { stage: StageKey; startMs: number; endMs: number } => x != null)
      .sort((a, b) => a.startMs - b.startMs);

    if (parsed.length === 0) return null;
    const winStart = Math.min(parseMs(selected.sleep_start) ?? parsed[0].startMs, parsed[0].startMs);
    const winEnd = Math.max(
      parseMs(selected.sleep_end) ?? parsed[parsed.length - 1].endMs,
      parsed[parsed.length - 1].endMs,
    );
    const span = Math.max(60_000, winEnd - winStart);
    const ticks = [0, 1 / 3, 2 / 3, 1].map((r) => fmtClock(winStart + span * r));
    return { segments: parsed, winStart, winEnd, span, ticks };
  }, [selected]);

  if (!selected) return null;

  const deep = selected.deep_sleep_s ?? 0;
  const rem = selected.rem_sleep_s ?? 0;
  const light = selected.light_sleep_s ?? 0;
  const awake = selected.awake_sleep_s ?? 0;
  const stageSleepSum = deep + rem + light;
  const hasStages = stageSleepSum > 0 || awake > 0;
  const totalSec = selected.total_sleep_s ?? (stageSleepSum > 0 ? stageSleepSum : null);
  const bedTotal = Math.max(1, stageSleepSum + awake);
  const sleepDenom = Math.max(1, stageSleepSum > 0 ? stageSleepSum : (totalSec ?? 1));

  const deepPct = hasStages ? Math.round((deep / sleepDenom) * 100) : 0;
  const remPct = hasStages ? Math.round((rem / sleepDenom) * 100) : 0;
  const lightPct = hasStages ? Math.max(0, 100 - deepPct - remPct) : 0;
  const awakePct = awake > 0 ? Math.max(1, Math.round((awake / bedTotal) * 100)) : 0;
  const durPct = Math.min(100, Math.round(((totalSec ?? 0) / 28800) * 100));

  const startMs = parseMs(selected.sleep_start);
  const endMs = parseMs(selected.sleep_end);
  const clockWindow = startMs != null && endMs != null ? `${fmtClock(startMs)} – ${fmtClock(endMs)}` : null;

  const sourceLabel =
    selected.sleep_source === "health_connect"
      ? "健康连接"
      : selected.sleep_source === "intervals_icu"
        ? "训练同步"
        : null;

  const stageCards: Array<{ key: StageKey; sec: number; pct: number }> = [
    { key: "deep", sec: deep, pct: deepPct },
    { key: "rem", sec: rem, pct: remPct },
    { key: "light", sec: light, pct: lightPct },
    ...(awake > 0 ? [{ key: "awake" as StageKey, sec: awake, pct: awakePct }] : []),
  ];

  return (
    <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={[styles.rowBetween, { marginBottom: 12 }]}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>睡眠结构</Text>
        <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
          均睡 {fmtDuration(avgSleep7d)}
          {sleepDebt7d != null ? (sleepDebt7d < -600 ? ` · 近7天欠睡 ${Math.abs(sleepDebt7d / 3600).toFixed(1)}时` : sleepDebt7d > 600 ? ` · 盈余 +${(sleepDebt7d / 3600).toFixed(1)}时` : " · 睡眠充足") : ""}
        </Text>
      </View>

      {/* Flat editorial date strip for recent nights */}
      <View style={[styles.pillRow, { borderBottomColor: colors.border }]}>
        {recent.map((n) => {
          const active = n.date === selected.date;
          const nTotal = n.total_sleep_s ?? ((n.deep_sleep_s ?? 0) + (n.rem_sleep_s ?? 0) + (n.light_sleep_s ?? 0));
          return (
            <PressableScale
              scaleTo={0.96}
              key={n.date}
              onPress={() => setSelectedDate(n.date)}
              style={[
                styles.dateTab,
                { borderBottomColor: active ? colors.accent : "transparent" },
              ]}
            >
              <Text style={[styles.pillDate, { color: active ? colors.textPrimary : colors.textMuted }]} numberOfLines={1}>
                {n.date === todayIso ? "今日" : n.date.slice(5)}
              </Text>
              <Text style={[styles.pillVal, styles.tabular, { color: active ? colors.accent : colors.textMuted }]}>
                {fmtHoursCompact(nTotal)}
              </Text>
            </PressableScale>
          );
        })}
      </View>

      {/* Selected night hero header */}
      <View style={[styles.rowBetween, { marginTop: 12, marginBottom: 10, alignItems: "flex-end" }]}>
        <View>
          <Text style={[styles.heroDuration, styles.tabular, { color: colors.textPrimary }]}>
            {fmtDuration(totalSec)}
          </Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {clockWindow ? `入睡–醒来 ${clockWindow}` : `${selected.date} 夜间睡眠`}
            {sourceLabel ? ` · ${sourceLabel}` : ""}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          {selected.sleep_score != null ? (
            <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
              评分 {Math.round(selected.sleep_score)} 分
            </Text>
          ) : null}
          {selected.avg_sleeping_hr != null ? (
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              睡眠均心率 {Math.round(selected.avg_sleeping_hr)} 次/分
            </Text>
          ) : null}
        </View>
      </View>

      {/* Visualization: 4-lane stepped hypnogram > proportional stacked bar > 8h duration bar */}
      {hypnogram ? (
        <View style={styles.chartBox}>
          <View style={styles.hypnoRow}>
            <View style={styles.yAxis}>
              {STAGE_ORDER.map((k) => (
                <View key={k} style={styles.yLabelCell}>
                  <Text style={[styles.yLabel, { color: STAGE_META[k].color }]}>{STAGE_META[k].shortLabel}</Text>
                </View>
              ))}
            </View>
            <View
              style={styles.svgWrap}
              onLayout={(e) => {
                const w = Math.floor(e.nativeEvent.layout.width);
                if (w > 40) setPlotWidth(w);
              }}
            >
              <Svg width={plotWidth} height={CHART_H}>
                {STAGE_ORDER.map((k) => {
                  const yMid = STAGE_META[k].row * LANE_H + LANE_H / 2;
                  return (
                    <Line
                      key={`grid-${k}`}
                      x1={0}
                      y1={yMid}
                      x2={plotWidth}
                      y2={yMid}
                      stroke={colors.textMuted}
                      strokeOpacity={0.14}
                      strokeWidth={1}
                      strokeDasharray="3,3"
                    />
                  );
                })}
                {hypnogram.segments.map((seg, idx) => {
                  const meta = STAGE_META[seg.stage];
                  const x1 = ((seg.startMs - hypnogram.winStart) / hypnogram.span) * plotWidth;
                  const x2 = ((seg.endMs - hypnogram.winStart) / hypnogram.span) * plotWidth;
                  const w = Math.max(2, x2 - x1);
                  const y = meta.row * LANE_H + (LANE_H - BAR_H) / 2;
                  const next = hypnogram.segments[idx + 1];
                  const showConnector = next && next.startMs - seg.endMs <= 5 * 60_000 && next.stage !== seg.stage;
                  const yCurrMid = meta.row * LANE_H + LANE_H / 2;
                  const yNextMid = next ? STAGE_META[next.stage].row * LANE_H + LANE_H / 2 : yCurrMid;
                  return (
                    <React.Fragment key={`${seg.startMs}-${idx}`}>
                      <Rect x={x1} y={y} width={w} height={BAR_H} rx={3} fill={meta.color} />
                      {showConnector ? (
                        <Line
                          x1={x2}
                          y1={yCurrMid}
                          x2={x2}
                          y2={yNextMid}
                          stroke={colors.textMuted}
                          strokeOpacity={0.35}
                          strokeWidth={1}
                        />
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </Svg>
            </View>
          </View>
          <View style={styles.xAxisRow}>
            {hypnogram.ticks.map((t, i) => (
              <Text key={`${t}-${i}`} style={[styles.xTick, styles.tabular, { color: colors.textMuted }]}>
                {t}
              </Text>
            ))}
          </View>
        </View>
      ) : hasStages ? (
        <View style={[styles.fallbackBar, { backgroundColor: colors.surfaceAlt }]}>
          {deepPct > 0 ? <View style={{ width: `${deepPct}%`, backgroundColor: STAGE_META.deep.color }} /> : null}
          {remPct > 0 ? <View style={{ width: `${remPct}%`, backgroundColor: STAGE_META.rem.color }} /> : null}
          {lightPct > 0 ? <View style={{ width: `${lightPct}%`, backgroundColor: STAGE_META.light.color }} /> : null}
        </View>
      ) : (
        <View>
          <View style={[styles.fallbackBar, { backgroundColor: colors.surfaceAlt }]}>
            <View style={{ width: `${durPct}%`, backgroundColor: STAGE_META.light.color }} />
          </View>
          <View style={styles.xAxisSimple}>
            <Text style={[styles.xTick, { color: colors.textMuted }]}>0小时</Text>
            <Text style={[styles.xTick, { color: colors.textMuted }]}>4小时</Text>
            <Text style={[styles.xTick, { color: colors.textMuted }]}>7小时目标</Text>
            <Text style={[styles.xTick, { color: colors.textMuted }]}>8小时</Text>
          </View>
        </View>
      )}

      {/* 2x2 wrapped stage grid (prevents horizontal squishing on narrow Android screens) */}
      {hasStages ? (
        <View style={styles.stageRow}>
          {stageCards.map((item) => {
            const meta = STAGE_META[item.key];
            return (
              <View key={item.key} style={[styles.stageItem, { backgroundColor: colors.surfaceAlt }]}>
                <View style={styles.stageCellHeader}>
                  <View style={[styles.dot, { backgroundColor: meta.color }]} />
                  <Text style={[styles.stageName, { color: colors.textSecondary }]} numberOfLines={1}>
                    {meta.label}
                  </Text>
                </View>
                <View style={styles.stageValRow}>
                  <Text style={[styles.stageVal, styles.tabular, { color: colors.textPrimary }]} numberOfLines={1}>
                    {fmtDuration(item.sec)}
                  </Text>
                  <Text style={[styles.stagePct, styles.tabular, { color: colors.textMuted }]}>
                    {item.sec > 0 ? `${item.pct}%` : "--"}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {!hasToday ? (
        <Text style={[styles.caption, { color: colors.textMuted, marginTop: 10 }]}>
          今日睡眠待同步，以上展示最近已入库夜晚
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  caption: { fontSize: 11, marginTop: 2, fontVariant: ["tabular-nums"], includeFontPadding: false },
  section: { borderRadius: 16, borderWidth: 1, padding: 16 },
  sectionTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  pillRow: { flexDirection: "row", backgroundColor: "transparent" },
  dateTab: {
    flex: 1,
    paddingVertical: 6,
    paddingBottom: 8,
    borderBottomWidth: 2,
    alignItems: "center",
    gap: 2,
  },
  pillDate: { fontSize: 11, fontWeight: "600", includeFontPadding: false },
  pillVal: { fontSize: 10, includeFontPadding: false },
  heroDuration: { fontSize: 28, lineHeight: 32, fontWeight: "700", letterSpacing: -0.8, includeFontPadding: false },
  chartBox: { paddingVertical: 8 },
  hypnoRow: { flexDirection: "row", alignItems: "center" },
  yAxis: { width: 32, height: CHART_H, justifyContent: "space-between" },
  yLabelCell: { height: LANE_H, justifyContent: "center" },
  yLabel: { fontSize: 11, fontWeight: "600", includeFontPadding: false },
  svgWrap: { flex: 1, height: CHART_H },
  xAxisRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingLeft: 32,
    marginTop: 6,
  },
  xAxisSimple: { flexDirection: "row", justifyContent: "space-between", marginTop: 5 },
  xTick: { fontSize: 10, includeFontPadding: false },
  fallbackBar: { height: 10, borderRadius: 5, flexDirection: "row", overflow: "hidden", gap: 2 },
  stageRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  stageItem: { width: "48%", flexGrow: 1, minWidth: 132, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, gap: 4 },
  stageCellHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  stageValRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  stageName: { fontSize: 11, fontWeight: "500", includeFontPadding: false },
  stagePct: { fontSize: 11, includeFontPadding: false },
  stageVal: { fontSize: 15, fontWeight: "700", includeFontPadding: false },
});
