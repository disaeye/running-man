import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { DualPmcChart, type PmcPoint as DualPmcPoint } from "./DualPmcChart";
import { Intensity28dCard, PlanQualityCard } from "./AnalysisInsightsCards";
import { fetchWithCache } from "../services/api-client";
import { addDaysIso, formatPaceSeconds } from "../core/format";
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
    void fetchWithCache<PmcPoint[]>(`pmc_${rangeDays}_${toIso}`, `/pmc?from=${fromIso}&to=${toIso}`, {
      onUpdate: (fresh) => setPmcPoints(fresh ?? []),
    })
      .then((res) => setPmcPoints(res.data ?? []))
      .catch(() => {
        if (summary?.pmc_14d) setPmcPoints([...summary.pmc_14d]);
      });
    void fetchWithCache<WeeklyProgressItem[]>(
      `weekly_progress_${rangeDays}_${toIso}`,
      `/insights/weekly-progress?from=${fromIso}&to=${toIso}`,
      { onUpdate: (fresh) => setWeekly(Array.isArray(fresh) ? fresh : []) },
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
    for (let i = 1; i <= 7; i++) {
      const iso = addDaysIso(last.date, i);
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

  if (actualCount === 0 && recentWeeks.length === 0) {
    return (
      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>暂无训练负荷记录</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6, lineHeight: 20 }]}>
          同步跑步或骑行记录后，自动呈现体能疲劳走势与 28 天强度分布。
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
            已采集 {actualCount} 天，满 3 天后自动预测未来 7 天走势
          </Text>
        ) : null}
      </Card>

      {/* Borderless 2-Column Load KPI Strip */}
      <View style={[styles.kpiStrip, { borderBottomColor: colors.border }]}>
        <View style={styles.kpiCol}>
          <Text style={[styles.kpiLbl, { color: colors.textMuted }]}>7日负荷</Text>
          <Text style={[styles.kpiNum, { color: colors.textPrimary }]}>
            {recentLoad?.d7_tss ? Math.round(recentLoad.d7_tss) : "--"}
          </Text>
          <Text style={[styles.kpiSub, { color: colors.textMuted }]} numberOfLines={1}>
            28天 {recentLoad?.d28_tss ? Math.round(recentLoad.d28_tss) : "--"} · 90天{" "}
            {recentLoad?.d90_tss ? Math.round(recentLoad.d90_tss) : "--"}
          </Text>
        </View>
        <View style={[styles.vDiv, { backgroundColor: colors.border }]} />
        {weeklyCtlRamp != null ? (
          <View style={[styles.kpiCol, { alignItems: "flex-end" }]}>
            <Text style={[styles.kpiLbl, { color: colors.textMuted }]}>体能周增幅</Text>
            <Text
              style={[
                styles.kpiNum,
                { color: weeklyCtlRamp > 6 ? colors.warning : weeklyCtlRamp >= 0 ? colors.success : colors.textPrimary },
              ]}
            >
              {`${weeklyCtlRamp > 0 ? "+" : ""}${weeklyCtlRamp.toFixed(1)}`}
              <Text style={[styles.unitInline, { color: colors.textMuted }]}> /周</Text>
            </Text>
            <Text style={[styles.kpiSub, { color: colors.textMuted }]} numberOfLines={1}>
              安全增速 +2 ~ +5
            </Text>
          </View>
        ) : (
          <View style={[styles.kpiCol, { alignItems: "flex-end" }]}>
            <Text style={[styles.kpiLbl, { color: colors.textMuted }]}>近期跑量</Text>
            <Text style={[styles.kpiNum, { color: colors.textPrimary }]}>
              {(recentTotalKm || (summary?.coach_context?.recent_load?.weekly_distance_km ?? summary?.active_plan?.week_actual_distance_km ?? 0)).toFixed(1)}
              <Text style={[styles.unitInline, { color: colors.textMuted }]}> 公里</Text>
            </Text>
            <Text style={[styles.kpiSub, { color: colors.textMuted }]} numberOfLines={1}>
              满 8 天显示体能增速
            </Text>
          </View>
        )}
      </View>

      <Intensity28dCard points={summary?.intensity_28d} />

      {recentWeeks.length > 0 ? (
        <View style={[styles.section, { borderTopColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, marginBottom: 12 }]}>每周跑量</Text>
          <View style={{ gap: 12 }}>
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
        </View>
      ) : null}

      <PlanQualityCard quality={summary?.plan_quality_28d} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 20 },
  section: { paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  coldHint: { fontSize: 11, textAlign: "center", marginTop: 6 },
  kpiStrip: { flexDirection: "row", alignItems: "center", paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth, gap: 14 },
  kpiCol: { flex: 1, minWidth: 0, gap: 3 },
  vDiv: { width: StyleSheet.hairlineWidth, height: 42 },
  kpiLbl: { fontSize: 11, includeFontPadding: false },
  kpiNum: { fontSize: 24, lineHeight: 28, fontWeight: "700", letterSpacing: -0.5, fontVariant: ["tabular-nums"], includeFontPadding: false },
  kpiSub: { fontSize: 11, fontVariant: ["tabular-nums"], includeFontPadding: false },
  unitInline: { fontSize: 12, fontWeight: "400" },
  barTrack: { height: 5, borderRadius: 3, overflow: "hidden", marginTop: 6 },
  barFill: { height: "100%", borderRadius: 3 },
});
