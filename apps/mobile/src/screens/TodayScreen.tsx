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
import { PressableScale } from "../components/motion/PressableScale";
import { AdjustTodaySheet, AdjustmentsSheet } from "../components/TodayActionSheets";
import { ReadinessAttributionSheet } from "../components/ReadinessAttributionSheet";
import { PostWorkoutHeroCard, WorkoutHeroCard } from "../components/TodayHeroCards";
import { resolveTodayState } from "../core/today-state";
import { resolveTodayBentoLeft, resolveTodayBentoRight, resolveTodayStripSlots, type SlotTone } from "../core/slot-resolvers";
import { fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeCalendarEvent } from "../core/api-normalize";
import { addDaysIso, daysUntil, formatChineseDate, formatClockTime, localTodayIso } from "../core/format";
import type { ActivitySummary, CalendarEvent } from "../core/types";
import type { MainTabParamList, RootStackParamList } from "../navigation/types";

const REASON_MAP: Record<string, string> = { fatigue: "疲劳偏高，建议查看后续课表微调", hrv_low: "心率变异偏低，建议降低近期强度", sleep: "睡眠不足，建议调整恢复节奏", illness: "身体状态欠佳，建议暂缓高强度课表", overload: "近期负荷增速偏快，建议微调跑量" };
const formatAdjustReason = (r?: string | null) =>
  r ? REASON_MAP[r.trim().toLowerCase()] ?? r : "查看并确认后续课表调整";

type TodayNav = CompositeNavigationProp<BottomTabNavigationProp<MainTabParamList, "Today">, NativeStackNavigationProp<RootStackParamList>>;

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
  const [attributionOpen, setAttributionOpen] = useState(false);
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
    void fetchWithCache<CalendarEvent[]>(`today_upcoming_events_${todayIso}`, `/calendar?from=${next1Iso}&to=${next7Iso}`)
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

  const readyScore = typeof readiness?.score === "number" ? Math.round(readiness.score) : null;
  const readyColor = readyScore == null ? colors.textPrimary : readyScore >= 75 ? colors.success : readyScore >= 50 ? colors.warning : colors.danger;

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
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 10 }]}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void runSync(setPullRefreshing)} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Editorial Masthead */}
        <View style={styles.masthead}>
          <Text style={[styles.dateKicker, { color: colors.textMuted }]} numberOfLines={1}>
            {formatChineseDate(summary?.today)} · {todayCtx.badgeLabel}
          </Text>
          <View style={styles.headerActions}>
            <PressableScale hitSlop={8} onPress={() => void runSync(setButtonSyncing)} style={styles.quietBtn}>
              <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
                {fromCache && pendingCount > 0 ? <CloudOff size={16} color={colors.warning} strokeWidth={1.9} /> : <RefreshCw size={15} color={colors.textSecondary} strokeWidth={1.9} />}
              </Animated.View>
            </PressableScale>
            <PressableScale
              hitSlop={8}
              onPress={() => openCoach({ contextLabel: `今日 (${todayCtx.badgeLabel})`, initialPrompts: todayCtx.promptSuggestions })}
              style={styles.quietBtn}
            >
              <MessageSquare size={15} color={colors.textSecondary} strokeWidth={1.9} />
              <Text style={[styles.quietBtnTxt, { color: colors.textSecondary }]}>教练</Text>
            </PressableScale>
          </View>
        </View>

        {/* Oversized Readiness & Recovery Focal Band */}
        <PressableScale onPress={() => setAttributionOpen(true)}>
          <View style={[styles.readyBand, { borderBottomColor: colors.border }]}>
            <View style={styles.readyLeft}>
              <View style={styles.readyScoreRow}>
                <Text style={[styles.readyHeroNum, { color: colors.textPrimary }]} numberOfLines={1}>
                  {readyScore != null ? readyScore : "--"}
                </Text>
                <View style={[styles.readyDot, { backgroundColor: readyColor }]} />
              </View>
              <Text style={[styles.readyCaption, { color: colors.textMuted }]}>
                {readiness?.diagnosis?.label
                  ? `今日就绪度 · ${readiness.diagnosis.label} ›`
                  : readiness?.label
                    ? `今日就绪度 · ${readiness.label} ›`
                    : "今日就绪度 ›"}
              </Text>
            </View>
            {stripSlots ? (
              <View style={styles.readyRight}>
                {stripSlots.map((sl) => (
                  <View key={sl.label} style={styles.recInlineRow}>
                    <Text style={[styles.recInlineLbl, { color: colors.textMuted }]}>{sl.label}</Text>
                    <Text style={[styles.recInlineVal, { color: colors.textPrimary }]} numberOfLines={1}>
                      {sl.value}
                      {sl.unit ? <Text style={[styles.unitSm, { color: colors.textMuted }]}> {sl.unit}</Text> : null}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </PressableScale>

        {/* Primary Workout Sheet */}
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

        {/* Asymmetric Full-Width Weekly Volume Band (Replaces AI 50/50 Bento) */}
        <PressableScale onPress={() => navigation.navigate("Training", { subTab: "schedule", calMode: "week" })}>
          <View style={[styles.volumeBand, { borderBottomColor: colors.border }]}>
            <View style={styles.volumeLeft}>
              <Text style={[styles.kicker, { color: colors.textMuted }]}>{bentoLeft.title}</Text>
              <Text style={[styles.volumeHero, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                {bentoLeft.heroValue}
              </Text>
              <Text style={[styles.volumeSub, { color: colors.textMuted }]} numberOfLines={1}>
                {bentoLeft.heroUnit}
              </Text>
            </View>
            <View style={styles.wkBarsRow}>
              {bentoLeft.bars.map((b, i) => {
                const hAct = b.actual > 0 ? Math.max(5, Math.round((b.actual / b.maxKm) * 44)) : 0;
                const hPlan = b.plan > 0 ? Math.max(5, Math.round((b.plan / b.maxKm) * 44)) : 0;
                return (
                  <View key={i} style={styles.wkBarCol}>
                    <View style={styles.wkBarTrack}>
                      {hAct > 0 ? <View style={[styles.wkBarSolid, { height: hAct, backgroundColor: colors.accent }]} /> : hPlan > 0 ? <View style={[styles.wkBarPlan, { height: hPlan, borderColor: b.isToday ? colors.accent : colors.borderStrong }]} /> : <View style={[styles.wkBarRest, { backgroundColor: colors.border }]} />}
                    </View>
                    <Text style={{ fontSize: 10, color: b.isToday ? colors.accent : colors.textMuted, fontWeight: b.isToday ? "700" : "400" }}>
                      {b.lbl}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </PressableScale>

        {/* Form & Fitness Ticker */}
        <PressableScale onPress={() => navigation.navigate("Analysis", { tab: "load" })}>
          <View style={[styles.formBand, { borderBottomColor: colors.border }]}>
            <View>
              <Text style={[styles.kicker, { color: colors.textMuted }]}>{bentoRight.title}</Text>
              <View style={styles.formHeroRow}>
                <Text style={[styles.formHero, { color: bentoRight.heroTone === "neutral" ? colors.textPrimary : toneColor(bentoRight.heroTone) }]}>
                  {bentoRight.heroValue}
                </Text>
                {bentoRight.badge ? (
                  <Text style={[styles.formBadge, { color: toneColor(bentoRight.badge.tone) }]}>{bentoRight.badge.text}</Text>
                ) : null}
              </View>
            </View>
            <View style={styles.formRight}>
              {bentoRight.rows.map(([k, v]) => (
                <View key={k} style={styles.recInlineRow}>
                  <Text style={[styles.recInlineLbl, { color: colors.textMuted }]}>{k}</Text>
                  <Text style={[styles.recInlineVal, { color: colors.textPrimary }]}>{v}</Text>
                </View>
              ))}
            </View>
          </View>
        </PressableScale>

        {/* Race Countdown Poster Strip */}
        {primaryGoal && raceCountdown != null ? (
          <PressableScale onPress={() => navigation.navigate("Goals")} style={[styles.raceStrip, { borderBottomColor: colors.border }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.kicker, { color: colors.textMuted }]}>目标赛事</Text>
              <Text style={[styles.raceName, { color: colors.textPrimary }]} numberOfLines={1}>{primaryGoal.name}</Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
                {primaryGoal.target_time_s ? `目标 ${formatClockTime(primaryGoal.target_time_s)}` : primaryGoal.target_date}
                {goalPred?.predicted_time_s ? ` · 预测 ${formatClockTime(goalPred.predicted_time_s)}` : ""}
              </Text>
            </View>
            <View style={styles.raceCdRight}>
              <Text style={[styles.raceCdNum, { color: colors.accent }]}>{Math.max(0, raceCountdown)}</Text>
              <Text style={[styles.kicker, { color: colors.textMuted }]}>天</Text>
            </View>
          </PressableScale>
        ) : null}

        {pendingAdjustments.length > 0 ? (
          <PressableScale onPress={() => setDiffOpen(true)} style={[styles.alertRow, { borderBottomColor: colors.border }]}>
            <View style={[styles.alertBar, { backgroundColor: colors.warning }]} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.sm, { color: colors.warning, fontWeight: "600" }]}>{pendingAdjustments.length} 条课表微调待确认</Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>{formatAdjustReason(pendingAdjustments[0]?.reason)}</Text>
            </View>
            <ChevronRight size={15} color={colors.textMuted} />
          </PressableScale>
        ) : null}

        {warnShoe ? (
          <PressableScale onPress={() => navigation.navigate("Me", { focus: "shoes" })} style={styles.alertRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "500" }]} numberOfLines={1}>跑鞋里程提醒 · {warnShoe.name}</Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]}>
                已跑 {Math.round((warnShoe.distance_m ?? 0) / 1000)} / {Math.round((warnShoe.max_distance_m ?? 800_000) / 1000)} 公里
              </Text>
            </View>
            <ChevronRight size={15} color={colors.textMuted} />
          </PressableScale>
        ) : null}
      </ScrollView>

      <AdjustTodaySheet visible={adjustOpen} onClose={() => setAdjustOpen(false)} workout={todayWorkout} todayIso={todayIso} />
      <AdjustmentsSheet visible={diffOpen} onClose={() => setDiffOpen(false)} items={pendingAdjustments} />
      <ReadinessAttributionSheet
        visible={attributionOpen}
        onClose={() => setAttributionOpen(false)}
        summary={summary}
        onOpenBody={() => {
          setAttributionOpen(false);
          navigation.navigate("Analysis", { tab: "body" });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 18, paddingBottom: 40, gap: 20 },
  masthead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  dateKicker: { fontSize: 12, fontWeight: "500", letterSpacing: 0.2 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 16 },
  quietBtn: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 4 },
  quietBtnTxt: { fontSize: 13, fontWeight: "600" },
  readyBand: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth, gap: 16 },
  readyLeft: { gap: 2 },
  readyScoreRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  readyHeroNum: { fontSize: 54, lineHeight: 58, fontWeight: "700", letterSpacing: -2.2, fontVariant: ["tabular-nums"], includeFontPadding: false },
  readyDot: { width: 8, height: 8, borderRadius: 4, marginTop: 10 },
  readyCaption: { fontSize: 12, fontWeight: "500" },
  readyRight: { flex: 1, gap: 6, alignItems: "flex-end", paddingBottom: 4 },
  recInlineRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  recInlineLbl: { fontSize: 11 },
  recInlineVal: { fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
  unitSm: { fontSize: 11, fontWeight: "400" },
  tabular: { fontVariant: ["tabular-nums"] },
  kicker: { fontSize: 11, fontWeight: "600", letterSpacing: 0.3 },
  volumeBand: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth, gap: 16 },
  volumeLeft: { minWidth: 112 },
  volumeHero: { fontSize: 40, lineHeight: 44, fontWeight: "700", letterSpacing: -1.4, marginTop: 4, fontVariant: ["tabular-nums"], includeFontPadding: false },
  volumeSub: { fontSize: 12, marginTop: 2, fontVariant: ["tabular-nums"] },
  wkBarsRow: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 4, maxWidth: 210 },
  wkBarCol: { flex: 1, alignItems: "center", gap: 5 },
  wkBarTrack: { height: 46, justifyContent: "flex-end", alignItems: "center" },
  wkBarSolid: { width: 8, borderRadius: 2 },
  wkBarPlan: { width: 8, borderRadius: 2, borderWidth: 1, borderStyle: "dashed" },
  wkBarRest: { width: 6, height: 2, borderRadius: 1 },
  formBand: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 20, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
  formHeroRow: { flexDirection: "row", alignItems: "baseline", gap: 10, marginTop: 4 },
  formHero: { fontSize: 30, lineHeight: 34, fontWeight: "700", letterSpacing: -0.8, fontVariant: ["tabular-nums"], includeFontPadding: false },
  formBadge: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  formRight: { alignItems: "flex-end", gap: 6 },
  raceStrip: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
  raceName: { fontSize: 17, fontWeight: "700", letterSpacing: -0.3, marginTop: 3 },
  raceCdRight: { flexDirection: "row", alignItems: "baseline", gap: 3 },
  raceCdNum: { fontSize: 34, lineHeight: 38, fontWeight: "700", letterSpacing: -1.2, fontVariant: ["tabular-nums"], includeFontPadding: false },
  alertRow: { flexDirection: "row", alignItems: "center", paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 10 },
  alertBar: { width: 3, height: 28, borderRadius: 1.5 },
});
