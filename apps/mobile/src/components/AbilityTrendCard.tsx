import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { PressableScale } from "./motion/PressableScale";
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
    // Avoid duplicating VDOT from the hero anchor when no real VO2max measurement exists.
    const singleVo2 = summary?.ability?.vo2max ?? null;
    const singleDate = vo2Points[vo2Points.length - 1]?.date ?? null;
    if (singleVo2 == null) return null;
    return (
      <View style={[styles.section, { borderBottomColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>最大摄氧量</Text>
          {singleDate ? <Text style={[styles.meta, { color: colors.textMuted }]}>{singleDate.slice(5)}</Text> : null}
        </View>
        <Text style={[styles.singleVal, { color: colors.textPrimary }]}>
          {singleVo2.toFixed(1)}
          <Text style={[styles.singleUnit, { color: colors.textMuted }]}> 毫升/公斤/分</Text>
        </Text>
        <Text style={[styles.meta, { color: colors.textMuted, marginTop: 4 }]}>再同步 1 次即可绘制趋势线</Text>
      </View>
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
        ? `同期 ${delta <= 0 ? "" : "+"}${Math.round(delta)} 秒/公里`
        : `同期 ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}`
      : null;

  return (
    <View style={[styles.section, { borderBottomColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <View style={styles.titleCluster}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
            {activeMetric === "vo2max" ? "最大摄氧量" : "跑步均速"}
          </Text>
          {deltaLabel ? (
            <Text style={[styles.deltaText, { color: improved ? colors.success : colors.textMuted }]}>
              {deltaLabel}
            </Text>
          ) : null}
        </View>
        {hasVo2Series && hasPaceSeries ? (
          <View style={styles.slashSwitch}>
            <PressableScale hitSlop={8} onPress={() => setMetric("vo2max")}>
              <Text style={[styles.switchTxt, { color: activeMetric === "vo2max" ? colors.textPrimary : colors.textMuted, fontWeight: activeMetric === "vo2max" ? "700" : "400" }]}>
                摄氧量
              </Text>
            </PressableScale>
            <Text style={{ color: colors.borderStrong, fontSize: 12 }}>/</Text>
            <PressableScale hitSlop={8} onPress={() => setMetric("pace")}>
              <Text style={[styles.switchTxt, { color: activeMetric === "pace" ? colors.textPrimary : colors.textMuted, fontWeight: activeMetric === "pace" ? "700" : "400" }]}>
                均速
              </Text>
            </PressableScale>
          </View>
        ) : null}
      </View>

      <View style={{ marginTop: 10 }}>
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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  titleCluster: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  sectionTitle: { fontSize: 12, fontWeight: "600" },
  deltaText: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  slashSwitch: { flexDirection: "row", alignItems: "center", gap: 10 },
  switchTxt: { fontSize: 12, includeFontPadding: false },
  meta: { fontSize: 11, fontVariant: ["tabular-nums"] },
  singleVal: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: "700",
    letterSpacing: -0.8,
    marginTop: 6,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  singleUnit: { fontSize: 12, fontWeight: "400" },
});
