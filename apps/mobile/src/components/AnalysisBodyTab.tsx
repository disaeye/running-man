import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Panel } from "./UiPrimitives";
import { SparkChart } from "./SparkChart";
import { PersonalCorridorCard } from "./PersonalCorridorCard";
import { BodyRecoveryTrendCard } from "./BodyRecoveryTrendCard";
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

  const hasWearable = mergedNights.length > 0 || hasHrv || hasRhr;

  return (
    <View style={styles.stack}>
      <BodyRecoveryTrendCard entries={wellnessSlice} onScrubChange={onScrubChange} />
      <PersonalCorridorCard todayIso={toIso} readinessScore={summary?.coach_context?.readiness?.score} />

      {!hasWearable ? (
        <Panel title={rpeStats ? "主观体感恢复" : "暂未同步穿戴数据"}>
          {rpeStats ? (
            <View style={styles.rpeRow}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPO.metric, { color: colors.textPrimary }]}>
                  {rpeStats.avg}
                  <Text style={[TYPO.caption, { color: colors.textMuted }]}> /10</Text>
                </Text>
                <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 3 }]}>近 {rangeDays} 天均体感</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[TYPO.metric, { color: colors.textPrimary }]}>{rpeStats.label}</Text>
                <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 3 }]}>整体状态</Text>
              </View>
            </View>
          ) : null}
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: rpeStats ? 12 : 0 }]}>
            连接手表同步睡眠、心率变异或静息心率后，这里会呈现每晚睡眠结构与 60 天个人正常带。
          </Text>
        </Panel>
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
            <Panel
              title="心率变异趋势"
              subtitle={hrvCorridor?.band_low != null && hrvCorridor?.band_high != null ? `60日正常带 ${Math.round(hrvCorridor.band_low)}–${Math.round(hrvCorridor.band_high)} 毫秒` : "基线建立中"}
              right={
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {hrvCorridor?.avg_7d != null ? Math.round(hrvCorridor.avg_7d) : "未记录"} 毫秒
                  </Text>
                  <Text style={[TYPO.label, { color: hrvStatusMeta.color, marginTop: 2 }]}>{hrvStatusMeta.text}</Text>
                </View>
              }
            >
              <SparkChart
                onScrubChange={onScrubChange}
                height={150}
                unit=" 毫秒"
                minSpan={10}
                labels={wellnessSlice.map((w) => w.day.slice(5))}
                referenceBand={
                  hrvCorridor?.band_low != null && hrvCorridor?.band_high != null
                    ? { min: hrvCorridor.band_low, max: hrvCorridor.band_high, color: colors.successSoft, label: "60日个人正常带" }
                    : undefined
                }
                series={[
                  { name: "7日均线", color: colors.success, values: hrvMA7 },
                  { name: "当日实测", color: colors.textMuted, values: hrvDaily, scatterOnly: true },
                ]}
              />
            </Panel>
          ) : null}

          {hasRhr ? (
            <Panel
              title="静息心率"
              right={
                <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "700" }]}>
                  {latestRhr != null ? latestRhr : "未记录"}
                  <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> 次/分</Text>
                </Text>
              }
            >
              <SparkChart
                onScrubChange={onScrubChange}
                height={126}
                unit=" 次/分"
                minSpan={6}
                labels={wellnessSlice.map((w) => w.day.slice(5))}
                series={[{ name: "静息心率", color: colors.info, values: rhrDaily }]}
              />
            </Panel>
          ) : null}
        </>
      )}

      {weightPoints.length >= 2 ? (
        <Panel
          title="体重趋势"
          right={
            <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "700" }]}>
              {latestWeight != null ? latestWeight.toFixed(1) : "未记录"}
              <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> 公斤</Text>
            </Text>
          }
        >
          <SparkChart
            onScrubChange={onScrubChange}
            height={140}
            minSpan={4}
            labels={wellnessSlice.map((w) => w.day.slice(5))}
            series={[
              { name: "7日均线", color: colors.accent, values: weightMA },
              { name: "当日实测", color: colors.textMuted, values: wellnessSlice.map((w) => w.weight_kg), scatterOnly: true },
            ]}
          />
          {avgSteps ? (
            <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 8 }]}>近 {rangeDays} 天日均步数 {avgSteps.toLocaleString()} 步</Text>
          ) : null}
        </Panel>
      ) : latestWeight != null ? (
        <Panel title="当前体重">
          <View style={styles.inlineRow}>
            <Text style={[TYPO.body, { color: colors.textPrimary }]}>再记录 1 次即可绘制趋势线</Text>
            <Text style={[TYPO.metric, { color: colors.textPrimary }]}>
              {latestWeight.toFixed(1)}
              <Text style={[TYPO.caption, { color: colors.textMuted }]}> 公斤</Text>
            </Text>
          </View>
        </Panel>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  rpeRow: { flexDirection: "row", gap: 12 },
  inlineRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
});
