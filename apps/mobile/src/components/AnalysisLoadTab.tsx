import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { StatusPill } from "./UiPrimitives";
import { SparkChart } from "./SparkChart";
import { PlanQualityCard } from "./AnalysisInsightsCards";
import { PersonalCorridorCard } from "./PersonalCorridorCard";
import { fetchWithCache } from "../services/api-client";
import { formatPaceSeconds } from "../core/format";
import type { HomeSummary, PmcPoint } from "../core/types";

interface WeeklyProgressItem {
  readonly week: string;
  readonly actual_distance_m?: number | null;
  readonly planned_distance_m?: number | null;
  readonly actual_tss?: number | null;
  readonly planned_tss?: number | null;
  readonly actual_sessions?: number | null;
  readonly completion_pct?: number | null;
  readonly avg_pace_s_per_km?: number | null;
}

interface Props {
  readonly summary: HomeSummary | null;
  readonly rangeDays: 14 | 28 | 90;
  readonly fromIso: string;
  readonly toIso: string;
  readonly onScrubChange: (scrubbing: boolean) => void;
}

export function AnalysisLoadTab({ summary, rangeDays, fromIso, toIso, onScrubChange }: Props) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [pmcPoints, setPmcPoints] = useState<PmcPoint[]>([]);
  const [weekly, setWeekly] = useState<WeeklyProgressItem[]>([]);

  useEffect(() => {
    void fetchWithCache<PmcPoint[]>(`pmc_${rangeDays}`, `/pmc?from=${fromIso}&to=${toIso}`)
      .then((res) => setPmcPoints(res.data ?? []))
      .catch(() => {
        if (summary?.pmc_14d) setPmcPoints([...summary.pmc_14d]);
      });
    void fetchWithCache<WeeklyProgressItem[]>(
      `weekly_progress_${rangeDays}`,
      `/insights/weekly-progress?from=${fromIso}&to=${toIso}`,
    )
      .then((res) => setWeekly(Array.isArray(res.data) ? res.data : []))
      .catch(() => setWeekly([]));
  }, [rangeDays, fromIso, toIso, summary?.pmc_14d, revision]);

  const pmcData = pmcPoints.length > 0 ? pmcPoints : summary?.pmc_14d ?? [];
  const wellnessSlice = (summary?.wellness_90d ?? []).slice(-rangeDays);
  const recentLoad = summary?.coach_context?.recent_load;
  const latestPmc = pmcData[pmcData.length - 1];

  const ctlVal = latestPmc?.ctl ?? recentLoad?.ctl;
  const atlVal = latestPmc?.atl ?? recentLoad?.atl;
  const tsbVal = latestPmc?.tsb ?? recentLoad?.tsb;
  const acwrVal = latestPmc?.acwr ?? recentLoad?.acwr;

  const recentWeeks = weekly.slice(-6);
  const maxWeekKm = Math.max(
    10,
    ...recentWeeks.map((w) => Math.max((w.actual_distance_m ?? 0) / 1000, (w.planned_distance_m ?? 0) / 1000)),
  );

  return (
    <View style={styles.stack}>
      <Card variant="hero">
        <View style={styles.rowBetween}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>训练负荷 (PMC)</Text>
          <StatusPill
            label={`ACWR ${acwrVal ? acwrVal.toFixed(2) : "--"}`}
            tone={acwrVal && acwrVal > 1.3 ? "warning" : acwrVal && acwrVal >= 0.8 ? "success" : "neutral"}
          />
        </View>
        <View style={[styles.loadStrip, { backgroundColor: colors.surfaceAlt }]}>
          <View style={styles.loadCell}>
            <Text style={[TYPO.body, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>
              {ctlVal !== null && ctlVal !== undefined ? ctlVal.toFixed(1) : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>CTL 体能</Text>
          </View>
          <View style={styles.loadCell}>
            <Text style={[TYPO.body, styles.tabular, { color: colors.warning, fontWeight: "700" }]}>
              {atlVal !== null && atlVal !== undefined ? atlVal.toFixed(1) : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>ATL 疲劳</Text>
          </View>
          <View style={styles.loadCell}>
            <Text style={[TYPO.body, styles.tabular, { color: colors.success, fontWeight: "700" }]}>
              {tsbVal !== null && tsbVal !== undefined ? `${tsbVal > 0 ? "+" : ""}${tsbVal.toFixed(1)}` : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>TSB 状态</Text>
          </View>
          <View style={styles.loadCell}>
            <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
              {recentLoad?.d7_tss ? Math.round(recentLoad.d7_tss) : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>7天 TSS</Text>
          </View>
        </View>
        <SparkChart
          onScrubChange={onScrubChange}
          formatValue={(v) => v.toFixed(1)}
          referenceBand={{ min: -10, max: 5, label: "TSB 理想区间" }}
          labels={pmcData.map((p) => p.day.slice(5))}
          series={[
            { name: "CTL", color: colors.accent, values: pmcData.map((p) => p.ctl) },
            { name: "ATL", color: colors.warning, values: pmcData.map((p) => p.atl) },
            { name: "TSB", color: colors.success, values: pmcData.map((p) => p.tsb) },
          ]}
        />
        {(recentLoad?.d28_tss || recentLoad?.d90_tss) ? (
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 8, textAlign: "right" }]}>
            累计 TSS：28天 {recentLoad?.d28_tss ? Math.round(recentLoad.d28_tss) : "--"} · 90天{" "}
            {recentLoad?.d90_tss ? Math.round(recentLoad.d90_tss) : "--"}
          </Text>
        ) : null}
      </Card>

      <PersonalCorridorCard todayIso={toIso} readinessScore={summary?.coach_context?.readiness?.score} />

      {recentWeeks.length > 0 ? (
        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 10 }]}>每周跑量与完成度</Text>
          <View style={{ gap: 10 }}>
            {recentWeeks.map((w) => {
              const actualKm = (w.actual_distance_m ?? 0) / 1000;
              const plannedKm = (w.planned_distance_m ?? 0) / 1000;
              const pct = Math.min(100, Math.round((actualKm / maxWeekKm) * 100));
              return (
                <View key={w.week}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, fontWeight: "600" }]}>
                      {w.week}
                    </Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                      {actualKm.toFixed(1)}
                      {plannedKm > 0 ? ` / ${plannedKm.toFixed(0)} km` : " km"}
                      {w.avg_pace_s_per_km ? ` · ${formatPaceSeconds(w.avg_pace_s_per_km)}` : ""}
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                    <View style={[styles.barFill, { backgroundColor: colors.accent, width: `${pct}%` }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      <PlanQualityCard quality={summary?.plan_quality_28d} />

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 4 }]}>身体恢复趋势</Text>
        <SparkChart
          onScrubChange={onScrubChange}
          labels={wellnessSlice.map((w) => w.day.slice(5))}
          series={[
            { name: "HRV", color: colors.success, values: wellnessSlice.map((w) => w.hrv) },
            { name: "静息心率", color: colors.danger, values: wellnessSlice.map((w) => w.resting_hr) },
          ]}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  loadStrip: { flexDirection: "row", borderRadius: 12, paddingVertical: 10, paddingHorizontal: 6, marginVertical: 8 },
  loadCell: { flex: 1, alignItems: "center", gap: 2 },
  barTrack: { height: 7, borderRadius: 999, overflow: "hidden", marginTop: 5 },
  barFill: { height: "100%", borderRadius: 999 },
});
