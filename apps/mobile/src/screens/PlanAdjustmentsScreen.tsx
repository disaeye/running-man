import React, { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { mutateOrQueue } from "../services/api-client";

export function PlanAdjustmentsScreen() {
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const [busyId, setBusyId] = useState<string | null>(null);

  const items = summary?.adjustments?.items ?? summary?.adjustments?.adjustments ?? [];

  const handleDecision = async (id: string, decision: "accept" | "keep") => {
    setBusyId(id);
    try {
      const res = await mutateOrQueue("POST", `/plan/adjustments/${id}/${decision}`, {});
      Alert.alert(
        res.queued ? "已离线入队" : "操作成功",
        res.queued
          ? "当前网络不可用，决策已保存本地并将在恢复联网后自动提交。"
          : decision === "accept"
            ? "已采纳训练调整建议。"
            : "已保留原训练计划。",
      );
      await refresh();
    } catch (err) {
      Alert.alert("操作失败", err instanceof Error ? err.message : "请稍后重试");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      {items.length === 0 ? (
        <Card>
          <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: "700" }}>
            当前没有待处理的训练调整建议
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 6 }}>
            当检测到恢复偏低、负荷突增或训练缺勤时，这里会展示调整前后对比供你一键确认。
          </Text>
        </Card>
      ) : (
        items.map((adj) => (
          <Card key={adj.id}>
            <Text style={{ color: colors.warning, fontSize: 12, fontWeight: "700" }}>
              状态：{adj.status || "pending"}
              {typeof adj.load_delta_pct === "number" ? ` · 预计周负荷 ${adj.load_delta_pct > 0 ? "+" : ""}${adj.load_delta_pct}%` : ""}
            </Text>
            <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700", marginTop: 6 }}>
              {adj.summary || adj.reason || "建议微调本周训练安排"}
            </Text>

            {adj.changes?.length ? (
              <View style={{ marginTop: 10, gap: 8 }}>
                {adj.changes.map((c, idx) => (
                  <View key={idx} style={[styles.diffBox, { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>{c.date || "调整项"}</Text>
                    <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                      原：{c.original_title || "--"}
                    </Text>
                    <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "600", marginTop: 2 }}>
                      新：{c.proposed_title || "--"}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            <View style={styles.btnRow}>
              <Pressable
                disabled={busyId === adj.id}
                onPress={() => void handleDecision(adj.id, "keep")}
                style={[styles.btnOutline, { borderColor: colors.border }]}
              >
                <Text style={{ color: colors.textPrimary, fontWeight: "600" }}>保持原计划</Text>
              </Pressable>
              <Pressable
                disabled={busyId === adj.id}
                onPress={() => void handleDecision(adj.id, "accept")}
                style={[styles.btnSolid, { backgroundColor: colors.accent }]}
              >
                <Text style={{ color: colors.onAccent, fontWeight: "700" }}>确认调整</Text>
              </Pressable>
            </View>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12 },
  diffBox: { padding: 10, borderRadius: 10 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnOutline: { flex: 1, paddingVertical: 11, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  btnSolid: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: "center" },
});
