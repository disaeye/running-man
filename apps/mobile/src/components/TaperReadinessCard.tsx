import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader, StatStrip, StatusPill } from "./UiPrimitives";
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
  goalName,
}: {
  readonly raceDate?: string | null;
  readonly goalName?: string | null;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [taper, setTaper] = useState<TaperResponse | null>(null);

  useEffect(() => {
    if (!raceDate) return;
    void fetchWithCache<TaperResponse>(
      `insights_taper_${raceDate}`,
      `/insights/taper?race_date=${encodeURIComponent(raceDate)}`,
    )
      .then((r) => setTaper(r.data ?? null))
      .catch(() => null);
  }, [raceDate, revision]);

  if (!taper || taper.days_to_race == null || taper.days_to_race < 0 || taper.days_to_race > 42) {
    return null;
  }

  const tone = taper.freshness_ok ? "success" : "warning";
  const pct = Math.round(Math.abs(taper.recommended_reduction_pct));

  return (
    <Card variant="tinted" tone={tone}>
      <SectionHeader
        title={taper.is_tapering ? "赛前减量期监控" : "赛前状态预警"}
        subtitle={goalName ? `${goalName} · ${raceDate}` : raceDate ?? ""}
        right={<StatusPill label={taper.freshness_ok ? "状态新鲜" : "疲劳偏高"} tone={tone} />}
      />
      <StatStrip
        items={[
          { label: "距开赛", value: `${taper.days_to_race} 天`, valueColor: colors.accent },
          { label: "建议减量", value: pct > 0 ? `-${pct}%` : "维持", valueColor: colors.textPrimary },
          { label: "阶段", value: taper.is_tapering ? "减量期" : "赛前冲刺" },
        ]}
      />
      <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 10 }]}>
        {taper.freshness_ok
          ? "新鲜度达标，保持短距离激活即可"
          : "疲劳偏高，建议按比例减量并优先恢复"}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({});
