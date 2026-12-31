import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { CompositeNavigationProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, CloudOff, RefreshCw } from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { useReducedMotion } from "../components/motion/useReducedMotion";
import { PressableScale } from "../components/motion/PressableScale";
import { ScreenHeader } from "../components/ScreenHeader";
import { ActionButton, Panel, StatusPill } from "../components/UiPrimitives";
import { AdjustTodaySheet, AdjustmentsSheet } from "../components/TodayActionSheets";
import { ReadinessAttributionSheet } from "../components/ReadinessAttributionSheet";
import { PostWorkoutHeroCard, RecoveryInlineGrid, WorkoutHeroCard } from "../components/TodayHeroCards";
import { TodayFooterStrips } from "../components/TodayFooterStrips";
import { TodayWeekBarsCard } from "../components/TodayWeekBarsCard";
import { getActivityDisplayTitle } from "../core/sport";
import { resolveTodayState } from "../core/today-state";
import { resolveTodayBentoLeft, resolveTodayBentoRight, resolveTodayStripSlots, type SlotTone } from "../core/slot-resolvers";
import { fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeCalendarEvent } from "../core/api-normalize";
import { addDaysIso, daysUntil, formatChineseDate, localTodayIso } from "../core/format";
import type { ActivitySummary, CalendarEvent } from "../core/types";
import type { MainTabParamList, RootStackParamList } from "../navigation/types";

type TodayNav = CompositeNavigationProp<BottomTabNavigationProp<MainTabParamList, "Today">, NativeStackNavigationProp<RootStackParamList>>;

export function TodayScreen() {
  const navigation = useNavigation<TodayNav>();
  const { colors } = useTheme();
  const { openCoach } = useCoach();
  const { showToast } = useToast();
  const reducedMotion = useReducedMotion();
  const { summary, fromCache, pendingCount, revision, refresh, syncAllSources } = useAppData();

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

  const toneColor = (t: SlotTone) => {
    if (t === "good") return colors.success;
    if (t === "warn") return colors.warning;
    if (t === "bad") return colors.danger;
    return colors.textMuted;
  };

  const runSync = async (setter: (v: boolean) => void) => {
    if (pullRefreshing || buttonSyncing) return;
    setter(true);
    try {
      const res = await syncAllSources();
      if (!res.refreshOk) {
        showToast(res.errorMessage || "同步失败，请检查网络连接后重试", "error");
      } else if (res.hcSyncedDays > 0) {
        const sleepTxt = res.hcSleepDays > 0 ? `（含 ${res.hcSleepDays} 晚睡眠）` : "";
        showToast(`已同步健康连接 ${res.hcSyncedDays} 天${sleepTxt}并刷新数据`, "success");
      } else if (res.icuQueued) {
        showToast("已触发云端同步并刷新最新数据", "success");
      } else {
        showToast("已刷新最新数据", "success");
      }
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

  const latestWeekAct = useMemo(() => {
    if (weekActs.length === 0) return null;
    return [...weekActs].sort((a, b) => (b.start_time ?? "").localeCompare(a.start_time ?? ""))[0] ?? null;
  }, [weekActs]);

  const stripSlots = useMemo(() => resolveTodayStripSlots(summary, weekActs), [summary, weekActs]);
  const bentoLeft = useMemo(() => resolveTodayBentoLeft(summary, weekActs, todayIso), [summary, weekActs, todayIso]);
  const bentoRight = useMemo(() => resolveTodayBentoRight(summary, weekActs), [summary, weekActs]);
  const hasAnyHistory = weekActs.length > 0 || (summary?.pmc_14d?.length ?? 0) > 0 || (summary?.lifetime?.total_activities ?? 0) > 0;

  const readyScore = typeof readiness?.score === "number" ? Math.round(readiness.score) : null;
  let readyColor = colors.textPrimary;
  let readyTone: "success" | "warning" | "danger" = "success";
  if (readyScore != null) {
    if (readyScore >= 75) {
      readyColor = colors.success;
      readyTone = "success";
    } else if (readyScore >= 50) {
      readyColor = colors.warning;
      readyTone = "warning";
    } else {
      readyColor = colors.danger;
      readyTone = "danger";
    }
  }

  let bentoBadgeTone: "success" | "warning" | "danger" | "neutral" = "neutral";
  if (bentoRight.badge?.tone === "good") bentoBadgeTone = "success";
  else if (bentoRight.badge?.tone === "warn") bentoBadgeTone = "warning";
  else if (bentoRight.badge?.tone === "bad") bentoBadgeTone = "danger";
  const diagnosisLabel = readiness?.diagnosis?.label ?? readiness?.label ?? "状态评估";
  const coachLine = recommendation?.rationale || todayCtx.primaryHint;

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
  const planMatch = bentoLeft.heroUnit.match(/已跑\s*\/\s*(\d+)/);

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScreenHeader
        title={formatChineseDate(summary?.today)}
        eyebrow={`${todayCtx.badgeLabel}${fromCache && pendingCount > 0 ? ` · 离线缓存 (${pendingCount} 待传)` : ""}`}
        coachAction={{
          onPress: () => openCoach({ contextLabel: `今日 (${todayCtx.badgeLabel})`, initialPrompts: todayCtx.promptSuggestions }),
        }}
        right={
          <PressableScale
            onPress={() => void runSync(setButtonSyncing)}
            pressEffect="fade"
            accessibilityRole="button"
            accessibilityLabel="同步最新数据"
            style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
              {fromCache && pendingCount > 0 ? (
                <CloudOff size={16} color={colors.warning} />
              ) : (
                <RefreshCw size={16} color={colors.textSecondary} />
              )}
            </Animated.View>
          </PressableScale>
        }
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void runSync(setPullRefreshing)} tintColor={colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Recovery conclusion band — text conclusion leads, score supports */}
        <Panel
          title="身体恢复状态"
          right={
            <PressableScale onPress={() => setAttributionOpen(true)} pressEffect="fade" style={styles.scoreChip}>
              <View style={[styles.statusDot, { backgroundColor: readyColor }]} />
              <Text style={[styles.scoreChipTxt, { color: colors.textPrimary }]}>{readyScore ?? "--"}</Text>
              <Text style={[TYPO.caption, { color: colors.textMuted }]}>分</Text>
              <ChevronRight size={14} color={colors.textMuted} />
            </PressableScale>
          }
        >
          <View style={styles.readinessSummary}>
            <StatusPill label={diagnosisLabel} tone={readyTone} />
            <Text style={[TYPO.sm, styles.readinessText, { color: colors.textPrimary }]} numberOfLines={2}>
              {coachLine}
            </Text>
          </View>
          {stripSlots ? (
            <View style={{ marginTop: 10 }}>
              <RecoveryInlineGrid slots={stripSlots} />
            </View>
          ) : null}
        </Panel>

        {/* 2. Today's execution prescription — single visual anchor */}
        {recentActivity ? (
          <PostWorkoutHeroCard
            activity={recentActivity}
            activeRpe={activeRpe}
            onSelectRpe={(v) => void handleQuickRpe(v)}
            onOpenDetail={() => navigation.navigate("ActivityDetail", { activityId: recentActivity.id, title: getActivityDisplayTitle(recentActivity) })}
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

        <TodayWeekBarsCard
          todayIso={todayIso}
          weekActivities={weekActs}
          onOpenActivity={(act) =>
            navigation.navigate("ActivityDetail", { activityId: act.id, title: getActivityDisplayTitle(act) })
          }
        />

        {/* 3. Weekly volume & form — clean paired panels with distinct chart forms */}
        <Panel
          title={bentoLeft.title}
          subtitle={bentoLeft.heroUnit}
          right={
            <PressableScale onPress={() => navigation.navigate("Training", { subTab: "schedule", calMode: "week" })} pressEffect="fade" style={styles.inlineLink}>
              <Text style={[TYPO.caption, { color: colors.accent, fontWeight: "600" }]}>周历</Text>
              <ChevronRight size={14} color={colors.accent} />
            </PressableScale>
          }
        >
          <View style={styles.weekSummaryRow}>
            <View>
              <Text style={[TYPO.metric, { color: colors.textPrimary }]}>
                {bentoLeft.heroValue}
                <Text style={[TYPO.caption, { color: colors.textMuted }]}> 公里</Text>
              </Text>
              {planMatch ? (
                <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]}>
                  目标 {planMatch[1]} 公里 · 完成 {Math.min(100, Math.round((parseFloat(bentoLeft.heroValue) / Math.max(1, Number(planMatch[1]))) * 100))}%
                </Text>
              ) : null}
            </View>
            {bentoLeft.badge ? <StatusPill label={bentoLeft.badge.text} tone="neutral" /> : null}
          </View>

          <View style={styles.weekChart}>
            {bentoLeft.bars.map((b, i) => {
              const hAct = b.actual > 0 ? Math.max(6, Math.round((b.actual / b.maxKm) * 64)) : 0;
              const hPlan = b.plan > 0 ? Math.max(6, Math.round((b.plan / b.maxKm) * 64)) : 0;
              return (
                <View key={i} style={styles.weekCol}>
                  <View style={styles.weekBarTrack}>
                    {b.actual > 0 ? (
                      <View style={[styles.barSolid, { height: hAct, backgroundColor: b.isToday ? colors.accent : colors.textSecondary }]} />
                    ) : b.plan > 0 ? (
                      <View style={[styles.barPlan, { height: hPlan, borderColor: b.isToday ? colors.accent : colors.borderStrong }]} />
                    ) : (
                      <View style={[styles.barRest, { backgroundColor: colors.borderStrong }]} />
                    )}
                  </View>
                  <Text style={[styles.weekLbl, { color: b.isToday ? colors.accent : colors.textMuted, fontWeight: b.isToday ? "700" : "400" }]}>
                    {b.lbl}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={[styles.formDivider, { borderTopColor: colors.border }]}>
            <PressableScale
              onPress={() => navigation.navigate("Analysis", { tab: "load" })}
              pressEffect="fade"
              style={styles.formRow}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.formTitleRow}>
                  <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>训练负荷与新鲜度</Text>
                  {bentoRight.badge ? <StatusPill label={bentoRight.badge.text} tone={bentoBadgeTone} /> : null}
                </View>
                <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]}>
                  {bentoRight.rows.map(([k, v]) => `${k} ${v}`).join(" · ")}
                </Text>
              </View>
              <View style={styles.formValRight}>
                <Text style={[TYPO.metric, { color: bentoRight.heroTone === "neutral" ? colors.textPrimary : toneColor(bentoRight.heroTone) }]}>
                  {bentoRight.heroValue}
                </Text>
                <ChevronRight size={15} color={colors.textMuted} />
              </View>
            </PressableScale>
          </View>
        </Panel>

        <TodayFooterStrips
          primaryGoal={primaryGoal}
          raceCountdown={raceCountdown}
          goalPredTimeS={goalPred?.predicted_time_s}
          recentActivity={recentActivity}
          latestWeekAct={latestWeekAct}
          pendingAdjustments={pendingAdjustments}
          warnShoe={warnShoe ?? null}
          onOpenGoals={() => navigation.navigate("Goals")}
          onOpenActivity={(act) => navigation.navigate("ActivityDetail", { activityId: act.id, title: getActivityDisplayTitle(act) })}
          onOpenAdjustments={() => setDiffOpen(true)}
          onOpenShoes={() => navigation.navigate("Me", { focus: "shoes" })}
        />

        <View style={styles.footerActions}>
          <ActionButton label="打开训练日历" variant="secondary" onPress={() => navigation.navigate("Training", { subTab: "schedule", calMode: "week" })} style={{ flex: 1 }} />
          <ActionButton label="力量记录" variant="secondary" onPress={() => navigation.navigate("StrengthLog")} style={{ flex: 1 }} />
        </View>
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
  scroll: { paddingHorizontal: 18, paddingTop: 0, paddingBottom: 32, gap: 14 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  scoreChip: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8 },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginRight: 2 },
  scoreChipTxt: { fontSize: 18, fontWeight: "700", fontVariant: ["tabular-nums"] },
  readinessSummary: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  readinessText: { flex: 1, minWidth: 0, fontWeight: "500" },
  detailLink: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: 10, alignSelf: "flex-start", minHeight: 28 },
  inlineLink: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 32 },
  weekSummaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  weekChart: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 14, height: 88, paddingHorizontal: 2 },
  weekCol: { flex: 1, alignItems: "center", gap: 6 },
  weekBarTrack: { height: 66, justifyContent: "flex-end", alignItems: "center" },
  barSolid: { width: 16, borderRadius: 4 },
  barPlan: { width: 16, borderRadius: 4, borderWidth: 1, borderStyle: "dashed" },
  barRest: { width: 10, height: 2, borderRadius: 1 },
  weekLbl: { fontSize: 11 },
  formDivider: { marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  formRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 44 },
  formTitleRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  formValRight: { flexDirection: "row", alignItems: "center", gap: 4 },
  footerActions: { flexDirection: "row", gap: 10, marginTop: 2 },
});
