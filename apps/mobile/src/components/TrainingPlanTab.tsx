import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Flag, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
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
      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>还没有激活的训练计划</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>
          设定目标赛事后生成周期计划
        </Text>
        <PressableScale
          onPress={onCreateGoal}
          style={[styles.btnSolid, { backgroundColor: colors.accent, marginTop: 18 }]}
        >
          <Flag size={15} color={colors.onAccent} />
          <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
            去创建比赛目标
          </Text>
        </PressableScale>
      </Card>
    );
  }

  const phases = activePlan.phases ?? [];
  const currentIdx = phases.findIndex((p) => p.is_current || p.name === activePlan.current_phase);
  const paces = activePlan.training_paces ?? [];

  return (
    <Card>
      <View style={styles.rowBetween}>
        <Text style={[TYPO.heading, { color: colors.textPrimary, flex: 1 }]}>
          {activePlan.goal_name || "备赛训练计划"}
        </Text>
        <PressableScale onPress={onOpenPlanDetail}>
          <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>完整周期 ›</Text>
        </PressableScale>
      </View>

      <Text style={[TYPO.body, styles.tabular, { color: colors.textSecondary, marginTop: 6 }]}>
        {activePlan.current_phase
          ? `${activePlan.current_phase} · 第 ${activePlan.week_index ?? "-"} / ${activePlan.total_weeks ?? "-"} 周`
          : "周期进行中"}
        {activePlan.plan_progress_pct !== null && activePlan.plan_progress_pct !== undefined
          ? ` · 总进度 ${Math.round(activePlan.plan_progress_pct)}%`
          : ""}
      </Text>

      <View style={[styles.weekBox, { backgroundColor: colors.surfaceAlt }]}>
        <View style={styles.weekCell}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700", includeFontPadding: false }]}>
            {activePlan.week_actual_distance_km !== null && activePlan.week_actual_distance_km !== undefined
              ? `${activePlan.week_actual_distance_km.toFixed(1)}`
              : "0.0"}
            {" / "}
            {activePlan.target_distance_km !== null && activePlan.target_distance_km !== undefined
              ? `${activePlan.target_distance_km.toFixed(0)} 公里`
              : "--"}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>本周跑量</Text>
        </View>
        <View style={styles.weekCell}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700", includeFontPadding: false }]}>
            {activePlan.week_actual_tss !== null && activePlan.week_actual_tss !== undefined
              ? `${Math.round(activePlan.week_actual_tss)}`
              : "0"}
            {" / "}
            {activePlan.week_planned_tss !== null && activePlan.week_planned_tss !== undefined
              ? `${Math.round(activePlan.week_planned_tss)}`
              : "--"}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>本周负荷</Text>
        </View>
        <View style={styles.weekCell}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700", includeFontPadding: false }]}>
            {activePlan.target_runs ?? "--"} 跑 / {activePlan.target_strength ?? "--"} 力
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>周课次安排</Text>
        </View>
      </View>

      {phases.length > 0 ? (
        <View style={styles.railWrap}>
          <View style={[styles.railLine, { backgroundColor: colors.border }]} />
          <View style={styles.railNodes}>
            {phases.map((p, idx) => {
              const isCurrent = p.is_current || p.name === activePlan.current_phase;
              const isDone = currentIdx >= 0 && idx < currentIdx;
              const dotColor = isCurrent ? colors.accent : isDone ? colors.success : colors.surfaceAlt;
              return (
                <View key={idx} style={styles.railStep}>
                  <View
                    style={[
                      styles.railDot,
                      {
                        backgroundColor: dotColor,
                        borderColor: isCurrent ? colors.accent : isDone ? colors.success : colors.border,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      TYPO.sm,
                      {
                        color: isCurrent ? colors.textPrimary : colors.textMuted,
                        fontWeight: isCurrent ? "700" : "500",
                        marginTop: 8,
                      },
                    ]}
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
        <View style={styles.paceWrap}>
          {paces.slice(0, 5).map((tp) => (
            <View key={tp.key || tp.label} style={[styles.paceChip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
              <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>{tp.label}</Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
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
        style={[styles.btnSolid, { backgroundColor: colors.accent, marginTop: 18 }]}
      >
        {detectingAdjustments ? (
          <ActivityIndicator size="small" color={colors.onAccent} />
        ) : (
          <SlidersHorizontal size={15} color={colors.onAccent} />
        )}
        <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
          {detectingAdjustments ? "正在检测负荷与恢复..." : "动态调整本周负荷"}
        </Text>
      </PressableScale>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  weekBox: { flexDirection: "row", borderRadius: 12, paddingVertical: 10, paddingHorizontal: 6, marginTop: 12 },
  weekCell: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 2 },
  railWrap: { marginTop: 18, position: "relative" },
  railLine: { position: "absolute", left: 16, right: 16, top: 6, height: 2 },
  railNodes: { flexDirection: "row", justifyContent: "space-between" },
  railStep: { alignItems: "center", flex: 1 },
  railDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  paceWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 },
  paceChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
  btnSolid: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
});
