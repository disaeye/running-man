import React, { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, Plus, Trash2 } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../components/motion/ToastProvider";
import { PressableScale } from "../components/motion/PressableScale";
import { UnderlineTabs } from "../components/UiPrimitives";
import { TrainingPlanTab } from "../components/TrainingPlanTab";
import { TrainingCalendarTab } from "../components/TrainingCalendarTab";
import { TrainingStatsStrip } from "../components/TrainingStatsStrip";
import { AddWorkoutSheet, PlanGenerateSheet } from "../components/TrainingActionSheets";
import { apiJson, fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeCalendarEvent } from "../core/api-normalize";
import type { ActivitySummary, CalendarEvent } from "../core/types";
import { addDaysIso, formatDistanceKm, formatDuration, localTodayIso, monthBoundsIso, startOfWeekIso } from "../core/format";
import { formatActivityCardMeta, getSportTag } from "../core/sport";
import type { MainTabParamList, RootStackParamList, TrainingCalMode, TrainingSubTab } from "../navigation/types";

type SubTab = TrainingSubTab;
type CalMode = TrainingCalMode;
type SportFilter = "all" | "run" | "strength";

export function TrainingScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<MainTabParamList, "Training">>();
  const { colors } = useTheme();
  const { summary, revision, refresh } = useAppData();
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
    if (sportFilter === "strength") return sport.includes("strength") || sport.includes("weight");
    return true;
  });

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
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

      {/* Quiet Editorial Sub-toolbar (Zero Pill Soup) */}
      <View style={[styles.subBar, { borderBottomColor: colors.border }]}>
        {subTab === "schedule" ? (
          <View style={styles.modeSwitch}>
            <PressableScale hitSlop={8} onPress={() => setCalMode("week")}>
              <Text style={[styles.modeTxt, { color: calMode === "week" ? colors.textPrimary : colors.textMuted, fontWeight: calMode === "week" ? "700" : "400" }]}>
                周视图
              </Text>
            </PressableScale>
            <Text style={{ color: colors.borderStrong, fontSize: 12 }}>/</Text>
            <PressableScale hitSlop={8} onPress={() => setCalMode("month")}>
              <Text style={[styles.modeTxt, { color: calMode === "month" ? colors.textPrimary : colors.textMuted, fontWeight: calMode === "month" ? "700" : "400" }]}>
                月视图
              </Text>
            </PressableScale>
          </View>
        ) : (
          <View style={styles.modeSwitch}>
            {([
              ["all", "全部"],
              ["run", "跑步"],
              ["strength", "力量"],
            ] as const).map(([key, label], idx) => (
              <React.Fragment key={key}>
                {idx > 0 ? <Text style={{ color: colors.borderStrong, fontSize: 12 }}>/</Text> : null}
                <PressableScale
                  hitSlop={8}
                  onPress={() => {
                    setSportFilter(key);
                    setVisibleLimit(25);
                  }}
                >
                  <Text
                    style={[
                      styles.modeTxt,
                      { color: sportFilter === key ? colors.textPrimary : colors.textMuted, fontWeight: sportFilter === key ? "700" : "400" },
                    ]}
                  >
                    {label}
                  </Text>
                </PressableScale>
              </React.Fragment>
            ))}
          </View>
        )}
        <PressableScale hitSlop={8} onPress={() => navigation.navigate("StrengthLog")}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ fontSize: 12, fontWeight: "700", color: colors.accent }}>
            + 记力量
          </Text>
        </PressableScale>
      </View>

      {subTab === "log" ? (
        <FlatList
          data={filteredActivities.slice(0, visibleLimit)}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl refreshing={pullRefreshing} onRefresh={handlePullRefresh} tintColor={colors.accent} />
          }
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (filteredActivities.length > visibleLimit) {
              setVisibleLimit((prev) => prev + 25);
            }
          }}
          ListHeaderComponent={<TrainingStatsStrip todayIso={todayIso} />}
          ListEmptyComponent={
            <View style={[styles.emptyRow, { borderColor: colors.border }]}>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>暂无匹配的运动记录</Text>
            </View>
          }
          renderItem={({ item: act, index: idx }) => (
            <PressableScale
              onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}
              style={[
                styles.logRow,
                {
                  borderBottomColor: colors.border,
                  borderBottomWidth: idx === Math.min(filteredActivities.length, visibleLimit) - 1 ? 0 : StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.logTitleRow}>
                  <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {act.name || act.sport_type || "训练记录"}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11 }}>{getSportTag(act.sport_type)}</Text>
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3, fontVariant: ["tabular-nums"] }}>
                  {(act.start_time ?? "").slice(0, 10)} · {formatActivityCardMeta(act)}
                </Text>
              </View>
              <ChevronRight size={15} color={colors.textMuted} />
            </PressableScale>
          )}
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={pullRefreshing} onRefresh={handlePullRefresh} tintColor={colors.accent} />
          }
        >
          <TrainingCalendarTab
            mode={calMode}
            selectedDay={selectedDay}
            onSelectDay={handleSelectDay}
            onMonthChange={(iso) => setVisibleMonthIso(iso)}
            events={events}
            activities={activities}
          />

          <Text style={[styles.weekSummaryText, { color: colors.textMuted }]}>
            {isCurrentWeek ? "本周实跑" : "所选周实跑"} {formatDistanceKm(weekDistanceM)} · {formatDuration(weekDurationS)} · {weekActivities.length} 次记录 / {weekEvents.length} 节计划
          </Text>

          <View style={styles.dayHeader}>
            <Text style={[styles.subHeading, { color: colors.textSecondary }]}>{selectedDay.slice(5)} 安排</Text>
            <PressableScale onPress={() => setAddOpen(true)} style={styles.inlineAdd}>
              <Plus size={13} color={colors.accent} />
              <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "600" }}>加一节课</Text>
            </PressableScale>
          </View>

          {dayEvents.map((ev) => (
            <PressableScale
              key={ev.id}
              onPress={() => navigation.navigate("WorkoutDetail", { event: ev })}
              style={[styles.timelineRow, { borderLeftColor: colors.accent, borderBottomColor: colors.border }]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                  {ev.title || "计划训练"}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3, fontVariant: ["tabular-nums"] }}>
                  {formatDistanceKm(ev.target_distance_m)} · {formatDuration(ev.target_duration_s)} · 负荷 {ev.target_tss ?? "--"}
                </Text>
              </View>
              <PressableScale hitSlop={10} scaleTo={0.9} onPress={() => handleDeleteEvent(ev.id, ev.title)} style={{ padding: 4 }}>
                <Trash2 size={15} color={colors.textMuted} />
              </PressableScale>
            </PressableScale>
          ))}

          {dayActivities.map((act) => (
            <PressableScale
              key={act.id}
              onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}
              style={[styles.timelineRow, { borderLeftColor: colors.success, borderBottomColor: colors.border }]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                  {act.name || act.sport_type || "已完成训练"}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 3, fontVariant: ["tabular-nums"] }}>
                  {formatActivityCardMeta(act)}
                </Text>
              </View>
              <Text style={{ color: colors.success, fontSize: 11, fontWeight: "700" }}>已完成</Text>
            </PressableScale>
          ))}

          {dayEvents.length === 0 && dayActivities.length === 0 ? (
            <View style={[styles.emptyRow, { borderColor: colors.border }]}>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>当日无排课与记录</Text>
            </View>
          ) : null}

          <TrainingPlanTab
            activePlan={summary?.active_plan}
            onOpenPlanDetail={() => navigation.navigate("PlanDetail")}
            detectingAdjustments={detecting}
            onOpenAdjustments={() => void handleDetectAdjustments()}
            onCreateGoal={() => navigation.navigate("Goals")}
          />

          {(summary?.goals?.length ?? 0) > 0 ? (
            <PressableScale onPress={() => setGenOpen(true)} style={[styles.customizeRow, { borderTopColor: colors.border }]}>
              <Text style={{ color: colors.textSecondary, fontWeight: "600", fontSize: 13 }}>按目标重新定制周期计划</Text>
              <ChevronRight size={15} color={colors.textMuted} />
            </PressableScale>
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
  tabBarWrap: { paddingHorizontal: 18 },
  subBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    height: 40,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeSwitch: { flexDirection: "row", alignItems: "center", gap: 10 },
  modeTxt: { fontSize: 12, includeFontPadding: false },
  scroll: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 40, gap: 14 },
  weekSummaryText: { fontSize: 12, fontVariant: ["tabular-nums"] },
  dayHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4 },
  subHeading: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  inlineAdd: { flexDirection: "row", alignItems: "center", gap: 3 },
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    borderLeftWidth: 3,
    paddingLeft: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  itemTitle: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
  emptyRow: { paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: "center" },
  logRow: { flexDirection: "row", alignItems: "center", paddingVertical: 13, gap: 10 },
  logTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  customizeRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth },
});
