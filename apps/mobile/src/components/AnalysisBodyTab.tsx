import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SparkChart } from "./SparkChart";
import { PersonalCorridorCard } from "./PersonalCorridorCard";
import { fetchWithCache } from "../services/api-client";
import type { HomeSummary } from "../core/types";

interface SleepNight {
  readonly date: string;
  readonly total_sleep_s?: number | null;
  readonly deep_sleep_s?: number | null;
  readonly rem_sleep_s?: number | null;
  readonly light_sleep_s?: number | null;
  readonly sleep_score?: number | null;
}

interface SleepAnalysisRes {
  readonly aggregates?: {
    readonly avg_total_sleep_7d?: number | null;
    readonly sleep_debt_7d?: number | null;
    readonly consistency_score?: number | null;
  };
  readonly nights?: readonly SleepNight[];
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

  useEffect(() => {
    void fetchWithCache<SleepAnalysisRes>(`sleep_${rangeDays}`, `/wellness/sleep?from=${fromIso}&to=${toIso}`)
      .then((res) => setSleep(res.data ?? null))
      .catch(() => setSleep(null));
  }, [fromIso, toIso, rangeDays, revision]);

  const wellnessSlice = (summary?.wellness_90d ?? []).slice(-rangeDays);
  const weightPoints = wellnessSlice.filter((w) => w.weight_kg != null);
  const latestWeight = weightPoints[weightPoints.length - 1]?.weight_kg ?? summary?.profile?.weight_kg ?? null;
  const recentNights = (sleep?.nights ?? []).slice(-5);
  const agg = sleep?.aggregates;

  // 7-day moving average for weight so daily hydration noise doesn't look like a rollercoaster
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

      <Card>
        <View style={[styles.rowBetween, { marginBottom: 12 }]}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>睡眠结构</Text>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
            均睡 {fmtSleepShort(agg?.avg_total_sleep_7d)}
            {agg?.sleep_debt_7d != null ? ` · 债 ${(agg.sleep_debt_7d / 3600).toFixed(1)}时` : ""}
          </Text>
        </View>

        {recentNights.length > 0 ? (
          <View style={{ gap: 10 }}>
            {recentNights.map((n) => {
              const total = Math.max(1, n.total_sleep_s ?? 0);
              const deepPct = Math.round(((n.deep_sleep_s ?? 0) / total) * 100);
              const remPct = Math.round(((n.rem_sleep_s ?? 0) / total) * 100);
              const lightPct = Math.max(0, 100 - deepPct - remPct);
              return (
                <View key={n.date}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>{n.date.slice(5)}</Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                      {fmtSleepShort(n.total_sleep_s)}
                      {n.sleep_score != null ? <Text style={{ color: colors.textMuted, fontWeight: "400" }}> · {Math.round(n.sleep_score)} 分</Text> : null}
                    </Text>
                  </View>
                  <View style={[styles.stackBar, { backgroundColor: colors.surfaceAlt }]}>
                    {deepPct > 0 ? <View style={{ width: `${deepPct}%`, backgroundColor: "#818CF8" }} /> : null}
                    {remPct > 0 ? <View style={{ width: `${remPct}%`, backgroundColor: colors.info }} /> : null}
                    {lightPct > 0 ? <View style={{ width: `${lightPct}%`, backgroundColor: "#333842" }} /> : null}
                  </View>
                </View>
              );
            })}
            <Text style={[styles.caption, { color: colors.textMuted }]}>紫 深睡 · 蓝 快速眼动 · 灰 浅睡</Text>
          </View>
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted }]}>同步睡眠数据后查看每晚深度结构</Text>
        )}
      </Card>

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 8 }]}>心率变异与静息心率</Text>
        <SparkChart
          onScrubChange={onScrubChange}
          height={150}
          labels={wellnessSlice.map((w) => w.day.slice(5))}
          series={[
            { name: "心率变异", color: colors.success, values: wellnessSlice.map((w) => w.hrv) },
            { name: "静息心率", color: colors.info, values: wellnessSlice.map((w) => w.resting_hr) },
          ]}
        />
      </Card>

      <Card>
        <View style={[styles.rowBetween, { marginBottom: 6 }]}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>体重趋势（7日均线）</Text>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {latestWeight != null ? latestWeight.toFixed(1) : "--"}
            <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: "400" }}> 公斤</Text>
          </Text>
        </View>
        {weightPoints.length > 0 ? (
          <SparkChart
            onScrubChange={onScrubChange}
            height={145}
            unit=" 公斤"
            minSpan={4}
            labels={wellnessSlice.map((w) => w.day.slice(5))}
            series={[
              { name: "7日均线", color: colors.textPrimary, values: weightMA },
              { name: "每日", color: colors.accent, values: wellnessSlice.map((w) => w.weight_kg), scatterOnly: true },
            ]}
          />
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted }]}>暂无体重数据</Text>
        )}
        {avgSteps ? (
          <Text style={[styles.caption, styles.tabular, { color: colors.textMuted, marginTop: 8 }]}>
            近 {rangeDays} 天日均步数 {avgSteps.toLocaleString()} 步
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  stackBar: { flexDirection: "row", height: 6, borderRadius: 3, overflow: "hidden", marginTop: 5, gap: 1 },
  caption: { fontSize: 11 },
});
