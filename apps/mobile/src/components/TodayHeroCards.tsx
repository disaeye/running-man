import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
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
                { backgroundColor: active ? colors.accent : colors.surfaceAlt },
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

interface TempoBlock {
  readonly label: string;
  readonly detail: string;
  readonly flex: number;
  readonly heightPct: number;
  readonly accent: boolean;
}

function buildTempoBlocks(workout: CalendarEvent): TempoBlock[] {
  const steps = workout.prescription?.steps ?? [];
  if (steps.length > 0) {
    return steps.slice(0, 6).map((s) => {
      const label = s.label || s.phase || "分段";
      const isHard = /阈值|间歇|节奏|快|主课|冲刺|速度/i.test(label);
      const isRest = /休|冷身|热身|轻松|慢跑/i.test(label);
      const mins = Math.max(4, s.duration_min ?? 10);
      const detail = [
        s.duration_min ? `${s.duration_min} 分钟` : "",
        s.target_pace ? `配速 ${s.target_pace}` : "",
      ].filter(Boolean).join(" · ");
      return {
        label,
        detail: detail || label,
        flex: mins,
        heightPct: isHard ? 92 : isRest ? 38 : 64,
        accent: isHard,
      };
    });
  }
  return [
    { label: "热身", detail: "轻松热身 15 分钟", flex: 15, heightPct: 40, accent: false },
    { label: "主课", detail: workout.title || "按目标配速执行主课", flex: 32, heightPct: 88, accent: true },
    { label: "冷身", detail: "慢跑放松 10 分钟", flex: 10, heightPct: 36, accent: false },
  ];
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
  const [selectedSeg, setSelectedSeg] = useState<number | null>(null);

  if (!workout) {
    return (
      <Card variant="hero">
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>主动恢复，专注睡眠与放松</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>{primaryHint}</Text>
        <PressableScale
          onPress={onOpenCalendar}
          style={[styles.primaryBtn, { backgroundColor: colors.surfaceAlt, marginTop: 14 }]}
        >
          <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>查看本周日程</Text>
        </PressableScale>
      </Card>
    );
  }

  const blocks = buildTempoBlocks(workout);
  const activeBlock = selectedSeg != null ? blocks[selectedSeg] : blocks.find((b) => b.accent) ?? blocks[0];

  return (
    <Card variant="hero">
      <View style={styles.rowBetween}>
        <Text style={[TYPO.sm, { color: colors.textMuted }]}>今日课表</Text>
        <PressableScale onPress={onOpenAdjust} style={styles.inlineAction}>
          <SlidersHorizontal size={13} color={colors.accent} />
          <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>调整今天</Text>
        </PressableScale>
      </View>

      <Text style={[styles.workoutTitle, { color: colors.textPrimary }]} numberOfLines={2}>
        {workout.title || (isEvening ? "今日待完成课表" : "今日计划训练")}
      </Text>

      <View style={[styles.metricStrip, { borderBottomColor: colors.border }]}>
        <View style={styles.metricCol}>
          <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1}>
            {formatDistanceKm(workout.target_distance_m).replace(" 公里", "")}
            <Text style={[styles.unit, { color: colors.textMuted }]}> 公里</Text>
          </Text>
          <Text style={[styles.metricLbl, { color: colors.textMuted }]}>目标距离</Text>
        </View>
        <View style={[styles.metricCol, { flex: 1.25 }]}>
          <Text style={[styles.metricNum, { color: colors.textPrimary, fontSize: 19 }]} numberOfLines={1}>
            {formatDuration(workout.target_duration_s)}
          </Text>
          <Text style={[styles.metricLbl, { color: colors.textMuted }]}>预计时长</Text>
        </View>
        <View style={[styles.metricCol, { alignItems: "flex-end" }]}>
          <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1}>
            {workout.target_tss ? Math.round(workout.target_tss) : "--"}
          </Text>
          <Text style={[styles.metricLbl, { color: colors.textMuted }]}>目标负荷</Text>
        </View>
      </View>

      {/* Interactive Tempo Structure Bars */}
      <View style={[styles.tempoVis, { borderBottomColor: colors.border }]}>
        {blocks.map((b, idx) => {
          const isSelected = selectedSeg === idx;
          return (
            <Pressable
              key={`${b.label}-${idx}`}
              onPress={() => setSelectedSeg(isSelected ? null : idx)}
              style={[
                styles.tempoSeg,
                {
                  flex: b.flex,
                  height: `${b.heightPct}%`,
                  backgroundColor: b.accent ? colors.accent : colors.surfaceAlt,
                  opacity: selectedSeg != null && !isSelected ? 0.45 : 1,
                },
              ]}
            />
          );
        })}
      </View>

      {activeBlock ? (
        <View style={styles.rowBetween}>
          <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600", flex: 1 }]} numberOfLines={1}>
            {activeBlock.label} · <Text style={{ color: colors.textSecondary, fontWeight: "400" }}>{activeBlock.detail}</Text>
          </Text>
        </View>
      ) : null}

      {paceTargets && paceTargets.length > 0 ? (
        <Text style={[styles.paceLine, { color: colors.textMuted }]} numberOfLines={1}>
          {paceTargets.slice(0, 3).join("  ·  ")}
        </Text>
      ) : null}

      <PressableScale
        onPress={() => onOpenDetail(workout)}
        style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 14 }]}
      >
        <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>查看完整处方</Text>
      </PressableScale>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  inlineAction: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 2 },
  tabular: { fontVariant: ["tabular-nums"] },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 12 },
  workoutTitle: { fontSize: 19, fontWeight: "700", letterSpacing: -0.3, marginTop: 4 },
  metricStrip: {
    flexDirection: "row",
    alignItems: "flex-end",
    marginTop: 14,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  metricCol: { flex: 1, minWidth: 0 },
  metricNum: { fontSize: 22, fontWeight: "700", letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  unit: { fontSize: 12, fontWeight: "400" },
  metricLbl: { fontSize: 11, marginTop: 3 },
  tempoVis: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
    height: 44,
    marginTop: 14,
    marginBottom: 8,
    paddingBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tempoSeg: { borderTopLeftRadius: 3, borderTopRightRadius: 3, borderBottomLeftRadius: 1, borderBottomRightRadius: 1 },
  paceLine: { fontSize: 11, marginTop: 4, fontVariant: ["tabular-nums"] },
  primaryBtn: { paddingVertical: 12, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rpeStrip: { flexDirection: "row", gap: 6 },
  rpeMini: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
});
