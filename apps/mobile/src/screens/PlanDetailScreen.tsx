import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { formatPaceSeconds } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function PlanDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { summary } = useAppData();
  const plan = summary?.active_plan;

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <Card>
        <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "700" }}>当前备赛计划</Text>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {plan?.goal_name || "尚未生成训练计划"}
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 14, marginTop: 6 }}>
          当前阶段：{plan?.current_phase || "--"} · 第 {plan?.week_index ?? "-"} / {plan?.total_weeks ?? "-"} 周
          {plan?.plan_progress_pct ? ` · 总进度 ${Math.round(plan.plan_progress_pct)}%` : ""}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>
          本周跑量：{plan?.week_actual_distance_km?.toFixed(1) ?? "0.0"} / {plan?.target_distance_km ?? "--"} km
          {" · "}TSS {plan?.week_actual_tss ? Math.round(plan.week_actual_tss) : 0} /{" "}
          {plan?.week_planned_tss ? Math.round(plan.week_planned_tss) : "--"}
        </Text>
      </Card>

      <Card>
        <Text style={[styles.section, { color: colors.textPrimary }]}>周期阶段</Text>
        {plan?.phases?.length ? (
          <View style={{ gap: 6 }}>
            {plan.phases.map((p, idx) => (
              <View key={idx} style={[styles.phaseRow, { borderBottomColor: colors.border }]}>
                <View>
                  <Text style={{ color: p.is_current ? colors.accent : colors.textPrimary, fontWeight: "600", fontSize: 15 }}>
                    {p.name}
                  </Text>
                  {p.target_weekly_distance_km ? (
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                      目标周跑量 ~{p.target_weekly_distance_km} km
                    </Text>
                  ) : null}
                </View>
                <Text style={{ color: p.is_current ? colors.accent : colors.textMuted, fontSize: 13 }}>
                  {p.status || (p.weeks ? `${p.weeks} 周` : "待开始")}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            完成目标设置后，系统将自动划分基础期、提升期、专项期与减量期。
          </Text>
        )}
      </Card>

      {plan?.training_paces?.length ? (
        <Card>
          <Text style={[styles.section, { color: colors.textPrimary }]}>训练配速区间</Text>
          <View style={{ gap: 6 }}>
            {plan.training_paces.map((tp) => (
              <View key={tp.key || tp.label} style={[styles.phaseRow, { borderBottomColor: colors.border }]}>
                <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 14 }}>{tp.label}</Text>
                <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 14 }}>
                  {formatPaceSeconds(tp.min_s_per_km)}
                  {tp.max_s_per_km && tp.max_s_per_km !== tp.min_s_per_km
                    ? ` – ${formatPaceSeconds(tp.max_s_per_km)}`
                    : ""}{" "}
                  /km
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <Pressable
        onPress={() => navigation.navigate("PlanAdjustments")}
        style={[styles.btn, { backgroundColor: colors.accent }]}
      >
        <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 15 }}>
          查看动态调整建议
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12 },
  title: { fontSize: 20, fontWeight: "700", marginTop: 4 },
  section: { fontSize: 16, fontWeight: "700", marginBottom: 8 },
  phaseRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  btn: { paddingVertical: 13, borderRadius: 12, alignItems: "center" },
});
