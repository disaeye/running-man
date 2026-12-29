import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Flag, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { PressableScale } from "./motion/PressableScale";
import type { HomeSummary } from "../core/types";

interface TrainingPlanTabProps {
  readonly activePlan: HomeSummary["active_plan"];
  readonly onOpenPlanDetail: () => void;
  readonly onOpenAdjustments: () => void;
  readonly onCreateGoal: () => void;
}

export function TrainingPlanTab({
  activePlan,
  onOpenPlanDetail,
  onOpenAdjustments,
  onCreateGoal,
}: TrainingPlanTabProps) {
  const { colors } = useTheme();

  if (!activePlan) {
    return (
      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>还没有激活的训练计划</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>
          先设定一场目标比赛（如半马或全马），系统会根据你的历史能力自动划分基础期、提升期、专项期与减量期。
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
  const currentIdx = phases.findIndex((p) => p.name === activePlan.current_phase);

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
      </Text>
      <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 4 }]}>
        本周目标：{activePlan.target_distance_km ?? "--"} km · {activePlan.target_runs ?? "--"} 次跑步 ·{" "}
        {activePlan.target_strength ?? "--"} 次力量
      </Text>

      {phases.length > 0 ? (
        <View style={styles.railWrap}>
          <View style={[styles.railLine, { backgroundColor: colors.border }]} />
          <View style={styles.railNodes}>
            {phases.map((p, idx) => {
              const isCurrent = p.name === activePlan.current_phase;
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

      <PressableScale
        onPress={onOpenAdjustments}
        style={[styles.btnSolid, { backgroundColor: colors.accent, marginTop: 18 }]}
      >
        <SlidersHorizontal size={15} color={colors.onAccent} />
        <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>动态调整本周负荷</Text>
      </PressableScale>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  railWrap: { marginTop: 18, position: "relative" },
  railLine: { position: "absolute", left: 16, right: 16, top: 6, height: 2 },
  railNodes: { flexDirection: "row", justifyContent: "space-between" },
  railStep: { alignItems: "center", flex: 1 },
  railDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  btnSolid: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
});
