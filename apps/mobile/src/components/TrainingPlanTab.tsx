import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { ChevronRight, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { ActionButton, Panel } from "./UiPrimitives";
import { PressableScale } from "./motion/PressableScale";
import { formatPaceSeconds } from "../core/format";
import type { HomeSummary } from "../core/types";

interface TrainingPlanTabProps {
  readonly activePlan: HomeSummary["active_plan"];
  readonly onOpenPlanDetail: () => void;
  readonly onOpenAdjustments: () => void;
  readonly onCreateGoal: () => void;
  readonly detectingAdjustments?: boolean;
}

export function TrainingPlanTab({
  activePlan,
  onOpenPlanDetail,
  onOpenAdjustments,
  onCreateGoal,
  detectingAdjustments = false,
}: TrainingPlanTabProps) {
  const { colors } = useTheme();

  if (!activePlan) {
    return (
      <Panel title="周期计划">
        <Text style={[TYPO.body, { color: colors.textSecondary }]}>还没有激活的训练计划。设定目标赛事后自动生成周期课表。</Text>
        <ActionButton label="去设定比赛目标" variant="primary" onPress={onCreateGoal} style={{ marginTop: 14 }} />
      </Panel>
    );
  }

  const phases = activePlan.phases ?? [];
  const currentIdx = phases.findIndex((p) => p.is_current || p.name === activePlan.current_phase);
  const paces = (activePlan.training_paces ?? []).slice(0, 4);
  const pct = activePlan.plan_progress_pct ?? 0;
  const pctText = `${Math.round(pct)}%`;
  const weekDistPct =
    activePlan.target_distance_km && activePlan.target_distance_km > 0
      ? Math.min(100, Math.round(((activePlan.week_actual_distance_km ?? 0) / activePlan.target_distance_km) * 100))
      : null;

  return (
    <Panel
      title="当前周期计划"
      subtitle={`${activePlan.current_phase || "备赛周期"} · 第 ${activePlan.week_index ?? "-"}/${activePlan.total_weeks ?? "-"} 周`}
      right={
        <PressableScale onPress={onOpenPlanDetail} pressEffect="fade" style={styles.headerLink}>
          <Text style={[TYPO.caption, { color: colors.accent, fontWeight: "600" }]}>完整周期</Text>
          <ChevronRight size={14} color={colors.accent} />
        </PressableScale>
      }
    >
      <Text style={[TYPO.title, { color: colors.textPrimary }]} numberOfLines={1}>
        {activePlan.goal_name || "备赛训练计划"}
      </Text>

      {/* Progress + weekly metrics in an inset container */}
      <View style={[styles.progressBox, { backgroundColor: colors.surfaceAlt }]}>
        <View style={styles.progressTop}>
          <View>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>总周期进度</Text>
            <Text style={[TYPO.metric, { color: colors.textPrimary }]}>{pctText}</Text>
          </View>
          <View style={{ flex: 1, alignItems: "flex-end" }}>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>
              本周跑量{" "}
              <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>
                {activePlan.week_actual_distance_km != null ? activePlan.week_actual_distance_km.toFixed(1) : "0.0"} /{" "}
                {activePlan.target_distance_km != null ? activePlan.target_distance_km.toFixed(0) : "--"} 公里
              </Text>
            </Text>
            <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]}>
              负荷{" "}
              <Text style={{ color: colors.textPrimary, fontWeight: "600" }}>
                {activePlan.week_actual_tss != null ? Math.round(activePlan.week_actual_tss) : "0"} /{" "}
                {activePlan.week_planned_tss != null ? Math.round(activePlan.week_planned_tss) : "--"}
              </Text>
              {"  ·  "}
              {activePlan.target_runs ?? "--"} 跑 · {activePlan.target_strength ?? "--"} 力
            </Text>
          </View>
        </View>
        <View style={[styles.track, { backgroundColor: colors.track }]}>
          <View style={[styles.fill, { width: `${Math.max(2, Math.min(100, pct))}%`, backgroundColor: colors.accent }]} />
        </View>
        {weekDistPct != null ? (
          <Text style={[TYPO.label, { color: colors.textMuted, marginTop: 6 }]}>本周跑量达成 {weekDistPct}%</Text>
        ) : null}
      </View>

      {phases.length > 0 ? (
        <View style={styles.phaseWrap}>
          <View style={styles.phaseBarWrap}>
            {phases.map((p, idx) => {
              const isCurrent = p.is_current || p.name === activePlan.current_phase;
              const isDone = currentIdx >= 0 && idx < currentIdx;
              const barColor = isCurrent ? colors.accent : isDone ? colors.success : colors.surfaceAlt;
              return (
                <View key={idx} style={styles.phaseSegCol}>
                  <View style={[styles.phaseSegBar, { backgroundColor: barColor }]} />
                  <Text
                    style={[styles.phaseSegLbl, { color: isCurrent ? colors.textPrimary : colors.textMuted, fontWeight: isCurrent ? "700" : "400" }]}
                    numberOfLines={1}
                  >
                    {p.name}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {paces.length > 0 ? (
        <View style={[styles.paceGrid, { borderTopColor: colors.border }]}>
          {paces.map((tp) => (
            <View key={tp.key || tp.label} style={styles.paceCell}>
              <Text style={[TYPO.caption, { color: colors.textMuted }]} numberOfLines={1}>
                {tp.label}
              </Text>
              <Text style={[TYPO.body, styles.paceVal, { color: colors.textPrimary }]} numberOfLines={1}>
                {formatPaceSeconds(tp.min_s_per_km)}
                {tp.max_s_per_km && tp.max_s_per_km !== tp.min_s_per_km ? `–${formatPaceSeconds(tp.max_s_per_km)}` : ""}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <PressableScale
        disabled={detectingAdjustments}
        onPress={onOpenAdjustments}
        style={[styles.actionRow, { backgroundColor: colors.surfaceAlt }]}
        accessibilityRole="button"
      >
        <View style={styles.actionLeft}>
          {detectingAdjustments ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <SlidersHorizontal size={15} color={colors.accent} />
          )}
          <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>
            {detectingAdjustments ? "正在检测负荷与恢复..." : "动态调整本周负荷"}
          </Text>
        </View>
        <ChevronRight size={16} color={colors.textMuted} />
      </PressableScale>
    </Panel>
  );
}

const styles = StyleSheet.create({
  headerLink: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 32 },
  progressBox: { borderRadius: 12, padding: 12, marginTop: 12 },
  progressTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
  phaseWrap: { marginTop: 14 },
  phaseBarWrap: { flexDirection: "row", gap: 6 },
  phaseSegCol: { flex: 1, gap: 5 },
  phaseSegBar: { height: 4, borderRadius: 2 },
  phaseSegLbl: { fontSize: 11, textAlign: "center" },
  paceGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, rowGap: 10 },
  paceCell: { width: "50%", paddingRight: 10 },
  paceVal: { fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] },
  actionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, borderRadius: 12, paddingHorizontal: 12, marginTop: 14 },
  actionLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
});
