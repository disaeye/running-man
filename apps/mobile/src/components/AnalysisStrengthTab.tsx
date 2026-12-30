import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { PressableScale } from "./motion/PressableScale";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/types";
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
  const { summary, revision } = useAppData();
  const [chains, setChains] = useState<KineticChainsRes | null>(null);
  const [dist, setDist] = useState<DistRes | null>(null);
  const [muscles, setMuscles] = useState<MuscleVolItem[]>([]);
  const [e1rms, setE1rms] = useState<E1rmItem[]>([]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  useEffect(() => {
    void Promise.all([
      fetchWithCache<KineticChainsRes>(`kc_${rangeDays}`, `/strength/analytics/kinetic-chains?days=${rangeDays}`, {
        onUpdate: (fresh) => setChains(fresh ?? null),
      })
        .then((r) => setChains(r.data ?? null))
        .catch(() => setChains(null)),
      fetchWithCache<DistRes>(`strength_dist_${fromIso}_${toIso}`, `/strength/analytics/distribution?from=${fromIso}&to=${toIso}`, {
        onUpdate: (fresh) => setDist(fresh ?? null),
      })
        .then((r) => setDist(r.data ?? null))
        .catch(() => setDist(null)),
      fetchWithCache<MuscleVolItem[]>(`muscle_vol_${rangeDays}`, `/strength/analytics/muscle-volume?from=${fromIso}&to=${toIso}`, {
        onUpdate: (fresh) => setMuscles(Array.isArray(fresh) ? fresh : []),
      })
        .then((r) => setMuscles(Array.isArray(r.data) ? r.data : []))
        .catch(() => setMuscles([])),
      fetchWithCache<E1rmItem[]>(`e1rm_${rangeDays}`, `/strength/analytics/e1rm?from=${fromIso}&to=${toIso}`, {
        onUpdate: (fresh) => setE1rms(Array.isArray(fresh) ? fresh : []),
      })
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
    latestByExercise.set(
      key,
      prev
        ? { ...prev, latest: row.max_estimated_1rm_kg, date: row.date }
        : { name: row.name_cn || row.exercise_id, first: row.max_estimated_1rm_kg, latest: row.max_estimated_1rm_kg, date: row.date },
    );
  }
  const topE1rms = Array.from(latestByExercise.values()).slice(0, 6);
  const hasAnyStrength =
    (chains?.total_hard_sets ?? 0) > 0 || (chains?.chains?.length ?? 0) > 0 || sortedMuscles.length > 0 || topE1rms.length > 0;

  if (!hasAnyStrength) {
    const weekKm = summary?.coach_context?.recent_load?.weekly_distance_km ?? summary?.active_plan?.week_actual_distance_km;
    const ctxMsg =
      weekKm != null && weekKm > 0
        ? `本周已跑 ${weekKm.toFixed(1)} 公里，建议每周补 1–2 次下肢与核心力量。`
        : "记录深蹲、硬拉或核心力量后，自动分析动力链平衡与肌群容量。";
    return (
      <Card variant="hero">
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>近 {rangeDays} 天暂无力量记录</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8, lineHeight: 20 }]}>{ctxMsg}</Text>
        <PressableScale onPress={() => navigation.navigate("StrengthLog")} style={[styles.ctaBtn, { backgroundColor: colors.accent }]}>
          <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>+ 记一次力量训练</Text>
        </PressableScale>
      </Card>
    );
  }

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
        <View style={[styles.anchorCol, { alignItems: "center" }]}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} maxFontSizeMultiplier={1.15}>
            {totalTons}
            <Text style={[styles.unitInline, { color: colors.textMuted }]}> 吨</Text>
          </Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>总容量</Text>
        </View>
        <View style={[styles.anchorCol, { alignItems: "flex-end" }]}>
          <Text style={[styles.anchorNum, { color: colors.textPrimary }]}>{sortedMuscles.length}</Text>
          <Text style={[styles.anchorLbl, { color: colors.textMuted }]}>覆盖肌群</Text>
        </View>
      </View>

      {chains?.chains?.length ? (
        <View>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>动力链结构</Text>
            <Text style={[styles.meta, { color: colors.textMuted }]}>有效组占比</Text>
          </View>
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
                  <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> · {c.hard_sets ?? 0}组</Text>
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
        </View>
      ) : null}

      {dist?.buckets?.length ? (
        <View style={[styles.section, { borderTopColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>部位分布</Text>
          <View style={styles.propBar}>
            {dist.buckets.map((b, i) => (
              <View key={b.region} style={{ flex: Math.max(2, b.share_pct), backgroundColor: distColors[i % distColors.length] }} />
            ))}
          </View>
          <View style={styles.propLegend}>
            {dist.buckets.slice(0, 3).map((b, i) => (
              <View key={b.region} style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.legNum, { color: colors.textPrimary }]} numberOfLines={1}>
                  {Math.round(b.share_pct)}%
                  <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> · {b.sets}组</Text>
                </Text>
                <View style={styles.legLabelRow}>
                  <View style={[styles.dot, { backgroundColor: distColors[i % distColors.length] }]} />
                  <Text style={[styles.legLbl, { color: colors.textMuted }]} numberOfLines={1}>
                    {REGION_ZH[b.region] ?? b.region}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {sortedMuscles.length > 0 ? (
        <View style={[styles.section, { borderTopColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, marginBottom: 10 }]}>主要肌群容量</Text>
          <View style={{ gap: 11 }}>
            {sortedMuscles.map((m) => {
              const pct = Math.max(6, Math.round((m.volume_kg / maxMuscleVol) * 100));
              return (
                <View key={m.muscle_group}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "500" }]}>{m.muscle_group}</Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                      {Math.round(m.volume_kg).toLocaleString()}
                      <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> 公斤</Text>
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                    <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.accent }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {topE1rms.length > 0 ? (
        <View style={[styles.section, { borderTopColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, marginBottom: 6 }]}>估算最大力量</Text>
          {topE1rms.map((item, idx) => {
            const delta = item.latest - item.first;
            return (
              <View
                key={item.name}
                style={[
                  styles.e1rmRow,
                  { borderBottomColor: colors.border, borderBottomWidth: idx === topE1rms.length - 1 ? 0 : StyleSheet.hairlineWidth },
                ]}
              >
                <Text style={[TYPO.body, { color: colors.textPrimary, flex: 1 }]} numberOfLines={1}>{item.name}</Text>
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {item.latest.toFixed(1)}
                    <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "400" }}> 公斤</Text>
                  </Text>
                  {Math.abs(delta) >= 0.5 ? (
                    <Text style={[TYPO.sm, styles.tabular, { color: delta > 0 ? colors.success : colors.warning, fontWeight: "600" }]}>
                      {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 20 },
  section: { paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  meta: { fontSize: 11 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  ctaBtn: { marginTop: 14, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  anchorStrip: { flexDirection: "row", paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  anchorCol: { flex: 1, minWidth: 0 },
  anchorNum: { fontSize: 25, lineHeight: 29, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"], includeFontPadding: false },
  unitInline: { fontSize: 11, fontWeight: "400" },
  anchorLbl: { fontSize: 11, marginTop: 4, includeFontPadding: false },
  propBar: { flexDirection: "row", height: 7, borderRadius: 4, overflow: "hidden", gap: 2, marginTop: 10 },
  propLegend: { flexDirection: "row", gap: 10, marginTop: 10 },
  legNum: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  legLabelRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  legLbl: { fontSize: 11 },
  barTrack: { height: 5, borderRadius: 3, overflow: "hidden", marginTop: 5 },
  barFill: { height: "100%", borderRadius: 3 },
  e1rmRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 11, gap: 10 },
});
