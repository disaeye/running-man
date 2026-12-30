import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SparkChart } from "./SparkChart";
import { PersonalCorridorCard } from "./PersonalCorridorCard";
import { fetchWithCache } from "../services/api-client";
import { normalizeActivity } from "../core/api-normalize";
import type { ActivitySummary, HomeSummary, SleepStageSegment } from "../core/types";

interface SleepNight {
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

interface SleepAnalysisRes {
  readonly aggregates?: {
    readonly avg_total_sleep_7d?: number | null;
    readonly sleep_debt_7d?: number | null;
    readonly consistency_score?: number | null;
  };
  readonly nights?: readonly SleepNight[];
}

const SLEEP_TARGET_SECS = 7 * 3600;

function hasSleepData(n: SleepNight): boolean {
  return (
    (n.total_sleep_s ?? 0) > 0 ||
    (n.deep_sleep_s ?? 0) > 0 ||
    (n.rem_sleep_s ?? 0) > 0 ||
    (n.light_sleep_s ?? 0) > 0
  );
}

function fmtClockRange(startIso?: string | null, endIso?: string | null): string | null {
  if (!startIso || !endIso) return null;
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  const fmt = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${fmt(s)}–${fmt(e)}`;
}

function fmtSleepShort(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return "--";
  const mins = Math.round(sec / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}小时${String(m).padStart(2, "0")}分`;
}

export function AnalysisBodyTab({
  summary,
  rangeDays,
  fromIso,
  toIso,
  onScrubChange,
}: {
  readonly summary: HomeSummary | null;
  readonly rangeDays: 14 | 28 | 90;
  readonly fromIso: string;
  readonly toIso: string;
  readonly onScrubChange: (scrubbing: boolean) => void;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [sleep, setSleep] = useState<SleepAnalysisRes | null>(null);
  const [recentActs, setRecentActs] = useState<ActivitySummary[]>([]);

  useEffect(() => {
    void fetchWithCache<SleepAnalysisRes>(
      `sleep_${rangeDays}_${toIso}`,
      `/wellness/sleep?from=${fromIso}&to=${toIso}`,
    )
      .then((res) => setSleep(res.data ?? null))
      .catch(() => setSleep(null));
    void fetchWithCache<ActivitySummary[]>(
      `body_acts_${rangeDays}_${toIso}`,
      `/activities?from=${fromIso}&to=${toIso}`,
    )
      .then((res) => setRecentActs(Array.isArray(res.data) ? res.data.map(normalizeActivity) : []))
      .catch(() => setRecentActs([]));
  }, [fromIso, toIso, rangeDays, revision]);

  const wellnessSlice = useMemo(() => {
    const all = summary?.wellness_90d ?? [];
    const ranged = all.filter((w) => w.day >= fromIso && w.day <= toIso);
    return ranged.length > 0 ? ranged : all.slice(-rangeDays);
  }, [summary?.wellness_90d, fromIso, toIso, rangeDays]);

  const mergedNights = useMemo<SleepNight[]>(() => {
    const byDate = new Map<string, SleepNight>();
    for (const n of sleep?.nights ?? []) {
      if (n.date && hasSleepData(n)) byDate.set(n.date, n);
    }
    for (const w of wellnessSlice) {
      if (!w.day) continue;
      const fromSummary: SleepNight = {
        date: w.day,
        total_sleep_s: w.sleep_secs,
        deep_sleep_s: w.deep_sleep_s,
        rem_sleep_s: w.rem_sleep_s,
        light_sleep_s: w.light_sleep_s,
        awake_sleep_s: w.awake_sleep_s,
        sleep_score: w.sleep_score,
        avg_sleeping_hr: w.avg_sleeping_hr,
        sleep_start: w.sleep_start,
        sleep_end: w.sleep_end,
        sleep_stages: w.sleep_stages,
        sleep_source: w.sleep_source,
      };
      if (!hasSleepData(fromSummary)) continue;
      const existing = byDate.get(w.day);
      byDate.set(w.day, {
        date: w.day,
        total_sleep_s: fromSummary.total_sleep_s ?? existing?.total_sleep_s ?? null,
        deep_sleep_s: fromSummary.deep_sleep_s ?? existing?.deep_sleep_s ?? null,
        rem_sleep_s: fromSummary.rem_sleep_s ?? existing?.rem_sleep_s ?? null,
        light_sleep_s: fromSummary.light_sleep_s ?? existing?.light_sleep_s ?? null,
        awake_sleep_s: fromSummary.awake_sleep_s ?? existing?.awake_sleep_s ?? null,
        sleep_score: fromSummary.sleep_score ?? existing?.sleep_score ?? null,
        avg_sleeping_hr: fromSummary.avg_sleeping_hr ?? existing?.avg_sleeping_hr ?? null,
        sleep_start: fromSummary.sleep_start ?? existing?.sleep_start ?? null,
        sleep_end: fromSummary.sleep_end ?? existing?.sleep_end ?? null,
        sleep_stages: fromSummary.sleep_stages?.length ? fromSummary.sleep_stages : existing?.sleep_stages ?? null,
        sleep_source: fromSummary.sleep_source ?? existing?.sleep_source ?? null,
      });
    }
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [sleep?.nights, wellnessSlice]);

  const sleepAgg = useMemo(() => {
    const valid = mergedNights
      .map((n) => n.total_sleep_s)
      .filter((v): v is number => v != null && Number.isFinite(v) && v > 0)
      .slice(-7);
    if (valid.length === 0) {
      return {
        avg_total_sleep_7d: sleep?.aggregates?.avg_total_sleep_7d ?? null,
        sleep_debt_7d: sleep?.aggregates?.sleep_debt_7d ?? null,
      };
    }
    const avg = Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
    const debt = Math.round(valid.reduce((a, b) => a + (b - SLEEP_TARGET_SECS), 0));
    return { avg_total_sleep_7d: avg, sleep_debt_7d: debt };
  }, [mergedNights, sleep?.aggregates]);

  const hasHrvOrRhr = wellnessSlice.some((w) => w.hrv != null || w.hrv_sdnn != null || w.resting_hr != null);
  const weightPoints = wellnessSlice.filter((w) => w.weight_kg != null);
  const latestWeight = weightPoints[weightPoints.length - 1]?.weight_kg ?? summary?.profile?.weight_kg ?? null;
  const recentNights = mergedNights.slice(-5);
  const hasTodaySleep = mergedNights.some((n) => n.date === toIso);
  const hasWearable = recentNights.length > 0 || hasHrvOrRhr;

  const rpeStats = useMemo(() => {
    const rated = recentActs.filter((a) => a.rpe != null && a.rpe > 0);
    if (rated.length === 0) return null;
    const avg = rated.reduce((s, a) => s + (a.rpe ?? 0), 0) / rated.length;
    const label = avg <= 5 ? "轻松" : avg <= 7 ? "适中" : "偏累";
    return { avg: avg.toFixed(1), count: rated.length, label };
  }, [recentActs]);

  const weightMA = useMemo(() => {
    return wellnessSlice.map((_, i) => {
      const slice = wellnessSlice.slice(Math.max(0, i - 6), i + 1).map((x) => x.weight_kg).filter((v): v is number => v != null);
      if (!slice.length) return null;
      return slice.reduce((a, b) => a + b, 0) / slice.length;
    });
  }, [wellnessSlice]);

  const avgSteps = useMemo(() => {
    const valid = wellnessSlice.map((w) => w.steps).filter((s): s is number => s != null && s > 0);
    if (!valid.length) return null;
    return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
  }, [wellnessSlice]);

  return (
    <View style={styles.stack}>
      <PersonalCorridorCard todayIso={toIso} readinessScore={summary?.coach_context?.readiness?.score} />

      {/* When no wearable data at all, collapse 3 empty cards into 1 real RPE recovery card or single sync card */}
      {!hasWearable ? (
        <Card>
          <View style={[styles.rowBetween, { marginBottom: 8 }]}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
              {rpeStats ? "主观体感恢复" : "暂未检测到穿戴生理数据"}
            </Text>
            {rpeStats ? <Text style={[TYPO.sm, { color: colors.textMuted }]}>来自跑后记录</Text> : null}
          </View>
          {rpeStats ? (
            <View style={styles.rpeRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.bigVal, { color: colors.textPrimary }]}>
                  {rpeStats.avg}<Text style={[styles.unit, { color: colors.textMuted }]}> /10</Text>
                </Text>
                <Text style={[styles.caption, { color: colors.textMuted }]}>近 {rangeDays} 天均体感</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.bigVal, { color: colors.textPrimary }]}>{rpeStats.label}</Text>
                <Text style={[styles.caption, { color: colors.textMuted }]}>体感负荷</Text>
              </View>
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Text style={[styles.bigVal, { color: colors.textPrimary }]}>
                  {rpeStats.count}<Text style={[styles.unit, { color: colors.textMuted }]}> 次</Text>
                </Text>
                <Text style={[styles.caption, { color: colors.textMuted }]}>已打分课次</Text>
              </View>
            </View>
          ) : null}
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: rpeStats ? 12 : 0, lineHeight: 18 }]}>
            同步手表睡眠、心率变异或静息心率后，这里将自动展开每晚睡眠结构与 90 天个人基线走廊。
          </Text>
        </Card>
      ) : (
        <>
          {recentNights.length > 0 ? (
            <Card>
              <View style={[styles.rowBetween, { marginBottom: 12 }]}>
                <Text style={[TYPO.heading, { color: colors.textPrimary }]}>睡眠结构</Text>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
                  均睡 {fmtSleepShort(sleepAgg.avg_total_sleep_7d)}
                  {sleepAgg.sleep_debt_7d != null ? ` · 债 ${(sleepAgg.sleep_debt_7d / 3600).toFixed(1)}时` : ""}
                </Text>
              </View>
              <View style={{ gap: 10 }}>
                {recentNights.map((n) => {
                  const deep = n.deep_sleep_s ?? 0;
                  const rem = n.rem_sleep_s ?? 0;
                  const light = n.light_sleep_s ?? 0;
                  const hasStages = deep > 0 || rem > 0 || light > 0;
                  const stageSum = deep + rem + light;
                  const totalSec = n.total_sleep_s ?? (stageSum > 0 ? stageSum : null);
                  const denom = Math.max(1, hasStages && stageSum > 0 ? stageSum : (totalSec ?? 0));
                  const deepPct = hasStages ? Math.round((deep / denom) * 100) : 0;
                  const remPct = hasStages ? Math.round((rem / denom) * 100) : 0;
                  const lightPct = hasStages ? Math.max(0, 100 - deepPct - remPct) : 0;
                  const durPct = Math.min(100, Math.round(((totalSec ?? 0) / 28800) * 100));
                  const timeline = n.sleep_stages && n.sleep_stages.length > 0 ? n.sleep_stages : null;
                  const clockRange = fmtClockRange(n.sleep_start, n.sleep_end);
                  return (
                    <View key={n.date}>
                      <View style={styles.rowBetween}>
                        <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]} numberOfLines={1}>
                          {n.date.slice(5)}{n.date === toIso ? " · 今" : ""}{clockRange ? ` · ${clockRange}` : ""}
                        </Text>
                        <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                          {fmtSleepShort(totalSec)}
                          {n.sleep_score != null ? <Text style={{ color: colors.textMuted, fontWeight: "400" }}> · {Math.round(n.sleep_score)} 分</Text> : null}
                          {n.avg_sleeping_hr != null ? <Text style={{ color: colors.textMuted, fontWeight: "400" }}> · 睡心 {Math.round(n.avg_sleeping_hr)}</Text> : null}
                        </Text>
                      </View>
                      <View style={[styles.stackBar, { backgroundColor: colors.surfaceAlt, gap: timeline ? 0 : 1 }]}>
                        {timeline ? (
                          timeline.map((seg, sIdx) => {
                            const bg =
                              seg.stage === "deep"
                                ? "#818CF8"
                                : seg.stage === "rem"
                                  ? colors.info
                                  : seg.stage === "awake"
                                    ? colors.warning
                                    : "#333842";
                            return <View key={sIdx} style={{ flex: Math.max(1, seg.duration_s), backgroundColor: bg }} />;
                          })
                        ) : hasStages ? (
                          <>
                            {deepPct > 0 ? <View style={{ width: `${deepPct}%`, backgroundColor: "#818CF8" }} /> : null}
                            {remPct > 0 ? <View style={{ width: `${remPct}%`, backgroundColor: colors.info }} /> : null}
                            {lightPct > 0 ? <View style={{ width: `${lightPct}%`, backgroundColor: "#333842" }} /> : null}
                          </>
                        ) : (
                          <View style={{ width: `${durPct}%`, backgroundColor: colors.info }} />
                        )}
                      </View>
                    </View>
                  );
                })}
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {recentNights.some((n) => (n.sleep_stages?.length ?? 0) > 0)
                    ? "时序睡眠图：紫 深睡 · 蓝 快速眼动 · 灰 浅睡 · 橙 清醒"
                    : recentNights.some((n) => (n.deep_sleep_s ?? 0) > 0 || (n.rem_sleep_s ?? 0) > 0 || (n.light_sleep_s ?? 0) > 0)
                      ? "紫 深睡 · 蓝 快速眼动 · 灰 浅睡"
                    : "蓝色条为当日睡眠时长（对比 8 小时参考线）"}
                  {!hasTodaySleep ? " · 今日睡眠待同步" : ""}
                </Text>
              </View>
            </Card>
          ) : null}

          {hasHrvOrRhr ? (
            <Card>
              <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 8 }]}>心率变异与静息心率</Text>
              <SparkChart
                onScrubChange={onScrubChange}
                height={150}
                labels={wellnessSlice.map((w) => w.day.slice(5))}
                series={[
                  { name: "心率变异", color: colors.success, values: wellnessSlice.map((w) => w.hrv ?? w.hrv_sdnn) },
                  { name: "静息心率", color: colors.info, values: wellnessSlice.map((w) => w.resting_hr) },
                ]}
              />
            </Card>
          ) : null}
        </>
      )}

      {/* Weight slot: >= 2 points -> 7d MA chart; 1 point / profile weight -> compact 1-row card; 0 -> hidden */}
      {weightPoints.length >= 2 ? (
        <Card>
          <View style={[styles.rowBetween, { marginBottom: 6 }]}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>体重趋势（7日均线）</Text>
            <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
              {latestWeight != null ? latestWeight.toFixed(1) : "--"}
              <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "400" }}> 公斤</Text>
            </Text>
          </View>
          <SparkChart
            onScrubChange={onScrubChange}
            height={145}
            minSpan={4}
            labels={wellnessSlice.map((w) => w.day.slice(5))}
            series={[
              { name: "7日均线", color: colors.accent, values: weightMA },
              { name: "当日实测", color: colors.textMuted, values: wellnessSlice.map((w) => w.weight_kg), scatterOnly: true },
            ]}
          />
          {avgSteps ? (
            <Text style={[styles.caption, { color: colors.textMuted, marginTop: 8 }]}>
              近 {rangeDays} 天日均步数 {avgSteps.toLocaleString()} 步
            </Text>
          ) : null}
        </Card>
      ) : latestWeight != null ? (
        <Card style={{ paddingVertical: 13 }}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>当前体重</Text>
              <Text style={[styles.caption, { color: colors.textMuted }]}>记录第 2 次后自动生成 7 日均线</Text>
            </View>
            <Text style={[styles.bigVal, { color: colors.textPrimary }]}>
              {latestWeight.toFixed(1)}<Text style={[styles.unit, { color: colors.textMuted }]}> 公斤</Text>
            </Text>
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  rpeRow: { flexDirection: "row", gap: 8, paddingTop: 4 },
  bigVal: { fontSize: 18, lineHeight: 22, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  unit: { fontSize: 11, fontWeight: "400" },
  stackBar: { height: 7, borderRadius: 4, flexDirection: "row", overflow: "hidden", marginTop: 5, gap: 1 },
  caption: { fontSize: 11, marginTop: 2, fontVariant: ["tabular-nums"], includeFontPadding: false },
});
