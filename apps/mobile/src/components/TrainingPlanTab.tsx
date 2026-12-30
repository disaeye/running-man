import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { ChevronRight, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { PressableScale } from "./motion/PressableScale";
import { formatPaceSeconds } from "../core/format";
import type { HomeSummary } from "../core/types";

interface TrainingPlanTabProps {
  readonly activePlan: HomeSummary["active_plan"];
  readonly onOpenPlanDetail: () => void;
  readonly onOpenAdjustments: () => void;
  readonly onCreateGoal: () => void;
  readonly detectingAdjustments?: boolean;
}

export function TrainingPlanTab({
  activePlan,
  onOpenPlanDetail,
  onOpenAdjustments,
  onCreateGoal,
  detectingAdjustments = false,
}: TrainingPlanTabProps) {
  const { colors } = useTheme();

  if (!activePlan) {
    return (
      <View style={[styles.section, { borderTopColor: colors.border }]}>
        <Text style={[styles.kicker, { color: colors.textMuted }]}>周期计划</Text>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginTop: 6 }]}>还没有激活的训练计划</Text>
        <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>设定目标赛事后生成周期课表</Text>
        <PressableScale onPress={onCreateGoal} style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <Text style={[TYPO.body, { color: colors.accent, fontWeight: "700" }]}>去设定比赛目标</Text>
          <ChevronRight size={15} color={colors.accent} />
        </PressableScale>
      </View>
    );
  }

  const phases = activePlan.phases ?? [];
  const currentIdx = phases.findIndex((p) => p.is_current || p.name === activePlan.current_phase);
  const paces = (activePlan.training_paces ?? []).slice(0, 4);
  const pctText =
    activePlan.plan_progress_pct !== null && activePlan.plan_progress_pct !== undefined
      ? `${Math.round(activePlan.plan_progress_pct)}%`
      : "--";

  return (
    <View style={[styles.section, { borderTopColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <Text style={[styles.kicker, { color: colors.textMuted }]}>当前周期计划</Text>
        <PressableScale onPress={onOpenPlanDetail} style={styles.inlineLink}>
          <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>完整周期</Text>
          <ChevronRight size={14} color={colors.accent} />
        </PressableScale>
      </View>

      <Text style={[styles.planTitle, { color: colors.textPrimary }]} numberOfLines={1}>
        {activePlan.goal_name || "备赛训练计划"}
      </Text>

      {/* Asymmetric Progress Hero + Weekly Readout */}
      <View style={styles.heroRow}>
        <View>
          <Text style={[styles.pctHero, { color: colors.textPrimary }]}>{pctText}</Text>
          <Text style={[styles.phaseMeta, { color: colors.textMuted }]}>
            {activePlan.current_phase
              ? `总周期进度 · ${activePlan.current_phase} 第 ${activePlan.week_index ?? "-"}/${activePlan.total_weeks ?? "-"} 周`
              : "总周期进度"}
          </Text>
        </View>
        <View style={styles.weekStats}>
          <View style={styles.statLine}>
            <Text style={[styles.statK, { color: colors.textMuted }]}>本周跑量</Text>
            <Text style={[styles.statV, { color: colors.textPrimary }]}>
              {activePlan.week_actual_distance_km != null ? activePlan.week_actual_distance_km.toFixed(1) : "0.0"}
              {" / "}
              {activePlan.target_distance_km != null ? `${activePlan.target_distance_km.toFixed(0)} 公里` : "--"}
            </Text>
          </View>
          <View style={styles.statLine}>
            <Text style={[styles.statK, { color: colors.textMuted }]}>本周负荷</Text>
            <Text style={[styles.statV, { color: colors.textPrimary }]}>
              {activePlan.week_actual_tss != null ? Math.round(activePlan.week_actual_tss) : "0"}
              {" / "}
              {activePlan.week_planned_tss != null ? Math.round(activePlan.week_planned_tss) : "--"}
            </Text>
          </View>
          <View style={styles.statLine}>
            <Text style={[styles.statK, { color: colors.textMuted }]}>本周计划</Text>
            <Text style={[styles.statV, { color: colors.textPrimary }]}>
              {activePlan.target_runs ?? "--"} 跑 · {activePlan.target_strength ?? "--"} 力
            </Text>
          </View>
        </View>
      </View>

      {/* Sleek 4-Segment Phase Bar */}
      {phases.length > 0 ? (
        <View style={styles.phaseBarWrap}>
          {phases.map((p, idx) => {
            const isCurrent = p.is_current || p.name === activePlan.current_phase;
            const isDone = currentIdx >= 0 && idx < currentIdx;
            const barColor = isCurrent ? colors.accent : isDone ? colors.success : colors.surfaceAlt;
            return (
              <View key={idx} style={styles.phaseSegCol}>
                <View style={[styles.phaseSegBar, { backgroundColor: barColor }]} />
                <Text
                  style={[
                    styles.phaseSegLbl,
                    { color: isCurrent ? colors.textPrimary : colors.textMuted, fontWeight: isCurrent ? "700" : "400" },
                  ]}
                  numberOfLines={1}
                >
                  {p.name}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Clean 2x2 Borderless Pace Matrix (Replaces Pill Tag Soup) */}
      {paces.length > 0 ? (
        <View style={[styles.paceGrid, { borderTopColor: colors.border }]}>
          {paces.map((tp) => (
            <View key={tp.key || tp.label} style={styles.paceCell}>
              <Text style={[styles.paceLbl, { color: colors.textMuted }]} numberOfLines={1}>
                {tp.label}
              </Text>
              <Text style={[styles.paceVal, { color: colors.textPrimary }]} numberOfLines={1}>
                {formatPaceSeconds(tp.min_s_per_km)}
                {tp.max_s_per_km && tp.max_s_per_km !== tp.min_s_per_km ? `–${formatPaceSeconds(tp.max_s_per_km)}` : ""}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Quiet Editorial Action Row (Replaces Giant Orange Brick Button) */}
      <PressableScale
        disabled={detectingAdjustments}
        onPress={onOpenAdjustments}
        style={[styles.footerRow, { borderTopColor: colors.border }]}
      >
        <View style={styles.footerLeft}>
          {detectingAdjustments ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <SlidersHorizontal size={14} color={colors.accent} />
          )}
          <Text style={[TYPO.body, { color: colors.accent, fontWeight: "700" }]}>
            {detectingAdjustments ? "正在检测负荷与恢复..." : "动态调整本周负荷"}
          </Text>
        </View>
        <ChevronRight size={15} color={colors.accent} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 20, borderTopWidth: StyleSheet.hairlineWidth },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  inlineLink: { flexDirection: "row", alignItems: "center", gap: 2 },
  kicker: { fontSize: 11, fontWeight: "600", letterSpacing: 0.3 },
  planTitle: { fontSize: 20, fontWeight: "700", letterSpacing: -0.4, marginTop: 4 },
  heroRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 14, gap: 12 },
  pctHero: { fontSize: 40, lineHeight: 44, fontWeight: "700", letterSpacing: -1.4, fontVariant: ["tabular-nums"], includeFontPadding: false },
  phaseMeta: { fontSize: 12, marginTop: 3, fontVariant: ["tabular-nums"] },
  weekStats: { alignItems: "flex-end", gap: 5 },
  statLine: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  statK: { fontSize: 11 },
  statV: { fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
  phaseBarWrap: { flexDirection: "row", gap: 6, marginTop: 18 },
  phaseSegCol: { flex: 1, gap: 6 },
  phaseSegBar: { height: 4, borderRadius: 2 },
  phaseSegLbl: { fontSize: 11, textAlign: "center" },
  paceGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 18, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, rowGap: 14 },
  paceCell: { width: "50%", paddingRight: 10 },
  paceLbl: { fontSize: 11 },
  paceVal: { fontSize: 15, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] },
  footerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 18, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth },
  footerLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
});
