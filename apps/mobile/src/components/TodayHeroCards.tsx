import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronRight, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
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
    <Card variant="hero">
      <View style={styles.rowBetween}>
        <Text style={[TYPO.heading, { color: colors.textPrimary, flex: 1 }]}>
          {activity.name || activity.sport_type || "今日已完成"}
        </Text>
        <PressableScale onPress={onOpenDetail} style={styles.inlineAction}>
          <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>完整复盘</Text>
          <ChevronRight size={15} color={colors.accent} />
        </PressableScale>
      </View>

      <Text style={[TYPO.body, styles.tabular, { color: colors.textSecondary, marginTop: 6 }]}>
        {formatDistanceKm(activity.distance_m)} · {formatDuration(activity.moving_time_s)} · 配速{" "}
        {formatPaceFromSpeed(activity.average_speed)}
      </Text>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      <Text style={[TYPO.sm, { color: colors.textMuted, marginBottom: 10 }]}>
        记录主观体感 {activeRpe ? `(${activeRpe}/10)` : "· 轻触即存"}
      </Text>
      <View style={styles.rpeStrip}>
        {[3, 4, 5, 6, 7, 8, 9].map((v) => {
          const active = activeRpe === v;
          return (
            <PressableScale
              key={v}
              scaleTo={0.93}
              onPress={() => onSelectRpe(v)}
              style={[
                styles.rpeMini,
                {
                  backgroundColor: active ? colors.accent : colors.surfaceAlt,
                  borderColor: active ? colors.accent : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  TYPO.sm,
                  styles.tabular,
                  { color: active ? colors.onAccent : colors.textPrimary, fontWeight: "700" },
                ]}
              >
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
  readonly paceTargets?: readonly string[];
  readonly onOpenDetail: (event: CalendarEvent) => void;
  readonly onOpenAdjust: () => void;
  readonly onOpenCalendar: () => void;
}

export function WorkoutHeroCard({
  workout,
  isEvening,
  primaryHint,
  paceTargets,
  onOpenDetail,
  onOpenAdjust,
  onOpenCalendar,
}: WorkoutHeroCardProps) {
  const { colors } = useTheme();
  if (!workout) {
    return (
      <Card variant="hero">
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
          主动恢复，专注睡眠与放松
        </Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>
          {primaryHint}
        </Text>
        <PressableScale
          onPress={onOpenCalendar}
          style={[styles.primaryBtn, { backgroundColor: colors.surfaceAlt, marginTop: 16 }]}
        >
          <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700" }]}>
            查看本周日历与明日安排
          </Text>
        </PressableScale>
      </Card>
    );
  }

  return (
    <Card variant="hero">
      <View style={styles.rowBetween}>
        <Text style={[TYPO.heading, { color: colors.textPrimary, flex: 1 }]} numberOfLines={2}>
          {workout.title || (isEvening ? "今日待完成课表" : "今日计划训练")}
        </Text>
        <PressableScale onPress={onOpenAdjust} style={styles.inlineAction}>
          <SlidersHorizontal size={14} color={colors.accent} />
          <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>调整今天</Text>
        </PressableScale>
      </View>

      <View style={[styles.metricStrip, { borderColor: colors.border }]}>
        <View style={styles.metricCol}>
          <Text style={[TYPO.heroMetric, { color: colors.textPrimary }]}>
            {formatDistanceKm(workout.target_distance_m).replace(" 公里", "")}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>公里</Text>
        </View>
        <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
        <View style={[styles.metricCol, { flex: 1.35 }]}>
          <Text
            style={[TYPO.heroMetric, { color: colors.textPrimary, fontSize: 19, lineHeight: 28 }]}
            numberOfLines={1}
          >
            {formatDuration(workout.target_duration_s)}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>预计时长</Text>
        </View>
        <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
        <View style={styles.metricCol}>
          <Text style={[TYPO.heroMetric, { color: colors.textPrimary }]}>
            {workout.target_tss ? Math.round(workout.target_tss) : "--"}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>目标负荷</Text>
        </View>
      </View>

      {workout.prescription?.steps?.length ? (
        <View style={styles.stepsBox}>
          {workout.prescription.steps.slice(0, 3).map((step, idx) => (
            <Text key={idx} style={[TYPO.body, styles.tabular, { color: colors.textSecondary }]}>
              · {step.label || step.phase} {step.duration_min ? `${step.duration_min} 分钟` : ""}{" "}
              {step.target_pace ? `配速 ${step.target_pace}` : ""}
            </Text>
          ))}
        </View>
      ) : null}

      {paceTargets && paceTargets.length > 0 ? (
        <View style={styles.paceRow}>
          {paceTargets.slice(0, 3).map((pt, idx) => (
            <View key={idx} style={[styles.paceChip, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, fontWeight: "600" }]}>{pt}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <PressableScale
        onPress={() => onOpenDetail(workout)}
        style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 18 }]}
      >
        <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>查看完整处方</Text>
      </PressableScale>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  inlineAction: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 4, paddingLeft: 6 },
  tabular: { fontVariant: ["tabular-nums"] },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 14 },
  metricStrip: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 16,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  metricCol: { flex: 1, alignItems: "center", minWidth: 0, paddingHorizontal: 4 },
  vDivider: { width: StyleSheet.hairlineWidth, height: 32 },
  stepsBox: { marginTop: 14, gap: 6 },
  paceRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  paceChip: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  primaryBtn: { paddingVertical: 13, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rpeStrip: { flexDirection: "row", gap: 6 },
  rpeMini: { flex: 1, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignItems: "center" },
});
