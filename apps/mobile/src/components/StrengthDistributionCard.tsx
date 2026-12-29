import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader } from "./UiPrimitives";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";

interface MuscleDistributionItem {
  readonly category: string;
  readonly set_count: number;
  readonly volume_kg: number;
}

const CATEGORY_LABELS: Record<string, string> = {
  lower: "下肢肌群",
  upper: "上肢肌群",
  core: "核心稳定",
  full_body: "全身复合",
  posterior: "后链肌群",
  anterior: "前链肌群",
};

export function StrengthDistributionCard({
  fromIso,
  toIso,
}: {
  readonly fromIso: string;
  readonly toIso: string;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [items, setItems] = useState<readonly MuscleDistributionItem[]>([]);

  useEffect(() => {
    void fetchWithCache<MuscleDistributionItem[]>(
      `strength_dist_${fromIso}_${toIso}`,
      `/strength/analytics/distribution?from=${fromIso}&to=${toIso}`,
    )
      .then((r) => setItems(Array.isArray(r.data) ? r.data : []))
      .catch(() => setItems([]));
  }, [fromIso, toIso, revision]);

  if (items.length === 0) return null;
  const totalSets = Math.max(1, items.reduce((acc, i) => acc + i.set_count, 0));
  const barColors = [colors.accent, colors.info, colors.success, colors.warning];

  return (
    <Card>
      <SectionHeader title="部位训练分布" subtitle={`共 ${totalSets} 组有效训练`} />
      <View style={{ gap: 10 }}>
        {items.slice(0, 5).map((item, idx) => {
          const pct = Math.round((item.set_count / totalSets) * 100);
          return (
            <View key={item.category} style={{ gap: 4 }}>
              <View style={styles.rowBetween}>
                <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]}>
                  {CATEGORY_LABELS[item.category] ?? item.category}
                </Text>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                  {item.set_count} 组 ({pct}%) · {Math.round(item.volume_kg)} kg
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.max(4, pct)}%`, backgroundColor: barColors[idx % barColors.length] },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tabular: { fontVariant: ["tabular-nums"] },
  track: { height: 7, borderRadius: 4, overflow: "hidden" },
  fill: { height: 7, borderRadius: 4 },
});
