import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Panel, StatStrip } from "./UiPrimitives";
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

const ZONE_COLORS = ["#64748B", "#38BDF8", "#F5A623", "#FF5A1F", "#FF453A"];
const HR_ZONE_NAMES = ["恢复", "有氧", "节奏", "阈值", "极限"];

function formatHrRange(minVal: number | null | undefined, maxVal: number | null | undefined): string {
  const hasMin = typeof minVal === "number" && Number.isFinite(minVal) && minVal > 0;
  const hasMax = typeof maxVal === "number" && Number.isFinite(maxVal) && maxVal > 0;
  if (!hasMin && hasMax) return `< ${Math.round(maxVal + 1)}`;
  if (hasMin && !hasMax) return `≥ ${Math.round(minVal)}`;
  if (hasMin && hasMax) return `${Math.round(minVal)}–${Math.round(maxVal)}`;
  return "未记录";
}

function formatDeltaSec(diffSec: number): string {
  const abs = Math.abs(Math.round(diffSec));
  if (abs < 5) return "已达目标";
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  const clock = `${m}:${String(s).padStart(2, "0")}`;
  return diffSec > 0 ? `比目标慢 ${clock}` : `比目标快 ${clock}`;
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

  let activeZoneMode: "hr" | "pace" = zoneMode;
  if (zoneMode === "hr" && hrZones.length === 0 && paceZones.length > 0) activeZoneMode = "pace";
  if (zoneMode === "pace" && paceZones.length === 0 && hrZones.length > 0) activeZoneMode = "hr";
  const activeZones = (activeZoneMode === "hr" ? hrZones : paceZones).slice(0, 5);

  if (!anchorSlots && predictions.length === 0 && hrZones.length === 0 && paceZones.length === 0) {
    return (
      <Panel title="跑力与区间">
        <Text style={[TYPO.body, { color: colors.textSecondary }]}>
          同步跑步记录后，自动测算跑力、乳酸阈值配速、心率区间与各距离完赛预测。
        </Text>
      </Panel>
    );
  }

  return (
    <View style={styles.stack}>
      {anchorSlots ? (
        <Panel title="核心能力" subtitle="基于近 28 天高质量训练样本综合测算">
          <StatStrip
            items={anchorSlots.map((s) => ({
              label: s.label.split("·")[0]?.trim() ?? s.label,
              value: s.value,
              sub: s.label.includes("·") ? s.label.split("·")[1]?.trim() : undefined,
            }))}
          />
        </Panel>
      ) : null}

      <Panel title="能力趋势">
        <AbilityTrendCard summary={summary} onScrubChange={onScrubChange} />
      </Panel>

      {predictions.length > 0 ? (
        <Panel title="成绩预测" right={summary?.prediction?.confidence ? <Text style={[TYPO.caption, { color: colors.textMuted }]}>置信度 {summary.prediction.confidence}</Text> : undefined}>
          <View style={styles.tableHead}>
            <Text style={[TYPO.caption, styles.colDist, { color: colors.textMuted }]}>距离</Text>
            <Text style={[TYPO.caption, styles.colPace, { color: colors.textMuted }]}>平均配速</Text>
            <Text style={[TYPO.caption, styles.colTime, { color: colors.textMuted }]}>预测用时</Text>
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
            const rowBg = isGoalMatch ? colors.accentSoft : "transparent";
            return (
              <View
                key={`${p.distance_label}-${idx}`}
                style={[
                  styles.predRow,
                  {
                    backgroundColor: rowBg,
                    borderBottomColor: colors.border,
                    borderBottomWidth: idx === Math.min(predictions.length, 4) - 1 ? 0 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <View style={[styles.colDist, { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }]}>
                  <Text style={[TYPO.body, { color: isGoalMatch ? colors.accent : colors.textPrimary, fontWeight: isGoalMatch ? "700" : "500" }]}>
                    {p.distance_label}
                  </Text>
                  {deltaSec != null ? (
                    <Text style={[TYPO.label, { color: deltaSec <= 0 ? colors.success : colors.warning }]} numberOfLines={1}>
                      {formatDeltaSec(deltaSec)}
                    </Text>
                  ) : null}
                </View>
                <Text style={[TYPO.sm, styles.colPace, styles.tabular, { color: colors.textSecondary }]}>
                  {p.pace_s_per_km ? formatPaceSeconds(p.pace_s_per_km) : "未记录"}
                </Text>
                <Text style={[TYPO.metric, styles.colTime, { color: isGoalMatch ? colors.accent : colors.textPrimary, fontSize: 18 }]}>
                  {formatClockTime(p.predicted_time_s)}
                </Text>
              </View>
            );
          })}
        </Panel>
      ) : null}

      {activeZones.length > 0 ? (
        <Panel
          title="训练区间"
          subtitle={activeZoneMode === "hr" && zones?.hr_scheme_label ? zones.hr_scheme_label : undefined}
          right={
            hrZones.length > 0 && paceZones.length > 0 ? (
              <View style={styles.zoneSegWrap}>
                <SegmentedControl
                  compact
                  fullWidth={false}
                  value={activeZoneMode}
                  onChange={setZoneMode}
                  options={[
                    { value: "hr", label: "心率" },
                    { value: "pace", label: "配速" },
                  ]}
                />
              </View>
            ) : undefined
          }
        >
          {activeZones.map((z, idx) => {
            const rawName = (z.name ?? "").trim();
            const zoneName =
              activeZoneMode === "hr" && (!rawName || /^z\d+$/i.test(rawName)) ? HR_ZONE_NAMES[idx] ?? "" : rawName;
            return (
              <View
                key={`${activeZoneMode}-${idx}`}
                style={[
                  styles.zoneRow,
                  { borderBottomColor: colors.border, borderBottomWidth: idx === activeZones.length - 1 ? 0 : StyleSheet.hairlineWidth },
                ]}
              >
                <View style={[styles.zoneBadge, { backgroundColor: ZONE_COLORS[idx % ZONE_COLORS.length] }]}>
                  <Text style={styles.zoneBadgeTxt}>Z{z.zone}</Text>
                </View>
                <Text style={[TYPO.body, { color: colors.textPrimary, flex: 1, fontWeight: "500" }]} numberOfLines={1}>
                  {zoneName || `区间 ${z.zone}`}
                </Text>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                  {activeZoneMode === "hr"
                    ? formatHrRange(z.min_value, z.max_value)
                    : `${formatPaceSeconds(z.min_value)}–${formatPaceSeconds(z.max_value)}`}
                  {activeZoneMode === "hr" ? <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> 次/分</Text> : null}
                </Text>
              </View>
            );
          })}
        </Panel>
      ) : null}

      <ThresholdHistoryCard />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  tableHead: { flexDirection: "row", alignItems: "center", paddingBottom: 8 },
  predRow: { flexDirection: "row", alignItems: "center", paddingVertical: 11, paddingHorizontal: 8, marginHorizontal: -8, borderRadius: 8 },
  colDist: { flex: 1.25, minWidth: 0 },
  colPace: { width: 74, textAlign: "right" },
  colTime: { width: 80, textAlign: "right" },
  tabular: { fontVariant: ["tabular-nums"] },
  zoneSegWrap: { width: 128 },
  zoneRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingVertical: 8 },
  zoneBadge: { width: 34, height: 26, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  zoneBadgeTxt: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
});
