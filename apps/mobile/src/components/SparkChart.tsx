import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { LineChart, type DataSet, type lineDataItem } from "react-native-gifted-charts";
import { useTheme } from "../theme/ThemeProvider";

export interface ChartSeries {
  readonly name: string;
  readonly color: string;
  readonly values: readonly (number | null | undefined)[];
  readonly dashed?: boolean;
  readonly scatterOnly?: boolean;
}

export interface ChartReferenceBand {
  readonly min: number;
  readonly max: number;
  readonly color?: string;
  readonly label?: string;
}

interface SparkChartProps {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly height?: number;
  readonly unit?: string;
  readonly smooth?: boolean;
  readonly invertY?: boolean;
  readonly minSpan?: number;
  readonly showPoints?: boolean;
  readonly formatValue?: (val: number) => string;
  readonly referenceBand?: ChartReferenceBand;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

export function SparkChart({
  labels,
  series,
  height = 148,
  unit = "",
  smooth = true,
  invertY = false,
  minSpan,
  showPoints = false,
  formatValue,
  referenceBand,
}: SparkChartProps) {
  const { colors } = useTheme();
  const [chartWidth, setChartWidth] = useState(300);

  const fmt = (v: number) => (formatValue ? formatValue(v) : `${Math.round(v * 10) / 10}${unit}`);

  const { dataSet, yMin, yMax, hasData } = useMemo(() => {
    const allNums: number[] = [];
    for (const s of series) {
      for (const v of s.values) {
        if (typeof v === "number" && Number.isFinite(v)) allNums.push(v);
      }
    }
    if (referenceBand) {
      allNums.push(referenceBand.min, referenceBand.max);
    }
    if (allNums.length === 0) {
      return { dataSet: [] as DataSet[], yMin: 0, yMax: 100, hasData: false };
    }
    let lo = Math.min(...allNums);
    let hi = Math.max(...allNums);
    if (minSpan && hi - lo < minSpan) {
      const mid = (lo + hi) / 2;
      lo = mid - minSpan / 2;
      hi = mid + minSpan / 2;
    }
    const pad = Math.max((hi - lo) * 0.12, 1);
    const minVal = Math.floor(lo - pad);
    const maxVal = Math.ceil(hi + pad);
    const count = Math.max(labels.length, ...series.map((s) => s.values.length));

    const ds: DataSet[] = series.map((s) => {
      let lastKnown = (minVal + maxVal) / 2;
      const items: lineDataItem[] = Array.from({ length: count }, (_, idx) => {
        const raw = s.values[idx];
        const valid = typeof raw === "number" && Number.isFinite(raw);
        if (valid) lastKnown = raw;
        const plotVal = valid ? (invertY ? maxVal + minVal - raw : raw) : invertY ? maxVal + minVal - lastKnown : lastKnown;
        return {
          value: plotVal - minVal,
          hideDataPoint: !valid || (!showPoints && !s.scatterOnly),
          dataPointColor: s.color,
          dataPointRadius: s.scatterOnly ? 3.5 : 2.5,
        };
      });
      return {
        data: items,
        color: s.color,
        thickness: s.scatterOnly ? 0 : 2.2,
        strokeDashArray: s.dashed ? [4, 4] : undefined,
        curved: smooth && !s.scatterOnly,
        hideDataPoints: !showPoints && !s.scatterOnly,
        startFillColor: series.length === 1 ? s.color : undefined,
        endFillColor: series.length === 1 ? colors.surface : undefined,
        startOpacity: series.length === 1 ? 0.18 : 0,
        endOpacity: 0.01,
      };
    });

    return { dataSet: ds, yMin: minVal, yMax: maxVal, hasData: true };
  }, [series, labels, minSpan, invertY, smooth, showPoints, referenceBand, colors.surface]);

  if (!hasData || dataSet.length === 0) {
    return (
      <View style={[styles.empty, { height }]}>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>暂无趋势数据</Text>
      </View>
    );
  }

  const range = Math.max(1, yMax - yMin);
  const yAxisLabels = [0, 0.33, 0.66, 1].map((t) => {
    const raw = invertY ? yMax - range * t : yMin + range * t;
    return formatValue ? formatValue(raw) : `${Math.round(raw)}`;
  });

  const innerW = Math.max(150, chartWidth - 54);
  const refPos = referenceBand
    ? (invertY ? yMax + yMin - referenceBand.max : referenceBand.max) - yMin
    : undefined;

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 160 && w !== chartWidth) setChartWidth(w);
      }}
    >
      <View style={styles.legendRow}>
        {series.map((s) => {
          const validVals = s.values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
          const latest = validVals.length > 0 ? validVals[validVals.length - 1] : null;
          return (
            <View key={s.name} style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: s.color }]} />
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>{s.name}</Text>
              {latest !== null ? (
                <Text style={[styles.latestVal, { color: colors.textPrimary }]}>{fmt(latest)}</Text>
              ) : null}
            </View>
          );
        })}
        {referenceBand?.label ? (
          <Text style={{ color: colors.textMuted, fontSize: 10, marginLeft: "auto" }}>
            参考：{referenceBand.label}
          </Text>
        ) : null}
      </View>

      <LineChart
        dataSet={dataSet}
        height={height}
        width={innerW}
        adjustToWidth
        disableScroll
        areaChart={series.length === 1 && !series[0]?.scatterOnly}
        maxValue={range}
        noOfSections={3}
        yAxisLabelTexts={yAxisLabels}
        yAxisLabelWidth={36}
        yAxisTextStyle={{ color: colors.textMuted, fontSize: 10 }}
        xAxisLabelsHeight={0}
        rulesColor={colors.border}
        rulesType="dashed"
        yAxisColor="transparent"
        xAxisColor={colors.border}
        initialSpacing={6}
        endSpacing={6}
        showReferenceLine1={refPos !== undefined}
        referenceLine1Position={refPos}
        referenceLine1Config={{
          color: referenceBand?.color ?? colors.success,
          dashWidth: 4,
          dashGap: 4,
          thickness: 1,
        }}
        pointerConfig={{
          pointerStripHeight: height,
          pointerStripColor: colors.borderStrong,
          pointerStripWidth: 1,
          pointerColor: series[0]?.color ?? colors.accent,
          radius: 4,
          pointerLabelWidth: 116,
          pointerLabelHeight: 42,
          autoAdjustPointerLabelPosition: true,
          pointerLabelComponent: (items: lineDataItem[]) => {
            const first = items[0];
            if (!first || typeof first.value !== "number") return null;
            const raw = invertY ? yMax - first.value : first.value + yMin;
            return (
              <View style={[styles.tooltip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.tooltipVal, { color: colors.textPrimary }]}>{fmt(raw)}</Text>
                {first.label ? (
                  <Text style={{ color: colors.textMuted, fontSize: 10 }}>{first.label}</Text>
                ) : null}
              </View>
            );
          },
        }}
      />
      {labels.length > 0 ? (
        <View style={styles.xAxisRow}>
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{labels[0] ?? ""}</Text>
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{labels[Math.floor((labels.length - 1) / 2)] ?? ""}</Text>
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{labels[labels.length - 1] ?? ""}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", overflow: "hidden" },
  empty: { alignItems: "center", justifyContent: "center" },
  legendRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  latestVal: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  tooltip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
  },
  tooltipVal: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  xAxisRow: { flexDirection: "row", justifyContent: "space-between", paddingLeft: 42, paddingRight: 4, marginTop: 4 },
  xAxisLbl: { fontSize: 10, fontVariant: ["tabular-nums"] },
});
