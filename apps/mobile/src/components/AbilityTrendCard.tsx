import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader, StatusPill } from "./UiPrimitives";
import { SegmentedControl } from "./motion/SegmentedControl";
import { SparkChart } from "./SparkChart";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";
import { formatPaceSeconds } from "../core/format";
import type { HomeSummary } from "../core/types";

import { mergeAbilityPoints, type AbilityPoint } from "../core/ability-helpers";

type MetricKey = "vo2max" | "pace";

export function AbilityTrendCard({
  summary,
  onScrubChange,
}: {
  readonly summary?: HomeSummary | null;
  readonly onScrubChange?: (s: boolean) => void;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [apiPoints, setApiPoints] = useState<readonly AbilityPoint[]>([]);
  const [metric, setMetric] = useState<MetricKey>("vo2max");

  useEffect(() => {
    void fetchWithCache<AbilityPoint[]>("insights_ability_series", "/insights/ability", {
      onUpdate: (fresh) => setApiPoints(Array.isArray(fresh) ? fresh : []),
    })
      .then((r) => setApiPoints(Array.isArray(r.data) ? r.data : []))
      .catch(() => null);
  }, [revision]);

  const points = useMemo(() => mergeAbilityPoints(apiPoints, summary), [apiPoints, summary]);
  const vo2Points = points.filter((p) => typeof p.vo2max === "number" && p.vo2max > 0);
  const pacePoints = points.filter((p) => typeof p.avgPace === "number" && p.avgPace > 0);
  const hasVo2Series = vo2Points.length >= 2;
  const hasPaceSeries = pacePoints.length >= 2;

  if (!hasVo2Series && !hasPaceSeries) {
    const singleVo2 = vo2Points[vo2Points.length - 1]?.vo2max ?? summary?.ability?.vo2max ?? null;
    const singleDate = vo2Points[vo2Points.length - 1]?.date ?? null;
    if (singleVo2 == null) return null;
    return (
      <Card>
        <SectionHeader
          title="最大摄氧量"
          subtitle={singleDate ? `最近采样 ${singleDate.slice(5)}` : "近期同步记录"}
          right={<StatusPill label="单次采样" tone="neutral" />}
        />
        <View style={styles.singleRow}>
          <Text style={[styles.singleVal, { color: colors.textPrimary }]}>
            {singleVo2.toFixed(1)}
            <Text style={[styles.singleUnit, { color: colors.textMuted }]}> 毫升/公斤/分</Text>
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>
            累计 2 次以上有效采样后自动绘制演进曲线
          </Text>
        </View>
      </Card>
    );
  }

  const activeMetric: MetricKey =
    metric === "vo2max" && !hasVo2Series ? "pace" : metric === "pace" && !hasPaceSeries ? "vo2max" : metric;
  const activePoints = activeMetric === "vo2max" ? vo2Points : pacePoints;
  const values = activePoints.map((p) => (activeMetric === "vo2max" ? p.vo2max : p.avgPace));
  const validNums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const delta = validNums.length >= 2 ? validNums[validNums.length - 1]! - validNums[0]! : 0;
  const improved = activeMetric === "pace" ? delta < 0 : delta > 0;
  const deltaLabel =
    validNums.length >= 2
      ? activeMetric === "pace"
        ? `${delta <= 0 ? "" : "+"}${Math.round(delta)} 秒/公里`
        : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}`
      : null;

  return (
    <Card>
      <SectionHeader
        title={activeMetric === "vo2max" ? "最大摄氧量趋势" : "跑步均速趋势"}
        subtitle={`近 ${activePoints.length} 次有效采样`}
        right={deltaLabel ? <StatusPill label={deltaLabel} tone={improved ? "success" : "neutral"} /> : null}
      />

      {hasVo2Series && hasPaceSeries ? (
        <View style={styles.segWrap}>
          <SegmentedControl
            compact
            value={activeMetric}
            onChange={setMetric}
            options={[
              { value: "vo2max", label: "最大摄氧量" },
              { value: "pace", label: "均速趋势" },
            ]}
          />
        </View>
      ) : null}

      <SparkChart
        onScrubChange={onScrubChange}
        invertY={activeMetric === "pace"}
        formatValue={activeMetric === "pace" ? (v) => formatPaceSeconds(v) : (v) => v.toFixed(1)}
        labels={activePoints.map((p) => p.date.slice(5))}
        series={[
          {
            name: activeMetric === "vo2max" ? "最大摄氧量" : "均速",
            color: activeMetric === "vo2max" ? colors.accent : colors.info,
            values,
          },
        ]}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  segWrap: { marginBottom: 10 },
  singleRow: { paddingTop: 2 },
  singleVal: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: "700",
    letterSpacing: -0.4,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  singleUnit: { fontSize: 12, fontWeight: "400" },
});
