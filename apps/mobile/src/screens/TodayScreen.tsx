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
import { apiJson, fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity } from "../core/api-normalize";
import { daysUntil, formatChineseDate, formatClockTime, formatSleepHours } from "../core/format";
import type { ActivitySummary } from "../core/types";
import type { MainTabParamList, RootStackParamList } from "../navigation/types";

const REASON_MAP: Record<string, string> = { fatigue: "疲劳偏高，建议查看后续课表微调", hrv_low: "心率变异偏低，建议降低近期强度", sleep: "睡眠不足，建议调整恢复节奏", illness: "身体状态欠佳，建议暂缓高强度课表", overload: "近期负荷增速偏快，建议微调跑量" };
const formatAdjustReason = (r?: string | null) => (r ? REASON_MAP[r.trim().toLowerCase()] ?? r : "查看并确认后续课表调整");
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
  const [rpeMap, setRpeMap] = useState<Record<string, number>>({});
  const [weekActs, setWeekActs] = useState<ActivitySummary[]>([]);
  const spinAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const toIso = summary?.today ?? new Date().toISOString().slice(0, 10);
    const d = new Date(`${toIso}T00:00:00`);
    d.setDate(d.getDate() - 7);
    const fromIso = d.toISOString().slice(0, 10);
    void fetchWithCache<ActivitySummary[]>("today_week_acts", `/activities?from=${fromIso}&to=${toIso}`)
      .then((res) => setWeekActs(Array.isArray(res.data) ? res.data.map(normalizeActivity) : []))
      .catch(() => null);
  }, [summary?.today, revision]);

  useEffect(() => {
    if (!buttonSyncing || reducedMotion) { spinAnim.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(spinAnim, { toValue: 1, duration: 850, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [buttonSyncing, spinAnim, reducedMotion]);

  const spinDeg = spinAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const todayCtx = useMemo(() => resolveTodayState(summary), [summary]);

  const runSync = async (setter: (v: boolean) => void) => {
    if (pullRefreshing || buttonSyncing) return;
    setter(true);
    try { await refresh({ silent: true, force: true }); showToast("数据已同步", "success"); } finally { setter(false); }
  };
  const handlePullRefresh = () => runSync(setPullRefreshing);
  const handleButtonSync = () => runSync(setButtonSyncing);

  const readiness = summary?.coach_context?.readiness;
  const recovery = summary?.coach_context?.recovery_signals;
  const latestWellness = summary?.wellness_90d?.[summary.wellness_90d.length - 1];
  const latestPmc = summary?.pmc_14d?.[summary.pmc_14d.length - 1];
  const recentLoad = summary?.coach_context?.recent_load;
  const recommendation = summary?.coach_context?.recommendation;
  const primaryGoal = summary?.goals?.find((g) => g.status !== "completed" && g.target_date) ?? summary?.goals?.[0];
  const pendingAdjustments = (summary?.adjustments?.items ?? summary?.adjustments?.adjustments ?? []).filter(
    (a) => !a.status || a.status === "pending",
  );
  const todayWorkout = summary?.today_events?.[0] ?? null;
  const recentActivity = summary?.today_activities?.[0] ?? null;

  const ctlVal = latestPmc?.ctl ?? recentLoad?.ctl;
  const atlVal = latestPmc?.atl ?? recentLoad?.atl;
  const tsbVal = latestPmc?.tsb ?? recentLoad?.tsb;
  const acwrVal = latestPmc?.acwr ?? recentLoad?.acwr;

  const weekDistanceKm = recentLoad?.weekly_distance_km ?? summary?.active_plan?.week_actual_distance_km ?? 0;
  const weekTargetKm = recentLoad?.weekly_target_km ?? summary?.active_plan?.target_distance_km ?? null;

  const raceCountdown = primaryGoal ? daysUntil(primaryGoal.target_date, summary?.today) : null;
  const goalPred = summary?.prediction?.predictions?.find(
    (p) => primaryGoal?.distance_m != null && Math.abs((p.distance_m ?? 0) - primaryGoal.distance_m) < 1500,
  );
  const warnShoe = (summary?.shoes ?? []).find(
    (s) => !s.retired && s.max_distance_m && (s.distance_m ?? 0) / s.max_distance_m >= 0.8,
  );

  // Build 7-day actual vs planned mini-bar chart for This Week Bento tile
  const weekBars = useMemo(() => {
    const labels = ["一", "二", "三", "四", "五", "六", "日"];
    const todayIso = summary?.today || new Date().toISOString().slice(0, 10);
    const d = new Date(`${todayIso}T00:00:00`);
    const dow = d.getDay();
    const mon = new Date(d);
    mon.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow));

    const byDateKm = new Map<string, number>();
    for (const a of [...weekActs, ...(summary?.today_activities ?? [])]) {
      const day = (a.start_time ?? "").slice(0, 10);
      if (day) byDateKm.set(day, Math.max(byDateKm.get(day) ?? 0, (a.distance_m ?? 0) / 1000));
    }
    const planByDateKm = new Map<string, number>();
    for (const e of summary?.today_events ?? []) {
      const day = (e.scheduled_date ?? "").slice(0, 10);
      if (day) planByDateKm.set(day, (planByDateKm.get(day) ?? 0) + (e.target_distance_m ?? 0) / 1000);
    }

    const items = labels.map((lbl, i) => {
      const cur = new Date(mon);
      cur.setDate(mon.getDate() + i);
      const iso = cur.toISOString().slice(0, 10);
      return { lbl, isToday: iso === todayIso, actual: byDateKm.get(iso) ?? 0, plan: planByDateKm.get(iso) ?? 0 };
    });
    const maxKm = Math.max(12, ...items.map((x) => Math.max(x.actual, x.plan)));
    return items.map((x) => ({ ...x, maxKm }));
  }, [summary?.today, summary?.today_activities, summary?.today_events, weekActs]);

  const handleQuickRpe = async (rpe: number) => {
    if (!recentActivity) return;
    setRpeMap((prev) => ({ ...prev, [recentActivity.id]: rpe }));
    try {
      await mutateOrQueue("POST", `/activities/${recentActivity.id}/feedback`, { rpe });
      await apiJson("/plan/adjustments/detect", { method: "POST", body: JSON.stringify({ activity_id: recentActivity.id }) }).catch(() => null);
      showToast(`已记录本次主观体感 ${rpe}/10`, "success");
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "提交失败", "error");
    }
  };

  const activeRpe = recentActivity ? rpeMap[recentActivity.id] ?? recentActivity.rpe ?? null : null;
  const tsbColor = tsbVal == null ? colors.textPrimary : tsbVal >= 0 ? colors.success : tsbVal >= -15 ? colors.warning : colors.danger;
  const ratioColor = acwrVal == null ? colors.textMuted : acwrVal > 1.3 ? colors.danger : acwrVal > 1.15 ? colors.warning : colors.success;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg, paddingTop: Math.max(insets.top, 12) }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={pullRefreshing} onRefresh={() => void handlePullRefresh()} tintColor={colors.accent} />
        }
      >
        {/* Integrated Pure-Black Header: Date/Greeting + Sync/Coach Icons + Readiness Ring */}
        <View style={styles.header}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.sm, { color: colors.textMuted }]} numberOfLines={1}>
              {formatChineseDate(summary?.today)} · {todayCtx.badgeLabel}
            </Text>
            <Text style={[TYPO.display, { color: colors.textPrimary, marginTop: 2 }]}>{todayCtx.greeting}</Text>
          </View>
          <View style={styles.headerRight}>
            <PressableScale onPress={() => void handleButtonSync()} style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
              {buttonSyncing ? (
                <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
                  <RefreshCw size={15} color={colors.accent} />
                </Animated.View>
              ) : fromCache || pendingCount > 0 ? (
                <CloudOff size={15} color={colors.warning} />
              ) : (
                <RefreshCw size={15} color={colors.textSecondary} />
              )}
            </PressableScale>
            <PressableScale
              onPress={() =>
                openCoach({
                  contextLabel: `今日 (${todayCtx.badgeLabel}${todayWorkout?.title ? ` · ${todayWorkout.title}` : ""})`,
                  initialPrompts: todayCtx.promptSuggestions,
                })
              }
              style={[styles.iconCircle, { backgroundColor: colors.surface }]}
            >
              <MessageSquare size={15} color={colors.textSecondary} />
            </PressableScale>
            <PressableScale onPress={() => navigation.navigate("Analysis")} style={styles.readyMini}>
              <ReadinessGauge score={readiness?.score} label={readiness?.label} variant="compact" />
            </PressableScale>
          </View>
        </View>

        {/* Borderless 3-Column Recovery Strip directly on pure black */}
        <PressableScale onPress={() => navigation.navigate("Analysis")}>
          <View style={[styles.recoveryStrip, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
            <View style={[styles.recCol, { flex: 1.35 }]}>
              <Text style={[styles.recVal, { color: colors.textPrimary }]} numberOfLines={1}>
                {formatSleepHours(recovery?.sleep_hours, latestWellness?.sleep_secs)}
              </Text>
              <View style={styles.recLblRow}>
                <View style={[styles.dot, { backgroundColor: colors.success }]} />
                <Text style={[styles.recLbl, { color: colors.textMuted }]} numberOfLines={1}>睡眠</Text>
              </View>
            </View>
            <View style={styles.recCol}>
              <Text style={[styles.recVal, { color: colors.textPrimary }]} numberOfLines={1}>{recovery?.hrv ?? latestWellness?.hrv ?? "--"}<Text style={[styles.unit, { color: colors.textMuted }]}> 毫秒</Text></Text>
              <View style={styles.recLblRow}><View style={[styles.dot, { backgroundColor: colors.success }]} /><Text style={[styles.recLbl, { color: colors.textMuted }]} numberOfLines={1}>心率变异</Text></View>
            </View>
            <View style={[styles.recCol, { alignItems: "flex-end" }]}>
              <Text style={[styles.recVal, { color: colors.textPrimary }]} numberOfLines={1}>{recovery?.resting_hr ?? latestWellness?.resting_hr ?? "--"}<Text style={[styles.unit, { color: colors.textMuted }]}> 次/分</Text></Text>
              <View style={styles.recLblRow}><View style={[styles.dot, { backgroundColor: colors.success }]} /><Text style={[styles.recLbl, { color: colors.textMuted }]} numberOfLines={1}>静息心率</Text></View>
            </View>
          </View>
        </PressableScale>

        {/* Single Focal Hero: Pre-run Workout OR Post-run Completed Activity */}
        {recentActivity ? (
          <PostWorkoutHeroCard
            activity={recentActivity}
            activeRpe={activeRpe}
            onSelectRpe={(v) => void handleQuickRpe(v)}
            onOpenDetail={() => navigation.navigate("ActivityDetail", { activityId: recentActivity.id, title: recentActivity.name ?? "今日活动" })}
          />
        ) : (
          <WorkoutHeroCard
            workout={todayWorkout}
            isEvening={todayCtx.mode === "evening"}
            primaryHint={todayCtx.primaryHint}
            paceTargets={recommendation?.pace_targets}
            onOpenDetail={(event) => navigation.navigate("WorkoutDetail", { event })}
            onOpenAdjust={() => setAdjustOpen(true)}
            onOpenCalendar={() => navigation.navigate("Training")}
          />
        )}

        {/* 2-Column Bento Grid: Weekly Volume Bars vs Current Load Status */}
        <View style={styles.bentoRow}>
          <PressableScale style={{ flex: 1 }} onPress={() => navigation.navigate("Training")}>
            <Card style={styles.bentoTile}>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>本周跑量</Text>
              <Text style={[styles.bentoNum, { color: colors.textPrimary }]} numberOfLines={1}>
                {weekDistanceKm.toFixed(1)}
                <Text style={[styles.unit, { color: colors.textMuted }]}>
                  {weekTargetKm ? ` / ${Math.round(weekTargetKm)} 公里` : " 公里"}
                </Text>
              </Text>
              <View style={styles.wkBarsRow}>
                {weekBars.map((b, i) => {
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

          <PressableScale style={{ flex: 1 }} onPress={() => navigation.navigate("Analysis")}>
            <Card style={styles.bentoTile}>
              <View style={styles.rowBetween}>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>当前状态</Text>
                <Text style={[styles.ratioInline, { color: ratioColor }]}>
                  负荷比 {acwrVal != null ? acwrVal.toFixed(2) : "--"}
                </Text>
              </View>
              <Text style={[styles.bentoNum, { color: tsbColor }]} numberOfLines={1}>
                {tsbVal != null ? `${tsbVal > 0 ? "+" : ""}${tsbVal.toFixed(1)}` : "--"}
              </Text>
              <View style={{ gap: 4, marginTop: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.subK, { color: colors.textMuted }]}>体能</Text>
                  <Text style={[styles.subV, { color: colors.textPrimary }]}>{ctlVal != null ? ctlVal.toFixed(1) : "--"}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={[styles.subK, { color: colors.textMuted }]}>疲劳</Text>
                  <Text style={[styles.subV, { color: colors.textPrimary }]}>{atlVal != null ? atlVal.toFixed(1) : "--"}</Text>
                </View>
              </View>
            </Card>
          </PressableScale>
        </View>

        {/* Clean Borderless Inline Rows: Race Countdown + Pending Adjustments + Shoe Alert */}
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
              <Text style={[TYPO.sm, { color: colors.warning, fontWeight: "600" }]}>
                {pendingAdjustments.length} 条课表微调待确认
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
                {formatAdjustReason(pendingAdjustments[0]?.reason)}
              </Text>
            </View>
            <ChevronRight size={16} color={colors.textMuted} />
          </PressableScale>
        ) : null}

        {warnShoe ? (
          <PressableScale onPress={() => navigation.navigate("Me")} style={[styles.inlineRow, { borderTopColor: colors.border }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "500" }]} numberOfLines={1}>
                跑鞋提醒 · {warnShoe.name}
              </Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]}>
                已跑 {Math.round((warnShoe.distance_m ?? 0) / 1000)} / {Math.round((warnShoe.max_distance_m ?? 800_000) / 1000)} 公里
              </Text>
            </View>
            <ChevronRight size={16} color={colors.textMuted} />
          </PressableScale>
        ) : null}
      </ScrollView>

      <AdjustTodaySheet visible={adjustOpen} onClose={() => setAdjustOpen(false)} workout={todayWorkout} todayIso={summary?.today || new Date().toISOString().slice(0, 10)} />
      <AdjustmentsSheet visible={diffOpen} onClose={() => setDiffOpen(false)} items={pendingAdjustments} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingBottom: 32, gap: 12 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, paddingTop: 4 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconCircle: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  readyMini: { marginLeft: 2 },
  recoveryStrip: { flexDirection: "row", paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  recCol: { flex: 1, minWidth: 0 },
  recVal: { fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
  recLblRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  recLbl: { fontSize: 11 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  unit: { fontSize: 11, fontWeight: "400" },
  tabular: { fontVariant: ["tabular-nums"] },
  bentoRow: { flexDirection: "row", gap: 10 },
  bentoTile: { padding: 14, minHeight: 126, justifyContent: "space-between" },
  bentoNum: { fontSize: 22, fontWeight: "700", letterSpacing: -0.5, marginTop: 4, fontVariant: ["tabular-nums"] },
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
