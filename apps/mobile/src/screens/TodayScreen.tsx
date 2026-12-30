import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { CompositeNavigationProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, CloudOff, MessageSquare, RefreshCw } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
import { resolveTodayState } from "../core/today-state";
import {
  resolveTodayBentoLeft,
  resolveTodayBentoRight,
  resolveTodayStripSlots,
  type SlotTone,
} from "../core/slot-resolvers";
import { fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeCalendarEvent } from "../core/api-normalize";
import { addDaysIso, daysUntil, formatChineseDate, formatClockTime, localTodayIso } from "../core/format";
import type { ActivitySummary, CalendarEvent } from "../core/types";
import type { MainTabParamList, RootStackParamList } from "../navigation/types";

const REASON_MAP: Record<string, string> = {
  fatigue: "疲劳偏高，建议查看后续课表微调",
  hrv_low: "心率变异偏低，建议降低近期强度",
  sleep: "睡眠不足，建议调整恢复节奏",
  illness: "身体状态欠佳，建议暂缓高强度课表",
  overload: "近期负荷增速偏快，建议微调跑量",
};
const formatAdjustReason = (r?: string | null) =>
  r ? REASON_MAP[r.trim().toLowerCase()] ?? r : "查看并确认后续课表调整";

type TodayNav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, "Today">,
  NativeStackNavigationProp<RootStackParamList>
>;

export function TodayScreen() {
  const navigation = useNavigation<TodayNav>();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { openCoach } = useCoach();
  const { showToast } = useToast();
  const reducedMotion = useReducedMotion();
  const { summary, fromCache, pendingCount, revision, refresh } = useAppData();

  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [buttonSyncing, setButtonSyncing] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
    const [busyAction, setBusyAction] = useState(false);
  const [rpeMap, setRpeMap] = useState<Record<string, number>>({});
  const [weekActs, setWeekActs] = useState<ActivitySummary[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const spinAnim = useRef(new Animated.Value(0)).current;

  const todayIso = summary?.today ?? localTodayIso();

  useEffect(() => {
    const fromIso = addDaysIso(todayIso, -7);
    const next1Iso = addDaysIso(todayIso, 1);
    const next7Iso = addDaysIso(todayIso, 7);
    void fetchWithCache<ActivitySummary[]>(`today_week_acts_${todayIso}`, `/activities?from=${fromIso}&to=${todayIso}`)
      .then((res) => setWeekActs(Array.isArray(res.data) ? res.data.map(normalizeActivity) : []))
      .catch(() => null);
    void fetchWithCache<CalendarEvent[]>(
      `today_upcoming_events_${todayIso}`,
      `/calendar?from=${next1Iso}&to=${next7Iso}`,
    )
      .then((res) => setUpcomingEvents(Array.isArray(res.data) ? res.data.map(normalizeCalendarEvent) : []))
      .catch(() => null);
  }, [todayIso, revision]);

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
  const todayCtx = useMemo(() => resolveTodayState(summary), [summary]);

  const toneColor = (t: SlotTone) =>
    t === "good" ? colors.success : t === "warn" ? colors.warning : t === "bad" ? colors.danger : colors.textMuted;

  const runSync = async (setter: (v: boolean) => void) => {
    if (pullRefreshing || buttonSyncing) return;
    setter(true);
    try {
      await refresh({ silent: true, force: true });
      showToast("数据已同步", "success");
    } finally {
      setter(false);
    }
  };

  const todayWorkout = summary?.today_events?.[0] ?? null;
  const recentActivity = summary?.today_activities?.[0] ?? null;
  const nextUpcoming = upcomingEvents.find((e) => e.scheduled_date > todayIso) ?? upcomingEvents[0] ?? null;
  const readiness = summary?.coach_context?.readiness;
  const recommendation = summary?.coach_context?.recommendation;
  const rawAdj = summary?.adjustments?.items ?? summary?.adjustments?.adjustments ?? [];
  const pendingAdjustments = rawAdj.filter((a) => !a.status || a.status === "pending" || a.status === "proposed");
  const primaryGoal = summary?.goals?.find((g) => g.status !== "completed" && g.target_date) ?? null;
  const raceCountdown = primaryGoal ? daysUntil(primaryGoal.target_date, summary?.today) : null;
  const goalPred = useMemo(() => {
    if (!primaryGoal?.distance_m) return null;
    return (summary?.prediction?.predictions ?? []).find(
      (p) => p.distance_m != null && Math.abs(p.distance_m - primaryGoal.distance_m!) < 1500,
    );
  }, [primaryGoal, summary?.prediction?.predictions]);

  const warnShoe = useMemo(() => {
    return (summary?.shoes ?? []).find((s) => !s.retired && (s.distance_m ?? 0) / Math.max(1, s.max_distance_m ?? 800_000) >= 0.85);
  }, [summary?.shoes]);

  const stripSlots = useMemo(() => resolveTodayStripSlots(summary, weekActs), [summary, weekActs]);
  const bentoLeft = useMemo(() => resolveTodayBentoLeft(summary, weekActs, todayIso), [summary, weekActs, todayIso]);
  const bentoRight = useMemo(() => resolveTodayBentoRight(summary, weekActs), [summary, weekActs]);
  const hasAnyHistory = weekActs.length > 0 || (summary?.pmc_14d?.length ?? 0) > 0 || (summary?.lifetime?.total_activities ?? 0) > 0;

  const handleQuickRpe = async (rpe: number) => {
    if (!recentActivity) return;
    setRpeMap((prev) => ({ ...prev, [recentActivity.id]: rpe }));
    try {
      const res = await mutateOrQueue("PATCH", `/activities/${recentActivity.id}/rpe`, { rpe });
      showToast(res.queued ? `已离线排队：体感 ${rpe}/10` : `体感已保存 (${rpe}/10)`, "success");
      if (!res.queued) void refresh({ silent: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败", "error");
    }
  };

  const handleAdoptRec = async () => {
    setBusyAction(true);
    try {
      const name = recommendation?.headline || "有氧轻松跑";
      const tss = recommendation?.target_tss ?? 48;
      const res = await mutateOrQueue("POST", "/calendar", {
        event_id: `rec-${todayIso}-${Date.now()}`,
        start_time: `${todayIso}T07:00:00Z`,
        category: "WORKOUT",
        sport_type: "Run",
        name,
        predicted_tss: tss,
        training_type: recommendation?.workout_type ?? "easy",
        status: "planned",
      });
      showToast(res.queued ? "已离线排队：采纳今日课表" : "已采纳为今日课表", "success");
      if (!res.queued) void refresh({ silent: true, force: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "创建课表失败", "error");
    } finally {
      setBusyAction(false);
    }
  };

  const handleMarkRest = async () => {
    setBusyAction(true);
    try {
      const res = await mutateOrQueue("POST", "/calendar", {
        event_id: `rest-${todayIso}-${Date.now()}`,
        start_time: `${todayIso}T07:00:00Z`,
        category: "NOTE",
        name: "计划休息日",
        training_type: "rest",
        status: "planned",
      });
      showToast(res.queued ? "已离线排队：今日设为休息日" : "已设为今日休息日", "success");
      if (!res.queued) void refresh({ silent: true, force: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "设置失败", "error");
    } finally {
      setBusyAction(false);
    }
  };

  const activeRpe = recentActivity ? (rpeMap[recentActivity.id] ?? recentActivity.rpe ?? null) : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 8 }]}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void runSync(setPullRefreshing)} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.sm, { color: colors.textMuted }]} numberOfLines={1}>
              {formatChineseDate(summary?.today)} · {todayCtx.badgeLabel}
            </Text>
            <Text style={[TYPO.display, { color: colors.textPrimary, marginTop: 2 }]} numberOfLines={1}>
              {todayCtx.greeting}
            </Text>
          </View>
          <View style={styles.headerRight}>
            <PressableScale onPress={() => void runSync(setButtonSyncing)} style={[styles.iconCircle, { backgroundColor: colors.surfaceAlt }]}>
              <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
                {fromCache && pendingCount > 0 ? <CloudOff size={16} color={colors.warning} /> : <RefreshCw size={16} color={colors.textSecondary} />}
              </Animated.View>
            </PressableScale>
            <PressableScale
              onPress={() => openCoach({ contextLabel: `今日 (${todayCtx.badgeLabel})`, initialPrompts: todayCtx.promptSuggestions })}
              style={[styles.iconCircle, { backgroundColor: colors.surfaceAlt }]}
            >
              <MessageSquare size={16} color={colors.textSecondary} />
            </PressableScale>
            <PressableScale onPress={() => navigation.navigate("Analysis", { tab: "body" })} style={styles.readyMini}>
              <ReadinessGauge score={readiness?.score} label={readiness?.label} variant="compact" />
            </PressableScale>
          </View>
        </View>

        {stripSlots ? (
          <PressableScale onPress={() => navigation.navigate("Analysis", { tab: "body" })}>
            <View style={[styles.recoveryStrip, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
              {stripSlots.map((sl, idx) => (
                <View key={sl.label} style={[styles.recCol, idx === 1 ? { alignItems: "center" } : idx === 2 ? { alignItems: "flex-end" } : undefined]}>
                  <Text style={[styles.recVal, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15}>
                    {sl.value}
                    {sl.unit ? <Text style={[styles.unit, { color: colors.textMuted }]}> {sl.unit}</Text> : null}
                  </Text>
                  <View style={styles.recLblRow}>
                    {sl.tone !== "none" ? <View style={[styles.dot, { backgroundColor: toneColor(sl.tone) }]} /> : null}
                    <Text style={[styles.recLbl, { color: colors.textMuted }]} numberOfLines={1}>{sl.label}</Text>
                  </View>
                </View>
              ))}
            </View>
          </PressableScale>
        ) : null}

        {recentActivity ? (
          <PostWorkoutHeroCard
            activity={recentActivity}
            activeRpe={activeRpe}
            onSelectRpe={(v) => void handleQuickRpe(v)}
            onOpenDetail={() => navigation.navigate("ActivityDetail", { activityId: recentActivity.id, title: recentActivity.name ?? "今日活动" })}
          />
        ) : (
          <WorkoutHeroCard
            workout={todayCtx.mode === "rest_day" ? null : todayWorkout}
            isRestDay={todayCtx.mode === "rest_day"}
            isEvening={todayCtx.mode === "evening"}
            primaryHint={todayCtx.primaryHint}
            recommendation={recommendation}
            nextWorkout={nextUpcoming}
            hasAnyHistory={hasAnyHistory}
            busyAction={busyAction}
            onOpenDetail={(event) => navigation.navigate("WorkoutDetail", { event })}
            onOpenAdjust={() => setAdjustOpen(true)}
            onOpenCalendar={() => navigation.navigate("Training", { subTab: "schedule", calMode: "week" })}
            onAdoptRecommendation={() => void handleAdoptRec()}
            onMarkRestDay={() => void handleMarkRest()}
            onOpenStrength={() => navigation.navigate("StrengthLog")}
          />
        )}

        <View style={styles.bentoRow}>
          <PressableScale style={{ flex: 1 }} onPress={() => navigation.navigate("Training", { subTab: "schedule", calMode: "week" })}>
            <Card style={styles.bentoTile}>
              <View style={styles.rowBetween}>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>{bentoLeft.title}</Text>
                {bentoLeft.badge ? (
                  <Text style={[styles.ratioInline, { color: toneColor(bentoLeft.badge.tone) }]}>{bentoLeft.badge.text}</Text>
                ) : null}
              </View>
              <Text style={[styles.bentoNum, { color: colors.textPrimary }]} numberOfLines={1}>
                {bentoLeft.heroValue}
                <Text style={[styles.unit, { color: colors.textMuted }]}> {bentoLeft.heroUnit}</Text>
              </Text>
              <View style={styles.wkBarsRow}>
                {bentoLeft.bars.map((b, i) => {
                  const hAct = b.actual > 0 ? Math.max(4, Math.round((b.actual / b.maxKm) * 30)) : 0;
                  const hPlan = b.plan > 0 ? Math.max(4, Math.round((b.plan / b.maxKm) * 30)) : 0;
                  return (
                    <View key={i} style={styles.wkBarCol}>
                      <View style={styles.wkBarTrack}>
                        {hAct > 0 ? (
                          <View style={[styles.wkBarSolid, { height: hAct, backgroundColor: colors.accent }]} />
                        ) : hPlan > 0 ? (
                          <View style={[styles.wkBarPlan, { height: hPlan, borderColor: b.isToday ? colors.accent : colors.borderStrong }]} />
                        ) : (
                          <View style={[styles.wkBarRest, { backgroundColor: colors.border }]} />
                        )}
                      </View>
                      <Text style={{ fontSize: 10, color: b.isToday ? colors.accent : colors.textMuted, fontWeight: b.isToday ? "700" : "400" }}>
                        {b.lbl}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </Card>
          </PressableScale>

          <PressableScale style={{ flex: 1 }} onPress={() => navigation.navigate("Analysis", { tab: "load" })}>
            <Card style={styles.bentoTile}>
              <View style={styles.rowBetween}>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>{bentoRight.title}</Text>
                {bentoRight.badge ? (
                  <Text style={[styles.ratioInline, { color: toneColor(bentoRight.badge.tone) }]}>{bentoRight.badge.text}</Text>
                ) : null}
              </View>
              <Text style={[styles.bentoNum, { color: bentoRight.heroTone === "neutral" ? colors.textPrimary : toneColor(bentoRight.heroTone) }]} numberOfLines={1}>
                {bentoRight.heroValue}
              </Text>
              <View style={{ gap: 4, marginTop: 4 }}>
                {bentoRight.rows.map(([k, v]) => (
                  <View key={k} style={styles.rowBetween}>
                    <Text style={[styles.subK, { color: colors.textMuted }]}>{k}</Text>
                    <Text style={[styles.subV, { color: colors.textPrimary }]}>{v}</Text>
                  </View>
                ))}
              </View>
            </Card>
          </PressableScale>
        </View>

        {primaryGoal && raceCountdown != null ? (
          <PressableScale onPress={() => navigation.navigate("Goals")} style={[styles.inlineRow, { borderTopColor: colors.border }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]} numberOfLines={1}>{primaryGoal.name}</Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
                {primaryGoal.target_time_s ? `目标 ${formatClockTime(primaryGoal.target_time_s)}` : primaryGoal.target_date}
                {goalPred?.predicted_time_s ? ` · 当前预测 ${formatClockTime(goalPred.predicted_time_s)}` : ""}
              </Text>
            </View>
            <Text style={[styles.cdNum, { color: colors.textPrimary }]}>
              {Math.max(0, raceCountdown)}<Text style={[styles.unit, { color: colors.textMuted }]}> 天</Text>
            </Text>
          </PressableScale>
        ) : null}

        {pendingAdjustments.length > 0 ? (
          <PressableScale onPress={() => setDiffOpen(true)} style={[styles.inlineRow, { borderTopColor: colors.border }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.sm, { color: colors.warning, fontWeight: "600" }]}>{pendingAdjustments.length} 条课表微调待确认</Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>{formatAdjustReason(pendingAdjustments[0]?.reason)}</Text>
            </View>
            <ChevronRight size={16} color={colors.textMuted} />
          </PressableScale>
        ) : null}

        {warnShoe ? (
          <PressableScale onPress={() => navigation.navigate("Me", { focus: "shoes" })} style={[styles.inlineRow, { borderTopColor: colors.border }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "500" }]} numberOfLines={1}>跑鞋提醒 · {warnShoe.name}</Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]}>
                已跑 {Math.round((warnShoe.distance_m ?? 0) / 1000)} / {Math.round((warnShoe.max_distance_m ?? 800_000) / 1000)} 公里
              </Text>
            </View>
            <ChevronRight size={16} color={colors.textMuted} />
          </PressableScale>
        ) : null}
      </ScrollView>

      <AdjustTodaySheet visible={adjustOpen} onClose={() => setAdjustOpen(false)} workout={todayWorkout} todayIso={todayIso} />
      <AdjustmentsSheet visible={diffOpen} onClose={() => setDiffOpen(false)} items={pendingAdjustments} />
      
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingBottom: 36, gap: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, paddingTop: 4 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconCircle: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  readyMini: { marginLeft: 2 },
  recoveryStrip: { flexDirection: "row", paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  recCol: { flex: 1, minWidth: 0 },
  recVal: { fontSize: 18, fontWeight: "700", letterSpacing: -0.3, fontVariant: ["tabular-nums"] },
  recLblRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  recLbl: { fontSize: 11 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  unit: { fontSize: 11, fontWeight: "400" },
  tabular: { fontVariant: ["tabular-nums"] },
  bentoRow: { flexDirection: "row", gap: 10 },
  bentoTile: { padding: 14, minHeight: 126, justifyContent: "space-between" },
  bentoNum: { fontSize: 24, fontWeight: "700", letterSpacing: -0.6, marginTop: 4, fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 6 },
  ratioInline: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  subK: { fontSize: 12 },
  subV: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  wkBarsRow: { flexDirection: "row", alignItems: "flex-end", gap: 2, marginTop: 8 },
  wkBarCol: { flex: 1, alignItems: "center", gap: 4 },
  wkBarTrack: { height: 32, justifyContent: "flex-end", alignItems: "center" },
  wkBarSolid: { width: 7, borderRadius: 2.5 },
  wkBarPlan: { width: 7, borderRadius: 2.5, borderWidth: 1, borderStyle: "dashed" },
  wkBarRest: { width: 5, height: 2, borderRadius: 1 },
  inlineRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, gap: 10 },
  cdNum: { fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
