import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { CalendarArrowUp, Coffee, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useToast } from "./motion/ToastProvider";
import { BottomSheet } from "./motion/BottomSheet";
import { PressableScale } from "./motion/PressableScale";
import { mutateOrQueue } from "../services/api-client";
import type { CalendarEvent, PlanAdjustment } from "../core/types";
import { addDaysIso } from "../core/format";

interface AdjustTodaySheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly workout: CalendarEvent | null;
  readonly todayIso: string;
  readonly onMutated?: () => void;
}

export function AdjustTodaySheet({ visible, onClose, workout, todayIso, onMutated }: AdjustTodaySheetProps) {
  const { colors } = useTheme();
  const { refresh } = useAppData();
  const { openCoach } = useCoach();
  const { showToast } = useToast();
  const [busyAction, setBusyAction] = useState<"shift" | "rest" | null>(null);
  const busy = busyAction !== null;

  const handleShiftTomorrow = async () => {
    if (!workout || busy) return;
    setBusyAction("shift");
    try {
      const baseDate = workout.scheduled_date?.slice(0, 10) || todayIso;
      const tomorrow = addDaysIso(baseDate, 1);
      const res = await mutateOrQueue("PUT", `/calendar/${workout.id}`, {
        start_time: `${tomorrow}T07:00:00Z`,
      });
      onClose();
      showToast(res.queued ? "已离线排队：顺延至次日" : "已顺延至次日", "success");
      void refresh();
      onMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "调整失败", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleMarkRest = async () => {
    if (!workout || busy) return;
    setBusyAction("rest");
    try {
      const res = await mutateOrQueue("PUT", `/calendar/${workout.id}`, {
        status: "skipped",
      });
      onClose();
      showToast(res.queued ? "已离线排队：改为休息日" : "已改为休息日", "success");
      void refresh();
      onMutated?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败", "error");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="调整本节训练"
      subtitle={workout?.title || "根据当下状态灵活微调"}
    >
      <View style={styles.sheetGap}>
        <PressableScale
          disabled={busy}
          onPress={() => void handleShiftTomorrow()}
          style={[styles.actionRow, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
        >
          <View style={[styles.iconCircle, { backgroundColor: colors.accentSoft }]}>
            {busyAction === "shift" ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <CalendarArrowUp size={18} color={colors.accent} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.actionTitle, { color: colors.textPrimary }]}>
              {busyAction === "shift" ? "正在顺延..." : "顺延到次日执行"}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              当日空出恢复，课表顺延 1 天
            </Text>
          </View>
        </PressableScale>

        <PressableScale
          disabled={busy}
          onPress={() => void handleMarkRest()}
          style={[styles.actionRow, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
        >
          <View style={[styles.iconCircle, { backgroundColor: "rgba(245, 158, 11, 0.16)" }]}>
            {busyAction === "rest" ? (
              <ActivityIndicator size="small" color={colors.warning} />
            ) : (
              <Coffee size={18} color={colors.warning} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.actionTitle, { color: colors.textPrimary }]}>
              {busyAction === "rest" ? "正在更新..." : "改为休息日"}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              跳过本节课表，优先睡眠与身体恢复
            </Text>
          </View>
        </PressableScale>

        <PressableScale
          disabled={busy}
          onPress={() => {
            onClose();
            setTimeout(() => {
              openCoach({
                contextLabel: `微调课表: ${workout?.title || "今日训练"}`,
                initialPrompts: [
                  "今天体感偏累，把这节课降强度改成有氧轻松跑",
                  "今天只有 40 分钟时间，帮我压缩一下主课",
                ],
              });
            }, 240);
          }}
          style={[styles.actionRow, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}
        >
          <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
            <SlidersHorizontal size={18} color={colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.actionTitle, { color: colors.accent }]}>按体感降低强度</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>
              交由教练按当前恢复状态调整配速与时长
            </Text>
          </View>
        </PressableScale>
      </View>
    </BottomSheet>
  );
}

interface AdjustmentsSheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly items: readonly PlanAdjustment[];
}

export function AdjustmentsSheet({ visible, onClose, items }: AdjustmentsSheetProps) {
  const { colors } = useTheme();
  const { refresh } = useAppData();
  const { showToast } = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleDecision = async (id: string, decision: "accept" | "keep") => {
    setBusyKey(`${id}:${decision}`);
    try {
      const res = await mutateOrQueue("POST", `/plan/adjustments/${id}/${decision}`, {});
      showToast(
        res.queued
          ? "已离线保存决策"
          : decision === "accept"
            ? "已采纳训练调整"
            : "已保留原计划",
        "success",
      );
      if (items.length <= 1) onClose();
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败", "error");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="待确认的训练调整"
      subtitle="确认调整前后对比"
    >
      <View style={styles.sheetGap}>
        {items.map((adj) => {
          const isBusy = busyKey?.startsWith(`${adj.id}:`) ?? false;
          return (
            <View key={adj.id} style={[styles.diffCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
              <Text style={{ color: colors.warning, fontSize: 12, fontWeight: "700" }}>
                {typeof adj.load_delta_pct === "number"
                  ? `预计周负荷 ${adj.load_delta_pct > 0 ? "+" : ""}${adj.load_delta_pct}%`
                  : "负荷微调建议"}
              </Text>
              <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: "700", marginTop: 4 }}>
                {adj.summary || adj.reason || "建议微调本周训练安排"}
              </Text>
              {adj.changes?.map((c, idx) => (
                <View key={idx} style={[styles.changeBox, { backgroundColor: colors.surface }]}>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>{c.date || "调整项"}</Text>
                  <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                    原：{c.original_title || "--"}
                  </Text>
                  <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "600", marginTop: 2 }}>
                    新：{c.proposed_title || "--"}
                  </Text>
                </View>
              ))}
              <View style={styles.btnRow}>
                <PressableScale
                  disabled={isBusy}
                  onPress={() => void handleDecision(adj.id, "keep")}
                  style={[styles.btnOutline, { borderColor: colors.border }]}
                >
                  <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>
                    {busyKey === `${adj.id}:keep` ? "处理中..." : "保持原计划"}
                  </Text>
                </PressableScale>
                <PressableScale
                  disabled={isBusy}
                  onPress={() => void handleDecision(adj.id, "accept")}
                  style={[styles.btnSolid, { backgroundColor: colors.accent }]}
                >
                  <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 13 }}>
                    {busyKey === `${adj.id}:accept` ? "处理中..." : "确认调整"}
                  </Text>
                </PressableScale>
              </View>
            </View>
          );
        })}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheetGap: { gap: 10, paddingBottom: 8 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  iconCircle: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  actionTitle: { fontSize: 15, fontWeight: "700" },
  diffCard: { padding: 14, borderRadius: 14, borderWidth: 1, gap: 6 },
  changeBox: { padding: 10, borderRadius: 10, marginTop: 4 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  btnOutline: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  btnSolid: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center" },
});
