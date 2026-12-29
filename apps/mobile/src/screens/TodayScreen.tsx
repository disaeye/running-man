import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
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
import { useCoach } from "../context/CoachContext";
import { useTheme } from "../theme/ThemeProvider";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { ReadinessGauge } from "../components/ReadinessGauge";
import { PressableScale } from "../components/motion/PressableScale";
import { AdjustTodaySheet, AdjustmentsSheet } from "../components/TodayActionSheets";
import { PostWorkoutHeroCard, WorkoutHeroCard } from "../components/TodayHeroCards";
import { resolveTodayState } from "../core/today-state";
import { mutateOrQueue } from "../services/api-client";
import { daysUntil, formatChineseDate, formatSleepHours } from "../core/format";
import type { MainTabParamList, RootStackParamList } from "../navigation/types";

type TodayNav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, "Today">,
  NativeStackNavigationProp<RootStackParamList>
>;

export function TodayScreen() {
  const navigation = useNavigation<TodayNav>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { openCoach } = useCoach();
  const { showToast } = useToast();
  const { summary, refreshing, fromCache, pendingCount, error, refresh } = useAppData();

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [quickRpe, setQuickRpe] = useState<number | null>(null);

  const spinAnim = useRef(new Animated.Value(0)).current;
  const barAnim = useRef(new Animated.Value(0)).current;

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

  useEffect(() => {
    Animated.timing(barAnim, {
      toValue: weeklyRatio,
      duration: 560,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [weeklyRatio, barAnim]);

  useEffect(() => {
    if (!refreshing) {
      spinAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 850,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [refreshing, spinAnim]);

  const spinDeg = spinAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  const handleInPlaceSync = async () => {
    if (refreshing) return;
    await refresh();
    showToast("数据已同步 ✓", "success");
  };

  const handleQuickRpe = async (rpe: number) => {
    if (!recentActivity) return;
    setQuickRpe(rpe);
    try {
      const res = await mutateOrQueue("PATCH", `/activities/${recentActivity.id}/rpe`, { rpe });
      showToast(res.queued ? `RPE ${rpe} 已离线暂存` : `RPE ${rpe} 已保存 ✓`, "success");
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败", "error");
    }
  };

  const activeRpe = quickRpe ?? recentActivity?.rpe ?? null;

  const postWorkoutNode = recentActivity ? (
    <PostWorkoutHeroCard
      activity={recentActivity}
      activeRpe={activeRpe}
      onSelectRpe={(v) => void handleQuickRpe(v)}
      onOpenDetail={() =>
        navigation.navigate("ActivityDetail", {
          activityId: recentActivity.id,
          title: recentActivity.name ?? "今日活动",
        })
      }
    />
  ) : null;

  const workoutNode = (
    <WorkoutHeroCard
      workout={todayWorkout}
      isEvening={todayCtx.mode === "evening"}
      primaryHint={todayCtx.primaryHint}
      onOpenDetail={(event) => navigation.navigate("WorkoutDetail", { event })}
      onOpenAdjust={() => setAdjustOpen(true)}
      onOpenCalendar={() => navigation.navigate("Training")}
    />
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bg, paddingTop: Math.max(insets.top, 12) }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleInPlaceSync()}
            tintColor={colors.accent}
          />
        }
      >
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.greeting, { color: colors.textPrimary }]}>{todayCtx.greeting}</Text>
            <Text style={[styles.dateText, { color: colors.textMuted }]}>
              {formatChineseDate(summary?.today)} · {todayCtx.badgeLabel}
            </Text>
          </View>
          <View style={styles.headerRight}>
            <PressableScale
              onPress={() => void handleInPlaceSync()}
              style={[styles.syncPill, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              {refreshing ? (
                <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
                  <RefreshCw size={14} color={colors.accent} />
                </Animated.View>
              ) : fromCache ? (
                <CloudOff size={14} color={colors.warning} />
              ) : (
                <CheckCircle2 size={14} color={colors.success} />
              )}
              <Text style={[styles.syncText, { color: colors.textSecondary }]}>
                {refreshing ? "同步中" : pendingCount > 0 ? `待传 ${pendingCount}` : fromCache ? "离线" : "同步"}
              </Text>
            </PressableScale>

            <PressableScale
              onPress={() =>
                openCoach({
                  contextLabel: `今日 (${todayCtx.badgeLabel}${todayWorkout?.title ? ` · ${todayWorkout.title}` : ""})`,
                  initialPrompts: todayCtx.promptSuggestions,
                })
              }
              style={[styles.coachPill, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}
            >
              <Sparkles size={14} color={colors.accent} />
              <Text style={[styles.syncText, { color: colors.accent }]}>问教练</Text>
            </PressableScale>
          </View>
        </View>

        {error ? (
          <Card style={{ borderColor: colors.warning }}>
            <Text style={[styles.bodyText, { color: colors.warning }]}>{error}</Text>
          </Card>
        ) : null}

        <PressableScale onPress={() => navigation.navigate("Analysis")}>
          <Card style={styles.readinessStrip}>
            <ReadinessGauge score={readiness?.score} label={readiness?.label} variant="compact" />
            <View style={{ flex: 1 }}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  准备度 · {readiness?.label || "状态良好"}
                </Text>
                <ChevronRight size={15} color={colors.textMuted} />
              </View>
              <View style={styles.compactMetrics}>
                <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                  睡眠 <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{formatSleepHours(recovery?.sleep_hours, latestWellness?.sleep_secs)}</Text>
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                  HRV <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{recovery?.hrv ?? latestWellness?.hrv ?? "--"}</Text>
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                  静息 <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{recovery?.resting_hr ?? latestWellness?.resting_hr ?? "--"}</Text>
                </Text>
              </View>
            </View>
          </Card>
        </PressableScale>

        {pendingAdjustments.length > 0 ? (
          <PressableScale onPress={() => setDiffOpen(true)}>
            <Card style={{ borderColor: colors.warning }}>
              <View style={styles.rowBetween}>
                <View style={styles.inlineIcon}>
                  <AlertTriangle size={16} color={colors.warning} />
                  <Text style={[styles.cardTitle, { color: colors.warning }]}>
                    {pendingAdjustments.length} 条训练调整待确认
                  </Text>
                </View>
                <Text style={{ color: colors.warning, fontSize: 12, fontWeight: "700" }}>立即查看 ›</Text>
              </View>
              <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 4 }]}>
                {pendingAdjustments[0]?.summary || pendingAdjustments[0]?.reason || "轻触查看前后对比并一键确认"}
              </Text>
            </Card>
          </PressableScale>
        ) : null}

        {todayCtx.mode === "post_workout" ? (
          <>
            {postWorkoutNode}
            {todayWorkout ? workoutNode : null}
          </>
        ) : (
          <>
            {workoutNode}
            {postWorkoutNode}
          </>
        )}

        <Card>
          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>教练一句话建议</Text>
          <Text style={[styles.cardTitle, { color: colors.textPrimary, marginTop: 4 }]}>
            {recommendation?.headline || todayCtx.badgeLabel}
          </Text>
          <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 4 }]}>
            {recommendation?.rationale || readiness?.summary || todayCtx.primaryHint}
          </Text>
        </Card>

        <Card>
          <PressableScale onPress={() => navigation.navigate("Training")}>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>本周跑量进度</Text>
              <View style={styles.linkRow}>
                <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
                  {weeklyDone.toFixed(1)} / {weeklyTarget > 0 ? `${weeklyTarget.toFixed(0)} km` : "--"}
                </Text>
                <ChevronRight size={15} color={colors.textMuted} />
              </View>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: colors.surfaceAlt }]}>
              <Animated.View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: colors.accent,
                    width: barAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                  },
                ]}
              />
            </View>
          </PressableScale>
          {primaryGoal && raceCountdown !== null ? (
            <PressableScale
              onPress={() => navigation.navigate("Goals")}
              style={[
                styles.rowBetween,
                { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              ]}
            >
              <View style={styles.inlineIcon}>
                <CalendarClock size={15} color={colors.accent} />
                <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
                  距离 {primaryGoal.name} 还有{" "}
                  <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{Math.max(0, raceCountdown)} 天</Text>
                </Text>
              </View>
              <ChevronRight size={15} color={colors.textMuted} />
            </PressableScale>
          ) : null}
        </Card>
      </ScrollView>

      <AdjustTodaySheet
        visible={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        workout={todayWorkout}
        todayIso={summary?.today || new Date().toISOString().slice(0, 10)}
      />
      <AdjustmentsSheet
        visible={diffOpen}
        onClose={() => setDiffOpen(false)}
        items={pendingAdjustments}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 28, gap: 12 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 2, gap: 8 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  greeting: { fontSize: 24, fontWeight: "800" },
  dateText: { fontSize: 12, marginTop: 2 },
  syncPill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  coachPill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  syncText: { fontSize: 12, fontWeight: "600" },
  readinessStrip: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  compactMetrics: { flexDirection: "row", gap: 12, marginTop: 6, flexWrap: "wrap" },
  sectionLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 0.3 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  bodyText: { fontSize: 13, lineHeight: 19 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  inlineIcon: { flexDirection: "row", alignItems: "center", gap: 6 },
  metricValue: { fontSize: 14, fontWeight: "700" },
  progressTrack: { height: 8, borderRadius: 999, overflow: "hidden", marginTop: 8 },
  progressFill: { height: "100%", borderRadius: 999 },
});
