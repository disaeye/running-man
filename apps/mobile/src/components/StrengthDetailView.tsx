import { getActivityDisplayTitle } from "../core/sport";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Dumbbell, Flame, HeartPulse, Info } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import type { ActivitySummary } from "../core/types";
import { formatDuration } from "../core/format";
import {
  computeStrengthSessionStats,
  formatRunnerChain,
  type StrengthSessionDetail,
} from "../core/sport";

interface Props {
  readonly detail: ActivitySummary | null;
  readonly session: StrengthSessionDetail | null;
  readonly fallbackTitle?: string;
}

export function StrengthDetailView({ detail, session, fallbackTitle }: Props) {
  const { colors } = useTheme();
  const stats = computeStrengthSessionStats(session);
  const durationS = session?.duration_s ?? detail?.moving_time_s ?? null;
  const avgHr = session?.avg_hr ?? detail?.average_heartrate ?? null;
  const load = session?.source_training_load ?? detail?.tss ?? null;

  return (
    <>
      <Card>
        <View style={styles.titleRow}>
          <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
            <Dumbbell size={13} color={colors.accent} />
            <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>力量训练</Text>
          </View>
          {detail?.device_name ? (
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>{detail.device_name}</Text>
          ) : null}
        </View>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginTop: 6 }]}>
          {detail ? getActivityDisplayTitle(detail) : session?.name || fallbackTitle || "力量训练"}
        </Text>
        <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 4 }]}>
          {(session?.start_time ?? detail?.start_time ?? "").slice(0, 16).replace("T", " ")}
        </Text>

        <View style={[styles.grid, { borderTopColor: colors.border }]}>
          <View style={styles.cell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {formatDuration(durationS)}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>训练时长</Text>
          </View>
          <View style={styles.cell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {stats.totalSets > 0 ? `${stats.totalSets} 组` : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>完成总组数</Text>
          </View>
          <View style={styles.cell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {stats.totalVolumeKg > 0 ? `${stats.totalVolumeKg} 公斤` : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>总训练量</Text>
          </View>
          <View style={styles.cell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {stats.exerciseCount > 0 ? `${stats.exerciseCount} 个` : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>动作数</Text>
          </View>
        </View>
      </Card>

      {(avgHr || detail?.max_heartrate || load || detail?.calories || stats.bestE1rmKg) ? (
        <Card>
          <View style={styles.headerRow}>
            <HeartPulse size={16} color={colors.danger} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>生理负荷与强度</Text>
          </View>
          <View style={styles.metricGrid}>
            {avgHr ? (
              <View style={[styles.tile, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                  {Math.round(avgHr)} 次/分
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>平均心率</Text>
              </View>
            ) : null}
            {detail?.max_heartrate ? (
              <View style={[styles.tile, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                  {Math.round(detail.max_heartrate)} 次/分
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>最高心率</Text>
              </View>
            ) : null}
            {load ? (
              <View style={[styles.tile, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                  {Math.round(load)}
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>训练负荷</Text>
              </View>
            ) : null}
            {detail?.calories ? (
              <View style={[styles.tile, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                  {Math.round(detail.calories)} 千卡
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>能量消耗</Text>
              </View>
            ) : null}
            {stats.bestE1rmKg ? (
              <View style={[styles.tile, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.accent }]}>
                  {stats.bestE1rmKg} 公斤
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>本场预估最大力量</Text>
              </View>
            ) : null}
          </View>
        </Card>
      ) : null}

      {session && session.exercises.length > 0 ? (
        <Card>
          <View style={styles.headerRow}>
            <Flame size={16} color={colors.warning} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>动作与组数明细</Text>
          </View>
          <View style={{ gap: 12, marginTop: 12 }}>
            {session.exercises.map((ex) => {
              const chainLabel = formatRunnerChain(ex.runner_chain);
              return (
                <View
                  key={ex.id}
                  style={[styles.exerciseBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700", flex: 1 }]}>
                      {ex.name_cn}
                    </Text>
                    {chainLabel ? (
                      <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>{chainLabel}</Text>
                    ) : null}
                  </View>
                  {ex.equipment ? (
                    <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>器械：{ex.equipment}</Text>
                  ) : null}
                  <View style={{ gap: 6, marginTop: 8 }}>
                    {ex.sets.map((st) => {
                      const mainText = st.duration_s
                        ? `${st.duration_s} 秒`
                        : st.weight_kg && st.weight_kg > 0
                          ? `${st.weight_kg} 公斤 × ${st.reps} 次`
                          : `自重 × ${st.reps} 次`;
                      return (
                        <View key={st.id} style={styles.setRow}>
                          <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, width: 32 }]}>
                            #{st.set_number}
                          </Text>
                          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, flex: 1 }]}>
                            {mainText}
                            {st.is_per_side ? " (单侧)" : ""}
                          </Text>
                          {st.rpe ? (
                            <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, width: 56 }]}>
                              体感 {st.rpe}
                            </Text>
                          ) : null}
                          {st.estimated_1rm_kg ? (
                            <Text
                              style={[
                                TYPO.sm,
                                styles.tabular,
                                { color: colors.accent, width: 88, textAlign: "right", fontWeight: "600" },
                              ]}
                            >
                              最大 {st.estimated_1rm_kg.toFixed(0)}公斤
                            </Text>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : (
        <Card>
          <View style={styles.headerRow}>
            <Info size={16} color={colors.textMuted} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>动作明细</Text>
          </View>
          <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 6, lineHeight: 19 }]}>
            手表同步记录，尚未绑定具体动作与组数
          </Text>
        </Card>
      )}

      {session?.notes ? (
        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>训练备注</Text>
          <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6 }]}>{session.notes}</Text>
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ["tabular-nums"] },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    rowGap: 14,
  },
  cell: { width: "50%" },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  tile: { width: "48%", flexGrow: 1, minWidth: 132, borderRadius: 10, padding: 10 },
  exerciseBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10 },
  setRow: { flexDirection: "row", alignItems: "center" },
});
