import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { PressableScale } from "./motion/PressableScale";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import type { ActivitySummary, CalendarEvent, HomeSummary } from "../core/types";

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
              style={[styles.rpeMini, { backgroundColor: active ? colors.accent : colors.surfaceAlt }]}
            >
              <Text style={[TYPO.sm, styles.tabular, { color: active ? colors.onAccent : colors.textPrimary, fontWeight: "700" }]}>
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
  if (steps.length === 0) return [];
  return steps.slice(0, 6).map((s) => {
    const label = s.label || s.phase || "分段";
    const isHard = /阈值|间歇|节奏|快|主课|冲刺|速度/i.test(label);
    const isRest = /休|冷身|热身|轻松|慢跑/i.test(label);
    const mins = Math.max(4, s.duration_min ?? 10);
    const detail = [
      s.duration_min ? `${s.duration_min} 分钟` : "",
      s.target_pace ? `配速 ${s.target_pace}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return { label, detail: detail || label, flex: mins, heightPct: isHard ? 92 : isRest ? 38 : 64, accent: isHard };
  });
}

const REC_TITLE_MAP: Record<string, string> = {
  quality: "建议：高质量强度课",
  endurance: "建议：有氧耐力轻松跑",
  recovery: "建议：低强度恢复慢跑",
  rest: "建议：主动恢复与休息",
};

interface WorkoutHeroCardProps {
  readonly workout: CalendarEvent | null;
  readonly isRestDay: boolean;
  readonly isEvening: boolean;
  readonly primaryHint: string;
  readonly recommendation?: NonNullable<HomeSummary["coach_context"]>["recommendation"] | null;
  readonly nextWorkout?: CalendarEvent | null;
  readonly hasAnyHistory?: boolean;
  readonly busyAction?: boolean;
  readonly onOpenDetail: (event: CalendarEvent) => void;
  readonly onOpenAdjust: () => void;
  readonly onOpenCalendar: () => void;
  readonly onAdoptRecommendation?: () => void;
  readonly onMarkRestDay?: () => void;
  readonly onOpenStrength?: () => void;
}

export function WorkoutHeroCard({
  workout,
  isRestDay,
  isEvening,
  primaryHint,
  recommendation,
  nextWorkout,
  hasAnyHistory = true,
  busyAction = false,
  onOpenDetail,
  onOpenAdjust,
  onOpenCalendar,
  onAdoptRecommendation,
  onMarkRestDay,
  onOpenStrength,
}: WorkoutHeroCardProps) {
  const { colors } = useTheme();
  const [selectedSeg, setSelectedSeg] = useState<number | null>(null);

  // Explicit rest day (from calendar rest event or readiness-mandated rest)
  if (isRestDay) {
    return (
      <Card variant="hero">
        <Text style={[TYPO.sm, { color: colors.textMuted }]}>计划休息日</Text>
        <Text style={[styles.workoutTitle, { color: colors.textPrimary }]}>主动恢复，专注睡眠与放松</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6 }]}>{primaryHint}</Text>
        {nextWorkout ? (
          <View style={[styles.subBox, { backgroundColor: colors.surfaceAlt }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>下一节已排课 · {nextWorkout.scheduled_date.slice(5)}</Text>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600", marginTop: 2 }]} numberOfLines={1}>
                {nextWorkout.title || "计划训练"}
              </Text>
            </View>
            {nextWorkout.target_tss ? (
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>负荷 {Math.round(nextWorkout.target_tss)}</Text>
            ) : null}
          </View>
        ) : null}
        <PressableScale onPress={onOpenCalendar} style={[styles.primaryBtn, { backgroundColor: colors.surfaceAlt, marginTop: 12 }]}>
          <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>查看本周日程</Text>
        </PressableScale>
      </Card>
    );
  }

  // Unplanned day (no scheduled workout today, NOT a rest day) -> Isomorphic 3-KPI Free-Training Recommendation
  if (!workout) {
    if (!hasAnyHistory && !recommendation?.duration_min && !recommendation?.target_tss) {
      return (
        <Card variant="hero">
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>开始你的训练仪表盘</Text>
          <Text style={[styles.workoutTitle, { color: colors.textPrimary }]}>同步数据，生成专属训练看板</Text>
          <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6 }]}>{primaryHint}</Text>
          <PressableScale onPress={onOpenCalendar} style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 14 }]}>
            <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>查看日程或记录训练</Text>
          </PressableScale>
        </Card>
      );
    }

    const recTitle = recommendation?.headline || REC_TITLE_MAP[recommendation?.workout_type ?? ""] || "建议：有氧轻松跑";
    const recPace = recommendation?.pace_targets?.[0] ?? null;
    const recDur = recommendation?.duration_min ? `${Math.round(recommendation.duration_min)} 分钟` : "40–50 分钟";
    const recTss = recommendation?.target_tss ? `${Math.round(recommendation.target_tss)}` : "--";

    return (
      <Card variant="hero">
        <View style={styles.rowBetween}>
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>今日未排课 · 自由训练建议</Text>
          {onMarkRestDay ? (
            <PressableScale disabled={busyAction} onPress={onMarkRestDay} style={styles.inlineAction}>
              <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>设为休息日</Text>
            </PressableScale>
          ) : null}
        </View>
        <Text style={[styles.workoutTitle, { color: colors.textPrimary }]} numberOfLines={2}>
          {recTitle}
        </Text>
        <View style={[styles.metricStrip, { borderBottomColor: colors.border }]}>
          <View style={styles.metricCol}>
            <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} maxFontSizeMultiplier={1.15}>
              {recDur}
            </Text>
            <Text style={[styles.metricLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>建议时长</Text>
          </View>
          <View style={[styles.metricCol, { alignItems: "center" }]}>
            <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} maxFontSizeMultiplier={1.15}>
              {recPace || "轻松体感"}
            </Text>
            <Text style={[styles.metricLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>参考强度</Text>
          </View>
          <View style={[styles.metricCol, { alignItems: "flex-end" }]}>
            <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} maxFontSizeMultiplier={1.15}>
              {recTss}
            </Text>
            <Text style={[styles.metricLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>建议负荷</Text>
          </View>
        </View>
        <View style={[styles.subBox, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[TYPO.sm, { color: colors.textSecondary, flex: 1, lineHeight: 18 }]}>
            {recommendation?.rationale || primaryHint}
          </Text>
        </View>
        <View style={styles.dualBtns}>
          {onAdoptRecommendation ? (
            <PressableScale
              disabled={busyAction}
              onPress={onAdoptRecommendation}
              style={[styles.primaryBtn, { flex: 1, backgroundColor: colors.accent }]}
            >
              <Text style={[TYPO.sm, { color: colors.onAccent, fontWeight: "700" }]}>采纳为今日课表</Text>
            </PressableScale>
          ) : null}
          {onOpenStrength ? (
            <PressableScale
              onPress={onOpenStrength}
              style={[styles.primaryBtn, { flex: 1, backgroundColor: colors.surfaceAlt }]}
            >
              <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]}>+ 记力量训练</Text>
            </PressableScale>
          ) : null}
        </View>
      </Card>
    );
  }

  // Scheduled workout today (A: structured steps -> interactive bars; B: plain title -> real description/paces, NO fake bars)
  const blocks = buildTempoBlocks(workout);
  const activeBlock = selectedSeg != null ? blocks[selectedSeg] : blocks.find((b) => b.accent) ?? blocks[0];
  const paceTargets = recommendation?.pace_targets;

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
          <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} maxFontSizeMultiplier={1.15}>
            {formatDistanceKm(workout.target_distance_m).replace(" 公里", "")}
            <Text style={[styles.unit, { color: colors.textMuted }]}> 公里</Text>
          </Text>
          <Text style={[styles.metricLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>目标距离</Text>
        </View>
        <View style={[styles.metricCol, { alignItems: "center" }]}>
          <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} maxFontSizeMultiplier={1.15}>
            {formatDuration(workout.target_duration_s)}
          </Text>
          <Text style={[styles.metricLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>预计时长</Text>
        </View>
        <View style={[styles.metricCol, { alignItems: "flex-end" }]}>
          <Text style={[styles.metricNum, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.74} maxFontSizeMultiplier={1.15}>
            {workout.target_tss ? Math.round(workout.target_tss) : "--"}
          </Text>
          <Text style={[styles.metricLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>目标负荷</Text>
        </View>
      </View>

      {blocks.length > 0 ? (
        <>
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
            <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]} numberOfLines={1}>
              {activeBlock.label} · <Text style={{ color: colors.textSecondary, fontWeight: "400" }}>{activeBlock.detail}</Text>
            </Text>
          ) : null}
        </>
      ) : workout.description || (paceTargets && paceTargets.length > 0) ? (
        <View style={[styles.subBox, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, flex: 1, lineHeight: 18 }]} numberOfLines={2}>
            {workout.description || paceTargets?.slice(0, 3).join("  ·  ")}
          </Text>
        </View>
      ) : null}

      {blocks.length > 0 && paceTargets && paceTargets.length > 0 ? (
        <Text style={[styles.paceLine, { color: colors.textMuted }]} numberOfLines={1}>
          {paceTargets.slice(0, 3).join("  ·  ")}
        </Text>
      ) : null}

      <PressableScale onPress={() => onOpenDetail(workout)} style={[styles.primaryBtn, { backgroundColor: colors.accent, marginTop: 14 }]}>
        <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
          {blocks.length > 0 ? "查看完整处方" : "查看课表详情"}
        </Text>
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
    alignItems: "flex-start",
    marginTop: 14,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  metricCol: { flex: 1, minWidth: 0 },
  metricNum: { fontSize: 20, lineHeight: 24, fontWeight: "700", letterSpacing: -0.4, fontVariant: ["tabular-nums"], includeFontPadding: false },
  unit: { fontSize: 11, fontWeight: "400" },
  metricLbl: { fontSize: 11, marginTop: 4, includeFontPadding: false },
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
  subBox: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, padding: 10, marginTop: 12 },
  dualBtns: { flexDirection: "row", gap: 8, marginTop: 12 },
  paceLine: { fontSize: 11, marginTop: 4, fontVariant: ["tabular-nums"] },
  primaryBtn: { paddingVertical: 12, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rpeStrip: { flexDirection: "row", gap: 6 },
  rpeMini: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
});
