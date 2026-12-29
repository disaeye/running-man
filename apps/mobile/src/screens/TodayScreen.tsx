import React from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { CompositeNavigationProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CloudOff,
  RefreshCw,
  Sparkles,
} from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { ReadinessGauge } from "../components/ReadinessGauge";
import { resolveTodayState } from "../core/today-state";
import {
  daysUntil,
  formatChineseDate,
  formatDistanceKm,
  formatDuration,
  formatPaceFromSpeed,
  formatSleepHours,
} from "../core/format";
import type { MainTabParamList, RootStackParamList } from "../navigation/types";

type TodayNav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, "Today">,
  NativeStackNavigationProp<RootStackParamList>
>;

export function TodayScreen() {
  const navigation = useNavigation<TodayNav>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    summary,
    refreshing,
    fromCache,
    pendingCount,
    authRequired,
    error,
    refresh,
  } = useAppData();

  const todayCtx = resolveTodayState(summary);
  const readiness = summary?.coach_context?.readiness;
  const recovery = summary?.coach_context?.recovery_signals;
  const latestWellness = summary?.wellness_90d?.[summary.wellness_90d.length - 1];
  const recommendation = summary?.coach_context?.recommendation;
  const recentLoad = summary?.coach_context?.recent_load;
  const todayWorkout = summary?.today_events?.[0] ?? null;
  const recentActivity = summary?.today_activities?.[0] ?? null;
  const primaryGoal = summary?.goals?.find((g) => g.status !== "completed" && g.target_date);
  const raceCountdown = primaryGoal ? daysUntil(primaryGoal.target_date, summary?.today) : null;
  const pendingAdjustments =
    (summary?.adjustments?.items ?? summary?.adjustments?.adjustments ?? []).filter(
      (a) => !a.status || a.status === "pending",
    );

  const weeklyDone = recentLoad?.weekly_distance_km ?? 0;
  const weeklyTarget = recentLoad?.weekly_target_km ?? summary?.active_plan?.target_distance_km ?? 0;
  const weeklyRatio = weeklyTarget > 0 ? Math.min(1, weeklyDone / weeklyTarget) : 0;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg, paddingTop: Math.max(insets.top, 12) }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
      >
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.greeting, { color: colors.textPrimary }]}>
              {todayCtx.greeting}
            </Text>
            <Text style={[styles.dateText, { color: colors.textMuted }]}>
              {formatChineseDate(summary?.today)} · {todayCtx.badgeLabel}
            </Text>
          </View>
          <View style={styles.headerRight}>
            <Pressable
              onPress={() => navigation.navigate(authRequired ? "Login" : "DataManagement")}
              style={[styles.syncPill, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              {fromCache ? (
                <CloudOff size={14} color={colors.warning} />
              ) : refreshing ? (
                <RefreshCw size={14} color={colors.accent} />
              ) : (
                <CheckCircle2 size={14} color={colors.success} />
              )}
              <Text style={[styles.syncText, { color: colors.textSecondary }]}>
                {authRequired
                  ? "去登录"
                  : pendingCount > 0
                    ? `待上传 ${pendingCount}`
                    : fromCache
                      ? "离线"
                      : "已同步"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() =>
                navigation.navigate("Coach", {
                  contextLabel: `今日 (${todayCtx.badgeLabel})`,
                  initialPrompts: todayCtx.promptSuggestions,
                })
              }
              style={[styles.coachPill, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}
            >
              <Sparkles size={14} color={colors.accent} />
              <Text style={[styles.syncText, { color: colors.accent }]}>问教练</Text>
            </Pressable>
          </View>
        </View>

        {error && !authRequired ? (
          <Card style={[styles.banner, { borderColor: colors.warning }]}>
            <Text style={[styles.bodyText, { color: colors.warning }]}>{error}</Text>
          </Card>
        ) : null}

        <Pressable onPress={() => navigation.navigate("Analysis")}>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>今日训练准备度</Text>
              <View style={styles.linkRow}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>恢复趋势</Text>
                <ChevronRight size={14} color={colors.textMuted} />
              </View>
            </View>
            <ReadinessGauge score={readiness?.score} label={readiness?.label} />
            <View style={[styles.metricsRow, { borderTopColor: colors.border }]}>
              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>睡眠</Text>
                <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
                  {formatSleepHours(recovery?.sleep_hours, latestWellness?.sleep_secs)}
                </Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>HRV</Text>
                <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
                  {recovery?.hrv ?? latestWellness?.hrv ?? "--"}
                </Text>
              </View>
              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>静息心率</Text>
                <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
                  {recovery?.resting_hr ?? latestWellness?.resting_hr ?? "--"}
                </Text>
              </View>
            </View>
          </Card>
        </Pressable>

        {pendingAdjustments.length > 0 ? (
          <Pressable onPress={() => navigation.navigate("PlanAdjustments")}>
            <Card style={{ borderColor: colors.warning }}>
              <View style={styles.rowBetween}>
                <View style={styles.inlineIcon}>
                  <AlertTriangle size={16} color={colors.warning} />
                  <Text style={[styles.cardTitle, { color: colors.warning }]}>
                    有 {pendingAdjustments.length} 条训练调整建议待确认
                  </Text>
                </View>
                <ChevronRight size={18} color={colors.textMuted} />
              </View>
              <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 6 }]}>
                {pendingAdjustments[0]?.summary || pendingAdjustments[0]?.reason || "点击查看调整前后对比"}
              </Text>
            </Card>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => {
            if (todayWorkout) {
              navigation.navigate("WorkoutDetail", { event: todayWorkout });
            } else {
              navigation.navigate("Training");
            }
          }}
        >
          <Card>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>今日训练</Text>
              <View style={styles.linkRow}>
                <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "600" }}>
                  {todayWorkout ? "查看训练详情" : "查看训练日历"}
                </Text>
                <ChevronRight size={15} color={colors.accent} />
              </View>
            </View>

            {todayWorkout ? (
              <>
                <Text style={[styles.workoutTitle, { color: colors.textPrimary }]}>
                  {todayWorkout.title || todayWorkout.workout_type || "计划训练"}
                </Text>
                <View style={styles.pillRow}>
                  <View style={[styles.statPillBox, { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={[styles.statPillText, { color: colors.textPrimary }]}>
                      {formatDistanceKm(todayWorkout.target_distance_m)}
                    </Text>
                  </View>
                  <View style={[styles.statPillBox, { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={[styles.statPillText, { color: colors.textPrimary }]}>
                      {formatDuration(todayWorkout.target_duration_s)}
                    </Text>
                  </View>
                  <View style={[styles.statPillBox, { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={[styles.statPillText, { color: colors.textPrimary }]}>
                      {todayWorkout.target_tss ? `${Math.round(todayWorkout.target_tss)} TSS` : "-- TSS"}
                    </Text>
                  </View>
                </View>
                {todayWorkout.prescription?.steps?.length ? (
                  <View style={styles.stepsBox}>
                    {todayWorkout.prescription.steps.slice(0, 3).map((step, idx) => (
                      <Text key={idx} style={[styles.stepLine, { color: colors.textSecondary }]}>
                        • {step.label || step.phase}{" "}
                        {step.duration_min ? `${step.duration_min} min` : ""}{" "}
                        {step.target_pace ? `@ ${step.target_pace}` : ""}
                      </Text>
                    ))}
                  </View>
                ) : todayWorkout.description ? (
                  <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 8 }]}>
                    {todayWorkout.description}
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 6 }]}>
                {todayCtx.primaryHint}
              </Text>
            )}
          </Card>
        </Pressable>

        <Card>
          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>教练建议</Text>
          <Text style={[styles.cardTitle, { color: colors.textPrimary, marginTop: 4 }]}>
            {recommendation?.headline || todayCtx.badgeLabel}
          </Text>
          <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 6 }]}>
            {recommendation?.rationale || readiness?.summary || todayCtx.primaryHint}
          </Text>
        </Card>

        <Card>
          <Pressable onPress={() => navigation.navigate("Training")}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>本周训练进度</Text>
              <View style={styles.linkRow}>
                <Text style={[styles.metricValue, { color: colors.textPrimary, marginTop: 0 }]}>
                  {weeklyDone.toFixed(1)} / {weeklyTarget > 0 ? `${weeklyTarget.toFixed(0)} km` : "--"}
                </Text>
                <ChevronRight size={15} color={colors.textMuted} />
              </View>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: colors.surfaceAlt }]}>
              <View
                style={[
                  styles.progressFill,
                  { backgroundColor: colors.accent, width: `${Math.round(weeklyRatio * 100)}%` },
                ]}
              />
            </View>
          </Pressable>
          {primaryGoal && raceCountdown !== null ? (
            <Pressable
              onPress={() => navigation.navigate("Goals")}
              style={[styles.rowBetween, { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
            >
              <View style={styles.inlineIcon}>
                <CalendarClock size={15} color={colors.accent} />
                <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
                  距离 {primaryGoal.name} 还有{" "}
                  <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>
                    {Math.max(0, raceCountdown)} 天
                  </Text>
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </Card>

        {recentActivity ? (
          <Pressable
            onPress={() =>
              navigation.navigate("ActivityDetail", {
                activityId: recentActivity.id,
                title: recentActivity.name ?? "今日活动",
              })
            }
          >
            <Card>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>最近训练反馈</Text>
                <ChevronRight size={16} color={colors.textMuted} />
              </View>
              <Text style={[styles.cardTitle, { color: colors.textPrimary, marginTop: 4 }]}>
                {recentActivity.name || recentActivity.sport_type || "跑步训练"}
              </Text>
              <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 4 }]}>
                {formatDistanceKm(recentActivity.distance_m)} · {formatDuration(recentActivity.moving_time_s)} ·
                配速 {formatPaceFromSpeed(recentActivity.average_speed)}
                {recentActivity.rpe ? ` · RPE ${recentActivity.rpe}` : " · 点击补填 RPE"}
              </Text>
            </Card>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 28, gap: 12 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4, gap: 8 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  greeting: { fontSize: 25, fontWeight: "700" },
  dateText: { fontSize: 13, marginTop: 2 },
  syncPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  coachPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  syncText: { fontSize: 12, fontWeight: "600" },
  banner: { gap: 8 },
  sectionLabel: { fontSize: 12, fontWeight: "600", letterSpacing: 0.4 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  cardTitle: { fontSize: 16, fontWeight: "700" },
  bodyText: { fontSize: 14, lineHeight: 20 },
  metricsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 8,
  },
  metricCell: { alignItems: "center" },
  metricLabel: { fontSize: 12 },
  metricValue: { fontSize: 15, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  inlineIcon: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 },
  workoutTitle: { fontSize: 20, fontWeight: "700", marginTop: 6 },
  pillRow: { flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" },
  statPillBox: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    justifyContent: "center",
  },
  statPillText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  stepsBox: { marginTop: 10, gap: 4 },
  stepLine: { fontSize: 13, lineHeight: 19 },
  progressTrack: { height: 8, borderRadius: 4, marginTop: 10, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
});
