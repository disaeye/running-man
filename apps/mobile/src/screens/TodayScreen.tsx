import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { CompositeNavigationProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronRight, CloudOff, MessageSquare, RefreshCw } from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { useReducedMotion } from "../components/motion/useReducedMotion";
import { Card } from "../components/Card";
import { ReadinessGauge } from "../components/ReadinessGauge";
import { PressableScale } from "../components/motion/PressableScale";
import { AdjustTodaySheet, AdjustmentsSheet } from "../components/TodayActionSheets";
import { PostWorkoutHeroCard, WorkoutHeroCard } from "../components/TodayHeroCards";
import { TodayAbilitySnapshotCard, TodayLatestActivityCard, TodayShoeAlertCard } from "../components/TodayInsightCards";
import { resolveTodayState } from "../core/today-state";
import { normalizeActivity } from "../core/api-normalize";
import { fetchWithCache, mutateOrQueue } from "../services/api-client";
import { daysUntil, formatChineseDate, formatSleepHours } from "../core/format";
import type { ActivitySummary } from "../core/types";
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
  const reducedMotion = useReducedMotion();
  const { summary, fromCache, pendingCount, error, revision, refresh } = useAppData();

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [quickRpe, setQuickRpe] = useState<number | null>(null);
  const [latestRecentAct, setLatestRecentAct] = useState<ActivitySummary | null>(null);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [buttonSyncing, setButtonSyncing] = useState(false);

  const spinAnim = useRef(new Animated.Value(0)).current;

  const todayCtx = resolveTodayState(summary);
  const readiness = summary?.coach_context?.readiness;
  const recovery = summary?.coach_context?.recovery_signals;
  const latestWellness = summary?.wellness_90d?.[summary.wellness_90d.length - 1];
  const recommendation = summary?.coach_context?.recommendation;
  const recentLoad = summary?.coach_context?.recent_load;
  const latestPmc = summary?.pmc_14d?.[summary.pmc_14d.length - 1];
  const todayWorkout = summary?.today_events?.[0] ?? null;
  const recentActivity = summary?.today_activities?.[0] ?? null;
  const primaryGoal = summary?.goals?.find((g) => g.status !== "completed" && g.target_date);
  const raceCountdown = primaryGoal ? daysUntil(primaryGoal.target_date, summary?.today) : null;
  const pendingAdjustments = (summary?.adjustments?.items ?? summary?.adjustments?.adjustments ?? []).filter(
    (a) => !a.status || a.status === "pending",
  );

  const weeklyDone = recentLoad?.weekly_distance_km ?? summary?.active_plan?.week_actual_distance_km ?? 0;
  const weeklyTarget = recentLoad?.weekly_target_km ?? summary?.active_plan?.target_distance_km ?? 0;
  const weeklyRatio = weeklyTarget > 0 ? Math.min(1, weeklyDone / weeklyTarget) : 0;
  const ctlVal = latestPmc?.ctl ?? recentLoad?.ctl;
  const atlVal = latestPmc?.atl ?? recentLoad?.atl;
  const tsbVal = latestPmc?.tsb ?? recentLoad?.tsb;

  useEffect(() => {
    if (recentActivity) return;
    const toIso = summary?.today ?? new Date().toISOString().slice(0, 10);
    const d = new Date(`${toIso}T00:00:00`);
    d.setDate(d.getDate() - 14);
    const fromIso = d.toISOString().slice(0, 10);
    void fetchWithCache<ActivitySummary[]>("today_latest_act", `/activities?from=${fromIso}&to=${toIso}`)
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data.map(normalizeActivity) : [];
        if (list.length > 0) setLatestRecentAct(list[0]!);
      })
      .catch(() => null);
  }, [recentActivity, summary?.today, revision]);

  useEffect(() => {
    if (!buttonSyncing || reducedMotion) {
      spinAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(spinAnim, { toValue: 1, duration: 850, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [buttonSyncing, spinAnim, reducedMotion]);

  const spinDeg = spinAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  const handlePullRefresh = async () => {
    if (pullRefreshing || buttonSyncing) return;
    setPullRefreshing(true);
    try {
      await refresh({ silent: true, force: true });
      showToast("数据已同步", "success");
    } finally {
      setPullRefreshing(false);
    }
  };

  const handleButtonSync = async () => {
    if (buttonSyncing || pullRefreshing) return;
    setButtonSyncing(true);
    try {
      await refresh({ silent: true, force: true });
      showToast("数据已同步", "success");
    } finally {
      setButtonSyncing(false);
    }
  };

  const handleQuickRpe = async (rpe: number) => {
    if (!recentActivity) return;
    setQuickRpe(rpe);
    try {
      const res = await mutateOrQueue("PATCH", `/activities/${recentActivity.id}/rpe`, { rpe });
      showToast(res.queued ? `RPE ${rpe} 已离线暂存` : `RPE ${rpe} 已保存`, "success");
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
    <View style={[styles.root, { backgroundColor: colors.bg, paddingTop: Math.max(insets.top, 14) }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={pullRefreshing} onRefresh={() => void handlePullRefresh()} tintColor={colors.accent} />
        }
      >
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[TYPO.display, { color: colors.textPrimary }]}>{todayCtx.greeting}</Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>
              {formatChineseDate(summary?.today)} · {todayCtx.badgeLabel}
            </Text>
          </View>
          <View style={styles.headerRight}>
            <PressableScale
              onPress={() => void handleButtonSync()}
              style={[styles.headerAction, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              {buttonSyncing ? (
                <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
                  <RefreshCw size={14} color={colors.accent} />
                </Animated.View>
              ) : fromCache ? (
                <CloudOff size={14} color={colors.warning} />
              ) : (
                <CheckCircle2 size={14} color={colors.success} />
              )}
              <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>
                {buttonSyncing ? "同步中" : pendingCount > 0 ? `待传 ${pendingCount}` : fromCache ? "离线" : "同步"}
              </Text>
            </PressableScale>

            <PressableScale
              onPress={() =>
                openCoach({
                  contextLabel: `今日 (${todayCtx.badgeLabel}${todayWorkout?.title ? ` · ${todayWorkout.title}` : ""})`,
                  initialPrompts: todayCtx.promptSuggestions,
                })
              }
              style={[styles.headerAction, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <MessageSquare size={14} color={colors.textSecondary} />
              <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]}>教练</Text>
            </PressableScale>
          </View>
        </View>

        {error ? (
          <Card style={{ borderColor: colors.warning }}>
            <Text style={[TYPO.body, { color: colors.warning }]}>{error}</Text>
          </Card>
        ) : null}

        <PressableScale onPress={() => navigation.navigate("Analysis")}>
          <Card style={styles.readinessStrip}>
            <ReadinessGauge score={readiness?.score} label={readiness?.label} variant="compact" />
            <View style={{ flex: 1 }}>
              <View style={styles.rowBetween}>
                <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
                  准备度 · {readiness?.label || "待同步"}
                </Text>
                <ChevronRight size={16} color={colors.textMuted} />
              </View>
              <View style={styles.compactMetrics}>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                  睡眠 <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{formatSleepHours(recovery?.sleep_hours, latestWellness?.sleep_secs)}</Text>
                </Text>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                  HRV <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{recovery?.hrv ?? latestWellness?.hrv ?? "--"}</Text>
                </Text>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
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
                  <Text style={[TYPO.body, { color: colors.warning, fontWeight: "700" }]}>
                    {pendingAdjustments.length} 条训练调整待确认
                  </Text>
                </View>
                <Text style={[TYPO.sm, { color: colors.warning, fontWeight: "700" }]}>立即查看 ›</Text>
              </View>
              <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6 }]}>
                {pendingAdjustments[0]?.summary || pendingAdjustments[0]?.reason || "查看调整详情"}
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
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
            {recommendation?.headline || todayCtx.badgeLabel}
          </Text>
          <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6 }]}>
            {recommendation?.rationale || readiness?.summary || todayCtx.primaryHint}
          </Text>
          {recommendation?.pace_targets?.length ? (
            <View style={styles.chipWrap}>
              {recommendation.pace_targets.slice(0, 3).map((pt, idx) => (
                <View key={idx} style={[styles.chip, { backgroundColor: colors.accentSoft }]}>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.accent, fontWeight: "600" }]}>{pt}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {recommendation?.risks?.length ? (
            <Text style={[TYPO.sm, { color: colors.warning, marginTop: 8 }]}>注意：{recommendation.risks[0]}</Text>
          ) : null}
        </Card>

        <Card>
          <PressableScale onPress={() => navigation.navigate("Training")}>
            <View style={styles.rowBetween}>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700" }]}>本周跑量与负荷</Text>
              <View style={styles.linkRow}>
                <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                  {weeklyDone.toFixed(1)} / {weeklyTarget > 0 ? `${weeklyTarget.toFixed(0)} km` : "--"}
                </Text>
                <ChevronRight size={16} color={colors.textMuted} />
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
          </PressableScale>

          <View style={[styles.loadStrip, { backgroundColor: colors.surfaceAlt }]}>
            <View style={styles.loadCell}>
              <Text style={[TYPO.body, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>
                {ctlVal != null ? ctlVal.toFixed(1) : "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>CTL 体能</Text>
            </View>
            <View style={styles.loadCell}>
              <Text style={[TYPO.body, styles.tabular, { color: colors.warning, fontWeight: "700" }]}>
                {atlVal != null ? atlVal.toFixed(1) : "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>ATL 疲劳</Text>
            </View>
            <View style={styles.loadCell}>
              <Text style={[TYPO.body, styles.tabular, { color: colors.success, fontWeight: "700" }]}>
                {tsbVal != null ? `${tsbVal > 0 ? "+" : ""}${tsbVal.toFixed(1)}` : "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>TSB 状态</Text>
            </View>
            <View style={styles.loadCell}>
              <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                {recentLoad?.d7_tss ? Math.round(recentLoad.d7_tss) : "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>7天 TSS</Text>
            </View>
          </View>

          {primaryGoal && raceCountdown !== null ? (
            <PressableScale
              onPress={() => navigation.navigate("Goals")}
              style={[styles.rowBetween, styles.goalRow, { borderTopColor: colors.border }]}
            >
              <View style={styles.inlineIcon}>
                <CalendarClock size={15} color={colors.accent} />
                <Text style={[TYPO.body, styles.tabular, { color: colors.textSecondary }]}>
                  距离 {primaryGoal.name} 还有{" "}
                  <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>{Math.max(0, raceCountdown)} 天</Text>
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </PressableScale>
          ) : null}
        </Card>

        <TodayAbilitySnapshotCard summary={summary} onPress={() => navigation.navigate("Analysis")} />

        {!recentActivity ? (
          <TodayLatestActivityCard
            activity={latestRecentAct}
            onPress={(act) => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "训练详情" })}
          />
        ) : null}

        <TodayShoeAlertCard summary={summary} onPress={() => navigation.navigate("Me")} />
      </ScrollView>

      <AdjustTodaySheet
        visible={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        workout={todayWorkout}
        todayIso={summary?.today || new Date().toISOString().slice(0, 10)}
      />
      <AdjustmentsSheet visible={diffOpen} onClose={() => setDiffOpen(false)} items={pendingAdjustments} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 32, gap: 14 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4, gap: 8 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerAction: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  readinessStrip: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  compactMetrics: { flexDirection: "row", gap: 14, marginTop: 6, flexWrap: "wrap" },
  tabular: { fontVariant: ["tabular-nums"] },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  inlineIcon: { flexDirection: "row", alignItems: "center", gap: 7 },
  progressTrack: { height: 7, borderRadius: 999, overflow: "hidden", marginTop: 10 },
  progressFill: { height: "100%", borderRadius: 999 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  chip: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  loadStrip: { flexDirection: "row", borderRadius: 12, paddingVertical: 10, paddingHorizontal: 6, marginTop: 12 },
  loadCell: { flex: 1, alignItems: "center", gap: 2 },
  goalRow: { marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
