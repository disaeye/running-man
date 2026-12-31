import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Panel, StatusPill } from "./UiPrimitives";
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
    for (const ev of summary?.today_events ?? []) {
      const d = (ev.scheduled_date ?? "").slice(0, 10);
      if (!d) continue;
      const load = ev.target_tss ?? (ev.target_duration_s ? Math.round((ev.target_duration_s / 60) * 1.1) : 55);
      upcomingByDate.set(d, (upcomingByDate.get(d) ?? 0) + load);
    }
    if (upcomingByDate.size === 0) return base;
    const projected: DualPmcPoint[] = [];
    let ctl = last.ctl;
    let atl = last.atl;
    for (let i = 1; i <= 7; i++) {
      const iso = addDaysIso(last.date, i);
      const plannedLoad = upcomingByDate.get(iso) ?? 0;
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
      <Panel title="训练负荷与恢复">
        <Text style={[TYPO.body, { color: colors.textSecondary }]}>
          同步跑步或骑行记录后，自动呈现体能疲劳走势与 28 天强度分布。
        </Text>
      </Panel>
    );
  }

  let rampTone: "neutral" | "warning" | "success" = "neutral";
  let rampFg = colors.textPrimary;
  if (weeklyCtlRamp != null) {
    if (weeklyCtlRamp > 6) {
      rampTone = "warning";
      rampFg = colors.warning;
    } else if (weeklyCtlRamp >= 0) {
      rampTone = "success";
      rampFg = colors.success;
    }
  }

  const intensityItems = summary?.intensity_28d ?? [];
  const lastIntensityType = intensityItems[intensityItems.length - 1]?.distribution_type;

  return (
    <View style={styles.stack}>
      <Panel title="体能 · 疲劳 · 新鲜度" subtitle="曲线与柱状共用时间轴，拖动查看单日数值">
        <DualPmcChart points={dualPoints} acwr={recentLoad?.acwr} onScrubChange={onScrubChange} />
        {actualCount > 0 && actualCount < 3 ? (
          <Text style={[TYPO.caption, { color: colors.textMuted, textAlign: "center", marginTop: 8 }]}>
            已采集 {actualCount} 天，满 3 天后自动预测未来 7 天走势
          </Text>
        ) : null}
      </Panel>

      <Panel title="负荷增长速率">
        <View style={styles.rampRow}>
          <View style={styles.rampCol}>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>近 7 天总负荷</Text>
            <Text style={[TYPO.metric, { color: colors.textPrimary, marginTop: 4 }]}>{recentLoad?.d7_tss ? Math.round(recentLoad.d7_tss) : "未记录"}</Text>
            <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]}>
              近28天 {recentLoad?.d28_tss ? Math.round(recentLoad.d28_tss) : "未记录"} · 近90天 {recentLoad?.d90_tss ? Math.round(recentLoad.d90_tss) : "未记录"}
            </Text>
          </View>
          <View style={[styles.vDiv, { backgroundColor: colors.border }]} />
          <View style={[styles.rampCol, { alignItems: "flex-end" }]}>
            {weeklyCtlRamp == null ? (
              <>
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>近期跑量</Text>
                <Text style={[TYPO.metric, { color: colors.textPrimary, marginTop: 4 }]}>
                  {(recentTotalKm || (recentLoad?.weekly_distance_km ?? summary?.active_plan?.week_actual_distance_km ?? 0)).toFixed(1)}
                  <Text style={[TYPO.caption, { color: colors.textMuted }]}> 公里</Text>
                </Text>
                <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]}>满 8 天显示体能增速</Text>
              </>
            ) : (
              <>
                <StatusPill label="体能周增幅" tone={rampTone} />
                <Text style={[TYPO.metric, { color: rampFg, marginTop: 8 }]}>
                  {`${weeklyCtlRamp > 0 ? "+" : ""}${weeklyCtlRamp.toFixed(1)}`}
                  <Text style={[TYPO.caption, { color: colors.textMuted }]}> /周</Text>
                </Text>
                <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]}>安全区间 +2 ~ +5 /周</Text>
              </>
            )}
          </View>
        </View>
      </Panel>

      <Panel title="强度分布" subtitle={lastIntensityType === "polarized" ? "极化分布 · 有氧基础主导" : undefined}>
        <Intensity28dCard points={summary?.intensity_28d} />
      </Panel>

      {recentWeeks.length > 0 ? (
        <Panel title="周跑量与计划达成">
          <View style={{ gap: 12 }}>
            {recentWeeks.map((w) => {
              const actualKm = (w.actual_distance_m ?? 0) / 1000;
              const plannedKm = (w.planned_distance_m ?? 0) / 1000;
              const pct = Math.min(100, Math.round((actualKm / maxWeekKm) * 100));
              const planPct = plannedKm > 0 ? Math.min(100, (plannedKm / maxWeekKm) * 100) : null;
              return (
                <View key={w.week}>
                  <View style={styles.weekRow}>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>{w.week}</Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                      {actualKm.toFixed(1)}
                      {plannedKm <= 0 ? <Text> 公里</Text> : <Text style={{ color: colors.textMuted, fontWeight: "400" }}> / {plannedKm.toFixed(0)} 公里</Text>}
                      {w.avg_pace_s_per_km ? <Text style={{ color: colors.textMuted, fontWeight: "400" }}> · {formatPaceSeconds(w.avg_pace_s_per_km)}</Text> : null}
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: colors.track }]}>
                    {planPct != null ? (
                      <View style={[styles.planMarker, { left: `${planPct}%`, backgroundColor: colors.textMuted }]} />
                    ) : null}
                    <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.accent }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </Panel>
      ) : null}

      {summary?.plan_quality_28d ? <PlanQualityCard quality={summary.plan_quality_28d} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  rampRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  rampCol: { flex: 1, minWidth: 0 },
  vDiv: { width: StyleSheet.hairlineWidth, alignSelf: "stretch" },
  weekRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  barTrack: { height: 6, borderRadius: 3, overflow: "hidden", marginTop: 6, position: "relative" },
  planMarker: { position: "absolute", top: 0, bottom: 0, width: 2, zIndex: 2, opacity: 0.8 },
  barFill: { height: "100%", borderRadius: 3 },
});
