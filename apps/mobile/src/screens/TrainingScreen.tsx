import React, { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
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

type SubTab = "schedule" | "log";
type CalMode = "week" | "month";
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

  const [subTab, setSubTab] = useState<SubTab>("schedule");
  const [calMode, setCalMode] = useState<CalMode>("week");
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
      // Cached fallback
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
      await apiJson("/plan/adjustments/detect", { method: "POST", body: JSON.stringify({ event_id: targetEventId }) });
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
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <View style={{ flex: 1 }}>
          <UnderlineTabs
            value={subTab}
            onChange={setSubTab}
            options={[
              { value: "schedule", label: "日程" },
              { value: "log", label: "记录" },
            ]}
          />
        </View>
        {subTab === "schedule" ? (
          <View style={[styles.seg, { backgroundColor: colors.surface }]}>
            {(["week", "month"] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setCalMode(m)}
                style={[styles.segBtn, calMode === m ? { backgroundColor: colors.surfaceAlt } : null]}
              >
                <Text style={{ fontSize: 11, fontWeight: calMode === m ? "700" : "500", color: calMode === m ? colors.textPrimary : colors.textMuted }}>
                  {m === "week" ? "周" : "月"}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <PressableScale onPress={() => navigation.navigate("StrengthLog")} style={styles.quickStrength}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: colors.accent }}>+ 记力量</Text>
        </PressableScale>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void Promise.all([refresh(), loadData()])} tintColor={colors.accent} />
        }
      >
        {subTab === "schedule" ? (
          calMode === "month" ? (
            <TrainingCalendarTab
              onOpenActivity={(activityId) => navigation.navigate("ActivityDetail", { activityId, title: "活动详情" })}
            />
          ) : (
            <>
              <Card>
                <View style={styles.rowBetween}>
                  <PressableScale onPress={() => shiftWeek(-7)} style={styles.navBtn}>
                    <ChevronLeft size={18} color={colors.textSecondary} />
                  </PressableScale>
                  <Text style={[styles.weekTitle, { color: colors.textPrimary }]}>
                    {weekStart.slice(5)} ~ {weekEnd.slice(5)}
                  </Text>
                  <PressableScale onPress={() => shiftWeek(7)} style={styles.navBtn}>
                    <ChevronRight size={18} color={colors.textSecondary} />
                  </PressableScale>
                </View>

                <View style={styles.weekGrid}>
                  {weekDays.map((iso, idx) => {
                    const selected = iso === selectedDay;
                    const isToday = iso === todayIso;
                    const dayEv = events.filter((e) => e.scheduled_date?.slice(0, 10) === iso);
                    const dayAct = activities.filter((a) => a.start_time?.slice(0, 10) === iso);
                    // Proportional load-rhythm bar width (hard vs easy day visible at a glance!)
                    const loadScore = Math.max(
                      dayEv.reduce((s, e) => s + (e.target_tss ?? (e.target_distance_m ? e.target_distance_m / 160 : 35)), 0),
                      dayAct.reduce((s, a) => s + (a.tss ?? (a.distance_m ? a.distance_m / 160 : 35)), 0),
                    );
                    const barW = loadScore > 0 ? Math.max(8, Math.min(24, Math.round((loadScore / 95) * 24))) : 0;
                    const barColor = dayAct.length > 0 ? colors.success : dayEv.length > 0 ? colors.accent : "transparent";
                    return (
                      <PressableScale
                        key={iso}
                        scaleTo={0.94}
                        onPress={() => setSelectedDay(iso)}
                        style={[
                          styles.dayCell,
                          selected ? { backgroundColor: colors.accent } : isToday ? { backgroundColor: colors.surfaceAlt } : null,
                        ]}
                      >
                        <Text style={{ fontSize: 11, color: selected ? colors.onAccent : colors.textMuted }}>{dayLabels[idx]}</Text>
                        <Text style={{ fontSize: 14, fontWeight: "700", marginTop: 3, color: selected ? colors.onAccent : isToday ? colors.accent : colors.textPrimary }}>
                          {iso.slice(8, 10)}
                        </Text>
                        <View style={styles.rhythmBarSlot}>
                          {barW > 0 ? (
                            <View style={[styles.rhythmBar, { width: barW, backgroundColor: selected ? colors.onAccent : barColor }]} />
                          ) : null}
                        </View>
                      </PressableScale>
                    );
                  })}
                </View>

                <View style={[styles.weekSummary, { borderTopColor: colors.border }]}>
                  <Text style={{ color: colors.textMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>
                    本周实跑 {formatDistanceKm(weekDistanceM)} · {formatDuration(weekDurationS)} · {weekActivities.length} 次记录 / {events.length} 节计划
                  </Text>
                </View>
              </Card>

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
                        {ev.title || ev.workout_type || "训练课"}
                      </Text>
                      <View style={styles.inlineRow}>
                        <PressableScale onPress={() => void handleDeleteEvent(ev.id)} style={{ padding: 4 }}>
                          <Trash2 size={14} color={colors.textMuted} />
                        </PressableScale>
                        <ChevronRight size={16} color={colors.textMuted} />
                      </View>
                    </View>
                    <Text style={[styles.itemMeta, { color: colors.textMuted }]}>
                      计划 · {formatDistanceKm(ev.target_distance_m)} · {formatDuration(ev.target_duration_s)}
                      {ev.target_tss ? ` · 负荷 ${Math.round(ev.target_tss)}` : ""}
                    </Text>
                  </Card>
                </PressableScale>
              ))}

              {dayActivities.map((act) => (
                <PressableScale key={act.id} onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}>
                  <Card>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                        {act.name || act.sport_type || "运动记录"}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.success, fontWeight: "600" }}>已完成 · {getSportTag(act.sport_type)}</Text>
                    </View>
                    <Text style={[styles.itemMeta, { color: colors.textMuted }]}>{formatActivityCardMeta(act)}</Text>
                  </Card>
                </PressableScale>
              ))}

              {dayEvents.length === 0 && dayActivities.length === 0 ? (
                <Card>
                  <Text style={{ color: colors.textMuted, fontSize: 13 }}>当日为休息日，无计划或运动记录</Text>
                </Card>
              ) : null}

              <TrainingPlanTab
                activePlan={summary?.active_plan}
                onOpenPlanDetail={() => navigation.navigate("PlanDetail")}
                onOpenAdjustments={() => void handleDetectAdjustments()}
                onCreateGoal={() => navigation.navigate("Goals")}
              />
              {(summary?.goals?.length ?? 0) > 0 ? (
                <PressableScale onPress={() => setGenOpen(true)} style={[styles.genBtn, { backgroundColor: colors.surface }]}>
                  <Text style={{ color: colors.accent, fontWeight: "600", fontSize: 13 }}>按目标定制周期计划</Text>
                </PressableScale>
              ) : null}
            </>
          )
        ) : (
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
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>该分类下暂无训练记录，下拉可重新同步。</Text>
              </Card>
            ) : (
              <View>
                {filteredActivities.slice(0, visibleLimit).map((act, idx) => (
                  <PressableScale
                    key={act.id}
                    onPress={() => navigation.navigate("ActivityDetail", { activityId: act.id, title: act.name ?? "活动详情" })}
                    style={[
                      styles.logRow,
                      { borderBottomColor: colors.border, borderBottomWidth: idx === Math.min(filteredActivities.length, visibleLimit) - 1 ? 0 : StyleSheet.hairlineWidth },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                        {act.name || act.sport_type || "训练记录"}
                      </Text>
                      <Text style={[styles.itemMeta, { color: colors.textMuted }]} numberOfLines={1}>
                        {formatActivityCardMeta(act)}
                      </Text>
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 11, fontVariant: ["tabular-nums"] }}>
                      {act.start_time.slice(5, 10)}
                    </Text>
                  </PressableScale>
                ))}
              </View>
            )}
            {filteredActivities.length > visibleLimit ? (
              <PressableScale onPress={() => setVisibleLimit((n) => n + 25)} style={[styles.genBtn, { backgroundColor: colors.surface }]}>
                <Text style={{ color: colors.accent, fontWeight: "600", fontSize: 13 }}>
                  展开更多（还有 {filteredActivities.length - visibleLimit} 条）
                </Text>
              </PressableScale>
            ) : null}
          </>
        )}
      </ScrollView>

      <AddWorkoutSheet visible={addOpen} onClose={() => setAddOpen(false)} dateIso={selectedDay} onCreated={() => void Promise.all([refresh(), loadData()])} />
      <PlanGenerateSheet visible={genOpen} onClose={() => setGenOpen(false)} goals={summary?.goals ?? []} onGenerated={() => void Promise.all([refresh(), loadData()])} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  seg: { flexDirection: "row", padding: 2, borderRadius: 8, gap: 1, marginBottom: 4 },
  segBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  quickStrength: { paddingVertical: 6, marginBottom: 4 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  inlineAdd: { flexDirection: "row", alignItems: "center", gap: 3, paddingVertical: 2 },
  navBtn: { padding: 6 },
  weekTitle: { fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
  weekGrid: { flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  dayCell: { width: "13.5%", alignItems: "center", paddingVertical: 7, borderRadius: 10 },
  rhythmBarSlot: { height: 5, marginTop: 4, justifyContent: "center", alignItems: "center" },
  rhythmBar: { height: 3, borderRadius: 1.5 },
  weekSummary: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, alignItems: "center" },
  subHeading: { fontSize: 12, fontWeight: "600" },
  itemTitle: { fontSize: 14, fontWeight: "600", flex: 1, marginRight: 8 },
  itemMeta: { fontSize: 12, marginTop: 4, fontVariant: ["tabular-nums"] },
  logRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 12, gap: 10 },
  genBtn: { paddingVertical: 12, borderRadius: 12, alignItems: "center" },
});
