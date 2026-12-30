import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { mutateOrQueue } from "../services/api-client";

const STATUS_LABELS: Record<string, string> = {
  pending: "待确认",
  proposed: "待确认",
  accepted: "已采纳",
  applied: "已采纳",
  kept: "已保留原计划",
  rejected: "已保留原计划",
};

export function PlanAdjustmentsScreen() {
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const { showToast } = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const items = summary?.adjustments?.items ?? summary?.adjustments?.adjustments ?? [];

  const handleDecision = async (id: string, decision: "accept" | "keep") => {
    setBusyKey(`${id}:${decision}`);
    try {
      const res = await mutateOrQueue("POST", `/plan/adjustments/${id}/${decision}`, {});
      showToast(
        res.queued
          ? "已离线保存决策，恢复联网后自动提交"
          : decision === "accept"
            ? "已采纳训练调整建议"
            : "已保留原训练计划",
        "success",
      );
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      setBusyKey(null);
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
            近期负荷与恢复状态稳定，按原课表推进即可。
          </Text>
        </Card>
      ) : (
        items.map((adj) => {
          const isBusy = busyKey?.startsWith(`${adj.id}:`) ?? false;
          const statusLabel = STATUS_LABELS[(adj.status || "pending").toLowerCase()] ?? adj.status ?? "待确认";
          return (
            <Card key={adj.id}>
              <Text style={{ color: colors.warning, fontSize: 12, fontWeight: "700" }}>
                状态：{statusLabel}
                {typeof adj.load_delta_pct === "number"
                  ? ` · 预计周负荷 ${adj.load_delta_pct > 0 ? "+" : ""}${adj.load_delta_pct}%`
                  : ""}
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
                <PressableScale
                  disabled={isBusy}
                  onPress={() => void handleDecision(adj.id, "keep")}
                  style={[styles.btnOutline, { borderColor: colors.border }]}
                >
                  <Text style={{ color: colors.textPrimary, fontWeight: "600" }}>
                    {busyKey === `${adj.id}:keep` ? "处理中..." : "保持原计划"}
                  </Text>
                </PressableScale>
                <PressableScale
                  disabled={isBusy}
                  onPress={() => void handleDecision(adj.id, "accept")}
                  style={[styles.btnSolid, { backgroundColor: colors.accent }]}
                >
                  <Text style={{ color: colors.onAccent, fontWeight: "700" }}>
                    {busyKey === `${adj.id}:accept` ? "处理中..." : "确认调整"}
                  </Text>
                </PressableScale>
              </View>
            </Card>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  diffBox: { padding: 10, borderRadius: 10 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnOutline: { flex: 1, paddingVertical: 11, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  btnSolid: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: "center" },
});
