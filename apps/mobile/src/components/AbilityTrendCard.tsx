import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "./Card";
import { SectionHeader, StatusPill } from "./UiPrimitives";
import { SegmentedControl } from "./motion/SegmentedControl";
import { SparkChart } from "./SparkChart";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";
import { formatPaceSeconds } from "../core/format";

interface AbilityPoint {
  readonly date: string;
  readonly vo2max?: number | null;
  readonly avgPace?: number | null;
  readonly ftp?: number | null;
}

type MetricKey = "vo2max" | "pace";

export function AbilityTrendCard({ onScrubChange }: { readonly onScrubChange?: (s: boolean) => void }) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [points, setPoints] = useState<readonly AbilityPoint[]>([]);
  const [metric, setMetric] = useState<MetricKey>("vo2max");

  useEffect(() => {
    void fetchWithCache<AbilityPoint[]>("insights_ability_series", "/insights/ability")
      .then((r) => setPoints(Array.isArray(r.data) ? r.data : []))
      .catch(() => null);
  }, [revision]);

  const hasVo2 = points.some((p) => typeof p.vo2max === "number" && p.vo2max > 0);
  const hasPace = points.some((p) => typeof p.avgPace === "number" && p.avgPace > 0);
  if (points.length < 2 || (!hasVo2 && !hasPace)) return null;

  const activeMetric: MetricKey = metric === "vo2max" && !hasVo2 ? "pace" : metric === "pace" && !hasPace ? "vo2max" : metric;
  const values = points.map((p) => (activeMetric === "vo2max" ? p.vo2max : p.avgPace));
  const validNums = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const delta = validNums.length >= 2 ? validNums[validNums.length - 1]! - validNums[0]! : 0;
  const improved = activeMetric === "pace" ? delta < 0 : delta > 0;
  const deltaLabel =
    validNums.length >= 2
      ? activeMetric === "pace"
        ? `${delta <= 0 ? "" : "+"}${Math.round(delta)}s/km`
        : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}`
      : null;

  return (
    <Card>
      <SectionHeader
        title="跑力演进趋势"
        subtitle={`近 ${points.length} 次有效采样`}
        right={deltaLabel ? <StatusPill label={deltaLabel} tone={improved ? "success" : "neutral"} /> : null}
      />

      {hasVo2 && hasPace ? (
        <View style={styles.segWrap}>
          <SegmentedControl
            compact
            value={activeMetric}
            onChange={setMetric}
            options={[
              { value: "vo2max", label: "VO₂max" },
              { value: "pace", label: "均速趋势" },
            ]}
          />
        </View>
      ) : null}

      <SparkChart
        onScrubChange={onScrubChange}
        invertY={activeMetric === "pace"}
        formatValue={activeMetric === "pace" ? (v) => formatPaceSeconds(v) : undefined}
        labels={points.map((p) => p.date.slice(5))}
        series={[
          {
            name: activeMetric === "vo2max" ? "VO₂max" : "均速",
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
});
