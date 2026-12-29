import React, { useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { SparkChart } from "../components/SparkChart";
import { SegmentedControl } from "../components/motion/SegmentedControl";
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
    void fetchWithCache<PmcPoint[]>(`pmc_${rangeDays}`, `/pmc?days=${rangeDays}`)
      .then((res) => setPmcPoints(res.data ?? []))
      .catch(() => {
        if (summary?.pmc_14d) setPmcPoints([...summary.pmc_14d]);
      });
  }, [rangeDays, summary?.pmc_14d]);

  const pmcData = pmcPoints.length > 0 ? pmcPoints : summary?.pmc_14d ?? [];
  const wellnessSlice = (summary?.wellness_90d ?? []).slice(-rangeDays);
  const ability = summary?.ability;
  const predictions = summary?.prediction?.predictions ?? [];
  const latestPmc = pmcData[pmcData.length - 1];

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
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>运动能力</Text>
          <View style={styles.metricGrid}>
            <View style={styles.metricItem}>
              <Text style={[styles.metricLabel, { color: colors.textMuted }]}>VDOT</Text>
              <Text style={[styles.metricVal, { color: colors.textPrimary }]}>
                {ability?.vdot ? ability.vdot.toFixed(1) : "--"}
              </Text>
            </View>
            <View style={styles.metricItem}>
              <Text style={[styles.metricLabel, { color: colors.textMuted }]}>阈值配速</Text>
              <Text style={[styles.metricVal, { color: colors.textPrimary }]}>
                {formatPaceSeconds(ability?.threshold_pace_sec)}
              </Text>
            </View>
            <View style={styles.metricItem}>
              <Text style={[styles.metricLabel, { color: colors.textMuted }]}>VO₂max</Text>
              <Text style={[styles.metricVal, { color: colors.textPrimary }]}>
                {ability?.vo2max ? ability.vo2max.toFixed(1) : "--"}
              </Text>
            </View>
          </View>
        </Card>

        <Card>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>训练负荷 (PMC)</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              ACWR {latestPmc?.acwr ? latestPmc.acwr.toFixed(2) : "--"}
            </Text>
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
        </Card>

        <Card>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>身体恢复趋势</Text>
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
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>比赛成绩预测</Text>
          {predictions.length > 0 ? (
            <View style={styles.predList}>
              {predictions.map((p, idx) => (
                <View
                  key={p.distance_label}
                  style={[
                    styles.predRow,
                    {
                      borderBottomColor: colors.border,
                      borderBottomWidth: idx === predictions.length - 1 ? 0 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{p.distance_label}</Text>
                  <Text style={[styles.metricVal, { color: colors.textPrimary, fontSize: 16, marginTop: 0 }]}>
                    {formatClockTime(p.predicted_time_s)}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 8 }}>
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
  scroll: { padding: 16, gap: 12, paddingBottom: 28 },
  sectionTitle: { fontSize: 16, fontWeight: "700", marginBottom: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  metricGrid: { flexDirection: "row", justifyContent: "space-around" },
  metricItem: { alignItems: "center" },
  metricLabel: { fontSize: 12 },
  metricVal: { fontSize: 19, fontWeight: "700", marginTop: 4, fontVariant: ["tabular-nums"] },
  predList: { gap: 4 },
  predRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 9 },
});
