import { StyleSheet, Text, View } from "react-native";
import { ChevronRight, Flag, AlertCircle, Footprints } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Panel } from "./UiPrimitives";
import { MiniRouteSvg } from "./MiniRouteSvg";
import { PressableScale } from "./motion/PressableScale";
import { formatClockTime, formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import { getActivityDisplayTitle } from "../core/sport";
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
  latestWeekAct,
  recentActivity,
  pendingAdjustments,
  warnShoe,
  onOpenGoals,
  onOpenActivity,
  onOpenAdjustments,
  onOpenShoes,
}: TodayFooterStripsProps) {
  const { colors } = useTheme();
  const showLatestRun = Boolean(!recentActivity && latestWeekAct);
  const hasGoal = Boolean(primaryGoal && raceCountdown != null);

  return (
    <Panel title="最近训练与备赛" style={{ paddingBottom: 8 }}>
      {showLatestRun && latestWeekAct ? (
        <PressableScale onPress={() => onOpenActivity(latestWeekAct)} pressEffect="fade" style={styles.goalRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted }]}>
              最近一次训练{latestWeekAct.start_time ? ` · ${latestWeekAct.start_time.slice(5, 10)}` : ""}
            </Text>
            <Text style={[TYPO.heading, { color: colors.textPrimary, marginTop: 3 }]} numberOfLines={1}>
              {getActivityDisplayTitle(latestWeekAct)}
            </Text>
            <Text style={[TYPO.caption, styles.tabular, { color: colors.textSecondary, marginTop: 4 }]} numberOfLines={1}>
              {[
                latestWeekAct.distance_m ? formatDistanceKm(latestWeekAct.distance_m) : null,
                latestWeekAct.moving_time_s ? formatDuration(latestWeekAct.moving_time_s) : null,
                latestWeekAct.average_speed ? formatPaceFromSpeed(latestWeekAct.average_speed) : null,
                latestWeekAct.average_heartrate ? `${Math.round(latestWeekAct.average_heartrate)} 次/分` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
          <View style={styles.goalRight}>
            {latestWeekAct.summary_polyline ? (
              <MiniRouteSvg summaryPolyline={latestWeekAct.summary_polyline} width={64} height={46} />
            ) : null}
            <ChevronRight size={16} color={colors.textMuted} />
          </View>
        </PressableScale>
      ) : null}

      {hasGoal && primaryGoal && raceCountdown != null ? (
        <PressableScale
          onPress={onOpenGoals}
          pressEffect="fade"
          style={[
            styles.goalRow,
            showLatestRun && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, marginTop: 6 },
          ]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>主目标赛事</Text>
            <Text style={[TYPO.heading, { color: colors.textPrimary, marginTop: 4 }]} numberOfLines={1}>
              {primaryGoal.name}
            </Text>
            <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted, marginTop: 4 }]} numberOfLines={1}>
              {(primaryGoal.target_time_s ? `目标 ${formatClockTime(primaryGoal.target_time_s)}` : primaryGoal.target_date) +
                (goalPredTimeS ? ` · 预测 ${formatClockTime(goalPredTimeS)}` : "")}
            </Text>
          </View>
          <View style={styles.goalRight}>
            <View style={[styles.cdPill, { backgroundColor: colors.accentSoft }]}>
              <Text style={[styles.cdNum, { color: colors.accent }]}>{Math.max(0, raceCountdown)}</Text>
              <Text style={[styles.cdUnit, { color: colors.accent }]}>天</Text>
            </View>
            <ChevronRight size={16} color={colors.textMuted} />
          </View>
        </PressableScale>
      ) : null}

      {pendingAdjustments.length > 0 ? (
        <PressableScale onPress={onOpenAdjustments} pressEffect="fade" style={[styles.noticeRow, { borderTopColor: colors.border }]}>
          <AlertCircle size={17} color={colors.warning} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]}>
              {pendingAdjustments.length} 条课表微调待确认
            </Text>
            <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
              {formatAdjustReason(pendingAdjustments[0]?.reason)}
            </Text>
          </View>
          <ChevronRight size={16} color={colors.textMuted} />
        </PressableScale>
      ) : null}

      {warnShoe ? (
        <PressableScale onPress={onOpenShoes} pressEffect="fade" style={[styles.noticeRow, { borderTopColor: colors.border }]}>
          <Footprints size={17} color={colors.warning} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]} numberOfLines={1}>
              {warnShoe.name} 接近更换里程
            </Text>
            <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted, marginTop: 2 }]}>
              已跑 {Math.round((warnShoe.distance_m ?? 0) / 1000)} / {Math.round((warnShoe.max_distance_m ?? 800_000) / 1000)} 公里
            </Text>
          </View>
          <ChevronRight size={16} color={colors.textMuted} />
        </PressableScale>
      ) : null}

      {!hasGoal && !showLatestRun && pendingAdjustments.length === 0 && !warnShoe ? (
        <View style={styles.emptyLine}>
          <Flag size={15} color={colors.textMuted} />
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>暂无待处理提醒，状态清爽</Text>
        </View>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ["tabular-nums"] },
  goalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 52 },
  goalRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  cdPill: { flexDirection: "row", alignItems: "baseline", gap: 3, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  cdNum: { fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"] },
  cdUnit: { fontSize: 11, fontWeight: "600" },
  noticeRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  emptyLine: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
});
