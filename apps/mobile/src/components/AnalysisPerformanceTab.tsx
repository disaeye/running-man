import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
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
}

interface ZonesResponse {
  readonly hr_scheme_label?: string | null;
  readonly hr_zones?: readonly ZoneItem[];
  readonly pace_zones?: readonly ZoneItem[];
}

const ZONE_COLORS = ["#64748B", "#60A5FA", "#30D158", "#FF5A1F", "#FF453A"];

function formatDeltaSec(diffSec: number): string {
  const sign = diffSec >= 0 ? "+" : "-";
  const abs = Math.abs(Math.round(diffSec));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return `${sign}${m}:${String(s).padStart(2, "0")}`;
}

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
  const primaryGoal = summary?.goals?.find((g) => g.status !== "completed" && g.target_date) ?? summary?.goals?.[0];

  return (
    <View style={styles.stack}>
      {/* Borderless Ability Anchor Strip directly on black canvas */}
      <View style={[styles.anchorStrip, { borderBottomColor: colors.border }]}>
        <View style={styles.anchorCol}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]}>
            {ability?.vdot ? ability.vdot.toFixed(1) : "--"}
          </Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]} numberOfLines={1}>
            跑力{grade?.grade ? ` · ${grade.grade}` : ""}
          </Text>
        </View>
        <View style={styles.anchorCol}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]}>
            {formatPaceSeconds(ability?.threshold_pace_sec)}
          </Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]} numberOfLines={1}>
            乳酸阈值配速
          </Text>
        </View>
        <View style={[styles.anchorCol, { alignItems: "flex-end" }]}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]}>
            {ability?.vo2max ? ability.vo2max.toFixed(1) : "--"}
          </Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]} numberOfLines={1}>
            最大摄氧量
          </Text>
        </View>
      </View>

      <AbilityTrendCard onScrubChange={onScrubChange} />

      {/* 2x2 Race Prediction Matrix linked with Primary Goal */}
      <View>
        <View style={[styles.rowBetween, { marginBottom: 8 }]}>
          <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>比赛成绩预测</Text>
          {summary?.prediction?.confidence ? (
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>置信度 {summary.prediction.confidence}</Text>
          ) : null}
        </View>
        {predictions.length > 0 ? (
          <View style={styles.predGrid}>
            {predictions.slice(0, 4).map((p, idx) => {
              const isGoalMatch =
                primaryGoal?.target_time_s != null &&
                primaryGoal.distance_m != null &&
                Math.abs((p.distance_m ?? 0) - primaryGoal.distance_m) < 1500;
              const deltaSec = isGoalMatch && p.predicted_time_s != null && primaryGoal?.target_time_s != null
                ? p.predicted_time_s - primaryGoal.target_time_s
                : null;
              return (
                <Card key={`${p.distance_label}-${idx}`} style={styles.predTile}>
                  <Text style={[styles.predDist, { color: colors.textMuted }]}>{p.distance_label}</Text>
                  <Text style={[styles.predTime, { color: isGoalMatch ? colors.accent : colors.textPrimary }]}>
                    {formatClockTime(p.predicted_time_s)}
                  </Text>
                  <Text style={[styles.predPace, { color: colors.textMuted }]} numberOfLines={1}>
                    {p.pace_s_per_km ? `配速 ${formatPaceSeconds(p.pace_s_per_km)}` : "--"}
                    {deltaSec != null ? ` · 距目标 ${formatDeltaSec(deltaSec)}` : ""}
                  </Text>
                </Card>
              );
            })}
          </View>
        ) : (
          <Card>
            <Text style={[TYPO.body, { color: colors.textMuted }]}>同步跑步数据后显示成绩预测</Text>
          </Card>
        )}
      </View>

      {hrZones.length > 0 || paceZones.length > 0 ? (
        <Card>
          <View style={[styles.rowBetween, { marginBottom: 8 }]}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>心率与配速区间</Text>
            {zones?.hr_scheme_label ? (
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>{zones.hr_scheme_label}</Text>
            ) : null}
          </View>
          {hrZones.slice(0, 5).map((z, idx) => (
            <View
              key={`hr-${idx}`}
              style={[
                styles.zoneRow,
                { borderBottomColor: colors.border, borderBottomWidth: idx === Math.min(hrZones.length, 5) - 1 ? 0 : StyleSheet.hairlineWidth },
              ]}
            >
              <View style={[styles.dot, { backgroundColor: ZONE_COLORS[idx % ZONE_COLORS.length] }]} />
              <Text style={[TYPO.sm, { color: colors.textSecondary, flex: 1 }]}>
                {z.zone}区 {z.name ?? ""}
              </Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                {z.min_value != null && z.max_value != null ? `${Math.round(z.min_value)}–${Math.round(z.max_value)}` : "--"}
                <Text style={{ color: colors.textMuted, fontWeight: "400" }}> 次/分</Text>
              </Text>
            </View>
          ))}
          {paceZones.length > 0 ? (
            <View style={[styles.paceRowWrap, { borderTopColor: colors.border }]}>
              {paceZones.slice(0, 5).map((pz, idx) => (
                <View key={`pz-${idx}`} style={styles.paceInline}>
                  <Text style={[styles.paceLbl, { color: colors.textMuted }]}>{pz.name || `${pz.zone}区`}</Text>
                  <Text style={[styles.paceVal, { color: colors.textPrimary }]}>
                    {formatPaceSeconds(pz.min_value)}
                    {pz.max_value && pz.max_value !== pz.min_value ? `–${formatPaceSeconds(pz.max_value)}` : ""}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      <ThresholdHistoryCard />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  anchorStrip: { flexDirection: "row", paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  anchorCol: { flex: 1, minWidth: 0 },
  anchorNum: { fontSize: 26, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  anchorLbl: { fontSize: 12, marginTop: 3 },
  predGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  predTile: { width: "48%", flexGrow: 1, padding: 14, minWidth: 0 },
  predDist: { fontSize: 12 },
  predTime: { fontSize: 22, fontWeight: "700", letterSpacing: -0.5, marginVertical: 4, fontVariant: ["tabular-nums"] },
  predPace: { fontSize: 11, fontVariant: ["tabular-nums"] },
  zoneRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 8 },
  paceRowWrap: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  paceInline: { minWidth: "28%" },
  paceLbl: { fontSize: 11 },
  paceVal: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"], marginTop: 1 },
});
