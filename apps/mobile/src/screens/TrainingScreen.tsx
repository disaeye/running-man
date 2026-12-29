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
import { ChevronLeft, ChevronRight, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { Card } from "../components/Card";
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

  const [subTab, setSubTab] = useState<SubTab>("calendar");
  const [weekStart, setWeekStart] = useState(() =>
    startOfWeekIso(summary?.today || new Date().toISOString().slice(0, 10)),
  );
  const [selectedDay, setSelectedDay] = useState(
    () => summary?.today || new Date().toISOString().slice(0, 10),
  );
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

  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i));
  const dayLabels = ["一", "二", "三", "四", "五", "六", "日"];
  const dayEvents = events.filter((e) => e.scheduled_date?.slice(0, 10) === selectedDay);
  const dayActivities = activities.filter((a) => a.start_time?.slice(0, 10) === selectedDay);

  const filteredActivities = activities.filter((a) => {
    const sport = (a.sport_type || "").toLowerCase();
    if (sportFilter === "run") return sport.includes("run");
    if (sportFilter === "strength") return sport.includes("strength") || sport.includes("weight");
    return true;
  });

  const activePlan = summary?.active_plan;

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
              style={[
                styles.segmentItem,
                active ? { backgroundColor: colors.accent } : undefined,
              ]}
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
                <Pressable onPress={() => setWeekStart(addDaysIso(weekStart, -7))} style={styles.navBtn}>
                  <ChevronLeft size={18} color={colors.textSecondary} />
                </Pressable>
                <Text style={[styles.weekTitle, { color: colors.textPrimary }]}>
                  {weekStart} ~ {addDaysIso(weekStart, 6)}
                </Text>
                <Pressable onPress={() => setWeekStart(addDaysIso(weekStart, 7))} style={styles.navBtn}>
                  <ChevronRight size={18} color={colors.textSecondary} />
                </Pressable>
              </View>

              <View style={styles.weekGrid}>
                {weekDays.map((iso, idx) => {
                  const selected = iso === selectedDay;
                  const hasEvent = events.some((e) => e.scheduled_date?.slice(0, 10) === iso);
                  const hasAct = activities.some((a) => a.start_time?.slice(0, 10) === iso);
                  return (
                    <Pressable
                      key={iso}
                      onPress={() => setSelectedDay(iso)}
                      style={[
                        styles.dayCell,
                        selected && { backgroundColor: colors.accentSoft, borderColor: colors.accent },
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
          <>
            <Card>
              <Text style={[styles.subHeading, { color: colors.textMuted, marginBottom: 4 }]}>
                当前训练周期
              </Text>
              <Text style={[styles.planTitle, { color: colors.textPrimary }]}>
                {activePlan?.goal_name || "未激活赛季计划"}
              </Text>
              <Text style={[styles.itemMeta, { color: colors.textSecondary, marginTop: 6 }]}>
                {activePlan?.current_phase
                  ? `${activePlan.current_phase} · 第 ${activePlan.week_index ?? "-"} / ${activePlan.total_weeks ?? "-"} 周`
                  : "前往目标管理创建比赛目标即可生成周期计划"}
              </Text>
              <View style={styles.actionRow}>
                <Pressable
                  onPress={() => navigation.navigate("PlanDetail")}
                  style={[styles.btnOutline, { borderColor: colors.border }]}
                >
                  <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>
                    查看完整周期
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => navigation.navigate("PlanAdjustments")}
                  style={[styles.btnSolid, { backgroundColor: colors.accent }]}
                >
                  <SlidersHorizontal size={14} color={colors.onAccent} />
                  <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 13 }}>
                    动态调整
                  </Text>
                </Pressable>
              </View>
            </Card>
          </>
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

            {filteredActivities.map((act) => (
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
            ))}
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
    marginTop: 12,
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
  },
  segmentItem: { flex: 1, paddingVertical: 8, alignItems: "center", borderRadius: 9 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  navBtn: { padding: 6 },
  weekTitle: { fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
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
  subHeading: { fontSize: 12, fontWeight: "600" },
  itemTitle: { fontSize: 15, fontWeight: "700", flex: 1, marginRight: 8 },
  itemMeta: { fontSize: 13, marginTop: 6, fontVariant: ["tabular-nums"] },
  planTitle: { fontSize: 19, fontWeight: "700" },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnOutline: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
  btnSolid: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  filterRow: { flexDirection: "row", gap: 8 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
});
