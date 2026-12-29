import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronRight, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "./Card";
import { PressableScale } from "./motion/PressableScale";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import type { ActivitySummary, CalendarEvent } from "../core/types";

interface PostWorkoutHeroCardProps {
  readonly activity: ActivitySummary;
  readonly activeRpe: number | null;
  readonly onSelectRpe: (rpe: number) => void;
  readonly onOpenDetail: () => void;
}

export function PostWorkoutHeroCard({
  activity,
  activeRpe,
  onSelectRpe,
  onOpenDetail,
}: PostWorkoutHeroCardProps) {
  const { colors } = useTheme();
  return (
    <Card style={{ borderColor: colors.success }}>
      <View style={styles.rowBetween}>
        <Text style={[styles.sectionLabel, { color: colors.success }]}>今日已完成</Text>
        <PressableScale onPress={onOpenDetail} style={styles.linkRow}>
          <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "600" }}>完整复盘</Text>
          <ChevronRight size={15} color={colors.accent} />
        </PressableScale>
      </View>
      <Text style={[styles.workoutTitle, { color: colors.textPrimary }]}>
        {activity.name || activity.sport_type || "跑步训练"}
      </Text>
      <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 4 }]}>
        {formatDistanceKm(activity.distance_m)} · {formatDuration(activity.moving_time_s)} · 配速{" "}
        {formatPaceFromSpeed(activity.average_speed)}
      </Text>
      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 12, marginBottom: 6 }}>
        顺手记录主观感受 RPE {activeRpe ? `(${activeRpe}/10)` : "(轻触即存)"}
      </Text>
      <View style={styles.rpeStrip}>
        {[3, 4, 5, 6, 7, 8, 9].map((v) => {
          const active = activeRpe === v;
          return (
            <PressableScale
              key={v}
              scaleTo={0.92}
              onPress={() => onSelectRpe(v)}
              style={[
                styles.rpeMini,
                {
                  backgroundColor: active ? colors.accent : colors.surfaceAlt,
                  borderColor: active ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: active ? colors.onAccent : colors.textPrimary, fontSize: 12, fontWeight: "700" }}>
                {v}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </Card>
  );
}

interface WorkoutHeroCardProps {
  readonly workout: CalendarEvent | null;
  readonly isEvening: boolean;
  readonly primaryHint: string;
  readonly onOpenDetail: (event: CalendarEvent) => void;
  readonly onOpenAdjust: () => void;
  readonly onOpenCalendar: () => void;
}

export function WorkoutHeroCard({
  workout,
  isEvening,
  primaryHint,
  onOpenDetail,
  onOpenAdjust,
  onOpenCalendar,
}: WorkoutHeroCardProps) {
  const { colors } = useTheme();
  if (!workout) {
    return (
      <Card>
        <Text style={[styles.sectionLabel, { color: colors.success }]}>主动恢复日</Text>
        <Text style={[styles.cardTitle, { color: colors.textPrimary, marginTop: 4 }]}>
          今天无计划跑步，专注睡眠与放松
        </Text>
        <Text style={[styles.bodyText, { color: colors.textSecondary, marginTop: 6 }]}>
          {primaryHint}
        </Text>
        <PressableScale
          onPress={onOpenCalendar}
          style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surfaceAlt, marginTop: 12 }]}
        >
          <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>查看本周日历与明日安排</Text>
        </PressableScale>
      </Card>
    );
  }

  return (
    <Card style={{ borderColor: colors.accent }}>
      <View style={styles.rowBetween}>
        <Text style={[styles.sectionLabel, { color: colors.accent }]}>
          {isEvening ? "今日尚未执行" : "今日主课"}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          {workout.workout_type || "计划处方"}
        </Text>
      </View>
      <Text style={[styles.workoutTitle, { color: colors.textPrimary }]}>
        {workout.title || "计划训练"}
      </Text>
      <View style={styles.pillRow}>
        <View style={[styles.statPillBox, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.statPillText, { color: colors.textPrimary }]}>
            {formatDistanceKm(workout.target_distance_m)}
          </Text>
        </View>
        <View style={[styles.statPillBox, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.statPillText, { color: colors.textPrimary }]}>
            {formatDuration(workout.target_duration_s)}
          </Text>
        </View>
        <View style={[styles.statPillBox, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.statPillText, { color: colors.textPrimary }]}>
            {workout.target_tss ? `${Math.round(workout.target_tss)} TSS` : "-- TSS"}
          </Text>
        </View>
      </View>

      {workout.prescription?.steps?.length ? (
        <View style={styles.stepsBox}>
          {workout.prescription.steps.slice(0, 3).map((step, idx) => (
            <Text key={idx} style={[styles.stepLine, { color: colors.textSecondary }]}>
              • {step.label || step.phase} {step.duration_min ? `${step.duration_min} min` : ""}{" "}
              {step.target_pace ? `@ ${step.target_pace}` : ""}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.heroActions}>
        <PressableScale
          onPress={() => onOpenDetail(workout)}
          style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
        >
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 14 }}>查看完整处方</Text>
        </PressableScale>
        <PressableScale
          onPress={onOpenAdjust}
          style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        >
          <SlidersHorizontal size={14} color={colors.textPrimary} />
          <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>调整今天</Text>
        </PressableScale>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 0.3 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  workoutTitle: { fontSize: 20, fontWeight: "800", marginTop: 4 },
  bodyText: { fontSize: 13, lineHeight: 19 },
  pillRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  statPillBox: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, alignItems: "center" },
  statPillText: { fontSize: 13, fontWeight: "700" },
  stepsBox: { marginTop: 10, gap: 4 },
  stepLine: { fontSize: 13, lineHeight: 19 },
  heroActions: { flexDirection: "row", gap: 8, marginTop: 14 },
  primaryBtn: { flex: 1.3, paddingVertical: 11, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  secondaryBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 11, borderRadius: 12, borderWidth: 1 },
  rpeStrip: { flexDirection: "row", gap: 6 },
  rpeMini: { flex: 1, paddingVertical: 7, borderRadius: 10, borderWidth: 1, alignItems: "center" },
});
