import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SparkChart } from "./SparkChart";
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
    readonly consistency_score?: number | null;
    readonly sleep_debt_7d?: number | null;
  } | null;
  readonly nights?: readonly SleepNight[];
}

function fmtSleepShort(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return "--";
  const mins = Math.round(sec / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h${String(m).padStart(2, "0")}m`;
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
  const [sleep, setSleep] = useState<SleepAnalysisRes | null>(null);

  useEffect(() => {
    void fetchWithCache<SleepAnalysisRes>(
      `sleep_${rangeDays}`,
      `/wellness/sleep?from=${fromIso}&to=${toIso}`,
    )
      .then((res) => setSleep(res.data ?? null))
      .catch(() => setSleep(null));
  }, [fromIso, toIso, rangeDays]);

  const wellnessSlice = (summary?.wellness_90d ?? []).slice(-rangeDays);
  const weightPoints = wellnessSlice.filter((w) => w.weight_kg != null);
  const latestWeight = weightPoints[weightPoints.length - 1]?.weight_kg ?? summary?.profile?.weight_kg ?? null;
  const recentNights = (sleep?.nights ?? []).slice(-7);
  const agg = sleep?.aggregates;
  const avgSteps = (() => {
    const valid = wellnessSlice.map((w) => w.steps).filter((s): s is number => s != null && s > 0);
    if (!valid.length) return null;
    return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
  })();

  return (
    <View style={styles.stack}>
      <Card variant="hero">
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>睡眠深度分析</Text>
        <View style={[styles.kpiStrip, { backgroundColor: colors.surfaceAlt }]}>
          <View style={styles.kpiCell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.accent }]}>
              {fmtSleepShort(agg?.avg_total_sleep_7d)}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>7日均睡</Text>
          </View>
          <View style={styles.kpiCell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.success }]}>
              {agg?.consistency_score != null ? `${Math.round(agg.consistency_score)}` : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>作息规律</Text>
          </View>
          <View style={styles.kpiCell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.warning }]}>
              {agg?.sleep_debt_7d != null ? `${(agg.sleep_debt_7d / 3600).toFixed(1)}h` : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>7日睡眠债</Text>
          </View>
        </View>

        {recentNights.length > 0 ? (
          <View style={{ marginTop: 12, gap: 8 }}>
            {recentNights.map((n) => {
              const total = Math.max(1, n.total_sleep_s ?? 0);
              const deepPct = Math.round(((n.deep_sleep_s ?? 0) / total) * 100);
              const remPct = Math.round(((n.rem_sleep_s ?? 0) / total) * 100);
              const lightPct = Math.max(0, 100 - deepPct - remPct);
              return (
                <View key={n.date}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                      {n.date.slice(5)}
                    </Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                      {fmtSleepShort(n.total_sleep_s)}
                      {n.sleep_score != null ? ` · ${Math.round(n.sleep_score)} 分` : ""}
                    </Text>
                  </View>
                  <View style={[styles.stackBar, { backgroundColor: colors.surfaceAlt }]}>
                    {deepPct > 0 ? <View style={{ width: `${deepPct}%`, backgroundColor: "#6366F1" }} /> : null}
                    {remPct > 0 ? <View style={{ width: `${remPct}%`, backgroundColor: "#38BDF8" }} /> : null}
                    {lightPct > 0 ? <View style={{ width: `${lightPct}%`, backgroundColor: "#475569" }} /> : null}
                  </View>
                </View>
              );
            })}
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>
              紫：深睡 · 蓝：REM 快速眼动 · 灰：浅睡
            </Text>
          </View>
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted, marginTop: 10 }]}>
            同步手环/手表睡眠分期数据后自动展示深睡、REM 与作息规律分析。
          </Text>
        )}
      </Card>

      <Card>
        <View style={styles.rowBetween}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>体重与日常活动</Text>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>
            {latestWeight != null ? `${latestWeight.toFixed(1)} kg` : "--"}
            {avgSteps != null ? ` · 日均 ${avgSteps} 步` : ""}
          </Text>
        </View>
        {weightPoints.length >= 2 ? (
          <SparkChart
            onScrubChange={onScrubChange}
            labels={weightPoints.map((w) => w.day.slice(5))}
            series={[{ name: "体重", color: colors.accent, values: weightPoints.map((w) => w.weight_kg) }]}
            unit=" kg"
          />
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted, marginTop: 8 }]}>
            在「我的 → 阈值/体重」记录 2 次以上体重后展示变化趋势曲线。
          </Text>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  kpiStrip: { flexDirection: "row", borderRadius: 12, paddingVertical: 12, marginTop: 10 },
  kpiCell: { flex: 1, alignItems: "center", gap: 2 },
  stackBar: { flexDirection: "row", height: 8, borderRadius: 999, overflow: "hidden", marginTop: 4 },
});
