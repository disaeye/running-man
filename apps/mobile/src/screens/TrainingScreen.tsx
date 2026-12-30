import React, { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, Plus, Trash2 } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { SegmentedControl } from "../components/motion/SegmentedControl";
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

  // Sync initial selectedDay if summary.today arrives after first render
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
  const weekDistanceM = weekActivities.reduce((sum, a) => sum + (a.distance_m ?? 0), 0);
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
      <View style={[styles.subBar, { borderBottomColor: colors.border }]}>
        {subTab === "schedule" ? (
          <View style={styles.segWrap}>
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
        ) : (
          <Text style={{ color: colors.textMuted, fontSize: 12, includeFontPadding: false }}>
            近 90 天训练记录
          </Text>
        )}
        <PressableScale onPress={() => navigation.navigate("StrengthLog")} style={[styles.quickStrength, { backgroundColor: colors.accentSoft }]}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ fontSize: 12, fontWeight: "700", includeFontPadding: false, color: colors.accent }}>+ 记力量</Text>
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
          ListHeaderComponent={
            <View style={{ gap: 12 }}>
              <TrainingStatsStrip todayIso={todayIso} />
              <SegmentedControl
                value={sportFilter}
                onChange={(val) => {
                  setSportFilter(val);
                  setVisibleLimit(25);
                }}
                options={[
                  { value: "all", label: "全部" },
                  { value: "run", label: "跑步" },
                  { value: "strength", label: "力量" },
                ]}
              />
            </View>
          }
          ListEmptyComponent={
            <Card>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>暂无匹配的运动记录</Text>
            </Card>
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
              当周实跑 {formatDistanceKm(weekDistanceM)} · {formatDuration(weekDurationS)} · {weekActivities.length} 次记录 / {weekEvents.length} 节计划
            </Text>

            <View style={styles.rowBetween}>
              <Text style={[styles.subHeading, { color: colors.textMuted }]}>{selectedDay.slice(5)} 安排</Text>
              <PressableScale onPress={() => setAddOpen(true)} style={styles.inlineAdd}>
                <Plus size={13} color={colors.accent} />
                <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "600" }}>加一节课</Text>
              </PressableScale>
            </View>

            {dayEvents.map((ev) => (
              <PressableScale key={ev.id} onPress={() => navigation.navigate("WorkoutDetail", { event: ev })}>
                <Card>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                      {ev.title || "计划训练"}
                    </Text>
                    <PressableScale hitSlop={10} scaleTo={0.9} onPress={() => handleDeleteEvent(ev.id, ev.title)} style={{ padding: 4 }}>
                      <Trash2 size={15} color={colors.textMuted} />
                    </PressableScale>
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4, fontVariant: ["tabular-nums"] }}>
                    {formatDistanceKm(ev.target_distance_m)} · {formatDuration(ev.target_duration_s)} · 负荷 {ev.target_tss ?? "--"}
                  </Text>
                </Card>
              </PressableScale>
            ))}

            {dayActivities.map((act) => (
              <PressableScale
                key={act.id}
                onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}
              >
                <Card>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                      {act.name || act.sport_type || "已完成训练"}
                    </Text>
                    <Text style={{ color: colors.success, fontSize: 11, fontWeight: "600" }}>已完成</Text>
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4, fontVariant: ["tabular-nums"] }}>
                    {formatActivityCardMeta(act)}
                  </Text>
                </Card>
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
              <PressableScale onPress={() => setGenOpen(true)} style={[styles.loadMoreBtn, { backgroundColor: colors.surface }]}>
                <Text style={{ color: colors.accent, fontWeight: "600", fontSize: 13 }}>按目标定制周期计划</Text>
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
  tabBarWrap: { paddingHorizontal: 16 },
  subBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  segWrap: { width: 136 },
  quickStrength: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  scroll: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 32, gap: 12 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  weekSummaryText: { fontSize: 12, fontVariant: ["tabular-nums"], paddingHorizontal: 2 },
  subHeading: { fontSize: 12, fontWeight: "600" },
  inlineAdd: { flexDirection: "row", alignItems: "center", gap: 4 },
  itemTitle: { fontSize: 15, fontWeight: "600", flex: 1 },
  emptyRow: { paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: "center" },
  logRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12, gap: 10 },
  logTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  loadMoreBtn: { paddingVertical: 12, borderRadius: 12, alignItems: "center" },
});
