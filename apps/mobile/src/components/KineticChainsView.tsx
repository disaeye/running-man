import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { BarChart3 } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";

export interface KineticChainAnalytics {
  readonly window_days: number;
  readonly total_hard_sets: number;
  readonly total_volume_kg: number;
  readonly chains: readonly {
    readonly key: string;
    readonly label: string;
    readonly hard_sets: number;
    readonly target_sets: number;
    readonly volume_kg: number;
  }[];
  readonly exercises: readonly {
    readonly exercise_id: number;
    readonly name_cn: string;
    readonly runner_chain?: string | null;
    readonly points: readonly {
      readonly date: string;
      readonly best_1rm_kg?: number | null;
      readonly max_weight_kg?: number | null;
      readonly sets: number;
    }[];
  }[];
}

export function KineticChainsView({ analytics }: { readonly analytics: KineticChainAnalytics | null }) {
  const { colors } = useTheme();
  return (
    <>
      <Card>
        <View style={styles.inlineRow}>
          <BarChart3 size={16} color={colors.accent} />
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>近 28 天力量负荷总览</Text>
        </View>
        <View style={[styles.kpiRow, { borderTopColor: colors.border }]}>
          <View style={styles.kpiCell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {analytics?.total_hard_sets ?? 0} 组
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>有效刺激组数</Text>
          </View>
          <View style={styles.kpiCell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.accent }]}>
              {Math.round(analytics?.total_volume_kg ?? 0)} kg
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>累计总训练量</Text>
          </View>
        </View>
      </Card>

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 10 }]}>
          跑者六大动力链达标率
        </Text>
        <View style={{ gap: 10 }}>
          {(analytics?.chains ?? []).map((c) => {
            const pct = c.target_sets > 0 ? Math.min(100, Math.round((c.hard_sets / c.target_sets) * 100)) : 0;
            return (
              <View key={c.key}>
                <View style={styles.rowBetween}>
                  <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>{c.label}</Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: pct >= 100 ? colors.success : colors.textSecondary }]}>
                    {c.hard_sets} / {c.target_sets} 组 · {Math.round(c.volume_kg)} kg
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
                  <View
                    style={[
                      styles.fill,
                      { backgroundColor: pct >= 100 ? colors.success : colors.accent, width: `${pct}%` },
                    ]}
                  />
                </View>
              </View>
            );
          })}
        </View>
      </Card>

      {(analytics?.exercises.length ?? 0) > 0 ? (
        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 8 }]}>核心动作近期进展</Text>
          <View style={{ gap: 8 }}>
            {analytics!.exercises.slice(0, 8).map((ex) => {
              const last = ex.points[ex.points.length - 1];
              return (
                <View
                  key={ex.exercise_id}
                  style={[
                    styles.rowBetween,
                    { paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>{ex.name_cn}</Text>
                    <Text style={[TYPO.sm, { color: colors.textMuted }]}>{last?.date ?? ""}</Text>
                  </View>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>
                    {last?.best_1rm_kg
                      ? `1RM ${last.best_1rm_kg.toFixed(0)} kg`
                      : last?.max_weight_kg
                        ? `${last.max_weight_kg} kg`
                        : `${last?.sets ?? 0} 组`}
                  </Text>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ["tabular-nums"] },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  kpiRow: { flexDirection: "row", marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  kpiCell: { flex: 1, alignItems: "center", gap: 2 },
  track: { height: 7, borderRadius: 4, marginTop: 6, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
});
