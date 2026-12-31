import React, { useMemo, useState } from "react";
import { Dimensions, StyleSheet, View } from "react-native";
import { Calendar, CalendarProvider, LocaleConfig, WeekCalendar, type DateData } from "react-native-calendars";
import type { MarkingProps } from "react-native-calendars/src/calendar/day/marking";
import { useTheme } from "../theme/ThemeProvider";
import type { ActivitySummary, CalendarEvent } from "../core/types";


LocaleConfig.locales.zh = {
  monthNames: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  monthNamesShort: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
  dayNames: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"],
  dayNamesShort: ["日", "一", "二", "三", "四", "五", "六"],
  today: "今日",
};
LocaleConfig.defaultLocale = "zh";

interface TrainingCalendarTabProps {
  readonly mode: "week" | "month";
  readonly selectedDay: string;
  readonly onSelectDay: (iso: string) => void;
  readonly onMonthChange?: (iso: string) => void;
  readonly events: readonly CalendarEvent[];
  readonly activities: readonly ActivitySummary[];
}

export function TrainingCalendarTab({
  mode,
  selectedDay,
  onSelectDay,
  onMonthChange,
  events,
  activities,
}: TrainingCalendarTabProps) {
  const { colors, isDark } = useTheme();
  const [calWidth, setCalWidth] = useState(() => Math.max(280, Math.floor(Dimensions.get("window").width - 36)));

  const markedDates = useMemo(() => {
    const map: Record<string, MarkingProps> = {};
    const ensure = (iso: string) => {
      if (!map[iso]) map[iso] = { dots: [] };
      return map[iso]!;
    };
    const seenPlan = new Set<string>();
    for (const ev of events) {
      const iso = ev.scheduled_date?.slice(0, 10);
      if (!iso || seenPlan.has(iso)) continue;
      seenPlan.add(iso);
      const entry = ensure(iso);
      const isDone = ev.status === "completed";
      entry.dots = [...(entry.dots ?? []), { key: "plan", color: isDone ? colors.success : colors.accent }];
    }
    const seenAct = new Set<string>();
    for (const act of activities) {
      const iso = act.start_time?.slice(0, 10);
      if (!iso || seenAct.has(iso)) continue;
      seenAct.add(iso);
      const entry = ensure(iso);
      if (!(entry.dots ?? []).some((d) => d.color === colors.success)) {
        entry.dots = [...(entry.dots ?? []), { key: "act", color: colors.success }];
      }
    }
    const sel = ensure(selectedDay);
    sel.selected = true;
    sel.selectedColor = colors.accent;
    sel.selectedTextColor = colors.onAccent;
    return map;
  }, [events, activities, selectedDay, colors.accent, colors.success, colors.onAccent]);

  const calendarTheme = useMemo(
    () => ({
      backgroundColor: colors.surface,
      calendarBackground: colors.surface,
      textSectionTitleColor: colors.textMuted,
      selectedDayBackgroundColor: colors.accent,
      selectedDayTextColor: colors.onAccent,
      todayTextColor: colors.accent,
      dayTextColor: colors.textPrimary,
      textDisabledColor: colors.textMuted,
      dotColor: colors.accent,
      selectedDotColor: colors.onAccent,
      arrowColor: colors.textSecondary,
      monthTextColor: colors.textPrimary,
      textDayFontWeight: "600" as const,
      textMonthFontWeight: "700" as const,
      textDayHeaderFontWeight: "500" as const,
      textDayFontSize: 14,
      textMonthFontSize: 15,
      textDayHeaderFontSize: 11,
    }),
    [colors],
  );

  return (
    <View style={[styles.wrap, { borderBottomColor: colors.border }]}>
      <View
        style={styles.measureWrap}
        onLayout={(e) => {
          const w = Math.floor(e.nativeEvent.layout.width);
          if (w > 240 && Math.abs(w - calWidth) > 2) setCalWidth(w);
        }}
      >
        <CalendarProvider
          style={styles.provider}
          date={selectedDay}
          onDateChanged={(date) => {
            if (date && date !== selectedDay) onSelectDay(date);
          }}
          onMonthChange={(m) => {
            if (m?.dateString) onMonthChange?.(m.dateString);
          }}
        >
          {mode === "week" ? (
            <View style={[styles.weekWrap, { width: calWidth }]}>
              <WeekCalendar
                key={`wk-${isDark ? "d" : "l"}-${calWidth}`}
                current={selectedDay}
                firstDay={1}
                markingType="multi-dot"
                markedDates={markedDates}
                theme={calendarTheme}
                allowShadow={false}
                calendarWidth={calWidth}
                style={{ width: calWidth, backgroundColor: colors.surface, borderWidth: 0 }}
                onDayPress={(d: DateData) => onSelectDay(d.dateString)}
              />
            </View>
          ) : (
            <Calendar
              key={`mo-${isDark ? "d" : "l"}-${selectedDay.slice(0, 7)}`}
              current={selectedDay}
              firstDay={1}
              enableSwipeMonths
              monthFormat="yyyy年M月"
              markingType="multi-dot"
              markedDates={markedDates}
              theme={calendarTheme}
              onDayPress={(d: DateData) => onSelectDay(d.dateString)}
              onMonthChange={(m: DateData) => {
                if (m?.dateString) onMonthChange?.(m.dateString);
              }}
            />
          )}
        </CalendarProvider>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: "hidden", borderRadius: 12 },
  measureWrap: { width: "100%" },
  provider: { flex: 0 },
  weekWrap: { minHeight: 74, justifyContent: "center" },
});
