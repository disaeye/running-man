import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { StrengthDistributionCard } from "./StrengthDistributionCard";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";

interface ChainBucket {
  readonly chain?: string;
  readonly label?: string;
  readonly hard_sets?: number;
  readonly volume_kg?: number;
  readonly share_pct?: number;
}

interface KineticChainsRes {
  readonly total_hard_sets?: number;
  readonly total_volume_kg?: number;
  readonly chains?: readonly ChainBucket[];
}

interface MuscleVolItem {
  readonly muscle_group: string;
  readonly volume_kg: number;
}

interface E1rmItem {
  readonly date: string;
  readonly exercise_id: string;
  readonly name_cn?: string | null;
  readonly max_estimated_1rm_kg: number;
}

export function AnalysisStrengthTab({
  fromIso,
  toIso,
  rangeDays,
}: {
  readonly fromIso: string;
  readonly toIso: string;
  readonly rangeDays: 14 | 28 | 90;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [chains, setChains] = useState<KineticChainsRes | null>(null);
  const [muscles, setMuscles] = useState<MuscleVolItem[]>([]);
  const [e1rms, setE1rms] = useState<E1rmItem[]>([]);

  useEffect(() => {
    void Promise.all([
      fetchWithCache<KineticChainsRes>(
        `kc_${rangeDays}`,
        `/strength/analytics/kinetic-chains?days=${rangeDays}`,
      )
        .then((r) => setChains(r.data ?? null))
        .catch(() => setChains(null)),
      fetchWithCache<MuscleVolItem[]>(
        `muscle_vol_${rangeDays}`,
        `/strength/analytics/muscle-volume?from=${fromIso}&to=${toIso}`,
      )
        .then((r) => setMuscles(Array.isArray(r.data) ? r.data : []))
        .catch(() => setMuscles([])),
      fetchWithCache<E1rmItem[]>(
        `e1rm_${rangeDays}`,
        `/strength/analytics/e1rm?from=${fromIso}&to=${toIso}`,
      )
        .then((r) => setE1rms(Array.isArray(r.data) ? r.data : []))
        .catch(() => setE1rms([])),
    ]);
  }, [fromIso, toIso, rangeDays, revision]);

  const sortedMuscles = [...muscles].sort((a, b) => b.volume_kg - a.volume_kg).slice(0, 6);
  const maxMuscleVol = Math.max(1, ...sortedMuscles.map((m) => m.volume_kg));

  const latestByExercise = new Map<string, { name: string; latest: number; first: number; date: string }>();
  for (const row of [...e1rms].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = row.exercise_id || row.name_cn || "ex";
    const prev = latestByExercise.get(key);
    if (!prev) {
      latestByExercise.set(key, {
        name: row.name_cn || row.exercise_id,
        first: row.max_estimated_1rm_kg,
        latest: row.max_estimated_1rm_kg,
        date: row.date,
      });
    } else {
      latestByExercise.set(key, { ...prev, latest: row.max_estimated_1rm_kg, date: row.date });
    }
  }
  const topE1rms = Array.from(latestByExercise.values()).slice(0, 6);

  return (
    <View style={styles.stack}>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>动力链平衡（近 {rangeDays} 天）</Text>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
            {chains?.total_hard_sets ?? 0} 有效组
          </Text>
        </View>
        <View style={[styles.kpiStrip, { backgroundColor: colors.surfaceAlt }]}>
          <View style={styles.kpiCell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.accent }]}>
              {chains?.total_hard_sets ?? 0}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>累计有效组</Text>
          </View>
          <View style={styles.kpiCell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {chains?.total_volume_kg ? `${Math.round(chains.total_volume_kg)} kg` : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>总训练容量</Text>
          </View>
        </View>
        {chains?.chains?.length ? (
          <View style={{ marginTop: 12, gap: 8 }}>
            {chains.chains.map((c, idx) => (
              <View key={c.chain || idx}>
                <View style={styles.rowBetween}>
                  <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>
                    {c.label || c.chain}
                  </Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {c.hard_sets ?? 0} 组{c.share_pct != null ? ` (${Math.round(c.share_pct)}%)` : ""}
                  </Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                  <View
                    style={[
                      styles.barFill,
                      { backgroundColor: colors.accent, width: `${Math.min(100, c.share_pct ?? 0)}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted, marginTop: 10 }]}>
            暂无力量记录
          </Text>
        )}
      </Card>

      <StrengthDistributionCard fromIso={fromIso} toIso={toIso} />

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 10 }]}>肌群训练容量排行</Text>
        {sortedMuscles.length > 0 ? (
          <View style={{ gap: 10 }}>
            {sortedMuscles.map((m) => (
              <View key={m.muscle_group}>
                <View style={styles.rowBetween}>
                  <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>{m.muscle_group}</Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {Math.round(m.volume_kg)} kg
                  </Text>
                </View>
                <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                  <View
                    style={[
                      styles.barFill,
                      { backgroundColor: colors.success, width: `${Math.round((m.volume_kg / maxMuscleVol) * 100)}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted }]}>近 {rangeDays} 天暂无肌群容量数据。</Text>
        )}
      </Card>

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 8 }]}>估算极限力量 (e1RM)</Text>
        {topE1rms.length > 0 ? (
          <View>
            {topE1rms.map((item, idx) => {
              const delta = item.latest - item.first;
              return (
                <View
                  key={item.name}
                  style={[
                    styles.listRow,
                    {
                      borderBottomColor: colors.border,
                      borderBottomWidth: idx === topE1rms.length - 1 ? 0 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <View>
                    <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>{item.name}</Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>{item.date}</Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                      {item.latest.toFixed(1)} kg
                    </Text>
                    {Math.abs(delta) >= 0.5 ? (
                      <Text style={[TYPO.sm, styles.tabular, { color: delta > 0 ? colors.success : colors.warning }]}>
                        {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)} kg
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted }]}>记录带负重的力量动作后自动追踪 e1RM 进步。</Text>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  kpiStrip: { flexDirection: "row", borderRadius: 12, paddingVertical: 12, marginTop: 10 },
  kpiCell: { flex: 1, alignItems: "center", gap: 2 },
  barTrack: { height: 7, borderRadius: 999, overflow: "hidden", marginTop: 5 },
  barFill: { height: "100%", borderRadius: 999 },
  listRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10 },
});
