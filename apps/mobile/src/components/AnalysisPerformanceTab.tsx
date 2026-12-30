import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SegmentedControl } from "./motion/SegmentedControl";
import { AbilityTrendCard } from "./AbilityTrendCard";
import { ThresholdHistoryCard } from "./ThresholdHistoryCard";
import { fetchWithCache } from "../services/api-client";
import { normalizeActivity } from "../core/api-normalize";
import { useAppData } from "../context/AppDataContext";
import { addDaysIso, formatClockTime, formatPaceSeconds, localTodayIso } from "../core/format";
import { resolveAbilityAnchorSlots } from "../core/slot-resolvers";
import type { ActivitySummary, HomeSummary } from "../core/types";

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
  const [recentActs, setRecentActs] = useState<ActivitySummary[]>([]);
  const [zoneMode, setZoneMode] = useState<"hr" | "pace">("hr");

  useEffect(() => {
    void fetchWithCache<ZonesResponse>("insights_zones", "/insights/zones", {
      onUpdate: (fresh) => setZones(fresh ?? null),
    })
      .then((res) => setZones(res.data ?? null))
      .catch(() => null);
    const toIso = summary?.today ?? localTodayIso();
    void fetchWithCache<ActivitySummary[]>("perf_acts_28", `/activities?from=${addDaysIso(toIso, -28)}&to=${toIso}`, {
      onUpdate: (fresh) => setRecentActs(Array.isArray(fresh) ? fresh.map(normalizeActivity) : []),
    })
      .then((res) => setRecentActs(Array.isArray(res.data) ? res.data.map(normalizeActivity) : []))
      .catch(() => setRecentActs([]));
  }, [summary?.today, revision]);

  const anchorSlots = useMemo(() => resolveAbilityAnchorSlots(summary, recentActs), [summary, recentActs]);
  const predictions = summary?.prediction?.predictions ?? [];
  const hrZones = zones?.hr_zones ?? [];
  const paceZones = zones?.pace_zones ?? [];
  const primaryGoal = summary?.goals?.find((g) => g.status !== "completed" && g.target_date) ?? summary?.goals?.[0];

  const activeZoneMode: "hr" | "pace" =
    zoneMode === "hr" && hrZones.length === 0 && paceZones.length > 0
      ? "pace"
      : zoneMode === "pace" && paceZones.length === 0 && hrZones.length > 0
        ? "hr"
        : zoneMode;
  const activeZones = (activeZoneMode === "hr" ? hrZones : paceZones).slice(0, 5);

  if (!anchorSlots && predictions.length === 0 && hrZones.length === 0 && paceZones.length === 0) {
    return (
      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>尚无跑步能力样本</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6, lineHeight: 20 }]}>
          同步跑步记录后，自动测算跑力、乳酸阈值配速、心率区间与各距离完赛预测。
        </Text>
      </Card>
    );
  }

  return (
    <View style={styles.stack}>
      {anchorSlots ? (
        <View style={[styles.anchorStrip, { borderBottomColor: colors.border }]}>
          {anchorSlots.map((sl, idx) => (
            <View
              key={sl.label}
              style={[
                styles.anchorCol,
                idx === 1 ? { alignItems: "center" } : idx === 2 ? { alignItems: "flex-end" } : undefined,
              ]}
            >
              <Text
                style={[styles.anchorNum, { color: colors.textPrimary }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.74}
                maxFontSizeMultiplier={1.15}
              >
                {sl.value}
                {sl.unit ? <Text style={[styles.unitInline, { color: colors.textMuted }]}> {sl.unit}</Text> : null}
              </Text>
              <Text style={[styles.anchorLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {sl.label}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <AbilityTrendCard summary={summary} onScrubChange={onScrubChange} />

      {predictions.length > 0 ? (
        <View style={styles.section}>
          <View style={[styles.rowBetween, { marginBottom: 6 }]}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>成绩预测</Text>
            {summary?.prediction?.confidence ? (
              <Text style={[styles.meta, { color: colors.textMuted }]}>置信度 {summary.prediction.confidence}</Text>
            ) : null}
          </View>
          {predictions.slice(0, 4).map((p, idx) => {
            const isGoalMatch =
              primaryGoal?.target_time_s != null &&
              primaryGoal.distance_m != null &&
              Math.abs((p.distance_m ?? 0) - primaryGoal.distance_m) < 1500;
            const deltaSec =
              isGoalMatch && p.predicted_time_s != null && primaryGoal?.target_time_s != null
                ? p.predicted_time_s - primaryGoal.target_time_s
                : null;
            return (
              <View
                key={`${p.distance_label}-${idx}`}
                style={[
                  styles.predRow,
                  {
                    borderBottomColor: colors.border,
                    borderBottomWidth: idx === Math.min(predictions.length, 4) - 1 ? 0 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <View style={styles.predLeft}>
                  <Text style={[TYPO.body, { color: isGoalMatch ? colors.accent : colors.textPrimary, fontWeight: isGoalMatch ? "700" : "500" }]}>
                    {p.distance_label}
                  </Text>
                  {deltaSec != null ? (
                    <Text style={[styles.predDelta, { color: deltaSec <= 0 ? colors.success : colors.warning }]}>
                      距目标 {formatDeltaSec(deltaSec)}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.predRight}>
                  <Text style={[styles.predPace, { color: colors.textMuted }]}>
                    {p.pace_s_per_km ? formatPaceSeconds(p.pace_s_per_km) : "--"}
                  </Text>
                  <Text style={[styles.predTime, { color: isGoalMatch ? colors.accent : colors.textPrimary }]}>
                    {formatClockTime(p.predicted_time_s)}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {activeZones.length > 0 ? (
        <View style={[styles.section, { paddingTop: 18, borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
          <View style={[styles.rowBetween, { marginBottom: 8 }]}>
            <View>
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>训练区间</Text>
              {zones?.hr_scheme_label && activeZoneMode === "hr" ? (
                <Text style={[styles.meta, { color: colors.textMuted, marginTop: 2 }]}>{zones.hr_scheme_label}</Text>
              ) : null}
            </View>
            {hrZones.length > 0 && paceZones.length > 0 ? (
              <View style={styles.zoneSegWrap}>
                <SegmentedControl
                  compact
                  value={activeZoneMode}
                  onChange={setZoneMode}
                  options={[
                    { value: "hr", label: "心率" },
                    { value: "pace", label: "配速" },
                  ]}
                />
              </View>
            ) : null}
          </View>
          {activeZones.map((z, idx) => (
            <View
              key={`${activeZoneMode}-${idx}`}
              style={[
                styles.zoneRow,
                {
                  borderBottomColor: colors.border,
                  borderBottomWidth: idx === activeZones.length - 1 ? 0 : StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View style={[styles.dot, { backgroundColor: ZONE_COLORS[idx % ZONE_COLORS.length] }]} />
              <Text style={[TYPO.sm, { color: colors.textSecondary, flex: 1 }]} numberOfLines={1}>
                {z.zone}区{z.name ? ` · ${z.name}` : ""}
              </Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                {activeZoneMode === "hr"
                  ? `${z.min_value ?? "--"}–${z.max_value ?? "--"} 次/分`
                  : `${formatPaceSeconds(z.min_value)}–${formatPaceSeconds(z.max_value)}`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <ThresholdHistoryCard />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 20 },
  section: {},
  sectionTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  meta: { fontSize: 11, fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  anchorStrip: { flexDirection: "row", paddingTop: 4, paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  anchorCol: { flex: 1, minWidth: 0 },
  anchorNum: { fontSize: 25, lineHeight: 29, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"], includeFontPadding: false },
  unitInline: { fontSize: 11, fontWeight: "400" },
  anchorLbl: { fontSize: 11, marginTop: 4, includeFontPadding: false },
  predRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 12, gap: 10 },
  predLeft: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 },
  predDelta: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  predRight: { flexDirection: "row", alignItems: "baseline", gap: 14 },
  predPace: { fontSize: 12, fontVariant: ["tabular-nums"] },
  predTime: { fontSize: 18, fontWeight: "700", letterSpacing: -0.3, minWidth: 74, textAlign: "right", fontVariant: ["tabular-nums"] },
  zoneSegWrap: { width: 116 },
  zoneRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
