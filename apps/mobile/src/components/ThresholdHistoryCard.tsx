import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";
import { formatPaceSeconds } from "../core/format";
import { dedupeThresholdHistory, type ThresholdHistoryEntry } from "../core/ability-helpers";

function formatSourceLabel(source?: string | null): string {
  if (source === "manual") return "手动校准";
  if (source === "auto") return "自动推算";
  if (source === "intervals_icu" || source === "intervals") return "同步校准";
  return "基准";
}

function describeChange(curr: ThresholdHistoryEntry, prev?: ThresholdHistoryEntry): string | null {
  if (!prev) return null;
  const parts: string[] = [];
  if (curr.threshold_pace != null && prev.threshold_pace != null) {
    const diff = Math.round(curr.threshold_pace - prev.threshold_pace);
    if (diff !== 0) parts.push(`配速${diff < 0 ? `快 ${Math.abs(diff)} 秒` : `慢 ${diff} 秒`}`);
  }
  if (curr.lthr != null && prev.lthr != null) {
    const diff = Math.round(curr.lthr - prev.lthr);
    if (diff !== 0) parts.push(`阈值心率 ${diff > 0 ? `+${diff}` : diff}`);
  }
  if (curr.hr_max != null && prev.hr_max != null) {
    const diff = Math.round(curr.hr_max - prev.hr_max);
    if (diff !== 0) parts.push(`最大心率 ${diff > 0 ? `+${diff}` : diff}`);
  }
  return parts.length > 0 ? parts.slice(0, 2).join(" · ") : null;
}

export function ThresholdHistoryCard() {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [entries, setEntries] = useState<readonly ThresholdHistoryEntry[]>([]);

  useEffect(() => {
    void fetchWithCache<ThresholdHistoryEntry[]>("athlete_thresholds", "/athletes/me/thresholds", {
      onUpdate: (fresh) => setEntries(Array.isArray(fresh) ? fresh : []),
    })
      .then((res) => setEntries(Array.isArray(res.data) ? res.data : []))
      .catch(() => null);
  }, [revision]);

  const deduped = useMemo(() => dedupeThresholdHistory(entries), [entries]);
  if (deduped.length === 0) return null;

  if (deduped.length === 1) {
    const latest = deduped[0]!;
    return (
      <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.header}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>当前生理阈值</Text>
          <Text style={[styles.meta, { color: colors.textMuted }]}>
            {latest.effective_from.slice(0, 10)} · {formatSourceLabel(latest.source)}
          </Text>
        </View>
        <View style={styles.baseGrid}>
          <View style={styles.baseCol}>
            <Text style={[styles.baseVal, { color: colors.textPrimary }]} numberOfLines={1}>
              {latest.threshold_pace ? formatPaceSeconds(latest.threshold_pace) : "--"}
            </Text>
            <Text style={[styles.baseLbl, { color: colors.textMuted }]}>阈值配速</Text>
          </View>
          <View style={[styles.baseCol, { alignItems: "center" }]}>
            <Text style={[styles.baseVal, { color: colors.textPrimary }]} numberOfLines={1}>
              {latest.lthr ?? "--"}
              {latest.lthr != null ? <Text style={[styles.unit, { color: colors.textMuted }]}> 次/分</Text> : null}
            </Text>
            <Text style={[styles.baseLbl, { color: colors.textMuted }]}>阈值心率</Text>
          </View>
          <View style={[styles.baseCol, { alignItems: "flex-end" }]}>
            <Text style={[styles.baseVal, { color: colors.textPrimary }]} numberOfLines={1}>
              {latest.hr_max ?? "--"}
              {latest.hr_max != null ? <Text style={[styles.unit, { color: colors.textMuted }]}> 次/分</Text> : null}
            </Text>
            <Text style={[styles.baseLbl, { color: colors.textMuted }]}>最大心率</Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.header}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>阈值变更</Text>
        <Text style={[styles.meta, { color: colors.textMuted }]}>{deduped.length} 次记录</Text>
      </View>

      {deduped.map((row, idx) => {
        const isLatest = idx === 0;
        const changeText = describeChange(row, deduped[idx + 1]);
        return (
          <View
            key={`${row.effective_from}-${idx}`}
            style={[
              styles.row,
              {
                borderBottomColor: colors.border,
                borderBottomWidth: idx === deduped.length - 1 ? 0 : StyleSheet.hairlineWidth,
              },
            ]}
          >
            <View style={styles.leftCol}>
              <View style={styles.dateLine}>
                <Text style={[TYPO.sm, styles.tabular, { color: isLatest ? colors.accent : colors.textPrimary, fontWeight: "700" }]}>
                  {row.effective_from.slice(0, 10)}
                </Text>
                {isLatest ? <Text style={{ color: colors.accent, fontSize: 10, fontWeight: "700" }}>最新</Text> : null}
              </View>
              <Text style={[styles.meta, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
                {changeText ?? formatSourceLabel(row.source)}
              </Text>
            </View>
            <View style={styles.metrics}>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                阈值配速 {row.threshold_pace ? formatPaceSeconds(row.threshold_pace) : "--"}
              </Text>
              <Text style={[styles.meta, { color: colors.textSecondary, marginTop: 2 }]}>
                阈值心率 {row.lthr ?? "--"} · 最大心率 {row.hr_max ?? "--"}
                {row.resting_hr ? ` · 静息 ${row.resting_hr}` : ""}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderRadius: 16, borderWidth: 1, padding: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  sectionTitle: { fontSize: 17, fontWeight: "600" },
  meta: { fontSize: 11, fontVariant: ["tabular-nums"] },
  baseGrid: { flexDirection: "row", paddingTop: 4, gap: 8 },
  baseCol: { flex: 1, minWidth: 0 },
  baseVal: { fontSize: 19, lineHeight: 23, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  baseLbl: { fontSize: 11, marginTop: 4, includeFontPadding: false },
  unit: { fontSize: 11, fontWeight: "400" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 11, gap: 10 },
  leftCol: { minWidth: 100, maxWidth: 132 },
  dateLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  metrics: { flex: 1, alignItems: "flex-end" },
  tabular: { fontVariant: ["tabular-nums"] },
});
