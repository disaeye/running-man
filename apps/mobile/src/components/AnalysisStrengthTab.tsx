import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { ActionButton, Panel, StatStrip } from "./UiPrimitives";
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
  const latestByExercise = new Map<string, { name: string; latest: number; first: number }>();
  for (const row of [...e1rms].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = row.exercise_id || row.name_cn || "ex";
    const prev = latestByExercise.get(key);
    latestByExercise.set(
      key,
      prev
        ? { ...prev, latest: row.max_estimated_1rm_kg }
        : { name: row.name_cn || row.exercise_id, first: row.max_estimated_1rm_kg, latest: row.max_estimated_1rm_kg },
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
      <Panel title={`近 ${rangeDays} 天暂无力量记录`}>
        <Text style={[TYPO.body, { color: colors.textSecondary }]}>{ctxMsg}</Text>
        <ActionButton label="记一次力量训练" variant="primary" onPress={() => navigation.navigate("StrengthLog")} style={{ marginTop: 14 }} />
      </Panel>
    );
  }

  const chainColors = [colors.accent, colors.info, "#6B7280", colors.success];
  const distColors = [colors.accent, colors.textMuted, colors.textPrimary, colors.info];
  const totalTons = chains?.total_volume_kg ? `${(chains.total_volume_kg / 1000).toFixed(1)}` : "未记录";

  return (
    <View style={styles.stack}>
      <Panel title="力量训练概览">
        <StatStrip
          items={[
            { label: "有效组", value: `${chains?.total_hard_sets ?? 0}` },
            { label: "总容量", value: totalTons === "未记录" ? totalTons : `${totalTons} 吨` },
            { label: "覆盖肌群", value: `${sortedMuscles.length}` },
          ]}
        />
      </Panel>

      {chains?.chains?.length ? (
        <Panel title="动力链结构" subtitle="按有效训练组数占比">
          <View style={[styles.propBar, { backgroundColor: colors.track }]}>
            {chains.chains.map((c, i) => (
              <View key={c.chain || i} style={{ flex: Math.max(2, c.share_pct ?? 10), backgroundColor: chainColors[i % chainColors.length] }} />
            ))}
          </View>
          <View style={styles.propLegend}>
            {chains.chains.slice(0, 3).map((c, i) => (
              <View key={c.chain || i} style={{ flex: 1, minWidth: 0 }}>
                <Text style={[TYPO.body, styles.legNum, { color: colors.textPrimary }]} numberOfLines={1}>
                  {Math.round(c.share_pct ?? 0)}%
                  <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> · {c.hard_sets ?? 0}组</Text>
                </Text>
                <View style={styles.legLabelRow}>
                  <View style={[styles.dot, { backgroundColor: chainColors[i % chainColors.length] }]} />
                  <Text style={[TYPO.caption, { color: colors.textMuted }]} numberOfLines={1}>
                    {(c.label || c.chain || "").replace(/（.*?）/g, "")}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </Panel>
      ) : null}

      {dist?.buckets?.length ? (
        <Panel title="部位分布">
          <View style={[styles.propBar, { backgroundColor: colors.track }]}>
            {dist.buckets.map((b, i) => (
              <View key={b.region} style={{ flex: Math.max(2, b.share_pct), backgroundColor: distColors[i % distColors.length] }} />
            ))}
          </View>
          <View style={styles.propLegend}>
            {dist.buckets.slice(0, 3).map((b, i) => (
              <View key={b.region} style={{ flex: 1, minWidth: 0 }}>
                <Text style={[TYPO.body, styles.legNum, { color: colors.textPrimary }]} numberOfLines={1}>
                  {Math.round(b.share_pct)}%
                  <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> · {b.sets}组</Text>
                </Text>
                <View style={styles.legLabelRow}>
                  <View style={[styles.dot, { backgroundColor: distColors[i % distColors.length] }]} />
                  <Text style={[TYPO.caption, { color: colors.textMuted }]} numberOfLines={1}>
                    {REGION_ZH[b.region] ?? b.region}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </Panel>
      ) : null}

      {sortedMuscles.length > 0 ? (
        <Panel title="主要肌群容量" subtitle="按训练重量（吨/公斤）排序">
          <View style={{ gap: 12 }}>
            {sortedMuscles.map((m) => {
              const pct = Math.max(4, Math.round((m.volume_kg / maxMuscleVol) * 100));
              return (
                <View key={m.muscle_group}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "500" }]}>{m.muscle_group}</Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                      {Math.round(m.volume_kg).toLocaleString()}
                      <Text style={{ color: colors.textMuted, fontWeight: "400", fontSize: 11 }}> 公斤</Text>
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: colors.track }]}>
                    <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: colors.accent }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </Panel>
      ) : null}

      {topE1rms.length > 0 ? (
        <Panel title="估算最大力量">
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
                <View style={styles.e1rmRight}>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {item.latest.toFixed(1)}
                    <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "400" }}> 公斤</Text>
                  </Text>
                  {Math.abs(delta) >= 0.5 ? (
                    <View style={[styles.deltaPill, { backgroundColor: delta > 0 ? colors.successSoft : colors.warningSoft }]}>
                      <Text style={[TYPO.label, { color: delta > 0 ? colors.success : colors.warning }]}>
                        {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}
        </Panel>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  tabular: { fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  propBar: { flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden", gap: 2 },
  propLegend: { flexDirection: "row", gap: 10, marginTop: 12 },
  legNum: { fontWeight: "700", fontVariant: ["tabular-nums"] },
  legLabelRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  barTrack: { height: 6, borderRadius: 3, overflow: "hidden", marginTop: 6 },
  barFill: { height: "100%", borderRadius: 3 },
  e1rmRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 48, gap: 10 },
  e1rmRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  deltaPill: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
});
