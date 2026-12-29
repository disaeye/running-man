import React, { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { SparkChart } from "../components/SparkChart";
import { CoachFab } from "../components/CoachFab";
import { fetchWithCache } from "../services/api-client";
import type { PmcPoint } from "../core/types";
import { formatClockTime, formatPaceSeconds } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function AnalysisScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { summary, refreshing, refresh } = useAppData();
  const [rangeDays, setRangeDays] = useState<14 | 28 | 90>(28);
  const [pmcPoints, setPmcPoints] = useState<PmcPoint[]>([]);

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
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
      >
        <View style={styles.rangeRow}>
          {([14, 28, 90] as const).map((days) => (
            <Pressable
              key={days}
              onPress={() => setRangeDays(days)}
              style={[
                styles.rangePill,
                {
                  backgroundColor: rangeDays === days ? colors.accentSoft : colors.surface,
                  borderColor: rangeDays === days ? colors.accent : colors.border,
                },
              ]}
            >
              <Text
                style={{
                  color: rangeDays === days ? colors.accent : colors.textSecondary,
                  fontWeight: "600",
                  fontSize: 13,
                }}
              >
                近 {days} 天
              </Text>
            </Pressable>
          ))}
        </View>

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
              {predictions.map((p) => (
                <View key={p.distance_label} style={[styles.predRow, { borderBottomColor: colors.border }]}>
                  <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{p.distance_label}</Text>
                  <Text style={[styles.metricVal, { color: colors.textPrimary, fontSize: 16 }]}>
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

      <CoachFab
        onPress={() =>
          navigation.navigate("Coach", {
            contextLabel: "训练负荷与能力分析",
            initialPrompts: [
              "为什么最近感觉越来越累？",
              "我现在的体能和恢复趋势有什么变化？",
              "按当前能力预测，距离目标比赛成绩还有多少差距？",
            ],
          })
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 88 },
  rangeRow: { flexDirection: "row", gap: 8 },
  rangePill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  sectionTitle: { fontSize: 16, fontWeight: "700", marginBottom: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  metricGrid: { flexDirection: "row", justifyContent: "space-around" },
  metricItem: { alignItems: "center" },
  metricLabel: { fontSize: 12 },
  metricVal: { fontSize: 19, fontWeight: "700", marginTop: 4, fontVariant: ["tabular-nums"] },
  predList: { gap: 8 },
  predRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
