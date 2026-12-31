import { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, Plus } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useToast } from "../components/motion/ToastProvider";
import { PressableScale } from "../components/motion/PressableScale";
import { SegmentedControl } from "../components/motion/SegmentedControl";
import { ActionButton, ListRow, Panel, StatusPill, UnderlineTabs } from "../components/UiPrimitives";
import { ScreenHeader } from "../components/ScreenHeader";
import { TrainingPlanTab } from "../components/TrainingPlanTab";
import { TrainingCalendarTab } from "../components/TrainingCalendarTab";
import { TrainingStatsStrip } from "../components/TrainingStatsStrip";
import { MiniRouteSvg } from "../components/MiniRouteSvg";
import { AddWorkoutSheet, PlanGenerateSheet } from "../components/TrainingActionSheets";
import { apiJson, fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeCalendarEvent } from "../core/api-normalize";
import type { ActivitySummary, CalendarEvent } from "../core/types";
import {
  addDaysIso,
  formatDistanceKm,
  formatDuration,
  formatPaceFromSpeed,
  localTodayIso,
  monthBoundsIso,
  startOfWeekIso,
} from "../core/format";
import { formatActivityCardMeta, getSportTag, isStrengthSport } from "../core/sport";
import type { MainTabParamList, RootStackParamList, TrainingCalMode, TrainingSubTab } from "../navigation/types";

type SubTab = TrainingSubTab;
type CalMode = TrainingCalMode;
type SportFilter = "all" | "run" | "strength" | "intensity";

function isIntensityActivity(act: ActivitySummary): boolean {
  if ((act.tss ?? 0) >= 60) return true;
  if ((act.intensity_factor ?? 0) >= 0.85) return true;
  if ((act.rpe ?? 0) >= 7) return true;
  return Boolean(act.is_race);
}

export function TrainingScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<MainTabParamList, "Training">>();
  const { colors } = useTheme();
  const { summary, revision, refresh } = useAppData();
  const { openCoach } = useCoach();
  const { showToast } = useToast();

  const todayIso = summary?.today || localTodayIso();

  const [subTab, setSubTab] = useState<SubTab>(route.params?.subTab ?? "schedule");
  const [calMode, setCalMode] = useState<CalMode>(route.params?.calMode ?? "week");
  const [detecting, setDetecting] = useState(false);
  const [selectedDay, setSelectedDay] = useState(() => todayIso);
  const [visibleMonthIso, setVisibleMonthIso] = useState(() => todayIso);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [sportFilter, setSportFilter] = useState<SportFilter>("all");
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [genOpen, setGenOpen] = useState(false);

  useEffect(() => {
    if (route.params?.subTab) setSubTab(route.params.subTab);
    if (route.params?.calMode) setCalMode(route.params.calMode);
  }, [route.params?.subTab, route.params?.calMode]);

  useEffect(() => {
    if (summary?.today && selectedDay === localTodayIso() && summary.today !== selectedDay) {
      setSelectedDay(summary.today);
      setVisibleMonthIso(summary.today);
    }
  }, [summary?.today]);

  const loadData = useCallback(async (forceNetwork = false) => {
    try {
      const bounds = monthBoundsIso(visibleMonthIso);
      const fromEv = addDaysIso(bounds.from, -7);
      const toEv = addDaysIso(bounds.to, 7);
      const actFrom = addDaysIso(todayIso, -90);
      const [evRes, actRes] = await Promise.all([
        fetchWithCache<CalendarEvent[]>(`calendar_m_${visibleMonthIso.slice(0, 7)}`, `/calendar?from=${fromEv}&to=${toEv}`, {
          forceNetwork,
          onUpdate: (fresh) => setEvents((fresh ?? []).map(normalizeCalendarEvent)),
        }),
        fetchWithCache<ActivitySummary[]>("activities_recent", `/activities?from=${actFrom}&to=${todayIso}`, {
          forceNetwork,
          onUpdate: (fresh) => setActivities((fresh ?? []).map(normalizeActivity)),
        }),
      ]);
      setEvents((evRes.data ?? []).map(normalizeCalendarEvent));
      setActivities((actRes.data ?? []).map(normalizeActivity));
    } catch {
      // Cached fallback
    }
  }, [visibleMonthIso, todayIso, revision]);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handlePullRefresh = () => {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    void Promise.all([refresh({ silent: true, force: true }), loadData(true)]).finally(() => setPullRefreshing(false));
  };

  const handleSelectDay = (iso: string) => {
    setSelectedDay(iso);
    if (iso.slice(0, 7) !== visibleMonthIso.slice(0, 7)) {
      setVisibleMonthIso(iso);
    }
  };

  const handleDeleteEvent = (eventId: string, title?: string | null) => {
    Alert.alert("删除计划课表", `确认删除「${title || "计划训练"}」？`, [
      { text: "取消", style: "cancel" },
      {
        text: "删除",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await mutateOrQueue("DELETE", `/calendar/${eventId}`);
              setEvents((prev) => prev.filter((e) => e.id !== eventId));
              showToast("已删除该节计划", "success");
              void refresh({ silent: true, force: true });
            } catch (err) {
              showToast(err instanceof Error ? err.message : "删除失败", "error");
            }
          })();
        },
      },
    ]);
  };

  const handleDetectAdjustments = async () => {
    if (detecting) return;
    const targetEventId = events[0]?.id ?? summary?.today_events?.[0]?.id;
    if (!targetEventId) {
      navigation.navigate("PlanAdjustments");
      return;
    }
    setDetecting(true);
    try {
      await apiJson("/plan/adjustments/detect", { method: "POST", body: JSON.stringify({ event_id: targetEventId }) });
      await refresh({ silent: true, force: true });
      showToast("已完成负荷与恢复检测", "success");
      navigation.navigate("PlanAdjustments");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "检测失败", "error");
    } finally {
      setDetecting(false);
    }
  };

  const weekStart = startOfWeekIso(selectedDay);
  const weekEnd = addDaysIso(weekStart, 6);
  const dayEvents = events.filter((e) => e.scheduled_date?.slice(0, 10) === selectedDay);
  const dayActivities = activities.filter((a) => a.start_time?.slice(0, 10) === selectedDay);
  const weekActivities = activities.filter((a) => {
    const day = a.start_time?.slice(0, 10) ?? "";
    return day >= weekStart && day <= weekEnd;
  });
  const weekEvents = events.filter((e) => {
    const day = e.scheduled_date?.slice(0, 10) ?? "";
    return day >= weekStart && day <= weekEnd;
  });
  const isCurrentWeek = weekStart === startOfWeekIso(todayIso);
  const rawWeekDistanceM = weekActivities.reduce((sum, a) => sum + (a.distance_m ?? 0), 0);
  const planWeekM = (summary?.active_plan?.week_actual_distance_km ?? summary?.coach_context?.recent_load?.weekly_distance_km ?? 0) * 1000;
  const weekDistanceM = isCurrentWeek && planWeekM > rawWeekDistanceM ? planWeekM : rawWeekDistanceM;
  const weekDurationS = weekActivities.reduce((sum, a) => sum + (a.moving_time_s ?? 0), 0);

  const filteredActivities = activities.filter((a) => {
    const sport = (a.sport_type || "").toLowerCase();
    if (sportFilter === "run") return sport.includes("run");
    if (sportFilter === "strength") return isStrengthSport(a.sport_type);
    if (sportFilter === "intensity") return isIntensityActivity(a);
    return true;
  });

  const dayItems = [
    ...dayEvents.map((ev) => ({
      key: `ev-${ev.id}`,
      title: ev.title || "计划训练",
      subtitle: `${formatDistanceKm(ev.target_distance_m)} · ${formatDuration(ev.target_duration_s)} · 负荷 ${ev.target_tss != null ? Math.round(ev.target_tss) : "未记录"}`,
      kind: "plan" as const,
      ev,
    })),
    ...dayActivities.map((act) => ({
      key: `act-${act.id}`,
      title: act.name || act.sport_type || "已完成训练",
      subtitle: formatActivityCardMeta(act),
      kind: "act" as const,
      act,
    })),
  ];

  const renderActivityLogCard = ({ item: act }: { item: ActivitySummary }) => {
    const isStrength = isStrengthSport(act.sport_type);
    const highIntensity = isIntensityActivity(act);
    const accentStripe = isStrength
      ? colors.metricAtl
      : highIntensity
        ? colors.zone4
        : colors.zone2;
    const distKm = act.distance_m && act.distance_m > 0 ? `${(act.distance_m / 1000).toFixed(2)}` : null;
    const pace = !isStrength && act.average_speed ? formatPaceFromSpeed(act.average_speed) : null;
    const hrText = act.average_heartrate ? `${Math.round(act.average_heartrate)}` : null;
    const loadText = act.tss != null ? `${Math.round(act.tss)}` : null;

    return (
      <PressableScale
        scaleTo={0.985}
        onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}
        style={[
          styles.logCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={[styles.logStripe, { backgroundColor: accentStripe }]} />
        <View style={styles.logCardBody}>
          <View style={styles.logTopRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.logMetaTags}>
                <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted }]}>
                  {(act.start_time ?? "").slice(0, 16).replace("T", " ")}
                </Text>
                <StatusPill
                  label={act.is_race ? "正式比赛" : highIntensity ? "强度课" : getSportTag(act.sport_type)}
                  tone={act.is_race ? "accent" : highIntensity ? "warning" : "neutral"}
                />
                {act.rpe != null ? (
                  <Text style={[TYPO.caption, styles.tabular, { color: colors.textSecondary }]}>
                    体感 {act.rpe}/10
                  </Text>
                ) : null}
              </View>
              <Text style={[TYPO.heading, { color: colors.textPrimary, marginTop: 4 }]} numberOfLines={1}>
                {act.name || act.sport_type || "训练记录"}
              </Text>
            </View>
            {act.summary_polyline ? (
              <MiniRouteSvg summaryPolyline={act.summary_polyline} width={70} height={52} strokeColor={accentStripe} />
            ) : (
              <ChevronRight size={16} color={colors.textMuted} />
            )}
          </View>

          <View style={[styles.logMetricsRow, { borderTopColor: colors.border }]}>
            {distKm ? (
              <View style={styles.logMetricCell}>
                <Text style={[styles.logMetricVal, { color: colors.textPrimary }]}>{distKm}</Text>
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>公里</Text>
              </View>
            ) : null}
            <View style={styles.logMetricCell}>
              <Text style={[styles.logMetricVal, { color: colors.textPrimary }]}>{formatDuration(act.moving_time_s)}</Text>
              <Text style={[TYPO.caption, { color: colors.textMuted }]}>用时</Text>
            </View>
            {pace ? (
              <View style={styles.logMetricCell}>
                <Text style={[styles.logMetricVal, { color: colors.accent }]}>{pace}</Text>
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>配速</Text>
              </View>
            ) : null}
            {hrText ? (
              <View style={styles.logMetricCell}>
                <Text style={[styles.logMetricVal, { color: colors.textPrimary }]}>{hrText}</Text>
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>均心率</Text>
              </View>
            ) : loadText ? (
              <View style={styles.logMetricCell}>
                <Text style={[styles.logMetricVal, { color: colors.textPrimary }]}>{loadText}</Text>
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>负荷</Text>
              </View>
            ) : null}
          </View>
        </View>
      </PressableScale>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScreenHeader
        title="训练"
        coachAction={{
          onPress: () =>
            openCoach({
              contextLabel: "训练日历与计划",
              initialPrompts: ["本周课表强度安排是否合理？", "如果这周少跑一次，怎么重排课表？"],
            }),
        }}
        right={
          <ActionButton
            label="记力量"
            size="sm"
            variant="secondary"
            onPress={() => navigation.navigate("StrengthLog")}
          />
        }
      />

      <View style={styles.tabBarWrap}>
        <UnderlineTabs
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: "schedule", label: "日程" },
            { value: "log", label: "记录" },
          ]}
        />
      </View>

      {subTab === "log" ? (
        <FlatList
          data={filteredActivities.slice(0, visibleLimit)}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.logContent}
          refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={handlePullRefresh} tintColor={colors.accent} />}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (filteredActivities.length > visibleLimit) setVisibleLimit((prev) => prev + 25);
          }}
          ListHeaderComponent={
            <View style={{ paddingHorizontal: 18, paddingTop: 2, paddingBottom: 12, gap: 14 }}>
              <TrainingStatsStrip todayIso={todayIso} />
              <SegmentedControl
                compact
                value={sportFilter}
                onChange={(v) => {
                  setSportFilter(v);
                  setVisibleLimit(25);
                }}
                options={[
                  { value: "all", label: "全部" },
                  { value: "run", label: "跑步" },
                  { value: "strength", label: "力量" },
                  { value: "intensity", label: "强度课" },
                ]}
              />
            </View>
          }
          renderItem={renderActivityLogCard}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          ListEmptyComponent={
            <View style={[styles.emptyRow, { backgroundColor: colors.surface, borderColor: colors.border, marginHorizontal: 18 }]}>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>暂无匹配的运动记录</Text>
            </View>
          }
          style={{ flex: 1 }}
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={handlePullRefresh} tintColor={colors.accent} />}
        >
          <View style={styles.toolbarRow}>
            <View style={styles.segmentFlex}>
              <SegmentedControl
                compact
                value={calMode}
                onChange={setCalMode}
                options={[
                  { value: "week", label: "周视图" },
                  { value: "month", label: "月视图" },
                ]}
              />
            </View>
          </View>

          <Panel style={{ paddingBottom: 8 }}>
            <TrainingCalendarTab
              mode={calMode}
              selectedDay={selectedDay}
              onSelectDay={handleSelectDay}
              onMonthChange={(iso) => setVisibleMonthIso(iso)}
              events={events}
              activities={activities}
            />
            <View style={[styles.weekSummaryBox, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.weekSummaryTxt, { color: colors.textSecondary }]}>
                {isCurrentWeek ? "本周实跑" : "所选周实跑"}
                <Text style={{ color: colors.textPrimary, fontWeight: "700" }}> {formatDistanceKm(weekDistanceM)}</Text>
                {" · "}{formatDuration(weekDurationS)}
              </Text>
              <Text style={[styles.weekSummarySub, { color: colors.textMuted }]}>
                {weekActivities.length} 次记录 / {weekEvents.length} 节计划
              </Text>
            </View>
          </Panel>

          <Panel
            title={`${selectedDay.slice(5)} 安排`}
            right={
              <ActionButton
                label="加一节"
                size="sm"
                variant="tonal"
                icon={<Plus size={14} color={colors.accent} />}
                onPress={() => setAddOpen(true)}
              />
            }
          >
            {dayItems.length > 0 ? (
              dayItems.map((item, idx) =>
                item.kind === "plan" ? (
                  <View key={item.key} style={styles.dayRowWrap}>
                    <ListRow
                      title={item.title}
                      subtitle={item.subtitle}
                      onPress={() => navigation.navigate("WorkoutDetail", { event: item.ev })}
                      right={
                        <PressableScale
                          onPress={() => handleDeleteEvent(item.ev.id, item.ev.title)}
                          accessibilityLabel="删除该计划"
                          style={styles.deleteBtn}
                        >
                          <Text style={[styles.deleteTxt, { color: colors.danger }]}>删除</Text>
                        </PressableScale>
                      }
                      last={idx === dayItems.length - 1}
                    />
                  </View>
                ) : (
                  <ListRow
                    key={item.key}
                    title={item.title}
                    subtitle={item.subtitle}
                    onPress={() => navigation.navigate("ActivityDetail", { activityId: item.act.id, title: item.act.name ?? "活动详情" })}
                    right={<StatusPill label="已完成" tone="success" />}
                    last={idx === dayItems.length - 1}
                  />
                ),
              )
            ) : (
              <View style={styles.emptyInline}>
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>当日暂无排课与训练记录</Text>
              </View>
            )}
          </Panel>

          <TrainingPlanTab
            activePlan={summary?.active_plan}
            onOpenPlanDetail={() => navigation.navigate("PlanDetail")}
            detectingAdjustments={detecting}
            onOpenAdjustments={() => void handleDetectAdjustments()}
            onCreateGoal={() => navigation.navigate("Goals")}
          />

          {(summary?.goals?.length ?? 0) > 0 ? (
            <ActionButton
              label="按目标重新定制周期计划"
              variant="ghost"
              onPress={() => setGenOpen(true)}
            />
          ) : null}
        </ScrollView>
      )}

      <AddWorkoutSheet visible={addOpen} onClose={() => setAddOpen(false)} dateIso={selectedDay} onCreated={() => void Promise.all([refresh({ silent: true, force: true }), loadData(true)])} />
      <PlanGenerateSheet visible={genOpen} onClose={() => setGenOpen(false)} goals={summary?.goals ?? []} onGenerated={() => void Promise.all([refresh({ silent: true, force: true }), loadData(true)])} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabular: { fontVariant: ["tabular-nums"] },
  tabBarWrap: { paddingHorizontal: 18, marginBottom: 14 },
  toolbarRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  segmentFlex: { flex: 1 },
  scroll: { paddingHorizontal: 18, paddingTop: 2, paddingBottom: 32, gap: 16 },
  weekSummaryBox: { marginTop: 12, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 },
  weekSummaryTxt: { fontSize: 12 },
  weekSummarySub: { fontSize: 11 },
  dayRowWrap: {},
  deleteBtn: { minWidth: 40, minHeight: 36, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  deleteTxt: { fontSize: 12, fontWeight: "600" },
  emptyInline: { alignItems: "center", paddingVertical: 18 },
  emptyRow: { borderRadius: 14, borderWidth: 1, paddingVertical: 18, alignItems: "center" },
  logContent: { paddingHorizontal: 0, paddingBottom: 32 },
  logCard: {
    marginHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
    flexDirection: "row",
  },
  logStripe: { width: 3.5 },
  logCardBody: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
  logTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  logMetaTags: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  logMetricsRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  logMetricCell: { flex: 1, minWidth: 0, gap: 2 },
  logMetricVal: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
});
