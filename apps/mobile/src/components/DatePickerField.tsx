import React, { useMemo, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Calendar, type DateData } from "react-native-calendars";
import { Calendar as CalendarIcon, X } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { localTodayIso } from "../core/format";

interface DatePickerFieldProps {
  readonly value: string;
  readonly onChange: (iso: string) => void;
  readonly placeholder?: string;
  readonly allowClear?: boolean;
  readonly style?: object;
}

export function DatePickerField({
  value,
  onChange,
  placeholder = "选择日期",
  allowClear = false,
  style,
}: DatePickerFieldProps) {
  const { colors, isDark } = useTheme();
  const [open, setOpen] = useState(false);

  const selectedIso = value.trim().slice(0, 10);
  const currentIso = /^\d{4}-\d{2}-\d{2}$/.test(selectedIso) ? selectedIso : localTodayIso();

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

  const markedDates = useMemo(
    () =>
      /^\d{4}-\d{2}-\d{2}$/.test(selectedIso)
        ? {
            [selectedIso]: {
              selected: true,
              selectedColor: colors.accent,
              selectedTextColor: colors.onAccent,
            },
          }
        : undefined,
    [selectedIso, colors.accent, colors.onAccent],
  );

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[
          styles.field,
          { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
          style,
        ]}
      >
        <CalendarIcon size={14} color={selectedIso ? colors.accent : colors.textMuted} />
        <Text
          numberOfLines={1}
          style={[
            styles.valueText,
            { color: selectedIso ? colors.textPrimary : colors.textMuted },
          ]}
        >
          {selectedIso || placeholder}
        </Text>
        {allowClear && selectedIso ? (
          <Pressable
            hitSlop={8}
            onPress={(e) => {
              e.stopPropagation();
              onChange("");
            }}
          >
            <X size={14} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.dialogHeader}>
              <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>选择日期</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={8}>
                <X size={18} color={colors.textMuted} />
              </Pressable>
            </View>
            <Calendar
              key={`dp-${isDark ? "d" : "l"}-${currentIso.slice(0, 7)}`}
              current={currentIso}
              firstDay={1}
              enableSwipeMonths
              monthFormat="yyyy年M月"
              markedDates={markedDates}
              theme={calendarTheme}
              onDayPress={(d: DateData) => {
                onChange(d.dateString);
                setOpen(false);
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  valueText: { flex: 1, fontSize: 14, fontVariant: ["tabular-nums"] },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  dialog: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    overflow: "hidden",
  },
  dialogHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingBottom: 6,
  },
  dialogTitle: { fontSize: 15, fontWeight: "700" },
});
