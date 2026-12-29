import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { Intensity28dCard } from "./AnalysisInsightsCards";
import { AbilityTrendCard } from "./AbilityTrendCard";
import { ThresholdHistoryCard } from "./ThresholdHistoryCard";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";
import { formatClockTime, formatPaceSeconds } from "../core/format";
import type { HomeSummary } from "../core/types";

interface ZoneItem {
  readonly zone: number | string;
  readonly name?: string | null;
  readonly min_value?: number | null;
  readonly max_value?: number | null;
  readonly min_pct?: number | null;
  readonly max_pct?: number | null;
}

interface ZonesResponse {
  readonly hr_scheme_label?: string | null;
  readonly hr_max?: number | null;
  readonly lthr?: number | null;
  readonly threshold_pace?: number | null;
  readonly hr_zones?: readonly ZoneItem[];
  readonly pace_zones?: readonly ZoneItem[];
}

const ZONE_COLORS = ["#64748B", "#22C55E", "#3B82F6", "#F59E0B", "#EF4444"];

export function AnalysisPerformanceTab({
  summary,
  onScrubChange,
}: {
  readonly summary: HomeSummary | null;
  readonly onScrubChange?: (s: boolean) => void;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [zones, setZones] = useState<ZonesResponse | null>(null);

  useEffect(() => {
    void fetchWithCache<ZonesResponse>("insights_zones", "/insights/zones")
      .then((res) => setZones(res.data ?? null))
      .catch(() => null);
  }, [revision]);

  const ability = summary?.ability;
  const grade = summary?.grade;
  const predictions = summary?.prediction?.predictions ?? [];
  const hrZones = zones?.hr_zones ?? [];
  const paceZones = zones?.pace_zones ?? [];

  return (
    <View style={styles.stack}>
      <Card variant="hero">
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
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>跑力</Text>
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
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>最大摄氧量</Text>
          </View>
        </View>
      </Card>

      <AbilityTrendCard onScrubChange={onScrubChange} />

      <Card>
        <View style={styles.rowBetween}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>比赛成绩预测</Text>
          {summary?.prediction?.confidence ? (
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>置信度 {summary.prediction.confidence}</Text>
          ) : null}
        </View>
        {predictions.length > 0 ? (
          <View style={{ marginTop: 6 }}>
            {predictions.map((p, idx) => (
              <View
                key={`${p.distance_label}-${idx}`}
                style={[
                  styles.listRow,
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
                      {formatPaceSeconds(p.pace_s_per_km)}/公里
                    </Text>
                  ) : null}
                  <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary, minWidth: 74, textAlign: "right" }]}>
                    {formatClockTime(p.predicted_time_s)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted, marginTop: 6 }]}>
            同步跑步数据后显示成绩预测
          </Text>
        )}
      </Card>

      {hrZones.length > 0 || paceZones.length > 0 ? (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>训练心率与配速区间</Text>
            {zones?.hr_scheme_label ? (
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>{zones.hr_scheme_label}</Text>
            ) : null}
          </View>
          {hrZones.length > 0 ? (
            <View style={{ marginTop: 10, gap: 6 }}>
              {hrZones.slice(0, 5).map((z, idx) => {
                const dotColor = ZONE_COLORS[idx % ZONE_COLORS.length]!;
                return (
                  <View key={`hr-${idx}`} style={styles.zoneRow}>
                    <View style={[styles.dot, { backgroundColor: dotColor }]} />
                    <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600", width: 88 }]}>
                      {z.zone}区 {z.name ?? ""}
                    </Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, flex: 1, textAlign: "right" }]}>
                      {z.min_value != null && z.max_value != null
                        ? `${Math.round(z.min_value)}–${Math.round(z.max_value)} 次/分`
                        : "--"}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
          {paceZones.length > 0 ? (
            <View style={[styles.paceChips, { borderTopColor: colors.border }]}>
              {paceZones.slice(0, 5).map((pz, idx) => (
                <View key={`pz-${idx}`} style={[styles.paceChip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                  <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>
                    {pz.name || `${pz.zone}区`}
                  </Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                    {formatPaceSeconds(pz.min_value)}
                    {pz.max_value && pz.max_value !== pz.min_value ? `–${formatPaceSeconds(pz.max_value)}` : ""}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      <Intensity28dCard points={summary?.intensity_28d} />
      <ThresholdHistoryCard />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  gradePill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  metricGrid: { flexDirection: "row", alignItems: "center" },
  metricItem: { flex: 1, alignItems: "center" },
  vDivider: { width: StyleSheet.hairlineWidth, height: 34 },
  listRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 11 },
  predRight: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  zoneRow: { flexDirection: "row", alignItems: "center", paddingVertical: 3 },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  paceChips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  paceChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
});
