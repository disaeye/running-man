import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader, StatusPill } from "./UiPrimitives";
import { fetchWithCache } from "../services/api-client";
import { formatDistanceKm, formatDuration } from "../core/format";
import type { CalendarEvent } from "../core/types";

interface RawCalendarEvent {
  readonly event_id?: string;
  readonly id?: string;
  readonly start_time?: string;
  readonly date?: string;
  readonly name?: string | null;
  readonly category?: string;
  readonly sport_type?: string | null;
  readonly training_type?: string | null;
  readonly status?: string | null;
  readonly done?: boolean | null;
  readonly predicted_distance_m?: number | null;
  readonly completed_distance_m?: number | null;
  readonly completed_duration_s?: number | null;
  readonly predicted_tss?: number | null;
  readonly linked_activity_id?: string | null;
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function toIsoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function eventDateKey(ev: RawCalendarEvent): string {
  const raw = ev.start_time ?? ev.date ?? "";
  return raw.slice(0, 10);
}

export function TrainingCalendarTab({
  onOpenActivity,
  onSelectEvent,
}: {
  readonly onOpenActivity: (activityId: string) => void;
  readonly onSelectEvent?: (ev: CalendarEvent) => void;
}) {
  const { colors } = useTheme();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selectedDay, setSelectedDay] = useState(toIsoDate(now.getFullYear(), now.getMonth(), now.getDate()));
  const [events, setEvents] = useState<readonly RawCalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);

  const monthRange = useMemo(() => {
    const first = toIsoDate(year, month, 1);
    const lastDay = new Date(year, month + 1, 0).getDate();
    const last = toIsoDate(year, month, lastDay);
    return { first, last, lastDay };
  }, [year, month]);

  const loadMonth = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchWithCache<RawCalendarEvent[]>(
        `calendar_${year}_${month + 1}`,
        `/calendar?from=${monthRange.first}&to=${monthRange.last}`,
      );
      setEvents(Array.isArray(res.data) ? res.data : []);
    } catch {
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [year, month, monthRange.first, monthRange.last]);

  useEffect(() => {
    void loadMonth();
  }, [loadMonth]);

  const byDate = useMemo(() => {
    const map = new Map<string, RawCalendarEvent[]>();
    for (const ev of events) {
      const k = eventDateKey(ev);
      if (!k) continue;
      const arr = map.get(k) ?? [];
      arr.push(ev);
      map.set(k, arr);
    }
    return map;
  }, [events]);

  const cells = useMemo(() => {
    const firstDow = (new Date(year, month, 1).getDay() + 6) % 7; // Mon = 0
    const list: Array<{ iso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < firstDow; i++) list.push({ iso: null, dayNum: null });
    for (let d = 1; d <= monthRange.lastDay; d++) {
      list.push({ iso: toIsoDate(year, month, d), dayNum: d });
    }
    while (list.length % 7 !== 0) list.push({ iso: null, dayNum: null });
    return list;
  }, [year, month, monthRange.lastDay]);

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
    setSelectedDay(toIsoDate(next.getFullYear(), next.getMonth(), 1));
  };

  const todayIso = toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const selectedEvents = byDate.get(selectedDay) ?? [];
  const completedCount = events.filter((e) => e.done || e.status === "completed").length;

  return (
    <View style={styles.stack}>
      <Card>
        <View style={styles.monthBar}>
          <Pressable
            onPress={() => shiftMonth(-1)}
            style={[styles.navBtn, { backgroundColor: colors.surfaceAlt }]}
            accessibilityLabel="上个月"
          >
            <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>‹</Text>
          </Pressable>
          <View style={{ alignItems: "center" }}>
            <Text style={[TYPO.heading, { color: colors.textPrimary, fontSize: 16 }]}>
              {year} 年 {month + 1} 月
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, fontSize: 12 }]}>
              {loading ? "加载课表中…" : `本月 ${events.length} 节 · 已完成 ${completedCount} 节`}
            </Text>
          </View>
          <Pressable
            onPress={() => shiftMonth(1)}
            style={[styles.navBtn, { backgroundColor: colors.surfaceAlt }]}
            accessibilityLabel="下个月"
          >
            <Text style={{ color: colors.textPrimary, fontWeight: "700" }}>›</Text>
          </Pressable>
        </View>

        <View style={styles.weekRow}>
          {WEEKDAYS.map((w) => (
            <Text key={w} style={[styles.weekCell, { color: colors.textMuted }]}>
              {w}
            </Text>
          ))}
        </View>

        <View style={styles.grid}>
          {cells.map((cell, idx) => {
            if (!cell.iso || cell.dayNum == null) {
              return <View key={`blank-${idx}`} style={styles.dayCell} />;
            }
            const dayEvents = byDate.get(cell.iso) ?? [];
            const isSelected = cell.iso === selectedDay;
            const isToday = cell.iso === todayIso;
            const hasDone = dayEvents.some((e) => e.done || e.status === "completed");
            const hasPlanned = dayEvents.some((e) => !e.done && e.status !== "completed");
            return (
              <Pressable
                key={cell.iso}
                onPress={() => setSelectedDay(cell.iso!)}
                style={[
                  styles.dayCell,
                  isSelected ? { backgroundColor: colors.accent } : isToday ? { backgroundColor: colors.accentSoft } : null,
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    {
                      color: isSelected
                        ? colors.onAccent
                        : isToday
                          ? colors.accent
                          : colors.textPrimary,
                      fontWeight: isSelected || isToday ? "800" : "500",
                    },
                  ]}
                >
                  {cell.dayNum}
                </Text>
                <View style={styles.dotRow}>
                  {hasDone ? (
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: isSelected ? colors.onAccent : colors.success },
                      ]}
                    />
                  ) : null}
                  {hasPlanned ? (
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: isSelected ? colors.onAccent : colors.accent },
                      ]}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Card>
        <SectionHeader
          title={`${selectedDay} 训练日程`}
          subtitle={selectedEvents.length > 0 ? `共 ${selectedEvents.length} 项安排` : "休息或未排课"}
          right={
            selectedDay !== todayIso ? (
              <Pressable
                onPress={() => {
                  setYear(now.getFullYear());
                  setMonth(now.getMonth());
                  setSelectedDay(todayIso);
                }}
              >
                <StatusPill label="回到今天" tone="accent" />
              </Pressable>
            ) : (
              <StatusPill label="今日" tone="info" />
            )
          }
        />

        {selectedEvents.length === 0 ? (
          <View style={[styles.emptyDay, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>当日无训练课表，可安排恢复或自由慢跑</Text>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {selectedEvents.map((ev, i) => {
              const done = Boolean(ev.done || ev.status === "completed");
              const distM = ev.completed_distance_m ?? ev.predicted_distance_m;
              const label = ev.name || ev.training_type || ev.category || "训练课";
              const key = ev.event_id ?? ev.id ?? `${selectedDay}-${i}`;
              return (
                <Pressable
                  key={key}
                  onPress={() => {
                    if (ev.linked_activity_id) {
                      onOpenActivity(ev.linked_activity_id);
                    } else if (onSelectEvent) {
                      onSelectEvent({
                        id: key,
                        scheduled_date: selectedDay,
                        title: label,
                        workout_type: ev.training_type ?? ev.sport_type ?? undefined,
                        status: done ? "completed" : "planned",
                        target_distance_m: distM ?? undefined,
                        target_tss: ev.predicted_tss ?? undefined,
                        linked_activity_id: ev.linked_activity_id ?? undefined,
                      });
                    }
                  }}
                  style={[styles.agendaRow, { backgroundColor: colors.surfaceAlt }]}
                >
                  <View style={[styles.agendaBar, { backgroundColor: done ? colors.success : colors.accent }]} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.agendaTop}>
                      <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700", flex: 1 }]} numberOfLines={1}>
                        {label}
                      </Text>
                      <StatusPill label={done ? "已完成" : "计划"} tone={done ? "success" : "accent"} />
                    </View>
                    <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 4 }]}>
                      {distM ? `${formatDistanceKm(distM)}` : ""}
                      {ev.completed_duration_s ? ` · ${formatDuration(ev.completed_duration_s)}` : ""}
                      {ev.predicted_tss ? ` · TSS ${Math.round(ev.predicted_tss)}` : ""}
                      {ev.linked_activity_id ? " · 点击查看实跑详情 ›" : ""}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  monthBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  weekRow: { flexDirection: "row", marginBottom: 6 },
  weekCell: { flex: 1, textAlign: "center", fontSize: 12, fontWeight: "600" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: {
    width: "14.2857%",
    aspectRatio: 1.08,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    gap: 2,
  },
  dayText: { fontSize: 13, fontVariant: ["tabular-nums"] },
  dotRow: { flexDirection: "row", gap: 3, height: 5, alignItems: "center" },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  emptyDay: { borderRadius: 12, padding: 14, alignItems: "center" },
  agendaRow: {
    flexDirection: "row",
    borderRadius: 14,
    padding: 12,
    gap: 10,
    alignItems: "stretch",
  },
  agendaBar: { width: 3.5, borderRadius: 2 },
  agendaTop: { flexDirection: "row", alignItems: "center", gap: 8 },
});
