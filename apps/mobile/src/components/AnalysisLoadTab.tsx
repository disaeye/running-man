import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { DualPmcChart, type PmcPoint as DualPmcPoint } from "./DualPmcChart";
import { Intensity28dCard, PlanQualityCard } from "./AnalysisInsightsCards";
import { fetchWithCache } from "../services/api-client";
import { formatPaceSeconds } from "../core/format";
import type { HomeSummary, PmcPoint } from "../core/types";

interface WeeklyProgressItem {
  readonly week: string;
  readonly actual_distance_m?: number | null;
  readonly planned_distance_m?: number | null;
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
  const recentLoad = summary?.coach_context?.recent_load;

  const actualCount = useMemo(
    () => pmcData.filter((p) => p.ctl != null && p.atl != null && p.tsb != null).length,
    [pmcData],
  );

  // Build synchronized Dual-PMC points; only append 7-day forward projection when >= 3 real days exist
  const dualPoints = useMemo<DualPmcPoint[]>(() => {
    const base: DualPmcPoint[] = pmcData
      .filter((p) => p.ctl != null && p.atl != null && p.tsb != null)
      .map((p) => ({ date: p.day, ctl: p.ctl!, atl: p.atl!, tsb: p.tsb!, projected: false }));
    if (base.length < 3) return base;
    const last = base[base.length - 1]!;
    const upcomingByDate = new Map<string, number>();
    for (const ev of (summary?.today_events ?? [])) {
      const d = (ev.scheduled_date ?? "").slice(0, 10);
      if (!d) continue;
      const load = ev.target_tss ?? (ev.target_duration_s ? Math.round((ev.target_duration_s / 60) * 1.1) : 55);
      upcomingByDate.set(d, (upcomingByDate.get(d) ?? 0) + load);
    }
    const projected: DualPmcPoint[] = [];
    let ctl = last.ctl;
    let atl = last.atl;
    const baseDate = new Date(`${last.date}T00:00:00`);
    for (let i = 1; i <= 7; i++) {
      const nextDate = new Date(baseDate);
      nextDate.setDate(baseDate.getDate() + i);
      const iso = nextDate.toISOString().slice(0, 10);
      const plannedLoad = upcomingByDate.get(iso) ?? (i % 3 === 0 ? 0 : 48);
      ctl = ctl + (plannedLoad - ctl) / 42;
      atl = atl + (plannedLoad - atl) / 7;
      projected.push({ date: iso, ctl, atl, tsb: ctl - atl, projected: true });
    }
    return [...base, ...projected];
  }, [pmcData, summary?.today_events]);

  const weeklyCtlRamp = useMemo(() => {
    if (pmcData.length < 8) return null;
    const latest = pmcData[pmcData.length - 1]?.ctl;
    const prev = pmcData[pmcData.length - 8]?.ctl;
    if (latest == null || prev == null) return null;
    return latest - prev;
  }, [pmcData]);

  const recentWeeks = weekly.slice(-6);
  const recentTotalKm = useMemo(
    () => recentWeeks.reduce((acc, w) => acc + (w.actual_distance_m ?? 0) / 1000, 0),
    [recentWeeks],
  );
  const maxWeekKm = Math.max(
    10,
    ...recentWeeks.map((w) => Math.max((w.actual_distance_m ?? 0) / 1000, (w.planned_distance_m ?? 0) / 1000)),
  );

  // Tier C: Brand-new 0-data account -> single clean onboarding card
  if (actualCount === 0 && recentWeeks.length === 0) {
    return (
      <Card>
        <Text style={[TYPO.sm, { color: colors.textMuted }]}>训练负荷模型</Text>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginTop: 6 }]}>暂无训练负荷记录</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6, lineHeight: 20 }]}>
          同步至少 1 次跑步或骑行后，这里将自动呈现每日负荷、体能疲劳走势与 28 天强度分布。
        </Text>
      </Card>
    );
  }

  return (
    <View style={styles.stack}>
      <Card variant="hero">
        <DualPmcChart points={dualPoints} acwr={recentLoad?.acwr} onScrubChange={onScrubChange} />
        {actualCount > 0 && actualCount < 3 ? (
          <Text style={[styles.coldHint, { color: colors.textMuted }]}>
            已采集 {actualCount} 天 · 积累 3 天以上数据后开启未来 7 天趋势预测
          </Text>
        ) : null}
      </Card>

      <View style={styles.bentoRow}>
        <Card style={styles.bentoTile}>
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>7日累计负荷</Text>
          <Text style={[styles.bentoNum, { color: colors.textPrimary }]}>
            {recentLoad?.d7_tss ? Math.round(recentLoad.d7_tss) : "--"}
          </Text>
          <Text style={[styles.bentoSub, { color: colors.textMuted }]} numberOfLines={1}>
            28天 {recentLoad?.d28_tss ? Math.round(recentLoad.d28_tss) : "--"} · 90天{" "}
            {recentLoad?.d90_tss ? Math.round(recentLoad.d90_tss) : "--"}
          </Text>
        </Card>

        {weeklyCtlRamp != null ? (
          <Card style={styles.bentoTile}>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>体能周增幅</Text>
            <Text
              style={[
                styles.bentoNum,
                {
                  color:
                    weeklyCtlRamp > 6 ? colors.warning : weeklyCtlRamp >= 0 ? colors.success : colors.textPrimary,
                },
              ]}
            >
              {`${weeklyCtlRamp > 0 ? "+" : ""}${weeklyCtlRamp.toFixed(1)}`}
              <Text style={[styles.unitInline, { color: colors.textMuted }]}> /周</Text>
            </Text>
            <Text style={[styles.bentoSub, { color: colors.textMuted }]} numberOfLines={1}>
              安全增速 +2 ~ +5
            </Text>
          </Card>
        ) : (
          <Card style={styles.bentoTile}>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>近期累计跑量</Text>
            <Text style={[styles.bentoNum, { color: colors.textPrimary }]}>
              {(recentTotalKm || (summary?.coach_context?.recent_load?.weekly_distance_km ?? summary?.active_plan?.week_actual_distance_km ?? 0)).toFixed(1)}
              <Text style={[styles.unitInline, { color: colors.textMuted }]}> 公里</Text>
            </Text>
            <Text style={[styles.bentoSub, { color: colors.textMuted }]} numberOfLines={1}>
              积累 8 天后显示体能增速
            </Text>
          </Card>
        )}
      </View>

      <Intensity28dCard points={summary?.intensity_28d} />

      {recentWeeks.length > 0 ? (
        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 12 }]}>每周跑量与完成度</Text>
          <View style={{ gap: 11 }}>
            {recentWeeks.map((w) => {
              const actualKm = (w.actual_distance_m ?? 0) / 1000;
              const plannedKm = (w.planned_distance_m ?? 0) / 1000;
              const pct = Math.min(100, Math.round((actualKm / maxWeekKm) * 100));
              return (
                <View key={w.week}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>{w.week}</Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                      {actualKm.toFixed(1)}
                      <Text style={{ color: colors.textMuted, fontWeight: "400" }}>
                        {plannedKm > 0 ? ` / ${plannedKm.toFixed(0)} 公里` : " 公里"}
                        {w.avg_pace_s_per_km ? ` · ${formatPaceSeconds(w.avg_pace_s_per_km)}` : ""}
                      </Text>
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                    <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.accent }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      <PlanQualityCard quality={summary?.plan_quality_28d} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  coldHint: { fontSize: 11, textAlign: "center", marginTop: 6 },
  bentoRow: { flexDirection: "row", gap: 10 },
  bentoTile: { flex: 1, padding: 14, gap: 4 },
  bentoNum: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  bentoSub: { fontSize: 11, fontVariant: ["tabular-nums"] },
  unitInline: { fontSize: 12, fontWeight: "400" },
  barTrack: { height: 6, borderRadius: 3, overflow: "hidden", marginTop: 5 },
  barFill: { height: "100%", borderRadius: 3 },
});
