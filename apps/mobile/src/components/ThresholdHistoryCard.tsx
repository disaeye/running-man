import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader, StatusPill } from "./UiPrimitives";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";
import { formatPaceSeconds } from "../core/format";

import { dedupeThresholdHistory, type ThresholdHistoryEntry } from "../core/ability-helpers";

function formatSourceLabel(source?: string | null): string {
  if (source === "manual") return "手动校准";
  if (source === "auto") return "自动推算";
  if (source === "intervals_icu" || source === "intervals") return "同步校准";
  return source ? "系统记录" : "基准记录";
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

  // When no historical changes exist, show a clean single-row baseline card instead of a redundant log.
  if (deduped.length === 1) {
    const latest = deduped[0]!;
    return (
      <Card>
        <SectionHeader
          title="当前生理阈值"
          subtitle={`更新于 ${latest.effective_from.slice(0, 10)} · 暂无历史变更`}
          right={<StatusPill label={formatSourceLabel(latest.source)} tone="neutral" />}
        />
        <View style={[styles.baseGrid, { borderTopColor: colors.border }]}>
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
      </Card>
    );
  }

  return (
    <Card>
      <SectionHeader
        title="阈值变更记录"
        subtitle="仅保留最新与发生变化的校准节点"
        right={<StatusPill label={`${deduped.length} 个节点`} tone="info" />}
      />

      <View style={{ gap: 8 }}>
        {deduped.map((row, idx) => {
          const isLatest = idx === 0;
          const changeText = describeChange(row, deduped[idx + 1]);
          return (
            <View
              key={`${row.effective_from}-${idx}`}
              style={[
                styles.row,
                {
                  backgroundColor: colors.surfaceAlt,
                  borderColor: isLatest ? colors.accentSoft : "transparent",
                  borderWidth: isLatest ? 1 : 0,
                },
              ]}
            >
              <View style={styles.leftCol}>
                <View style={styles.dateLine}>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {row.effective_from.slice(0, 10)}
                  </Text>
                  {isLatest ? (
                    <View style={[styles.latestTag, { backgroundColor: colors.accentSoft }]}>
                      <Text style={{ color: colors.accent, fontSize: 10, fontWeight: "700" }}>最新</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }} numberOfLines={1}>
                  {changeText ?? formatSourceLabel(row.source)}
                </Text>
              </View>
              <View style={styles.metrics}>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                  阈值配速 {row.threshold_pace ? formatPaceSeconds(row.threshold_pace) : "--"}
                </Text>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                  阈值心率 {row.lthr ?? "--"} · 最大心率 {row.hr_max ?? "--"}
                  {row.resting_hr ? ` · 静息 ${row.resting_hr}` : ""}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  baseGrid: {
    flexDirection: "row",
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  baseCol: { flex: 1, minWidth: 0 },
  baseVal: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  baseLbl: { fontSize: 11, marginTop: 3, includeFontPadding: false },
  unit: { fontSize: 11, fontWeight: "400" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  leftCol: { minWidth: 104, maxWidth: 132 },
  dateLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  latestTag: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 },
  metrics: { flex: 1, alignItems: "flex-end", gap: 2 },
  tabular: { fontVariant: ["tabular-nums"] },
});
