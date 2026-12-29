import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader, StatusPill } from "./UiPrimitives";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";
import { formatPaceSeconds } from "../core/format";

export interface ThresholdHistoryEntry {
  readonly effective_from: string;
  readonly lthr?: number | null;
  readonly hr_max?: number | null;
  readonly resting_hr?: number | null;
  readonly threshold_pace?: number | null;
  readonly source?: string | null;
}

export function ThresholdHistoryCard() {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [entries, setEntries] = useState<readonly ThresholdHistoryEntry[]>([]);

  useEffect(() => {
    void fetchWithCache<ThresholdHistoryEntry[]>("athlete_thresholds", "/athletes/me/thresholds")
      .then((res) => setEntries(Array.isArray(res.data) ? res.data : []))
      .catch(() => null);
  }, [revision]);

  if (entries.length === 0) return null;

  const recent = [...entries]
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))
    .slice(0, 5);

  return (
    <Card>
      <SectionHeader
        title="阈值演进记录"
        subtitle="乳酸阈值心率与配速历史校准"
        right={<StatusPill label={`共 ${entries.length} 次`} tone="info" />}
      />

      <View style={{ gap: 8 }}>
        {recent.map((row, idx) => (
          <View
            key={`${row.effective_from}-${idx}`}
            style={[styles.row, { backgroundColor: colors.surfaceAlt }]}
          >
            <View style={{ minWidth: 86 }}>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                {row.effective_from.slice(0, 10)}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                {row.source === "manual" ? "手动校准" : row.source === "auto" ? "自动推算" : row.source ?? "记录"}
              </Text>
            </View>
            <View style={styles.metrics}>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                T配 {row.threshold_pace ? formatPaceSeconds(row.threshold_pace) : "--"}
              </Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                LTHR {row.lthr ?? "--"} · Max {row.hr_max ?? "--"}
                {row.resting_hr ? ` · RHR ${row.resting_hr}` : ""}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  metrics: { flex: 1, alignItems: "flex-end", gap: 2 },
  tabular: { fontVariant: ["tabular-nums"] },
});
