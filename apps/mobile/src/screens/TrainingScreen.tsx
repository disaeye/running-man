import React, { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { Card } from "../components/Card";
import { TrainingPlanTab } from "../components/TrainingPlanTab";
import { fetchWithCache } from "../services/api-client";
import type { ActivitySummary, CalendarEvent } from "../core/types";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

type SubTab = "calendar" | "plan" | "log";
type SportFilter = "all" | "run" | "strength";

function addDaysIso(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
}

function startOfWeekIso(baseIso: string): string {
  const d = new Date(`${baseIso}T00:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

export function TrainingScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();

  const todayIso = summary?.today || new Date().toISOString().slice(0, 10);
  const currentWeekStart = startOfWeekIso(todayIso);

  const [subTab, setSubTab] = useState<SubTab>("calendar");
  const [weekStart, setWeekStart] = useState(() => currentWeekStart);
  const [selectedDay, setSelectedDay] = useState(() => todayIso);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [sportFilter, setSportFilter] = useState<SportFilter>("all");
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const end = addDaysIso(weekStart, 6);
      const [evRes, actRes] = await Promise.all([
        fetchWithCache<CalendarEvent[]>(`calendar_${weekStart}`, `/calendar?start=${weekStart}&end=${end}`),
        fetchWithCache<ActivitySummary[]>("activities_recent", "/activities?limit=40"),
      ]);
      setEvents(evRes.data ?? []);
      setActivities(actRes.data ?? []);
    } catch {
      // Cached state or empty fallback already handled.
    } finally {
      setLoading(false);
    }
  }, [weekStart]);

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

  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i));
  const weekEnd = weekDays[6];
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
      <View style={[styles.segmentBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {(
          [
            ["calendar", "日历"],
            ["plan", "计划"],
            ["log", "记录"],
          ] as const
        ).map(([key, label]) => {
          const active = subTab === key;
          return (
            <Pressable
              key={key}
              onPress={() => setSubTab(key)}
              style={[styles.segmentItem, active ? { backgroundColor: colors.accent } : undefined]}
            >
              <Text
                style={{
                  color: active ? colors.onAccent : colors.textSecondary,
                  fontWeight: active ? "700" : "500",
                  fontSize: 14,
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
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
                <Pressable onPress={() => shiftWeek(-7)} style={styles.navBtn} accessibilityLabel="上一周">
                  <ChevronLeft size={18} color={colors.textSecondary} />
                </Pressable>
                <View style={styles.weekCenter}>
                  <Text style={[styles.weekTitle, { color: colors.textPrimary }]}>
                    {weekStart} ~ {weekEnd}
                  </Text>
                  {weekStart !== currentWeekStart ? (
                    <Pressable
                      onPress={jumpToToday}
                      style={[styles.todayChip, { backgroundColor: colors.accentSoft }]}
                    >
                      <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "700" }}>回今天</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Pressable onPress={() => shiftWeek(7)} style={styles.navBtn} accessibilityLabel="下一周">
                  <ChevronRight size={18} color={colors.textSecondary} />
                </Pressable>
              </View>

              <View style={styles.weekGrid}>
                {weekDays.map((iso, idx) => {
                  const selected = iso === selectedDay;
                  const isToday = iso === todayIso;
                  const hasEvent = events.some((e) => e.scheduled_date?.slice(0, 10) === iso);
                  const hasAct = activities.some((a) => a.start_time?.slice(0, 10) === iso);
                  return (
                    <Pressable
                      key={iso}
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
                    </Pressable>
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

            <Text style={[styles.subHeading, { color: colors.textMuted }]}>
              {selectedDay} 计划与实跑对照
            </Text>

            {dayEvents.map((ev) => (
              <Pressable key={ev.id} onPress={() => navigation.navigate("WorkoutDetail", { event: ev })}>
                <Card>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                      [计划] {ev.title || ev.workout_type || "训练课"}
                    </Text>
                    <ChevronRight size={16} color={colors.textMuted} />
                  </View>
                  <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                    {formatDistanceKm(ev.target_distance_m)} · {formatDuration(ev.target_duration_s)}
                    {ev.target_tss ? ` · ${Math.round(ev.target_tss)} TSS` : ""}
                  </Text>
                </Card>
              </Pressable>
            ))}

            {dayActivities.map((act) => (
              <Pressable
                key={act.id}
                onPress={() =>
                  navigation.navigate("ActivityDetail", {
                    activityId: act.id,
                    title: act.name ?? "活动详情",
                  })
                }
              >
                <Card style={{ borderColor: colors.success }}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                      [实跑] {act.name || act.sport_type || "运动记录"}
                    </Text>
                    <ChevronRight size={16} color={colors.textMuted} />
                  </View>
                  <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                    {formatDistanceKm(act.distance_m)} · {formatDuration(act.moving_time_s)} · 配速{" "}
                    {formatPaceFromSpeed(act.average_speed)}
                  </Text>
                </Card>
              </Pressable>
            ))}

            {dayEvents.length === 0 && dayActivities.length === 0 ? (
              <Card>
                <Text style={{ color: colors.textMuted, fontSize: 14 }}>当日暂无计划或训练记录（休息日）</Text>
              </Card>
            ) : null}
          </>
        ) : null}

        {subTab === "plan" ? (
          <TrainingPlanTab
            activePlan={summary?.active_plan}
            onOpenPlanDetail={() => navigation.navigate("PlanDetail")}
            onOpenAdjustments={() => navigation.navigate("PlanAdjustments")}
            onCreateGoal={() => navigation.navigate("Goals")}
          />
        ) : null}

        {subTab === "log" ? (
          <>
            <View style={styles.filterRow}>
              {(
                [
                  ["all", "全部"],
                  ["run", "跑步"],
                  ["strength", "力量"],
                ] as const
              ).map(([key, label]) => (
                <Pressable
                  key={key}
                  onPress={() => setSportFilter(key)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: sportFilter === key ? colors.accentSoft : colors.surface,
                      borderColor: sportFilter === key ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: sportFilter === key ? colors.accent : colors.textSecondary,
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {filteredActivities.length === 0 ? (
              <Card>
                <Text style={{ color: colors.textMuted, fontSize: 14 }}>
                  该分类下暂无训练记录，下拉可重新同步。
                </Text>
              </Card>
            ) : (
              filteredActivities.map((act) => (
                <Pressable
                  key={act.id}
                  onPress={() =>
                    navigation.navigate("ActivityDetail", {
                      activityId: act.id,
                      title: act.name ?? "活动详情",
                    })
                  }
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
                      {formatDistanceKm(act.distance_m)} · {formatDuration(act.moving_time_s)} ·{" "}
                      {formatPaceFromSpeed(act.average_speed)}
                      {act.average_heartrate ? ` · ${Math.round(act.average_heartrate)} bpm` : ""}
                    </Text>
                  </Card>
                </Pressable>
              ))
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  segmentBar: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
  },
  segmentItem: { flex: 1, paddingVertical: 8, alignItems: "center", borderRadius: 9 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  navBtn: { padding: 6 },
  weekCenter: { flexDirection: "row", alignItems: "center", gap: 8 },
  weekTitle: { fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
  todayChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  weekGrid: { flexDirection: "row", justifyContent: "space-between", marginTop: 12 },
  dayCell: {
    width: "13.5%",
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "transparent",
  },
  dotRow: { flexDirection: "row", gap: 3, marginTop: 4, height: 6 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  weekSummary: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  subHeading: { fontSize: 12, fontWeight: "600" },
  itemTitle: { fontSize: 15, fontWeight: "700", flex: 1, marginRight: 8 },
  itemMeta: { fontSize: 13, marginTop: 6, fontVariant: ["tabular-nums"] },
  filterRow: { flexDirection: "row", gap: 8 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
});
