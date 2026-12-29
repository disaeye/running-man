import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";

interface ChainBucket {
  readonly chain?: string;
  readonly label?: string;
  readonly hard_sets?: number;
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

interface DistBucket {
  readonly region: string;
  readonly sets: number;
  readonly share_pct: number;
}

interface DistRes {
  readonly buckets?: readonly DistBucket[];
}

const REGION_ZH: Record<string, string> = {
  lower: "下肢",
  core: "核心",
  upper: "上肢",
  posterior: "后链",
  anterior: "前链",
  full: "全身",
};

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
  const [dist, setDist] = useState<DistRes | null>(null);
  const [muscles, setMuscles] = useState<MuscleVolItem[]>([]);
  const [e1rms, setE1rms] = useState<E1rmItem[]>([]);

  useEffect(() => {
    void Promise.all([
      fetchWithCache<KineticChainsRes>(`kc_${rangeDays}`, `/strength/analytics/kinetic-chains?days=${rangeDays}`)
        .then((r) => setChains(r.data ?? null))
        .catch(() => setChains(null)),
      fetchWithCache<DistRes>(`strength_dist_${fromIso}_${toIso}`, `/strength/analytics/distribution?from=${fromIso}&to=${toIso}`)
        .then((r) => setDist(r.data ?? null))
        .catch(() => setDist(null)),
      fetchWithCache<MuscleVolItem[]>(`muscle_vol_${rangeDays}`, `/strength/analytics/muscle-volume?from=${fromIso}&to=${toIso}`)
        .then((r) => setMuscles(Array.isArray(r.data) ? r.data : []))
        .catch(() => setMuscles([])),
      fetchWithCache<E1rmItem[]>(`e1rm_${rangeDays}`, `/strength/analytics/e1rm?from=${fromIso}&to=${toIso}`)
        .then((r) => setE1rms(Array.isArray(r.data) ? r.data : []))
        .catch(() => setE1rms([])),
    ]);
  }, [fromIso, toIso, rangeDays, revision]);

  const sortedMuscles = [...muscles].sort((a, b) => b.volume_kg - a.volume_kg).slice(0, 6);
  const latestByExercise = new Map<string, { name: string; latest: number; first: number; date: string }>();
  for (const row of [...e1rms].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = row.exercise_id || row.name_cn || "ex";
    const prev = latestByExercise.get(key);
    latestByExercise.set(key, prev
      ? { ...prev, latest: row.max_estimated_1rm_kg, date: row.date }
      : { name: row.name_cn || row.exercise_id, first: row.max_estimated_1rm_kg, latest: row.max_estimated_1rm_kg, date: row.date });
  }
  const topE1rms = Array.from(latestByExercise.values()).slice(0, 6);
  const chainColors = [colors.accent, colors.info, "#6B7280", colors.success];
  const distColors = [colors.textPrimary, "#717886", "#3F4450", colors.accent];
  const totalTons = chains?.total_volume_kg ? `${(chains.total_volume_kg / 1000).toFixed(1)}` : "--";

  return (
    <View style={styles.stack}>
      <View style={[styles.anchorStrip, { borderBottomColor: colors.border }]}>
        <View style={styles.anchorCol}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]}>{chains?.total_hard_sets ?? 0}</Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]}>有效组</Text>
        </View>
        <View style={styles.anchorCol}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]}>
            {totalTons}
            <Text style={[styles.unitInline, { color: colors.textMuted }]}> 吨</Text>
          </Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]}>总训练容量</Text>
        </View>
        <View style={[styles.anchorCol, { alignItems: "flex-end" }]}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]}>{sortedMuscles.length}</Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]}>覆盖肌群</Text>
        </View>
      </View>

      {/* Single Segmented Proportion Bars for Balance & Region */}
      <Card>
        <View style={styles.rowBetween}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>动力链结构</Text>
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>按有效组占比</Text>
        </View>
        {chains?.chains?.length ? (
          <>
            <View style={styles.propBar}>
              {chains.chains.map((c, i) => (
                <View key={c.chain || i} style={{ flex: Math.max(2, c.share_pct ?? 10), backgroundColor: chainColors[i % chainColors.length] }} />
              ))}
            </View>
            <View style={styles.propLegend}>
              {chains.chains.slice(0, 3).map((c, i) => (
                <View key={c.chain || i} style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.legNum, { color: colors.textPrimary }]} numberOfLines={1}>
                    {Math.round(c.share_pct ?? 0)}%
                    <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> {c.hard_sets ?? 0}组</Text>
                  </Text>
                  <View style={styles.legLabelRow}>
                    <View style={[styles.dot, { backgroundColor: chainColors[i % chainColors.length] }]} />
                    <Text style={[styles.legLbl, { color: colors.textMuted }]} numberOfLines={1}>
                      {(c.label || c.chain || "").replace(/（.*?）/g, "")}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted, marginTop: 8 }]}>近 {rangeDays} 天暂无力量记录</Text>
        )}

        {dist?.buckets?.length ? (
          <View style={[styles.subDist, { borderTopColor: colors.border }]}>
            <View style={styles.rowBetween}>
              <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>部位分布</Text>
              <Text style={[styles.subMeta, { color: colors.textMuted }]} numberOfLines={1}>
                {dist.buckets.slice(0, 3).map((b) => `${REGION_ZH[b.region.toLowerCase()] ?? b.region} ${Math.round(b.share_pct)}%`).join(" · ")}
              </Text>
            </View>
            <View style={[styles.propBar, { height: 6, marginBottom: 0 }]}>
              {dist.buckets.slice(0, 4).map((b, i) => (
                <View key={b.region} style={{ flex: Math.max(2, b.share_pct), backgroundColor: distColors[i % distColors.length] }} />
              ))}
            </View>
          </View>
        ) : null}
      </Card>

      {/* 2-Column Muscle Volume Bento Grid (no fake 100% progress bars) */}
      {sortedMuscles.length > 0 ? (
        <View>
          <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600", marginBottom: 8 }]}>主要肌群容量</Text>
          <View style={styles.muscleGrid}>
            {sortedMuscles.slice(0, 4).map((m) => (
              <Card key={m.muscle_group} style={styles.muscleTile}>
                <Text style={[TYPO.sm, { color: colors.textMuted }]} numberOfLines={1}>{m.muscle_group}</Text>
                <Text style={[styles.muscleNum, { color: colors.textPrimary }]}>
                  {Math.round(m.volume_kg).toLocaleString()}
                  <Text style={[styles.unitInline, { color: colors.textMuted }]}> 公斤</Text>
                </Text>
              </Card>
            ))}
          </View>
        </View>
      ) : null}

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 6 }]}>估算最大力量</Text>
        {topE1rms.length > 0 ? (
          topE1rms.map((item, idx) => {
            const delta = item.latest - item.first;
            return (
              <View
                key={item.name}
                style={[
                  styles.listRow,
                  { borderBottomColor: colors.border, borderBottomWidth: idx === topE1rms.length - 1 ? 0 : StyleSheet.hairlineWidth },
                ]}
              >
                <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "500" }]}>{item.name}</Text>
                <View style={styles.e1rmRight}>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {item.latest.toFixed(1)}
                    <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "400" }}> 公斤</Text>
                  </Text>
                  {Math.abs(delta) >= 0.5 ? (
                    <Text style={[styles.deltaText, { color: delta > 0 ? colors.success : colors.warning }]}>
                      {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })
        ) : (
          <Text style={[TYPO.body, { color: colors.textMuted }]}>记录负重训练后追踪最大力量变化</Text>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  anchorStrip: { flexDirection: "row", paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  anchorCol: { flex: 1, minWidth: 0 },
  anchorNum: { fontSize: 26, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"] },
  unitInline: { fontSize: 12, fontWeight: "400" },
  anchorLbl: { fontSize: 12, marginTop: 3 },
  propBar: { flexDirection: "row", height: 9, borderRadius: 4, overflow: "hidden", gap: 2, marginVertical: 10 },
  propLegend: { flexDirection: "row", gap: 8 },
  legNum: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  legLabelRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  legLbl: { fontSize: 11, flexShrink: 1 },
  subDist: { marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  subMeta: { fontSize: 11, flexShrink: 1 },
  muscleGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  muscleTile: { width: "48%", flexGrow: 1, padding: 14, minWidth: 0 },
  muscleNum: { fontSize: 20, fontWeight: "700", marginTop: 6, fontVariant: ["tabular-nums"] },
  listRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10 },
  e1rmRight: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  deltaText: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
