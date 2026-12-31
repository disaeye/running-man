import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { PressableScale } from "./motion/PressableScale";
import { formatClockTime, formatPaceSeconds } from "../core/format";
import type { ActivitySummary, GoalItem, PlanAdjustment, ShoeItem } from "../core/types";

const REASON_MAP: Record<string, string> = {
  fatigue: "疲劳偏高，建议查看后续课表微调",
  hrv_low: "心率变异偏低，建议降低近期强度",
  sleep: "睡眠不足，建议调整恢复节奏",
  illness: "身体状态欠佳，建议暂缓高强度课表",
  overload: "近期负荷增速偏快，建议微调跑量",
};

const formatAdjustReason = (r?: string | null) =>
  r ? REASON_MAP[r.trim().toLowerCase()] ?? r : "查看并确认后续课表调整";

interface TodayFooterStripsProps {
  readonly primaryGoal: GoalItem | null;
  readonly raceCountdown: number | null;
  readonly goalPredTimeS?: number | null;
  readonly recentActivity: ActivitySummary | null;
  readonly latestWeekAct: ActivitySummary | null;
  readonly pendingAdjustments: readonly PlanAdjustment[];
  readonly warnShoe: ShoeItem | null;
  readonly onOpenGoals: () => void;
  readonly onOpenActivity: (act: ActivitySummary) => void;
  readonly onOpenAdjustments: () => void;
  readonly onOpenShoes: () => void;
}

export function TodayFooterStrips({
  primaryGoal,
  raceCountdown,
  goalPredTimeS,
  recentActivity,
  latestWeekAct,
  pendingAdjustments,
  warnShoe,
  onOpenGoals,
  onOpenActivity,
  onOpenAdjustments,
  onOpenShoes,
}: TodayFooterStripsProps) {
  const { colors } = useTheme();

  return (
    <>
      {primaryGoal && raceCountdown != null ? (
        <PressableScale onPress={onOpenGoals} style={[styles.raceStrip, { borderBottomColor: colors.border }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.kicker, { color: colors.textMuted }]}>目标赛事</Text>
            <Text style={[styles.raceName, { color: colors.textPrimary }]} numberOfLines={1}>
              {primaryGoal.name}
            </Text>
            <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
              {primaryGoal.target_time_s ? `目标 ${formatClockTime(primaryGoal.target_time_s)}` : primaryGoal.target_date}
              {goalPredTimeS ? ` · 预测 ${formatClockTime(goalPredTimeS)}` : ""}
            </Text>
          </View>
          <View style={styles.raceCdRight}>
            <Text style={[styles.raceCdNum, { color: colors.accent }]}>{Math.max(0, raceCountdown)}</Text>
            <Text style={[styles.kicker, { color: colors.textMuted }]}>天</Text>
          </View>
        </PressableScale>
      ) : !recentActivity && latestWeekAct ? (
        <PressableScale
          onPress={() => onOpenActivity(latestWeekAct)}
          style={[styles.raceStrip, { borderBottomColor: colors.border }]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.kicker, { color: colors.textMuted }]}>
              最近一次训练{latestWeekAct.start_time ? ` · ${latestWeekAct.start_time.slice(5, 10)}` : ""}
            </Text>
            <Text style={[styles.raceName, { color: colors.textPrimary }]} numberOfLines={1}>
              {latestWeekAct.name || "跑步训练"}
            </Text>
            {(() => {
              const paceS =
                latestWeekAct.distance_m && latestWeekAct.moving_time_s && latestWeekAct.distance_m > 100
                  ? latestWeekAct.moving_time_s / (latestWeekAct.distance_m / 1000)
                  : latestWeekAct.average_speed && latestWeekAct.average_speed > 0.3
                    ? 1000 / latestWeekAct.average_speed
                    : null;
              const hr = latestWeekAct.average_heartrate ?? null;
              const parts = [
                paceS ? `均配 ${formatPaceSeconds(paceS)}` : null,
                hr ? `均心率 ${Math.round(hr)} 次/分` : null,
              ].filter(Boolean);
              return parts.length > 0 ? (
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>
                  {parts.join(" · ")}
                </Text>
              ) : null;
            })()}
          </View>
          <View style={styles.raceCdRight}>
            <Text style={[styles.raceCdNum, { color: colors.textPrimary }]}>
              {latestWeekAct.distance_m ? (latestWeekAct.distance_m / 1000).toFixed(1) : "--"}
            </Text>
            <Text style={[styles.kicker, { color: colors.textMuted }]}>公里</Text>
            <ChevronRight size={15} color={colors.textMuted} style={{ marginLeft: 4 }} />
          </View>
        </PressableScale>
      ) : null}

      {pendingAdjustments.length > 0 ? (
        <PressableScale onPress={onOpenAdjustments} style={[styles.alertRow, { borderBottomColor: colors.border }]}>
          <View style={[styles.alertBar, { backgroundColor: colors.warning }]} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.sm, { color: colors.warning, fontWeight: "600" }]}>
              {pendingAdjustments.length} 条课表微调待确认
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
              {formatAdjustReason(pendingAdjustments[0]?.reason)}
            </Text>
          </View>
          <ChevronRight size={15} color={colors.textMuted} />
        </PressableScale>
      ) : null}

      {warnShoe ? (
        <PressableScale onPress={onOpenShoes} style={styles.alertRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "500" }]} numberOfLines={1}>
              跑鞋里程提醒 · {warnShoe.name}
            </Text>
            <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]}>
              已跑 {Math.round((warnShoe.distance_m ?? 0) / 1000)} /{" "}
              {Math.round((warnShoe.max_distance_m ?? 800_000) / 1000)} 公里
            </Text>
          </View>
          <ChevronRight size={15} color={colors.textMuted} />
        </PressableScale>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  kicker: { fontSize: 11, fontWeight: "600", letterSpacing: 0.3 },
  tabular: { fontVariant: ["tabular-nums"] },
  raceStrip: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  raceName: { fontSize: 17, fontWeight: "700", letterSpacing: -0.3, marginTop: 3 },
  raceCdRight: { flexDirection: "row", alignItems: "baseline", gap: 3 },
  raceCdNum: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: "700",
    letterSpacing: -1.2,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  alertRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  alertBar: { width: 3, height: 28, borderRadius: 1.5 },
});
