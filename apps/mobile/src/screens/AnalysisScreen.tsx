import React, { useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "../components/Card";
import { SparkChart } from "../components/SparkChart";
import { SegmentedControl } from "../components/motion/SegmentedControl";
import { Intensity28dCard, PlanQualityCard } from "../components/AnalysisInsightsCards";
import { fetchWithCache } from "../services/api-client";
import type { PmcPoint } from "../core/types";
import { formatClockTime, formatPaceSeconds } from "../core/format";

type RangeKey = "14" | "28" | "90";

export function AnalysisScreen() {
  const { colors } = useTheme();
  const { summary, refreshing, refresh } = useAppData();
  const [rangeKey, setRangeKey] = useState<RangeKey>("28");
  const [pmcPoints, setPmcPoints] = useState<PmcPoint[]>([]);
  const [scrubbing, setScrubbing] = useState(false);

  const rangeDays = Number(rangeKey) as 14 | 28 | 90;

  useEffect(() => {
    const toIso = summary?.today ?? new Date().toISOString().slice(0, 10);
    const fromDate = new Date(`${toIso}T00:00:00`);
    fromDate.setDate(fromDate.getDate() - rangeDays);
    const fromIso = fromDate.toISOString().slice(0, 10);
    void fetchWithCache<PmcPoint[]>(`pmc_${rangeDays}`, `/pmc?from=${fromIso}&to=${toIso}`)
      .then((res) => setPmcPoints(res.data ?? []))
      .catch(() => {
        if (summary?.pmc_14d) setPmcPoints([...summary.pmc_14d]);
      });
  }, [rangeDays, summary?.pmc_14d, summary?.today]);

  const pmcData = pmcPoints.length > 0 ? pmcPoints : summary?.pmc_14d ?? [];
  const wellnessSlice = (summary?.wellness_90d ?? []).slice(-rangeDays);
  const ability = summary?.ability;
  const grade = summary?.grade;
  const recentLoad = summary?.coach_context?.recent_load;
  const predictions = summary?.prediction?.predictions ?? [];
  const latestPmc = pmcData[pmcData.length - 1];

  const ctlVal = recentLoad?.ctl ?? latestPmc?.ctl;
  const atlVal = recentLoad?.atl ?? latestPmc?.atl;
  const tsbVal = recentLoad?.tsb ?? latestPmc?.tsb;
  const acwrVal = recentLoad?.acwr ?? latestPmc?.acwr;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        scrollEnabled={!scrubbing}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
      >
        <SegmentedControl
          compact
          value={rangeKey}
          onChange={setRangeKey}
          options={[
            { value: "14", label: "近 14 天" },
            { value: "28", label: "近 28 天" },
            { value: "90", label: "近 90 天" },
          ]}
        />

        <Card>
          <View style={[styles.rowBetween, { marginBottom: 14 }]}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>运动能力</Text>
            {grade?.grade ? (
              <View style={[styles.gradePill, { backgroundColor: colors.accentSoft }]}>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>
                  {grade.grade}
                  {grade.age_graded_pct ? ` · ${grade.age_graded_pct.toFixed(1)}%` : ""}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={styles.metricGrid}>
            <View style={styles.metricItem}>
              <Text style={[TYPO.heroMetric, { color: colors.textPrimary }]}>
                {ability?.vdot ? ability.vdot.toFixed(1) : "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>VDOT</Text>
            </View>
            <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
            <View style={styles.metricItem}>
              <Text style={[TYPO.heroMetric, { color: colors.textPrimary }]}>
                {formatPaceSeconds(ability?.threshold_pace_sec)}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>阈值配速</Text>
            </View>
            <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
            <View style={styles.metricItem}>
              <Text style={[TYPO.heroMetric, { color: colors.textPrimary }]}>
                {ability?.vo2max ? ability.vo2max.toFixed(1) : "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>VO₂max</Text>
            </View>
          </View>
        </Card>

        <Card>
          <View style={styles.rowBetween}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>训练负荷 (PMC)</Text>
            <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
              ACWR {acwrVal ? acwrVal.toFixed(2) : "--"}
            </Text>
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
            onScrubChange={setScrubbing}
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

        <PlanQualityCard quality={summary?.plan_quality_28d} />
        <Intensity28dCard points={summary?.intensity_28d} />

        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 4 }]}>身体恢复趋势</Text>
          <SparkChart
            onScrubChange={setScrubbing}
            labels={wellnessSlice.map((w) => w.day.slice(5))}
            series={[
              { name: "HRV", color: colors.success, values: wellnessSlice.map((w) => w.hrv) },
              { name: "静息心率", color: colors.danger, values: wellnessSlice.map((w) => w.resting_hr) },
            ]}
          />
        </Card>

        <Card>
          <View style={styles.rowBetween}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>比赛成绩预测</Text>
            {summary?.prediction?.confidence ? (
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>
                置信度 {summary.prediction.confidence}
              </Text>
            ) : null}
          </View>
          {predictions.length > 0 ? (
            <View style={[styles.predList, { marginTop: 6 }]}>
              {predictions.map((p, idx) => (
                <View
                  key={`${p.distance_label}-${idx}`}
                  style={[
                    styles.predRow,
                    {
                      borderBottomColor: colors.border,
                      borderBottomWidth: idx === predictions.length - 1 ? 0 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <Text style={[TYPO.body, { color: colors.textSecondary, fontWeight: "600" }]}>
                    {p.distance_label}
                  </Text>
                  <View style={styles.predRight}>
                    {p.pace_s_per_km ? (
                      <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
                        {formatPaceSeconds(p.pace_s_per_km)}/km
                      </Text>
                    ) : null}
                    <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                      {formatClockTime(p.predicted_time_s)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <Text style={[TYPO.body, { color: colors.textMuted, marginTop: 6 }]}>
              同步近期跑步数据后自动生成 5K / 10K / 半马 / 全马预测。
            </Text>
          )}
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  tabular: { fontVariant: ["tabular-nums"] },
  gradePill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  metricGrid: { flexDirection: "row", alignItems: "center" },
  metricItem: { flex: 1, alignItems: "center" },
  vDivider: { width: StyleSheet.hairlineWidth, height: 34 },
  loadStrip: { flexDirection: "row", borderRadius: 12, paddingVertical: 10, paddingHorizontal: 6, marginVertical: 8 },
  loadCell: { flex: 1, alignItems: "center", gap: 2 },
  predList: { gap: 2 },
  predRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 11 },
  predRight: { flexDirection: "row", alignItems: "baseline", gap: 10 },
});
