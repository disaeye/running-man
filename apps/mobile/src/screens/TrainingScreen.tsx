import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react-native";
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
import { formatDistanceKm, formatDuration } from "../core/format";
import { formatActivityCardMeta, getSportTag } from "../core/sport";
import type { RootStackParamList } from "../navigation/types";

type SubTab = "calendar" | "month" | "plan" | "log";
type SportFilter = "all" | "run" | "strength";

const addDaysIso = (baseIso: string, delta: number) => {
  const d = new Date(`${baseIso}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
};
const startOfWeekIso = (baseIso: string) => {
  const d = new Date(`${baseIso}T00:00:00`);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return d.toISOString().slice(0, 10);
};

export function TrainingScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { summary, revision, refresh } = useAppData();
  const { showToast } = useToast();

  const todayIso = summary?.today || new Date().toISOString().slice(0, 10);
  const currentWeekStart = startOfWeekIso(todayIso);

  const [subTab, setSubTab] = useState<SubTab>("calendar");
  const [weekStart, setWeekStart] = useState(() => currentWeekStart);
  const [selectedDay, setSelectedDay] = useState(() => todayIso);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [sportFilter, setSportFilter] = useState<SportFilter>("all");
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [loading, setLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [genOpen, setGenOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const end = addDaysIso(weekStart, 6);
      const actFrom = addDaysIso(todayIso, -90);
      const [evRes, actRes] = await Promise.all([
        fetchWithCache<CalendarEvent[]>(`calendar_${weekStart}`, `/calendar?from=${weekStart}&to=${end}`),
        fetchWithCache<ActivitySummary[]>("activities_recent", `/activities?from=${actFrom}&to=${todayIso}`),
      ]);
      setEvents((evRes.data ?? []).map(normalizeCalendarEvent));
      setActivities((actRes.data ?? []).map(normalizeActivity));
    } catch {
      // Cached state or empty fallback already handled.
    } finally {
      setLoading(false);
    }
  }, [weekStart, todayIso, revision]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const shiftWeek = (deltaDays: number) => {
    const nextStart = addDaysIso(weekStart, deltaDays);
    setWeekStart(nextStart);
    setSelectedDay(nextStart === currentWeekStart ? todayIso : nextStart);
  };

  const jumpToToday = () => {
    setWeekStart(currentWeekStart);
    setSelectedDay(todayIso);
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      await mutateOrQueue("DELETE", `/calendar/${eventId}`);
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      showToast("已删除该节计划", "success");
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleDetectAdjustments = async () => {
    const targetEventId = events[0]?.id ?? summary?.today_events?.[0]?.id;
    if (!targetEventId) {
      navigation.navigate("PlanAdjustments");
      return;
    }
    try {
      await apiJson("/plan/adjustments/detect", {
        method: "POST",
        body: JSON.stringify({ event_id: targetEventId }),
      });
      await refresh();
      showToast("已完成负荷与恢复检测", "success");
      navigation.navigate("PlanAdjustments");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "检测失败", "error");
    }
  };

  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i));
  const weekEnd = weekDays[6]!;
  const dayLabels = ["一", "二", "三", "四", "五", "六", "日"];
  const dayEvents = events.filter((e) => e.scheduled_date?.slice(0, 10) === selectedDay);
  const dayActivities = activities.filter((a) => a.start_time?.slice(0, 10) === selectedDay);

  const weekActivities = activities.filter((a) => {
    const day = a.start_time?.slice(0, 10) ?? "";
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
      <View style={styles.segmentWrap}>
        <UnderlineTabs
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: "calendar", label: "周历" },
            { value: "month", label: "月历" },
            { value: "plan", label: "计划" },
            { value: "log", label: "记录" },
          ]}
        />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void Promise.all([refresh(), loadData()])}
            tintColor={colors.accent}
          />
        }
      >
        {subTab === "calendar" ? (
          <>
            <Card>
              <View style={styles.rowBetween}>
                <PressableScale onPress={() => shiftWeek(-7)} style={styles.navBtn} accessibilityLabel="上一周">
                  <ChevronLeft size={18} color={colors.textSecondary} />
                </PressableScale>
                <View style={styles.weekCenter}>
                  <Text style={[styles.weekTitle, { color: colors.textPrimary }]}>
                    {weekStart} ~ {weekEnd}
                  </Text>
                  {weekStart !== currentWeekStart ? (
                    <PressableScale
                      onPress={jumpToToday}
                      style={[styles.todayChip, { backgroundColor: colors.accentSoft }]}
                    >
                      <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "700" }}>回今天</Text>
                    </PressableScale>
                  ) : null}
                </View>
                <PressableScale onPress={() => shiftWeek(7)} style={styles.navBtn} accessibilityLabel="下一周">
                  <ChevronRight size={18} color={colors.textSecondary} />
                </PressableScale>
              </View>

              <View style={styles.weekGrid}>
                {weekDays.map((iso, idx) => {
                  const selected = iso === selectedDay;
                  const isToday = iso === todayIso;
                  const hasEvent = events.some((e) => e.scheduled_date?.slice(0, 10) === iso);
                  const hasAct = activities.some((a) => a.start_time?.slice(0, 10) === iso);
                  return (
                    <PressableScale
                      key={iso}
                      scaleTo={0.94}
                      onPress={() => setSelectedDay(iso)}
                      style={[
                        styles.dayCell,
                        selected && { backgroundColor: colors.accentSoft, borderColor: colors.accent },
                        !selected && isToday && { borderColor: colors.border },
                      ]}
                    >
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>{dayLabels[idx]}</Text>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: "700",
                          marginTop: 4,
                          color: selected ? colors.accent : colors.textPrimary,
                        }}
                      >
                        {iso.slice(8, 10)}
                      </Text>
                      <View style={styles.dotRow}>
                        {hasEvent ? <View style={[styles.dot, { backgroundColor: colors.accent }]} /> : null}
                        {hasAct ? <View style={[styles.dot, { backgroundColor: colors.success }]} /> : null}
                      </View>
                    </PressableScale>
                  );
                })}
              </View>

              <View style={[styles.weekSummary, { borderTopColor: colors.border }]}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  本周实跑 {formatDistanceKm(weekDistanceM)} · {formatDuration(weekDurationS)} ·{" "}
                  {weekActivities.length} 次记录 / {events.length} 节计划
                </Text>
              </View>
            </Card>

            <View style={styles.rowBetween}>
              <Text style={[styles.subHeading, { color: colors.textMuted }]}>
                {selectedDay} 计划与实跑对照
              </Text>
              <PressableScale
                onPress={() => setAddOpen(true)}
                style={[styles.addBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}
              >
                <Plus size={13} color={colors.accent} />
                <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "700" }}>加一节课</Text>
              </PressableScale>
            </View>

            {dayEvents.map((ev) => (
              <PressableScale key={ev.id} onPress={() => navigation.navigate("WorkoutDetail", { event: ev })}>
                <Card>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                      [计划] {ev.title || ev.workout_type || "训练课"}
                    </Text>
                    <View style={styles.inlineRow}>
                      <PressableScale onPress={() => void handleDeleteEvent(ev.id)} style={{ padding: 4 }}>
                        <Trash2 size={14} color={colors.textMuted} />
                      </PressableScale>
                      <ChevronRight size={16} color={colors.textMuted} />
                    </View>
                  </View>
                  <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                    {formatDistanceKm(ev.target_distance_m)} · {formatDuration(ev.target_duration_s)}
                    {ev.target_tss ? ` · ${Math.round(ev.target_tss)} TSS` : ""}
                  </Text>
                </Card>
              </PressableScale>
            ))}

            {dayActivities.map((act) => (
              <PressableScale
                key={act.id}
                onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}
              >
                <Card style={{ borderColor: colors.success }}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                      [{getSportTag(act.sport_type)}] {act.name || act.sport_type || "运动记录"}
                    </Text>
                    <ChevronRight size={16} color={colors.textMuted} />
                  </View>
                  <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                    {formatActivityCardMeta(act)}
                  </Text>
                </Card>
              </PressableScale>
            ))}

            {dayEvents.length === 0 && dayActivities.length === 0 ? (
              <Card>
                <Text style={{ color: colors.textMuted, fontSize: 14 }}>
                  休息日 · 无计划或记录
                </Text>
              </Card>
            ) : null}
          </>
        ) : null}

        {subTab === "month" ? (
          <TrainingCalendarTab
            onOpenActivity={(activityId) =>
              navigation.navigate("ActivityDetail", { activityId, title: "活动详情" })
            }
          />
        ) : null}

        {subTab === "plan" ? (
          <View style={{ gap: 12 }}>
            <TrainingPlanTab
              activePlan={summary?.active_plan}
              onOpenPlanDetail={() => navigation.navigate("PlanDetail")}
              onOpenAdjustments={() => void handleDetectAdjustments()}
              onCreateGoal={() => navigation.navigate("Goals")}
            />
            {(summary?.goals?.length ?? 0) > 0 ? (
              <PressableScale
                onPress={() => setGenOpen(true)}
                style={[styles.genBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 14 }}>
                  按目标重新生成 / 定制周期计划
                </Text>
              </PressableScale>
            ) : null}
          </View>
        ) : null}

        {subTab === "log" ? (
          <>
            <TrainingStatsStrip todayIso={todayIso} />
            <SegmentedControl
              compact
              value={sportFilter}
              onChange={setSportFilter}
              options={[
                { value: "all", label: "全部" },
                { value: "run", label: "跑步" },
                { value: "strength", label: "力量" },
              ]}
            />

            {filteredActivities.length === 0 ? (
              <Card>
                <Text style={{ color: colors.textMuted, fontSize: 14 }}>
                  该分类下暂无训练记录，下拉可重新同步。
                </Text>
              </Card>
            ) : (
              filteredActivities.slice(0, visibleLimit).map((act) => (
                <PressableScale
                  key={act.id}
                  onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}
                >
                  <Card>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                        {act.name || act.sport_type || "训练记录"}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                        {act.start_time.slice(0, 10)}
                      </Text>
                    </View>
                    <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                      {formatActivityCardMeta(act)}
                    </Text>
                  </Card>
                </PressableScale>
              ))
            )}
            {filteredActivities.length > visibleLimit ? (
              <PressableScale
                onPress={() => setVisibleLimit((n) => n + 25)}
                style={[styles.genBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.accent, fontWeight: "600", fontSize: 13 }}>
                  展开更多（还有 {filteredActivities.length - visibleLimit} 条）
                </Text>
              </PressableScale>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <AddWorkoutSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        dateIso={selectedDay}
        onCreated={() => void Promise.all([refresh(), loadData()])}
      />
      <PlanGenerateSheet
        visible={genOpen}
        onClose={() => setGenOpen(false)}
        goals={summary?.goals ?? []}
        onGenerated={() => void Promise.all([refresh(), loadData()])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  segmentWrap: { marginHorizontal: 16, marginTop: 8 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  navBtn: { padding: 6 },
  weekCenter: { flexDirection: "row", alignItems: "center", gap: 8 },
  weekTitle: { fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
  todayChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  weekGrid: { flexDirection: "row", justifyContent: "space-between", marginTop: 12 },
  dayCell: { width: "13.5%", alignItems: "center", paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: "transparent" },
  dotRow: { flexDirection: "row", gap: 3, marginTop: 4, height: 6 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  weekSummary: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, alignItems: "center" },
  subHeading: { fontSize: 12, fontWeight: "600" },
  addBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  itemTitle: { fontSize: 15, fontWeight: "700", flex: 1, marginRight: 8 },
  itemMeta: { fontSize: 13, marginTop: 6, fontVariant: ["tabular-nums"] },
  genBtn: { paddingVertical: 13, borderRadius: 12, borderWidth: 1, alignItems: "center" },
});
