import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Flag, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "./Card";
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
        <Text style={[styles.planTitle, { color: colors.textPrimary }]}>还没有激活的训练计划</Text>
        <Text style={[styles.itemMeta, { color: colors.textSecondary, marginTop: 8, lineHeight: 20 }]}>
          先设定一场目标比赛（如半马或全马），系统会根据你的历史能力自动划分基础期、提升期、专项期与减量期。
        </Text>
        <Pressable
          onPress={onCreateGoal}
          style={[styles.btnSolid, { backgroundColor: colors.accent, marginTop: 16 }]}
        >
          <Flag size={15} color={colors.onAccent} />
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 14 }}>
            去创建比赛目标
          </Text>
        </Pressable>
      </Card>
    );
  }

  return (
    <Card>
      <Text style={[styles.subHeading, { color: colors.textMuted, marginBottom: 4 }]}>当前训练周期</Text>
      <Text style={[styles.planTitle, { color: colors.textPrimary }]}>
        {activePlan.goal_name || "备赛训练计划"}
      </Text>
      <Text style={[styles.itemMeta, { color: colors.textSecondary, marginTop: 6 }]}>
        {activePlan.current_phase
          ? `${activePlan.current_phase} · 第 ${activePlan.week_index ?? "-"} / ${activePlan.total_weeks ?? "-"} 周`
          : "周期进行中"}
      </Text>
      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
        本周目标：{activePlan.target_distance_km ?? "--"} km · {activePlan.target_runs ?? "--"} 次跑步 ·{" "}
        {activePlan.target_strength ?? "--"} 次力量
      </Text>

      {activePlan.phases?.length ? (
        <View style={styles.phaseChips}>
          {activePlan.phases.map((p, idx) => (
            <View
              key={idx}
              style={[
                styles.phaseChip,
                {
                  backgroundColor:
                    p.name === activePlan.current_phase ? colors.accentSoft : colors.surfaceAlt,
                  borderColor:
                    p.name === activePlan.current_phase ? colors.accent : colors.border,
                },
              ]}
            >
              <Text
                style={{
                  color: p.name === activePlan.current_phase ? colors.accent : colors.textSecondary,
                  fontSize: 12,
                  fontWeight: "600",
                }}
              >
                {p.name}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.actionRow}>
        <Pressable onPress={onOpenPlanDetail} style={[styles.btnOutline, { borderColor: colors.border }]}>
          <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>查看完整周期</Text>
        </Pressable>
        <Pressable onPress={onOpenAdjustments} style={[styles.btnSolid, { backgroundColor: colors.accent }]}>
          <SlidersHorizontal size={14} color={colors.onAccent} />
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 13 }}>动态调整</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  subHeading: { fontSize: 12, fontWeight: "600" },
  itemMeta: { fontSize: 13, fontVariant: ["tabular-nums"] },
  planTitle: { fontSize: 19, fontWeight: "700" },
  phaseChips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  phaseChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnOutline: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  btnSolid: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
