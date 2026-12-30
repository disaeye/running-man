import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";

interface TaperResponse {
  readonly days_to_race?: number | null;
  readonly is_tapering: boolean;
  readonly freshness_ok: boolean;
  readonly recommended_reduction_pct: number;
}

export function TaperReadinessCard({
  raceDate,
  goalDays,
}: {
  readonly raceDate?: string | null;
  readonly goalName?: string | null;
  readonly goalDays?: number | null;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [taper, setTaper] = useState<TaperResponse | null>(null);

  useEffect(() => {
    if (!raceDate) return;
    void fetchWithCache<TaperResponse>(
      `insights_taper_${raceDate}`,
      `/insights/taper?race_date=${encodeURIComponent(raceDate)}`,
      { onUpdate: (fresh) => setTaper(fresh ?? null) },
    )
      .then((r) => setTaper(r.data ?? null))
      .catch(() => null);
  }, [raceDate, revision]);

  const effectiveDays = goalDays != null ? Math.max(0, goalDays) : taper?.days_to_race ?? null;
  if (!taper || effectiveDays == null || effectiveDays < 0 || effectiveDays > 28) {
    return null;
  }

  const accentColor = taper.freshness_ok ? colors.success : colors.warning;
  const pct = Math.round(Math.abs(taper.recommended_reduction_pct));

  return (
    <View style={[styles.wrap, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={[styles.dot, { backgroundColor: accentColor }]} />
          <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>
            {taper.is_tapering ? "赛前减量期" : "赛前冲刺期"}
          </Text>
        </View>
        <Text style={[TYPO.sm, { color: accentColor, fontWeight: "600" }]}>
          {taper.freshness_ok ? "状态不错" : "疲劳偏高"}
        </Text>
      </View>

      <View style={styles.metrics}>
        <View style={styles.col}>
          <Text style={[styles.val, { color: colors.accent }]}>
            {effectiveDays}
            <Text style={[styles.unit, { color: colors.textMuted }]}> 天</Text>
          </Text>
          <Text style={[styles.lbl, { color: colors.textMuted }]}>距开赛</Text>
        </View>
        <View style={[styles.col, { alignItems: "center" }]}>
          <Text style={[styles.val, { color: colors.textPrimary }]}>
            {pct > 0 ? `-${pct}%` : "维持"}
          </Text>
          <Text style={[styles.lbl, { color: colors.textMuted }]}>建议跑量</Text>
        </View>
        <View style={[styles.col, { alignItems: "flex-end" }]}>
          <Text style={[styles.val, { color: colors.textPrimary }]}>
            {taper.is_tapering ? "减量激活" : "保持强度"}
          </Text>
          <Text style={[styles.lbl, { color: colors.textMuted }]}>当前策略</Text>
        </View>
      </View>

      <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 10 }]}>
        {taper.freshness_ok
          ? "体能在线，保持短距离节奏激活即可。"
          : "疲劳略高，建议按比例减量并优先睡眠恢复。"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  metrics: { flexDirection: "row", gap: 8 },
  col: { flex: 1, minWidth: 0 },
  val: { fontSize: 18, lineHeight: 22, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  unit: { fontSize: 11, fontWeight: "400" },
  lbl: { fontSize: 11, marginTop: 3, includeFontPadding: false },
});
