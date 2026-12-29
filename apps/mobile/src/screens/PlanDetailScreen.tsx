import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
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
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>
          本周目标：{plan?.target_distance_km ?? "--"} km · {plan?.target_runs ?? "--"} 次跑步 ·{" "}
          {plan?.target_strength ?? "--"} 次力量
        </Text>
      </Card>

      <Card>
        <Text style={[styles.section, { color: colors.textPrimary }]}>周期阶段</Text>
        {plan?.phases?.length ? (
          <View style={{ gap: 10 }}>
            {plan.phases.map((p, idx) => (
              <View key={idx} style={[styles.phaseRow, { borderBottomColor: colors.border }]}>
                <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 15 }}>{p.name}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>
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
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  btn: { paddingVertical: 13, borderRadius: 12, alignItems: "center" },
});
