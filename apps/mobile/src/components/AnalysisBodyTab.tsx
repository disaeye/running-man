import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SparkChart } from "./SparkChart";
import { PersonalCorridorCard } from "./PersonalCorridorCard";
import { SleepArchitectureCard, type SleepNightItem } from "./SleepArchitectureCard";
import { fetchWithCache } from "../services/api-client";
import { normalizeActivity } from "../core/api-normalize";
import { computeHrvCorridor, computeRollingHrv7d, pickHrvValue } from "../core/readiness-attribution";
import type { ActivitySummary, HomeSummary } from "../core/types";

interface SleepAnalysisRes {
  readonly aggregates?: {
    readonly avg_total_sleep_7d?: number | null;
    readonly sleep_debt_7d?: number | null;
    readonly consistency_score?: number | null;
  };
  readonly nights?: readonly SleepNightItem[];
}

const SLEEP_TARGET_SECS = 7 * 3600;

function hasSleepData(n: SleepNightItem): boolean {
  return (
    (n.total_sleep_s ?? 0) > 0 ||
    (n.deep_sleep_s ?? 0) > 0 ||
    (n.rem_sleep_s ?? 0) > 0 ||
    (n.light_sleep_s ?? 0) > 0
  );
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
      { onUpdate: (fresh) => setSleep(fresh ?? null) },
    )
      .then((res) => setSleep(res.data ?? null))
      .catch(() => setSleep(null));
    void fetchWithCache<ActivitySummary[]>(
      `body_acts_${rangeDays}_${toIso}`,
      `/activities?from=${fromIso}&to=${toIso}`,
      { onUpdate: (fresh) => setRecentActs(Array.isArray(fresh) ? fresh.map(normalizeActivity) : []) },
    )
      .then((res) => setRecentActs(Array.isArray(res.data) ? res.data.map(normalizeActivity) : []))
      .catch(() => setRecentActs([]));
  }, [fromIso, toIso, rangeDays, revision]);

  const wellnessSlice = useMemo(() => {
    const all = summary?.wellness_90d ?? [];
    const ranged = all.filter((w) => w.day >= fromIso && w.day <= toIso);
    return ranged.length > 0 ? ranged : all.slice(-rangeDays);
  }, [summary?.wellness_90d, fromIso, toIso, rangeDays]);

  const mergedNights = useMemo<SleepNightItem[]>(() => {
    const byDate = new Map<string, SleepNightItem>();
    for (const n of sleep?.nights ?? []) {
      if (n.date && hasSleepData(n)) byDate.set(n.date, n);
    }
    for (const w of wellnessSlice) {
      if (!w.day) continue;
      const fromSummary: SleepNightItem = {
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

  const hrvDaily = useMemo(() => wellnessSlice.map(pickHrvValue), [wellnessSlice]);
  const hrvMA7 = useMemo(() => computeRollingHrv7d(wellnessSlice), [wellnessSlice]);
  const hrvCorridor = useMemo(
    () => summary?.coach_context?.readiness?.hrv_trend ?? computeHrvCorridor(summary?.wellness_90d ?? [], toIso),
    [summary?.coach_context?.readiness?.hrv_trend, summary?.wellness_90d, toIso],
  );
  const hasHrv = hrvDaily.some((v) => v != null);
  const rhrDaily = useMemo(() => wellnessSlice.map((w) => w.resting_hr ?? null), [wellnessSlice]);
  const hasRhr = rhrDaily.some((v) => v != null && v > 0);
  const latestRhr = useMemo(() => {
    for (let i = rhrDaily.length - 1; i >= 0; i -= 1) {
      if (rhrDaily[i] != null && rhrDaily[i]! > 0) return Math.round(rhrDaily[i]!);
    }
    return null;
  }, [rhrDaily]);

  const weightPoints = wellnessSlice.filter((w) => w.weight_kg != null);
  const latestWeight = weightPoints[weightPoints.length - 1]?.weight_kg ?? summary?.profile?.weight_kg ?? null;
  const hasWearable = mergedNights.length > 0 || hasHrv || hasRhr;

  const hrvStatusMeta = useMemo(() => {
    const st = hrvCorridor?.status;
    if (st === "below") return { text: "低于正常带", color: colors.danger };
    if (st === "above") return { text: "高于正常带", color: colors.info };
    if (st === "balanced") return { text: "正常带内", color: colors.success };
    return { text: "基线建立中", color: colors.textMuted };
  }, [hrvCorridor?.status, colors]);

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

      {!hasWearable ? (
        <Card>
          <View style={[styles.rowBetween, { marginBottom: 8 }]}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
              {rpeStats ? "主观体感恢复" : "暂未同步穿戴数据"}
            </Text>
            {rpeStats ? <Text style={[TYPO.sm, { color: colors.textMuted }]}>跑后打分</Text> : null}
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
                <Text style={[styles.caption, { color: colors.textMuted }]}>整体状态</Text>
              </View>
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Text style={[styles.bigVal, { color: colors.textPrimary }]}>
                  {rpeStats.count}<Text style={[styles.unit, { color: colors.textMuted }]}> 次</Text>
                </Text>
                <Text style={[styles.caption, { color: colors.textMuted }]}>已记录课次</Text>
              </View>
            </View>
          ) : null}
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: rpeStats ? 12 : 0, lineHeight: 18 }]}>
            连接手表同步睡眠、心率变异或静息心率后，这里会呈现每晚睡眠结构与 60 天个人正常带。
          </Text>
        </Card>
      ) : (
        <>
          {mergedNights.length > 0 ? (
            <SleepArchitectureCard
              nights={mergedNights}
              todayIso={toIso}
              avgSleep7d={sleepAgg.avg_total_sleep_7d}
              sleepDebt7d={sleepAgg.sleep_debt_7d}
            />
          ) : null}

          {hasHrv ? (
            <View style={[styles.section, { borderTopColor: colors.border }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>心率变异趋势（7日均线）</Text>
                <View style={styles.valInline}>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {hrvCorridor?.avg_7d != null ? Math.round(hrvCorridor.avg_7d) : "--"}
                    <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "400" }}> 毫秒</Text>
                  </Text>
                  <Text style={[styles.statusTxt, { color: hrvStatusMeta.color }]}>{hrvStatusMeta.text}</Text>
                </View>
              </View>
              <Text style={[styles.caption, { color: colors.textMuted, marginBottom: 10 }]}>
                {hrvCorridor?.band_low != null && hrvCorridor?.band_high != null
                  ? `60日个人正常带 ${Math.round(hrvCorridor.band_low)}–${Math.round(hrvCorridor.band_high)} 毫秒 · 7日均线反映真实疲劳趋势`
                  : "积累满 10 天穿戴数据后自动生成 60 日个人正常带"}
              </Text>
              <SparkChart
                onScrubChange={onScrubChange}
                height={152}
                unit=" 毫秒"
                minSpan={10}
                labels={wellnessSlice.map((w) => w.day.slice(5))}
                referenceBand={
                  hrvCorridor?.band_low != null && hrvCorridor?.band_high != null
                    ? { min: hrvCorridor.band_low, max: hrvCorridor.band_high, color: colors.successSoft, label: "60日正常带" }
                    : undefined
                }
                series={[
                  { name: "7日均线", color: colors.success, values: hrvMA7 },
                  { name: "当日实测", color: colors.textMuted, values: hrvDaily, scatterOnly: true },
                ]}
              />
            </View>
          ) : null}

          {hasRhr ? (
            <View style={[styles.section, { borderTopColor: colors.border }]}>
              <View style={[styles.rowBetween, { marginBottom: 8 }]}>
                <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>静息心率</Text>
                <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                  {latestRhr != null ? latestRhr : "--"}
                  <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "400" }}> 次/分</Text>
                </Text>
              </View>
              <SparkChart
                onScrubChange={onScrubChange}
                height={128}
                unit=" 次/分"
                minSpan={6}
                labels={wellnessSlice.map((w) => w.day.slice(5))}
                series={[{ name: "静息心率", color: colors.info, values: rhrDaily }]}
              />
            </View>
          ) : null}
        </>
      )}

      {weightPoints.length >= 2 ? (
        <View style={[styles.section, { borderTopColor: colors.border }]}>
          <View style={[styles.rowBetween, { marginBottom: 8 }]}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>体重趋势（7日均线）</Text>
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
        </View>
      ) : latestWeight != null ? (
        <View style={[styles.section, { borderTopColor: colors.border }]}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>当前体重</Text>
              <Text style={[styles.caption, { color: colors.textMuted }]}>再记录 1 次即可绘制趋势线</Text>
            </View>
            <Text style={[styles.bigVal, { color: colors.textPrimary }]}>
              {latestWeight.toFixed(1)}<Text style={[styles.unit, { color: colors.textMuted }]}> 公斤</Text>
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 20 },
  section: { paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  valInline: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  statusTxt: { fontSize: 11, fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  rpeRow: { flexDirection: "row", gap: 8, paddingTop: 4 },
  bigVal: { fontSize: 19, lineHeight: 23, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  unit: { fontSize: 11, fontWeight: "400" },
  caption: { fontSize: 11, marginTop: 2, fontVariant: ["tabular-nums"], includeFontPadding: false },
});
